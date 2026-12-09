import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { comContexto, ErroHttp, exigirPermissao } from '../db.js';
import { responderLista, type DefLista, type ParamsLista } from '../lib/lista.js';

const LISTA: DefLista = {
  from: `from usuarios u`,
  chave: 'u.id',
  colunas: {
    nome: { sql: 'u.nome', rotulo: 'Nome' },
    email: { sql: 'u.email::text', rotulo: 'E-mail' },
    funcao: { sql: '(select f.nome from funcoes f where f.id = u.funcao_id)', rotulo: 'Função' },
    perfil: { sql: 'u.perfil::text', rotulo: 'Perfil de acesso', tipo: 'status' },
    telefone: { sql: 'u.telefone', rotulo: 'Telefone' },
    meta_diaria_paginas: { sql: 'u.meta_diaria_paginas', rotulo: 'Meta diária (páginas)', tipo: 'numero' },
    dois_fatores: { sql: 'u.dois_fatores', rotulo: '2 fatores', tipo: 'booleano' },
    ultimo_acesso: { sql: 'u.ultimo_acesso', rotulo: 'Último acesso', tipo: 'datahora' },
    situacao: {
      sql: `case when u.arquivado then 'Arquivado' when not u.ativo then 'Inativo'
                 when u.bloqueado_ate > now() then 'Bloqueado' when u.ultimo_acesso is null then 'Convidado'
                 else 'Ativo' end`,
      rotulo: 'Situação', tipo: 'status',
    },
    criado_em: { sql: 'u.criado_em', rotulo: 'Cadastrado em', tipo: 'datahora' },
  },
  busca: ['u.nome', 'u.email'],
  filtros: {
    perfil: (p) => `u.perfil::text = ${p}`,
    funcao_id: (p) => `u.funcao_id = ${p}::uuid`,
    situacao: (p) => `(case when u.arquivado then 'Arquivado' when not u.ativo then 'Inativo'
                 when u.bloqueado_ate > now() then 'Bloqueado' when u.ultimo_acesso is null then 'Convidado'
                 else 'Ativo' end) = ${p}`,
    dois_fatores: (p) => `u.dois_fatores = (${p} = 'sim')`,
    arquivados: (p) => `(${p} = 'sim' or not u.arquivado)`,
  },
  ordemPadrao: 'u.arquivado, u.nome',
};

const corpo = z.object({
  nome: z.string().trim().min(3, 'Informe o nome completo'),
  email: z.string().trim().toLowerCase().email('E-mail inválido'),
  perfil: z.enum(['ADM', 'GERENTE', 'SUPORTE']),
  meta_diaria_paginas: z.coerce.number().int().min(0).nullable().optional(),
  funcao_id: z.string().uuid().nullable().optional().or(z.literal('').transform(() => null)),
  telefone: z.string().trim().max(30).nullable().optional(),
  ativo: z.boolean().optional(),
});

const COLS = `id, nome, email::text, perfil, meta_diaria_paginas, funcao_id, telefone, ativo, dois_fatores, ultimo_acesso,
  tentativas_falhas, bloqueado_ate, deve_trocar_senha, senha_alterada_em, termo_versao_aceita, termo_aceito_em,
  criado_em, atualizado_em, arquivado,
  (select nome from usuarios_nomes n where n.id = usuarios.criado_por) as criado_por_nome`;

export async function rotasUsuarios(app: FastifyInstance) {
  app.get('/api/usuarios', async (req, reply) =>
    comContexto(req, async (c, u) => {
      await exigirPermissao(c, 'usuarios');
      if (!(req.query as ParamsLista).arquivados) (req.query as ParamsLista).arquivados = 'nao';
      return responderLista(c, LISTA, req.query as ParamsLista, u, reply, 'usuarios');
    }));

  // nomes para campos "responsável" (todos os perfis)
  app.get('/api/usuarios-nomes', async (req) =>
    comContexto(req, async (c) =>
      (await c.query('select id, nome, perfil from usuarios_nomes where ativo order by nome')).rows));

  app.get('/api/usuarios/:id', async (req) =>
    comContexto(req, async (c) => {
      await exigirPermissao(c, 'usuarios');
      const { id } = req.params as { id: string };
      const r = await c.query(`select ${COLS} from usuarios where id = $1`, [id]);
      if (!r.rows[0]) throw new ErroHttp(404, 'Usuário não encontrado');
      const resumo = await c.query(`
        select count(*) filter (where acao = 'login' and data_hora > now() - interval '30 days')::int as acessos_30d,
               count(*) filter (where acao = 'login_falha' and data_hora > now() - interval '30 days')::int as falhas_30d,
               (select count(*)::int from log_auditoria l2 where l2.usuario_id = $1
                  and l2.acao in ('criar', 'editar', 'arquivar', 'restaurar', 'excluir')
                  and l2.data_hora > now() - interval '30 days') as alteracoes_30d
          from log_auditoria where tabela = 'usuarios' and registro_id = $1::text`, [id]);
      const recentes = await c.query(`
        select l.id, l.data_hora, l.tabela, l.acao, l.descricao, l.registro_id
          from log_auditoria l where l.usuario_id = $1 order by l.data_hora desc limit 10`, [id]);
      return { ...r.rows[0], resumo: resumo.rows[0], atividade_recente: recentes.rows };
    }));

  app.post('/api/usuarios', async (req) => {
    const b = corpo.parse(req.body);
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'usuarios', 'criar');
      const r = await c.query(
        `insert into usuarios (nome, email, perfil, meta_diaria_paginas, ativo, funcao_id, telefone) values ($1, $2, $3, $4, coalesce($5, true), $6, $7)
         returning id`, [b.nome, b.email, b.perfil, b.meta_diaria_paginas ?? null, b.ativo ?? null, b.funcao_id ?? null, b.telefone || null]);
      const id = r.rows[0].id;
      const t = await c.query(`select app.gerar_token_usuario($1, 'convite') as t`, [id]);
      return { id, link: `/acesso/${t.rows[0].t}` };
    });
  });

  app.put('/api/usuarios/:id', async (req) => {
    const b = corpo.parse(req.body);
    const { id } = req.params as { id: string };
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'usuarios', 'editar');
      const r = await c.query(
        `update usuarios set nome = $2, email = $3, perfil = $4, meta_diaria_paginas = $5, ativo = coalesce($6, ativo),
                funcao_id = $7, telefone = $8
          where id = $1 returning id`, [id, b.nome, b.email, b.perfil, b.meta_diaria_paginas ?? null, b.ativo ?? null, b.funcao_id ?? null, b.telefone || null]);
      if (!r.rowCount) throw new ErroHttp(404, 'Usuário não encontrado');
      return { id };
    });
  });

  const acoes: Record<string, string> = {
    convite: `select app.gerar_token_usuario($1, 'convite') as link`,
    'redefinir-senha': `select app.gerar_token_usuario($1, 'redefinicao') as link`,
    'resetar-2fa': `select app.resetar_2fa($1)`,
    desbloquear: `select app.desbloquear_usuario($1)`,
    'encerrar-sessoes': `select app.encerrar_sessoes($1)`,
    desativar: `update usuarios set ativo = false where id = $1`,
    ativar: `update usuarios set ativo = true where id = $1`,
    arquivar: `update usuarios set arquivado = true where id = $1`,
    restaurar: `update usuarios set arquivado = false, ativo = true where id = $1`,
  };

  app.post('/api/usuarios/:id/:acao', async (req) => {
    const { id, acao } = req.params as { id: string; acao: string };
    const sql = acoes[acao];
    if (!sql) throw new ErroHttp(404, 'Ação desconhecida');
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'usuarios', acao === 'arquivar' ? 'arquivar' : 'editar');
      const r = await c.query(sql, [id]);
      const link = r.rows[0]?.link;
      return { ok: true, ...(link ? { link: `/acesso/${link}` } : {}) };
    });
  });

  // ações em lote
  app.post('/api/usuarios-lote', async (req) => {
    const b = z.object({ ids: z.array(z.string().uuid()).min(1), acao: z.enum(['desativar', 'ativar', 'arquivar']) }).parse(req.body);
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'usuarios', b.acao === 'arquivar' ? 'arquivar' : 'editar');
      for (const id of b.ids) await c.query(acoes[b.acao], [id]);
      return { ok: true, total: b.ids.length };
    });
  });

  app.get('/api/usuarios/:id/sessoes', async (req) =>
    comContexto(req, async (c) => {
      await exigirPermissao(c, 'usuarios');
      const { id } = req.params as { id: string };
      return (await c.query('select * from app.sessoes_usuario($1)', [id])).rows;
    }));

  // exclusão definitiva (somente ADM; a política RLS garante)
  app.delete('/api/usuarios/:id', async (req) => {
    const { id } = req.params as { id: string };
    return comContexto(req, async (c, u) => {
      if (u.perfil !== 'ADM') throw new ErroHttp(403, 'Somente o ADM exclui definitivamente');
      if (id === u.id) throw new ErroHttp(400, 'Você não pode excluir o próprio usuário');
      const r = await c.query('delete from usuarios where id = $1 and arquivado', [id]);
      if (!r.rowCount) throw new ErroHttp(400, 'Arquive o usuário antes de excluí-lo definitivamente');
      return { ok: true };
    });
  });
}
