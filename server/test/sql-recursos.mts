// Verificação rápida: executa o SQL de lista, filtros, detalhe e opções de todos os cadastros.
import pg from 'pg';
import '../src/recursos/definicoes.js';
import { recursos } from '../src/lib/recurso.js';

const c = new pg.Client(process.env.DATABASE_OWNER_URL ?? 'postgres://dg_owner:troque-owner@localhost:5432/digitalgov_crm');
await c.connect();
await c.query('begin');
let erros = 0;
for (const r of recursos.values()) {
  if (r.somenteOpcoes) continue;
  const cols = Object.entries(r.lista.colunas).map(([k, v]) => `${v.sql} as "${k}"`).join(', ');
  const juntar = /\bwhere\b/i.test(r.lista.from) ? 'and' : 'where';
  const testes: [string, unknown[]][] = [[`select ${cols} ${r.lista.from} order by ${r.lista.ordemPadrao} limit 1`, []]];
  for (const f of Object.values(r.lista.filtros ?? {})) testes.push([`select count(*) ${r.lista.from} ${juntar} ${f('$1')}`, ['10']]);
  const refs = r.campos.filter((f) => f.tipo === 'ref' && recursos.has(f.ref!)).map((f) => {
    const a = recursos.get(f.ref!)!;
    return `(select ${a.rotulo} from ${a.tabela} t where t.id = x.${f.nome}) as "${f.nome}__rotulo"`;
  });
  testes.push([`select x.*, ${[...refs, r.extras ?? '', `(select ${r.rotulo} from ${r.tabela} t where t.id = x.id) as _rotulo`].filter(Boolean).join(', ')} from ${r.tabela} x limit 1`, []]);
  testes.push([`select t.id, ${r.rotulo} from ${r.tabela} t where not t.arquivado ${r.filtroOpcoes ? 'and ' + r.filtroOpcoes : ''} limit 1`, []]);
  for (const cpo of r.campos) testes.push([`select "${cpo.nome}" from ${r.tabela} limit 0`, []]);
  for (const [sql, p] of testes) {
    await c.query('savepoint s');
    try { await c.query(sql, p); }
    catch (e) {
      const m = (e as Error).message;
      await c.query('rollback to s');
      if (/invalid input syntax/.test(m)) continue; // filtros testados com valor genérico
      erros++;
      console.log(r.nome, '→', m, '\n   ', sql.slice(0, 220));
    }
  }
}
await c.query('rollback');
console.log('erros:', erros);
await c.end();
