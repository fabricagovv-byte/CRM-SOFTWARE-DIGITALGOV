// TOTP (RFC 6238) — 6 dígitos, passo de 30 s, SHA-1 (compatível com Google Authenticator, Authy etc.)
import { createHmac, randomBytes } from 'node:crypto';

const ALFABETO = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(buf: Buffer): string {
  let bits = 0, valor = 0, out = '';
  for (const byte of buf) {
    valor = (valor << 8) | byte; bits += 8;
    while (bits >= 5) { out += ALFABETO[(valor >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += ALFABETO[(valor << (5 - bits)) & 31];
  return out;
}

export function base32Decode(s: string): Buffer {
  const limpo = s.replace(/=+$/, '').replace(/\s/g, '').toUpperCase();
  let bits = 0, valor = 0; const out: number[] = [];
  for (const c of limpo) {
    const i = ALFABETO.indexOf(c);
    if (i < 0) throw new Error('base32 inválido');
    valor = (valor << 5) | i; bits += 5;
    if (bits >= 8) { out.push((valor >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

export function gerarSegredo(): string { return base32Encode(randomBytes(20)); }

export function hotp(segredo: string, passo: number): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(passo));
  const h = createHmac('sha1', base32Decode(segredo)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1_000_000).padStart(6, '0');
}

export const passoAtual = (agora = Date.now()) => Math.floor(agora / 30_000);

/** Retorna o passo aceito (janela de ±1 passo) ou null. */
export function verificar(segredo: string, codigo: string, agora = Date.now()): number | null {
  const c = (codigo ?? '').replace(/\D/g, '');
  if (c.length !== 6) return null;
  const p = passoAtual(agora);
  for (const d of [0, -1, 1]) if (hotp(segredo, p + d) === c) return p + d;
  return null;
}

export function otpauthUrl(segredo: string, conta: string, emissor = 'DigitalGov CRM') {
  return `otpauth://totp/${encodeURIComponent(emissor)}:${encodeURIComponent(conta)}?secret=${segredo}&issuer=${encodeURIComponent(emissor)}&algorithm=SHA1&digits=6&period=30`;
}
