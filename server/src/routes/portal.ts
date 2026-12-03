// Portal do cliente (Módulo 17): login próprio, sem acesso a nada interno. Toda leitura/escrita passa por
// funções do banco (app.portal_*) que validam a sessão e só enxergam o cliente do usuário do portal.
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { comContexto, ErroHttp, exigirPermissao, ipDe, semContexto } from '../db.js';
import { env } from '../env.js';
import { empresa, preencher, varsBoletim } from './relatorios.js';

const COOKIE_PORTAL = 'dg_portal';
const opcoes = { path: '/', httpOnly: true, sameSite: 'strict' as const, secure: env.cookieSecure };

// limite simples de tentativas de login por IP (10 a cada 15 minutos)
const tentativas = new Map<string, { n: number; desde: number }>();
function limitar(ip: string) {
  const agora = Date.now();
  const t = tentativas.get(ip);
  if (!t || agora - t.desde > 15 * 60_000) { tentativas.set(ip, { n: 1, desde: agora }); return; }
  t.n++;
  if (t.n > 10) throw new ErroHttp(429, 'Muitas tentativas. Aguarde alguns minutos.');
}

const token = (req: FastifyRequest) => {
  const t = req.cookies[COOKIE_PORTAL];
  if (!t) throw new ErroHttp(401, 'Entre no portal', 'sessao_portal');
  return t;
};

export async function rotasPortal(app: FastifyInstance) {
  app.post('/api/portal/login', async (req, reply) => {
    const b = z.object({ email: z.string().trim().email('Informe o e-mail'), senha: z.string().min(1, 'Informe a senha') }).parse(req.body);
    limitar(ipDe(req) ?? '?');
    const t = await semContexto(async (c) => (await c.query(`select app.portal_login($1, $2, $3) t`, [b.email, b.senha, ipDe(req) ?? ''])).rows[0].t as string | null);
    if (!t) throw new ErroHttp(401, 'E-mail ou senha incorretos');
    reply.setCookie(COOKIE_PORTAL, t, opcoes);
    return { ok: true };
  });

  app.post('/api/portal/sair', async (req, reply) => {
    const t = req.cookies[COOKIE_PORTAL];
    if (t) await semContexto((c) => c.query(`select app.portal_sair($1)`, [t]));
    reply.clearCookie(COOKIE_PORTAL, { path: '/' });
    return { ok: true };
  });

  app.get('/api/portal/dados', async (req) => {
    const t = token(req);
    return semContexto(async (c) => (await c.query(`select app.portal_dados($1) d`, [t])).rows[0].d);
  });

  app.post('/api/portal/medicoes/:id/responder', async (req) => {
    const { id } = req.params as { id: string };
    const b = z.object({ aceitar: z.boolean(), comentario: z.string().trim().max(2000).optional() }).parse(req.body);
    const t = token(req);
    await semContexto((c) => c.query(`select app.portal_responder_medicao($1, $2, $3, $4)`, [t, id, b.aceitar, b.comentario ?? null]));
    return { ok: true };
  });

  app.post('/api/portal/solicitacoes', async (req) => {
    const b = z.object({ contrato_id: z.string().uuid().nullish(), assunto: z.string().trim().min(3, 'Informe o assunto').max(200),
      mensagem: z.string().trim().min(3, 'Escreva a mensagem').max(4000) }).parse(req.body);
    const t = token(req);
    const id = await semContexto(async (c) => (await c.query(`select app.portal_solicitar($1, $2, $3, $4) id`,
      [t, b.contrato_id ?? null, b.assunto, b.mensagem])).rows[0].id);
    return { id };
  });

  // ---------------- lado interno: gerar (ou trocar) a senha de um acesso do portal
  app.post('/api/usuarios-portal/:id/senha', async (req) => {
    const { id } = req.params as { id: string };
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'clientes', 'editar');
      const senha = (await c.query(`select app.portal_gerar_senha($1) s`, [id])).rows[0].s as string;
      return { senha, aviso: 'Anote e envie ao cliente agora: a senha não será exibida novamente.' };
    });
  });

  // boletim de medição para o fiscal (somente das medições que ele vê no portal)
  app.get('/api/portal/medicoes/:id/boletim', async (req) => {
    const { id } = req.params as { id: string };
    const t = token(req);
    return semContexto(async (c) => {
      const b = (await c.query(`select app.portal_boletim($1, $2) b`, [t, id])).rows[0].b as { medicao: Record<string, unknown>; itens: Record<string, unknown>[]; modelo: string; nome: string };
      const vars = { ...(await empresa(c)), data_hoje: new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }), ...varsBoletim(b.medicao, b.itens) };
      return { titulo: b.nome, html: preencher(b.modelo, vars) };
    });
  });
}
