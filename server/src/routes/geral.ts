// Recursos comuns a todos os módulos: linha do tempo, comentários, anexos, busca global e dashboard.
import type { FastifyInstance } from 'fastify';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, stat, unlink } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { z } from 'zod';
import { comContexto, emSequencia, ErroHttp } from '../db.js';
import { env } from '../env.js';
import { painelNegocio, periodoPadrao } from './comunicacao.js';

const TABELA = /^[a-z_]{2,40}$/;
const UUID = /^[0-9a-f-]{36}$/i;
const LIMITE_ANEXO = 50 * 1024 * 1024;

function alvo(params: unknown) {
  const { tabela, id } = params as { tabela: string; id: string };
  if (!TABELA.test(tabela) || !UUID.test(id)) throw new ErroHttp(400, 'Registro inválido');
  return { tabela, id };
}

export async function rotasGerais(app: FastifyInstance) {
  // ---------------- Linha do tempo (auditoria do registro, respeitando a visibilidade)
  app.get('/api/linha-do-tempo/:tabela/:id', async (req) => {
    const { tabela, id } = alvo(req.params);
    return comContexto(req, async (c) =>
      (await c.query('select * from app.linha_do_tempo($1, $2)', [tabela, id])).rows);
  });

  // ---------------- Comentários
  app.get('/api/comentarios/:tabela/:id', async (req) => {
    const { tabela, id } = alvo(req.params);
    return comContexto(req, async (c) => (await c.query(`
      select c.id, c.texto, c.criado_em, c.atualizado_em, c.usuario_id, u.nome as usuario
        from comentarios c left join usuarios_nomes u on u.id = c.usuario_id
       where c.tabela = $1 and c.registro_id = $2 and not c.arquivado
       order by c.criado_em`, [tabela, id])).rows);
  });

  app.post('/api/comentarios/:tabela/:id', async (req) => {
    const { tabela, id } = alvo(req.params);
    const { texto } = z.object({ texto: z.string().trim().min(1, 'Escreva o comentário').max(5000) }).parse(req.body);
    return comContexto(req, async (c) => {
      const mencoes = [...texto.matchAll(/@([\p{L}.]+)/gu)].map((m) => m[1]);
      const r = await c.query(`insert into comentarios (tabela, registro_id, texto, mencoes) values ($1, $2, $3, $4) returning id`,
        [tabela, id, texto, JSON.stringify(mencoes)]);
      return { id: r.rows[0].id };
    });
  });

  app.post('/api/comentarios/:id/arquivar', async (req) => {
    const { id } = req.params as { id: string };
    return comContexto(req, async (c) => {
      const r = await c.query('update comentarios set arquivado = true where id = $1 returning id', [id]);
      if (!r.rowCount) throw new ErroHttp(403, 'Você só pode remover os seus comentários');
      return { ok: true };
    });
  });

  // ---------------- Anexos (arquivo em disco, metadados no banco sob RLS)
  app.get('/api/anexos/:tabela/:id', async (req) => {
    const { tabela, id } = alvo(req.params);
    return comContexto(req, async (c) => (await c.query(`
      select a.id, a.nome, a.tipo, a.tamanho, a.versao, a.criado_em, u.nome as enviado_por,
             a.versao = max(a.versao) over (partition by a.nome) as atual
        from anexos a left join usuarios_nomes u on u.id = a.criado_por
       where a.tabela = $1 and a.registro_id = $2 and not a.arquivado
       order by a.nome, a.versao desc`, [tabela, id])).rows);
  });

  app.post('/api/anexos/:tabela/:id', async (req) => {
    const { tabela, id } = alvo(req.params);
    const arquivo = await req.file({ limits: { fileSize: LIMITE_ANEXO } });
    if (!arquivo) throw new ErroHttp(400, 'Envie um arquivo');
    const dir = join(env.storageDir, tabela);
    await mkdir(dir, { recursive: true });
    const nomeDisco = randomUUID();
    const destino = join(dir, nomeDisco);
    const hash = createHash('sha256');
    let tamanho = 0;
    await pipeline(arquivo.file, new Transform({
      transform(chunk, _e, cb) { hash.update(chunk); tamanho += chunk.length; cb(null, chunk); },
    }), createWriteStream(destino));
    if (arquivo.file.truncated) { await unlink(destino); throw new ErroHttp(413, 'Arquivo maior que 50 MB'); }
    try {
      return await comContexto(req, async (c) => {
        const r = await c.query(
          `insert into anexos (tabela, registro_id, nome, tipo, tamanho, url, sha256) values ($1, $2, $3, $4, $5, $6, $7)
           returning id, versao`,
          [tabela, id, arquivo.filename.slice(0, 200), arquivo.mimetype, tamanho, `${tabela}/${nomeDisco}`, hash.digest('hex')]);
        return r.rows[0];
      });
    } catch (e) {
      await unlink(destino).catch(() => {});
      throw e;
    }
  });

  app.get('/api/anexos/arquivo/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!UUID.test(id)) throw new ErroHttp(400, 'Anexo inválido');
    const a = await comContexto(req, async (c) =>
      (await c.query('select nome, tipo, url from anexos where id = $1', [id])).rows[0]);
    if (!a) throw new ErroHttp(404, 'Anexo não encontrado');
    const caminho = join(env.storageDir, a.url);
    await stat(caminho).catch(() => { throw new ErroHttp(404, 'Arquivo não encontrado no armazenamento'); });
    const inline = /^(application\/pdf|image\/)/.test(a.tipo ?? '') && (req.query as { baixar?: string }).baixar === undefined;
    reply.header('content-type', a.tipo || 'application/octet-stream');
    reply.header('content-disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(a.nome)}`);
    reply.header('x-content-type-options', 'nosniff');
    return reply.send(createReadStream(caminho));
  });

  app.post('/api/anexos/:id/arquivar', async (req) => {
    const { id } = req.params as { id: string };
    return comContexto(req, async (c) => {
      const r = await c.query('update anexos set arquivado = true where id = $1 returning id', [id]);
      if (!r.rowCount) throw new ErroHttp(403, 'Você só pode remover os anexos que enviou');
      return { ok: true };
    });
  });

  // ---------------- Busca global (cada módulo acrescenta sua fonte; RLS filtra o que o perfil vê)
  app.get('/api/busca', async (req) => {
    const q = String((req.query as { q?: string }).q ?? '').trim();
    if (q.length < 2) return [];
    return comContexto(req, async (c) => {
      const termo = `%${q}%`;
      const r = await c.query(`
        select * from (
          select 'Usuário' as tipo, u.nome as titulo, u.email::text || ' · ' || u.perfil as subtitulo,
                 '/usuarios/' || u.id as rota
            from usuarios u
           where app.pode('usuarios') and not u.arquivado
             and (app.norm(u.nome) like app.norm($1) or app.norm(u.email::text) like app.norm($1))
           limit 5
        ) a
        union all
        select * from (
          select 'Módulo', m.nome, m.grupo, m.rota from modulos m
           where m.disponivel and app.pode(m.codigo) and app.norm(m.nome) like app.norm($1)
           limit 5
        ) b`, [termo]);
      return r.rows;
    });
  });

  // ---------------- Dashboard (o conteúdo de cada perfil cresce a cada etapa)
  app.get('/api/dashboard', async (req) =>
    comContexto(req, async (c, u) => {
      const meu = await c.query(`select app.meus_acessos(current_date::timestamptz) as acessos_hoje`);
      const base: Record<string, unknown> = { perfil: u.perfil, meta_diaria_paginas: u.meta_diaria_paginas };
      if (u.perfil === 'ADM') {
        const [usuarios, atividade, falhas, porPerfil, recentes, porDia] = await emSequencia([
          () => c.query(`select count(*) filter (where ativo and not arquivado)::int as ativos,
                          count(*) filter (where not ativo and not arquivado)::int as inativos,
                          count(*) filter (where bloqueado_ate > now())::int as bloqueados,
                          count(*) filter (where ativo and not arquivado and perfil = 'ADM' and not dois_fatores)::int as adm_sem_2fa,
                          count(*) filter (where ativo and not arquivado and ultimo_acesso is null)::int as convidados
                     from usuarios`),
          () => c.query(`select count(*)::int as n from log_auditoria
                    where data_hora::date = current_date and acao in ('criar', 'editar', 'arquivar', 'restaurar', 'excluir')`),
          () => c.query(`select count(*)::int as n from log_auditoria where acao = 'login_falha' and data_hora > now() - interval '24 hours'`),
          () => c.query(`select perfil::text, count(*)::int as n from usuarios where ativo and not arquivado group by 1 order by 1`),
          () => c.query(`select l.id, l.data_hora, coalesce(u.nome, 'Sistema') as usuario, l.tabela, l.acao, l.descricao
                     from log_auditoria l left join usuarios_nomes u on u.id = l.usuario_id
                    order by l.data_hora desc, l.id desc limit 8`),
          () => c.query(`select d::date as dia,
                          (select count(*)::int from log_auditoria l where l.acao = 'login' and l.data_hora::date = d::date) as acessos
                     from generate_series(current_date - 13, current_date, interval '1 day') d order by 1`),
        ]);
        Object.assign(base, {
          usuarios: usuarios.rows[0], alteracoes_hoje: atividade.rows[0].n, falhas_login_24h: falhas.rows[0].n,
          por_perfil: porPerfil.rows, atividade_recente: recentes.rows, acessos_por_dia: porDia.rows,
        });
      }
      base.meus_acessos_hoje = meu.rows[0].acessos_hoje;
      Object.assign(base, await painelNegocio(c, u, periodoPadrao(req.query as Record<string, string | undefined>)));
      const etapas = await c.query(`
        select m.nome, m.etapa, m.rota from modulos m
         where not m.disponivel and app.pode(m.codigo) order by m.etapa, m.ordem_grupo, m.ordem`);
      base.proximos_modulos = etapas.rows;
      return base;
    }));
}
