// Inteligência artificial (A.8): leitura de documentos, triagem de editais, leitura do
// contador por foto e assistente. A chave fica em Configurações › Integrações (integracao.ia_token).
import Anthropic from '@anthropic-ai/sdk';
import type pg from 'pg';
import { ErroHttp } from '../db.js';

export const MODELO_IA = 'claude-opus-5-5';

export async function clienteIa(c: pg.PoolClient) {
  const token = (await c.query(`select app.config('integracao.ia_token') #>> '{}' t`)).rows[0]?.t;
  if (!token) throw new ErroHttp(400, 'Inteligência artificial não configurada: informe a chave em Configurações › Integrações.', 'ia_off');
  return new Anthropic({ apiKey: token, timeout: 120_000 });
}

type Bloco = Anthropic.Beta.BetaContentBlockParam;

/** Uma chamada com saída em JSON validada por esquema (structured outputs). */
export async function extrairJson<T>(ia: Anthropic, sistema: string, conteudo: Bloco[], schema: Record<string, unknown>, effort: 'low' | 'medium' | 'high' = 'medium'): Promise<T> {
  let r: Anthropic.Beta.BetaMessage;
  try {
    r = await ia.beta.messages.create({
      model: MODELO_IA,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: sistema,
      output_config: { effort, format: { type: 'json_schema', schema } },
      messages: [{ role: 'user', content: conteudo }],
    });
  } catch (e) {
    throw erroIa(e);
  }
  if (r.stop_reason === 'refusal') throw new ErroHttp(422, 'A IA não processou este documento. Preencha manualmente.');
  if (r.stop_reason === 'max_tokens') throw new ErroHttp(422, 'Documento grande demais para leitura automática.');
  const texto = r.content.filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text').map((b) => b.text).join('');
  try {
    return JSON.parse(texto) as T;
  } catch {
    throw new ErroHttp(502, 'A resposta da IA veio incompleta. Tente novamente.');
  }
}

export function erroIa(e: unknown): Error {
  if (e instanceof ErroHttp) return e;
  if (e instanceof Anthropic.AuthenticationError) return new ErroHttp(400, 'Chave da IA inválida (Configurações › Integrações).');
  if (e instanceof Anthropic.RateLimitError) return new ErroHttp(429, 'Limite de uso da IA atingido. Tente em alguns minutos.');
  if (e instanceof Anthropic.APIConnectionError) return new ErroHttp(502, 'Não foi possível falar com o serviço de IA agora.');
  if (e instanceof Anthropic.APIError) return new ErroHttp(502, `Erro no serviço de IA (${e.status}).`);
  return e as Error;
}

/** Esquema "campo com confiança": { valor, confianca 0–1 } para a tela de conferência. */
export function campoConfianca(tipo: 'string' | 'number' | 'boolean') {
  return {
    type: 'object', additionalProperties: false, required: ['valor', 'confianca'],
    properties: { valor: { type: ['null', tipo] }, confianca: { type: 'number' } },
  };
}

export function documentoPdf(base64: string, tipo: string): Bloco {
  if (tipo === 'application/pdf') return { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: base64 } };
  if (/^image\/(png|jpeg|gif|webp)$/.test(tipo)) {
    return { type: 'image', source: { type: 'base64', media_type: tipo as 'image/png', data: base64 } };
  }
  throw new ErroHttp(400, 'Envie um PDF ou uma imagem (PNG/JPG)');
}
