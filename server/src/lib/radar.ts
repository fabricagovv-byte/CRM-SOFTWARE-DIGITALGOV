// Radar de licitações (A.7 / 4.1): busca nas fontes ativas e entrega ao banco, que aplica
// palavras-chave, UFs, valor mínimo, remove duplicadas e avisa quando a nota é alta.
import type pg from 'pg';

export interface ItemRadar {
  id_externo: string; orgao_nome?: string; orgao_cnpj?: string; uf?: string; cidade?: string; modalidade?: string;
  objeto?: string; valor_estimado?: number | null; numero_edital?: string; numero_processo?: string; link?: string;
  uasg?: string; portal?: string; data_publicacao?: string | null; data_abertura?: string | null;
}

const ymd = (d: Date) => d.toISOString().slice(0, 10).replace(/-/g, '');

type Pncp = {
  numeroControlePNCP?: string; objetoCompra?: string; valorTotalEstimado?: number | null; modalidadeNome?: string;
  numeroCompra?: string; anoCompra?: number; processo?: string; linkSistemaOrigem?: string | null;
  dataPublicacaoPncp?: string; dataAberturaProposta?: string | null;
  orgaoEntidade?: { cnpj?: string; razaoSocial?: string };
  unidadeOrgao?: { ufSigla?: string; municipioNome?: string; codigoUnidade?: string; nomeUnidade?: string };
};

/** Converte um registro da API de consulta do PNCP para o formato do radar. */
export function dePncp(x: Pncp): ItemRadar | null {
  if (!x.numeroControlePNCP) return null;
  const [cnpj, , seq, ano] = /^(\d{14})-(\d)-(\d+)\/(\d{4})$/.exec(x.numeroControlePNCP)?.slice(1) ?? [];
  return {
    id_externo: `pncp:${x.numeroControlePNCP}`,
    orgao_nome: x.orgaoEntidade?.razaoSocial, orgao_cnpj: x.orgaoEntidade?.cnpj,
    uf: x.unidadeOrgao?.ufSigla, cidade: x.unidadeOrgao?.municipioNome, uasg: x.unidadeOrgao?.codigoUnidade,
    modalidade: x.modalidadeNome, objeto: x.objetoCompra?.trim(), valor_estimado: x.valorTotalEstimado ?? null,
    numero_edital: x.numeroCompra && x.anoCompra ? `${x.numeroCompra}/${x.anoCompra}` : x.numeroCompra,
    numero_processo: x.processo,
    link: x.linkSistemaOrigem || (cnpj ? `https://pncp.gov.br/app/editais/${cnpj}/${ano}/${Number(seq)}` : undefined),
    portal: 'PNCP',
    data_publicacao: x.dataPublicacaoPncp?.slice(0, 10) ?? null,
    data_abertura: x.dataAberturaProposta ? `${x.dataAberturaProposta}${/[+-]\d\d:?\d\d$|Z$/.test(x.dataAberturaProposta) ? '' : '-03:00'}` : null,
  };
}

async function buscarPncp(url: string, dias: number, modalidades: number[], ufs: string[], fetcher: typeof fetch): Promise<ItemRadar[]> {
  const fim = new Date();
  const inicio = new Date(Date.now() - Math.max(dias - 1, 0) * 86400_000);
  const itens: ItemRadar[] = [];
  const ufsBusca = ufs.length ? ufs : [undefined];
  for (const mod of modalidades) {
    for (const uf of ufsBusca) {
      for (let pagina = 1; pagina <= 20; pagina++) {
        const u = new URL(url);
        u.searchParams.set('dataInicial', ymd(inicio));
        u.searchParams.set('dataFinal', ymd(fim));
        u.searchParams.set('codigoModalidadeContratacao', String(mod));
        if (uf) u.searchParams.set('uf', uf);
        u.searchParams.set('pagina', String(pagina));
        u.searchParams.set('tamanhoPagina', '50');
        const r = await fetcher(u, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(30_000) });
        if (r.status === 204) break;
        if (!r.ok) throw new Error(`PNCP respondeu ${r.status}`);
        const j = await r.json() as { data?: Pncp[]; totalPaginas?: number };
        for (const x of j.data ?? []) { const i = dePncp(x); if (i) itens.push(i); }
        if (!j.totalPaginas || pagina >= j.totalPaginas) break;
      }
    }
  }
  return itens;
}

/** Executa o radar em todas as fontes ativas (tipo api/PNCP). Retorna o resumo por fonte. */
export async function executarRadar(c: pg.PoolClient, fetcher: typeof fetch = fetch) {
  const cfg = async (k: string) => (await c.query(`select app.config($1) #>> '{}' v`, [k])).rows[0]?.v as string | undefined;
  const dias = Math.min(Math.max(Number(await cfg('radar.dias')) || 3, 1), 30);
  const modalidades = String(await cfg('radar.modalidades') ?? '6,8').split(',').map((s) => Number(s.trim())).filter((n) => n > 0);
  const ufs = String(await cfg('radar.ufs') ?? '').split(',').map((s) => s.trim().toUpperCase()).filter((s) => /^[A-Z]{2}$/.test(s));
  const fontes = (await c.query(`select * from app.radar_fontes()`)).rows as { id: string; nome: string; tipo: string; url: string }[];
  const resumo: { fonte: string; novas?: number; duplicadas?: number; descartadas?: number; erro?: string }[] = [];
  for (const f of fontes) {
    await c.query('savepoint radar');
    try {
      if (f.tipo !== 'api' || !/pncp\.gov\.br/.test(f.url)) {
        await c.query(`select app.radar_erro($1, $2)`, [f.id, 'Tipo de fonte ainda sem leitor automático (cadastre as licitações manualmente)']);
        resumo.push({ fonte: f.nome, erro: 'sem leitor automático' });
        continue;
      }
      const itens = await buscarPncp(f.url, dias, modalidades.length ? modalidades : [6], ufs, fetcher);
      const r = (await c.query(`select app.radar_registrar($1, $2) r`, [f.id, JSON.stringify(itens)])).rows[0].r;
      resumo.push({ fonte: f.nome, ...r });
      await c.query('release savepoint radar');
    } catch (e) {
      await c.query('rollback to savepoint radar');
      const msg = (e as Error).name === 'TimeoutError' ? 'tempo esgotado' : (e as Error).message;
      await c.query(`select app.radar_erro($1, $2)`, [f.id, msg]);
      resumo.push({ fonte: f.nome, erro: msg });
    }
  }
  return resumo;
}
