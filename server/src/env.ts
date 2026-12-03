import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const f = join(ROOT, '.env');
if (existsSync(f)) {
  for (const line of readFileSync(f, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}
export const env = {
  databaseUrl: process.env.DATABASE_URL ?? '',
  port: Number(process.env.PORT ?? 3000),
  storageDir: resolve(ROOT, process.env.STORAGE_DIR ?? './storage'),
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  webDist: join(ROOT, 'web', 'dist'),
};
