// Teste da Etapa 1 contra um banco PostgreSQL real e descartável (digitalgov_crm_teste).
// Cobre: login + 2FA, primeiro acesso, convite, RLS por perfil, persistência (A.2), auditoria imutável e bloqueio.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import pg from 'pg';
import { ROOT } from '../src/env.js';

const SUPER = process.env.POSTGRES_SUPER_URL!;
const ownerUrl = new URL(process.env.DATABASE_OWNER_URL!); ownerUrl.pathname = '/digitalgov_crm_teste';
const appUrl = new URL(process.env.DATABASE_URL!); appUrl.pathname = '/digitalgov_crm_teste';
const SENHA_INICIAL = 'Inicial@2026';

type App = Awaited<ReturnType<typeof import('../src/index.js').criarApp>>;
let app: App;
let hotp: (s: string, p: number) => string;
let passoAtual: () => number;

before(async () => {
  const c = new pg.Client({ connectionString: SUPER });
  await c.connect();
  await c.query(`select pg_terminate_backend(pid) from pg_stat_activity where datname = 'digitalgov_crm_teste'`);
  await c.query('drop database if exists digitalgov_crm_teste');
  await c.query(`create database digitalgov_crm_teste owner ${ownerUrl.username} template template0 encoding 'UTF8'`);
  await c.end();
  const d = new pg.Client({ connectionString: SUPER.replace(/\/[^/]*$/, '/digitalgov_crm_teste') });
  await d.connect();
  await d.query(`revoke create on schema public from public; alter schema public owner to ${ownerUrl.username}; grant connect on database digitalgov_crm_teste to ${appUrl.username}`);
  await d.end();
  execFileSync('node', [join(ROOT, 'db', 'migrate.mjs'), '--seed'], {
    env: { ...process.env, DATABASE_OWNER_URL: ownerUrl.toString(), SEED_SENHA_INICIAL: SENHA_INICIAL }, stdio: 'pipe',
  });
  process.env.DATABASE_URL = appUrl.toString();
  process.env.LOG_LEVEL = 'silent';
  ({ hotp, passoAtual } = await import('../src/totp.js'));
  app = await (await import('../src/index.js')).criarApp();
});

after(async () => {
  await app?.close();
  (await import('../src/db.js')).pool.end();
});

// ----------------------------------------------------------------- utilitários
class Navegador {
  cookie = '';
  async chamar(metodo: string, url: string, corpo?: unknown) {
    const r = await app.inject({
      method: metodo as 'GET', url, payload: corpo as object,
      headers: { cookie: this.cookie, 'x-requested-with': 'digitalgov-crm', 'user-agent': 'teste' },
    });
    const sc = r.headers['set-cookie'];
    for (const s of ([] as string[]).concat(sc ?? [])) {
      const [par] = s.split(';');
      this.cookie = par.endsWith('=') ? '' : par;
    }
    const json = r.headers['content-type']?.toString().includes('json') ? r.json() : r.body;
    return { status: r.statusCode, json, headers: r.headers, raw: r.rawPayload };
  }
  get = (u: string) => this.chamar('GET', u);
  post = (u: string, b: unknown = {}) => this.chamar('POST', u, b);
  put = (u: string, b: unknown = {}) => this.chamar('PUT', u, b);
}

let segredoAdm = '';
let ultimoPasso = 0;
function codigo() { ultimoPasso = Math.max(passoAtual() - 1, ultimoPasso + 1); return hotp(segredoAdm, ultimoPasso); }

async function entrarAdm() {
  const b = new Navegador();
  const r = await b.post('/api/auth/login', { email: 'adm@digitalgov.local', senha: 'NovaSenha@123' });
  assert.equal(r.json.status, 'mfa');
  assert.equal((await b.post('/api/auth/mfa', { codigo: codigo() })).status, 200);
  return b;
}

// ----------------------------------------------------------------- testes
let adm: Navegador;

test('login: senha errada é recusada sem revelar detalhes', async () => {
  const r = await new Navegador().post('/api/auth/login', { email: 'adm@digitalgov.local', senha: 'errada' });
  assert.equal(r.status, 401);
  assert.equal(r.json.mensagem, 'E-mail ou senha incorretos');
});

test('ADM: 2 fatores obrigatório, troca de senha e termo no primeiro acesso', async () => {
  adm = new Navegador();
  const r = await adm.post('/api/auth/login', { email: 'adm@digitalgov.local', senha: SENHA_INICIAL });
  assert.equal(r.json.status, 'mfa_cadastro');
  // sem 2FA a sessão não vale
  assert.equal((await adm.get('/api/auth/me')).status, 401);
  const ini = await adm.post('/api/auth/mfa/iniciar');
  segredoAdm = ini.json.segredo;
  assert.match(ini.json.otpauth, /^otpauth:\/\/totp\//);
  assert.equal((await adm.post('/api/auth/mfa', { codigo: '000000' })).status, 401);
  assert.equal((await adm.post('/api/auth/mfa', { codigo: codigo() })).status, 200);
  const me = await adm.get('/api/auth/me');
  assert.equal(me.json.usuario.perfil, 'ADM');
  assert.equal(me.json.usuario.deve_trocar_senha, true);
  // pendências bloqueiam o resto do sistema
  assert.equal((await adm.get('/api/usuarios')).status, 403);
  assert.equal((await adm.post('/api/auth/senha', { atual: SENHA_INICIAL, nova: 'curta' })).status, 400);
  assert.equal((await adm.post('/api/auth/senha', { atual: SENHA_INICIAL, nova: 'NovaSenha@123' })).status, 200);
  assert.equal((await adm.post('/api/auth/termo')).status, 200);
  const lista = await adm.get('/api/usuarios');
  assert.equal(lista.status, 200);
  assert.equal(lista.json.total, 3);
});

let idGerente = '';
test('ADM cadastra gerente; convite define a senha; gerente entra', async () => {
  const r = await adm.post('/api/usuarios', { nome: 'Gerente Teste', email: 'GERENTE.TESTE@digitalgov.local', perfil: 'GERENTE' });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  idGerente = r.json.id;
  const token = r.json.link.split('/').pop();
  const nav = new Navegador();
  assert.equal((await nav.get(`/api/auth/token/${token}`)).json.nome, 'Gerente Teste');
  assert.equal((await nav.post(`/api/auth/token/${token}`, { senha: 'Gerente@2026' })).status, 200);
  assert.equal((await nav.post(`/api/auth/token/${token}`, { senha: 'Outra@2026' })).status, 404, 'link usado uma vez só');
  // e-mail duplicado
  assert.equal((await adm.post('/api/usuarios', { nome: 'Outro', email: 'gerente.teste@digitalgov.local', perfil: 'SUPORTE' })).status, 409);
});

test('RLS: gerente não acessa usuários, auditoria, permissões nem configurações sensíveis', async () => {
  const g = new Navegador();
  assert.equal((await g.post('/api/auth/login', { email: 'gerente.teste@digitalgov.local', senha: 'Gerente@2026' })).json.status, 'ok');
  await g.post('/api/auth/termo');
  const me = await g.get('/api/auth/me');
  const codigos = me.json.modulos.map((m: { codigo: string }) => m.codigo);
  assert.ok(codigos.includes('contratos'));
  for (const proibido of ['usuarios', 'auditoria', 'configuracoes', 'pagar', 'caixa', 'bancos', 'dre']) assert.ok(!codigos.includes(proibido), proibido);
  assert.equal((await g.get('/api/usuarios')).status, 403);
  assert.equal((await g.get('/api/auditoria')).status, 403);
  // vê só a própria contagem de acessos, mesmo sem acesso à auditoria
  const dash = (await g.get('/api/dashboard')).json;
  assert.equal(dash.meus_acessos_hoje, 1);
  assert.equal(dash.usuarios, undefined);
  assert.equal((await g.get('/api/configuracoes')).status, 403);
  const perms = await adm.get('/api/permissoes');
  const umaPerm = perms.json.find((p: { perfil: string; modulo: string }) => p.perfil === 'GERENTE' && p.modulo === 'pagar');
  const tentativa = await g.put(`/api/permissoes/${umaPerm.id}`, { ver: true, criar: true, editar: true, arquivar: true, aprovar: true, escopo: 'todos' });
  assert.equal(tentativa.status, 403);
  // mesmo indo direto ao banco como a aplicação, sem contexto não se vê nada
  const c = new pg.Client({ connectionString: appUrl.toString() });
  await c.connect();
  assert.equal((await c.query('select count(*)::int n from usuarios')).rows[0].n, 0);
  await assert.rejects(c.query('select senha_hash from usuarios'), /permission denied/);
  await c.end();
});

test('ADM altera permissão: vale na hora e vai para a auditoria com antes/depois', async () => {
  const perms = await adm.get('/api/permissoes');
  const p = perms.json.find((x: { perfil: string; modulo: string }) => x.perfil === 'SUPORTE' && x.modulo === 'clientes');
  assert.equal(p.criar, false);
  const r = await adm.put(`/api/permissoes/${p.id}`, { ...p, criar: true });
  assert.equal(r.json.criar, true);
  // módulo exclusivo do ADM não pode ser liberado
  const pagar = perms.json.find((x: { perfil: string; modulo: string }) => x.perfil === 'GERENTE' && x.modulo === 'usuarios');
  const r2 = await adm.put(`/api/permissoes/${pagar.id}`, { ...pagar, ver: true });
  assert.equal(r2.json.ver, false);
  const aud = await adm.get(`/api/auditoria?tabela=permissoes&acao=editar&registro_id=${p.id}`);
  assert.ok(aud.json.total >= 1);
  const ev = await adm.get(`/api/auditoria/${aud.json.linhas[0]._id}`);
  assert.deepEqual(ev.json.valor_antes, { criar: false });
  assert.deepEqual(ev.json.valor_depois, { criar: true });
});

test('persistência (A.2): cadastra, “fecha a página”, abre de novo e o dado e os totais mudaram', async () => {
  const antes = (await adm.get('/api/dashboard')).json.usuarios.ativos;
  const r = await adm.post('/api/feriados', { data: '2026-12-24', descricao: 'Véspera de Natal (teste)', abrangencia: 'Ponto facultativo' });
  assert.equal(r.status, 200);
  await adm.post('/api/usuarios', { nome: 'Operador Novo', email: 'op.novo@digitalgov.local', perfil: 'SUPORTE', meta_diaria_paginas: 5000 });
  // nova sessão do zero (como fechar e abrir o navegador)
  await adm.post('/api/auth/logout');
  adm = await entrarAdm();
  const fer = await adm.get('/api/feriados?q=véspera');
  assert.equal(fer.json.total, 1);
  assert.equal(fer.json.linhas[0].data, '2026-12-24');
  const depois = (await adm.get('/api/dashboard')).json.usuarios.ativos;
  assert.equal(depois, antes + 1);
});

test('configurações: valida tipos e mascara segredos', async () => {
  assert.equal((await adm.put('/api/configuracoes/avisos.empenho_percentual', { valor: 150 })).status, 400);
  assert.equal((await adm.put('/api/configuracoes/avisos.saldo_percentuais', { valor: '95, 70,85,100' })).status, 200);
  assert.equal((await adm.put('/api/configuracoes/integracao.nfse_token', { valor: 'segredo-123' })).status, 200);
  const cfg = (await adm.get('/api/configuracoes')).json;
  assert.deepEqual(cfg.find((c: { chave: string }) => c.chave === 'avisos.saldo_percentuais').valor, [70, 85, 95, 100]);
  assert.equal(cfg.find((c: { chave: string }) => c.chave === 'integracao.nfse_token').valor, '••••••');
  const aud = await adm.get('/api/auditoria?tabela=configuracoes&q=segredo-123');
  assert.equal(aud.json.total, 0, 'segredo não aparece na auditoria');
});

test('exportação Excel respeita a lista e é auditada', async () => {
  const r = await adm.get('/api/usuarios?formato=xlsx&colunas=nome,email');
  assert.equal(r.status, 200);
  assert.match(String(r.headers['content-type']), /spreadsheetml/);
  assert.equal(r.raw.subarray(0, 2).toString(), 'PK');
  const aud = await adm.get('/api/auditoria?acao=exportar');
  assert.ok(aud.json.total >= 1);
});

test('comentários seguem a visibilidade do registro', async () => {
  const lista = await adm.get('/api/usuarios?q=operador');
  const idOp = lista.json.linhas.find((l: { email: string }) => l.email === 'operador@digitalgov.local')._id;
  assert.equal((await adm.post(`/api/comentarios/usuarios/${idOp}`, { texto: 'Treinamento concluído' })).status, 200);
  const g = new Navegador();
  await g.post('/api/auth/login', { email: 'gerente.teste@digitalgov.local', senha: 'Gerente@2026' });
  assert.deepEqual((await g.get(`/api/comentarios/usuarios/${idOp}`)).json, []);
  assert.equal((await g.post(`/api/comentarios/usuarios/${idOp}`, { texto: 'x' })).status, 403);
  assert.deepEqual((await g.get(`/api/linha-do-tempo/usuarios/${idOp}`)).json, []);
  assert.ok((await adm.get(`/api/linha-do-tempo/usuarios/${idOp}`)).json.length > 0);
});

test('regras: não remove o último ADM nem o próprio acesso', async () => {
  const me = (await adm.get('/api/auth/me')).json.usuario;
  const r = await adm.post(`/api/usuarios/${me.id}/desativar`);
  assert.equal(r.status, 400);
  assert.match(r.json.erro, /próprio|ADM ativo/);
});

test('bloqueio após 5 tentativas e desbloqueio pelo ADM', async () => {
  const n = new Navegador();
  let r;
  for (let i = 0; i < 5; i++) r = await n.post('/api/auth/login', { email: 'gerente.teste@digitalgov.local', senha: 'errada' });
  assert.equal(r!.status, 423);
  assert.equal((await n.post('/api/auth/login', { email: 'gerente.teste@digitalgov.local', senha: 'Gerente@2026' })).status, 423);
  assert.equal((await adm.post(`/api/usuarios/${idGerente}/desbloquear`)).status, 200);
  assert.equal((await n.post('/api/auth/login', { email: 'gerente.teste@digitalgov.local', senha: 'Gerente@2026' })).json.status, 'ok');
});

test('usuário desativado perde a sessão na hora', async () => {
  const g = new Navegador();
  await g.post('/api/auth/login', { email: 'gerente.teste@digitalgov.local', senha: 'Gerente@2026' });
  assert.equal((await g.get('/api/auth/me')).status, 200);
  await adm.post(`/api/usuarios/${idGerente}/desativar`);
  assert.equal((await g.get('/api/auth/me')).status, 401);
});

test('log de auditoria é imutável até para o dono do banco', async () => {
  const c = new pg.Client({ connectionString: ownerUrl.toString() });
  await c.connect();
  await assert.rejects(c.query('delete from log_auditoria'), /não pode ser alterado/);
  await assert.rejects(c.query(`update log_auditoria set acao = 'x'`), /não pode ser alterado/);
  await c.end();
});

test('códigos sequenciais por ano e dias úteis com feriados', async (t) => {
  const c = new pg.Client({ connectionString: ownerUrl.toString() });
  await c.connect();
  t.after(() => c.end());
  const ano = new Date().getFullYear();
  const r = await c.query(`select app.proximo_codigo('contrato') a, app.proximo_codigo('contrato') b, app.proximo_codigo('cliente') c`);
  // a carga de exemplo já consumiu alguns números: aqui só importa o formato e a sequência
  const { a, b, c: cli } = r.rows[0];
  assert.match(a, new RegExp(`^CT-${ano}-\\d{3}$`));
  assert.equal(Number(b.slice(-3)), Number(a.slice(-3)) + 1);
  assert.match(cli, /^CLI-\d{4}$/);
  // dezembro/2026: 23 dias de semana, menos Natal (25) e a véspera cadastrada no teste (24) = 21
  const d = await c.query(`select app.dias_uteis('2026-12-01', '2026-12-31') n, app.somar_dias_uteis('2026-12-23', 1) s`);
  assert.equal(d.rows[0].n, 21);
  assert.equal(d.rows[0].s, '2026-12-28');
});
