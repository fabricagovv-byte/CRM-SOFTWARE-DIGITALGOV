// Motor genérico de cadastros: cada recurso descreve tabela, campos e lista;
// as rotas de lista, detalhe, criar, editar, arquivar, opções e o esquema para a
// tela saem daqui. Toda leitura/escrita roda sob o contexto do usuário (RLS).
import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { comContexto, ErroHttp, exigirPermissao, type Usuario } from '../db.js';
import { podeVerValores, responderLista, type DefLista, type ParamsLista } from './lista.js';

export type TipoCampo = 'texto' | 'texto_longo' | 'inteiro' | 'numero' | 'moeda' | 'percentual' | 'data' | 'datahora'
  | 'booleano' | 'opcao' | 'ref' | 'email' | 'telefone' | 'cnpj_cpf' | 'cep' | 'uf' | 'json' | 'lista_ids';

export interface Campo {
  nome: string;
  rotulo: string;
  tipo: TipoCampo;
  obrigatorio?: boolean;
  opcoes?: string[];
  /** recurso referenciado (para tipo ref) */
  ref?: string;
  grupo?: string;
  monetario?: boolean;
  somenteLeitura?: boolean;
  /** só pode ser informado ao criar */
  criarApenas?: boolean;
  ajuda?: string;
  padrao?: unknown;
  largura?: 1 | 2 | 3;
  visivelSe?: { campo: string; valores: unknown[] };
  /** não aparece no formulário (preenchido por ação ou pelo sistema) */
  oculto?: boolean;
}

export interface FiltroFront {
  chave: string; rotulo: string; tipo: 'selecao' | 'data' | 'texto';
  opcoes?: { valor: string; rotulo: string }[];
  ref?: string;
}

export interface Recurso {
  nome: string;
  tabela: string;
  modulo: string;
  singular: string;
  plural: string;
  /** expressão SQL do rótulo, com a tabela no alias t */
  rotulo: string;
  campos: Campo[];
  lista: DefLista;
  filtros?: FiltroFront[];
  /** campo que liga ao registro pai (ex.: cliente_id) */
  pai?: string;
  /** colunas extras no detalhe (alias x = registro) */
  extras?: string;
  /** condição extra para as opções de seleção (alias t) */
  filtroOpcoes?: string;
  ordemOpcoes?: string;
  /** rota da tela de detalhe; sem ela, edita no painel */
  rota?: string;
  /** só serve de referência (sem rotas de escrita) */
  somenteOpcoes?: boolean;
  /** recurso sem arquivamento por usuários (ex.: itens filhos removidos de verdade) */
  excluirFilho?: boolean;
  antesSalvar?: (c: pg.PoolClient, dados: Record<string, unknown>, u: Usuario, id?: string) => Promise<void> | void;
  depoisSalvar?: (c: pg.PoolClient, id: string, u: Usuario, criado: boolean) => Promise<void> | void;
}

export const recursos = new Map<string, Recurso>();
export function registrar(...rs: Recurso[]) { for (const r of rs) recursos.set(r.nome, r); }

export function recurso(nome: string): Recurso {
  const r = recursos.get(nome);
  if (!r) throw new ErroHttp(404, 'Cadastro não encontrado');
  return r;
}

const UUID = /^[0-9a-f-]{36}$/i;
export const ehUuid = (v: unknown) => typeof v === 'string' && UUID.test(v);

function converter(c: Campo, v: unknown): unknown {
  if (v === undefined) return undefined;
  if (v === '' || v === null) return c.tipo === 'booleano' ? false : null;
  switch (c.tipo) {
    case 'inteiro': {
      const n = Number(v);
      if (!Number.isInteger(n)) throw new ErroHttp(400, `${c.rotulo}: informe um número inteiro`, 'validacao');
      return n;
    }
    case 'numero': case 'moeda': case 'percentual': {
      const n = typeof v === 'number' ? v : Number(String(v).replace(/\./g, '').replace(',', '.'));
      if (!Number.isFinite(n)) throw new ErroHttp(400, `${c.rotulo}: número inválido`, 'validacao');
      if (c.tipo === 'percentual' && (n < 0 || n > 100)) throw new ErroHttp(400, `${c.rotulo}: entre 0 e 100`, 'validacao');
      return n;
    }
    case 'booleano': return v === true || v === 'true' || v === 'sim';
    case 'opcao':
      if (c.opcoes && !c.opcoes.includes(String(v))) throw new ErroHttp(400, `${c.rotulo}: opção inválida`, 'validacao');
      return String(v);
    case 'ref':
      if (!ehUuid(v)) throw new ErroHttp(400, `${c.rotulo}: seleção inválida`, 'validacao');
      return v;
    case 'json': return typeof v === 'string' ? v : JSON.stringify(v);
    case 'lista_ids': return Array.isArray(v) ? v.filter(ehUuid) : [];
    case 'email': {
      const s = String(v).trim();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s)) throw new ErroHttp(400, `${c.rotulo}: e-mail inválido`, 'validacao');
      return s.toLowerCase();
    }
    case 'uf': return String(v).trim().toUpperCase().slice(0, 2);
    default: return typeof v === 'string' ? v.trim() : v;
  }
}

/** Separa os campos graváveis do corpo, valida obrigatórios e opções. */
export function dadosGravaveis(r: Recurso, corpo: Record<string, unknown>, u: Usuario, criando: boolean) {
  const dados: Record<string, unknown> = {};
  for (const c of r.campos) {
    if (c.somenteLeitura || (c.criarApenas && !criando)) continue;
    if (c.monetario && !podeVerValores(u)) continue;
    if (!(c.nome in corpo)) {
      if (criando && c.padrao !== undefined) dados[c.nome] = c.padrao;
      continue;
    }
    dados[c.nome] = converter(c, corpo[c.nome]);
  }
  if (criando) {
    for (const c of r.campos) {
      if (!c.obrigatorio || c.somenteLeitura || (c.monetario && !podeVerValores(u))) continue;
      if (c.visivelSe && !c.visivelSe.valores.includes(dados[c.visivelSe.campo])) continue;
      const v = dados[c.nome];
      if (v === undefined || v === null || v === '') throw new ErroHttp(400, `Preencha: ${c.rotulo}`, 'validacao');
    }
  } else {
    for (const c of r.campos) {
      if (c.obrigatorio && c.nome in dados && (dados[c.nome] === null || dados[c.nome] === '')) {
        throw new ErroHttp(400, `Preencha: ${c.rotulo}`, 'validacao');
      }
    }
  }
  return dados;
}

export async function inserir(c: pg.PoolClient, tabela: string, dados: Record<string, unknown>) {
  const ks = Object.keys(dados);
  const r = await c.query(
    ks.length
      ? `insert into ${tabela} (${ks.map((k) => `"${k}"`).join(', ')}) values (${ks.map((_, i) => `$${i + 1}`).join(', ')}) returning id`
      : `insert into ${tabela} default values returning id`,
    ks.map((k) => dados[k]));
  return r.rows[0].id as string;
}

export async function atualizar(c: pg.PoolClient, tabela: string, id: string, dados: Record<string, unknown>) {
  const ks = Object.keys(dados);
  if (!ks.length) return;
  const r = await c.query(`update ${tabela} set ${ks.map((k, i) => `"${k}" = $${i + 2}`).join(', ')} where id = $1 returning id`,
    [id, ...ks.map((k) => dados[k])]);
  if (!r.rowCount) throw new ErroHttp(403, 'Registro não encontrado ou sem permissão para alterar');
}

/** Registro com os rótulos das referências e sem valores em R$ para o Suporte. */
export async function lerRegistro(c: pg.PoolClient, r: Recurso, id: string, u: Usuario) {
  if (!ehUuid(id)) throw new ErroHttp(400, 'Identificador inválido');
  const refs = r.campos.filter((f) => f.tipo === 'ref' && f.ref && recursos.has(f.ref)).map((f) => {
    const alvo = recursos.get(f.ref!)!;
    return `(select ${alvo.rotulo} from ${alvo.tabela} t where t.id = x.${f.nome}) as "${f.nome}__rotulo"`;
  });
  const extras = [refs.join(', '), r.extras ?? '', `(select nome from usuarios_nomes n where n.id = x.criado_por) as criado_por_nome`,
    `(select ${r.rotulo} from ${r.tabela} t where t.id = x.id) as _rotulo`].filter(Boolean).join(', ');
  const q = await c.query(`select x.*, ${extras} from ${r.tabela} x where x.id = $1`, [id]);
  const linha = q.rows[0];
  if (!linha) throw new ErroHttp(404, `${r.singular} não encontrado(a)`);
  return ocultarValores(r, linha, u);
}

export function ocultarValores(r: Recurso, linha: Record<string, unknown>, u: Usuario) {
  if (podeVerValores(u)) return linha;
  for (const c of r.campos) if (c.monetario) delete linha[c.nome];
  return linha;
}

export function esquemaPublico(r: Recurso, u: Usuario) {
  return {
    nome: r.nome, modulo: r.modulo, singular: r.singular, plural: r.plural, rota: r.rota, pai: r.pai,
    campos: r.campos.filter((c) => !c.monetario || podeVerValores(u)),
    filtros: r.filtros ?? [],
  };
}

export async function rotasRecursos(app: FastifyInstance) {
  app.get('/api/esquema/:recurso', async (req) => {
    const r = recurso((req.params as { recurso: string }).recurso);
    return comContexto(req, async (c, u) => { await exigirPermissao(c, r.modulo); return esquemaPublico(r, u); });
  });

  app.get('/api/r/:recurso', async (req, reply) => {
    const r = recurso((req.params as { recurso: string }).recurso);
    if (r.somenteOpcoes) throw new ErroHttp(404, 'Cadastro não encontrado');
    const p = req.query as ParamsLista;
    return comContexto(req, async (c, u) => {
      await exigirPermissao(c, r.modulo);
      if (!p.arquivados) p.arquivados = 'nao';
      const def: DefLista = {
        ...r.lista,
        chave: 't.id',
        filtros: {
          ...r.lista.filtros,
          arquivados: (v) => `(${v} = 'sim' or not t.arquivado)`,
          ...(r.pai ? { pai: (v: string) => `t.${r.pai} = ${v}::uuid` } : {}),
        },
      };
      return responderLista(c, def, p, u, reply, r.nome);
    });
  });

  // opções para campos de seleção (busca por rótulo)
  app.get('/api/opcoes/:recurso', async (req) => {
    const r = recurso((req.params as { recurso: string }).recurso);
    const { q = '', id, pai } = req.query as { q?: string; id?: string; pai?: string };
    return comContexto(req, async (c) => {
      const conds = ['not t.arquivado'];
      const params: unknown[] = [];
      if (id) { params.push(id); conds.splice(0, 1, `t.id = $${params.length}::uuid`); }
      else if (q.trim()) { params.push(`%${q.trim()}%`); conds.push(`app.norm((${r.rotulo})::text) like app.norm($${params.length})`); }
      if (pai && r.pai && ehUuid(pai)) { params.push(pai); conds.push(`t.${r.pai} = $${params.length}::uuid`); }
      if (r.filtroOpcoes && !id) conds.push(r.filtroOpcoes);
      const sql = `select t.id, ${r.rotulo} as rotulo from ${r.tabela} t where ${conds.join(' and ')}
                    order by ${r.ordemOpcoes ?? '2'} limit 30`;
      return (await c.query(sql, params)).rows;
    });
  });

  app.get('/api/r/:recurso/:id', async (req) => {
    const { recurso: nome, id } = req.params as { recurso: string; id: string };
    const r = recurso(nome);
    return comContexto(req, async (c, u) => { await exigirPermissao(c, r.modulo); return lerRegistro(c, r, id, u); });
  });

  app.post('/api/r/:recurso', async (req) => {
    const r = recurso((req.params as { recurso: string }).recurso);
    if (r.somenteOpcoes) throw new ErroHttp(404, 'Cadastro não encontrado');
    return comContexto(req, async (c, u) => {
      const dados = dadosGravaveis(r, (req.body ?? {}) as Record<string, unknown>, u, true);
      await r.antesSalvar?.(c, dados, u);
      const id = await inserir(c, r.tabela, dados);
      await r.depoisSalvar?.(c, id, u, true);
      return lerRegistro(c, r, id, u);
    });
  });

  app.put('/api/r/:recurso/:id', async (req) => {
    const { recurso: nome, id } = req.params as { recurso: string; id: string };
    const r = recurso(nome);
    if (r.somenteOpcoes) throw new ErroHttp(404, 'Cadastro não encontrado');
    return comContexto(req, async (c, u) => {
      if (!ehUuid(id)) throw new ErroHttp(400, 'Identificador inválido');
      const dados = dadosGravaveis(r, (req.body ?? {}) as Record<string, unknown>, u, false);
      await r.antesSalvar?.(c, dados, u, id);
      await atualizar(c, r.tabela, id, dados);
      await r.depoisSalvar?.(c, id, u, false);
      return lerRegistro(c, r, id, u);
    });
  });

  for (const [acao, valor] of [['arquivar', true], ['restaurar', false]] as const) {
    app.post(`/api/r/:recurso/:id/${acao}`, async (req) => {
      const { recurso: nome, id } = req.params as { recurso: string; id: string };
      const r = recurso(nome);
      const { motivo } = (req.body ?? {}) as { motivo?: string };
      return comContexto(req, async (c) => {
        if (!ehUuid(id)) throw new ErroHttp(400, 'Identificador inválido');
        if (r.excluirFilho && valor) {
          const x = await c.query(`delete from ${r.tabela} where id = $1`, [id]).catch(async (e) => {
            if ((e as { code?: string }).code === '42501') return { rowCount: 0 };
            throw e;
          });
          if (x.rowCount) return { ok: true };
        }
        const q = await c.query(`update ${r.tabela} set arquivado = $2 where id = $1 returning id`, [id, valor]);
        if (!q.rowCount) throw new ErroHttp(403, 'Registro não encontrado ou sem permissão');
        if (motivo) await c.query(`select app.registrar_evento($1, $2, $3, $4)`, [r.tabela, id, acao, `Motivo: ${motivo}`]);
        return { ok: true };
      });
    });
  }

  app.delete('/api/r/:recurso/:id', async (req) => {
    const { recurso: nome, id } = req.params as { recurso: string; id: string };
    const r = recurso(nome);
    return comContexto(req, async (c, u) => {
      if (u.perfil !== 'ADM') throw new ErroHttp(403, 'Exclusão definitiva é exclusiva do ADM');
      const q = await c.query(`delete from ${r.tabela} where id = $1 and arquivado returning id`, [id]);
      if (!q.rowCount) throw new ErroHttp(400, 'Arquive o registro antes de excluir definitivamente');
      return { ok: true };
    });
  });
}
