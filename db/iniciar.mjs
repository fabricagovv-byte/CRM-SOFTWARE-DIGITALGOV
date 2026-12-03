// Ponto de entrada de produção (npm start): aplica as migrações pendentes e sobe o servidor.
// - Migrações rodam se DATABASE_OWNER_URL estiver definida.
// - Dados de exemplo (A.11) só entram com SEED_EXEMPLO=true.
import './env.mjs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

const dir = dirname(fileURLToPath(import.meta.url));
if (process.env.DATABASE_OWNER_URL) {
  const args = [join(dir, 'migrate.mjs')];
  if (process.env.SEED_EXEMPLO === 'true') args.push('--seed');
  execFileSync(process.execPath, args, { stdio: 'inherit' });
} else {
  console.warn('DATABASE_OWNER_URL não definida: migrações não aplicadas.');
}
if (!process.env.DATABASE_URL) {
  console.error('Defina DATABASE_URL (papel dg_app). Veja README.md.');
  process.exit(1);
}
const { criarApp } = await import(pathToFileURL(join(dir, '..', 'server', 'dist', 'index.js')).href);
const app = await criarApp();
await app.listen({ port: Number(process.env.PORT ?? 3000), host: '0.0.0.0' });
