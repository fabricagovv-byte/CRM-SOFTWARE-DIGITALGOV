import './env.js';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import fstatic from '@fastify/static';
import { existsSync } from 'node:fs';
import { ZodError } from 'zod';
import { env } from './env.js';
import { ErroHttp, pool } from './db.js';
import { rotasAuth } from './routes/auth.js';
import { rotasUsuarios } from './routes/usuarios.js';
import { rotasAdmin } from './routes/admin.js';
import { rotasGerais } from './routes/geral.js';
import { rotasRecursos } from './lib/recurso.js';
import { rotasOperacao } from './routes/operacao.js';
import { rotasFaturamento } from './routes/faturamento.js';
import { rotasIa } from './routes/ia.js';
import { rotasComercial } from './routes/comercial.js';
import { rotasComunicacao } from './routes/comunicacao.js';
import { rotasRelatorios } from './routes/relatorios.js';
import { rotasImportacao } from './routes/importacao.js';
import { rotasPortal } from './routes/portal.js';
import { rotasGerador } from './routes/gerador.js';
import { iniciarAgendador } from './agendador.js';
import './recursos/definicoes.js';

export async function criarApp() {
  const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? 'info' }, trustProxy: true, bodyLimit: 8 * 1024 * 1024 });
  await app.register(cookie);
  await app.register(multipart, { limits: { files: 1 } });

  // cabeçalhos de segurança + sistema interno: nunca indexar
  app.addHook('onSend', async (_req, reply) => {
    reply.header('x-robots-tag', 'noindex, nofollow');
    reply.header('x-frame-options', 'SAMEORIGIN');
    reply.header('referrer-policy', 'same-origin');
    reply.header('x-content-type-options', 'nosniff');
  });
  // proteção CSRF simples: requisições que alteram dados precisam do cabeçalho da aplicação
  app.addHook('onRequest', async (req) => {
    if (req.url.startsWith('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)
        && req.headers['x-requested-with'] !== 'digitalgov-crm') {
      throw new ErroHttp(400, 'Requisição inválida');
    }
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof ZodError) {
      const primeiro = err.issues[0];
      return reply.code(400).send({ erro: primeiro?.message ?? 'Dados inválidos', campo: primeiro?.path?.join('.') });
    }
    if (err instanceof ErroHttp) return reply.code(err.status).send({ erro: err.message, codigo: err.codigo });
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status < 500) return reply.code(status).send({ erro: (err as Error).message });
    req.log.error(err);
    return reply.code(500).send({ erro: 'Erro interno. Tente novamente; se persistir, avise o administrador.' });
  });

  await app.register(rotasAuth);
  await app.register(rotasUsuarios);
  await app.register(rotasAdmin);
  await app.register(rotasGerais);
  await app.register(rotasRecursos);
  await app.register(rotasOperacao);
  await app.register(rotasFaturamento);
  await app.register(rotasIa);
  await app.register(rotasComercial);
  await app.register(rotasComunicacao);
  await app.register(rotasRelatorios);
  await app.register(rotasImportacao);
  await app.register(rotasPortal);
  await app.register(rotasGerador);

  app.get('/api/saude', async () => {
    await pool.query('select 1');
    return { ok: true };
  });
  app.all('/api/*', async () => { throw new ErroHttp(404, 'Rota não encontrada'); });

  // interface (build do Vite); qualquer rota que não seja /api devolve o index.html
  if (existsSync(env.webDist)) {
    await app.register(fstatic, { root: env.webDist, wildcard: false });
    app.setNotFoundHandler((_req, reply) => reply.sendFile('index.html'));
  }
  return app;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop()!)) {
  const app = await criarApp();
  await app.listen({ port: env.port, host: '0.0.0.0' });
  iniciarAgendador(app.log);
}
