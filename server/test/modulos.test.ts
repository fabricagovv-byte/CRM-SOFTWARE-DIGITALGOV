// Teste das etapas 2 a 12 contra um banco real e descartável com os dados de exemplo (A.11).
// Cobre: todas as rotas de leitura por perfil (nunca erro 500), fluxos principais de cada módulo,
// relatórios/documentos, importação com prévia, radar (fonte simulada), portal do cliente e a persistência (A.2).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import pg from 'pg';
import { ROOT } from '../src/env.js';

const BANCO = 'digitalgov_crm_teste_modulos';
const SUPER = process.env.POSTGRES_SUPER_URL!;
const ownerUrl = new URL(process.env.DATABASE_OWNER_URL!); ownerUrl.pathname = '/' + BANCO;
const appUrl = new URL(process.env.DATABASE_URL!); appUrl.pathname = '/' + BANCO;
const SENHA_INICIAL = 'Inicial@2026';

type App = Awaited<ReturnType<typeof import('../src/index.js').criarApp>>;
let app: App;
let db: pg.Client;
let hotp: (s: string, p: number) => string;
let passoAtual: () => number;

before(async () => {
  const c = new pg.Client({ connectionString: SUPER });
  await c.connect();
  await c.query(`select pg_terminate_backend(pid) from pg_stat_activity where datname = '${BANCO}'`);
  await c.query(`drop database if exists ${BANCO}`);
  await c.query(`create database ${BANCO} owner ${ownerUrl.username} template template0 encoding 'UTF8'`);
  await c.end();
  const d = new pg.Client({ connectionString: SUPER.replace(/\/[^/]*$/, '/' + BANCO) });
  await d.connect();
  await d.query(`revoke create on schema public from public; alter schema public owner to ${ownerUrl.username}; grant connect on database ${BANCO} to ${appUrl.username}`);
  await d.end();
  execFileSync('node', [join(ROOT, 'db', 'migrate.mjs'), '--seed'], {
    env: { ...process.env, DATABASE_OWNER_URL: ownerUrl.toString(), SEED_SENHA_INICIAL: SENHA_INICIAL }, stdio: 'pipe',
  });
  process.env.DATABASE_URL = appUrl.toString();
  process.env.LOG_LEVEL = process.env.LOG_TESTE ?? 'silent';
  process.env.STORAGE_DIR = join(ROOT, 'storage-teste');
  ({ hotp, passoAtual } = await import('../src/totp.js'));
  app = await (await import('../src/index.js')).criarApp();
  db = new pg.Client({ connectionString: ownerUrl.toString() });
  await db.connect();
});

after(async () => {
  await db?.end();
  await app?.close();
  (await import('../src/db.js')).pool.end();
});

const um = async (sql: string, p: unknown[] = []) => (await db.query(sql, p)).rows[0];

class Navegador {
  cookie: Record<string, string> = {};
  async chamar(metodo: string, url: string, corpo?: unknown, extra: Record<string, string> = {}) {
    const r = await app.inject({
      method: metodo as 'GET', url, payload: corpo as object,
      headers: { cookie: Object.entries(this.cookie).map(([k, v]) => `${k}=${v}`).join('; '), 'x-requested-with': 'digitalgov-crm', 'user-agent': 'teste', ...extra },
    });
    for (const s of ([] as string[]).concat(r.headers['set-cookie'] ?? [])) {
      const [par] = s.split(';');
      const [k, v] = par.split('=');
      if (v) this.cookie[k] = v; else delete this.cookie[k];
    }
    const json = r.headers['content-type']?.toString().includes('json') ? r.json() : r.body;
    return { status: r.statusCode, json, headers: r.headers, raw: r.rawPayload };
  }
  get = (u: string) => this.chamar('GET', u);
  post = (u: string, b: unknown = {}) => this.chamar('POST', u, b);
  put = (u: string, b: unknown = {}) => this.chamar('PUT', u, b);
  async enviar(u: string, nome: string, tipo: string, conteudo: Buffer | string, campos: Record<string, string> = {}) {
    const limite = '----teste' + Date.now();
    const partes: Buffer[] = [];
    for (const [k, v] of Object.entries(campos)) partes.push(Buffer.from(`--${limite}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
    partes.push(Buffer.from(`--${limite}\r\nContent-Disposition: form-data; name="arquivo"; filename="${nome}"\r\nContent-Type: ${tipo}\r\n\r\n`));
    partes.push(Buffer.isBuffer(conteudo) ? conteudo : Buffer.from(conteudo));
    partes.push(Buffer.from(`\r\n--${limite}--\r\n`));
    return this.chamar('POST', u, Buffer.concat(partes), { 'content-type': `multipart/form-data; boundary=${limite}` });
  }
}

let passo = 0;
async function entrar(email: string, novaSenha: string) {
  const b = new Navegador();
  const r = await b.post('/api/auth/login', { email, senha: SENHA_INICIAL });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  if (r.json.status === 'mfa_cadastro') {
    const segredo = (await b.post('/api/auth/mfa/iniciar')).json.segredo;
    passo = Math.max(passoAtual() - 1, passo + 1);
    assert.equal((await b.post('/api/auth/mfa', { codigo: hotp(segredo, passo) })).status, 200);
  }
  assert.equal((await b.post('/api/auth/senha', { atual: SENHA_INICIAL, nova: novaSenha })).status, 200);
  assert.equal((await b.post('/api/auth/termo')).status, 200);
  return b;
}

let adm: Navegador; let ger: Navegador; let sup: Navegador;

test('dados de exemplo (A.11) carregados pelas regras do banco', async () => {
  const n = await um(`select (select count(*) from clientes)::int clientes, (select count(*) from contratos)::int contratos,
    (select count(*) from maquinas)::int maquinas, (select count(*) from medicoes)::int medicoes, (select count(*) from licitacoes)::int licitacoes,
    (select count(*) from certidoes)::int certidoes, (select count(*) from contas_pagar)::int pagar, (select count(*) from avisos)::int avisos,
    (select count(distinct etapa_atual) from lotes)::int etapas, (select count(*) from app.execucoes_rotina where erro is not null)::int falhas`);
  assert.deepEqual({ ...n, avisos: n.avisos > 5 }, { clientes: 4, contratos: 4, maquinas: 6, medicoes: 4, licitacoes: 5, certidoes: 6, pagar: 10, avisos: true, etapas: 6, falhas: 0 });
  const s = await um(`select pct_consumido from contratos_saldo where numero = '007/2025'`);
  assert.ok(Number(s.pct_consumido) >= 90 && Number(s.pct_consumido) < 95, `92%: ${s.pct_consumido}`);
  adm = await entrar('adm@digitalgov.local', 'Adm@Teste2026');
  ger = await entrar('gerente@digitalgov.local', 'Gerente@Teste2026');
  sup = await entrar('operador@digitalgov.local', 'Operador@Teste2026');
});

test('todas as telas de leitura respondem para os três perfis (sem erro 500)', async () => {
  const ids = await um(`select (select id from contratos where numero = '018/2025') ct, (select id from clientes order by codigo limit 1) cl,
    (select id from medicoes where status = 'Rascunho' limit 1) med, (select id from maquinas limit 1) maq, (select id from lotes limit 1) lote, (select codigo from lotes where status = 'Em andamento' limit 1) lote_codigo,
    (select id from contas_bancarias limit 1) banco, (select id from licitacoes where status = 'Perdida') lic`);
  const hoje = new Date().toISOString().slice(0, 10);
  const rotas = [
    '/api/dashboard', '/api/dashboard?inicio=2026-01-01&fim=' + hoje, '/api/avisos', '/api/avisos/contagem', '/api/avisos?status=resolvidos',
    '/api/tarefas/quadro', '/api/tarefas/quadro?todas=1', `/api/agenda/eventos?inicio=${hoje}&fim=2027-12-31`,
    '/api/funil', '/api/simulador/parametros', '/api/licitacoes/radar', '/api/licitacoes/kanban', `/api/licitacoes/calendario?inicio=2026-01-01&fim=2027-12-31`,
    `/api/licitacoes/${ids.lic}/sessao`, `/api/licitacoes/${ids.lic}/analises`, '/api/concorrentes/estatisticas', '/api/certidoes/situacao',
    `/api/clientes/${ids.cl}/resumo`, `/api/contratos/${ids.ct}/consumo`, '/api/producao/painel', '/api/lotes/kanban', `/api/lotes/${ids.lote}/etapas`,
    `/api/maquinas/${ids.maq}/producao`, `/api/producao/lote?codigo=${ids.lote_codigo}`, `/api/medicoes/${ids.med}/conferencias`, `/api/medicoes/${ids.med}/lotes-disponiveis`,
    '/api/financeiro/fluxo', '/api/financeiro/dre', '/api/financeiro/margem', '/api/financeiro/indicadores', `/api/bancos/${ids.banco}/conciliacao`,
    '/api/relatorios/catalogo', '/api/importacao/tipos', '/api/importacao/historico', '/api/ia/status',
  ];
  const { recursos } = await import('../src/lib/recurso.js');
  for (const r of recursos.values()) {
    if (r.somenteOpcoes) continue;
    rotas.push(`/api/esquema/${r.nome}`, `/api/r/${r.nome}`, `/api/opcoes/${r.nome}?q=a`);
  }
  for (const [nome, nav] of [['ADM', adm], ['GERENTE', ger], ['SUPORTE', sup]] as const) {
    for (const rota of rotas) {
      const r = await nav.get(rota);
      assert.ok([200, 403].includes(r.status), `${nome} ${rota} → ${r.status} ${JSON.stringify(r.json).slice(0, 200)}`);
      if (nome === 'ADM') assert.equal(r.status, 200, `ADM ${rota} → ${r.status} ${JSON.stringify(r.json).slice(0, 200)}`);
    }
  }
});

test('dashboard: cada perfil vê o seu painel; SUPORTE nunca recebe valores', async () => {
  const a = (await adm.get('/api/dashboard')).json;
  assert.ok(a.saldo_caixa > 0 && Array.isArray(a.saldos_contratos) && a.lotes_por_etapa.length === 6 && a.faturamento_12m.length === 12);
  assert.ok(a.avisos_criticos.length > 0, 'avisos críticos');
  const s = (await sup.get('/api/dashboard')).json;
  assert.equal(s.producao.meta_dia, 6000);
  assert.ok(Array.isArray(s.minhas_tarefas) && s.minhas_tarefas.length >= 1);
  for (const k of ['saldo_caixa', 'a_receber', 'faturamento_12m', 'top_margem', 'a_faturar']) assert.equal(s[k], undefined, k);
  const g = (await ger.get('/api/dashboard')).json;
  assert.equal(g.saldo_caixa, undefined);
  assert.ok(g.medicoes_aprovar !== undefined);
  // listagens com valores: SUPORTE recebe as colunas sem os valores
  const contratos = (await sup.get('/api/r/contratos')).json;
  assert.ok(!JSON.stringify(contratos).includes('valor_total"'), 'sem valor_total');
});

test('produção: apontamento pelo operador desconta o saldo; máquina em manutenção bloqueia', async () => {
  const lote = await um(`select l.id from lotes l join contratos c on c.id = l.contrato_id where c.numero = 'HBP-2025-01' and l.status = 'Em andamento' and l.etapa_atual in ('Recebido', 'Digitalização') order by l.codigo limit 1`);
  const boa = await um(`select id from maquinas where status = 'Ativa' limit 1`);
  const ruim = await um(`select id from maquinas where status = 'Em manutenção'`);
  const r = await sup.post('/api/producao/apontar', { lote_id: lote.id, maquina_id: boa.id, paginas: 800, horas: 1 });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const bloqueio = await sup.post('/api/producao/apontar', { lote_id: lote.id, maquina_id: ruim.id, paginas: 10 });
  assert.equal(bloqueio.status, 400);
  assert.match(bloqueio.json.erro, /manutenção/);
});

test('comercial: funil, simulador e proposta com desconto acima do limite do gerente', async () => {
  const funil = (await ger.get('/api/funil')).json;
  assert.equal(funil.length, 6);
  const op = funil.find((c: { etapa: string }) => c.etapa === 'Qualificação').cartoes[0];
  assert.equal((await ger.post(`/api/oportunidades/${op.id}/mover`, { etapa: 'Perdido' })).status, 400, 'perda sem motivo');
  assert.equal((await ger.post(`/api/oportunidades/${op.id}/mover`, { etapa: 'Negociação' })).status, 200);

  const sim = (await ger.post('/api/simulador', { paginas: 500000, tipo_documento: 'Encadernado', pct_preparacao: 40, prazo_meses: 6, local: 'Sede do cliente', distancia_km: 20 })).json;
  assert.ok(sim.preco_pagina > sim.custo_pagina && sim.maquinas >= 1 && sim.operadores >= 1, JSON.stringify(sim));
  assert.ok(Math.abs(sim.preco_total - sim.preco_pagina * 500000) / sim.preco_total < 0.001);

  const cl = await um(`select id from clientes where nome_fantasia = 'Hospital Bom Pastor'`);
  const p = await ger.post('/api/r/propostas', { cliente_id: cl.id, validade: '2027-12-31' });
  assert.equal(p.status, 200, JSON.stringify(p.json));
  assert.equal((await ger.post('/api/r/itens_proposta', { proposta_id: p.json.id, servico: 'Digitalização', quantidade: 1000, valor_unitario: 0.3, desconto: 15 })).status, 200);
  const env = await ger.post(`/api/propostas/${p.json.id}/status`, { status: 'Enviada' });
  assert.equal(env.json.status, 'Aguardando aprovação', 'gerente aprova até 10%');
  assert.equal((await adm.post(`/api/propostas/${p.json.id}/status`, { status: 'Enviada' })).json.status, 'Enviada');
  const dup = await ger.post(`/api/propostas/${p.json.id}/duplicar`);
  assert.equal((await um(`select count(*)::int n from itens_proposta where proposta_id = $1`, [dup.json.id])).n, 1);
  const doc = await ger.get(`/api/documentos/proposta_comercial/${p.json.id}`);
  assert.equal(doc.status, 200);
  assert.match(doc.json.html, /Hospital Bom Pastor/);
});

test('licitações: triagem, "vamos participar" gera checklist/tarefa/agenda; radar com fonte simulada', async () => {
  const nova = (await ger.get('/api/licitacoes/radar')).json[0];
  assert.ok(nova.nota_aderencia >= 80);
  assert.equal((await ger.post(`/api/licitacoes/${nova.id}/status`, { status: 'Participar' })).status, 200);
  const k = await um(`select (select count(*) from checklist_licitacao where licitacao_id = $1)::int checklist,
                        (select count(*) from tarefas where registro_id = $1)::int tarefas, (select count(*) from eventos_agenda where registro_id = $1)::int agenda`, [nova.id]);
  assert.ok(k.checklist > 0 && k.tarefas === 1 && k.agenda === 1, JSON.stringify(k));
  assert.equal((await ger.post(`/api/licitacoes/${nova.id}/status`, { status: 'Perdida' })).status, 400, 'perdida sem motivo');
  assert.equal((await sup.post(`/api/licitacoes/${nova.id}/status`, { status: 'Talvez' })).status, 403);

  // radar: resposta no formato da API do PNCP, sem acessar a rede
  const { executarRadar } = await import('../src/lib/radar.js');
  const { semContexto } = await import('../src/db.js');
  const pagina = {
    totalPaginas: 1, data: [
      { numeroControlePNCP: '11222333000101-1-000045/2026', objetoCompra: 'Serviços de digitalização de documentos do arquivo da prefeitura',
        valorTotalEstimado: 150000, modalidadeNome: 'Pregão - Eletrônico', numeroCompra: '45', anoCompra: 2026, processo: '77/2026',
        orgaoEntidade: { cnpj: '11222333000101', razaoSocial: 'MUNICIPIO DE VALE VERDE' }, unidadeOrgao: { ufSigla: 'MG', municipioNome: 'Vale Verde', codigoUnidade: '1' },
        dataPublicacaoPncp: '2026-12-01T10:00:00', dataAberturaProposta: '2026-12-20T09:00:00' },
      { numeroControlePNCP: '11222333000101-1-000046/2026', objetoCompra: 'Aquisição de pneus para a frota', valorTotalEstimado: 90000,
        modalidadeNome: 'Pregão - Eletrônico', orgaoEntidade: { cnpj: '11222333000101', razaoSocial: 'MUNICIPIO DE VALE VERDE' }, unidadeOrgao: { ufSigla: 'MG' } },
    ],
  };
  const falso = (async () => new Response(JSON.stringify(pagina), { status: 200, headers: { 'content-type': 'application/json' } })) as unknown as typeof fetch;
  const r1 = await semContexto((c) => executarRadar(c, falso));
  const pncp = r1.find((x) => x.fonte.includes('PNCP'))!;
  assert.equal(pncp.novas, 1, JSON.stringify(r1));
  assert.ok(pncp.descartadas! >= 1, 'pneus fora do perfil');
  const r2 = await semContexto((c) => executarRadar(c, falso));
  assert.equal(r2.find((x) => x.fonte.includes('PNCP'))!.novas, 0, 'sem duplicar');
  const lic = await um(`select orgao_cliente_id is not null vinculada, modalidade, uf from licitacoes where id_externo like 'pncp:%'`);
  assert.deepEqual(lic, { vinculada: true, modalidade: 'Pregão eletrônico', uf: 'MG' });
});

test('avisos e tarefas: ler, adiar, resolver; operador só move as próprias tarefas', async () => {
  const lista = (await adm.get('/api/avisos')).json;
  const a = lista[0];
  assert.equal((await adm.post(`/api/avisos/${a.id}/lido`)).status, 200);
  assert.equal((await adm.post(`/api/avisos/${lista[1].id}/adiar`, { ate: '2000-01-01' })).status, 400);
  assert.equal((await adm.post(`/api/avisos/${lista[1].id}/adiar`, { ate: '2099-01-01' })).status, 200);
  assert.equal((await adm.post(`/api/avisos/${a.id}/resolver`, { comentario: 'Tratado' })).status, 200);
  const r = await um(`select status, resolvido_por is not null resolvido from avisos where id = $1`, [a.id]);
  assert.deepEqual(r, { status: 'Resolvido', resolvido: true });
  // o operador não vê avisos de perfis que não são dele
  const doOperador = (await sup.get('/api/avisos')).json as { id: string }[];
  assert.ok(!doOperador.some((x) => x.id === a.id));
  const quadro = (await sup.get('/api/tarefas/quadro')).json;
  const minha = quadro[0].cartoes[0];
  assert.equal((await sup.post(`/api/tarefas/${minha.id}/status`, { status: 'Feita' })).status, 200);
  const outra = await um(`select id from tarefas where responsavel_id <> (select id from usuarios where email = 'operador@digitalgov.local') limit 1`);
  assert.equal((await sup.post(`/api/tarefas/${outra.id}/status`, { status: 'Feita' })).status, 404);
});

test('relatórios: todos executam (tela e Excel); SUPORTE não acessa relatórios com valores', async () => {
  const cat = (await adm.get('/api/relatorios/catalogo')).json as { codigo: string }[];
  assert.ok(cat.length >= 10);
  for (const r of cat) {
    const j = await adm.get(`/api/relatorios/executar/${r.codigo}?inicio=2026-01-01&fim=2027-12-31`);
    assert.equal(j.status, 200, `${r.codigo}: ${JSON.stringify(j.json).slice(0, 200)}`);
    const x = await adm.get(`/api/relatorios/executar/${r.codigo}?formato=xlsx`);
    assert.equal(x.status, 200);
    assert.equal(x.raw.subarray(0, 2).toString(), 'PK');
  }
  const prod = (await adm.get('/api/relatorios/executar/producao_diaria?inicio=2026-01-01&fim=2027-12-31')).json;
  assert.ok(prod.linhas.length > 30 && prod.totais.paginas > 100000);
  assert.equal((await sup.get('/api/relatorios/executar/receber_aberto')).status, 403);
  const supCat = (await sup.get('/api/relatorios/catalogo')).json as { codigo: string }[];
  assert.ok(!supCat.some((x) => x.codigo === 'margem_contratos'));
  // documentos a partir dos modelos
  const med = await um(`select id from medicoes where status = 'Faturada'`);
  const bol = (await ger.get(`/api/documentos/boletim_medicao/${med.id}`)).json;
  assert.match(bol.html, /Boletim de Medição MED-/);
  assert.doesNotMatch(bol.html, /class="faltando"/, 'todas as variáveis preenchidas');
  const ct = await um(`select id from contratos where numero = '112/2024'`);
  for (const ch of ['relatorio_contrato', 'atestado_capacidade']) assert.equal((await ger.get(`/api/documentos/${ch}/${ct.id}`)).status, 200);
});

test('importação: prévia marca OK / Erro / Duplicada e importa só as linhas OK', async () => {
  const modelo = await adm.get('/api/importacao/modelo/clientes');
  assert.equal(modelo.raw.subarray(0, 2).toString(), 'PK');
  const csv = [
    'CNPJ/CPF;Razão social;Tipo;Cidade;UF;Esfera',
    '55.444.333/0001-22;Prefeitura de Teste Importada;Órgão público;Lagoa;MG;Municipal',
    '11.222.333/0001-01;Prefeitura duplicada;Órgão público;Vale Verde;MG;Municipal',
    '66.555.444/0001-33;;Órgão público;Sem Nome;MG;Municipal',
    '77.666.555/0001-44;Empresa com tipo errado;Outro;Belo Horizonte;MG;',
  ].join('\n');
  const previa = (await adm.enviar('/api/importacao/clientes/previa', 'clientes.csv', 'text/csv', csv)).json;
  assert.deepEqual([previa.ok, previa.duplicadas, previa.erros], [1, 1, 2], JSON.stringify(previa));
  assert.equal((await um(`select count(*)::int n from clientes where razao_social = 'Prefeitura de Teste Importada'`)).n, 0, 'prévia não grava');
  const imp = (await adm.enviar('/api/importacao/clientes/importar', 'clientes.csv', 'text/csv', csv)).json;
  assert.equal(imp.ok, 1);
  assert.equal((await um(`select historico_importado from clientes where razao_social = 'Prefeitura de Teste Importada'`)).historico_importado, true);
  assert.equal((await adm.get('/api/importacao/historico')).json[0].linhas_erro, 2);
  assert.equal((await ger.get('/api/importacao/tipos')).status, 403);
});

test('portal do cliente: acesso próprio, só os dados do cliente, aceite de medição e solicitação', async () => {
  const up = await um(`select id from usuarios_portal limit 1`);
  assert.equal((await sup.post(`/api/usuarios-portal/${up.id}/senha`)).status, 403);
  const { senha } = (await ger.post(`/api/usuarios-portal/${up.id}/senha`)).json;
  const fiscal = new Navegador();
  assert.equal((await fiscal.get('/api/portal/dados')).status, 401);
  assert.equal((await fiscal.post('/api/portal/login', { email: 'fiscal@serraazul.exemplo.leg.br', senha: 'errada' })).status, 401);
  assert.equal((await fiscal.post('/api/portal/login', { email: 'fiscal@serraazul.exemplo.leg.br', senha })).status, 200);
  const d = (await fiscal.get('/api/portal/dados')).json;
  assert.equal(d.contratos.length, 1);
  assert.equal(d.contratos[0].numero, '007/2025');
  // o portal não abre nada interno
  assert.equal((await fiscal.get('/api/dashboard')).status, 401);
  const med = d.medicoes.find((m: { status: string }) => m.status === 'Enviada ao fiscal');
  assert.ok(med);
  const bol = await fiscal.get(`/api/portal/medicoes/${med.id}/boletim`);
  assert.equal(bol.status, 200);
  const outra = await um(`select id from medicoes where status = 'Faturada'`);
  assert.equal((await fiscal.get(`/api/portal/medicoes/${outra.id}/boletim`)).status, 400, 'medição de outro cliente');
  assert.equal((await fiscal.post(`/api/portal/medicoes/${med.id}/responder`, { aceitar: false })).status, 400, 'contestação sem motivo');
  assert.equal((await fiscal.post(`/api/portal/medicoes/${med.id}/responder`, { aceitar: true })).status, 200);
  assert.equal((await um(`select status from medicoes where id = $1`, [med.id])).status, 'Aceita pelo fiscal');
  assert.equal((await fiscal.post('/api/portal/solicitacoes', { assunto: 'Nova remessa', mensagem: 'Mais 3 caixas prontas' })).status, 200);
  assert.ok(await um(`select 1 from avisos where tipo = 'portal_solicitacao' and mensagem like '%Nova remessa%'`));
  assert.equal((await fiscal.post('/api/portal/sair')).status, 200);
  assert.equal((await fiscal.get('/api/portal/dados')).status, 401);
});

test('faturamento ponta a ponta: medição aceita → nota autorizada → conta a receber → baixa → medição paga', async () => {
  const med = await um(`select id, valor_liquido from medicoes where status = 'Aceita pelo fiscal'`);
  assert.equal((await ger.post(`/api/medicoes/${med.id}/status`, { status: 'Liberada para nota' })).status, 200);
  const nota = await ger.post(`/api/medicoes/${med.id}/nota`);
  assert.equal(nota.status, 200, JSON.stringify(nota.json));
  const aut = await ger.post(`/api/notas/${nota.json.id}/status`, { status: 'Autorizada', numero: '2026/000999' });
  assert.equal(aut.status, 200, JSON.stringify(aut.json));
  const cr = await um(`select id, valor_liquido from contas_receber where nota_id = $1`, [nota.json.id]);
  const banco = await um(`select id from contas_bancarias order by criado_em limit 1`);
  const bx = await adm.post(`/api/receber/${cr.id}/baixa`, { valor: Number(cr.valor_liquido), data: new Date().toISOString().slice(0, 10), conta_bancaria_id: banco.id });
  assert.equal(bx.status, 200, JSON.stringify(bx.json));
  assert.equal((await um(`select status from medicoes where id = $1`, [med.id])).status, 'Paga');
});

test('IA sem chave configurada: mensagem clara, sem chamar o serviço', async () => {
  assert.equal((await adm.get('/api/ia/status')).json.ativa, false);
  const r = await adm.enviar('/api/ia/extrair', 'contrato.pdf', 'application/pdf', Buffer.from('%PDF-1.4 teste'), { tipo_documento: 'contrato' });
  assert.equal(r.status, 400);
  assert.match(r.json.erro, /Configurações/);
  // triagem por regras funciona sem a chave
  const lic = await um(`select id from licitacoes where status = 'Em preparação' limit 1`);
  const t = await ger.post(`/api/licitacoes/${lic.id}/analisar`);
  assert.equal(t.status, 200, JSON.stringify(t.json));
  assert.equal(t.json.origem, 'regras');
});

test('persistência (A.2): o que foi gravado continua lá numa nova conexão', async () => {
  const fresco = new pg.Client({ connectionString: ownerUrl.toString() });
  await fresco.connect();
  const r = (await fresco.query(`select (select count(*) from clientes where historico_importado and razao_social = 'Prefeitura de Teste Importada')::int importado,
      (select count(*) from medicoes where status = 'Paga')::int pagas, (select count(*) from solicitacoes_portal)::int solicitacoes,
      (select count(*) from log_auditoria where tabela = 'notas_fiscais')::int auditoria`)).rows[0];
  await fresco.end();
  assert.equal(r.importado, 1);
  assert.equal(r.pagas, 1);
  assert.equal(r.solicitacoes, 2);
  assert.ok(r.auditoria > 0, 'auditoria registrou as notas');
});
