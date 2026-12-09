// Ações de Clientes, Contratos, Projetos, Máquinas e Produção (Módulos 2, 5, 6 e 7).
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { comContexto, emSequencia, ErroHttp, exigirPermissao, pode, semContexto } from '../db.js';
import { definicoesExtras } from '../lib/camposExtras.js';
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
               coalesce((select sum(a.paginas) from apontamentos a where a.contrato_id = $1 and not a.arquivado and not a.historico and date_trunc('month', a.data) = m.mes), 0)::bigint aprovadas,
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

  // ---------------------------------------------------------------- lançar produção: projeto + dia + máquinas, tudo numa tela
  app.get('/api/producao/lancar', async (req) => {
    const q = req.query as { projeto_id?: string; data?: string };
    const data = /^\d{4}-\d{2}-\d{2}$/.test(q.data ?? '') ? q.data! : null;
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'producao');
      const projetos = (await c.query(`
        select p.id, p.codigo, p.nome, p.cidade, p.uf, p.status, p.meta_diaria, ct.numero contrato, coalesce(cl.nome_fantasia, cl.razao_social) cliente,
               r.paginas_hoje
          from projetos p join contratos ct on ct.id = p.contrato_id join clientes cl on cl.id = ct.cliente_id join projetos_resumo r on r.id = p.id
         where not p.arquivado and p.status in ('Planejado', 'Em andamento') and ct.status in ('Ativo', 'Em renovação')
         order by p.cidade, p.nome`)).rows;
      const projeto = q.projeto_id && ehUuid(q.projeto_id) ? q.projeto_id : projetos.length === 1 ? projetos[0].id : null;
      if (!projeto) return { projetos, projeto: null };
      const dia = data ?? (await c.query(`select current_date::text d`)).rows[0].d;
      const [info, maquinas, pessoas, lancados] = await emSequencia([
        () => c.query(`select p.id, p.nome, p.cidade, p.uf, p.meta_diaria, p.status, s.saldo_paginas, s.pct_consumido, s.numero contrato, s.permite_excedente
                         from projetos p join contratos_saldo s on s.id = p.contrato_id where p.id = $1`, [projeto]),
        () => c.query(`select m.id, m.codigo, m.tipo, m.marca || ' ' || m.modelo modelo, m.status, m.capacidade_hora, m.projeto_id = $1 do_projeto
                         from maquinas m where not m.arquivado and m.status in ('Ativa', 'Em manutenção')
                          and (m.projeto_id = $1 or (m.projeto_id is null and (m.contrato_id is null or m.contrato_id = (select contrato_id from projetos where id = $1)))
                               or exists (select 1 from apontamentos a where a.maquina_id = m.id and a.projeto_id = $1 and a.data = $2::date and not a.arquivado))
                        order by m.projeto_id = $1 desc nulls last, m.codigo`, [projeto, dia]),
        () => c.query(`select distinct u.id, u.nome, u.funcao from usuarios_nomes u
                         where u.ativo and (u.id = app.usuario_id() or exists (select 1 from projeto_equipe e where e.projeto_id = $1 and e.usuario_id = u.id and not e.arquivado))
                        order by u.nome`, [projeto]),
        () => c.query(`select a.id, a.maquina_id, a.operador_id, a.turno, a.paginas, a.imagens, a.horas, a.observacao, (select nome from usuarios_nomes n where n.id = a.operador_id) operador
                         from apontamentos a where a.projeto_id = $1 and a.data = $2::date and not a.arquivado order by a.criado_em`, [projeto, dia]),
      ]);
      return { projetos, projeto: info.rows[0], data: dia, maquinas: maquinas.rows, pessoas: pessoas.rows, lancados: lancados.rows };
    });
  });

  app.post('/api/producao/lancar', async (req) => {
    const b = z.object({
      projeto_id: z.string().uuid('Escolha o projeto (cidade)'),
      data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Informe o dia'),
      turno: z.enum(['Manhã', 'Tarde', 'Noite']).optional(),
      linhas: z.array(z.object({
        maquina_id: z.string().uuid('Escolha a máquina'),
        operador_id: z.string().uuid().optional().nullable(),
        paginas: z.coerce.number().int().positive('Informe as páginas'),
        imagens: z.coerce.number().int().nonnegative().optional().nullable(),
        horas: z.coerce.number().nonnegative().max(24).optional().nullable(),
        observacao: z.string().trim().max(500).optional().nullable(),
      })).min(1, 'Informe as páginas de pelo menos uma máquina').max(60),
    }).parse(req.body);
    return comContexto(req, async (c) => {
      const turno = b.turno ?? (() => {
        const hora = Number(new Intl.DateTimeFormat('pt-BR', { hour: 'numeric', timeZone: 'America/Sao_Paulo' }).format(new Date()));
        return hora < 12 ? 'Manhã' : hora < 18 ? 'Tarde' : 'Noite';
      })();
      const ids: string[] = [];
      for (const l of b.linhas) {
        ids.push(await inserir(c, 'apontamentos', {
          projeto_id: b.projeto_id, data: b.data, turno, maquina_id: l.maquina_id, paginas: l.paginas,
          imagens: l.imagens ?? null, horas: l.horas ?? null, observacao: l.observacao || null,
          ...(l.operador_id ? { operador_id: l.operador_id } : {}),
        }));
      }
      const s = (await c.query(`select s.saldo_paginas, s.numero, r.paginas_hoje from projetos p join contratos_saldo s on s.id = p.contrato_id
                                  join projetos_resumo r on r.id = p.id where p.id = $1`, [b.projeto_id])).rows[0];
      return { ids, total: b.linhas.reduce((t, l) => t + l.paginas, 0), saldo_paginas: s.saldo_paginas, contrato: s.numero, paginas_hoje: s.paginas_hoje };
    });
  });

  // lançamento único (compatível com a tela antiga e a importação)
  app.post('/api/producao/apontar', async (req) => {
    const b = z.object({
      projeto_id: z.string().uuid('Escolha o projeto (cidade)'), maquina_id: z.string().uuid('Escolha a máquina'),
      paginas: z.coerce.number().int().positive('Informe as páginas'), imagens: z.coerce.number().int().nonnegative().optional().nullable(),
      horas: z.coerce.number().nonnegative().optional().nullable(),
    }).parse(req.body);
    return comContexto(req, async (c) => {
      const hora = Number(new Intl.DateTimeFormat('pt-BR', { hour: 'numeric', timeZone: 'America/Sao_Paulo' }).format(new Date()));
      const turno = hora < 12 ? 'Manhã' : hora < 18 ? 'Tarde' : 'Noite';
      const id = await inserir(c, 'apontamentos', { projeto_id: b.projeto_id, maquina_id: b.maquina_id, paginas: b.paginas, imagens: b.imagens ?? null, horas: b.horas ?? null, turno });
      const s = (await c.query(`select s.saldo_paginas, s.numero from apontamentos a join contratos_saldo s on s.id = a.contrato_id where a.id = $1`, [id])).rows[0];
      return { id, saldo_paginas: s.saldo_paginas, contrato: s.numero };
    });
  });

  // ---------------------------------------------------------------- projetos: quadro, status, produção e painel público
  // campos extras definidos pelo ADM (para montar os formulários de contrato e projeto)
  app.get('/api/campos-extras/:tabela', async (req) => {
    const { tabela } = req.params as { tabela: string };
    if (tabela !== 'contratos' && tabela !== 'projetos') throw new ErroHttp(404, 'Cadastro sem campos extras');
    return comContexto(req, (c) => definicoesExtras(c, tabela));
  });

  app.get('/api/projetos/quadro', async (req) => {
    const { contrato_id, q } = req.query as { contrato_id?: string; q?: string };
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'projetos');
      const params: unknown[] = [];
      let filtro = '';
      if (contrato_id && ehUuid(contrato_id)) { params.push(contrato_id); filtro += ` and p.contrato_id = $${params.length}`; }
      if (q?.trim()) { params.push(`%${q.trim()}%`); filtro += ` and (app.norm(p.nome) like app.norm($${params.length}) or app.norm(p.cidade) like app.norm($${params.length}) or app.norm(ct.numero) like app.norm($${params.length}))`; }
      return (await c.query(`
        select p.id, p.codigo, p.nome, p.cidade, p.uf, p.status, p.meta_diaria, ct.numero contrato, coalesce(cl.nome_fantasia, cl.razao_social) cliente,
               r.paginas_hoje, r.media_diaria, r.paginas_produzidas, r.pessoas, r.maquinas, p.painel_ativo,
               (select nome from usuarios_nomes n where n.id = p.responsavel_id) responsavel
          from projetos p join projetos_resumo r on r.id = p.id join contratos ct on ct.id = p.contrato_id join clientes cl on cl.id = ct.cliente_id
         where not p.arquivado and (p.status <> 'Concluído' or p.atualizado_em > now() - interval '60 days') ${filtro}
         order by p.cidade, p.nome`, params)).rows;
    });
  });

  app.post('/api/projetos/:id/status', async (req) => {
    const { id } = req.params as { id: string };
    const { status } = z.object({ status: z.enum(['Planejado', 'Em andamento', 'Pausado', 'Concluído']) }).parse(req.body);
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'projetos', 'editar');
      const r = await c.query(`update projetos set status = $2, fim = case when $2 = 'Concluído' then coalesce(fim, current_date) else fim end where id = $1 returning id`, [id, status]);
      if (!r.rowCount) throw new ErroHttp(404, 'Projeto não encontrado');
      return { ok: true };
    });
  });

  app.get('/api/projetos/:id/producao', async (req) => {
    const { id } = req.params as { id: string };
    const q = req.query as { de?: string; ate?: string };
    const de = /^\d{4}-\d{2}-\d{2}$/.test(q.de ?? '') ? q.de : null;
    const ate = /^\d{4}-\d{2}-\d{2}$/.test(q.ate ?? '') ? q.ate : null;
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'projetos');
      const p = [id, de, ate];
      const base = `a.projeto_id = $1 and not a.arquivado and a.data between coalesce($2::date, current_date - 29) and coalesce($3::date, current_date)`;
      const [dias, maquinas, pessoas, meta] = await emSequencia([
        () => c.query(`select d::date dia, coalesce((select sum(paginas) from apontamentos a where a.data = d::date and ${base}), 0)::bigint paginas
                         from generate_series(coalesce($2::date, current_date - 29), coalesce($3::date, current_date), interval '1 day') d order by 1`, p),
        () => c.query(`select m.codigo, m.marca || ' ' || m.modelo modelo, sum(a.paginas)::bigint paginas, round(sum(a.paginas) / nullif(sum(a.horas), 0)) pph
                         from apontamentos a join maquinas m on m.id = a.maquina_id where ${base} group by 1, 2 order by 3 desc`, p),
        () => c.query(`select u.nome, u.funcao, sum(a.paginas)::bigint paginas, count(distinct a.data)::int dias
                         from apontamentos a join usuarios_nomes u on u.id = a.operador_id where ${base} group by 1, 2 order by 3 desc`, p),
        () => c.query(`select meta_diaria from projetos where id = $1`, [id]),
      ]);
      return { por_dia: dias.rows.map((d) => ({ ...d, meta: meta.rows[0]?.meta_diaria ?? null })), maquinas: maquinas.rows, pessoas: pessoas.rows };
    });
  });

  // configura o painel público (link secreto, só leitura)
  app.post('/api/projetos/:id/painel', async (req) => {
    const { id } = req.params as { id: string };
    const b = z.object({
      ativo: z.boolean(),
      titulo: z.string().trim().max(120).optional().default(''),
      subtitulo: z.string().trim().max(160).optional().default(''),
      blocos: z.record(z.string(), z.boolean()).optional().default({}),
      pessoas: z.array(z.string().uuid()).max(200).optional().default([]),
      logo: z.string().max(1_500_000, 'Logo muito grande (máximo 1 MB)').nullable().optional(),
    }).parse(req.body);
    if (b.logo && !/^data:image\/(png|jpe?g|svg\+xml|webp|gif);base64,/.test(b.logo)) throw new ErroHttp(400, 'Logo: envie uma imagem PNG, JPG, SVG ou WebP');
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'projetos', 'editar');
      const cfg = { titulo: b.titulo, subtitulo: b.subtitulo, blocos: b.blocos, pessoas: b.pessoas };
      const r = await c.query(`update projetos set painel_ativo = $2, painel_config = $3::jsonb, logo = case when $5 then $4 else logo end
                                where id = $1 returning painel_token, painel_ativo`, [id, b.ativo, JSON.stringify(cfg), b.logo ?? null, b.logo !== undefined]);
      if (!r.rowCount) throw new ErroHttp(404, 'Projeto não encontrado');
      return r.rows[0];
    });
  });

  app.post('/api/projetos/:id/painel/novo-link', async (req) => {
    const { id } = req.params as { id: string };
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'projetos', 'editar');
      const r = await c.query(`update projetos set painel_token = app.novo_token() where id = $1 returning painel_token, painel_ativo`, [id]);
      if (!r.rowCount) throw new ErroHttp(404, 'Projeto não encontrado');
      return r.rows[0];
    });
  });

  // painel público: sem login, só com o link secreto; nada além do que foi escolhido
  app.get('/api/publico/painel/:token', async (req, reply) => {
    const { token } = req.params as { token: string };
    if (!/^[0-9a-f]{32,128}$/.test(token)) throw new ErroHttp(404, 'Painel não encontrado');
    const d = await semContexto(async (c) => (await c.query(`select app.painel_publico($1) d`, [token])).rows[0].d);
    if (!d) throw new ErroHttp(404, 'Painel não encontrado ou desativado');
    reply.header('cache-control', 'no-store');
    return d;
  });

  // ---------------------------------------------------------------- painel de produtividade (7.5)
  app.get('/api/producao/painel', async (req) => {
    const q = req.query as { de?: string; ate?: string; contrato_id?: string; projeto_id?: string };
    const de = /^\d{4}-\d{2}-\d{2}$/.test(q.de ?? '') ? q.de : null;
    const ate = /^\d{4}-\d{2}-\d{2}$/.test(q.ate ?? '') ? q.ate : null;
    const contrato = q.contrato_id && ehUuid(q.contrato_id) ? q.contrato_id : null;
    const projeto = q.projeto_id && ehUuid(q.projeto_id) ? q.projeto_id : null;
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'producao');
      const p = [de ?? null, ate ?? null, contrato, projeto];
      const base = `a.data between coalesce($1::date, current_date - 29) and coalesce($2::date, current_date) and not a.arquivado
                    and ($3::uuid is null or a.contrato_id = $3) and ($4::uuid is null or a.projeto_id = $4)`;
      const [tot, porDia, operadores, maquinas, projetos] = await emSequencia([
        () => c.query(`select coalesce(sum(paginas), 0)::bigint paginas, coalesce(sum(horas), 0) horas, count(distinct operador_id)::int operadores,
                              round(sum(paginas) / nullif(sum(horas), 0)) pph from apontamentos a where ${base}`, p),
        () => c.query(`select d::date dia, coalesce((select sum(paginas) from apontamentos a where a.data = d::date and ${base}), 0)::bigint paginas
                         from generate_series(coalesce($1::date, current_date - 29), coalesce($2::date, current_date), interval '1 day') d order by 1`, p),
        () => c.query(`select u.id, u.nome, u.funcao, sum(a.paginas)::bigint paginas, round(sum(a.paginas) / nullif(sum(a.horas), 0)) pph,
                              count(distinct a.data)::int dias, u.meta_diaria_paginas meta,
                              round(sum(a.paginas)::numeric / nullif(count(distinct a.data), 0)) media_dia
                         from apontamentos a join usuarios_nomes u on u.id = a.operador_id where ${base}
                        group by u.id, u.nome, u.funcao, u.meta_diaria_paginas order by 4 desc`, p),
        () => c.query(`select m.id, m.codigo, m.capacidade_hora, sum(a.paginas)::bigint paginas, round(sum(a.paginas) / nullif(sum(a.horas), 0)) pph
                         from apontamentos a join maquinas m on m.id = a.maquina_id where ${base}
                        group by m.id, m.codigo, m.capacidade_hora order by 4 desc`, p),
        () => c.query(`select pj.id, pj.nome, pj.cidade, pj.uf, pj.meta_diaria, sum(a.paginas)::bigint paginas,
                              round(sum(a.paginas)::numeric / nullif(count(distinct a.data), 0)) media_dia
                         from apontamentos a join projetos pj on pj.id = a.projeto_id where ${base}
                        group by pj.id, pj.nome, pj.cidade, pj.uf, pj.meta_diaria order by 6 desc`, p),
      ]);
      return { totais: tot.rows[0], por_dia: porDia.rows, operadores: operadores.rows, maquinas: maquinas.rows, projetos: projetos.rows };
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
