// Relatórios e modelos de documento (Módulo 14). Relatórios = consultas parametrizadas (tela, Excel, agendamento);
// documentos = modelos HTML com variáveis {{...}} preenchidas com dados reais (impressos/salvos em PDF pelo navegador).
import type { FastifyInstance, FastifyReply } from 'fastify';
import type pg from 'pg';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import { comContexto, ErroHttp, exigirPermissao, pode, type Usuario } from '../db.js';
import { enviarEmail } from '../lib/email.js';
import { documentoDocx, marcaEmpresa, relatorioCsv, relatorioDocx, relatorioPdf, type Marca } from '../lib/exportar.js';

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

/** Substitui {{variavel}}. Valores são escapados; variáveis terminadas em _tabela/_lista/_html já vêm em HTML seguro. */
export function preencher(modelo: string, vars: Record<string, string>) {
  return modelo.replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/gi, (_m, k: string) => {
    if (!(k in vars)) return `<span class="faltando">{{${esc(k)}}}</span>`;
    return /_(tabela|lista|html)$/.test(k) ? vars[k] : esc(vars[k]);
  });
}

export async function empresa(c: pg.PoolClient) {
  const r = await c.query(`select app.config('empresa.razao_social') #>> '{}' nome, app.config('empresa.cnpj') #>> '{}' cnpj,
                                  app.config('empresa.endereco') #>> '{}' endereco, app.config('empresa.telefone') #>> '{}' telefone,
                                  app.config('empresa.email') #>> '{}' email, nullif(app.config('empresa.logo') #>> '{}', '') logo`);
  const logo = r.rows[0].logo && /^data:image\/[a-z+]+;base64,[A-Za-z0-9+/=]+$/.test(r.rows[0].logo) ? r.rows[0].logo : null;
  return { empresa_nome: r.rows[0].nome ?? 'DIGITALGOV', empresa_cnpj: r.rows[0].cnpj ?? '', empresa_endereco: r.rows[0].endereco ?? '',
    empresa_telefone: r.rows[0].telefone ?? '', empresa_email: r.rows[0].email ?? '',
    logo_html: logo ? `<img class="logo" src="${logo}" alt="" style="max-height:60px">` : '' };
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
      const p = (await c.query(`select p.*, cl.razao_social, cl.cnpj_cpf, cl.cidade, cl.uf, ct.nome contato, ct.cargo contato_cargo,
                                       (select nome from usuarios_nomes n where n.id = p.responsavel_id) responsavel
                                  from propostas p join clientes cl on cl.id = p.cliente_id
                                  left join contatos ct on ct.id = p.contato_id where p.id = $1`, [id])).rows[0];
      if (!p) throw new ErroHttp(404, 'Proposta não encontrada');
      const itens = (await c.query(`select servico, unidade, quantidade, valor_unitario, desconto, total from itens_proposta
                                     where proposta_id = $1 and not arquivado order by criado_em`, [id])).rows;
      return {
        proposta_codigo: p.codigo, cliente_nome: p.razao_social, cliente_cnpj: p.cnpj_cpf ?? '', cliente_cidade: p.cidade ? `${p.cidade}/${p.uf}` : '',
        contato_nome: p.contato ?? '', contato_cargo: p.contato_cargo ?? '', responsavel_nome: p.responsavel ?? '',
        data: dt(p.data), validade: dt(p.validade), data_extenso: new Date(String(p.data instanceof Date ? p.data.toISOString() : p.data).slice(0, 10) + 'T12:00:00')
          .toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' }),
        itens_tabela: tabela(['Serviço', 'Unidade', 'Quantidade', 'Valor unitário', 'Desconto', 'Total'],
          itens.map((i) => [i.servico, i.unidade, n0(i.quantidade), brl(i.valor_unitario), `${n4(i.desconto)}%`, brl(i.total)])),
        valor_total: brl(p.valor_total), condicoes_pagamento: p.condicoes_pagamento ?? '', prazo_execucao: p.prazo_execucao ?? '',
        observacoes: p.observacoes ?? '',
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

export async function montarDocumento(c: pg.PoolClient, chave: string, id: string, conteudo?: string, o: { semLogoAuto?: boolean } = {}) {
  const d = DOCUMENTOS[chave];
  if (!d) throw new ErroHttp(404, 'Modelo desconhecido');
  await exigirPermissao(c, d.modulo);
  const modelo = (await c.query(`select id, nome, conteudo, versao from modelos_relatorio where chave = $1 and not arquivado`, [chave])).rows[0];
  if (!modelo) throw new ErroHttp(404, 'Modelo não cadastrado (Relatórios › Modelos)');
  const vars = { ...(await empresa(c)), data_hoje: new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }), ...(await d.vars(c, id)) };
  let fonte: string = conteudo ?? modelo.conteudo;
  // modelos antigos sem {{logo_html}}: a logo da empresa entra no topo do documento
  if (vars.logo_html && !o.semLogoAuto && !/\{\{\s*logo_html\s*\}\}/.test(fonte)) {
    const topo = `<div style="text-align:left;margin-bottom:12px">{{logo_html}}</div>`;
    fonte = /<body[^>]*>/i.test(fonte) ? fonte.replace(/<body[^>]*>/i, (b) => b + topo) : topo + fonte;
  }
  return { modelo, html: preencher(fonte, vars), variaveis: Object.keys(vars) };
}

// ---------------------------------------------------------------- catálogo de relatórios
interface Filtros { inicio: string; fim: string; cliente: string | null; contrato: string | null; operador: string | null; maquina: string | null; projeto?: string | null }
type Coluna = { chave: string; rotulo: string; tipo?: 'numero' | 'moeda' | 'data' | 'pct' | 'texto'; total?: boolean };
interface Relatorio { codigo: string; nome: string; categoria: string; modulo: string; filtros: (keyof Filtros)[]; colunas: Coluna[]; valores?: boolean;
  sql: string }

export const RELATORIOS: Relatorio[] = [
  { codigo: 'producao_diaria', nome: 'Produção diária', categoria: 'Produção', modulo: 'producao', filtros: ['inicio', 'fim', 'cliente', 'contrato', 'projeto', 'operador', 'maquina'],
    colunas: [{ chave: 'data', rotulo: 'Data', tipo: 'data' }, { chave: 'projeto', rotulo: 'Projeto' }, { chave: 'contrato', rotulo: 'Contrato' }, { chave: 'paginas', rotulo: 'Páginas', tipo: 'numero', total: true },
      { chave: 'horas', rotulo: 'Horas', tipo: 'numero', total: true }, { chave: 'paginas_hora', rotulo: 'Páginas/hora', tipo: 'numero' }],
    sql: `select a.data, coalesce(pj.nome || ' — ' || pj.cidade || '/' || pj.uf, 'Histórico') projeto, ct.numero contrato, sum(a.paginas)::bigint paginas, sum(a.horas) horas,
                 round(sum(a.paginas) / nullif(sum(a.horas), 0)) paginas_hora
            from apontamentos a join contratos ct on ct.id = a.contrato_id left join projetos pj on pj.id = a.projeto_id
           where not a.arquivado and a.data between $1 and $2 and ($3::uuid is null or ct.cliente_id = $3) and ($4::uuid is null or ct.id = $4)
             and ($5::uuid is null or a.operador_id = $5) and ($6::uuid is null or a.maquina_id = $6) and ($7::uuid is null or a.projeto_id = $7)
           group by 1, 2, 3 order by 1, 2` },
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
  { codigo: 'producao_projetos', nome: 'Produção por projeto (cidade)', categoria: 'Projetos', modulo: 'projetos', filtros: ['inicio', 'fim', 'cliente', 'contrato', 'projeto'],
    colunas: [{ chave: 'projeto', rotulo: 'Projeto' }, { chave: 'cidade', rotulo: 'Cidade' }, { chave: 'contrato', rotulo: 'Contrato' },
      { chave: 'dias', rotulo: 'Dias com produção', tipo: 'numero' }, { chave: 'paginas', rotulo: 'Páginas', tipo: 'numero', total: true },
      { chave: 'media_dia', rotulo: 'Média/dia', tipo: 'numero' }, { chave: 'meta_dia', rotulo: 'Meta/dia', tipo: 'numero' },
      { chave: 'atingimento', rotulo: 'Atingimento', tipo: 'pct' }, { chave: 'maquinas', rotulo: 'Máquinas usadas', tipo: 'numero' }],
    sql: `select pj.nome projeto, pj.cidade || '/' || pj.uf cidade, ct.numero contrato, count(distinct a.data)::int dias, coalesce(sum(a.paginas), 0)::bigint paginas,
                 round(sum(a.paginas)::numeric / nullif(count(distinct a.data), 0)) media_dia, pj.meta_diaria meta_dia,
                 round(sum(a.paginas) * 100.0 / nullif(count(distinct a.data) * pj.meta_diaria, 0), 1) atingimento,
                 count(distinct a.maquina_id)::int maquinas
            from projetos pj join contratos ct on ct.id = pj.contrato_id
            left join apontamentos a on a.projeto_id = pj.id and not a.arquivado and a.data between $1 and $2
           where not pj.arquivado and ($3::uuid is null or ct.cliente_id = $3) and ($4::uuid is null or ct.id = $4) and ($7::uuid is null or pj.id = $7)
             and $5::uuid is null and $6::uuid is null
           group by pj.id, pj.nome, pj.cidade, pj.uf, ct.numero, pj.meta_diaria order by paginas desc` },
  { codigo: 'producao_projeto_maquina', nome: 'Produção do projeto por máquina e dia', categoria: 'Projetos', modulo: 'projetos', filtros: ['inicio', 'fim', 'projeto', 'maquina', 'operador'],
    colunas: [{ chave: 'data', rotulo: 'Data', tipo: 'data' }, { chave: 'projeto', rotulo: 'Projeto' }, { chave: 'maquina', rotulo: 'Máquina' },
      { chave: 'operador', rotulo: 'Operador' }, { chave: 'turno', rotulo: 'Turno' }, { chave: 'paginas', rotulo: 'Páginas', tipo: 'numero', total: true },
      { chave: 'horas', rotulo: 'Horas', tipo: 'numero', total: true }],
    sql: `select a.data, pj.nome || ' — ' || pj.cidade projeto, m.codigo || ' ' || m.modelo maquina, u.nome operador, a.turno, a.paginas, a.horas
            from apontamentos a join projetos pj on pj.id = a.projeto_id left join maquinas m on m.id = a.maquina_id left join usuarios_nomes u on u.id = a.operador_id
           where not a.arquivado and a.data between $1 and $2 and ($7::uuid is null or a.projeto_id = $7) and ($6::uuid is null or a.maquina_id = $6)
             and ($5::uuid is null or a.operador_id = $5) and $3::uuid is null and $4::uuid is null
           order by a.data, projeto, maquina` },
  { codigo: 'custos_projetos', nome: 'Custos dos projetos (local, café, hospedagem…)', categoria: 'Projetos', modulo: 'projetos', valores: true, filtros: ['inicio', 'fim', 'contrato', 'projeto'],
    colunas: [{ chave: 'projeto', rotulo: 'Projeto' }, { chave: 'tipo', rotulo: 'Tipo' }, { chave: 'descricao', rotulo: 'Descrição' },
      { chave: 'recorrencia', rotulo: 'Recorrência' }, { chave: 'valor', rotulo: 'Valor', tipo: 'moeda' }, { chave: 'meses', rotulo: 'Meses no período', tipo: 'numero' },
      { chave: 'total', rotulo: 'Total no período', tipo: 'moeda', total: true }],
    sql: `select pj.nome || ' — ' || pj.cidade projeto, x.tipo, x.descricao, x.recorrencia, x.valor, m.meses, x.valor * m.meses total
            from projeto_custos x join projetos pj on pj.id = x.projeto_id join contratos ct on ct.id = pj.contrato_id
            cross join lateral (select count(*)::int meses from generate_series(date_trunc('month', $1::date), date_trunc('month', $2::date), interval '1 month') g
                                 where case when x.recorrencia = 'Mensal' then g <= date_trunc('month', coalesce(x.fim, $2::date)) and g >= date_trunc('month', x.inicio)
                                            else g = date_trunc('month', x.inicio) end) m
           where not x.arquivado and not pj.arquivado and m.meses > 0 and ($4::uuid is null or ct.id = $4) and ($7::uuid is null or pj.id = $7)
             and $3::uuid is null and $5::uuid is null and $6::uuid is null
           order by projeto, x.tipo` },
  { codigo: 'equipe_projetos', nome: 'Equipe dos projetos e funções', categoria: 'Projetos', modulo: 'projetos', filtros: ['contrato', 'projeto'],
    colunas: [{ chave: 'projeto', rotulo: 'Projeto' }, { chave: 'nome', rotulo: 'Nome' }, { chave: 'funcao', rotulo: 'Função' },
      { chave: 'acesso', rotulo: 'Acesso ao sistema' }, { chave: 'telefone', rotulo: 'Telefone' }, { chave: 'inicio', rotulo: 'Entrou em', tipo: 'data' }],
    sql: `select pj.nome || ' — ' || pj.cidade projeto, e.nome, f.nome funcao, case when e.usuario_id is null then 'Sem login' else 'Com login' end acesso,
                 e.telefone, e.inicio
            from projeto_equipe e join projetos pj on pj.id = e.projeto_id join contratos ct on ct.id = pj.contrato_id left join funcoes f on f.id = e.funcao_id
           where not e.arquivado and not pj.arquivado and (e.fim is null or e.fim >= current_date) and ($4::uuid is null or ct.id = $4) and ($7::uuid is null or pj.id = $7)
             and $1::date is not null and $2::date is not null and $3::uuid is null and $5::uuid is null and $6::uuid is null
           order by projeto, f.nome nulls last, e.nome` },
];

const filtrosSchema = z.object({
  inicio: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), fim: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  cliente: z.string().uuid().optional().or(z.literal('')), contrato: z.string().uuid().optional().or(z.literal('')),
  operador: z.string().uuid().optional().or(z.literal('')), maquina: z.string().uuid().optional().or(z.literal('')),
  projeto: z.string().uuid().optional().or(z.literal('')),
  formato: z.enum(['json', 'xlsx', 'csv', 'pdf', 'docx']).optional(),
});

function normalizar(q: z.infer<typeof filtrosSchema>): Filtros {
  const hoje = new Date().toISOString().slice(0, 10);
  return {
    inicio: q.inicio ?? hoje.slice(0, 8) + '01', fim: q.fim ?? hoje,
    cliente: q.cliente || null, contrato: q.contrato || null, operador: q.operador || null, maquina: q.maquina || null, projeto: q.projeto || null,
  };
}

export async function executarRelatorio(c: pg.PoolClient, u: Usuario | null, codigo: string, f: Filtros) {
  const r = RELATORIOS.find((x) => x.codigo === codigo);
  if (!r) throw new ErroHttp(404, 'Relatório não encontrado');
  if (u) await exigirPermissao(c, r.modulo);
  if (u?.perfil === 'SUPORTE' && r.valores) throw new ErroHttp(403, 'Seu perfil não vê valores financeiros');
  // o CTE declara os 7 parâmetros: nem todo relatório usa todos
  const linhas = (await c.query(`with _f as (select $1::date, $2::date, $3::uuid, $4::uuid, $5::uuid, $6::uuid, $7::uuid) ${r.sql}`,
    [f.inicio, f.fim, f.cliente, f.contrato, f.operador, f.maquina, f.projeto ?? null])).rows;
  // SUPORTE nunca recebe colunas de dinheiro
  const colunas = r.colunas.filter((col) => !(u?.perfil === 'SUPORTE' && col.tipo === 'moeda'));
  const totais: Record<string, number> = {};
  for (const col of colunas.filter((x) => x.total)) totais[col.chave] = linhas.reduce((s, l) => s + Number(l[col.chave] ?? 0), 0);
  return { relatorio: { codigo: r.codigo, nome: r.nome, categoria: r.categoria }, filtros: f, colunas, linhas, totais };
}

export async function relatorioExcel(dados: Awaited<ReturnType<typeof executarRelatorio>>, m?: Marca) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(dados.relatorio.nome.slice(0, 31).replace(/[\\/*?:[\]]/g, ' '));
  const logo = /^data:image\/(png|jpe?g);base64,(.+)$/.exec(m?.logo ?? '');
  if (logo) {
    const img = wb.addImage({ base64: logo[2], extension: logo[1] === 'png' ? 'png' : 'jpeg' });
    ws.addImage(img, { tl: { col: 0, row: 0 }, ext: { width: 150, height: 50 } });
    ws.addRow([]); ws.addRow([]); ws.addRow([]);
  }
  ws.addRow([dados.relatorio.nome]).font = { bold: true, size: 14 };
  ws.addRow([`${m?.nome ? m.nome + ' · ' : ''}Período: ${dt(dados.filtros.inicio)} a ${dt(dados.filtros.fim)}`]);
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

const TIPOS_ARQUIVO = {
  csv: 'text/csv; charset=utf-8',
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
} as const;
async function enviarArquivo(reply: FastifyReply, formato: keyof typeof TIPOS_ARQUIVO, dados: Awaited<ReturnType<typeof executarRelatorio>>, m: Marca, nome: string) {
  const buf = formato === 'csv' ? relatorioCsv(dados) : formato === 'pdf' ? await relatorioPdf(dados, m) : await relatorioDocx(dados, m);
  return reply.header('content-type', TIPOS_ARQUIVO[formato])
    .header('content-disposition', `attachment; filename="${nome}-${new Date().toISOString().slice(0, 10)}.${formato}"`).send(buf);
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
      if (q.formato === 'xlsx') return enviarXlsx(reply, await relatorioExcel(dados, await marcaEmpresa(c)), codigo);
      if (q.formato && q.formato !== 'json') return enviarArquivo(reply, q.formato, dados, await marcaEmpresa(c), codigo);
      return { ...dados, logo: (await marcaEmpresa(c)).logo };
    });
  });

  // ---------------- documentos a partir dos modelos
  app.get('/api/documentos/:chave/:id', async (req, reply) => {
    const { chave, id } = req.params as { chave: string; id: string };
    return comContexto(req, async (c) => {
      const d = await montarDocumento(c, chave, id);
      await c.query(`insert into relatorios_gerados (modelo_id, relatorio, filtros) values ($1, $2, $3)`, [d.modelo.id, chave, { id }]);
      if ((req.query as { formato?: string }).formato === 'docx') {
        const html = /<html/i.test(d.html) ? d.html : `<!DOCTYPE html><html><body>${d.html}</body></html>`;
        const buf = await documentoDocx(html, { titulo: d.modelo.nome, marca: await marcaEmpresa(c) });
        return reply.header('content-type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
          .header('content-disposition', `attachment; filename="${chave}-${new Date().toISOString().slice(0, 10)}.docx"`).send(buf);
      }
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

  app.get('/api/modelos/variaveis', async () => Object.fromEntries(Object.keys(DOCUMENTOS).map((k) => [k, ['empresa_nome', 'empresa_cnpj', 'empresa_endereco', 'empresa_telefone', 'empresa_email', 'logo_html', 'data_hoje']])));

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
