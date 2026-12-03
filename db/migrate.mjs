// Aplica db/migrations/*.sql em ordem (uma vez cada). Com --seed, aplica também db/seeds/*.sql.
import './env.mjs';
import { ROOT } from './env.mjs';
import pg from 'pg';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const c = new pg.Client({ connectionString: process.env.DATABASE_OWNER_URL });
await c.connect();
await c.query(`create table if not exists public.schema_migrations (
  arquivo text primary key, aplicado_em timestamptz not null default now())`);
const pastas = ['migrations', ...(process.argv.includes('--seed') ? ['seeds'] : [])];
for (const pasta of pastas) {
  const dir = join(ROOT, 'db', pasta);
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
    const chave = `${pasta}/${f}`;
    const { rowCount } = await c.query('select 1 from schema_migrations where arquivo=$1', [chave]);
    if (rowCount) continue;
    const sql = readFileSync(join(dir, f), 'utf8');
    process.stdout.write(`aplicando ${chave} ... `);
    try {
      await c.query('begin');
      await c.query(`select set_config('app.seed_senha', $1, true)`, [process.env.SEED_SENHA_INICIAL ?? '']);
      await c.query(sql);
      await c.query('insert into schema_migrations(arquivo) values ($1)', [chave]);
      await c.query('commit');
      console.log('ok');
    } catch (e) {
      await c.query('rollback');
      console.log('ERRO');
      console.error(e.message, e.where ?? '');
      process.exit(1);
    }
  }
}
await c.end();
