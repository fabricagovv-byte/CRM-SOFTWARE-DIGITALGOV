// Comercial (Módulo 3: funil, simulador, propostas) e Licitações (Módulo 4: radar, triagem, kanban, calendário, sessão).
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { comContexto, emSequencia, ErroHttp, exigirPermissao } from '../db.js';
import { podeVerValores } from '../lib/lista.js';
import { executarRadar } from '../lib/radar.js';

const ETAPAS_FUNIL = ['Prospecção', 'Qualificação', 'Proposta/Licitação', 'Negociação', 'Ganho', 'Perdido'] as const;

// fator de produtividade por tipo de documento (3.3)
const FATOR_DOC: Record<string, number> = { 'A4 solto': 1, 'Encadernado': 0.65, 'Grande formato': 0.35, 'Frágil': 0.45 };

export const entradaSimulador = z.object({
  paginas: z.coerce.number().int().positive('Informe a quantidade de páginas'),
  tipo_documento: z.enum(['A4 solto', 'Encadernado', 'Grande formato', 'Frágil']).default('A4 solto'),
  pct_preparacao: z.coerce.number().min(0).max(100).default(30),
  campos_indexacao: z.coerce.number().int().min(0).max(50).default(3),
  paginas_por_documento: z.coerce.number().int().positive().default(20),
  local: z.enum(['Sede do cliente', 'DigitalGov']).default('DigitalGov'),
  prazo_meses: z.coerce.number().positive('Informe o prazo').max(120),
  distancia_km: z.coerce.number().min(0).default(0),
  parametros: z.record(z.string(), z.coerce.number()).optional(),
});
export type EntradaSimulador = z.infer<typeof entradaSimulador>;

export function simular(e: EntradaSimulador, p: Record<string, number>) {
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const prod = p.produtividade_hora * FATOR_DOC[e.tipo_documento];
  const horasDigitalizacao = e.paginas / prod;
  const horasPreparacao = (e.paginas * e.pct_preparacao / 100) / (p.produtividade_hora * 0.75);
  const horasIndexacao = (e.paginas / e.paginas_por_documento) * e.campos_indexacao * 4 / 3600;
  const horasTotal = horasDigitalizacao + horasPreparacao + horasIndexacao;
  const diasUteis = Math.ceil(e.prazo_meses * 21);
  const horasPorPessoa = diasUteis * p.horas_dia;
  const maquinas = Math.max(1, Math.ceil(horasDigitalizacao / horasPorPessoa));
  const operadores = Math.max(1, Math.ceil(horasTotal / horasPorPessoa));
  const custoMaoObra = horasTotal * p.custo_hora_operador;
  const custoMaquinas = e.paginas * p.custo_pagina_maquina;
  const custoDeslocamento = e.local === 'Sede do cliente' ? e.distancia_km * 2 * diasUteis * p.custo_km : 0;
  const custoTotal = custoMaoObra + custoMaquinas + custoDeslocamento;
  const divisor = 1 - (p.impostos_pct + p.margem_pct) / 100;
  if (divisor <= 0.05) throw new ErroHttp(400, 'Impostos + margem não podem passar de 95%');
  const precoTotal = custoTotal / divisor;
  return {
    maquinas, operadores, dias_uteis: diasUteis,
    horas: { digitalizacao: r2(horasDigitalizacao), preparacao: r2(horasPreparacao), indexacao: r2(horasIndexacao), total: r2(horasTotal) },
    composicao: [
      { item: 'Mão de obra', valor: r2(custoMaoObra) },
      { item: 'Máquinas', valor: r2(custoMaquinas) },
      { item: 'Deslocamento', valor: r2(custoDeslocamento) },
      { item: 'Impostos', valor: r2(precoTotal * p.impostos_pct / 100) },
      { item: 'Margem', valor: r2(precoTotal * p.margem_pct / 100) },
    ],
    custo_total: r2(custoTotal),
    custo_pagina: Math.round(custoTotal / e.paginas * 10000) / 10000,
    preco_pagina: Math.round(precoTotal / e.paginas * 10000) / 10000,
    preco_total: r2(precoTotal),
    margem_valor: r2(precoTotal * p.margem_pct / 100),
    margem_pct: p.margem_pct,
  };
}

const STATUS_LIC = ['Encontrada', 'Em análise', 'Participar', 'Talvez', 'Descartada', 'Em preparação', 'Proposta enviada', 'Em sessão',
  'Habilitação', 'Vencedora', 'Perdida', 'Desclassificada', 'Deserta', 'Fracassada', 'Revogada', 'Homologada', 'Contrato criado'] as const;
// colunas do kanban (4.1) → status que cada uma reúne
const COLUNAS_LIC: [string, string[]][] = [
  ['Encontradas', ['Encontrada']], ['Em análise', ['Em análise', 'Talvez']], ['Vamos participar', ['Participar']],
  ['Em preparação', ['Em preparação', 'Proposta enviada']], ['Sessão', ['Em sessão']], ['Habilitação/Recurso', ['Habilitação']],
  ['Resultado', ['Vencedora', 'Homologada', 'Perdida', 'Desclassificada', 'Deserta', 'Fracassada', 'Revogada', 'Contrato criado']],
];

export async function rotasComercial(app: FastifyInstance) {
  // ================================================================ FUNIL (3.1)
  app.get('/api/funil', async (req) => {
    const q = req.query as { responsavel?: string; cliente?: string };
    return comContexto(req, async (c, u) => {
      await exigirPermissao(c, 'funil');
      const valores = podeVerValores(u);
      const r = await c.query(`
        select o.id, o.titulo, o.etapa_funil, o.ordem, ${valores ? 'o.valor_estimado' : 'null::numeric valor_estimado'}, o.paginas_estimadas,
               o.proximo_passo, o.data_proximo_passo, o.motivo_perda, o.cliente_id,
               coalesce(cl.nome_fantasia, cl.razao_social) cliente, u.nome responsavel, o.responsavel_id,
               o.data_proximo_passo < current_date atrasado
          from oportunidades o join clientes cl on cl.id = o.cliente_id left join usuarios_nomes u on u.id = o.responsavel_id
         where not o.arquivado and ($1::uuid is null or o.responsavel_id = $1) and ($2::uuid is null or o.cliente_id = $2)
           and (o.etapa_funil not in ('Ganho', 'Perdido') or o.atualizado_em > now() - interval '90 days')
         order by o.ordem, o.atualizado_em desc`, [q.responsavel || null, q.cliente || null]);
      return ETAPAS_FUNIL.map((etapa) => {
        const cartoes = r.rows.filter((o) => o.etapa_funil === etapa);
        return { etapa, quantidade: cartoes.length, valor: valores ? cartoes.reduce((s, o) => s + Number(o.valor_estimado ?? 0), 0) : null, cartoes };
      });
    });
  });

  app.post('/api/oportunidades/:id/mover', async (req) => {
    const { id } = req.params as { id: string };
    const b = z.object({ etapa: z.enum(ETAPAS_FUNIL), motivo_perda: z.string().optional(), antes_de: z.string().uuid().nullish() }).parse(req.body);
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'funil', 'editar');
      // ordem: coloca antes do cartão indicado (ou no fim da coluna)
      const ordem = b.antes_de
        ? Number((await c.query(`select ordem from oportunidades where id = $1`, [b.antes_de])).rows[0]?.ordem ?? 0) - 1
        : Number((await c.query(`select coalesce(max(ordem), 0) + 1 m from oportunidades where etapa_funil = $1`, [b.etapa])).rows[0].m);
      const r = await c.query(`update oportunidades set etapa_funil = $2, motivo_perda = coalesce($3, motivo_perda), ordem = $4 where id = $1 returning id`,
        [id, b.etapa, b.etapa === 'Perdido' ? b.motivo_perda || null : null, ordem]);
      if (!r.rowCount) throw new ErroHttp(404, 'Oportunidade não encontrada');
      // renumera a coluna para manter a ordem em inteiros
      await c.query(`update oportunidades o set ordem = x.n from (select id, row_number() over (order by ordem, atualizado_em desc) * 2 n
                       from oportunidades where etapa_funil = $1 and not arquivado) x where o.id = x.id and o.ordem <> x.n`, [b.etapa]);
      return { ok: true };
    });
  });

  // ================================================================ SIMULADOR (3.3)
  async function parametrosSimulador(c: pg.PoolClient) {
    const r = await c.query(`select replace(chave, 'simulador.', '') k, (valor #>> '{}')::numeric v from configuracoes where chave like 'simulador.%'`);
    return Object.fromEntries(r.rows.map((x) => [x.k, Number(x.v)])) as Record<string, number>;
  }

  app.get('/api/simulador/parametros', async (req) => comContexto(req, async (c) => {
    await exigirPermissao(c, 'propostas');
    return parametrosSimulador(c);
  }));

  app.post('/api/simulador', async (req) => {
    const b = entradaSimulador.extend({
      salvar: z.object({ proposta_id: z.string().uuid().optional(), licitacao_id: z.string().uuid().optional() }).optional(),
    }).parse(req.body);
    return comContexto(req, async (c, u) => {
      await exigirPermissao(c, 'propostas');
      const base = await parametrosSimulador(c);
      // só o ADM ajusta parâmetros na própria simulação; os demais usam os configurados
      const p = { ...base, ...(u.perfil === 'ADM' ? b.parametros ?? {} : {}) };
      const resultado = simular(b, p);
      let simulacao_id: string | undefined;
      if (b.salvar) {
        const { salvar, ...entrada } = b;
        simulacao_id = (await c.query(`insert into simulacoes (entrada, resultado, proposta_id, licitacao_id) values ($1, $2, $3, $4) returning id`,
          [{ ...entrada, parametros: p }, resultado, salvar.proposta_id ?? null, salvar.licitacao_id ?? null])).rows[0].id;
        if (salvar.licitacao_id) {
          await c.query(`update licitacoes set preco_ideal = $2, paginas_estimadas = coalesce(paginas_estimadas, $3) where id = $1`,
            [salvar.licitacao_id, resultado.preco_pagina, b.paginas]);
        }
        if (salvar.proposta_id) {
          await c.query(`insert into itens_proposta (proposta_id, servico, unidade, quantidade, valor_unitario)
                         values ($1, $2, 'página', $3, $4)`,
            [salvar.proposta_id, `Digitalização de documentos (${b.tipo_documento.toLowerCase()})`, b.paginas, resultado.preco_pagina]);
        }
      }
      return { ...resultado, parametros: u.perfil === 'SUPORTE' ? undefined : p, simulacao_id };
    });
  });

  // ================================================================ PROPOSTAS (3.4)
  app.post('/api/propostas/:id/status', async (req) => {
    const { id } = req.params as { id: string };
    const b = z.object({ status: z.enum(['Rascunho', 'Enviada', 'Aprovada', 'Recusada', 'Expirada']) }).parse(req.body);
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'propostas', b.status === 'Aprovada' ? 'aprovar' : 'editar');
      const p = (await c.query(`select status, valor_total from propostas where id = $1`, [id])).rows[0];
      if (!p) throw new ErroHttp(404, 'Proposta não encontrada');
      if (b.status !== 'Rascunho' && Number(p.valor_total) <= 0) throw new ErroHttp(400, 'Inclua ao menos um item na proposta');
      const ok: Record<string, string[]> = {
        Rascunho: ['Enviada', 'Aprovada'], 'Aguardando aprovação': ['Enviada', 'Aprovada', 'Rascunho'],
        Enviada: ['Aprovada', 'Recusada', 'Expirada', 'Rascunho'], Recusada: ['Rascunho'], Expirada: ['Rascunho'], Aprovada: [],
      };
      if (!ok[p.status]?.includes(b.status)) throw new ErroHttp(400, `Não é possível passar de "${p.status}" para "${b.status}"`);
      const r = await c.query(`update propostas set status = $2 where id = $1 returning status`, [id, b.status]);
      return { status: r.rows[0].status, aguardando: r.rows[0].status === 'Aguardando aprovação' };
    });
  });

  app.post('/api/propostas/:id/duplicar', async (req) => {
    const { id } = req.params as { id: string };
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'propostas', 'criar');
      const r = await c.query(`
        insert into propostas (cliente_id, contato_id, oportunidade_id, licitacao_id, validade, modelo_id, condicoes_pagamento, prazo_execucao, observacoes)
        select cliente_id, contato_id, oportunidade_id, licitacao_id, current_date + (validade - data), modelo_id, condicoes_pagamento, prazo_execucao, observacoes
          from propostas where id = $1 returning id`, [id]);
      if (!r.rowCount) throw new ErroHttp(404, 'Proposta não encontrada');
      await c.query(`insert into itens_proposta (proposta_id, servico, unidade, quantidade, valor_unitario, desconto)
                     select $2, servico, unidade, quantidade, valor_unitario, desconto from itens_proposta where proposta_id = $1 and not arquivado`,
        [id, r.rows[0].id]);
      return { id: r.rows[0].id };
    });
  });

  // ================================================================ LICITAÇÕES (4)
  // caixa de entrada do radar
  app.get('/api/licitacoes/radar', async (req) => comContexto(req, async (c, u) => {
    await exigirPermissao(c, 'licitacoes');
    const valores = podeVerValores(u);
    return (await c.query(`
      select l.id, l.codigo, l.nota_aderencia, l.orgao_nome, l.uf, l.cidade, l.modalidade, l.objeto,
             ${valores ? 'l.valor_estimado, l.preco_pagina_implicito' : 'null::numeric valor_estimado, null::numeric preco_pagina_implicito'},
             l.data_abertura, (l.data_abertura::date - current_date) dias_restantes, f.nome fonte, l.link, l.criado_em
        from licitacoes l left join fontes_licitacao f on f.id = l.fonte_id
       where not l.arquivado and l.status = 'Encontrada'
       order by l.nota_aderencia desc nulls last, l.data_abertura nulls last limit 300`)).rows;
  }));

  app.post('/api/licitacoes/radar/buscar', async (req) => comContexto(req, async (c, u) => {
    if (u.perfil === 'SUPORTE') throw new ErroHttp(403, 'Seu perfil não executa o radar');
    return executarRadar(c);
  }));

  app.get('/api/licitacoes/kanban', async (req) => comContexto(req, async (c, u) => {
    await exigirPermissao(c, 'licitacoes');
    const valores = podeVerValores(u);
    const r = await c.query(`
      select l.id, l.codigo, l.status, l.orgao_nome, l.uf, l.objeto, l.nota_aderencia, l.data_abertura,
             ${valores ? 'l.valor_estimado' : 'null::numeric valor_estimado'}, u.nome responsavel,
             (select round(100.0 * count(*) filter (where status in ('Concluído', 'Não se aplica')) / nullif(count(*), 0))
                from checklist_licitacao k where k.licitacao_id = l.id and not k.arquivado) checklist_pct
        from licitacoes l left join usuarios_nomes u on u.id = l.responsavel_id
       where not l.arquivado and l.status not in ('Descartada')
         and (l.status not in ('Perdida', 'Desclassificada', 'Deserta', 'Fracassada', 'Revogada', 'Contrato criado') or l.atualizado_em > now() - interval '60 days')
       order by l.data_abertura nulls last`);
    return COLUNAS_LIC.map(([coluna, status]) => ({ coluna, status, cartoes: r.rows.filter((l) => status.includes(l.status)) }));
  }));

  app.get('/api/licitacoes/calendario', async (req) => {
    const q = z.object({ inicio: z.string(), fim: z.string() }).parse(req.query);
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'licitacoes');
      return (await c.query(`
        select l.id, l.codigo, l.orgao_nome, l.status, x.evento, x.data
          from licitacoes l cross join lateral (values ('Abertura', l.data_abertura), ('Esclarecimento', l.limite_esclarecimento),
                 ('Impugnação', l.limite_impugnacao), ('Visita técnica', l.visita_tecnica), ('Recurso', l.prazo_recurso)) x(evento, data)
         where not l.arquivado and l.status not in ('Descartada', 'Encontrada') and x.data is not null
           and x.data >= $1::date and x.data < $2::date + 1
         order by x.data`, [q.inicio, q.fim])).rows;
    });
  });

  // triagem da caixa de entrada e mudança de status (4.4)
  app.post('/api/licitacoes/:id/status', async (req) => {
    const { id } = req.params as { id: string };
    const b = z.object({
      status: z.enum(STATUS_LIC), motivo: z.string().trim().optional(), vencedor: z.string().optional(),
      valor_vencedor: z.coerce.number().optional(), resultado: z.string().optional(), responsavel_id: z.string().uuid().optional(),
    }).parse(req.body);
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'licitacoes', 'editar');
      if (b.status === 'Contrato criado') throw new ErroHttp(400, 'Use "Criar contrato": o status muda sozinho quando o contrato é salvo');
      if (['Perdida', 'Desclassificada'].includes(b.status) && !b.motivo) throw new ErroHttp(400, 'Informe o motivo');
      const r = await c.query(`
        update licitacoes set status = $2, motivo_perda = coalesce($3, motivo_perda), vencedor = coalesce($4, vencedor),
               valor_vencedor = coalesce($5, valor_vencedor), resultado = coalesce($6, resultado),
               responsavel_id = coalesce($7, responsavel_id, case when $2 in ('Participar', 'Em análise') then app.usuario_id() end)
         where id = $1 returning status`,
        [id, b.status, b.motivo ?? null, b.vencedor ?? null, b.valor_vencedor ?? null, b.resultado ?? null, b.responsavel_id ?? null]);
      if (!r.rowCount) throw new ErroHttp(404, 'Licitação não encontrada');
      // "Vamos participar" (4.5): tarefa de preparação e evento da sessão na agenda
      if (b.status === 'Participar') {
        const l = (await c.query(`select codigo, objeto, data_abertura, coalesce(responsavel_id, app.usuario_id()) resp from licitacoes where id = $1`, [id])).rows[0];
        await c.query(`insert into tarefas (titulo, tabela, registro_id, responsavel_id, prazo, prioridade, origem)
                       select $1, 'licitacoes', $2, $3, coalesce(($4::timestamptz)::date - 2, current_date + 3), 'Alta', 'licitacao'
                        where not exists (select 1 from tarefas where tabela = 'licitacoes' and registro_id = $2 and origem = 'licitacao')`,
          [`Preparar documentos e proposta — ${l.codigo}`, id, l.resp, l.data_abertura]);
        if (l.data_abertura) {
          await c.query(`insert into eventos_agenda (titulo, tipo, inicio, tabela, registro_id, participantes)
                         select $1, 'Sessão de licitação', $2, 'licitacoes', $3, array[$4::uuid]
                          where not exists (select 1 from eventos_agenda where tabela = 'licitacoes' and registro_id = $3 and tipo = 'Sessão de licitação')`,
            [`Sessão ${l.codigo}: ${String(l.objeto).slice(0, 80)}`, l.data_abertura, id, l.resp]);
        }
      }
      return { status: r.rows[0].status };
    });
  });

  // sessão: lances e calculadora de margem (4.3)
  app.get('/api/licitacoes/:id/sessao', async (req) => {
    const { id } = req.params as { id: string };
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'licitacoes');
      const [l, lances] = await emSequencia([
        () => c.query(`select preco_ideal, preco_minimo, preco_minimo_aprovado_por is not null minimo_aprovado, paginas_estimadas, valor_estimado
                         from licitacoes where id = $1`, [id]),
        () => c.query(`select x.id, x.nosso, x.valor, x.data_hora, co.razao_social concorrente
                         from lances x left join concorrentes co on co.id = x.concorrente_id
                        where x.licitacao_id = $1 and not x.arquivado order by x.data_hora`, [id]),
      ]);
      const lic = l.rows[0];
      if (!lic) throw new ErroHttp(404, 'Licitação não encontrada');
      const pag = Number(lic.paginas_estimadas) || null;
      const melhor = lances.rows.reduce<number | null>((m, x) => (m == null || Number(x.valor) < m ? Number(x.valor) : m), null);
      const minimoTotal = pag && lic.preco_minimo ? Number(lic.preco_minimo) * pag : null;
      return {
        ...lic, lances: lances.rows, melhor_lance: melhor,
        melhor_lance_pagina: melhor && pag ? Math.round(melhor / pag * 10000) / 10000 : null,
        preco_minimo_total: minimoTotal,
        alerta_minimo: melhor != null && minimoTotal != null && melhor <= minimoTotal * 1.05,
      };
    });
  });

  // concorrentes com participações, vitórias e preço médio (4.6)
  app.get('/api/concorrentes/estatisticas', async (req) => comContexto(req, async (c) => {
    await exigirPermissao(c, 'licitacoes');
    return (await c.query(`
      select co.id, co.razao_social, co.cnpj, count(distinct x.licitacao_id)::int participacoes,
             count(distinct l.id) filter (where app.norm(l.vencedor) = app.norm(co.razao_social))::int vitorias,
             round(avg(x.valor / nullif(l.paginas_estimadas, 0)), 4) preco_medio_pagina
        from concorrentes co left join lances x on x.concorrente_id = co.id and not x.arquivado
        left join licitacoes l on l.id = x.licitacao_id
       where not co.arquivado group by co.id order by participacoes desc, co.razao_social`)).rows;
  }));

  // certidões com situação calculada (Válida / Vence em breve / Vencida)
  app.get('/api/certidoes/situacao', async (req) => comContexto(req, async (c) => {
    await exigirPermissao(c, 'licitacoes');
    return (await c.query(`
      select id, tipo, orgao_emissor, numero, emissao, validade, anexo_id, (validade - current_date) dias,
             case when validade < current_date then 'Vencida' when validade <= current_date + 30 then 'Vence em breve' else 'Válida' end situacao
        from certidoes where not arquivado order by validade`)).rows;
  }));
}
