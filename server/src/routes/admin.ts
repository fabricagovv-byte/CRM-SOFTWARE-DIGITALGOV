import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { comContexto, emSequencia, ErroHttp, exigirPermissao } from '../db.js';
import { responderLista, type DefLista, type ParamsLista } from '../lib/lista.js';

const FERIADOS: DefLista = {
  from: 'from feriados f where not f.arquivado',
  chave: 'f.id',
  colunas: {
    data: { sql: 'f.data', rotulo: 'Data', tipo: 'data' },
    descricao: { sql: 'f.descricao', rotulo: 'Descrição' },
    abrangencia: { sql: 'f.abrangencia', rotulo: 'Abrangência', tipo: 'status' },
    uf: { sql: 'f.uf', rotulo: 'UF' },
    cidade: { sql: 'f.cidade', rotulo: 'Cidade' },
  },
  busca: ['f.descricao', 'f.cidade', 'f.uf'],
  filtros: {
    ano: (p) => `extract(year from f.data) = ${p}::int`,
    abrangencia: (p) => `f.abrangencia = ${p}`,
  },
  ordemPadrao: 'f.data',
};

const AUDITORIA: DefLista = {
  from: `from log_auditoria l left join usuarios_nomes u on u.id = l.usuario_id
         left join modulos m on m.codigo = l.tabela`,
  chave: 'l.id',
  colunas: {
    data_hora: { sql: 'l.data_hora', rotulo: 'Data e hora', tipo: 'datahora' },
    usuario: { sql: `coalesce(u.nome, 'Sistema')`, rotulo: 'Usuário' },
    tabela: { sql: 'l.tabela', rotulo: 'Tabela' },
    registro_id: { sql: 'l.registro_id', rotulo: 'Registro' },
    acao: { sql: 'l.acao', rotulo: 'Ação', tipo: 'status' },
    descricao: {
      sql: `coalesce(l.descricao, case l.acao when 'criar' then 'Novo registro' when 'excluir' then 'Registro excluído'
              else 'Campos: ' || (select string_agg(k, ', ') from jsonb_object_keys(coalesce(l.valor_depois, l.valor_antes, '{}'::jsonb)) k) end)`,
      rotulo: 'Descrição / campos',
    },
    ip: { sql: 'host(l.ip)', rotulo: 'IP' },
  },
  busca: ['l.descricao', 'l.tabela', 'l.registro_id', 'u.nome', 'l.valor_depois', 'l.valor_antes'],
  filtros: {
    usuario_id: (p) => `l.usuario_id = ${p}::uuid`,
    tabela: (p) => `l.tabela = ${p}`,
    acao: (p) => `l.acao = ${p}`,
    de: (p) => `l.data_hora >= ${p}::date`,
    ate: (p) => `l.data_hora < ${p}::date + 1`,
    registro_id: (p) => `l.registro_id = ${p}`,
  },
  ordemPadrao: 'l.data_hora desc, l.id desc',
};

export async function rotasAdmin(app: FastifyInstance) {
  // ---------------- Permissões (matriz perfil × módulo × ação)
  app.get('/api/permissoes', async (req) =>
    comContexto(req, async (c) => {
      await exigirPermissao(c, 'usuarios');
      const r = await c.query(`
        select p.id, p.perfil, p.modulo, p.ver, p.criar, p.editar, p.arquivar, p.aprovar, p.escopo,
               m.nome, m.grupo, m.somente_adm, m.ordem_grupo, m.ordem
          from permissoes p join modulos m on m.codigo = p.modulo
         order by m.ordem_grupo, m.ordem, p.perfil`);
      return r.rows;
    }));

  app.put('/api/permissoes/:id', async (req) => {
    const { id } = req.params as { id: string };
    const b = z.object({
      ver: z.boolean(), criar: z.boolean(), editar: z.boolean(), arquivar: z.boolean(), aprovar: z.boolean(),
      escopo: z.enum(['todos', 'equipe', 'proprios']),
    }).parse(req.body);
    return comContexto(req, async (c) => {
      const r = await c.query(
        `update permissoes set ver = $2, criar = $3, editar = $4, arquivar = $5, aprovar = $6, escopo = $7
          where id = $1 returning id, perfil, modulo, ver, criar, editar, arquivar, aprovar, escopo`,
        [id, b.ver, b.criar, b.editar, b.arquivar, b.aprovar, b.escopo]);
      if (!r.rowCount) throw new ErroHttp(403, 'Somente o ADM altera permissões');
      return r.rows[0];
    });
  });

  // ---------------- Limites de aprovação
  app.get('/api/limites', async (req) =>
    comContexto(req, async (c) => {
      await exigirPermissao(c, 'usuarios');
      return (await c.query(`
        select l.id, l.perfil, l.tipo, l.valor_limite, t.descricao, t.unidade
          from limites_aprovacao l join tipos_limite t on t.tipo = l.tipo
         order by t.ordem, l.perfil`)).rows;
    }));

  app.put('/api/limites/:id', async (req) => {
    const { id } = req.params as { id: string };
    const b = z.object({ valor_limite: z.number().min(0).nullable() }).parse(req.body);
    return comContexto(req, async (c) => {
      const r = await c.query(`update limites_aprovacao set valor_limite = $2 where id = $1 and perfil <> 'ADM' returning id`,
        [id, b.valor_limite]);
      if (!r.rowCount) throw new ErroHttp(403, 'Limite não pode ser alterado');
      return { ok: true };
    });
  });

  // ---------------- Configurações
  app.get('/api/configuracoes', async (req) =>
    comContexto(req, async (c) => {
      await exigirPermissao(c, 'configuracoes');
      const r = await c.query(`
        select chave, grupo, rotulo, descricao, tipo, opcoes, sensivel, ordem, atualizado_em,
               case when sensivel then (case when coalesce(valor #>> '{}', '') = '' then '""'::jsonb else '"••••••"'::jsonb end)
                    else valor end as valor,
               sensivel and coalesce(valor #>> '{}', '') <> '' as preenchido
          from configuracoes order by grupo, ordem`);
      return r.rows;
    }));

  app.put('/api/configuracoes/:chave', async (req) => {
    const { chave } = req.params as { chave: string };
    const { valor } = z.object({ valor: z.unknown() }).parse(req.body);
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'configuracoes', 'editar');
      const cfg = (await c.query('select tipo from configuracoes where chave = $1', [chave])).rows[0];
      if (!cfg) throw new ErroHttp(404, 'Configuração não encontrada');
      if (cfg.tipo === 'segredo' && valor === '••••••') return { ok: true }; // não alterado
      const v = validarConfig(cfg.tipo, valor);
      await c.query('update configuracoes set valor = $2 where chave = $1', [chave, JSON.stringify(v)]);
      return { ok: true };
    });
  });

  // ---------------- Numeração dos códigos
  app.get('/api/numeracao', async (req) =>
    comContexto(req, async (c) => {
      await exigirPermissao(c, 'configuracoes');
      return (await c.query(`
        select n.tipo, n.descricao, n.prefixo, n.por_ano, n.digitos,
               n.prefixo || '-' || case when n.por_ano then extract(year from now())::int || '-' else '' end
                 || lpad('1', n.digitos, '0') as exemplo
          from numeracao n order by n.descricao`)).rows;
    }));

  app.put('/api/numeracao/:tipo', async (req) => {
    const { tipo } = req.params as { tipo: string };
    const b = z.object({
      prefixo: z.string().trim().toUpperCase().regex(/^[A-Z]{1,6}$/, 'Prefixo: de 1 a 6 letras'),
      digitos: z.number().int().min(2).max(8),
    }).parse(req.body);
    return comContexto(req, async (c) => {
      const r = await c.query('update numeracao set prefixo = $2, digitos = $3 where tipo = $1 returning tipo', [tipo, b.prefixo, b.digitos]);
      if (!r.rowCount) throw new ErroHttp(403, 'Somente o ADM altera a numeração');
      return { ok: true };
    });
  });

  // ---------------- Feriados
  const feriado = z.object({
    data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida'),
    descricao: z.string().trim().min(3, 'Informe a descrição'),
    abrangencia: z.enum(['Nacional', 'Estadual', 'Municipal', 'Ponto facultativo']),
    uf: z.string().trim().toUpperCase().length(2).nullable().optional().or(z.literal('').transform(() => null)),
    cidade: z.string().trim().nullable().optional(),
  });

  app.get('/api/feriados', async (req, reply) =>
    comContexto(req, async (c, u) => responderLista(c, FERIADOS, req.query as ParamsLista, u, reply, 'feriados')));

  app.post('/api/feriados', async (req) => {
    const b = feriado.parse(req.body);
    return comContexto(req, async (c) => {
      const r = await c.query(`insert into feriados (data, descricao, abrangencia, uf, cidade) values ($1, $2, $3, $4, $5) returning id`,
        [b.data, b.descricao, b.abrangencia, b.uf ?? null, b.cidade || null]);
      return { id: r.rows[0].id };
    });
  });

  app.put('/api/feriados/:id', async (req) => {
    const { id } = req.params as { id: string };
    const b = feriado.parse(req.body);
    return comContexto(req, async (c) => {
      const r = await c.query(`update feriados set data = $2, descricao = $3, abrangencia = $4, uf = $5, cidade = $6 where id = $1 returning id`,
        [id, b.data, b.descricao, b.abrangencia, b.uf ?? null, b.cidade || null]);
      if (!r.rowCount) throw new ErroHttp(403, 'Somente o ADM altera feriados');
      return { id };
    });
  });

  app.post('/api/feriados/:id/arquivar', async (req) => {
    const { id } = req.params as { id: string };
    return comContexto(req, async (c) => {
      const r = await c.query('update feriados set arquivado = true where id = $1 returning id', [id]);
      if (!r.rowCount) throw new ErroHttp(403, 'Somente o ADM arquiva feriados');
      return { ok: true };
    });
  });

  // ---------------- Auditoria
  app.get('/api/auditoria', async (req, reply) =>
    comContexto(req, async (c, u) => {
      await exigirPermissao(c, 'auditoria');
      return responderLista(c, AUDITORIA, req.query as ParamsLista, u, reply, 'auditoria');
    }));

  app.get('/api/auditoria/opcoes', async (req) =>
    comContexto(req, async (c) => {
      await exigirPermissao(c, 'auditoria');
      const [tabelas, acoes] = await emSequencia([
        () => c.query('select distinct tabela from log_auditoria order by 1'),
        () => c.query('select distinct acao from log_auditoria order by 1'),
      ]);
      return { tabelas: tabelas.rows.map((r) => r.tabela), acoes: acoes.rows.map((r) => r.acao) };
    }));

  app.get('/api/auditoria/:id', async (req) =>
    comContexto(req, async (c) => {
      await exigirPermissao(c, 'auditoria');
      const { id } = req.params as { id: string };
      const r = await c.query(`select l.*, host(l.ip) as ip, coalesce(u.nome, 'Sistema') as usuario
                                 from log_auditoria l left join usuarios_nomes u on u.id = l.usuario_id where l.id = $1`, [id]);
      if (!r.rows[0]) throw new ErroHttp(404, 'Registro não encontrado');
      return r.rows[0];
    }));
}

function validarConfig(tipo: string, valor: unknown): unknown {
  const erro = (m: string) => { throw new ErroHttp(400, m); };
  switch (tipo) {
    case 'numero': case 'percentual': case 'moeda': {
      const n = typeof valor === 'number' ? valor : Number(String(valor).replace(',', '.'));
      if (!Number.isFinite(n) || n < 0) erro('Informe um número maior ou igual a zero');
      if (tipo === 'percentual' && n > 100) erro('O percentual deve estar entre 0 e 100');
      return n;
    }
    case 'booleano': return Boolean(valor);
    case 'lista_numeros': {
      const arr = Array.isArray(valor) ? valor : String(valor).split(/[;,\s]+/).filter(Boolean);
      const nums = arr.map((x) => Number(x));
      if (nums.some((n) => !Number.isFinite(n) || n < 0)) erro('Informe números separados por vírgula');
      return [...new Set(nums)].sort((a, b) => a - b);
    }
    case 'email': {
      const s = String(valor ?? '').trim();
      if (s && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s)) erro('E-mail inválido');
      return s;
    }
    case 'imagem': {
      const s = String(valor ?? '').trim();
      if (s && !/^data:image\/(png|jpe?g|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(s)) erro('Envie uma imagem PNG, JPG, SVG ou WebP');
      if (s.length > 3_000_000) erro('Imagem muito grande (máximo 2 MB)');
      return s;
    }
    case 'url': {
      const s = String(valor ?? '').trim();
      if (s && !/^https?:\/\/\S+$/.test(s)) erro('Endereço deve começar com http:// ou https://');
      return s;
    }
    default: return String(valor ?? '');
  }
}
