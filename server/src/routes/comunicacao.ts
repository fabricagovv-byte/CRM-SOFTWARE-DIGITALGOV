// Dashboard por perfil (Módulo 1), Central de avisos (12), Tarefas e Agenda (13).
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { comContexto, emSequencia, ErroHttp, exigirPermissao, pode, type Usuario } from '../db.js';

const vazio = (rows: unknown[] = []) => ({ rows }) as unknown as pg.QueryResult;

export interface FiltroPainel { inicio: string; fim: string; cliente?: string | null; contrato?: string | null }

export function periodoPadrao(q: Record<string, string | undefined>): FiltroPainel {
  const hoje = new Date().toISOString().slice(0, 10);
  const ini = hoje.slice(0, 8) + '01';
  const ok = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : undefined);
  const uuid = (s?: string) => (s && /^[0-9a-f-]{36}$/i.test(s) ? s : null);
  return { inicio: ok(q.inicio) ?? ini, fim: ok(q.fim) ?? hoje, cliente: uuid(q.cliente), contrato: uuid(q.contrato) };
}

/** Blocos de negócio do dashboard, por perfil (tudo calculado no banco e filtrado por RLS). */
export async function painelNegocio(c: pg.PoolClient, u: Usuario, f: FiltroPainel) {
  const P = [f.inicio, f.fim, f.cliente, f.contrato];
  // todas as consultas com P declaram os 4 parâmetros (nem todas usam todos)
  const T = (sql: string) => `with _p as (select $1::date, $2::date, $3::uuid, $4::uuid) ${sql}`;
  // filtros reaproveitados: contrato (alias ct) e apontamento (alias a)
  const fCt = `($3::uuid is null or ct.cliente_id = $3) and ($4::uuid is null or ct.id = $4)`;
  const out: Record<string, unknown> = { filtro: f };

  const [prodHoje, prodDia, metaGeral] = await emSequencia([
    () => c.query(T(`select coalesce(sum(a.paginas), 0)::bigint n from apontamentos a left join contratos ct on ct.id = a.contrato_id
                    where not a.arquivado and a.data = current_date and ${fCt}
                      and (app.perfil() <> 'SUPORTE' or a.operador_id = app.usuario_id())`), P),
    () => c.query(T(`select d::date dia, coalesce((select sum(a.paginas) from apontamentos a left join contratos ct on ct.id = a.contrato_id
                     where not a.arquivado and a.data = d::date and ${fCt}
                       and (app.perfil() <> 'SUPORTE' or a.operador_id = app.usuario_id())), 0)::bigint paginas
                     from generate_series($1::date, $2::date, interval '1 day') d order by 1`), P),
    () => c.query(T(`select coalesce(sum(coalesce(p.meta_diaria, 0)), 0)::bigint n from projetos p join contratos ct on ct.id = p.contrato_id
                     where p.status = 'Em andamento' and not p.arquivado and ct.status in ('Ativo', 'Em renovação') and ${fCt}`), P),
  ]);
  const meta = u.perfil === 'SUPORTE' ? Number(u.meta_diaria_paginas ?? 0) : Number(metaGeral.rows[0].n);
  out.producao = { hoje: Number(prodHoje.rows[0].n), meta_dia: meta, por_dia: prodDia.rows.map((x) => ({ ...x, meta })) };

  if (u.perfil === 'SUPORTE') {
    const [projetos, tarefas, avisos] = await emSequencia([
      () => c.query(`select p.id, p.nome, p.cidade, p.uf, p.meta_diaria, r.paginas_hoje, ct.numero contrato,
                            (select coalesce(sum(a.paginas), 0) from apontamentos a where a.projeto_id = p.id and a.operador_id = app.usuario_id() and a.data = current_date and not a.arquivado)::bigint minhas_hoje
                       from projetos p join projetos_resumo r on r.id = p.id join contratos ct on ct.id = p.contrato_id
                      where not p.arquivado and p.status in ('Planejado', 'Em andamento')
                        and (p.responsavel_id = app.usuario_id()
                             or exists (select 1 from projeto_equipe e where e.projeto_id = p.id and e.usuario_id = app.usuario_id() and not e.arquivado)
                             or exists (select 1 from apontamentos a where a.projeto_id = p.id and a.operador_id = app.usuario_id() and a.data > current_date - 7))
                      order by p.cidade, p.nome limit 20`),
      () => c.query(`select id, titulo, prazo, prioridade, status, prazo < current_date atrasada from tarefas
                      where responsavel_id = app.usuario_id() and status <> 'Feita' and not arquivado order by prazo limit 15`),
      () => c.query(`select id, tipo, prioridade, mensagem, tabela, registro_id, criado_em from avisos
                      where status <> 'Resolvido' and not arquivado and (adiado_ate is null or adiado_ate <= current_date)
                      order by criado_em desc limit 10`),
    ]);
    Object.assign(out, { meus_projetos: projetos.rows, minhas_tarefas: tarefas.rows, meus_avisos: avisos.rows });
    return out;
  }

  // ---------------- ADM e GERENTE
  const [porMaquina, porOperador, saldos, porProjeto, medicoesAprovar, licitacoes, avisos] = await emSequencia([
    () => c.query(T(`select coalesce(m.codigo, '—') maquina, sum(a.paginas)::bigint paginas from apontamentos a left join maquinas m on m.id = a.maquina_id
                     left join contratos ct on ct.id = a.contrato_id
                    where not a.arquivado and a.data between $1 and $2 and ${fCt} group by 1 order by 2 desc limit 10`), P),
    () => c.query(T(`select u.nome operador, sum(a.paginas)::bigint paginas, max(u.meta_diaria_paginas) meta_dia from apontamentos a
                     join usuarios_nomes u on u.id = a.operador_id left join contratos ct on ct.id = a.contrato_id
                    where not a.arquivado and a.data between $1 and $2 and ${fCt} group by 1 order by 2 desc limit 10`), P),
    () => c.query(T(`select s.id, s.codigo, s.numero, coalesce(cl.nome_fantasia, cl.razao_social) cliente, s.pct_consumido, s.saldo_paginas,
                          s.paginas_totais, s.previsao_termino, s.dias_para_vencer
                     from contratos_saldo s join clientes cl on cl.id = s.cliente_id join contratos ct on ct.id = s.id
                    where s.status in ('Ativo', 'Em renovação') and not ct.arquivado and ${fCt}
                    order by s.pct_consumido desc nulls last limit 15`), P),
    () => c.query(T(`select p.id, p.nome, p.cidade, p.uf, p.meta_diaria, r.paginas_hoje, r.media_diaria,
                            coalesce((select sum(a.paginas) from apontamentos a where a.projeto_id = p.id and not a.arquivado and a.data between $1 and $2), 0)::bigint paginas
                       from projetos p join projetos_resumo r on r.id = p.id join contratos ct on ct.id = p.contrato_id
                      where not p.arquivado and p.status = 'Em andamento' and ${fCt} order by 8 desc limit 12`), P),
    () => c.query(T(`select m.id, m.codigo, ct.numero contrato, m.periodo_fim, m.valor_bruto, m.status from medicoes m join contratos ct on ct.id = m.contrato_id
                    where not m.arquivado and m.status in ('Enviada para aprovação', 'Contestada') and ${fCt} order by m.criado_em limit 10`), P),
    () => c.query(`select id, codigo, orgao_nome, objeto, data_abertura, status from licitacoes
                    where not arquivado and data_abertura between now() and now() + interval '7 days'
                      and status in ('Participar', 'Em preparação', 'Proposta enviada', 'Em sessão') order by data_abertura limit 10`),
    () => c.query(`select id, tipo, prioridade, mensagem, tabela, registro_id, criado_em from avisos
                    where status <> 'Resolvido' and not arquivado and prioridade in ('Crítica', 'Alta')
                      and (adiado_ate is null or adiado_ate <= current_date)
                    order by case prioridade when 'Crítica' then 0 else 1 end, criado_em desc limit 10`),
  ]);
  Object.assign(out, {
    producao_maquina: porMaquina.rows, producao_operador: porOperador.rows, saldos_contratos: saldos.rows,
    producao_projetos: porProjeto.rows,
    medicoes_aprovar: medicoesAprovar.rows, licitacoes_semana: licitacoes.rows, avisos_criticos: avisos.rows,
  });

  // valores: GERENTE vê o que a matriz permitir; ADM vê tudo
  const [mes, mesAnterior, faturamento12, aFaturar, receber, recDesp, topMargem, vencidas] = await emSequencia([
    () => c.query(T(`select coalesce(sum(a.paginas), 0)::bigint n from apontamentos a left join contratos ct on ct.id = a.contrato_id
                    where not a.arquivado and a.data >= date_trunc('month', current_date) and ${fCt}`), P),
    () => c.query(T(`select coalesce(sum(a.paginas), 0)::bigint n from apontamentos a left join contratos ct on ct.id = a.contrato_id
                    where not a.arquivado and a.data >= date_trunc('month', current_date) - interval '1 month'
                      and a.data < date_trunc('month', current_date) - interval '1 month' + (current_date - date_trunc('month', current_date)::date + 1) * interval '1 day'
                      and ${fCt}`), P),
    () => c.query(T(`select to_char(m, 'YYYY-MM') mes, coalesce((select sum(n.valor_bruto) from notas_fiscais n left join contratos ct on ct.id = n.contrato_id
                     where n.status = 'Autorizada' and not n.arquivado and date_trunc('month', n.data_emissao) = m
                       and ($3::uuid is null or n.cliente_id = $3) and ($4::uuid is null or n.contrato_id = $4)), 0) valor
                     from generate_series(date_trunc('month', current_date) - interval '11 months', date_trunc('month', current_date), interval '1 month') m
                    order by m`), P),
    () => c.query(T(`select coalesce(sum(s.paginas_a_faturar * s.valor_pagina_atual), 0) valor, coalesce(sum(s.paginas_a_faturar), 0)::bigint paginas
                     from contratos_saldo s join contratos ct on ct.id = s.id where ${fCt}`), P),
    async () => (await pode(c, 'receber')) ? c.query(T(`
                   select coalesce(sum(r.valor_liquido - r.recebido), 0) a_receber,
                          coalesce(sum(r.valor_liquido - r.recebido) filter (where r.vencimento < current_date), 0) em_atraso
                     from contas_receber r where r.status in ('Aberta', 'Paga parcial') and not r.arquivado
                      and ($3::uuid is null or r.cliente_id = $3) and ($4::uuid is null or r.contrato_id = $4)`), P)
      : vazio([null]),
    async () => (await pode(c, 'dre')) ? c.query(`
                   select to_char(m, 'YYYY-MM') mes,
                          coalesce((select sum(recebido) from contas_receber where not arquivado and date_trunc('month', vencimento) = m), 0) receita,
                          coalesce((select sum(valor) from contas_pagar where not arquivado and status <> 'Cancelada' and date_trunc('month', vencimento) = m), 0) despesa
                     from generate_series(date_trunc('month', current_date) - interval '5 months', date_trunc('month', current_date), interval '1 month') m order by m`)
      : vazio(),
    async () => (await pode(c, 'dre')) ? c.query(`select codigo, numero, margem, margem_pct from contratos_margem where receita > 0 order by margem_pct desc nulls last limit 5`)
      : vazio(),
    async () => (await pode(c, 'receber')) ? c.query(`
                   select r.id, coalesce(cl.nome_fantasia, cl.razao_social) cliente, r.descricao, r.vencimento, r.valor_liquido - r.recebido saldo
                     from contas_receber r join clientes cl on cl.id = r.cliente_id
                    where r.status in ('Aberta', 'Paga parcial') and r.vencimento < current_date and not r.arquivado
                    order by r.vencimento limit 10`) : vazio(),
  ]);
  const pm = Number(mes.rows[0].n); const pa = Number(mesAnterior.rows[0].n);
  Object.assign(out, {
    paginas_mes: pm, variacao_mes_pct: pa > 0 ? Math.round((pm - pa) * 1000 / pa) / 10 : null,
    faturamento_12m: faturamento12.rows, faturado_mes: Number(faturamento12.rows.at(-1)?.valor ?? 0),
    a_faturar: aFaturar.rows[0], a_receber: receber.rows[0], receita_despesa: recDesp.rows,
    top_margem: topMargem.rows, faturas_vencidas: vencidas.rows,
  });
  if (u.perfil === 'ADM') {
    const [caixa, margem] = await emSequencia([
      () => c.query(`select coalesce(sum(saldo), 0) saldo from contas_bancarias_saldo`),
      () => c.query(`select round(avg(margem_pct), 1) media from contratos_margem where receita > 0`),
    ]);
    Object.assign(out, { saldo_caixa: Number(caixa.rows[0].saldo), margem_media: margem.rows[0].media });
  }
  if (u.perfil === 'GERENTE') {
    // valores financeiros fora da matriz do Gerente não aparecem
    if (!(await pode(c, 'receber'))) { delete out.faturamento_12m; delete out.faturado_mes; }
  }
  return out;
}

export async function rotasComunicacao(app: FastifyInstance) {
  // ================================================================ AVISOS (12)
  app.get('/api/avisos/contagem', async (req) => comContexto(req, async (c) => (await c.query(`
    select count(*) filter (where not (app.usuario_id() = any (lido_por)))::int nao_lidos,
           count(*) filter (where prioridade = 'Crítica')::int criticos
      from avisos where status <> 'Resolvido' and not arquivado and (adiado_ate is null or adiado_ate <= current_date)`)).rows[0]));

  app.get('/api/avisos', async (req) => {
    const q = req.query as { status?: string; prioridade?: string; tipo?: string; q?: string; limite?: string };
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'avisos');
      return (await c.query(`
        select a.id, a.tipo, a.prioridade, a.mensagem, a.tabela, a.registro_id, a.status, a.criado_em, a.adiado_ate,
               a.comentario_resolucao, a.resolvido_em, u.nome resolvido_por_nome, app.usuario_id() = any (a.lido_por) lido,
               coalesce(r.descricao, a.tipo) tipo_descricao
          from avisos a left join usuarios_nomes u on u.id = a.resolvido_por left join regras_aviso r on r.id = a.regra_id
         where not a.arquivado
           and (case coalesce($1, 'abertos') when 'abertos' then a.status <> 'Resolvido' and (a.adiado_ate is null or a.adiado_ate <= current_date)
                when 'adiados' then a.status <> 'Resolvido' and a.adiado_ate > current_date
                when 'resolvidos' then a.status = 'Resolvido' else true end)
           and ($2::text is null or a.prioridade = $2) and ($3::text is null or a.tipo = $3)
           and ($4::text is null or app.norm(a.mensagem) like '%' || app.norm($4) || '%')
         order by case a.prioridade when 'Crítica' then 0 when 'Alta' then 1 when 'Média' then 2 else 3 end, a.criado_em desc
         limit $5`, [q.status || null, q.prioridade || null, q.tipo || null, q.q || null, Math.min(Number(q.limite) || 200, 500)])).rows;
    });
  });

  app.post('/api/avisos/:id/lido', async (req) => {
    const { id } = req.params as { id: string };
    return comContexto(req, async (c) => {
      await c.query(`update avisos set lido_por = array_append(lido_por, app.usuario_id()), status = case when status = 'Novo' then 'Lido' else status end
                      where id = $1 and not (app.usuario_id() = any (lido_por))`, [id]);
      return { ok: true };
    });
  });

  app.post('/api/avisos/ler-todos', async (req) => comContexto(req, async (c) => {
    const r = await c.query(`update avisos set lido_por = array_append(lido_por, app.usuario_id()), status = case when status = 'Novo' then 'Lido' else status end
                              where status <> 'Resolvido' and not arquivado and not (app.usuario_id() = any (lido_por))`);
    return { lidos: r.rowCount };
  }));

  app.post('/api/avisos/:id/resolver', async (req) => {
    const { id } = req.params as { id: string };
    const b = z.object({ comentario: z.string().trim().max(1000).optional() }).parse(req.body ?? {});
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'avisos', 'editar');
      const r = await c.query(`update avisos set status = 'Resolvido', comentario_resolucao = $2 where id = $1 and status <> 'Resolvido' returning id`,
        [id, b.comentario || null]);
      if (!r.rowCount) throw new ErroHttp(404, 'Aviso não encontrado ou já resolvido');
      return { ok: true };
    });
  });

  app.post('/api/avisos/:id/adiar', async (req) => {
    const { id } = req.params as { id: string };
    const b = z.object({ ate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Informe a data') }).parse(req.body);
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'avisos', 'editar');
      if (b.ate <= new Date().toISOString().slice(0, 10)) throw new ErroHttp(400, 'Escolha uma data futura');
      const r = await c.query(`update avisos set adiado_ate = $2 where id = $1 and status <> 'Resolvido' returning id`, [id, b.ate]);
      if (!r.rowCount) throw new ErroHttp(404, 'Aviso não encontrado');
      return { ok: true };
    });
  });

  // ================================================================ TAREFAS (13)
  app.get('/api/tarefas/quadro', async (req) => {
    const q = req.query as { responsavel?: string; todas?: string };
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'tarefas');
      const r = await c.query(`
        select t.id, t.titulo, t.descricao, t.prazo, t.prioridade, t.status, t.tabela, t.registro_id, t.checklist, t.origem,
               t.responsavel_id, u.nome responsavel, t.prazo < current_date and t.status <> 'Feita' atrasada, t.concluida_em
          from tarefas t join usuarios_nomes u on u.id = t.responsavel_id
         where not t.arquivado and ($1::uuid is null or t.responsavel_id = $1)
           and ($2::boolean or t.responsavel_id = app.usuario_id())
           and (t.status <> 'Feita' or t.concluida_em > now() - interval '14 days')
         order by t.prazo, case t.prioridade when 'Crítica' then 0 when 'Alta' then 1 when 'Média' then 2 else 3 end`,
        [q.responsavel || null, q.todas === '1']);
      return ['A fazer', 'Fazendo', 'Feita'].map((status) => ({ status, cartoes: r.rows.filter((t) => t.status === status) }));
    });
  });

  app.post('/api/tarefas/:id/status', async (req) => {
    const { id } = req.params as { id: string };
    const b = z.object({ status: z.enum(['A fazer', 'Fazendo', 'Feita']) }).parse(req.body);
    return comContexto(req, async (c) => {
      const r = await c.query(`update tarefas set status = $2 where id = $1 returning id`, [id, b.status]);
      if (!r.rowCount) throw new ErroHttp(404, 'Tarefa não encontrada ou sem permissão');
      return { ok: true };
    });
  });

  // ================================================================ AGENDA (13): compromissos + prazos do sistema
  app.get('/api/agenda/eventos', async (req) => {
    const q = z.object({ inicio: z.string(), fim: z.string() }).parse(req.query);
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'tarefas');
      const partes: string[] = [`
        select 'evento' origem, e.id, e.titulo, e.tipo, e.inicio, e.fim, e.local, e.tabela, e.registro_id from eventos_agenda e
         where not e.arquivado and e.inicio < $2::date + 1 and coalesce(e.fim, e.inicio) >= $1::date`, `
        select 'tarefa', t.id, t.titulo, 'Tarefa', t.prazo::timestamptz, null, null, t.tabela, t.registro_id from tarefas t
         where not t.arquivado and t.status <> 'Feita' and t.prazo between $1::date and $2::date
           and (app.perfil() <> 'SUPORTE' or t.responsavel_id = app.usuario_id())`];
      if (await pode(c, 'licitacoes')) partes.push(`
        select 'licitacao', l.id, 'Abertura ' || l.codigo || ' — ' || coalesce(l.orgao_nome, ''), 'Sessão de licitação', l.data_abertura, null, null, 'licitacoes', l.id
          from licitacoes l where not l.arquivado and l.status in ('Participar', 'Em preparação', 'Proposta enviada', 'Em sessão')
           and l.data_abertura >= $1::date and l.data_abertura < $2::date + 1`);
      if (await pode(c, 'contratos')) partes.push(`
        select 'contrato', ct.id, 'Fim da vigência ' || ct.codigo || ' (' || ct.numero || ')', 'Vencimento', ct.fim::timestamptz, null, null, 'contratos', ct.id
          from contratos ct where not ct.arquivado and ct.status in ('Ativo', 'Em renovação') and ct.fim between $1::date and $2::date`);
      if (await pode(c, 'maquinas')) partes.push(`
        select 'manutencao', mn.id, 'Manutenção ' || m.codigo || ': ' || mn.problema, 'Manutenção', mn.abertura, mn.conclusao, null, 'maquinas', m.id
          from manutencoes mn join maquinas m on m.id = mn.maquina_id
         where not mn.arquivado and mn.abertura < $2::date + 1 and coalesce(mn.conclusao, now()) >= $1::date`);
      return (await c.query(`select * from (${partes.join(' union all ')}) x order by inicio`, [q.inicio, q.fim])).rows;
    });
  });
}
