// Ações de Clientes, Contratos, Máquinas e Produção (Módulos 2, 5, 6 e 7).
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { comContexto, emSequencia, ErroHttp, exigirPermissao, pode } from '../db.js';
import { ehUuid, inserir, lerRegistro, recurso } from '../lib/recurso.js';

const soDigitos = (s: string) => s.replace(/\D/g, '');

async function buscarJson(url: string, ms = 8000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { accept: 'application/json', 'user-agent': 'crm-interno' } });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

export async function rotasOperacao(app: FastifyInstance) {
  // ---------------------------------------------------------------- consultas de CNPJ e CEP (preenchem cadastros)
  app.get('/api/consulta/cnpj/:cnpj', async (req) => {
    const cnpj = soDigitos((req.params as { cnpj: string }).cnpj);
    if (cnpj.length !== 14) throw new ErroHttp(400, 'CNPJ deve ter 14 dígitos');
    await comContexto(req, async () => null);
    const d = await buscarJson(`https://brasilapi.com.br/api/cnpj/v1/${cnpj}`);
    if (!d) throw new ErroHttp(502, 'Não foi possível consultar o CNPJ agora. Preencha manualmente.');
    return {
      razao_social: d.razao_social, nome_fantasia: d.nome_fantasia || null, cep: d.cep ? String(d.cep).padStart(8, '0') : null,
      logradouro: [d.descricao_tipo_de_logradouro, d.logradouro].filter(Boolean).join(' '), numero: d.numero, complemento: d.complemento,
      bairro: d.bairro, cidade: d.municipio, uf: d.uf, telefone: d.ddd_telefone_1, email: d.email,
      tipo: /^(1|2)\d\d-/.test(String(d.codigo_natureza_juridica ?? '')) || /p[uú]blic|munic|estad|feder|autarq|fund/i.test(d.natureza_juridica ?? '') ? 'Órgão público' : 'Empresa privada',
    };
  });

  app.get('/api/consulta/cep/:cep', async (req) => {
    const cep = soDigitos((req.params as { cep: string }).cep);
    if (cep.length !== 8) throw new ErroHttp(400, 'CEP deve ter 8 dígitos');
    await comContexto(req, async () => null);
    const d = await buscarJson(`https://brasilapi.com.br/api/cep/v1/${cep}`) ?? await buscarJson(`https://viacep.com.br/ws/${cep}/json/`);
    if (!d || d.erro) throw new ErroHttp(404, 'CEP não encontrado');
    return { logradouro: d.street ?? d.logradouro, bairro: d.neighborhood ?? d.bairro, cidade: d.city ?? d.localidade, uf: d.state ?? d.uf };
  });

  // ---------------------------------------------------------------- resumo do cliente (abas do detalhe)
  app.get('/api/clientes/:id/resumo', async (req) => {
    const { id } = req.params as { id: string };
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'clientes');
      const [producao, financeiro] = await emSequencia([
        () => c.query(`select to_char(date_trunc('month', a.data), 'YYYY-MM') mes, sum(a.paginas)::bigint paginas
                         from apontamentos a join contratos ct on ct.id = a.contrato_id
                        where ct.cliente_id = $1 and not a.arquivado and a.data > current_date - 365 group by 1 order by 1`, [id]),
        async () => (await pode(c, 'receber')) ? c.query(`select app.rs(coalesce(sum(valor_liquido - recebido) filter (where status in ('Aberta','Paga parcial')), 0)) aberto,
                              app.rs(coalesce(sum(valor_liquido - recebido) filter (where status in ('Aberta','Paga parcial') and vencimento < current_date), 0)) atrasado,
                              app.rs(coalesce(sum(recebido), 0)) recebido
                         from contas_receber where cliente_id = $1 and not arquivado`, [id]) : { rows: [null] },
      ]);
      return { producao_mensal: producao.rows, financeiro: financeiro.rows[0] };
    });
  });

  // ---------------------------------------------------------------- contratos
  app.post('/api/contratos/:id/status', async (req) => {
    const { id } = req.params as { id: string };
    const b = z.object({ status: z.string(), motivo: z.string().trim().optional() }).parse(req.body);
    return comContexto(req, async (c, u) => {
      await exigirPermissao(c, 'contratos', 'editar');
      const r = await c.query(`update contratos set status = $2, motivo_status = coalesce(nullif($3, ''), motivo_status) where id = $1 returning id`, [id, b.status, b.motivo ?? '']);
      if (!r.rowCount) throw new ErroHttp(404, 'Contrato não encontrado');
      return lerRegistro(c, recurso('contratos'), id, u);
    });
  });

  app.post('/api/contratos/:id/renovar', async (req) => {
    const { id } = req.params as { id: string };
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'renovacoes', 'criar');
      const r = await c.query(`select app.gerar_renovacao($1, 'Vigência') as id`, [id]);
      if (!r.rows[0].id) throw new ErroHttp(400, 'Já existe renovação em andamento ou o contrato não está ativo');
      return { id: r.rows[0].id };
    });
  });

  // consumo acumulado x linha ideal + produção mensal
  app.get('/api/contratos/:id/consumo', async (req) => {
    const { id } = req.params as { id: string };
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'contratos');
      const s = (await c.query('select * from contratos_saldo where id = $1', [id])).rows[0];
      if (!s) throw new ErroHttp(404, 'Contrato não encontrado');
      const meses = (await c.query(`
        with m as (select generate_series(date_trunc('month', $2::date), date_trunc('month', least($3::date, current_date)), interval '1 month')::date mes)
        select to_char(m.mes, 'YYYY-MM') mes,
               coalesce((select sum(q.aprovadas) from controle_qualidade q join lotes l on l.id = q.lote_id
                          where l.contrato_id = $1 and not q.arquivado and date_trunc('month', q.data) = m.mes), 0)::bigint aprovadas,
               coalesce((select sum(a.paginas) from apontamentos a where a.contrato_id = $1 and not a.arquivado and date_trunc('month', a.data) = m.mes), 0)::bigint digitalizadas
          from m order by 1`, [id, s.inicio, s.fim])).rows;
      return { saldo: s, meses };
    });
  });

  // dados para criar contrato a partir de licitação, proposta ou renovação (5.2, forma 3)
  app.get('/api/contratos/prefill', async (req) => {
    const q = req.query as { licitacao?: string; proposta?: string; renovacao?: string };
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'contratos', 'criar');
      if (q.licitacao && ehUuid(q.licitacao)) {
        const l = (await c.query(`select * from licitacoes where id = $1`, [q.licitacao])).rows[0];
        if (!l) throw new ErroHttp(404, 'Licitação não encontrada');
        return {
          licitacao_id: l.id, cliente_id: l.orgao_cliente_id, objeto: l.objeto, numero_processo: l.numero_processo,
          modalidade: ['Pregão eletrônico', 'Pregão presencial', 'Dispensa', 'Inexigibilidade', 'Ata de registro de preços'].includes(l.modalidade) ? l.modalidade : 'Pregão eletrônico',
          paginas_contratadas: l.paginas_estimadas, valor_total: l.valor_vencedor ?? l.valor_estimado,
          valor_pagina: l.valor_vencedor && l.paginas_estimadas ? Math.round((l.valor_vencedor / l.paginas_estimadas) * 10000) / 10000 : l.preco_ideal,
          responsavel_id: l.responsavel_id, status: 'Rascunho',
        };
      }
      if (q.proposta && ehUuid(q.proposta)) {
        const p = (await c.query(`select p.*, (select json_agg(i) from itens_proposta i where i.proposta_id = p.id and not i.arquivado) itens from propostas p where p.id = $1`, [q.proposta])).rows[0];
        if (!p) throw new ErroHttp(404, 'Proposta não encontrada');
        const pag = (p.itens ?? []).find((i: { unidade: string }) => i.unidade === 'página');
        const base = {
          proposta_id: p.id, cliente_id: p.cliente_id, modalidade: 'Privado', objeto: 'Prestação de serviços de digitalização de documentos',
          paginas_contratadas: pag ? Math.round(pag.quantidade) : null,
          valor_pagina: pag ? Math.round(pag.valor_unitario * (1 - pag.desconto / 100) * 10000) / 10000 : null,
          valor_total: p.valor_total, responsavel_id: p.responsavel_id, status: 'Rascunho',
        };
        if (p.renovacao_contrato_id) {
          const a = (await c.query(`select * from contratos where id = $1`, [p.renovacao_contrato_id])).rows[0];
          const ren = (await c.query(`select sugestao from renovacoes where proposta_id = $1`, [p.id])).rows[0];
          return { ...base, contrato_anterior_id: a.id, modalidade: a.modalidade, objeto: a.objeto, numero_processo: a.numero_processo,
            tipo_cobranca: a.tipo_cobranca, gatilho_tipo: a.gatilho_tipo, gatilho_parametro: a.gatilho_parametro, exige_aceite_fiscal: a.exige_aceite_fiscal,
            gestor_contato_id: a.gestor_contato_id, fiscal_contato_id: a.fiscal_contato_id, aliquota_iss: a.aliquota_iss, retencoes: a.retencoes,
            codigo_servico_municipal: a.codigo_servico_municipal, inicio: ren?.sugestao?.inicio, fim: ren?.sugestao?.fim };
        }
        return base;
      }
      throw new ErroHttp(400, 'Informe a origem');
    });
  });

  // ---------------------------------------------------------------- produção: tela rápida (7.3)
  app.get('/api/producao/lote', async (req) => {
    const { codigo = '' } = req.query as { codigo?: string };
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'producao');
      const termo = codigo.trim();
      const l = (await c.query(`
        select l.id, l.codigo, l.etapa_atual, l.status, l.paginas_estimadas, l.paginas_digitalizadas, l.paginas_aprovadas, l.descricao,
               c.id contrato_id, c.numero contrato_numero, c.status contrato_status, c.permite_excedente,
               coalesce(cl.nome_fantasia, cl.razao_social) cliente, s.saldo_paginas, s.pct_consumido
          from lotes l join contratos c on c.id = l.contrato_id join clientes cl on cl.id = c.cliente_id join contratos_saldo s on s.id = c.id
         where (l.id::text = $1 or upper(l.codigo) = upper($1)) and not l.arquivado`, [termo])).rows[0];
      if (!l) throw new ErroHttp(404, 'Lote não encontrado');
      const maquinas = (await c.query(`
        select id, codigo, tipo, marca || ' ' || modelo as modelo, status from maquinas
         where not arquivado and status in ('Ativa', 'Em manutenção') and (contrato_id = $1 or contrato_id is null)
         order by contrato_id is null, codigo`, [l.contrato_id])).rows;
      const hoje = (await c.query(`select coalesce(sum(paginas), 0)::int n from apontamentos where operador_id = app.usuario_id() and data = current_date and not arquivado`)).rows[0].n;
      return { lote: l, maquinas, minhas_paginas_hoje: hoje };
    });
  });

  app.post('/api/producao/apontar', async (req) => {
    const b = z.object({
      lote_id: z.string().uuid('Escolha o lote'), maquina_id: z.string().uuid('Escolha a máquina'),
      paginas: z.coerce.number().int().positive('Informe as páginas'), imagens: z.coerce.number().int().nonnegative().optional().nullable(),
      horas: z.coerce.number().nonnegative().optional().nullable(),
    }).parse(req.body);
    return comContexto(req, async (c) => {
      const hora = Number(new Intl.DateTimeFormat('pt-BR', { hour: 'numeric', timeZone: 'America/Sao_Paulo' }).format(new Date()));
      const turno = hora < 12 ? 'Manhã' : hora < 18 ? 'Tarde' : 'Noite';
      const id = await inserir(c, 'apontamentos', { lote_id: b.lote_id, maquina_id: b.maquina_id, paginas: b.paginas, imagens: b.imagens ?? null, horas: b.horas ?? null, turno });
      const s = (await c.query(`select s.saldo_paginas, s.numero from apontamentos a join contratos_saldo s on s.id = a.contrato_id where a.id = $1`, [id])).rows[0];
      return { id, saldo_paginas: s.saldo_paginas, contrato: s.numero };
    });
  });

  // ---------------------------------------------------------------- lotes: kanban e mudança de etapa
  app.get('/api/lotes/kanban', async (req) => {
    const { contrato_id, q } = req.query as { contrato_id?: string; q?: string };
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'lotes');
      const params: unknown[] = [];
      let filtro = '';
      if (contrato_id && ehUuid(contrato_id)) { params.push(contrato_id); filtro += ` and l.contrato_id = $${params.length}`; }
      if (q?.trim()) { params.push(`%${q.trim()}%`); filtro += ` and (app.norm(l.codigo) like app.norm($${params.length}) or app.norm(c.numero) like app.norm($${params.length}))`; }
      const r = await c.query(`
        select l.id, l.codigo, l.etapa_atual, l.paginas_estimadas, l.paginas_digitalizadas, l.paginas_aprovadas, l.descricao,
               (current_date - l.etapa_desde::date) dias_etapa, c.numero contrato, coalesce(cl.nome_fantasia, cl.razao_social) cliente,
               (select nome from usuarios_nomes n where n.id = l.responsavel_id) responsavel,
               (current_date - l.etapa_desde::date) > app.config_num('avisos.lote_parado_dias', 5) atrasado
          from lotes l join contratos c on c.id = l.contrato_id join clientes cl on cl.id = c.cliente_id
         where not l.arquivado and l.status <> 'Cancelado'
           and (l.etapa_atual <> 'Devolvido' or l.etapa_desde > now() - interval '15 days') ${filtro}
         order by l.etapa_desde`, params);
      return r.rows;
    });
  });

  app.post('/api/lotes/:id/etapa', async (req) => {
    const { id } = req.params as { id: string };
    const { etapa } = z.object({ etapa: z.enum(['Recebido', 'Preparação', 'Digitalização', 'Indexação', 'Qualidade', 'Entrega', 'Devolvido']) }).parse(req.body);
    return comContexto(req, async (c) => {
      const r = await c.query(`update lotes set etapa_atual = $2 where id = $1 returning id`, [id, etapa]);
      if (!r.rowCount) throw new ErroHttp(403, 'Lote não encontrado ou sem permissão');
      return { ok: true };
    });
  });

  app.get('/api/lotes/:id/etapas', async (req) => {
    const { id } = req.params as { id: string };
    return comContexto(req, async (c) => (await c.query(`
      select e.etapa, e.inicio, e.fim, (select nome from usuarios_nomes n where n.id = e.responsavel_id) responsavel
        from etapas_lote e where e.lote_id = $1 order by e.inicio`, [id])).rows);
  });

  // etiquetas QR dos lotes (impressão)
  app.get('/api/lotes/etiquetas', async (req) => {
    const { recebimento_id, ids } = req.query as { recebimento_id?: string; ids?: string };
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'lotes');
      const lista = (ids ?? '').split(',').filter(ehUuid);
      const r = await c.query(`
        select l.id, l.codigo, l.descricao, c.numero contrato, coalesce(cl.nome_fantasia, cl.razao_social) cliente, r.protocolo
          from lotes l join contratos c on c.id = l.contrato_id join clientes cl on cl.id = c.cliente_id left join recebimentos r on r.id = l.recebimento_id
         where ($1::uuid is not null and l.recebimento_id = $1) or l.id = any ($2::uuid[]) order by l.codigo`,
        [recebimento_id && ehUuid(recebimento_id) ? recebimento_id : null, lista]);
      return r.rows;
    });
  });

  // ---------------------------------------------------------------- painel de produtividade (7.5)
  app.get('/api/producao/painel', async (req) => {
    const q = req.query as { de?: string; ate?: string; contrato_id?: string };
    const de = /^\d{4}-\d{2}-\d{2}$/.test(q.de ?? '') ? q.de : null;
    const ate = /^\d{4}-\d{2}-\d{2}$/.test(q.ate ?? '') ? q.ate : null;
    const contrato = q.contrato_id && ehUuid(q.contrato_id) ? q.contrato_id : null;
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'producao');
      const p = [de ?? null, ate ?? null, contrato];
      const base = `a.data between coalesce($1::date, current_date - 29) and coalesce($2::date, current_date) and not a.arquivado and ($3::uuid is null or a.contrato_id = $3)`;
      const [tot, porDia, operadores, maquinas, qualidade] = await emSequencia([
        () => c.query(`select coalesce(sum(paginas), 0)::bigint paginas, coalesce(sum(horas), 0) horas, count(distinct operador_id)::int operadores,
                              round(sum(paginas) / nullif(sum(horas), 0)) pph from apontamentos a where ${base}`, p),
        () => c.query(`select d::date dia, coalesce((select sum(paginas) from apontamentos a where a.data = d::date and ${base}), 0)::bigint paginas
                         from generate_series(coalesce($1::date, current_date - 29), coalesce($2::date, current_date), interval '1 day') d order by 1`, p),
        () => c.query(`select u.id, u.nome, sum(a.paginas)::bigint paginas, round(sum(a.paginas) / nullif(sum(a.horas), 0)) pph,
                              count(distinct a.data)::int dias, u.meta_diaria_paginas meta,
                              round(sum(a.paginas)::numeric / nullif(count(distinct a.data), 0)) media_dia
                         from apontamentos a join usuarios_nomes u on u.id = a.operador_id where ${base}
                        group by u.id, u.nome, u.meta_diaria_paginas order by 3 desc`, p),
        () => c.query(`select m.id, m.codigo, m.capacidade_hora, sum(a.paginas)::bigint paginas, round(sum(a.paginas) / nullif(sum(a.horas), 0)) pph
                         from apontamentos a join maquinas m on m.id = a.maquina_id where ${base}
                        group by m.id, m.codigo, m.capacidade_hora order by 4 desc`, p),
        () => c.query(`select coalesce(sum(q.aprovadas), 0)::bigint aprovadas, coalesce(sum(q.reprovadas), 0)::bigint reprovadas
                         from controle_qualidade q join lotes l on l.id = q.lote_id
                        where q.data between coalesce($1::date, current_date - 29) and coalesce($2::date, current_date) and not q.arquivado
                          and ($3::uuid is null or l.contrato_id = $3)`, p),
      ]);
      const ql = qualidade.rows[0];
      const total = Number(ql.aprovadas) + Number(ql.reprovadas);
      return {
        totais: tot.rows[0], por_dia: porDia.rows, operadores: operadores.rows, maquinas: maquinas.rows,
        qualidade: { ...ql, indice: total ? Math.round((Number(ql.aprovadas) * 1000) / total) / 10 : null, retrabalho_pct: total ? Math.round((Number(ql.reprovadas) * 1000) / total) / 10 : null },
      };
    });
  });

  // ---------------------------------------------------------------- máquinas: produção por dia
  app.get('/api/maquinas/:id/producao', async (req) => {
    const { id } = req.params as { id: string };
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'maquinas');
      return (await c.query(`select d::date dia, coalesce((select sum(paginas) from apontamentos a where a.maquina_id = $1 and a.data = d::date and not a.arquivado), 0)::bigint paginas
                               from generate_series(current_date - 29, current_date, interval '1 day') d order by 1`, [id])).rows;
    });
  });
}
