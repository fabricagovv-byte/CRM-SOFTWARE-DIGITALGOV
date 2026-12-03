// Cliente da API. Erros chegam como { erro, codigo }.
export class ErroApi extends Error {
  constructor(public status: number, message: string, public codigo?: string, public campo?: string) { super(message); }
}

async function req<T>(metodo: string, url: string, corpo?: unknown): Promise<T> {
  const init: RequestInit = { method: metodo, credentials: 'same-origin', headers: { 'x-requested-with': 'digitalgov-crm' } };
  if (corpo instanceof FormData) init.body = corpo;
  else if (corpo !== undefined) {
    (init.headers as Record<string, string>)['content-type'] = 'application/json';
    init.body = JSON.stringify(corpo);
  }
  const r = await fetch(url, init);
  const tipo = r.headers.get('content-type') ?? '';
  const dados = tipo.includes('application/json') ? await r.json() : null;
  if (!r.ok) {
    const e = new ErroApi(r.status, dados?.erro ?? dados?.mensagem ?? `Erro ${r.status}`, dados?.codigo, dados?.campo);
    if (r.status === 401 && dados?.codigo === 'sessao') window.dispatchEvent(new CustomEvent('dg:sessao-expirada'));
    throw e;
  }
  return dados as T;
}

export const api = {
  get: <T>(url: string) => req<T>('GET', url),
  post: <T>(url: string, corpo?: unknown) => req<T>('POST', url, corpo ?? {}),
  put: <T>(url: string, corpo?: unknown) => req<T>('PUT', url, corpo ?? {}),
  del: <T>(url: string) => req<T>('DELETE', url),
};

export const qs = (o: Record<string, unknown>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
};
