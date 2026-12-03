// Cria os papéis dg_owner (dono do esquema) e dg_app (aplicação, sujeita a RLS) e o banco.
import './env.mjs';
import pg from 'pg';

const sup = process.env.POSTGRES_SUPER_URL;
const owner = new URL(process.env.DATABASE_OWNER_URL);
const app = new URL(process.env.DATABASE_URL);
const dbName = owner.pathname.slice(1);
const lit = (s) => `'${decodeURIComponent(s).replace(/'/g, "''")}'`;

const c = new pg.Client({ connectionString: sup });
await c.connect();
for (const [u, extra] of [[owner, 'CREATEROLE'], [app, '']]) {
  const name = decodeURIComponent(u.username);
  const { rowCount } = await c.query('select 1 from pg_roles where rolname=$1', [name]);
  const verb = rowCount ? 'ALTER' : 'CREATE';
  await c.query(`${verb} ROLE "${name}" LOGIN PASSWORD ${lit(u.password)} NOSUPERUSER NOBYPASSRLS ${extra}`);
  console.log(`papel ${name}: ${rowCount ? 'atualizado' : 'criado'}`);
}
const { rowCount } = await c.query('select 1 from pg_database where datname=$1', [dbName]);
if (!rowCount) {
  await c.query(`CREATE DATABASE "${dbName}" OWNER "${decodeURIComponent(owner.username)}" ENCODING 'UTF8' TEMPLATE template0`);
  console.log(`banco ${dbName}: criado`);
}
await c.end();
const d = new pg.Client({ connectionString: sup.replace(/\/[^/]*$/, '/' + dbName) });
await d.connect();
await d.query(`REVOKE ALL ON DATABASE "${dbName}" FROM PUBLIC`);
await d.query(`GRANT CONNECT ON DATABASE "${dbName}" TO "${decodeURIComponent(app.username)}"`);
await d.query(`REVOKE CREATE ON SCHEMA public FROM PUBLIC`);
await d.query(`ALTER SCHEMA public OWNER TO "${decodeURIComponent(owner.username)}"`);
await d.end();
console.log('bootstrap concluído');
