// APAGA e recria o banco de desenvolvimento com as migrações e os dados de exemplo.
import './env.mjs';
import pg from 'pg';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

if (process.env.NODE_ENV === 'production') { console.error('Recusado em produção'); process.exit(1); }
const dir = dirname(fileURLToPath(import.meta.url));
const nome = new URL(process.env.DATABASE_OWNER_URL).pathname.slice(1);
const c = new pg.Client({ connectionString: process.env.POSTGRES_SUPER_URL });
await c.connect();
await c.query('select pg_terminate_backend(pid) from pg_stat_activity where datname = $1 and pid <> pg_backend_pid()', [nome]);
await c.query(`drop database if exists "${nome}"`);
await c.end();
execFileSync('node', [join(dir, 'bootstrap.mjs')], { stdio: 'inherit' });
execFileSync('node', [join(dir, 'migrate.mjs'), '--seed'], { stdio: 'inherit' });
