// Gerador de propostas: modelos com papel timbrado (cabeçalho e rodapé em imagem) ou criados pela IA a partir de
// uma proposta de exemplo. A proposta sai em HTML (impressão/PDF pelo navegador) ou Word.
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { comContexto, ErroHttp, exigirPermissao } from '../db.js';
import { clienteIa, documentoPdf, extrairJson } from '../lib/ia.js';
import { documentoDocx, marcaEmpresa } from '../lib/exportar.js';
import { montarDocumento } from './relatorios.js';

const IMAGEM = /^data:image\/(png|jpe?g|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=]+$/;
const imagem = z.string().max(3_000_000, 'Imagem muito grande (máximo 2 MB)').refine((v) => v === '' || IMAGEM.test(v), 'Envie uma imagem PNG ou JPG').nullable().optional();

export const VARIAVEIS_PROPOSTA = [
  ['logo_html', 'Logo da empresa'], ['empresa_nome', 'Razão social da empresa'], ['empresa_cnpj', 'CNPJ da empresa'], ['empresa_endereco', 'Endereço da empresa'],
  ['empresa_telefone', 'Telefone da empresa'], ['empresa_email', 'E-mail da empresa'],
  ['proposta_codigo', 'Número da proposta'], ['data', 'Data (dd/mm/aaaa)'], ['data_extenso', 'Data por extenso'], ['validade', 'Validade'],
  ['cliente_nome', 'Cliente'], ['cliente_cnpj', 'CNPJ do cliente'], ['cliente_cidade', 'Cidade do cliente'],
  ['contato_nome', 'A/C (contato)'], ['contato_cargo', 'Cargo do contato'], ['responsavel_nome', 'Responsável na empresa'],
  ['itens_tabela', 'Tabela de serviços e valores'], ['valor_total', 'Valor total'],
  ['condicoes_pagamento', 'Condições de pagamento'], ['prazo_execucao', 'Prazo de execução'], ['observacoes', 'Observações'],
] as const;

/** Remove o que não pode ir num modelo: scripts, eventos, iframes e links javascript:. */
export function limparHtml(h: string) {
  return h.replace(/<\s*(script|style|iframe|object|embed|link|meta)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*(script|iframe|object|embed|link|meta)[^>]*\/?>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*("|')\s*javascript:[^"']*\2/gi, '$1="#"');
}

export async function rotasGerador(app: FastifyInstance) {
  // nome e logo da empresa para o menu, relatórios e documentos (qualquer usuário logado)
  app.get('/api/marca', async (req) => comContexto(req, async (c) => {
    const m = await marcaEmpresa(c);
    return { nome: m.nome, logo: m.logo };
  }));

  app.get('/api/propostas/modelos', async (req) => comContexto(req, async (c) => {
    await exigirPermissao(c, 'propostas');
    return {
      variaveis: VARIAVEIS_PROPOSTA.map(([chave, rotulo]) => ({ chave, rotulo })),
      modelos: (await c.query(`select id, nome, origem, versao, conteudo, timbrado_topo, timbrado_rodape, chave = 'proposta_comercial' padrao, atualizado_em
                                 from modelos_relatorio where categoria = 'Propostas' and not arquivado order by chave = 'proposta_comercial' desc, nome`)).rows,
    };
  }));

  const corpoModelo = z.object({
    nome: z.string().trim().min(2, 'Dê um nome ao modelo').max(120),
    conteudo: z.string().max(500_000).optional(),
    timbrado_topo: imagem, timbrado_rodape: imagem,
  });

  app.post('/api/propostas/modelos', async (req) => {
    const b = corpoModelo.parse(req.body);
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'propostas', 'criar');
      const base = b.conteudo ?? (await c.query(`select conteudo from modelos_relatorio where chave = 'proposta_comercial'`)).rows[0]?.conteudo ?? '';
      const r = await c.query(`insert into modelos_relatorio (nome, categoria, conteudo, variaveis, timbrado_topo, timbrado_rodape, origem)
                               values ($1, 'Propostas', $2, $3, $4, $5, $6) returning id`,
        [b.nome, limparHtml(base), JSON.stringify(VARIAVEIS_PROPOSTA.map(([k]) => k)), b.timbrado_topo || null, b.timbrado_rodape || null,
         b.timbrado_topo || b.timbrado_rodape ? 'Timbrado' : 'Manual']);
      return { id: r.rows[0].id };
    });
  });

  app.put('/api/propostas/modelos/:id', async (req) => {
    const { id } = req.params as { id: string };
    const b = corpoModelo.partial().parse(req.body);
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'propostas', 'editar');
      const r = await c.query(`update modelos_relatorio set nome = coalesce($2, nome), conteudo = coalesce($3, conteudo),
                                      timbrado_topo = case when $6 then nullif($4, '') else timbrado_topo end,
                                      timbrado_rodape = case when $7 then nullif($5, '') else timbrado_rodape end,
                                      versao = versao + case when $3 is not null then 1 else 0 end
                                where id = $1 and categoria = 'Propostas' returning id`,
        [id, b.nome ?? null, b.conteudo != null ? limparHtml(b.conteudo) : null, b.timbrado_topo ?? null, b.timbrado_rodape ?? null,
         b.timbrado_topo !== undefined, b.timbrado_rodape !== undefined]);
      if (!r.rowCount) throw new ErroHttp(404, 'Modelo não encontrado');
      return { ok: true };
    });
  });

  // a IA lê uma proposta de exemplo (PDF ou imagem) e devolve um modelo com as variáveis do sistema
  app.post('/api/propostas/modelos/exemplo', async (req) => {
    const arq = await req.file({ limits: { fileSize: 15 * 1024 * 1024 } });
    if (!arq) throw new ErroHttp(400, 'Envie a proposta de exemplo (PDF ou imagem)');
    const buf = await arq.toBuffer();
    if (arq.file.truncated) throw new ErroHttp(413, 'Arquivo maior que 15 MB');
    const nomeCampo = (arq.fields.nome as { value?: string } | undefined)?.value?.trim();
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'propostas', 'criar');
      const ia = await clienteIa(c);
      const vars = VARIAVEIS_PROPOSTA.map(([k, r]) => `{{${k}}} — ${r}`).join('\n');
      const r = await extrairJson<{ nome: string; html: string }>(ia,
        `Você transforma propostas comerciais de exemplo em MODELOS reutilizáveis para o sistema da empresa.
Reproduza a estrutura, a ordem das seções, os títulos e o tom do exemplo, em HTML simples (h1, h2, p, ul, li, strong, table).
Troque tudo o que muda de uma proposta para outra pelas variáveis abaixo, exatamente com chaves duplas:
${vars}
Regras: a tabela de itens do exemplo vira só {{itens_tabela}}; o total vira {{valor_total}}; dados da empresa que emite viram as variáveis empresa_*;
o logo, se houver, vira {{logo_html}}. Mantenha textos fixos (apresentação, metodologia, garantias, cláusulas) como estão no exemplo.
Não use CSS externo, scripts nem imagens. Não invente seções que o exemplo não tem.`,
        [documentoPdf(buf.toString('base64'), arq.mimetype), { type: 'text', text: 'Crie o modelo a partir desta proposta de exemplo.' }],
        { type: 'object', additionalProperties: false, required: ['nome', 'html'],
          properties: { nome: { type: 'string', description: 'Nome curto para o modelo' }, html: { type: 'string' } } }, 'medium');
      const id = (await c.query(`insert into modelos_relatorio (nome, categoria, conteudo, variaveis, origem) values ($1, 'Propostas', $2, $3, 'Proposta de exemplo') returning id`,
        [nomeCampo || r.nome || 'Modelo do exemplo', limparHtml(r.html), JSON.stringify(VARIAVEIS_PROPOSTA.map(([k]) => k))])).rows[0].id;
      return { id };
    });
  });

  // gera a proposta com o modelo escolhido: HTML (para imprimir/salvar em PDF) ou Word
  app.get('/api/propostas/:id/gerar', async (req, reply) => {
    const { id } = req.params as { id: string };
    const q = z.object({ modelo_id: z.string().uuid().optional(), formato: z.enum(['html', 'docx']).optional().default('html') }).parse(req.query);
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'propostas');
      const m = (await c.query(`select id, nome, conteudo, timbrado_topo, timbrado_rodape from modelos_relatorio
                                 where categoria = 'Propostas' and not arquivado and (id = $1 or ($1 is null and chave = 'proposta_comercial'))
                                 order by id = $1 desc limit 1`, [q.modelo_id ?? null])).rows[0];
      if (!m) throw new ErroHttp(404, 'Modelo de proposta não encontrado');
      const d = await montarDocumento(c, 'proposta_comercial', id, m.conteudo, { semLogoAuto: Boolean(m.timbrado_topo) });
      await c.query(`update propostas set modelo_id = $2 where id = $1 and modelo_id is distinct from $2`, [id, m.id]);
      await c.query(`insert into relatorios_gerados (modelo_id, relatorio, filtros) values ($1, 'proposta_comercial', $2)`, [m.id, { id, formato: q.formato }]);
      const codigo = (await c.query(`select codigo from propostas where id = $1`, [id])).rows[0]?.codigo ?? 'proposta';
      if (q.formato === 'docx') {
        const buf = await documentoDocx(`<!DOCTYPE html><html><body>${d.html}</body></html>`,
          { titulo: `Proposta ${codigo}`, marca: await marcaEmpresa(c), timbrado: { topo: m.timbrado_topo, rodape: m.timbrado_rodape } });
        return reply.header('content-type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
          .header('content-disposition', `attachment; filename="proposta-${codigo}.docx"`).send(buf);
      }
      return { titulo: `Proposta ${codigo}`, modelo: m.nome, html: d.html, timbrado_topo: m.timbrado_topo, timbrado_rodape: m.timbrado_rodape };
    });
  });
}
