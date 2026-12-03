// Medições, Notas fiscais, Financeiro e Renovações (Módulos 8, 9, 10 e 11).
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { comContexto, emSequencia, ErroHttp, exigirPermissao, pode } from '../db.js';
import { ehUuid, inserir, lerRegistro, recurso } from '../lib/recurso.js';

const fmtData = (d: string) => d.split('-').reverse().join('/');
const statusBody = z.object({ status: z.string(), motivo: z.string().trim().optional(), numero: z.string().trim().optional(), data_emissao: z.string().optional() });

export async function rotasFaturamento(app: FastifyInstance) {
  // ================================================================ MEDIÇÕES
  app.post('/api/medicoes/montar', async (req) => {
    const b = z.object({ contrato_id: z.string().uuid('Escolha o contrato'), periodo_inicio: z.string(), periodo_fim: z.string() }).parse(req.body);
    if (b.periodo_fim < b.periodo_inicio) throw new ErroHttp(400, 'O fim do período é anterior ao início');
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'medicoes', 'criar');
      const r = await c.query(`select app.montar_medicao($1, $2, $3, 'Manual') id`, [b.contrato_id, b.periodo_inicio, b.periodo_fim]);
      return { id: r.rows[0].id };
    });
  });

  // conferências automáticas (8.4)
  app.get('/api/medicoes/:id/conferencias', async (req) => {
    const { id } = req.params as { id: string };
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'medicoes');
      const m = (await c.query(`select * from medicoes where id = $1`, [id])).rows[0];
      if (!m) throw new ErroHttp(404, 'Medição não encontrada');
      const alertas: { nivel: 'erro' | 'alerta' | 'info'; texto: string }[] = [];
      const [emp, saldo, sobre, semCq, disponiveis] = await emSequencia([
        () => c.query(`select numero, valor - valor_utilizado saldo from empenhos where id = $1`, [m.empenho_id]),
        () => c.query(`select saldo_paginas, paginas_totais, paginas_anteriores_crm, paginas_medidas from contratos_saldo where id = $1`, [m.contrato_id]),
        () => c.query(`select codigo from medicoes where contrato_id = $1 and id <> $2 and status <> 'Cancelada' and periodo_inicio <= $4 and periodo_fim >= $3`,
          [m.contrato_id, id, m.periodo_inicio, m.periodo_fim]),
        () => c.query(`select l.codigo, l.paginas_digitalizadas - l.paginas_aprovadas - l.paginas_reprovadas pendentes
                         from lotes l where l.contrato_id = $1 and not l.arquivado
                          and l.paginas_digitalizadas > l.paginas_aprovadas + l.paginas_reprovadas
                          and exists (select 1 from apontamentos a where a.lote_id = l.id and a.data between $2 and $3)`, [m.contrato_id, m.periodo_inicio, m.periodo_fim]),
        () => c.query(`select coalesce(sum(disponivel), 0)::bigint n from lotes_a_medir lm where lm.contrato_id = $1 and lm.disponivel > 0
                          and not exists (select 1 from itens_medicao i where i.medicao_id = $2 and i.lote_id = lm.id)`, [m.contrato_id, id]),
      ]);
      const e = emp.rows[0];
      if (!m.empenho_id) alertas.push({ nivel: 'alerta', texto: 'Nenhum empenho vinculado a esta medição.' });
      else if (e && m.valor_bruto > Number(e.saldo)) alertas.push({ nivel: 'erro', texto: `Valor maior que o saldo do empenho ${e.numero}. Só o ADM autoriza.` });
      const s = saldo.rows[0];
      if (s && s.saldo_paginas < 0) alertas.push({ nivel: 'alerta', texto: `O contrato está com ${-s.saldo_paginas} páginas acima do contratado (excedente).` });
      for (const o of sobre.rows) alertas.push({ nivel: 'alerta', texto: `Período sobreposto à medição ${o.codigo}.` });
      for (const l of semCq.rows) alertas.push({ nivel: 'info', texto: `Lote ${l.codigo}: ${l.pendentes} páginas digitalizadas ainda sem controle de qualidade (não entram na medição).` });
      if (Number(disponiveis.rows[0].n) > 0 && m.status === 'Rascunho') alertas.push({ nivel: 'info', texto: `Há ${disponiveis.rows[0].n} páginas aprovadas de outros lotes ainda não medidas.` });
      return alertas;
    });
  });

  // lotes com páginas disponíveis para incluir numa medição em rascunho
  app.get('/api/medicoes/:id/lotes-disponiveis', async (req) => {
    const { id } = req.params as { id: string };
    return comContexto(req, async (c) => (await c.query(`
      select lm.id, lm.codigo, lm.disponivel, lm.ultima_qualidade from lotes_a_medir lm join medicoes m on m.contrato_id = lm.contrato_id
       where m.id = $1 and lm.disponivel > 0 order by lm.codigo`, [id])).rows);
  });

  app.post('/api/medicoes/:id/incluir-lote', async (req) => {
    const { id } = req.params as { id: string };
    const b = z.object({ lote_id: z.string().uuid(), quantidade: z.coerce.number().positive() }).parse(req.body);
    return comContexto(req, async (c) => {
      const info = (await c.query(`select l.codigo, round(c.valor_pagina * (1 + c.indice_acumulado_pct / 100), 4) vp
                                     from medicoes m join contratos c on c.id = m.contrato_id join lotes l on l.id = $2 where m.id = $1`, [id, b.lote_id])).rows[0];
      if (!info) throw new ErroHttp(404, 'Lote ou medição não encontrado');
      await inserir(c, 'itens_medicao', { medicao_id: id, tipo: 'paginas', lote_id: b.lote_id, descricao: `Digitalização — lote ${info.codigo}`, quantidade: b.quantidade, valor_unitario: info.vp });
      return { ok: true };
    });
  });

  app.post('/api/medicoes/:id/status', async (req) => {
    const { id } = req.params as { id: string };
    const b = statusBody.parse(req.body);
    return comContexto(req, async (c, u) => {
      await exigirPermissao(c, 'medicoes', 'editar');
      const campos: Record<string, string> = { Contestada: 'motivo_contestacao', Cancelada: 'motivo_cancelamento' };
      const extra = campos[b.status] ? `, ${campos[b.status]} = $3` : '';
      const r = await c.query(`update medicoes set status = $2 ${extra} where id = $1 returning id`, campos[b.status] ? [id, b.status, b.motivo ?? ''] : [id, b.status]);
      if (!r.rowCount) throw new ErroHttp(404, 'Medição não encontrada');
      if (b.motivo && !campos[b.status]) await c.query(`select app.registrar_evento('medicoes', $1, 'status', $2)`, [id, `${b.status}: ${b.motivo}`]);
      return lerRegistro(c, recurso('medicoes'), id, u);
    });
  });

  // nota em rascunho a partir da medição liberada (descrição gerada automaticamente)
  app.post('/api/medicoes/:id/nota', async (req) => {
    const { id } = req.params as { id: string };
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'notas', 'criar');
      const m = (await c.query(`
        select m.*, c.numero contrato_numero, c.cliente_id, c.codigo_servico_municipal, c.retencoes ret, c.prazo_pagamento_dias, e.numero empenho_numero
          from medicoes m join contratos c on c.id = m.contrato_id left join empenhos e on e.id = m.empenho_id where m.id = $1`, [id])).rows[0];
      if (!m) throw new ErroHttp(404, 'Medição não encontrada');
      const existente = (await c.query(`select id from notas_fiscais where medicao_id = $1 and status in ('Rascunho', 'Enviada à prefeitura') limit 1`, [id])).rows[0];
      if (existente) return { id: existente.id };
      const bruto = Number(m.valor_bruto) - Number(m.glosas);
      const ret: Record<string, number> = {};
      for (const [k, v] of Object.entries(m.ret ?? {})) if (Number(v) > 0) ret[k] = Math.round(bruto * Number(v)) / 100;
      const descricao = `Serviços de digitalização de documentos — Contrato ${m.contrato_numero}${m.empenho_numero ? ` — Empenho ${m.empenho_numero}` : ''} — Período ${fmtData(m.periodo_inicio)} a ${fmtData(m.periodo_fim)} — ${Number(m.paginas).toLocaleString('pt-BR')} páginas`;
      const nid = await inserir(c, 'notas_fiscais', {
        medicao_id: id, cliente_id: m.cliente_id, contrato_id: m.contrato_id, empenho_id: m.empenho_id, codigo_servico: m.codigo_servico_municipal,
        descricao, valor_bruto: bruto, retencoes: JSON.stringify(ret), valor_retencoes: Object.values(ret).reduce((a, b) => a + b, 0),
        iss_retido: (ret.ISS ?? 0) > 0, valor_liquido: 0,
      });
      return { id: nid };
    });
  });

  // ================================================================ NOTAS FISCAIS
  app.post('/api/notas/:id/status', async (req) => {
    const { id } = req.params as { id: string };
    const b = statusBody.parse(req.body);
    return comContexto(req, async (c, u) => {
      await exigirPermissao(c, 'notas', 'editar');
      if (b.status === 'Enviada à prefeitura') {
        const prov = (await c.query(`select app.config('integracao.nfse_provedor') #>> '{}' p`)).rows[0].p;
        if (!prov || prov === 'Nenhum') throw new ErroHttp(400, 'Emissor de NFS-e não configurado (Configurações › Integrações). Use “Registrar nota emitida fora do sistema”.');
      }
      const sets = ['status = $2'];
      const params: unknown[] = [id, b.status];
      const add = (col: string, v: unknown) => { params.push(v); sets.push(`${col} = $${params.length}`); };
      if (b.numero) add('numero', b.numero);
      if (b.data_emissao) add('data_emissao', b.data_emissao);
      if (b.status === 'Rejeitada') add('motivo_rejeicao', b.motivo ?? '');
      if (b.status === 'Cancelada' || b.status === 'Substituída') add('motivo_cancelamento', b.motivo ?? '');
      const r = await c.query(`update notas_fiscais set ${sets.join(', ')} where id = $1 returning id`, params);
      if (!r.rowCount) throw new ErroHttp(403, 'Nota não encontrada ou sem permissão');
      return lerRegistro(c, recurso('notas'), id, u);
    });
  });

  // ================================================================ FINANCEIRO
  const baixa = z.object({
    conta_bancaria_id: z.string().uuid('Escolha a conta bancária'), data: z.string(), valor: z.coerce.number().positive('Informe o valor'),
    juros: z.coerce.number().nonnegative().default(0), multa: z.coerce.number().nonnegative().default(0), desconto: z.coerce.number().nonnegative().default(0),
  });
  app.post('/api/receber/:id/baixa', async (req) => {
    const { id } = req.params as { id: string };
    const b = baixa.parse(req.body);
    return comContexto(req, async (c, u) => {
      await exigirPermissao(c, 'receber', 'editar');
      const cr = (await c.query(`select descricao from contas_receber where id = $1`, [id])).rows[0];
      if (!cr) throw new ErroHttp(404, 'Conta não encontrada');
      await inserir(c, 'movimentos_bancarios', { conta_bancaria_id: b.conta_bancaria_id, data: b.data, valor: b.valor, tipo: 'Recebimento',
        descricao: `Recebimento: ${cr.descricao}`, conta_receber_id: id, juros: b.juros, multa: b.multa, desconto: b.desconto });
      return lerRegistro(c, recurso('receber'), id, u);
    });
  });

  app.post('/api/pagar/:id/baixa', async (req) => {
    const { id } = req.params as { id: string };
    const b = baixa.parse(req.body);
    return comContexto(req, async (c, u) => {
      await exigirPermissao(c, 'pagar', 'editar');
      const cp = (await c.query(`select p.descricao, f.razao_social from contas_pagar p join fornecedores f on f.id = p.fornecedor_id where p.id = $1`, [id])).rows[0];
      if (!cp) throw new ErroHttp(404, 'Conta não encontrada');
      await inserir(c, 'movimentos_bancarios', { conta_bancaria_id: b.conta_bancaria_id, data: b.data, valor: -b.valor, tipo: 'Pagamento',
        descricao: `Pagamento: ${cp.razao_social} — ${cp.descricao}`, conta_pagar_id: id, juros: b.juros, multa: b.multa, desconto: b.desconto });
      return lerRegistro(c, recurso('pagar'), id, u);
    });
  });

  app.post('/api/pagar/:id/aprovar', async (req) => {
    const { id } = req.params as { id: string };
    return comContexto(req, async (c, u) => {
      const r = await c.query(`update contas_pagar set aprovado_em = now() where id = $1 and aprovado_em is null returning id`, [id]);
      if (!r.rowCount) throw new ErroHttp(400, 'Conta já aprovada ou não encontrada');
      return lerRegistro(c, recurso('pagar'), id, u);
    });
  });

  app.post('/api/pagar/:id/cancelar', async (req) => {
    const { id } = req.params as { id: string };
    const { motivo } = z.object({ motivo: z.string().trim().min(3, 'Informe o motivo') }).parse(req.body);
    return comContexto(req, async (c, u) => {
      await c.query(`update contas_pagar set status = 'Cancelada' where id = $1 and pago = 0`, [id]);
      await c.query(`select app.registrar_evento('contas_pagar', $1, 'cancelar', $2)`, [id, motivo]);
      return lerRegistro(c, recurso('pagar'), id, u);
    });
  });

  app.put('/api/pagar/:id/rateios', async (req) => {
    const { id } = req.params as { id: string };
    const itens = z.array(z.object({ centro_custo_id: z.string().uuid(), percentual: z.coerce.number().positive().max(100) })).parse(req.body);
    if (itens.reduce((a, i) => a + i.percentual, 0) > 100.0001) throw new ErroHttp(400, 'O rateio passa de 100%');
    return comContexto(req, async (c, u) => {
      await exigirPermissao(c, 'pagar', 'editar');
      await c.query(`update rateios set arquivado = true where conta_pagar_id = $1 and not arquivado`, [id]);
      for (const i of itens) await inserir(c, 'rateios', { conta_pagar_id: id, ...i });
      return lerRegistro(c, recurso('pagar'), id, u);
    });
  });

  app.post('/api/receber/:id/renegociar', async (req) => {
    const { id } = req.params as { id: string };
    const b = z.object({ parcelas: z.coerce.number().int().min(1).max(36), primeiro_vencimento: z.string(), motivo: z.string().trim().min(3, 'Informe o motivo') }).parse(req.body);
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'receber', 'editar');
      const cr = (await c.query(`select * from contas_receber where id = $1 and status in ('Aberta', 'Paga parcial')`, [id])).rows[0];
      if (!cr) throw new ErroHttp(400, 'Só contas em aberto podem ser renegociadas');
      const aberto = Number(cr.valor_liquido) - Number(cr.recebido);
      await c.query(`update contas_receber set status = 'Renegociada' where id = $1`, [id]);
      const parcela = Math.floor((aberto / b.parcelas) * 100) / 100;
      for (let i = 0; i < b.parcelas; i++) {
        const v = i === b.parcelas - 1 ? Math.round((aberto - parcela * (b.parcelas - 1)) * 100) / 100 : parcela;
        const venc = (await c.query(`select ($1::date + make_interval(months => $2))::date d`, [b.primeiro_vencimento, i])).rows[0].d;
        await inserir(c, 'contas_receber', { cliente_id: cr.cliente_id, contrato_id: cr.contrato_id, nota_id: cr.nota_id, categoria_id: cr.categoria_id,
          descricao: `${cr.descricao} — renegociação ${i + 1}/${b.parcelas}`, vencimento: venc, valor: v, valor_liquido: v, renegociada_de_id: id });
      }
      await c.query(`select app.registrar_evento('contas_receber', $1, 'renegociar', $2)`, [id, b.motivo]);
      return { ok: true };
    });
  });

  app.post('/api/bancos/transferencia', async (req) => {
    const b = z.object({ de: z.string().uuid(), para: z.string().uuid(), data: z.string(), valor: z.coerce.number().positive(), descricao: z.string().optional() }).parse(req.body);
    if (b.de === b.para) throw new ErroHttp(400, 'Escolha contas diferentes');
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'bancos', 'criar');
      const t = (await c.query('select gen_random_uuid() id')).rows[0].id;
      await inserir(c, 'movimentos_bancarios', { conta_bancaria_id: b.de, data: b.data, valor: -b.valor, tipo: 'Transferência', descricao: b.descricao ?? 'Transferência enviada', transferencia_id: t });
      await inserir(c, 'movimentos_bancarios', { conta_bancaria_id: b.para, data: b.data, valor: b.valor, tipo: 'Transferência', descricao: b.descricao ?? 'Transferência recebida', transferencia_id: t });
      return { ok: true };
    });
  });

  // ---------------------------------------------------------------- conciliação (OFX/CSV)
  app.post('/api/bancos/:id/extrato', async (req) => {
    const { id } = req.params as { id: string };
    const arq = await req.file({ limits: { fileSize: 5 * 1024 * 1024 } });
    if (!arq) throw new ErroHttp(400, 'Envie o arquivo do extrato');
    const texto = (await arq.toBuffer()).toString('latin1');
    const linhas = /<OFX>/i.test(texto) ? lerOfx(texto) : lerCsv(texto);
    if (!linhas.length) throw new ErroHttp(400, 'Nenhum lançamento reconhecido. Use OFX ou CSV com data; descrição; valor.');
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'bancos', 'criar');
      const imp = (await c.query('select gen_random_uuid() id')).rows[0].id;
      let novos = 0;
      for (const l of linhas) {
        const r = await c.query(`insert into extrato_linhas (conta_bancaria_id, data, valor, descricao, identificador, importacao_id)
                                 values ($1, $2, $3, $4, $5, $6) on conflict do nothing returning id`, [id, l.data, l.valor, l.descricao, l.identificador, imp]);
        novos += r.rowCount ?? 0;
      }
      return { lidos: linhas.length, novos, repetidos: linhas.length - novos };
    });
  });

  app.get('/api/bancos/:id/conciliacao', async (req) => {
    const { id } = req.params as { id: string };
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'bancos');
      const linhas = (await c.query(`select * from extrato_linhas where conta_bancaria_id = $1 and movimento_id is null and not arquivado order by data, valor`, [id])).rows;
      const out = [];
      for (const l of linhas) {
        const sug = (await c.query(`
          select * from (
            select 'movimento' tipo, m.id, m.descricao, m.valor, m.data from movimentos_bancarios m
             where m.conta_bancaria_id = $1 and not m.conciliado and not m.arquivado and m.valor = $2 and abs(m.data - $3::date) <= 5
            union all
            select 'receber', r.id, coalesce(cl.nome_fantasia, cl.razao_social) || ' — ' || r.descricao, r.valor_liquido - r.recebido, r.vencimento
              from contas_receber r join clientes cl on cl.id = r.cliente_id
             where $2 > 0 and r.status in ('Aberta', 'Paga parcial') and abs((r.valor_liquido - r.recebido) - $2) < 0.01
            union all
            select 'pagar', p.id, f.razao_social || ' — ' || p.descricao, -(p.valor - p.pago), p.vencimento
              from contas_pagar p join fornecedores f on f.id = p.fornecedor_id
             where $2 < 0 and p.status = 'Aberta' and p.aprovado_em is not null and abs((p.valor - p.pago) + $2) < 0.01
          ) s order by abs(s.data - $3::date) limit 5`, [id, l.valor, l.data])).rows;
        out.push({ ...l, sugestoes: sug });
      }
      return out;
    });
  });

  app.post('/api/bancos/conciliar', async (req) => {
    const b = z.object({ linha_id: z.string().uuid(), tipo: z.enum(['movimento', 'receber', 'pagar', 'novo', 'ignorar']), alvo_id: z.string().uuid().optional(),
      tipo_movimento: z.string().optional() }).parse(req.body);
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'bancos', 'editar');
      const l = (await c.query(`select * from extrato_linhas where id = $1 and movimento_id is null`, [b.linha_id])).rows[0];
      if (!l) throw new ErroHttp(404, 'Linha já conciliada ou não encontrada');
      let mov: string | null = null;
      if (b.tipo === 'ignorar') {
        await c.query(`update extrato_linhas set arquivado = true where id = $1`, [l.id]);
        return { ok: true };
      }
      if (b.tipo === 'movimento') {
        mov = b.alvo_id!;
      } else {
        const base = { conta_bancaria_id: l.conta_bancaria_id, data: l.data, valor: l.valor, descricao: l.descricao };
        if (b.tipo === 'receber') mov = await inserir(c, 'movimentos_bancarios', { ...base, tipo: 'Recebimento', conta_receber_id: b.alvo_id });
        else if (b.tipo === 'pagar') mov = await inserir(c, 'movimentos_bancarios', { ...base, tipo: 'Pagamento', conta_pagar_id: b.alvo_id });
        else mov = await inserir(c, 'movimentos_bancarios', { ...base, tipo: b.tipo_movimento ?? (Number(l.valor) < 0 ? 'Tarifa' : 'Ajuste') });
      }
      await c.query(`update movimentos_bancarios set conciliado = true where id = $1`, [mov]);
      await c.query(`update extrato_linhas set movimento_id = $2 where id = $1`, [l.id, mov]);
      return { ok: true };
    });
  });

  // ---------------------------------------------------------------- fluxo, DRE, margem, indicadores
  app.get('/api/financeiro/fluxo', async (req) => {
    const dias = Math.min(Math.max(Number((req.query as { dias?: string }).dias) || 90, 7), 365);
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'caixa');
      const [fluxo, contas] = await emSequencia([
        () => c.query(`select * from app.fluxo_caixa($1)`, [dias]),
        () => c.query(`select * from contas_bancarias_saldo order by banco`),
      ]);
      return { dias: fluxo.rows, contas: contas.rows };
    });
  });

  app.get('/api/financeiro/dre', async (req) => {
    const ano = Number((req.query as { ano?: string }).ano) || new Date().getFullYear();
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'dre');
      return (await c.query(`select grupo, categoria, to_char(mes, 'MM') mes, valor from app.dre($1, $2)`, [`${ano}-01-01`, `${ano}-12-31`])).rows;
    });
  });

  app.get('/api/financeiro/margem', async (req) =>
    comContexto(req, async (c) => {
      await exigirPermissao(c, 'contratos', 'aprovar');
      return (await c.query(`select m.*, coalesce(cl.nome_fantasia, cl.razao_social) cliente, app.config_num('avisos.margem_minima_pct', 15) margem_minima
                               from contratos_margem m join clientes cl on cl.id = m.cliente_id
                              where m.receita > 0 or m.custos > 0 order by m.margem_pct nulls last`)).rows;
    }));

  app.get('/api/financeiro/indicadores', async (req) =>
    comContexto(req, async (c) => {
      const out: Record<string, unknown> = {};
      if (await pode(c, 'receber')) {
        Object.assign(out, (await c.query(`
          select coalesce(sum(valor_liquido - recebido) filter (where status in ('Aberta','Paga parcial')), 0) a_receber,
                 coalesce(sum(valor_liquido - recebido) filter (where status in ('Aberta','Paga parcial') and vencimento < current_date), 0) vencido,
                 coalesce(sum(valor_liquido - recebido) filter (where status in ('Aberta','Paga parcial') and vencimento between current_date and current_date + 30), 0) a_receber_30d,
                 round(avg(m.data - r.emissao) filter (where m.data > current_date - 180)) prazo_medio_recebimento
            from contas_receber r left join lateral (select max(data) data from movimentos_bancarios mb where mb.conta_receber_id = r.id) m on true
           where not r.arquivado`)).rows[0]);
      }
      if (await pode(c, 'pagar')) {
        Object.assign(out, (await c.query(`
          select coalesce(sum(valor - pago) filter (where status = 'Aberta'), 0) a_pagar,
                 coalesce(sum(valor - pago) filter (where status = 'Aberta' and vencimento < current_date), 0) pagar_vencido,
                 coalesce(sum(valor - pago) filter (where status = 'Aberta' and vencimento between current_date and current_date + 30), 0) a_pagar_30d,
                 count(*) filter (where aprovado_em is null and status = 'Aberta')::int aguardando_aprovacao
            from contas_pagar where not arquivado`)).rows[0]);
      }
      if (await pode(c, 'bancos')) out.saldo_bancos = (await c.query(`select coalesce(sum(saldo), 0) s from contas_bancarias_saldo`)).rows[0].s;
      if (await pode(c, 'notas')) {
        out.faturado_mes = (await c.query(`select coalesce(sum(valor_bruto), 0) v from notas_fiscais where status = 'Autorizada' and date_trunc('month', data_emissao) = date_trunc('month', current_date)`)).rows[0].v;
      }
      return out;
    }));

  // ================================================================ RENOVAÇÕES
  app.post('/api/renovacoes/:id/aprovar', async (req) => {
    const { id } = req.params as { id: string };
    const { forma } = z.object({ forma: z.enum(['aditivo', 'contrato']) }).parse(req.body);
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'renovacoes', 'aprovar');
      const r = (await c.query(`select r.*, c.numero, c.fim from renovacoes r join contratos c on c.id = r.contrato_id where r.id = $1`, [id])).rows[0];
      if (!r) throw new ErroHttp(404, 'Renovação não encontrada');
      if (!['Pendente', 'Proposta enviada'].includes(r.status)) throw new ErroHttp(400, 'Esta renovação já foi concluída');
      if (r.proposta_id) await c.query(`update propostas set status = 'Aprovada' where id = $1 and status <> 'Aprovada'`, [r.proposta_id]);
      if (forma === 'contrato') return { prefill: `/contratos/novo?proposta=${r.proposta_id}` };
      const s = r.sugestao ?? {};
      const n = (await c.query(`select count(*)::int + 1 n from aditivos where contrato_id = $1`, [r.contrato_id])).rows[0].n;
      const aid = await inserir(c, 'aditivos', {
        contrato_id: r.contrato_id, numero: `${n}º Termo Aditivo`, tipo: 'Prazo', data: new Date().toISOString().slice(0, 10),
        nova_data_fim: s.fim ?? null, paginas_delta: s.paginas_sugeridas ?? 0, novo_valor_pagina: s.valor_pagina ?? null,
        justificativa: `Renovação (${r.motivo}) aprovada no CRM`,
      });
      await c.query(`update renovacoes set status = 'Aprovada' where id = $1`, [id]);
      await c.query(`update contratos set status = 'Ativo' where id = $1 and status = 'Em renovação'`, [r.contrato_id]);
      return { aditivo_id: aid, contrato_id: r.contrato_id };
    });
  });

  app.post('/api/renovacoes/:id/status', async (req) => {
    const { id } = req.params as { id: string };
    const b = z.object({ status: z.enum(['Recusada', 'Nova licitação', 'Proposta enviada']), motivo: z.string().optional() }).parse(req.body);
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'renovacoes', 'editar');
      const r = (await c.query(`update renovacoes set status = $2 where id = $1 returning contrato_id, proposta_id`, [id, b.status])).rows[0];
      if (!r) throw new ErroHttp(404, 'Renovação não encontrada');
      if (b.status === 'Proposta enviada' && r.proposta_id) await c.query(`update propostas set status = 'Enviada' where id = $1 and status = 'Rascunho'`, [r.proposta_id]);
      if (b.status === 'Nova licitação') {
        // coloca o órgão no radar com palavras-chave dele
        const cl = (await c.query(`select coalesce(cl.nome_fantasia, cl.razao_social) nome from contratos c join clientes cl on cl.id = c.cliente_id where c.id = $1`, [r.contrato_id])).rows[0];
        if (await pode(c, 'licitacoes', 'criar')) {
          await c.query(`insert into palavras_chave (termo, peso, grupo) select $1, 30, 'Órgãos em renovação'
                          where not exists (select 1 from palavras_chave where app.norm(termo) = app.norm($1))`, [cl.nome]);
        }
      }
      if (b.motivo) await c.query(`select app.registrar_evento('renovacoes', $1, 'status', $2)`, [id, `${b.status}: ${b.motivo}`]);
      return { ok: true };
    });
  });
}

// ---------------------------------------------------------------- leitores de extrato
function lerOfx(t: string) {
  const out: { data: string; valor: number; descricao: string; identificador: string | null }[] = [];
  for (const bloco of t.split(/<STMTTRN>/i).slice(1)) {
    const tag = (n: string) => bloco.match(new RegExp(`<${n}>([^<\\r\\n]*)`, 'i'))?.[1]?.trim();
    const d = tag('DTPOSTED');
    const v = tag('TRNAMT');
    if (!d || !v) continue;
    out.push({ data: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`, valor: Number(v.replace(',', '.')),
      descricao: tag('MEMO') ?? tag('NAME') ?? '', identificador: tag('FITID') ?? null });
  }
  return out;
}

function lerCsv(t: string) {
  const out: { data: string; valor: number; descricao: string; identificador: string | null }[] = [];
  for (const linha of t.split(/\r?\n/)) {
    const sep = linha.includes(';') ? ';' : ',';
    const cols = linha.split(sep).map((c) => c.trim().replace(/^"|"$/g, ''));
    if (cols.length < 3) continue;
    const m = cols[0].match(/^(\d{2})\/(\d{2})\/(\d{4})$/) ?? cols[0].match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) continue;
    const data = m[1].length === 4 ? `${m[1]}-${m[2]}-${m[3]}` : `${m[3]}-${m[2]}-${m[1]}`;
    const bruto = cols[cols.length - 1];
    const valor = Number(sep === ';' || /,\d{2}$/.test(bruto) ? bruto.replace(/\./g, '').replace(',', '.') : bruto);
    if (!Number.isFinite(valor)) continue;
    out.push({ data, valor, descricao: cols.slice(1, -1).join(' '), identificador: `${data}|${valor}|${cols.slice(1, -1).join(' ')}`.slice(0, 200) });
  }
  return out;
}
