// Padrão de LISTA (Parte 0.5): busca, filtros, ordenação, paginação e exportação Excel,
// sempre executando sob o contexto/RLS do usuário.
import type pg from 'pg';
import ExcelJS from 'exceljs';
import type { FastifyReply } from 'fastify';
import { ErroHttp, type Usuario } from '../db.js';

export type TipoColuna = 'texto' | 'data' | 'datahora' | 'moeda' | 'numero' | 'percentual' | 'status' | 'booleano';

export interface Coluna {
  sql: string;
  rotulo: string;
  tipo?: TipoColuna;
  /** oculta para quem não pode ver valores em R$ (SUPORTE) */
  monetario?: boolean;
}

export interface DefLista {
  /** consulta base: "from ... where ..." (sem order/limit) */
  from: string;
  colunas: Record<string, Coluna>;
  /** expressões pesquisadas pela busca textual */
  busca: string[];
  /** filtros aceitos: chave -> função que devolve o SQL usando o parâmetro $n */
  filtros?: Record<string, (p: string) => string>;
  ordemPadrao: string;
  /** coluna sempre devolvida (não precisa estar entre as visíveis) */
  chave?: string;
}

export interface ParamsLista {
  q?: string;
  ordem?: string;
  dir?: string;
  pagina?: string;
  tamanho?: string;
  colunas?: string;
  formato?: string;
  [filtro: string]: string | undefined;
}

export const podeVerValores = (u: Usuario) => u.perfil !== 'SUPORTE';

function montar(def: DefLista, p: ParamsLista, u: Usuario) {
  const params: unknown[] = [];
  const conds: string[] = [];
  const add = (v: unknown) => { params.push(v); return `$${params.length}`; };
  const q = (p.q ?? '').trim();
  if (q) {
    const ph = add(`%${q}%`);
    conds.push('(' + def.busca.map((b) => `app.norm(${b}::text) like app.norm(${ph})`).join(' or ') + ')');
  }
  for (const [k, f] of Object.entries(def.filtros ?? {})) {
    const v = p[k];
    if (v !== undefined && v !== '') conds.push(f(add(v)));
  }
  const visiveis = Object.entries(def.colunas).filter(([, c]) => !c.monetario || podeVerValores(u));
  const ordemCol = visiveis.find(([k]) => k === p.ordem);
  const dir = p.dir === 'desc' ? 'desc' : 'asc';
  const order = ordemCol ? `${ordemCol[1].sql} ${dir} nulls last` : def.ordemPadrao;
  const where = conds.length ? (/\bwhere\b/i.test(def.from) ? ' and ' : ' where ') + conds.join(' and ') : '';
  return { params, visiveis, from: def.from + where, order };
}

export async function listar(c: pg.PoolClient, def: DefLista, p: ParamsLista, u: Usuario) {
  const { params, visiveis, from, order } = montar(def, p, u);
  const tamanho = [25, 50, 100].includes(Number(p.tamanho)) ? Number(p.tamanho) : 25;
  const pagina = Math.max(1, Number(p.pagina) || 1);
  const sel = visiveis.map(([k, col]) => `${col.sql} as "${k}"`);
  if (def.chave) sel.unshift(`${def.chave} as "_id"`);
  // mesma conexão (transação com o contexto do usuário): consultas em sequência
  const linhas = await c.query(`select ${sel.join(', ')} ${from} order by ${order} limit ${tamanho} offset ${(pagina - 1) * tamanho}`, params);
  const total = await c.query(`select count(*)::int as n ${from}`, params);
  return {
    linhas: linhas.rows,
    total: total.rows[0].n as number,
    pagina,
    tamanho,
    colunas: visiveis.map(([k, col]) => ({ chave: k, rotulo: col.rotulo, tipo: col.tipo ?? 'texto' })),
  };
}

export async function exportarExcel(
  c: pg.PoolClient, def: DefLista, p: ParamsLista, u: Usuario, reply: FastifyReply, nomeArquivo: string,
) {
  const { params, visiveis, from, order } = montar(def, p, u);
  const pedidas = (p.colunas ?? '').split(',').filter(Boolean);
  const cols = pedidas.length ? visiveis.filter(([k]) => pedidas.includes(k)) : visiveis;
  if (!cols.length) throw new ErroHttp(400, 'Escolha ao menos uma coluna');
  const r = await c.query(
    `select ${cols.map(([k, col]) => `${col.sql} as "${k}"`).join(', ')} ${from} order by ${order} limit 50000`, params);
  await c.query(`select app.registrar_evento($1, null, 'exportar', $2)`,
    [nomeArquivo, `Exportação Excel: ${r.rowCount} linha(s)`]);

  const wb = new ExcelJS.Workbook();
  wb.creator = 'DigitalGov CRM';
  const ws = wb.addWorksheet(nomeArquivo.slice(0, 30));
  ws.columns = cols.map(([k, col]) => ({
    header: col.rotulo, key: k,
    width: Math.max(12, Math.min(48, col.rotulo.length + 6)),
    style: {
      numFmt: col.tipo === 'moeda' ? '"R$" #,##0.00' : col.tipo === 'data' ? 'dd/mm/yyyy'
        : col.tipo === 'datahora' ? 'dd/mm/yyyy hh:mm' : col.tipo === 'percentual' ? '0.0"%"' : undefined,
    },
  }));
  for (const linha of r.rows) {
    const o: Record<string, unknown> = {};
    for (const [k, col] of cols) {
      const v = linha[k];
      if (v == null) o[k] = null;
      else if (col.tipo === 'data') o[k] = new Date(String(v) + 'T12:00:00');
      else if (col.tipo === 'booleano') o[k] = v ? 'Sim' : 'Não';
      else o[k] = v;
    }
    ws.addRow(o);
  }
  ws.getRow(1).font = { bold: true };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
  const buf = await wb.xlsx.writeBuffer();
  const data = new Date().toISOString().slice(0, 10);
  reply
    .header('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    .header('content-disposition', `attachment; filename="${nomeArquivo}-${data}.xlsx"`);
  return Buffer.from(buf as ArrayBuffer);
}

/** Lista ou exporta, conforme ?formato=xlsx */
export async function responderLista(
  c: pg.PoolClient, def: DefLista, p: ParamsLista, u: Usuario, reply: FastifyReply, nome: string,
) {
  if (p.formato === 'xlsx') return exportarExcel(c, def, p, u, reply, nome);
  return listar(c, def, p, u);
}
