import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { COOKIE, comContexto, ErroHttp, ipDe, semContexto } from '../db.js';
import { env } from '../env.js';
import { gerarSegredo, otpauthUrl, verificar } from '../totp.js';

const cookieOpts = { path: '/', httpOnly: true, sameSite: 'strict' as const, secure: env.cookieSecure };

export async function rotasAuth(app: FastifyInstance) {
  app.post('/api/auth/login', async (req, reply) => {
    const b = z.object({ email: z.string().trim().min(3), senha: z.string().min(1) }).parse(req.body);
    const r = await semContexto((c) =>
      c.query('select * from auth.login($1, $2, $3, $4)', [b.email, b.senha, ipDe(req), req.headers['user-agent'] ?? '']));
    const x = r.rows[0];
    if (x.token) reply.setCookie(COOKIE, x.token, cookieOpts);
    const mensagens: Record<string, string> = {
      invalido: 'E-mail ou senha incorretos',
      bloqueado: 'Acesso bloqueado por excesso de tentativas. Tente novamente mais tarde ou peça ao ADM para desbloquear.',
      inativo: 'Usuário inativo. Fale com o administrador.',
    };
    if (mensagens[x.status]) {
      reply.code(x.status === 'invalido' ? 401 : 423);
      return { status: x.status, mensagem: mensagens[x.status], bloqueado_ate: x.bloqueado_ate };
    }
    return { status: x.status };
  });

  // cadastro do 2º fator: gera o segredo e guarda como pendente na sessão
  app.post('/api/auth/mfa/iniciar', async (req) => {
    const token = req.cookies[COOKIE];
    if (!token) throw new ErroHttp(401, 'Faça login novamente', 'sessao');
    return semContexto(async (c) => {
      const d = (await c.query('select * from auth.mfa_dados($1)', [token])).rows[0];
      if (!d) throw new ErroHttp(401, 'Sessão expirada. Faça login novamente.', 'sessao');
      if (d.totp_secret) throw new ErroHttp(400, 'O segundo fator já está cadastrado');
      const segredo = d.secret_pendente ?? gerarSegredo();
      await c.query('select auth.mfa_guardar_pendente($1, $2)', [token, segredo]);
      return { segredo, otpauth: otpauthUrl(segredo, d.email) };
    });
  });

  app.post('/api/auth/mfa', async (req) => {
    const token = req.cookies[COOKIE];
    if (!token) throw new ErroHttp(401, 'Faça login novamente', 'sessao');
    const { codigo } = z.object({ codigo: z.string() }).parse(req.body);
    // a falha precisa ficar registrada: a transação termina antes de responder o erro
    const resultado = await semContexto(async (c) => {
      const d = (await c.query('select * from auth.mfa_dados($1)', [token])).rows[0];
      if (!d) return 'sessao';
      const cadastro = !d.totp_secret;
      const segredo = d.totp_secret ?? d.secret_pendente;
      if (!segredo) return 'sem_cadastro';
      const passo = verificar(segredo, codigo);
      if (passo === null) {
        await c.query(`select app.registrar_evento('usuarios', $1::text, 'login_falha', 'Código de 2 fatores incorreto', null, $1::uuid)`, [d.usuario_id]);
        return 'incorreto';
      }
      const ok = (await c.query('select auth.mfa_confirmar($1, $2, $3) as ok', [token, passo, cadastro])).rows[0].ok;
      return ok ? 'ok' : 'reutilizado';
    });
    if (resultado === 'sessao') throw new ErroHttp(401, 'Sessão expirada. Faça login novamente.', 'sessao');
    if (resultado === 'sem_cadastro') throw new ErroHttp(400, 'Inicie o cadastro do segundo fator');
    if (resultado === 'incorreto') throw new ErroHttp(401, 'Código incorreto. Confira o horário do celular e tente de novo.');
    if (resultado === 'reutilizado') throw new ErroHttp(401, 'Código já utilizado. Aguarde o próximo.');
    return { status: 'ok' };
  });

  app.post('/api/auth/logout', async (req, reply) => {
    const token = req.cookies[COOKIE];
    if (token) await semContexto((c) => c.query('select auth.logout($1)', [token]));
    reply.clearCookie(COOKIE, { path: '/' });
    return { ok: true };
  });

  // usuário atual + menu (módulos permitidos) + permissões do perfil
  app.get('/api/auth/me', async (req) =>
    comContexto(req, async (c, u) => {
      const menu = await c.query(`
        select m.codigo, m.nome, m.grupo, m.rota, m.icone, m.etapa, m.disponivel, m.ordem_grupo, m.ordem,
               app.pode(m.codigo, 'ver') as ver, app.pode(m.codigo, 'criar') as criar,
               app.pode(m.codigo, 'editar') as editar, app.pode(m.codigo, 'arquivar') as arquivar,
               app.pode(m.codigo, 'aprovar') as aprovar
          from modulos m where not m.arquivado
         order by m.ordem_grupo, m.ordem`);
      const empresa = await c.query(`select chave, valor #>> '{}' as valor from configuracoes
                                      where chave in ('empresa.nome_fantasia', 'lgpd.termo_versao')`);
      return {
        usuario: u,
        modulos: menu.rows.filter((m) => m.ver),
        empresa: Object.fromEntries(empresa.rows.map((r) => [r.chave, r.valor])),
      };
    }, { permitirPendencias: true }));

  app.post('/api/auth/senha', async (req) => {
    const b = z.object({ atual: z.string(), nova: z.string() }).parse(req.body);
    return comContexto(req, async (c) => {
      await c.query('select app.trocar_minha_senha($1, $2)', [b.atual, b.nova]);
      return { ok: true };
    }, { permitirPendencias: true });
  });

  app.get('/api/auth/termo', async (req) =>
    comContexto(req, async (c) => {
      const r = await c.query(`select chave, valor #>> '{}' as valor from configuracoes where chave in ('lgpd.termo_texto', 'lgpd.termo_versao')`);
      const m = Object.fromEntries(r.rows.map((x) => [x.chave, x.valor]));
      return { texto: m['lgpd.termo_texto'], versao: m['lgpd.termo_versao'] };
    }, { permitirPendencias: true }));

  app.post('/api/auth/termo', async (req) =>
    comContexto(req, async (c) => { await c.query('select app.aceitar_termo()'); return { ok: true }; },
      { permitirPendencias: true }));

  // convite / redefinição por link
  app.get('/api/auth/token/:token', async (req) => {
    const { token } = req.params as { token: string };
    const r = await semContexto((c) => c.query('select * from auth.consultar_token($1)', [token]));
    if (!r.rows[0]) throw new ErroHttp(404, 'Link inválido ou expirado. Peça um novo ao administrador.');
    return r.rows[0];
  });

  app.post('/api/auth/token/:token', async (req) => {
    const { token } = req.params as { token: string };
    const { senha } = z.object({ senha: z.string() }).parse(req.body);
    const r = await semContexto((c) => c.query('select auth.usar_token($1, $2, $3) as ok', [token, senha, ipDe(req)]));
    if (!r.rows[0].ok) throw new ErroHttp(404, 'Link inválido ou expirado. Peça um novo ao administrador.');
    return { ok: true };
  });

  // preferências de tela (tema, colunas, filtros salvos)
  app.put('/api/preferencias/:chave', async (req) => {
    const { chave } = req.params as { chave: string };
    if (!/^[a-z0-9_.:-]{1,80}$/i.test(chave)) throw new ErroHttp(400, 'Chave inválida');
    const valor = (req.body as { valor?: unknown })?.valor;
    return comContexto(req, async (c) => {
      if (valor === null || valor === undefined) {
        await c.query('delete from preferencias_usuario where usuario_id = app.usuario_id() and chave = $1', [chave]);
      } else {
        await c.query(`insert into preferencias_usuario (chave, valor) values ($1, $2)
                       on conflict (usuario_id, chave) do update set valor = excluded.valor, atualizado_em = now()`,
          [chave, JSON.stringify(valor)]);
      }
      return { ok: true };
    }, { permitirPendencias: true });
  });

  // minhas sessões
  app.get('/api/auth/sessoes', async (req) =>
    comContexto(req, async (c) => (await c.query('select * from app.sessoes_usuario(app.usuario_id())')).rows));

  app.post('/api/auth/sessoes/encerrar', async (req, reply) => {
    await comContexto(req, async (c) => c.query('select app.encerrar_sessoes(app.usuario_id())'));
    reply.clearCookie(COOKIE, { path: '/' });
    return { ok: true };
  });
}
