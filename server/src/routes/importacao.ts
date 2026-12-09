// Importação de implantação (Módulo 15). Cada linha é gravada de verdade dentro de um savepoint:
// assim as MESMAS regras do banco (gatilhos, checagens, RLS) validam a prévia e a importação.
// Na prévia tudo é desfeito no fim; na importação, só as linhas OK ficam.
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type pg from 'pg';
import ExcelJS from 'exceljs';
import { comContexto, ErroHttp, exigirPermissao, traduzirErro } from '../db.js';
import { inserir } from '../lib/recurso.js';

type Linha = Record<string, string>;
type Resolvido = { dados: Record<string, unknown>; duplicada?: string };
interface Tipo {
  nome: string; modulo: string; tabela: string;
  colunas: { chave: string; rotulo: string; obrigatorio?: boolean; exemplo: string; ajuda?: string }[];
  montar: (c: pg.PoolClient, l: Linha) => Promise<Resolvido>;
}

// ---------------------------------------------------------------- conversões
const dig = (s?: string) => (s ?? '').replace(/\D/g, '');
function data(s: string | undefined, campo: string) {
  if (!s) return null;
  const t = s.trim();
  let m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(t);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  throw new Error(`${campo}: data inválida "${t}" (use DD/MM/AAAA)`);
}
function num(s: string | undefined, campo: string) {
  if (s == null || s.trim() === '') return null;
  let t = s.trim().replace(/[R$\s%]/g, '');
  if (/,\d{1,4}$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  const n = Number(t);
  if (!Number.isFinite(n)) throw new Error(`${campo}: número inválido "${s}"`);
  return n;
}
const sim = (s?: string) => /^(s|sim|true|1|x)$/i.test((s ?? '').trim());
function obrig(l: Linha, k: string, rotulo: string) {
  const v = l[k]?.trim();
  if (!v) throw new Error(`${rotulo} é obrigatório`);
  return v;
}

async function idCliente(c: pg.PoolClient, doc: string | undefined) {
  const d = dig(doc);
  if (!d) throw new Error('CNPJ/CPF do cliente é obrigatório');
  const r = (await c.query(`select id from clientes where cnpj_cpf = $1 and not arquivado`, [d])).rows[0];
  if (!r) throw new Error(`Cliente ${d} não cadastrado (importe os clientes primeiro)`);
  return r.id as string;
}
async function idContrato(c: pg.PoolClient, numero: string | undefined) {
  const n = (numero ?? '').trim();
  if (!n) throw new Error('Número do contrato é obrigatório');
  const r = (await c.query(`select id from contratos where (numero = $1 or codigo = $1) and not arquivado`, [n])).rows;
  if (!r.length) throw new Error(`Contrato ${n} não encontrado`);
  if (r.length > 1) throw new Error(`Há mais de um contrato com o número ${n}: use o código (CT-...)`);
  return r[0].id as string;
}
async function idUsuario(c: pg.PoolClient, email: string | undefined) {
  if (!email?.trim()) return null;
  const r = (await c.query(`select id from usuarios where email = $1::citext`, [email.trim()])).rows[0];
  if (!r) throw new Error(`Usuário ${email} não encontrado`);
  return r.id as string;
}
async function idCategoria(c: pg.PoolClient, nome: string | undefined, tipo: 'receita' | 'despesa') {
  if (!nome?.trim()) return (await c.query(`select id from categorias_financeiras where tipo = $1 and not arquivado order by criado_em limit 1`, [tipo])).rows[0]?.id ?? null;
  const r = (await c.query(`select id from categorias_financeiras where app.norm(nome) = app.norm($1) and tipo = $2 and not arquivado`, [nome, tipo])).rows[0];
  if (!r) throw new Error(`Categoria "${nome}" não encontrada`);
  return r.id as string;
}

// ---------------------------------------------------------------- tipos
export const TIPOS: Record<string, Tipo> = {
  clientes: {
    nome: 'Clientes', modulo: 'clientes', tabela: 'clientes',
    colunas: [
      { chave: 'cnpj_cpf', rotulo: 'CNPJ/CPF', obrigatorio: true, exemplo: '12.345.678/0001-90' },
      { chave: 'razao_social', rotulo: 'Razão social', obrigatorio: true, exemplo: 'Prefeitura Municipal de Exemplo' },
      { chave: 'nome_fantasia', rotulo: 'Nome fantasia', exemplo: 'Prefeitura de Exemplo' },
      { chave: 'tipo', rotulo: 'Tipo', obrigatorio: true, exemplo: 'Órgão público', ajuda: 'Órgão público ou Empresa privada' },
      { chave: 'esfera', rotulo: 'Esfera', exemplo: 'Municipal' },
      { chave: 'poder', rotulo: 'Poder', exemplo: 'Executivo' },
      { chave: 'cep', rotulo: 'CEP', exemplo: '30100-000' },
      { chave: 'logradouro', rotulo: 'Logradouro', exemplo: 'Rua A' },
      { chave: 'numero', rotulo: 'Número', exemplo: '100' },
      { chave: 'bairro', rotulo: 'Bairro', exemplo: 'Centro' },
      { chave: 'cidade', rotulo: 'Cidade', obrigatorio: true, exemplo: 'Belo Horizonte' },
      { chave: 'uf', rotulo: 'UF', obrigatorio: true, exemplo: 'MG' },
      { chave: 'telefone', rotulo: 'Telefone', exemplo: '(31) 3333-0000' },
      { chave: 'email', rotulo: 'E-mail', exemplo: 'contato@exemplo.mg.gov.br' },
      { chave: 'responsavel_email', rotulo: 'E-mail do responsável interno', exemplo: '' },
      { chave: 'status', rotulo: 'Status', exemplo: 'Ativo', ajuda: 'Prospect, Ativo ou Inativo' },
    ],
    montar: async (c, l) => {
      const doc = dig(obrig(l, 'cnpj_cpf', 'CNPJ/CPF'));
      const dup = (await c.query(`select codigo from clientes where cnpj_cpf = $1`, [doc])).rows[0];
      return {
        duplicada: dup ? `Já cadastrado (${dup.codigo})` : undefined,
        dados: {
          tipo_pessoa: doc.length === 11 ? 'PF' : 'PJ', cnpj_cpf: doc, razao_social: obrig(l, 'razao_social', 'Razão social'),
          nome_fantasia: l.nome_fantasia || null, tipo: obrig(l, 'tipo', 'Tipo'), esfera: l.esfera || null, poder: l.poder || null,
          cep: dig(l.cep) || null, logradouro: l.logradouro || null, numero: l.numero || null, bairro: l.bairro || null,
          cidade: obrig(l, 'cidade', 'Cidade'), uf: obrig(l, 'uf', 'UF').toUpperCase(), telefone: l.telefone || null, email: l.email || null,
          responsavel_id: await idUsuario(c, l.responsavel_email), status: l.status || 'Ativo', historico_importado: true,
        },
      };
    },
  },
  contratos: {
    nome: 'Contratos com histórico', modulo: 'contratos', tabela: 'contratos',
    colunas: [
      { chave: 'cliente_cnpj', rotulo: 'CNPJ do cliente', obrigatorio: true, exemplo: '12.345.678/0001-90' },
      { chave: 'numero', rotulo: 'Número do contrato', obrigatorio: true, exemplo: '045/2025' },
      { chave: 'numero_processo', rotulo: 'Processo', exemplo: '1234/2025' },
      { chave: 'modalidade', rotulo: 'Modalidade', obrigatorio: true, exemplo: 'Pregão eletrônico' },
      { chave: 'objeto', rotulo: 'Objeto', obrigatorio: true, exemplo: 'Digitalização de documentos do arquivo geral' },
      { chave: 'data_assinatura', rotulo: 'Assinatura', obrigatorio: true, exemplo: '15/03/2025' },
      { chave: 'inicio', rotulo: 'Início', obrigatorio: true, exemplo: '01/04/2025' },
      { chave: 'fim', rotulo: 'Fim', obrigatorio: true, exemplo: '31/03/2026' },
      { chave: 'paginas_contratadas', rotulo: 'Páginas contratadas', obrigatorio: true, exemplo: '1.000.000' },
      { chave: 'valor_pagina', rotulo: 'Valor por página', obrigatorio: true, exemplo: '0,18' },
      { chave: 'paginas_anteriores_crm', rotulo: 'Páginas já executadas antes do sistema', exemplo: '250.000' },
      { chave: 'data_corte', rotulo: 'Data de corte', exemplo: '30/11/2025' },
      { chave: 'valor_ja_faturado', rotulo: 'Valor já faturado', exemplo: '45.000,00' },
      { chave: 'valor_ja_recebido', rotulo: 'Valor já recebido', exemplo: '40.000,00' },
      { chave: 'permite_excedente', rotulo: 'Permite excedente (S/N)', exemplo: 'N' },
      { chave: 'status', rotulo: 'Status', exemplo: 'Ativo' },
      { chave: 'responsavel_email', rotulo: 'E-mail do responsável', exemplo: '' },
    ],
    montar: async (c, l) => {
      const cliente = await idCliente(c, l.cliente_cnpj);
      const numero = obrig(l, 'numero', 'Número');
      const dup = (await c.query(`select codigo from contratos where cliente_id = $1 and numero = $2`, [cliente, numero])).rows[0];
      const pag = num(obrig(l, 'paginas_contratadas', 'Páginas contratadas'), 'Páginas contratadas')!;
      const vp = num(obrig(l, 'valor_pagina', 'Valor por página'), 'Valor por página')!;
      return {
        duplicada: dup ? `Já cadastrado (${dup.codigo})` : undefined,
        dados: {
          cliente_id: cliente, numero, numero_processo: l.numero_processo || null, modalidade: obrig(l, 'modalidade', 'Modalidade'),
          objeto: obrig(l, 'objeto', 'Objeto'), data_assinatura: data(l.data_assinatura, 'Assinatura'), inicio: data(l.inicio, 'Início'),
          fim: data(l.fim, 'Fim'), paginas_contratadas: pag, valor_pagina: vp, valor_total: Math.round(pag * vp * 100) / 100,
          paginas_anteriores_crm: num(l.paginas_anteriores_crm, 'Páginas anteriores') ?? 0, data_corte: data(l.data_corte, 'Data de corte'),
          valor_ja_faturado: num(l.valor_ja_faturado, 'Já faturado') ?? 0, valor_ja_recebido: num(l.valor_ja_recebido, 'Já recebido') ?? 0,
          permite_excedente: sim(l.permite_excedente), status: l.status || 'Ativo', responsavel_id: await idUsuario(c, l.responsavel_email),
          historico_importado: true,
        },
      };
    },
  },
  producao: {
    nome: 'Produção histórica', modulo: 'producao', tabela: 'apontamentos',
    colunas: [
      { chave: 'contrato', rotulo: 'Número ou código do contrato', obrigatorio: true, exemplo: '045/2025' },
      { chave: 'projeto', rotulo: 'Projeto (código ou nome)', exemplo: 'PRJ-2026-001', ajuda: 'Opcional: liga a produção à cidade/local' },
      { chave: 'data', rotulo: 'Data', obrigatorio: true, exemplo: '10/11/2025' },
      { chave: 'paginas', rotulo: 'Páginas', obrigatorio: true, exemplo: '3.500' },
      { chave: 'operador_email', rotulo: 'E-mail do operador', exemplo: '' },
      { chave: 'maquina', rotulo: 'Código da máquina', exemplo: 'MAQ-001' },
      { chave: 'horas', rotulo: 'Horas', exemplo: '7' },
    ],
    montar: async (c, l) => {
      const contrato = await idContrato(c, l.contrato);
      const d = data(obrig(l, 'data', 'Data'), 'Data');
      const pag = num(obrig(l, 'paginas', 'Páginas'), 'Páginas')!;
      if (pag <= 0 || !Number.isInteger(pag)) throw new Error('Páginas deve ser um número inteiro positivo');
      const projeto = l.projeto?.trim()
        ? (await c.query(`select id from projetos where contrato_id = $1 and not arquivado and (upper(codigo) = upper($2) or app.norm(nome) = app.norm($2)) limit 1`, [contrato, l.projeto.trim()])).rows[0]?.id
        : null;
      if (l.projeto?.trim() && !projeto) throw new Error(`Projeto ${l.projeto} não encontrado neste contrato`);
      const maq = l.maquina?.trim() ? (await c.query(`select id from maquinas where codigo = $1 or serie = $1`, [l.maquina.trim()])).rows[0]?.id : null;
      if (l.maquina?.trim() && !maq) throw new Error(`Máquina ${l.maquina} não encontrada`);
      const operador = (await idUsuario(c, l.operador_email)) ?? (await c.query(`select app.usuario_id() id`)).rows[0].id;
      const dup = (await c.query(`select 1 from apontamentos where contrato_id = $1 and data = $2 and paginas = $3 and operador_id = $4 and historico`,
        [contrato, d, pag, operador])).rowCount;
      return {
        duplicada: dup ? 'Mesmo contrato, data, operador e páginas já importados' : undefined,
        dados: { projeto_id: projeto, contrato_id: contrato, maquina_id: maq, operador_id: operador, data: d, paginas: pag,
          horas: num(l.horas, 'Horas'), historico: true },
      };
    },
  },
  maquinas: {
    nome: 'Máquinas', modulo: 'maquinas', tabela: 'maquinas',
    colunas: [
      { chave: 'tipo', rotulo: 'Tipo', obrigatorio: true, exemplo: 'Produção', ajuda: 'Mesa, Produção, Planetário, A3, A0 ou Microfilme' },
      { chave: 'marca', rotulo: 'Marca', obrigatorio: true, exemplo: 'Kodak' },
      { chave: 'modelo', rotulo: 'Modelo', obrigatorio: true, exemplo: 'i4250' },
      { chave: 'serie', rotulo: 'Número de série', obrigatorio: true, exemplo: 'K123456' },
      { chave: 'capacidade_hora', rotulo: 'Capacidade (páginas/hora)', obrigatorio: true, exemplo: '6000' },
      { chave: 'situacao', rotulo: 'Situação', exemplo: 'Própria' },
      { chave: 'data_aquisicao', rotulo: 'Data de aquisição', exemplo: '10/01/2023' },
      { chave: 'valor_aquisicao', rotulo: 'Valor de aquisição', exemplo: '85.000,00' },
      { chave: 'contador_inicial', rotulo: 'Contador atual', exemplo: '1.250.000' },
    ],
    montar: async (c, l) => {
      const serie = obrig(l, 'serie', 'Número de série');
      const dup = (await c.query(`select codigo from maquinas where serie = $1`, [serie])).rows[0];
      const cont = num(l.contador_inicial, 'Contador') ?? 0;
      return {
        duplicada: dup ? `Já cadastrada (${dup.codigo})` : undefined,
        dados: { tipo: obrig(l, 'tipo', 'Tipo'), marca: obrig(l, 'marca', 'Marca'), modelo: obrig(l, 'modelo', 'Modelo'), serie,
          capacidade_hora: num(obrig(l, 'capacidade_hora', 'Capacidade'), 'Capacidade'), situacao: l.situacao || 'Própria',
          data_aquisicao: data(l.data_aquisicao, 'Aquisição'), valor_aquisicao: num(l.valor_aquisicao, 'Valor'),
          contador_inicial: cont, contador_atual: cont },
      };
    },
  },
  receber: {
    nome: 'Contas a receber', modulo: 'receber', tabela: 'contas_receber',
    colunas: [
      { chave: 'cliente_cnpj', rotulo: 'CNPJ do cliente', obrigatorio: true, exemplo: '12.345.678/0001-90' },
      { chave: 'contrato', rotulo: 'Número do contrato', exemplo: '045/2025' },
      { chave: 'descricao', rotulo: 'Descrição', obrigatorio: true, exemplo: 'NF 1234 — medição de outubro' },
      { chave: 'emissao', rotulo: 'Emissão', exemplo: '05/11/2025' },
      { chave: 'vencimento', rotulo: 'Vencimento', obrigatorio: true, exemplo: '05/12/2025' },
      { chave: 'valor', rotulo: 'Valor', obrigatorio: true, exemplo: '18.000,00' },
      { chave: 'retencoes', rotulo: 'Retenções', exemplo: '900,00' },
      { chave: 'recebido', rotulo: 'Já recebido', exemplo: '0' },
      { chave: 'categoria', rotulo: 'Categoria', exemplo: '' },
    ],
    montar: async (c, l) => {
      const cliente = await idCliente(c, l.cliente_cnpj);
      const valor = num(obrig(l, 'valor', 'Valor'), 'Valor')!;
      const ret = num(l.retencoes, 'Retenções') ?? 0;
      const venc = data(obrig(l, 'vencimento', 'Vencimento'), 'Vencimento');
      const desc = obrig(l, 'descricao', 'Descrição');
      const dup = (await c.query(`select 1 from contas_receber where cliente_id = $1 and descricao = $2 and vencimento = $3`, [cliente, desc, venc])).rowCount;
      return {
        duplicada: dup ? 'Mesmo cliente, descrição e vencimento' : undefined,
        dados: { cliente_id: cliente, contrato_id: l.contrato?.trim() ? await idContrato(c, l.contrato) : null, descricao: desc,
          emissao: data(l.emissao, 'Emissão') ?? new Date().toISOString().slice(0, 10), vencimento: venc, valor, retencoes: ret,
          valor_liquido: Math.round((valor - ret) * 100) / 100, recebido: num(l.recebido, 'Recebido') ?? 0,
          categoria_id: await idCategoria(c, l.categoria, 'receita') },
      };
    },
  },
  pagar: {
    nome: 'Contas a pagar', modulo: 'pagar', tabela: 'contas_pagar',
    colunas: [
      { chave: 'fornecedor_cnpj', rotulo: 'CNPJ/CPF do fornecedor', obrigatorio: true, exemplo: '98.765.432/0001-10' },
      { chave: 'fornecedor_nome', rotulo: 'Nome do fornecedor', exemplo: 'Fornecedor Exemplo Ltda', ajuda: 'Cria o fornecedor se não existir' },
      { chave: 'descricao', rotulo: 'Descrição', obrigatorio: true, exemplo: 'Aluguel do galpão' },
      { chave: 'categoria', rotulo: 'Categoria', obrigatorio: true, exemplo: 'Aluguel' },
      { chave: 'vencimento', rotulo: 'Vencimento', obrigatorio: true, exemplo: '10/12/2025' },
      { chave: 'valor', rotulo: 'Valor', obrigatorio: true, exemplo: '6.500,00' },
      { chave: 'documento', rotulo: 'Documento', exemplo: 'Boleto 123' },
      { chave: 'forma_pagamento', rotulo: 'Forma de pagamento', exemplo: 'Boleto' },
    ],
    montar: async (c, l) => {
      const doc = dig(obrig(l, 'fornecedor_cnpj', 'CNPJ/CPF do fornecedor'));
      let forn = (await c.query(`select id from fornecedores where cnpj_cpf = $1 and not arquivado`, [doc])).rows[0]?.id;
      if (!forn) {
        if (!l.fornecedor_nome?.trim()) throw new Error(`Fornecedor ${doc} não cadastrado: informe o nome para criá-lo`);
        forn = await inserir(c, 'fornecedores', { cnpj_cpf: doc, razao_social: l.fornecedor_nome.trim() });
      }
      const desc = obrig(l, 'descricao', 'Descrição');
      const venc = data(obrig(l, 'vencimento', 'Vencimento'), 'Vencimento');
      const dup = (await c.query(`select 1 from contas_pagar where fornecedor_id = $1 and descricao = $2 and vencimento = $3`, [forn, desc, venc])).rowCount;
      return {
        duplicada: dup ? 'Mesmo fornecedor, descrição e vencimento' : undefined,
        dados: { fornecedor_id: forn, categoria_id: await idCategoria(c, obrig(l, 'categoria', 'Categoria'), 'despesa'), descricao: desc,
          vencimento: venc, valor: num(obrig(l, 'valor', 'Valor'), 'Valor'), documento: l.documento || null, forma_pagamento: l.forma_pagamento || null },
      };
    },
  },
  certidoes: {
    nome: 'Certidões', modulo: 'licitacoes', tabela: 'certidoes',
    colunas: [
      { chave: 'tipo', rotulo: 'Tipo', obrigatorio: true, exemplo: 'CND Federal' },
      { chave: 'orgao_emissor', rotulo: 'Órgão emissor', exemplo: 'Receita Federal' },
      { chave: 'numero', rotulo: 'Número', exemplo: 'ABC123' },
      { chave: 'emissao', rotulo: 'Emissão', exemplo: '01/10/2025' },
      { chave: 'validade', rotulo: 'Validade', obrigatorio: true, exemplo: '30/03/2026' },
    ],
    montar: async (c, l) => {
      const tipo = obrig(l, 'tipo', 'Tipo');
      const dup = l.numero ? (await c.query(`select 1 from certidoes where tipo = $1 and numero = $2`, [tipo, l.numero])).rowCount : 0;
      return {
        duplicada: dup ? 'Mesmo tipo e número' : undefined,
        dados: { tipo, orgao_emissor: l.orgao_emissor || null, numero: l.numero || null, emissao: data(l.emissao, 'Emissão'),
          validade: data(obrig(l, 'validade', 'Validade'), 'Validade') },
      };
    },
  },
  atestados: {
    nome: 'Atestados', modulo: 'licitacoes', tabela: 'atestados',
    colunas: [
      { chave: 'cliente_cnpj', rotulo: 'CNPJ do órgão/cliente', exemplo: '12.345.678/0001-90' },
      { chave: 'objeto', rotulo: 'Objeto', obrigatorio: true, exemplo: 'Digitalização de 500 mil páginas' },
      { chave: 'paginas_atestadas', rotulo: 'Páginas atestadas', exemplo: '500.000' },
      { chave: 'periodo_inicio', rotulo: 'Início', exemplo: '01/02/2023' },
      { chave: 'periodo_fim', rotulo: 'Fim', exemplo: '31/01/2024' },
    ],
    montar: async (c, l) => {
      const obj = obrig(l, 'objeto', 'Objeto');
      const cli = l.cliente_cnpj?.trim() ? await idCliente(c, l.cliente_cnpj) : null;
      const dup = (await c.query(`select 1 from atestados where objeto = $1 and cliente_id is not distinct from $2`, [obj, cli])).rowCount;
      return {
        duplicada: dup ? 'Mesmo objeto e cliente' : undefined,
        dados: { cliente_id: cli, objeto: obj, paginas_atestadas: num(l.paginas_atestadas, 'Páginas'),
          periodo_inicio: data(l.periodo_inicio, 'Início'), periodo_fim: data(l.periodo_fim, 'Fim'), status: 'Emitido' },
      };
    },
  },
};

// ---------------------------------------------------------------- leitura da planilha
const normCab = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

function texto(v: ExcelJS.CellValue): string {
  if (v == null) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    if ('result' in v) return texto(v.result as ExcelJS.CellValue);
    if ('richText' in v) return v.richText.map((t) => t.text).join('');
    if ('text' in v) return String(v.text);
  }
  return String(v);
}

function lerCsv(t: string): string[][] {
  const sep = (t.split('\n')[0].match(/;/g)?.length ?? 0) >= (t.split('\n')[0].match(/,/g)?.length ?? 0) ? ';' : ',';
  const linhas: string[][] = [];
  let campo = ''; let linha: string[] = []; let aspas = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (aspas) {
      if (ch === '"' && t[i + 1] === '"') { campo += '"'; i++; } else if (ch === '"') aspas = false; else campo += ch;
    } else if (ch === '"') aspas = true;
    else if (ch === sep) { linha.push(campo); campo = ''; } else if (ch === '\n') { linha.push(campo.replace(/\r$/, '')); linhas.push(linha); linha = []; campo = ''; } else campo += ch;
  }
  if (campo || linha.length) { linha.push(campo); linhas.push(linha); }
  return linhas;
}

async function lerPlanilha(req: FastifyRequest, tipo: Tipo) {
  const arq = await req.file({ limits: { fileSize: 10 * 1024 * 1024 } });
  if (!arq) throw new ErroHttp(400, 'Envie a planilha');
  const buf = await arq.toBuffer();
  if (arq.file.truncated) throw new ErroHttp(413, 'Planilha maior que 10 MB');
  let grade: string[][];
  if (/\.csv$/i.test(arq.filename) || arq.mimetype === 'text/csv') grade = lerCsv(buf.toString('utf8').replace(/^﻿/, ''));
  else {
    const wb = new ExcelJS.Workbook();
    try { await wb.xlsx.load(buf as unknown as ArrayBuffer); } catch { throw new ErroHttp(400, 'Arquivo não é uma planilha .xlsx ou .csv válida'); }
    const ws = wb.worksheets[0];
    grade = [];
    ws.eachRow({ includeEmpty: false }, (row) => {
      const vals: string[] = [];
      for (let i = 1; i <= Math.max(row.cellCount, tipo.colunas.length); i++) vals.push(texto(row.getCell(i).value).trim());
      grade.push(vals);
    });
  }
  // localiza a linha de cabeçalho (aceita rótulos ou chaves)
  const mapa = new Map<string, string>();
  for (const col of tipo.colunas) { mapa.set(normCab(col.rotulo), col.chave); mapa.set(normCab(col.chave), col.chave); }
  const iCab = grade.findIndex((l) => l.filter((x) => mapa.has(normCab(x))).length >= Math.min(2, tipo.colunas.length));
  if (iCab < 0) throw new ErroHttp(400, 'Cabeçalho não encontrado: use a planilha modelo deste tipo');
  const cab = grade[iCab].map((x) => mapa.get(normCab(x)));
  const linhas = grade.slice(iCab + 1)
    .map((l, i) => ({ n: iCab + i + 2, l: Object.fromEntries(cab.map((k, j) => [k, l[j] ?? '']).filter(([k]) => k)) as Linha }))
    .filter((x) => Object.values(x.l).some((v) => v.trim()));
  if (linhas.length > 5000) throw new ErroHttp(400, 'Máximo de 5.000 linhas por importação');
  return { nome: arq.filename, linhas };
}

async function processar(c: pg.PoolClient, tipo: Tipo, linhas: { n: number; l: Linha }[], gravar: boolean) {
  const res: { linha: number; status: 'OK' | 'Erro' | 'Duplicada'; motivo?: string; resumo: string }[] = [];
  await c.query('savepoint importacao');
  for (const { n, l } of linhas) {
    const resumo = Object.values(l).filter(Boolean).slice(0, 3).join(' · ');
    await c.query('savepoint linha');
    try {
      const r = await tipo.montar(c, l);
      if (r.duplicada) {
        await c.query('rollback to savepoint linha');
        res.push({ linha: n, status: 'Duplicada', motivo: r.duplicada, resumo });
        continue;
      }
      await inserir(c, tipo.tabela, r.dados);
      await c.query('release savepoint linha');
      res.push({ linha: n, status: 'OK', resumo });
    } catch (e) {
      await c.query('rollback to savepoint linha');
      res.push({ linha: n, status: 'Erro', motivo: traduzirErro(e).message, resumo });
    }
  }
  if (!gravar) await c.query('rollback to savepoint importacao');
  const conta = (s: string) => res.filter((x) => x.status === s).length;
  return { linhas: res, ok: conta('OK'), erros: conta('Erro'), duplicadas: conta('Duplicada') };
}

export async function rotasImportacao(app: FastifyInstance) {
  app.get('/api/importacao/tipos', async (req) => comContexto(req, async (c) => {
    await exigirPermissao(c, 'importacao');
    return Object.entries(TIPOS).map(([k, t]) => ({ codigo: k, nome: t.nome, colunas: t.colunas }));
  }));

  app.get('/api/importacao/modelo/:tipo', async (req, reply) => {
    const t = TIPOS[(req.params as { tipo: string }).tipo];
    if (!t) throw new ErroHttp(404, 'Tipo desconhecido');
    await comContexto(req, (c) => exigirPermissao(c, 'importacao'));
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(t.nome.slice(0, 31));
    const cab = ws.addRow(t.colunas.map((c) => c.rotulo + (c.obrigatorio ? ' *' : '')));
    cab.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cab.eachCell((cell) => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F4E79' } }; });
    ws.addRow(t.colunas.map((c) => c.exemplo)).font = { italic: true, color: { argb: 'FF888888' } };
    t.colunas.forEach((c, i) => {
      ws.getColumn(i + 1).width = Math.max(14, c.rotulo.length + 4);
      if (c.ajuda) ws.getCell(1, i + 1).note = c.ajuda;
    });
    const ajuda = wb.addWorksheet('Instruções');
    ajuda.addRow(['Preencha a primeira aba a partir da linha 2 (apague a linha de exemplo).']);
    ajuda.addRow(['Colunas com * são obrigatórias. Datas em DD/MM/AAAA. Valores com vírgula decimal.']);
    for (const c of t.colunas.filter((x) => x.ajuda)) ajuda.addRow([`${c.rotulo}: ${c.ajuda}`]);
    ajuda.getColumn(1).width = 100;
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    return reply.header('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .header('content-disposition', `attachment; filename="modelo-${(req.params as { tipo: string }).tipo}.xlsx"`).send(buf);
  });

  app.post('/api/importacao/:tipo/previa', async (req) => {
    const t = TIPOS[(req.params as { tipo: string }).tipo];
    if (!t) throw new ErroHttp(404, 'Tipo desconhecido');
    const { linhas } = await lerPlanilha(req, t);
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'importacao');
      await exigirPermissao(c, t.modulo, 'criar');
      return processar(c, t, linhas, false);
    });
  });

  app.post('/api/importacao/:tipo/importar', async (req) => {
    const codigo = (req.params as { tipo: string }).tipo;
    const t = TIPOS[codigo];
    if (!t) throw new ErroHttp(404, 'Tipo desconhecido');
    const { nome, linhas } = await lerPlanilha(req, t);
    return comContexto(req, async (c) => {
      await exigirPermissao(c, 'importacao');
      await exigirPermissao(c, t.modulo, 'criar');
      const r = await processar(c, t, linhas, true);
      const id = (await c.query(`insert into importacoes (tipo, nome_arquivo, linhas_ok, linhas_erro, linhas_duplicadas, relatorio)
                                 values ($1, $2, $3, $4, $5, $6) returning id`,
        [t.nome, nome, r.ok, r.erros, r.duplicadas, JSON.stringify(r.linhas.filter((x) => x.status !== 'OK'))])).rows[0].id;
      return { id, ...r };
    });
  });

  app.get('/api/importacao/historico', async (req) => comContexto(req, async (c) => {
    await exigirPermissao(c, 'importacao');
    return (await c.query(`select i.id, i.tipo, i.nome_arquivo, i.linhas_ok, i.linhas_erro, i.linhas_duplicadas, i.criado_em, u.nome usuario, i.relatorio
                             from importacoes i left join usuarios_nomes u on u.id = i.usuario_id order by i.criado_em desc limit 50`)).rows;
  }));
}
