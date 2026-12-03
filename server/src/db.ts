import pg from 'pg';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { env } from './env.js';

// datas (sem hora) chegam como texto 'aaaa-mm-dd' para não sofrer fuso
pg.types.setTypeParser(1082, (v) => v);
// numeric como número (valores monetários cabem com folga em double)
pg.types.setTypeParser(1700, (v) => (v === null ? null : Number(v)));
pg.types.setTypeParser(20, (v) => (v === null ? null : Number(v)));

export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL ?? env.databaseUrl, max: 20 });

export const COOKIE = 'dg_sessao';

export type Perfil = 'ADM' | 'GERENTE' | 'SUPORTE';
export interface Usuario {
  id: string;
  nome: string;
  email: string;
  perfil: Perfil;
  deve_trocar_senha: boolean;
  termo_pendente: boolean;
  dois_fatores: boolean;
  preferencias: Record<string, unknown>;
  meta_diaria_paginas: number | null;
}

export class ErroHttp extends Error {
  constructor(public status: number, message: string, public codigo?: string) { super(message); }
}

export const ipDe = (req: FastifyRequest) => req.ip?.replace(/^::ffff:/, '') || null;

/** Sessão + transação: valida o token no banco, define o contexto (RLS) e executa fn. */
export async function comContexto<T>(
  req: FastifyRequest,
  fn: (c: pg.PoolClient, u: Usuario) => Promise<T>,
  opcoes: { permitirPendencias?: boolean } = {},
): Promise<T> {
  const token = req.cookies?.[COOKIE];
  if (!token) throw new ErroHttp(401, 'Faça login para continuar', 'sessao');
  const c = await pool.connect();
  try {
    await c.query('begin');
    let u: Usuario;
    try {
      const r = await c.query('select * from auth.contexto($1, $2)', [token, ipDe(req)]);
      u = r.rows[0];
    } catch (e) {
      throw traduzirErro(e);
    }
    if (!opcoes.permitirPendencias && (u.deve_trocar_senha || u.termo_pendente)) {
      throw new ErroHttp(403, 'Conclua as pendências do primeiro acesso', 'pendencias');
    }
    const resultado = await fn(c, u);
    await c.query('commit');
    return resultado;
  } catch (e) {
    await c.query('rollback').catch(() => {});
    throw traduzirErro(e);
  } finally {
    c.release();
  }
}

/** Transação sem sessão (login, convite). */
export async function semContexto<T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('begin');
    const r = await fn(c);
    await c.query('commit');
    return r;
  } catch (e) {
    await c.query('rollback').catch(() => {});
    throw traduzirErro(e);
  } finally {
    c.release();
  }
}

/** Converte erros do Postgres em respostas HTTP claras. */
export function traduzirErro(e: unknown): Error {
  if (e instanceof ErroHttp) return e;
  const pe = e as { code?: string; message?: string; constraint?: string; detail?: string };
  const msg = pe.message ?? 'Erro inesperado';
  switch (pe.code) {
    case '28000': return new ErroHttp(401, msg, 'sessao');
    case 'P0002': return new ErroHttp(401, msg, 'sessao_portal');
    case '42501':
      return new ErroHttp(403, msg.startsWith('permission denied') || msg.includes('row-level security')
        ? 'Seu perfil não tem permissão para esta ação' : msg);
    case '23505': return new ErroHttp(409, mensagemUnica(pe.constraint));
    case '23503': return new ErroHttp(409, 'Este registro está vinculado a outros e não pode ser excluído. Arquive-o.');
    case '23514': return new ErroHttp(400, 'Valor inválido: ' + (pe.constraint ?? 'verifique os campos'));
    case '23502': return new ErroHttp(400, 'Preencha os campos obrigatórios');
    case '22P02': case '22007': case '22008': return new ErroHttp(400, 'Valor em formato inválido');
    case '22023': case 'P0001': return new ErroHttp(400, msg);
  }
  return e instanceof Error ? e : new Error(msg);
}

function mensagemUnica(constraint?: string) {
  if (constraint?.includes('email')) return 'Já existe um usuário com este e-mail';
  if (constraint?.includes('cnpj')) return 'Já existe um cadastro com este CNPJ/CPF';
  if (constraint?.includes('feriados')) return 'Este feriado já está cadastrado';
  return 'Registro duplicado';
}

export function exigir(u: Usuario, condicao: boolean, msg = 'Seu perfil não tem permissão para esta ação') {
  if (!condicao) throw new ErroHttp(403, msg);
}

export async function pode(c: pg.PoolClient, modulo: string, acao = 'ver'): Promise<boolean> {
  const r = await c.query('select app.pode($1, $2) as ok', [modulo, acao]);
  return r.rows[0].ok;
}

export async function exigirPermissao(c: pg.PoolClient, modulo: string, acao = 'ver') {
  if (!(await pode(c, modulo, acao))) throw new ErroHttp(403, 'Seu perfil não tem permissão para esta ação');
}

export type Rq = FastifyRequest;
export type Rp = FastifyReply;

/** Executa consultas na mesma conexão, uma após a outra (pg não aceita consultas simultâneas no mesmo cliente). */
export async function emSequencia<T extends readonly (() => Promise<unknown>)[]>(fns: T):
  Promise<{ -readonly [K in keyof T]: Awaited<ReturnType<T[K]>> }> {
  const r: unknown[] = [];
  for (const f of fns) r.push(await f());
  return r as { -readonly [K in keyof T]: Awaited<ReturnType<T[K]>> };
}
