// Rotas de inteligência artificial (A.8). Tudo o que a IA lê passa pelo contexto do usuário (RLS):
// ela nunca vê nada que a pessoa não poderia ver na tela. Sugestões sempre passam por conferência humana.
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type Anthropic from '@anthropic-ai/sdk';
import type pg from 'pg';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { comContexto, ErroHttp, exigirPermissao, pode } from '../db.js';
import { env } from '../env.js';
import { campoConfianca, clienteIa, documentoPdf, erroIa, extrairJson, MODELO_IA } from '../lib/ia.js';

const LIMITE = 20 * 1024 * 1024;

// ---------------------------------------------------------------- esquemas de extração
const CAMPOS: Record<string, Record<string, 'string' | 'number' | 'boolean'>> = {
  contrato: {
    numero: 'string', numero_processo: 'string', modalidade: 'string', orgao_nome: 'string', orgao_cnpj: 'string', objeto: 'string',
    data_assinatura: 'string', inicio: 'string', fim: 'string', prorrogavel: 'boolean', paginas_contratadas: 'number',
    valor_pagina: 'number', valor_total: 'number', permite_excedente: 'boolean', prazo_pagamento_dias: 'number',
    indice_reajuste: 'string', aliquota_iss: 'number', multas: 'string', garantia_pct: 'number', local_execucao: 'string',
    gestor_nome: 'string', fiscal_nome: 'string',
  },
  aditivo: {
    numero: 'string', tipo: 'string', data: 'string', nova_data_fim: 'string', paginas_delta: 'number',
    novo_valor_pagina: 'number', valor: 'number', justificativa: 'string',
  },
  empenho: { numero: 'string', data: 'string', valor: 'number', dotacao: 'string', tipo: 'string' },
};

const INSTRUCOES: Record<string, string> = {
  contrato: `Você lê contratos administrativos brasileiros de digitalização de documentos.
Extraia os campos pedidos. Datas em AAAA-MM-DD. Valores em número (ponto decimal, sem R$).
modalidade ∈ {Pregão eletrônico, Pregão presencial, Dispensa, Inexigibilidade, Ata de registro de preços, Privado}.
indice_reajuste ∈ {IPCA, IGP-M, INPC, Nenhum}. local_execucao ∈ {Sede do cliente, DigitalGov}.
paginas_contratadas é a quantidade total de páginas/imagens do objeto. valor_pagina é o preço unitário.`,
  aditivo: `Você lê termos aditivos de contratos administrativos brasileiros. Datas AAAA-MM-DD, valores em número.
tipo ∈ {Prazo, Quantidade, Valor, Reajuste, Supressão}. paginas_delta é negativo em supressões.`,
  empenho: `Você lê notas de empenho do setor público brasileiro. Datas AAAA-MM-DD, valores em número.
tipo ∈ {Ordinário, Estimativo, Global}.`,
};
const REGRA_CONFIANCA = `Para cada campo devolva { valor, confianca }. confianca vai de 0 a 1: 1 quando o valor está escrito
literalmente no documento; abaixo de 0,7 quando foi deduzido ou o texto é ambíguo. Use valor null quando o campo não aparece.
Nunca invente números.`;

function esquemaCampos(campos: Record<string, 'string' | 'number' | 'boolean'>) {
  return {
    type: 'object', additionalProperties: false, required: Object.keys(campos),
    properties: Object.fromEntries(Object.entries(campos).map(([k, t]) => [k, campoConfianca(t)])),
  };
}

async function guardarArquivo(c: pg.PoolClient, tabela: string, registro: string, nome: string, tipo: string, buf: Buffer) {
  const dir = join(env.storageDir, tabela);
  await mkdir(dir, { recursive: true });
  const nomeDisco = randomUUID();
  await writeFile(join(dir, nomeDisco), buf);
  const r = await c.query(
    `insert into anexos (tabela, registro_id, nome, tipo, tamanho, url, sha256) values ($1, $2, $3, $4, $5, $6, $7) returning id`,
    [tabela, registro, nome.slice(0, 200), tipo, buf.length, `${tabela}/${nomeDisco}`, createHash('sha256').update(buf).digest('hex')]);
  return r.rows[0].id as string;
}

async function lerUpload(req: FastifyRequest) {
  const arq = await req.file({ limits: { fileSize: LIMITE } });
  if (!arq) throw new ErroHttp(400, 'Envie o arquivo');
  const buf = await arq.toBuffer();
  if (arq.file.truncated) throw new ErroHttp(413, 'Arquivo maior que 20 MB');
  const campos = Object.fromEntries(Object.entries(arq.fields).map(([k, v]) => [k, (v as { value?: string })?.value]));
  return { buf, nome: arq.filename, tipo: arq.mimetype, campos };
}

// ---------------------------------------------------------------- assistente: ferramentas sob RLS
type Ferramenta = { def: Anthropic.Beta.BetaTool; executar: (c: pg.PoolClient, entrada: Record<string, unknown>) => Promise<unknown> };

const FERRAMENTAS: Ferramenta[] = [
  {
    def: {
      name: 'buscar_registros', description: 'Procura clientes, contratos, projetos (cidades) e licitações pelo nome, código, número, cidade ou CNPJ.',
      input_schema: { type: 'object', properties: { termo: { type: 'string' } }, required: ['termo'] },
    },
    executar: async (c, e) => {
      const t = `%${String(e.termo ?? '').trim()}%`;
      return (await c.query(`
        (select 'cliente' tipo, codigo, coalesce(nome_fantasia, razao_social) descricao, status from clientes where not arquivado and (razao_social ilike $1 or nome_fantasia ilike $1 or codigo ilike $1 or cnpj_cpf ilike $1) limit 8)
        union all
        (select 'contrato', codigo, numero || ' — ' || objeto, status from contratos where not arquivado and (codigo ilike $1 or numero ilike $1 or objeto ilike $1) limit 8)
        union all
        (select 'licitacao', codigo, coalesce(orgao_nome, '') || ' — ' || objeto, status from licitacoes where not arquivado and (codigo ilike $1 or objeto ilike $1 or orgao_nome ilike $1) limit 8)
        union all
        (select 'projeto', codigo, nome || ' — ' || cidade || '/' || uf, status from projetos where not arquivado and (codigo ilike $1 or nome ilike $1 or cidade ilike $1) limit 8)`, [t])).rows;
    },
  },
  {
    def: {
      name: 'situacao_contrato', description: 'Saldo de páginas, consumo, previsão de término, valores faturados e a receber de um contrato (pelo código ou número).',
      input_schema: { type: 'object', properties: { contrato: { type: 'string' } }, required: ['contrato'] },
    },
    executar: async (c, e) => (await c.query(`
      select s.*, coalesce(cl.nome_fantasia, cl.razao_social) cliente from contratos_saldo s join clientes cl on cl.id = s.cliente_id
       where s.codigo ilike $1 or s.numero ilike $1 limit 3`, [String(e.contrato ?? '')])).rows,
  },
  {
    def: {
      name: 'producao', description: 'Páginas digitalizadas por dia e por contrato num período (datas AAAA-MM-DD).',
      input_schema: { type: 'object', properties: { inicio: { type: 'string' }, fim: { type: 'string' } }, required: ['inicio', 'fim'] },
    },
    executar: async (c, e) => (await c.query(`
      select a.data, ct.codigo contrato, sum(a.paginas)::bigint paginas from apontamentos a left join contratos ct on ct.id = a.contrato_id
       where not a.arquivado and a.data between $1::date and $2::date group by 1, 2 order by 1, 2 limit 200`, [e.inicio, e.fim])).rows,
  },
  {
    def: {
      name: 'avisos_abertos', description: 'Avisos e pendências ainda não resolvidos (prazos, saldos, cobranças, manutenção).',
      input_schema: { type: 'object', properties: {} },
    },
    executar: async (c) => (await c.query(`
      select tipo, prioridade, mensagem, criado_em::date data from avisos where status <> 'Resolvido' and not arquivado
       order by case prioridade when 'Crítica' then 0 when 'Alta' then 1 when 'Média' then 2 else 3 end, criado_em desc limit 30`)).rows,
  },
  {
    def: {
      name: 'contas_a_receber', description: 'Contas a receber em aberto ou vencidas, com cliente e vencimento.',
      input_schema: { type: 'object', properties: { somente_vencidas: { type: 'boolean' } } },
    },
    executar: async (c, e) => {
      if (!(await pode(c, 'receber'))) return { erro: 'O perfil do usuário não vê valores financeiros.' };
      return (await c.query(`
        select coalesce(cl.nome_fantasia, cl.razao_social) cliente, r.descricao, r.vencimento, r.valor_liquido - r.recebido saldo, r.status
          from contas_receber r join clientes cl on cl.id = r.cliente_id
         where not r.arquivado and r.status in ('Aberta', 'Paga parcial') and ($1::boolean is not true or r.vencimento < current_date)
         order by r.vencimento limit 50`, [e.somente_vencidas ?? null])).rows;
    },
  },
  {
    def: {
      name: 'fluxo_de_caixa', description: 'Projeção de entradas, saídas e saldo para os próximos N dias.',
      input_schema: { type: 'object', properties: { dias: { type: 'integer' } }, required: ['dias'] },
    },
    executar: async (c, e) => {
      if (!(await pode(c, 'caixa'))) return { erro: 'O perfil do usuário não vê o fluxo de caixa.' };
      return (await c.query(`select * from app.fluxo_caixa($1)`, [Math.min(Math.max(Number(e.dias) || 30, 1), 180)])).rows;
    },
  },
];

export async function rotasIa(app: FastifyInstance) {
  // ---------------- leitura de contrato, aditivo ou empenho em PDF (A.8 / 6.2)
  app.post('/api/ia/extrair', async (req) => {
    const { buf, nome, tipo, campos } = await lerUpload(req);
    const doc = z.enum(['contrato', 'aditivo', 'empenho']).parse(campos.tipo_documento ?? 'contrato');
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'contratos', 'criar');
      const ia = await clienteIa(c);
      const id = (await c.query(`insert into extracoes_documento (tipo_documento) values ($1) returning id`, [doc])).rows[0].id;
      const anexo = await guardarArquivo(c, 'extracoes_documento', id, nome, tipo, buf);
      await c.query(`update extracoes_documento set anexo_id = $2 where id = $1`, [id, anexo]);
      const saida = await extrairJson<Record<string, { valor: unknown; confianca: number }>>(ia,
        `${INSTRUCOES[doc]}\n${REGRA_CONFIANCA}`,
        [documentoPdf(buf.toString('base64'), tipo), { type: 'text', text: `Extraia os campos deste ${doc}.` }],
        esquemaCampos(CAMPOS[doc]));
      const valores = Object.fromEntries(Object.entries(saida).map(([k, v]) => [k, v.valor]));
      const confianca = Object.fromEntries(Object.entries(saida).map(([k, v]) => [k, Math.round(Math.min(Math.max(v.confianca, 0), 1) * 100) / 100]));
      // ajuda: localizar o órgão já cadastrado pelo CNPJ
      let cliente: { id: string; nome: string } | undefined;
      const cnpj = String(valores.orgao_cnpj ?? '').replace(/\D/g, '');
      if (cnpj.length === 14) cliente = (await c.query(`select id, razao_social nome from clientes where cnpj_cpf = $1 and not arquivado`, [cnpj])).rows[0];
      await c.query(`update extracoes_documento set campos_extraidos = $2, confianca = $3 where id = $1`, [id, valores, confianca]);
      return { id, anexo_id: anexo, campos: valores, confianca, cliente };
    });
  });

  // conferência: o usuário confirma os campos e o registro de extração fica com quem revisou
  app.post('/api/ia/extracoes/:id/revisado', async (req) => {
    const { id } = req.params as { id: string };
    return comContexto(req, async (c) => {
      await c.query(`update extracoes_documento set revisado_por = app.usuario_id() where id = $1`, [id]);
      return { ok: true };
    });
  });

  // ---------------- triagem de edital (4.3): resumo, exigências, riscos e nota
  app.post('/api/licitacoes/:id/analisar', async (req) => {
    const { id } = req.params as { id: string };
    const temArquivo = req.isMultipart();
    const up = temArquivo ? await lerUpload(req) : undefined;
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'licitacoes', 'editar');
      const l = (await c.query(`select * from licitacoes where id = $1`, [id])).rows[0];
      if (!l) throw new ErroHttp(404, 'Licitação não encontrada');
      const baseRegras = Number((await c.query(`select app.nota_aderencia($1) n`, [`${l.objeto} ${l.orgao_nome ?? ''}`])).rows[0].n ?? 0);
      const temIa = !!(await c.query(`select app.config('integracao.ia_token') #>> '{}' t`)).rows[0]?.t;
      let anexo: string | undefined;
      if (up) anexo = await guardarArquivo(c, 'licitacoes', id, up.nome, up.tipo, up.buf);

      if (!temIa) {
        // sem IA: análise por regras (palavras-chave) — nada é inventado
        const resumo = `Análise automática por palavras-chave (IA não configurada). Objeto: ${l.objeto}`;
        await c.query(`insert into analises_edital (licitacao_id, resumo, exigencias, riscos, criterios_nota, origem)
                       values ($1, $2, '[]', '[]', $3, 'regras')`, [id, resumo, { aderencia_palavras: baseRegras }]);
        await c.query(`update licitacoes set nota_aderencia = $2 where id = $1`, [id, baseRegras]);
        return { origem: 'regras', nota: baseRegras, resumo, exigencias: [], riscos: [] };
      }

      const ia = await clienteIa(c);
      const conteudo: Anthropic.Beta.BetaContentBlockParam[] = [];
      if (up) conteudo.push(documentoPdf(up.buf.toString('base64'), up.tipo));
      conteudo.push({ type: 'text', text: `Dados cadastrados da licitação:
Órgão: ${l.orgao_nome ?? '—'} (${l.cidade ?? ''}/${l.uf ?? ''})
Modalidade: ${l.modalidade}; Objeto: ${l.objeto}
Valor estimado: ${l.valor_estimado ?? '—'}; Páginas estimadas: ${l.paginas_estimadas ?? '—'}
Abertura: ${l.data_abertura ?? '—'}
Nota por palavras-chave já calculada: ${baseRegras}/100.
${up ? 'O edital está anexado.' : 'Não há edital anexado: analise apenas os dados acima e diga o que falta conferir.'}` });
      const r = await extrairJson<{
        resumo: string; nota: number; justificativa_nota: string;
        exigencias: { item: string; categoria: string; atendemos: string }[];
        riscos: { risco: string; gravidade: string }[];
        datas: { evento: string; data: string | null }[];
        paginas_estimadas: number | null; valor_estimado: number | null;
      }>(ia, `Você faz a triagem de editais para a DIGITALGOV, empresa de digitalização e gestão de documentos públicos.
Avalie se vale participar. A nota (0–100) mede aderência do objeto aos serviços da empresa (digitalização, indexação,
GED, guarda de documentos), viabilidade de prazo e de exigências. Liste exigências de habilitação técnica, econômica e
jurídica (categoria ∈ {Técnica, Econômica, Jurídica, Fiscal, Outra}; atendemos ∈ {Sim, Verificar, Não}), riscos
(gravidade ∈ {Baixa, Média, Alta}) e as datas importantes (AAAA-MM-DD ou null). Escreva em português, de forma objetiva.
Não invente o que não estiver no documento.`, conteudo, {
        type: 'object', additionalProperties: false,
        required: ['resumo', 'nota', 'justificativa_nota', 'exigencias', 'riscos', 'datas', 'paginas_estimadas', 'valor_estimado'],
        properties: {
          resumo: { type: 'string' }, nota: { type: 'integer' }, justificativa_nota: { type: 'string' },
          exigencias: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['item', 'categoria', 'atendemos'],
            properties: { item: { type: 'string' }, categoria: { type: 'string' }, atendemos: { type: 'string' } } } },
          riscos: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['risco', 'gravidade'],
            properties: { risco: { type: 'string' }, gravidade: { type: 'string' } } } },
          datas: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['evento', 'data'],
            properties: { evento: { type: 'string' }, data: { type: ['string', 'null'] } } } },
          paginas_estimadas: { type: ['integer', 'null'] }, valor_estimado: { type: ['number', 'null'] },
        },
      }, 'high');
      const nota = Math.min(Math.max(Math.round(r.nota), 0), 100);
      await c.query(`insert into analises_edital (licitacao_id, resumo, exigencias, riscos, criterios_nota, origem)
                     values ($1, $2, $3, $4, $5, 'ia')`,
        [id, r.resumo, JSON.stringify(r.exigencias), JSON.stringify(r.riscos),
         { nota_ia: nota, justificativa: r.justificativa_nota, aderencia_palavras: baseRegras, datas: r.datas, anexo_id: anexo ?? null }]);
      await c.query(`update licitacoes set nota_aderencia = $2,
                       paginas_estimadas = coalesce(paginas_estimadas, $3), valor_estimado = coalesce(valor_estimado, $4)
                     where id = $1`, [id, nota, r.paginas_estimadas, r.valor_estimado]);
      return { ...r, origem: 'ia', nota };
    });
  });

  app.get('/api/licitacoes/:id/analises', async (req) => {
    const { id } = req.params as { id: string };
    return comContexto(req, async (c) => (await c.query(`
      select a.*, u.nome criado_por_nome from analises_edital a left join usuarios_nomes u on u.id = a.criado_por
       where a.licitacao_id = $1 order by a.criado_em desc`, [id])).rows);
  });

  // ---------------- leitura do contador por foto (5.3): a IA sugere, o operador confirma
  app.post('/api/maquinas/:id/leitura-foto', async (req) => {
    const { id } = req.params as { id: string };
    const { buf, nome, tipo } = await lerUpload(req);
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'maquinas', 'ver');
      const m = (await c.query(`select codigo, modelo, (select leitura from leituras_contador where maquina_id = $1 and not arquivado
                                  order by data desc, criado_em desc limit 1) ultima from maquinas where id = $1`, [id])).rows[0];
      if (!m) throw new ErroHttp(404, 'Máquina não encontrada');
      const ia = await clienteIa(c);
      const foto = await guardarArquivo(c, 'maquinas', id, nome, tipo, buf);
      const r = await extrairJson<{ leitura: number | null; confianca: number; observacao: string }>(ia,
        `Você lê o contador de páginas no visor ou relatório de um scanner/copiadora a partir de uma foto.
Devolva apenas o número total do contador. Se houver vários contadores, use o total geral de digitalizações.
confianca de 0 a 1. Se não for possível ler, leitura null e explique em observacao.`,
        [documentoPdf(buf.toString('base64'), tipo),
         { type: 'text', text: `Máquina ${m.codigo}${m.modelo ? ` (${m.modelo})` : ''}. Última leitura registrada: ${m.ultima ?? 'nenhuma'}.` }],
        { type: 'object', additionalProperties: false, required: ['leitura', 'confianca', 'observacao'],
          properties: { leitura: { type: ['integer', 'null'] }, confianca: { type: 'number' }, observacao: { type: 'string' } } }, 'low');
      const alerta = r.leitura != null && m.ultima != null && r.leitura < Number(m.ultima) ? 'Valor lido é menor que a última leitura. Confira.' : null;
      return { foto_id: foto, leitura: r.leitura, confianca: r.confianca, observacao: r.observacao, alerta };
    });
  });

  // ---------------- assistente (A.8): responde perguntas consultando os dados com as permissões do usuário
  app.post('/api/assistente', async (req) => {
    const b = z.object({
      mensagens: z.array(z.object({ papel: z.enum(['usuario', 'assistente']), texto: z.string().max(8000) })).min(1).max(30),
    }).parse(req.body);
    return comContexto(req, async (c) => {
      const ia = await clienteIa(c);
      const u = (await c.query(`select nome, app.perfil() perfil from usuarios where id = app.usuario_id()`)).rows[0];
      const msgs: Anthropic.Beta.BetaMessageParam[] = b.mensagens.map((m) => ({ role: m.papel === 'usuario' ? 'user' : 'assistant', content: m.texto }));
      const sistema = `Você é o assistente do CRM interno da DIGITALGOV (digitalização de documentos para órgãos públicos).
Hoje é ${new Date().toISOString().slice(0, 10)}. Quem pergunta: ${u?.nome ?? 'usuário'} (perfil ${u?.perfil ?? '?'}).
Responda em português do Brasil, curto e direto, com números formatados no padrão brasileiro.
Use as ferramentas para consultar os dados; nunca invente valores. Se uma ferramenta disser que o perfil não tem acesso,
explique isso. Você só consulta: não altera nada no sistema; para mudanças, diga em qual tela o usuário deve ir.`;
      const usadas: string[] = [];
      try {
        for (let volta = 0; volta < 8; volta++) {
          const r = await ia.beta.messages.create({
            model: MODELO_IA, max_tokens: 8000, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
            thinking: { type: 'adaptive' }, output_config: { effort: 'medium' },
            system: sistema, tools: FERRAMENTAS.map((f) => f.def), messages: msgs,
          });
          if (r.stop_reason === 'refusal') return { resposta: 'Não posso ajudar com esse pedido.', ferramentas: usadas };
          msgs.push({ role: 'assistant', content: r.content as Anthropic.Beta.BetaContentBlockParam[] });
          if (r.stop_reason !== 'tool_use') {
            const texto = r.content.filter((x): x is Anthropic.Beta.BetaTextBlock => x.type === 'text').map((x) => x.text).join('\n').trim();
            return { resposta: texto || 'Sem resposta.', ferramentas: usadas };
          }
          const resultados: Anthropic.Beta.BetaToolResultBlockParam[] = [];
          for (const bloco of r.content) {
            if (bloco.type !== 'tool_use') continue;
            const f = FERRAMENTAS.find((x) => x.def.name === bloco.name);
            usadas.push(bloco.name);
            let saida: unknown;
            let erro = false;
            try {
              await c.query('savepoint ferramenta');
              saida = f ? await f.executar(c, bloco.input as Record<string, unknown>) : { erro: 'Ferramenta desconhecida' };
              await c.query('release savepoint ferramenta');
            } catch (e) {
              await c.query('rollback to savepoint ferramenta');
              saida = { erro: (e as Error).message };
              erro = true;
            }
            resultados.push({ type: 'tool_result', tool_use_id: bloco.id, is_error: erro, content: JSON.stringify(saida).slice(0, 60000) });
          }
          msgs.push({ role: 'user', content: resultados });
        }
        return { resposta: 'A pergunta exigiu consultas demais. Tente ser mais específico.', ferramentas: usadas };
      } catch (e) {
        throw erroIa(e);
      }
    });
  });

  // situação da integração (para a tela de configurações e para esconder botões)
  app.get('/api/ia/status', async (req) => comContexto(req, async (c) => ({
    ativa: !!(await c.query(`select app.config('integracao.ia_token') #>> '{}' t`)).rows[0]?.t,
  })));
}
