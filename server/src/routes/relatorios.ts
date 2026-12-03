// Relatórios e modelos de documento (Módulo 14). Relatórios = consultas parametrizadas (tela, Excel, agendamento);
// documentos = modelos HTML com variáveis {{...}} preenchidas com dados reais (impressos/salvos em PDF pelo navegador).
import type { FastifyInstance, FastifyReply } from 'fastify';
import type pg from 'pg';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import { comContexto, ErroHttp, exigirPermissao, pode, type Usuario } from '../db.js';
import { enviarEmail } from '../lib/email.js';

// ---------------------------------------------------------------- utilitários de formatação
export const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]!));
const n0 = (v: unknown) => (v == null ? '—' : Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 0 }));
const n4 = (v: unknown) => (v == null ? '—' : Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 }));
const brl = (v: unknown) => (v == null ? '—' : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const dt = (v: unknown) => {
  if (!v) return '—';
  const s = v instanceof Date ? v.toISOString() : String(v);
  return s.slice(0, 10).split('-').reverse().join('/');
};
const tabela = (cab: string[], linhas: string[][]) =>
  `<table class="itens"><thead><tr>${cab.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${
    linhas.map((l) => `<tr>${l.map((x) => `<td>${esc(x)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;

/** Substitui {{variavel}}. Valores são escapados; variáveis terminadas em _tabela/_lista já vêm em HTML seguro. */
export function preencher(modelo: string, vars: Record<string, string>) {
  return modelo.replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/gi, (_m, k: string) => {
    if (!(k in vars)) return `<span class="faltando">{{${esc(k)}}}</span>`;
    return /_(tabela|lista)$/.test(k) ? vars[k] : esc(vars[k]);
  });
}

export async function empresa(c: pg.PoolClient) {
  const r = await c.query(`select app.config('empresa.razao_social') #>> '{}' nome, app.config('empresa.cnpj') #>> '{}' cnpj,
                                  app.config('empresa.endereco') #>> '{}' endereco`);
  return { empresa_nome: r.rows[0].nome ?? 'DIGITALGOV', empresa_cnpj: r.rows[0].cnpj ?? '', empresa_endereco: r.rows[0].endereco ?? '' };
}

// ---------------------------------------------------------------- variáveis de cada documento
type Reg = Record<string, unknown>;
/** Variáveis do boletim (usadas pelo sistema e pelo portal do cliente). */
export function varsBoletim(m: Reg, itens: Reg[]): Record<string, string> {
  return {
    medicao_codigo: String(m.codigo ?? ''), cliente_nome: String(m.razao_social ?? ''), cliente_cnpj: String(m.cnpj_cpf ?? ''),
    contrato_numero: String(m.contrato_numero ?? ''), objeto: String(m.objeto ?? ''), empenho_numero: String(m.empenho_numero ?? '—'),
    periodo: `${dt(m.periodo_inicio)} a ${dt(m.periodo_fim)}`,
    itens_tabela: tabela(['Descrição', 'Quantidade', 'Valor unitário', 'Total'],
      itens.map((i) => [String(i.descricao ?? ''), n0(i.quantidade), brl(i.valor_unitario), brl(i.valor_total)])),
    paginas_contratadas: n0(m.paginas_totais), paginas_medidas_agora: n0(m.paginas), paginas_medidas_acumulado: n0(m.acumulado),
    saldo_paginas: n0(m.saldo_paginas), valor_bruto: brl(m.valor_bruto), glosas: brl(m.glosas), retencoes: brl(m.retencoes),
    valor_liquido: brl(m.valor_liquido), fiscal_nome: String(m.fiscal ?? '________________________'),
  };
}

type Montador = { modulo: string; tabela: string; vars: (c: pg.PoolClient, id: string) => Promise<Record<string, string>> };

export const DOCUMENTOS: Record<string, Montador> = {
  boletim_medicao: {
    modulo: 'medicoes', tabela: 'medicoes',
    vars: async (c, id) => {
      const m = (await c.query(`
        select m.*, ct.numero contrato_numero, ct.objeto, cl.razao_social, cl.cnpj_cpf, e.numero empenho_numero, s.paginas_totais, s.saldo_paginas,
               (select sum(m2.paginas) from medicoes m2 where m2.contrato_id = m.contrato_id and m2.status <> 'Cancelada' and not m2.arquivado
                   and (m2.periodo_fim, m2.criado_em) <= (m.periodo_fim, m.criado_em)) acumulado,
               (select nome from contatos where id = ct.fiscal_contato_id) fiscal
          from medicoes m join contratos ct on ct.id = m.contrato_id join clientes cl on cl.id = ct.cliente_id
          left join empenhos e on e.id = m.empenho_id left join contratos_saldo s on s.id = ct.id where m.id = $1`, [id])).rows[0];
      if (!m) throw new ErroHttp(404, 'Medição não encontrada');
      const itens = (await c.query(`select descricao, quantidade, valor_unitario, total valor_total from itens_medicao
                                     where medicao_id = $1 and not arquivado order by criado_em`, [id])).rows;
      return varsBoletim(m, itens);
    },
  },
  proposta_comercial: {
    modulo: 'propostas', tabela: 'propostas',
    vars: async (c, id) => {
      const p = (await c.query(`select p.*, cl.razao_social, ct.nome contato from propostas p join clientes cl on cl.id = p.cliente_id
                                  left join contatos ct on ct.id = p.contato_id where p.id = $1`, [id])).rows[0];
      if (!p) throw new ErroHttp(404, 'Proposta não encontrada');
      const itens = (await c.query(`select servico, unidade, quantidade, valor_unitario, desconto, total from itens_proposta
                                     where proposta_id = $1 and not arquivado order by criado_em`, [id])).rows;
      return {
        proposta_codigo: p.codigo, cliente_nome: p.razao_social, contato_nome: p.contato ?? '', data: dt(p.data), validade: dt(p.validade),
        itens_tabela: tabela(['Serviço', 'Unidade', 'Quantidade', 'Valor unitário', 'Desconto', 'Total'],
          itens.map((i) => [i.servico, i.unidade, n0(i.quantidade), brl(i.valor_unitario), `${n4(i.desconto)}%`, brl(i.total)])),
        valor_total: brl(p.valor_total), condicoes_pagamento: p.condicoes_pagamento ?? '', prazo_execucao: p.prazo_execucao ?? '',
        observacoes: p.observacoes ?? '',
      };
    },
  },
  termo_recebimento: {
    modulo: 'producao', tabela: 'recebimentos',
    vars: async (c, id) => {
      const r = (await c.query(`select r.*, ct.numero, cl.razao_social, u.nome recebedor from recebimentos r join contratos ct on ct.id = r.contrato_id
                                  join clientes cl on cl.id = ct.cliente_id left join usuarios_nomes u on u.id = r.recebido_por where r.id = $1`, [id])).rows[0];
      if (!r) throw new ErroHttp(404, 'Recebimento não encontrado');
      const lotes = (await c.query(`select codigo, paginas_estimadas from lotes where recebimento_id = $1 order by codigo`, [id])).rows;
      return {
        protocolo: r.protocolo, data: dt(r.data), cliente_nome: r.razao_social, contrato_numero: r.numero, caixas: n0(r.caixas),
        descricao: r.descricao ?? '', recebido_de: r.recebido_de ?? '', recebido_por: r.recebedor ?? '',
        lotes_lista: `<ul>${lotes.map((l) => `<li>${esc(l.codigo)}${l.paginas_estimadas ? ` — ${esc(n0(l.paginas_estimadas))} páginas estimadas` : ''}</li>`).join('')}</ul>`,
      };
    },
  },
  atestado_capacidade: {
    modulo: 'contratos', tabela: 'contratos',
    vars: async (c, id) => {
      const r = (await c.query(`select ct.*, cl.razao_social, cl.cnpj_cpf, s.paginas_anteriores_crm + s.paginas_aprovadas executadas
                                  from contratos ct join clientes cl on cl.id = ct.cliente_id join contratos_saldo s on s.id = ct.id where ct.id = $1`, [id])).rows[0];
      if (!r) throw new ErroHttp(404, 'Contrato não encontrado');
      return {
        cliente_nome: r.razao_social, cliente_cnpj: r.cnpj_cpf, contrato_numero: r.numero, objeto: r.objeto,
        periodo: `${dt(r.inicio)} a ${dt(r.fim)}`, paginas: n0(r.executadas),
      };
    },
  },
  relatorio_contrato: {
    modulo: 'contratos', tabela: 'contratos',
    vars: async (c, id) => {
      const r = (await c.query(`select s.*, ct.objeto, cl.razao_social from contratos_saldo s join contratos ct on ct.id = s.id
                                  join clientes cl on cl.id = ct.cliente_id where s.id = $1`, [id])).rows[0];
      if (!r) throw new ErroHttp(404, 'Contrato não encontrado');
      return {
        contrato_numero: r.numero, cliente_nome: r.razao_social, objeto: r.objeto, vigencia: `${dt(r.inicio)} a ${dt(r.fim)}`,
        paginas_contratadas: n0(r.paginas_contratadas), paginas_aditivos: n0(r.paginas_aditivos),
        paginas_consumidas: n0(Number(r.paginas_anteriores_crm) + Number(r.paginas_aprovadas)), saldo_paginas: n0(r.saldo_paginas),
        pct_consumido: `${n4(r.pct_consumido)}%`, previsao_termino: dt(r.previsao_termino),
      };
    },
  },
};

export async function montarDocumento(c: pg.PoolClient, chave: string, id: string, conteudo?: string) {
  const d = DOCUMENTOS[chave];
  if (!d) throw new ErroHttp(404, 'Modelo desconhecido');
  await exigirPermissao(c, d.modulo);
  const modelo = (await c.query(`select id, nome, conteudo, versao from modelos_relatorio where chave = $1 and not arquivado`, [chave])).rows[0];
  if (!modelo) throw new ErroHttp(404, 'Modelo não cadastrado (Relatórios › Modelos)');
  const vars = { ...(await empresa(c)), data_hoje: new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }), ...(await d.vars(c, id)) };
  return { modelo, html: preencher(conteudo ?? modelo.conteudo, vars), variaveis: Object.keys(vars) };
}

// ---------------------------------------------------------------- catálogo de relatórios
interface Filtros { inicio: string; fim: string; cliente: string | null; contrato: string | null; operador: string | null; maquina: string | null }
type Coluna = { chave: string; rotulo: string; tipo?: 'numero' | 'moeda' | 'data' | 'pct' | 'texto'; total?: boolean };
interface Relatorio { codigo: string; nome: string; categoria: string; modulo: string; filtros: (keyof Filtros)[]; colunas: Coluna[]; valores?: boolean;
  sql: string }

export const RELATORIOS: Relatorio[] = [
  { codigo: 'producao_diaria', nome: 'Produção diária', categoria: 'Produção', modulo: 'producao', filtros: ['inicio', 'fim', 'cliente', 'contrato', 'operador', 'maquina'],
    colunas: [{ chave: 'data', rotulo: 'Data', tipo: 'data' }, { chave: 'contrato', rotulo: 'Contrato' }, { chave: 'paginas', rotulo: 'Páginas', tipo: 'numero', total: true },
      { chave: 'horas', rotulo: 'Horas', tipo: 'numero', total: true }, { chave: 'paginas_hora', rotulo: 'Páginas/hora', tipo: 'numero' }],
    sql: `select a.data, ct.codigo || ' — ' || ct.numero contrato, sum(a.paginas)::bigint paginas, sum(a.horas) horas,
                 round(sum(a.paginas) / nullif(sum(a.horas), 0)) paginas_hora
            from apontamentos a join contratos ct on ct.id = a.contrato_id
           where not a.arquivado and a.data between $1 and $2 and ($3::uuid is null or ct.cliente_id = $3) and ($4::uuid is null or ct.id = $4)
             and ($5::uuid is null or a.operador_id = $5) and ($6::uuid is null or a.maquina_id = $6)
           group by 1, 2 order by 1, 2` },
  { codigo: 'producao_operador', nome: 'Produtividade por operador', categoria: 'Produção', modulo: 'producao', filtros: ['inicio', 'fim', 'cliente', 'contrato'],
    colunas: [{ chave: 'operador', rotulo: 'Operador' }, { chave: 'dias', rotulo: 'Dias trabalhados', tipo: 'numero' },
      { chave: 'paginas', rotulo: 'Páginas', tipo: 'numero', total: true }, { chave: 'media_dia', rotulo: 'Média/dia', tipo: 'numero' },
      { chave: 'meta_dia', rotulo: 'Meta/dia', tipo: 'numero' }, { chave: 'atingimento', rotulo: 'Atingimento', tipo: 'pct' }],
    sql: `select u.nome operador, count(distinct a.data)::int dias, sum(a.paginas)::bigint paginas,
                 round(sum(a.paginas)::numeric / count(distinct a.data)) media_dia, max(u.meta_diaria_paginas) meta_dia,
                 round(sum(a.paginas) * 100.0 / nullif(count(distinct a.data) * max(u.meta_diaria_paginas), 0), 1) atingimento
            from apontamentos a join usuarios_nomes u on u.id = a.operador_id join contratos ct on ct.id = a.contrato_id
           where not a.arquivado and a.data between $1 and $2 and ($3::uuid is null or ct.cliente_id = $3) and ($4::uuid is null or ct.id = $4)
           group by 1 order by paginas desc` },
  { codigo: 'saldo_contratos', nome: 'Saldo de contratos', categoria: 'Contratos', modulo: 'contratos', filtros: ['cliente', 'contrato'],
    colunas: [{ chave: 'codigo', rotulo: 'Código' }, { chave: 'numero', rotulo: 'Número' }, { chave: 'cliente', rotulo: 'Cliente' },
      { chave: 'status', rotulo: 'Status' }, { chave: 'paginas_totais', rotulo: 'Contratadas', tipo: 'numero', total: true },
      { chave: 'consumidas', rotulo: 'Consumidas', tipo: 'numero', total: true }, { chave: 'saldo_paginas', rotulo: 'Saldo', tipo: 'numero', total: true },
      { chave: 'pct_consumido', rotulo: '% consumido', tipo: 'pct' }, { chave: 'previsao_termino', rotulo: 'Previsão de término', tipo: 'data' },
      { chave: 'fim', rotulo: 'Fim da vigência', tipo: 'data' }],
    sql: `select s.codigo, s.numero, coalesce(cl.nome_fantasia, cl.razao_social) cliente, s.status, s.paginas_totais,
                 s.paginas_anteriores_crm + s.paginas_aprovadas consumidas, s.saldo_paginas, s.pct_consumido, s.previsao_termino, s.fim
            from contratos_saldo s join clientes cl on cl.id = s.cliente_id join contratos ct on ct.id = s.id
           where not ct.arquivado and s.status not in ('Rascunho', 'Cancelado') and ($3::uuid is null or s.cliente_id = $3) and ($4::uuid is null or s.id = $4)
             and $1::date is not null and $2::date is not null and $5::uuid is null and $6::uuid is null
           order by s.pct_consumido desc nulls last` },
  { codigo: 'contratos_vencer', nome: 'Contratos a vencer', categoria: 'Contratos', modulo: 'contratos', filtros: ['inicio', 'fim', 'cliente'],
    colunas: [{ chave: 'codigo', rotulo: 'Código' }, { chave: 'numero', rotulo: 'Número' }, { chave: 'cliente', rotulo: 'Cliente' },
      { chave: 'fim', rotulo: 'Fim', tipo: 'data' }, { chave: 'dias', rotulo: 'Dias', tipo: 'numero' }, { chave: 'prorrogavel', rotulo: 'Prorrogável' },
      { chave: 'renovacao', rotulo: 'Renovação' }],
    sql: `select ct.codigo, ct.numero, coalesce(cl.nome_fantasia, cl.razao_social) cliente, ct.fim, ct.fim - current_date dias,
                 case when ct.prorrogavel then 'Sim' else 'Não' end prorrogavel,
                 (select status from renovacoes r where r.contrato_id = ct.id and not r.arquivado order by criado_em desc limit 1) renovacao
            from contratos ct join clientes cl on cl.id = ct.cliente_id
           where not ct.arquivado and ct.status in ('Ativo', 'Em renovação') and ct.fim between $1 and $2 and ($3::uuid is null or ct.cliente_id = $3)
             and $4::uuid is null and $5::uuid is null and $6::uuid is null order by ct.fim` },
  { codigo: 'medicoes_periodo', nome: 'Medições do período', categoria: 'Medições', modulo: 'medicoes', valores: true, filtros: ['inicio', 'fim', 'cliente', 'contrato'],
    colunas: [{ chave: 'codigo', rotulo: 'Medição' }, { chave: 'contrato', rotulo: 'Contrato' }, { chave: 'periodo', rotulo: 'Período' },
      { chave: 'paginas', rotulo: 'Páginas', tipo: 'numero', total: true }, { chave: 'valor_bruto', rotulo: 'Bruto', tipo: 'moeda', total: true },
      { chave: 'glosas', rotulo: 'Glosas', tipo: 'moeda', total: true }, { chave: 'valor_liquido', rotulo: 'Líquido', tipo: 'moeda', total: true },
      { chave: 'status', rotulo: 'Status' }],
    sql: `select m.codigo, ct.numero contrato, to_char(m.periodo_inicio, 'DD/MM/YYYY') || ' a ' || to_char(m.periodo_fim, 'DD/MM/YYYY') periodo,
                 m.paginas, m.valor_bruto, m.glosas, m.valor_liquido, m.status
            from medicoes m join contratos ct on ct.id = m.contrato_id
           where not m.arquivado and m.status <> 'Cancelada' and m.periodo_fim between $1 and $2
             and ($3::uuid is null or ct.cliente_id = $3) and ($4::uuid is null or ct.id = $4) and $5::uuid is null and $6::uuid is null
           order by m.periodo_fim, m.codigo` },
  { codigo: 'notas_periodo', nome: 'Notas fiscais emitidas', categoria: 'Financeiro', modulo: 'notas', valores: true, filtros: ['inicio', 'fim', 'cliente', 'contrato'],
    colunas: [{ chave: 'numero', rotulo: 'Número' }, { chave: 'data_emissao', rotulo: 'Emissão', tipo: 'data' }, { chave: 'cliente', rotulo: 'Cliente' },
      { chave: 'valor_bruto', rotulo: 'Bruto', tipo: 'moeda', total: true }, { chave: 'valor_retencoes', rotulo: 'Retenções', tipo: 'moeda', total: true },
      { chave: 'valor_liquido', rotulo: 'Líquido', tipo: 'moeda', total: true }, { chave: 'status', rotulo: 'Status' }],
    sql: `select n.numero, n.data_emissao, coalesce(cl.nome_fantasia, cl.razao_social) cliente, n.valor_bruto, n.valor_retencoes, n.valor_liquido, n.status
            from notas_fiscais n join clientes cl on cl.id = n.cliente_id
           where not n.arquivado and n.status in ('Autorizada', 'Cancelada') and n.data_emissao between $1 and $2
             and ($3::uuid is null or n.cliente_id = $3) and ($4::uuid is null or n.contrato_id = $4) and $5::uuid is null and $6::uuid is null
           order by n.data_emissao, n.numero` },
  { codigo: 'receber_aberto', nome: 'Contas a receber em aberto', categoria: 'Financeiro', modulo: 'receber', valores: true, filtros: ['cliente', 'contrato'],
    colunas: [{ chave: 'cliente', rotulo: 'Cliente' }, { chave: 'descricao', rotulo: 'Descrição' }, { chave: 'vencimento', rotulo: 'Vencimento', tipo: 'data' },
      { chave: 'dias_atraso', rotulo: 'Dias de atraso', tipo: 'numero' }, { chave: 'saldo', rotulo: 'Saldo', tipo: 'moeda', total: true }, { chave: 'status', rotulo: 'Status' }],
    sql: `select coalesce(cl.nome_fantasia, cl.razao_social) cliente, r.descricao, r.vencimento, greatest(current_date - r.vencimento, 0) dias_atraso,
                 r.valor_liquido - r.recebido saldo, r.status
            from contas_receber r join clientes cl on cl.id = r.cliente_id
           where not r.arquivado and r.status in ('Aberta', 'Paga parcial') and ($3::uuid is null or r.cliente_id = $3) and ($4::uuid is null or r.contrato_id = $4)
             and $1::date is not null and $2::date is not null and $5::uuid is null and $6::uuid is null
           order by r.vencimento` },
  { codigo: 'margem_contratos', nome: 'Margem por contrato', categoria: 'Financeiro', modulo: 'dre', valores: true, filtros: ['cliente'],
    colunas: [{ chave: 'codigo', rotulo: 'Contrato' }, { chave: 'numero', rotulo: 'Número' }, { chave: 'receita', rotulo: 'Receita', tipo: 'moeda', total: true },
      { chave: 'impostos', rotulo: 'Impostos', tipo: 'moeda', total: true }, { chave: 'custos', rotulo: 'Custos', tipo: 'moeda', total: true },
      { chave: 'margem', rotulo: 'Margem', tipo: 'moeda', total: true }, { chave: 'margem_pct', rotulo: 'Margem %', tipo: 'pct' }],
    sql: `select codigo, numero, receita, impostos, custos, margem, margem_pct from contratos_margem
           where ($3::uuid is null or cliente_id = $3) and $1::date is not null and $2::date is not null and $4::uuid is null and $5::uuid is null and $6::uuid is null
           order by margem desc` },
  { codigo: 'licitacoes_desempenho', nome: 'Desempenho em licitações', categoria: 'Licitações', modulo: 'licitacoes', filtros: ['inicio', 'fim'],
    colunas: [{ chave: 'status', rotulo: 'Resultado' }, { chave: 'quantidade', rotulo: 'Quantidade', tipo: 'numero', total: true },
      { chave: 'valor_estimado', rotulo: 'Valor estimado', tipo: 'moeda', total: true }, { chave: 'nota_media', rotulo: 'Nota média', tipo: 'numero' }],
    valores: false,
    sql: `select status, count(*)::int quantidade, sum(valor_estimado) valor_estimado, round(avg(nota_aderencia)) nota_media
            from licitacoes where not arquivado and coalesce(data_abertura::date, criado_em::date) between $1 and $2
             and $3::uuid is null and $4::uuid is null and $5::uuid is null and $6::uuid is null
           group by status order by quantidade desc` },
  { codigo: 'maquinas_manutencoes', nome: 'Máquinas e manutenções', categoria: 'Máquinas', modulo: 'maquinas', filtros: ['inicio', 'fim', 'maquina'],
    colunas: [{ chave: 'maquina', rotulo: 'Máquina' }, { chave: 'tipo', rotulo: 'Tipo' }, { chave: 'problema', rotulo: 'Problema' },
      { chave: 'abertura', rotulo: 'Abertura', tipo: 'data' }, { chave: 'conclusao', rotulo: 'Conclusão', tipo: 'data' },
      { chave: 'horas_parada', rotulo: 'Horas parada', tipo: 'numero', total: true }, { chave: 'custo', rotulo: 'Custo', tipo: 'moeda', total: true },
      { chave: 'status', rotulo: 'Status' }],
    sql: `select m.codigo || ' — ' || m.modelo maquina, x.tipo, x.problema, x.abertura, x.conclusao, x.horas_parada, x.custo, x.status
            from manutencoes x join maquinas m on m.id = x.maquina_id
           where not x.arquivado and x.abertura::date between $1 and $2 and ($6::uuid is null or m.id = $6)
             and $3::uuid is null and $4::uuid is null and $5::uuid is null order by x.abertura` },
  { codigo: 'qualidade_lotes', nome: 'Controle de qualidade', categoria: 'Qualidade', modulo: 'lotes', filtros: ['inicio', 'fim', 'cliente', 'contrato'],
    colunas: [{ chave: 'data', rotulo: 'Data', tipo: 'data' }, { chave: 'lote', rotulo: 'Lote' }, { chave: 'contrato', rotulo: 'Contrato' },
      { chave: 'aprovadas', rotulo: 'Aprovadas', tipo: 'numero', total: true }, { chave: 'reprovadas', rotulo: 'Reprovadas', tipo: 'numero', total: true },
      { chave: 'indice', rotulo: '% aprovação', tipo: 'pct' }, { chave: 'responsavel', rotulo: 'Responsável' }],
    sql: `select q.data, l.codigo lote, ct.numero contrato, q.aprovadas, q.reprovadas,
                 round(q.aprovadas * 100.0 / nullif(q.aprovadas + q.reprovadas, 0), 1) indice, u.nome responsavel
            from controle_qualidade q join lotes l on l.id = q.lote_id join contratos ct on ct.id = l.contrato_id
            left join usuarios_nomes u on u.id = q.usuario_id
           where not q.arquivado and q.data between $1 and $2 and ($3::uuid is null or ct.cliente_id = $3) and ($4::uuid is null or ct.id = $4)
             and $5::uuid is null and $6::uuid is null order by q.data, l.codigo` },
];

const filtrosSchema = z.object({
  inicio: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), fim: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  cliente: z.string().uuid().optional().or(z.literal('')), contrato: z.string().uuid().optional().or(z.literal('')),
  operador: z.string().uuid().optional().or(z.literal('')), maquina: z.string().uuid().optional().or(z.literal('')),
  formato: z.enum(['json', 'xlsx']).optional(),
});

function normalizar(q: z.infer<typeof filtrosSchema>): Filtros {
  const hoje = new Date().toISOString().slice(0, 10);
  return {
    inicio: q.inicio ?? hoje.slice(0, 8) + '01', fim: q.fim ?? hoje,
    cliente: q.cliente || null, contrato: q.contrato || null, operador: q.operador || null, maquina: q.maquina || null,
  };
}

export async function executarRelatorio(c: pg.PoolClient, u: Usuario | null, codigo: string, f: Filtros) {
  const r = RELATORIOS.find((x) => x.codigo === codigo);
  if (!r) throw new ErroHttp(404, 'Relatório não encontrado');
  if (u) await exigirPermissao(c, r.modulo);
  if (u?.perfil === 'SUPORTE' && r.valores) throw new ErroHttp(403, 'Seu perfil não vê valores financeiros');
  // o CTE declara os 6 parâmetros: nem todo relatório usa todos
  const linhas = (await c.query(`with _f as (select $1::date, $2::date, $3::uuid, $4::uuid, $5::uuid, $6::uuid) ${r.sql}`, [f.inicio, f.fim, f.cliente, f.contrato, f.operador, f.maquina])).rows;
  // SUPORTE nunca recebe colunas de dinheiro
  const colunas = r.colunas.filter((col) => !(u?.perfil === 'SUPORTE' && col.tipo === 'moeda'));
  const totais: Record<string, number> = {};
  for (const col of colunas.filter((x) => x.total)) totais[col.chave] = linhas.reduce((s, l) => s + Number(l[col.chave] ?? 0), 0);
  return { relatorio: { codigo: r.codigo, nome: r.nome, categoria: r.categoria }, filtros: f, colunas, linhas, totais };
}

export async function relatorioExcel(dados: Awaited<ReturnType<typeof executarRelatorio>>) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(dados.relatorio.nome.slice(0, 31));
  ws.addRow([dados.relatorio.nome]).font = { bold: true, size: 14 };
  ws.addRow([`Período: ${dt(dados.filtros.inicio)} a ${dt(dados.filtros.fim)}`]);
  ws.addRow([]);
  const cab = ws.addRow(dados.colunas.map((c) => c.rotulo));
  cab.font = { bold: true };
  for (const l of dados.linhas) {
    ws.addRow(dados.colunas.map((c) => {
      const v = l[c.chave];
      if (v == null) return null;
      if (c.tipo === 'data') return v instanceof Date ? v : new Date(String(v).slice(0, 10) + 'T12:00:00');
      if (c.tipo && c.tipo !== 'texto') return Number(v);
      return String(v);
    }));
  }
  if (Object.keys(dados.totais).length) {
    ws.addRow(dados.colunas.map((c, i) => (i === 0 ? 'Total' : dados.totais[c.chave] ?? null))).font = { bold: true };
  }
  dados.colunas.forEach((c, i) => {
    const col = ws.getColumn(i + 1);
    col.width = Math.max(12, c.rotulo.length + 4);
    if (c.tipo === 'moeda') col.numFmt = '"R$" #,##0.00';
    if (c.tipo === 'data') col.numFmt = 'dd/mm/yyyy';
    if (c.tipo === 'pct') col.numFmt = '0.0"%"';
  });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

function enviarXlsx(reply: FastifyReply, buf: Buffer, nome: string) {
  return reply.header('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    .header('content-disposition', `attachment; filename="${nome}-${new Date().toISOString().slice(0, 10)}.xlsx"`).send(buf);
}

export async function rotasRelatorios(app: FastifyInstance) {
  app.get('/api/relatorios/catalogo', async (req) => comContexto(req, async (c, u) => {
    await exigirPermissao(c, 'relatorios');
    const lista = [];
    for (const r of RELATORIOS) {
      if (u.perfil === 'SUPORTE' && r.valores) continue;
      if (!(await pode(c, r.modulo))) continue;
      lista.push({ codigo: r.codigo, nome: r.nome, categoria: r.categoria, filtros: r.filtros });
    }
    return lista;
  }));

  app.get('/api/relatorios/executar/:codigo', async (req, reply) => {
    const { codigo } = req.params as { codigo: string };
    const q = filtrosSchema.parse(req.query);
    return comContexto(req, async (c, u) => {
      await exigirPermissao(c, 'relatorios');
      const dados = await executarRelatorio(c, u, codigo, normalizar(q));
      await c.query(`insert into relatorios_gerados (relatorio, filtros) values ($1, $2)`, [codigo, dados.filtros]);
      if (q.formato === 'xlsx') return enviarXlsx(reply, await relatorioExcel(dados), codigo);
      return dados;
    });
  });

  // ---------------- documentos a partir dos modelos
  app.get('/api/documentos/:chave/:id', async (req) => {
    const { chave, id } = req.params as { chave: string; id: string };
    return comContexto(req, async (c) => {
      const d = await montarDocumento(c, chave, id);
      await c.query(`insert into relatorios_gerados (modelo_id, relatorio, filtros) values ($1, $2, $3)`, [d.modelo.id, chave, { id }]);
      return { titulo: d.modelo.nome, versao: d.modelo.versao, html: d.html };
    });
  });

  // pré-visualização do editor de modelos com dados reais (último registro do tipo, ou o indicado)
  app.post('/api/modelos/previsualizar', async (req) => {
    const b = z.object({ chave: z.string(), conteudo: z.string().max(500_000), id: z.string().uuid().optional() }).parse(req.body);
    return comContexto(req, async (c) => {
      const d = DOCUMENTOS[b.chave];
      if (!d) return { html: preencher(b.conteudo, {}), aviso: 'Modelo livre: sem dados de exemplo' };
      const id = b.id ?? (await c.query(`select id from ${d.tabela} where not arquivado order by criado_em desc limit 1`)).rows[0]?.id;
      if (!id) return { html: preencher(b.conteudo, {}), aviso: 'Ainda não há registros para pré-visualizar' };
      return { html: (await montarDocumento(c, b.chave, id, b.conteudo)).html };
    });
  });

  app.get('/api/modelos/variaveis', async () => Object.fromEntries(Object.keys(DOCUMENTOS).map((k) => [k, ['empresa_nome', 'empresa_cnpj', 'empresa_endereco', 'data_hoje']])));

  // nova versão do modelo (ADM): guarda a versão anterior no histórico (log de auditoria)
  app.put('/api/modelos/:id/conteudo', async (req) => {
    const { id } = req.params as { id: string };
    const b = z.object({ conteudo: z.string().max(500_000) }).parse(req.body);
    return comContexto(req, async (c, u) => {
      if (u.perfil !== 'ADM') throw new ErroHttp(403, 'Só o ADM edita modelos');
      const r = await c.query(`update modelos_relatorio set conteudo = $2, versao = versao + 1 where id = $1 returning versao`, [id, b.conteudo]);
      if (!r.rowCount) throw new ErroHttp(404, 'Modelo não encontrado');
      return { versao: r.rows[0].versao };
    });
  });

  // envio do relatório agendado agora (teste) ou de um relatório qualquer por e-mail
  app.post('/api/relatorios/enviar', async (req) => {
    const b = z.object({ codigo: z.string(), destinatarios: z.string().min(3), filtros: filtrosSchema.optional() }).parse(req.body);
    return comContexto(req, async (c, u) => {
      const dados = await executarRelatorio(c, u, b.codigo, normalizar(b.filtros ?? {}));
      return enviarEmail(c, b.destinatarios.split(/[,;\s]+/), `Relatório: ${dados.relatorio.nome}`,
        `<p>Segue o relatório <b>${esc(dados.relatorio.nome)}</b> (${dt(dados.filtros.inicio)} a ${dt(dados.filtros.fim)}).</p>`,
        [{ filename: `${b.codigo}.xlsx`, content: await relatorioExcel(dados) }]);
    });
  });
}
