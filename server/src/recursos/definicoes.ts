// Definição dos cadastros (campos do formulário, colunas e filtros das listas) de todos os módulos.
import { ErroHttp } from '../db.js';
import { registrar, type Campo, type FiltroFront } from '../lib/recurso.js';
import { validarCamposExtras } from '../lib/camposExtras.js';

const ops = (xs: string[]) => xs.map((v) => ({ valor: v, rotulo: v }));
const nomeUsuario = (col: string) => `(select nome from usuarios_nomes n where n.id = ${col})`;
const UFS = ['AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO'];
const SIM_NAO = ops(['sim', 'nao']).map((o) => ({ ...o, rotulo: o.valor === 'sim' ? 'Sim' : 'Não' }));

// ------------------------------------------------------------------ referências simples
registrar({
  nome: 'usuarios', tabela: 'usuarios_nomes', modulo: 'dashboard', singular: 'Usuário', plural: 'Usuários',
  rotulo: 't.nome', campos: [], lista: { from: '', colunas: {}, busca: [], ordemPadrao: '1' },
  somenteOpcoes: true, filtroOpcoes: 't.ativo',
});

// ------------------------------------------------------------------ CLIENTES (Módulo 2)
const STATUS_CLIENTE = ['Prospect', 'Ativo', 'Inativo'];
registrar({
  nome: 'clientes', tabela: 'clientes', modulo: 'clientes', singular: 'Cliente', plural: 'Clientes', rota: '/clientes',
  rotulo: `coalesce(t.nome_fantasia, t.razao_social)`,
  campos: [
    { nome: 'codigo', rotulo: 'Código', tipo: 'texto', somenteLeitura: true, oculto: true },
    { nome: 'tipo_pessoa', rotulo: 'Tipo de pessoa', tipo: 'opcao', opcoes: ['PJ', 'PF'], obrigatorio: true, padrao: 'PJ', grupo: 'Identificação' },
    { nome: 'cnpj_cpf', rotulo: 'CNPJ/CPF', tipo: 'cnpj_cpf', obrigatorio: true, grupo: 'Identificação', ajuda: 'Use “Buscar dados” para preencher pelo CNPJ' },
    { nome: 'razao_social', rotulo: 'Razão social', tipo: 'texto', obrigatorio: true, grupo: 'Identificação', largura: 2 },
    { nome: 'nome_fantasia', rotulo: 'Nome fantasia', tipo: 'texto', grupo: 'Identificação' },
    { nome: 'inscricao_estadual', rotulo: 'Inscrição estadual', tipo: 'texto', grupo: 'Identificação' },
    { nome: 'inscricao_municipal', rotulo: 'Inscrição municipal', tipo: 'texto', grupo: 'Identificação' },
    { nome: 'tipo', rotulo: 'Tipo', tipo: 'opcao', opcoes: ['Órgão público', 'Empresa privada'], obrigatorio: true, grupo: 'Classificação' },
    { nome: 'esfera', rotulo: 'Esfera', tipo: 'opcao', opcoes: ['Municipal', 'Estadual', 'Federal'], grupo: 'Classificação', visivelSe: { campo: 'tipo', valores: ['Órgão público'] } },
    { nome: 'poder', rotulo: 'Poder', tipo: 'opcao', opcoes: ['Executivo', 'Legislativo', 'Judiciário', 'Autarquia'], grupo: 'Classificação', visivelSe: { campo: 'tipo', valores: ['Órgão público'] } },
    { nome: 'porte', rotulo: 'Porte', tipo: 'opcao', opcoes: ['Pequeno', 'Médio', 'Grande'], grupo: 'Classificação' },
    { nome: 'cep', rotulo: 'CEP', tipo: 'cep', obrigatorio: true, grupo: 'Endereço' },
    { nome: 'logradouro', rotulo: 'Logradouro', tipo: 'texto', grupo: 'Endereço', largura: 2 },
    { nome: 'numero', rotulo: 'Número', tipo: 'texto', grupo: 'Endereço' },
    { nome: 'complemento', rotulo: 'Complemento', tipo: 'texto', grupo: 'Endereço' },
    { nome: 'bairro', rotulo: 'Bairro', tipo: 'texto', grupo: 'Endereço' },
    { nome: 'cidade', rotulo: 'Cidade', tipo: 'texto', obrigatorio: true, grupo: 'Endereço' },
    { nome: 'uf', rotulo: 'UF', tipo: 'uf', obrigatorio: true, grupo: 'Endereço', opcoes: UFS },
    { nome: 'telefone', rotulo: 'Telefone', tipo: 'telefone', grupo: 'Endereço' },
    { nome: 'email', rotulo: 'E-mail', tipo: 'email', grupo: 'Endereço' },
    { nome: 'responsavel_id', rotulo: 'Responsável interno', tipo: 'ref', ref: 'usuarios', obrigatorio: true, grupo: 'Comercial' },
    { nome: 'origem', rotulo: 'Origem', tipo: 'opcao', opcoes: ['Licitação', 'Indicação', 'Prospecção', 'Site'], grupo: 'Comercial' },
    { nome: 'status', rotulo: 'Status', tipo: 'opcao', opcoes: STATUS_CLIENTE, obrigatorio: true, padrao: 'Prospect', grupo: 'Comercial' },
    { nome: 'observacoes', rotulo: 'Observações', tipo: 'texto_longo', grupo: 'Comercial', largura: 3 },
  ],
  lista: {
    from: `from clientes t
      left join lateral (select count(*) filter (where cs.status in ('Ativo','Em renovação','Suspenso'))::int ativos,
                                sum(cs.saldo_paginas) filter (where cs.status in ('Ativo','Em renovação','Suspenso')) saldo,
                                sum(cs.valor_a_receber) a_receber
                           from contratos_saldo cs where cs.cliente_id = t.id) k on true`,
    colunas: {
      codigo: { sql: 't.codigo', rotulo: 'Código' },
      razao_social: { sql: 't.razao_social', rotulo: 'Razão social' },
      cnpj_cpf: { sql: 't.cnpj_cpf', rotulo: 'CNPJ/CPF' },
      tipo: { sql: 't.tipo', rotulo: 'Tipo' },
      esfera: { sql: 't.esfera', rotulo: 'Esfera' },
      cidade: { sql: `t.cidade || '/' || t.uf`, rotulo: 'Cidade/UF' },
      contratos_ativos: { sql: 'coalesce(k.ativos, 0)', rotulo: 'Contratos ativos', tipo: 'numero' },
      saldo_paginas: { sql: 'k.saldo', rotulo: 'Saldo (páginas)', tipo: 'numero' },
      a_receber: { sql: 'k.a_receber', rotulo: 'A receber', tipo: 'moeda', monetario: true },
      responsavel: { sql: nomeUsuario('t.responsavel_id'), rotulo: 'Responsável' },
      status: { sql: `case when t.arquivado then 'Arquivado' else t.status end`, rotulo: 'Status', tipo: 'status' },
    },
    busca: ['t.razao_social', 't.nome_fantasia', 't.cnpj_cpf', 't.codigo', 't.cidade'],
    filtros: {
      tipo: (p) => `t.tipo = ${p}`, esfera: (p) => `t.esfera = ${p}`, uf: (p) => `t.uf = ${p}`, status: (p) => `t.status = ${p}`,
      responsavel_id: (p) => `t.responsavel_id = ${p}::uuid`,
      com_contrato: (p) => `(coalesce(k.ativos, 0) > 0) = (${p} = 'sim')`,
    },
    ordemPadrao: 't.razao_social',
  },
  filtros: [
    { chave: 'tipo', rotulo: 'Tipo', tipo: 'selecao', opcoes: ops(['Órgão público', 'Empresa privada']) },
    { chave: 'esfera', rotulo: 'Esfera', tipo: 'selecao', opcoes: ops(['Municipal', 'Estadual', 'Federal']) },
    { chave: 'uf', rotulo: 'UF', tipo: 'selecao', opcoes: ops(UFS) },
    { chave: 'status', rotulo: 'Status', tipo: 'selecao', opcoes: ops(STATUS_CLIENTE) },
    { chave: 'responsavel_id', rotulo: 'Responsável', tipo: 'selecao', ref: 'usuarios' },
    { chave: 'com_contrato', rotulo: 'Com contrato ativo', tipo: 'selecao', opcoes: SIM_NAO },
  ],
  extras: `(select count(*)::int from contratos_saldo cs where cs.cliente_id = x.id and cs.status in ('Ativo','Em renovação','Suspenso')) as contratos_ativos,
    (select sum(paginas_totais) from contratos_saldo cs where cs.cliente_id = x.id and cs.status in ('Ativo','Em renovação','Suspenso')) as paginas_contratadas,
    (select sum(paginas_anteriores_crm + paginas_aprovadas) from contratos_saldo cs where cs.cliente_id = x.id and cs.status in ('Ativo','Em renovação','Suspenso')) as paginas_consumidas,
    (select sum(saldo_paginas) from contratos_saldo cs where cs.cliente_id = x.id and cs.status in ('Ativo','Em renovação','Suspenso')) as saldo_paginas,
    (select sum(valor_a_receber) from contratos_saldo cs where cs.cliente_id = x.id) as valor_a_receber`,
});

registrar({
  nome: 'contatos', tabela: 'contatos', modulo: 'clientes', singular: 'Contato', plural: 'Contatos', pai: 'cliente_id',
  rotulo: `t.nome || coalesce(' (' || t.papel || ')', '')`,
  campos: [
    { nome: 'cliente_id', rotulo: 'Cliente', tipo: 'ref', ref: 'clientes', obrigatorio: true, criarApenas: true },
    { nome: 'nome', rotulo: 'Nome', tipo: 'texto', obrigatorio: true, largura: 2 },
    { nome: 'papel', rotulo: 'Papel', tipo: 'opcao', opcoes: ['Gestor do contrato', 'Fiscal', 'Financeiro', 'Outro'], obrigatorio: true, padrao: 'Outro' },
    { nome: 'cargo', rotulo: 'Cargo', tipo: 'texto' },
    { nome: 'setor', rotulo: 'Setor', tipo: 'texto' },
    { nome: 'email', rotulo: 'E-mail', tipo: 'email' },
    { nome: 'telefone', rotulo: 'Telefone', tipo: 'telefone' },
    { nome: 'whatsapp', rotulo: 'WhatsApp', tipo: 'telefone' },
    { nome: 'principal', rotulo: 'Contato principal', tipo: 'booleano' },
  ],
  lista: {
    from: 'from contatos t',
    colunas: {
      nome: { sql: 't.nome', rotulo: 'Nome' }, papel: { sql: 't.papel', rotulo: 'Papel', tipo: 'status' },
      cargo: { sql: 't.cargo', rotulo: 'Cargo' }, email: { sql: 't.email', rotulo: 'E-mail' },
      telefone: { sql: 't.telefone', rotulo: 'Telefone' }, whatsapp: { sql: 't.whatsapp', rotulo: 'WhatsApp' },
      principal: { sql: 't.principal', rotulo: 'Principal', tipo: 'booleano' },
    },
    busca: ['t.nome', 't.email', 't.cargo'], ordemPadrao: 't.principal desc, t.nome',
  },
});

registrar({
  nome: 'interacoes', tabela: 'interacoes', modulo: 'clientes', singular: 'Interação', plural: 'Interações', pai: 'cliente_id',
  rotulo: `t.tipo || ' — ' || left(t.resumo, 60)`,
  campos: [
    { nome: 'cliente_id', rotulo: 'Cliente', tipo: 'ref', ref: 'clientes', obrigatorio: true, criarApenas: true },
    { nome: 'tipo', rotulo: 'Tipo', tipo: 'opcao', opcoes: ['Ligação', 'E-mail', 'Reunião', 'Visita', 'WhatsApp'], obrigatorio: true },
    { nome: 'data_hora', rotulo: 'Data e hora', tipo: 'datahora', obrigatorio: true },
    { nome: 'contato_id', rotulo: 'Contato', tipo: 'ref', ref: 'contatos' },
    { nome: 'resumo', rotulo: 'Resumo', tipo: 'texto_longo', obrigatorio: true, largura: 3 },
    { nome: 'proximo_passo', rotulo: 'Próximo passo', tipo: 'texto', largura: 2, ajuda: 'Com data, vira tarefa automaticamente' },
    { nome: 'data_proximo_passo', rotulo: 'Data do próximo passo', tipo: 'data' },
  ],
  lista: {
    from: 'from interacoes t join clientes cl on cl.id = t.cliente_id',
    colunas: {
      data_hora: { sql: 't.data_hora', rotulo: 'Data', tipo: 'datahora' },
      cliente: { sql: 'cl.razao_social', rotulo: 'Cliente' },
      tipo: { sql: 't.tipo', rotulo: 'Tipo', tipo: 'status' },
      resumo: { sql: 't.resumo', rotulo: 'Resumo' },
      contato: { sql: '(select nome from contatos c where c.id = t.contato_id)', rotulo: 'Contato' },
      proximo_passo: { sql: 't.proximo_passo', rotulo: 'Próximo passo' },
      data_proximo_passo: { sql: 't.data_proximo_passo', rotulo: 'Data do próximo passo', tipo: 'data' },
      usuario: { sql: nomeUsuario('t.usuario_id'), rotulo: 'Registrado por' },
    },
    busca: ['t.resumo', 'cl.razao_social', 't.proximo_passo'], ordemPadrao: 't.data_hora desc',
    filtros: { tipo: (p) => `t.tipo = ${p}` },
  },
  filtros: [{ chave: 'tipo', rotulo: 'Tipo', tipo: 'selecao', opcoes: ops(['Ligação', 'E-mail', 'Reunião', 'Visita', 'WhatsApp']) }],
});

// ------------------------------------------------------------------ CONTRATOS (Módulo 5)
const STATUS_CONTRATO = ['Rascunho', 'Ativo', 'Suspenso', 'Em renovação', 'Renovado', 'Encerrado', 'Cancelado'];
const MODALIDADES = ['Pregão eletrônico', 'Pregão presencial', 'Dispensa', 'Inexigibilidade', 'Ata de registro de preços', 'Privado'];
registrar({
  nome: 'contratos', tabela: 'contratos', modulo: 'contratos', singular: 'Contrato', plural: 'Contratos', rota: '/contratos',
  rotulo: `t.numero || ' — ' || (select coalesce(nome_fantasia, razao_social) from clientes c where c.id = t.cliente_id)`,
  filtroOpcoes: `t.status in ('Ativo', 'Em renovação', 'Suspenso', 'Rascunho')`,
  campos: [
    { nome: 'codigo', rotulo: 'Código', tipo: 'texto', somenteLeitura: true, oculto: true },
    { nome: 'numero', rotulo: 'Número do contrato', tipo: 'texto', obrigatorio: true, grupo: 'Identificação' },
    { nome: 'numero_processo', rotulo: 'Número do processo', tipo: 'texto', grupo: 'Identificação' },
    { nome: 'modalidade', rotulo: 'Modalidade', tipo: 'opcao', opcoes: MODALIDADES, obrigatorio: true, grupo: 'Identificação' },
    { nome: 'cliente_id', rotulo: 'Cliente', tipo: 'ref', ref: 'clientes', obrigatorio: true, grupo: 'Identificação' },
    { nome: 'licitacao_id', rotulo: 'Licitação vinculada', tipo: 'ref', ref: 'licitacoes', grupo: 'Identificação', criarApenas: true },
    { nome: 'proposta_id', rotulo: 'Proposta vinculada', tipo: 'ref', ref: 'propostas', grupo: 'Identificação', criarApenas: true, oculto: true },
    { nome: 'contrato_anterior_id', rotulo: 'Contrato anterior (renovação)', tipo: 'ref', ref: 'contratos', grupo: 'Identificação', criarApenas: true, oculto: true },
    { nome: 'objeto', rotulo: 'Objeto', tipo: 'texto_longo', obrigatorio: true, grupo: 'Identificação', largura: 3 },
    { nome: 'data_assinatura', rotulo: 'Data de assinatura', tipo: 'data', obrigatorio: true, grupo: 'Vigência' },
    { nome: 'inicio', rotulo: 'Início', tipo: 'data', obrigatorio: true, grupo: 'Vigência' },
    { nome: 'fim', rotulo: 'Fim', tipo: 'data', obrigatorio: true, grupo: 'Vigência' },
    { nome: 'prorrogavel', rotulo: 'Prorrogável', tipo: 'booleano', padrao: true, grupo: 'Vigência' },
    { nome: 'limite_prorrogacao', rotulo: 'Limite de prorrogação', tipo: 'data', grupo: 'Vigência' },
    { nome: 'paginas_contratadas', rotulo: 'Páginas contratadas', tipo: 'inteiro', obrigatorio: true, grupo: 'Quantidades e preços' },
    { nome: 'valor_pagina', rotulo: 'Valor por página', tipo: 'moeda', obrigatorio: true, monetario: true, grupo: 'Quantidades e preços' },
    { nome: 'valor_total', rotulo: 'Valor total', tipo: 'moeda', obrigatorio: true, monetario: true, grupo: 'Quantidades e preços', ajuda: 'Calculado (páginas × valor); pode ajustar' },
    { nome: 'permite_excedente', rotulo: 'Permite excedente', tipo: 'booleano', grupo: 'Quantidades e preços' },
    { nome: 'valor_pagina_excedente', rotulo: 'Valor da página excedente', tipo: 'moeda', monetario: true, grupo: 'Quantidades e preços', visivelSe: { campo: 'permite_excedente', valores: [true] } },
    { nome: 'limite_excedente_pct', rotulo: 'Limite de excedente (%)', tipo: 'percentual', grupo: 'Quantidades e preços', visivelSe: { campo: 'permite_excedente', valores: [true] } },
    { nome: 'tipo_cobranca', rotulo: 'Tipo de cobrança', tipo: 'opcao', opcoes: ['Medição', 'Mensal fixo', 'Misto'], obrigatorio: true, padrao: 'Medição', grupo: 'Cobrança' },
    { nome: 'gatilho_tipo', rotulo: 'Gatilho de faturamento', tipo: 'opcao', opcoes: ['Medição mensal', 'A cada N páginas', 'Por entrega aceita', 'Parcela fixa'], obrigatorio: true, padrao: 'Medição mensal', grupo: 'Cobrança' },
    { nome: 'gatilho_parametro', rotulo: 'Parâmetro do gatilho', tipo: 'numero', grupo: 'Cobrança', ajuda: 'Dia do mês (medição mensal) ou N páginas' },
    { nome: 'dia_vencimento', rotulo: 'Dia de vencimento', tipo: 'inteiro', grupo: 'Cobrança' },
    { nome: 'prazo_pagamento_dias', rotulo: 'Prazo de pagamento (dias)', tipo: 'inteiro', padrao: 30, grupo: 'Cobrança' },
    { nome: 'exige_aceite_fiscal', rotulo: 'Exige aceite do fiscal', tipo: 'booleano', padrao: true, grupo: 'Cobrança' },
    { nome: 'indice_reajuste', rotulo: 'Índice de reajuste', tipo: 'opcao', opcoes: ['IPCA', 'IGP-M', 'INPC', 'Nenhum'], padrao: 'IPCA', grupo: 'Reajuste' },
    { nome: 'data_base_reajuste', rotulo: 'Data-base', tipo: 'data', grupo: 'Reajuste' },
    { nome: 'indice_acumulado_pct', rotulo: 'Índice acumulado aplicado (%)', tipo: 'numero', grupo: 'Reajuste' },
    { nome: 'codigo_servico_municipal', rotulo: 'Código de serviço municipal', tipo: 'texto', grupo: 'Fiscal' },
    { nome: 'aliquota_iss', rotulo: 'Alíquota de ISS (%)', tipo: 'percentual', padrao: 5, grupo: 'Fiscal' },
    { nome: 'retencoes', rotulo: 'Retenções (%)', tipo: 'json', grupo: 'Fiscal', largura: 3, ajuda: 'ISS, IR, INSS, PIS, COFINS, CSLL — alíquota de cada uma' },
    { nome: 'gestor_contato_id', rotulo: 'Gestor do contrato (cliente)', tipo: 'ref', ref: 'contatos', grupo: 'Gestão' },
    { nome: 'fiscal_contato_id', rotulo: 'Fiscal do contrato (cliente)', tipo: 'ref', ref: 'contatos', grupo: 'Gestão' },
    { nome: 'responsavel_id', rotulo: 'Responsável interno', tipo: 'ref', ref: 'usuarios', obrigatorio: true, grupo: 'Gestão' },
    { nome: 'multas', rotulo: 'Multas', tipo: 'texto_longo', grupo: 'Gestão', largura: 3 },
    { nome: 'garantia_pct', rotulo: 'Garantia contratual (%)', tipo: 'percentual', grupo: 'Gestão' },
    { nome: 'garantia_validade', rotulo: 'Validade da garantia', tipo: 'data', grupo: 'Gestão' },
    { nome: 'local_execucao', rotulo: 'Local de execução', tipo: 'opcao', opcoes: ['Sede do cliente', 'DigitalGov'], grupo: 'Operação' },
    { nome: 'meta_diaria', rotulo: 'Meta diária de páginas', tipo: 'inteiro', grupo: 'Operação' },
    { nome: 'paginas_anteriores_crm', rotulo: 'Páginas consumidas antes do CRM', tipo: 'inteiro', padrao: 0, grupo: 'Histórico (implantação)' },
    { nome: 'data_corte', rotulo: 'Data de corte', tipo: 'data', grupo: 'Histórico (implantação)' },
    { nome: 'valor_ja_faturado', rotulo: 'Valor já faturado', tipo: 'moeda', monetario: true, grupo: 'Histórico (implantação)' },
    { nome: 'valor_ja_recebido', rotulo: 'Valor já recebido', tipo: 'moeda', monetario: true, grupo: 'Histórico (implantação)' },
    { nome: 'status', rotulo: 'Status', tipo: 'opcao', opcoes: ['Rascunho', 'Ativo'], padrao: 'Rascunho', criarApenas: true, grupo: 'Identificação' },
    { nome: 'resumo_ia', rotulo: 'Resumo', tipo: 'texto_longo', oculto: true },
    { nome: 'campos_extras', rotulo: 'Campos extras', tipo: 'json', oculto: true },
  ],
  lista: {
    from: `from contratos t join contratos_saldo s on s.id = t.id join clientes cl on cl.id = t.cliente_id`,
    colunas: {
      codigo: { sql: 't.codigo', rotulo: 'Código' },
      numero: { sql: 't.numero', rotulo: 'Número' },
      cliente: { sql: 'coalesce(cl.nome_fantasia, cl.razao_social)', rotulo: 'Cliente' },
      modalidade: { sql: 't.modalidade', rotulo: 'Modalidade' },
      inicio: { sql: 't.inicio', rotulo: 'Início', tipo: 'data' },
      fim: { sql: 't.fim', rotulo: 'Fim', tipo: 'data' },
      dias_para_vencer: { sql: 's.dias_para_vencer', rotulo: 'Dias p/ vencer', tipo: 'numero' },
      paginas_totais: { sql: 's.paginas_totais', rotulo: 'Contratadas', tipo: 'numero' },
      consumidas: { sql: 's.paginas_anteriores_crm + s.paginas_aprovadas', rotulo: 'Consumidas', tipo: 'numero' },
      saldo_paginas: { sql: 's.saldo_paginas', rotulo: 'Saldo', tipo: 'numero' },
      pct_consumido: { sql: 's.pct_consumido', rotulo: '% consumido', tipo: 'percentual' },
      valor_total: { sql: 't.valor_total', rotulo: 'Valor total', tipo: 'moeda', monetario: true },
      status: { sql: `case when t.arquivado then 'Arquivado' else t.status end`, rotulo: 'Status', tipo: 'status' },
      responsavel: { sql: nomeUsuario('t.responsavel_id'), rotulo: 'Responsável' },
    },
    busca: ['t.numero', 't.codigo', 'cl.razao_social', 'cl.nome_fantasia', 't.objeto', 't.numero_processo'],
    filtros: {
      status: (p) => `t.status = ${p}`, cliente_id: (p) => `t.cliente_id = ${p}::uuid`,
      vence_em: (p) => `s.dias_para_vencer between 0 and ${p}::int and t.status in ('Ativo','Em renovação')`,
      pct_min: (p) => `s.pct_consumido >= ${p}::numeric`,
      tipo_cobranca: (p) => `t.tipo_cobranca = ${p}`, responsavel_id: (p) => `t.responsavel_id = ${p}::uuid`,
      atalho: (p) => `case ${p} when 'critico' then s.pct_consumido >= 85 and t.status in ('Ativo','Em renovação')
                                when 'vencendo' then s.dias_para_vencer between 0 and 90 and t.status in ('Ativo','Em renovação')
                                when 'renovacao' then t.status = 'Em renovação'
                                when 'a_faturar' then s.paginas_a_faturar > 0 else true end`,
    },
    ordemPadrao: `case when t.status in ('Ativo','Em renovação') then 0 else 1 end, s.dias_para_vencer`,
  },
  filtros: [
    { chave: 'status', rotulo: 'Status', tipo: 'selecao', opcoes: ops(STATUS_CONTRATO) },
    { chave: 'cliente_id', rotulo: 'Cliente', tipo: 'selecao', ref: 'clientes' },
    { chave: 'vence_em', rotulo: 'Vence em', tipo: 'selecao', opcoes: [{ valor: '30', rotulo: '30 dias' }, { valor: '60', rotulo: '60 dias' }, { valor: '90', rotulo: '90 dias' }] },
    { chave: 'pct_min', rotulo: '% consumido a partir de', tipo: 'selecao', opcoes: ['50', '70', '85', '95'].map((v) => ({ valor: v, rotulo: `${v}%` })) },
    { chave: 'tipo_cobranca', rotulo: 'Tipo de cobrança', tipo: 'selecao', opcoes: ops(['Medição', 'Mensal fixo', 'Misto']) },
    { chave: 'responsavel_id', rotulo: 'Responsável', tipo: 'selecao', ref: 'usuarios' },
  ],
  extras: `(select row_to_json(s) from contratos_saldo s where s.id = x.id) as saldo`,
  antesSalvar: async (c, d, _u, id) => {
    if (d.retencoes === null) d.retencoes = '{}';
    await validarCamposExtras(c, 'contratos', d, !id);
    if (d.valor_total == null && d.paginas_contratadas != null && d.valor_pagina != null) {
      d.valor_total = Math.round(Number(d.paginas_contratadas) * Number(d.valor_pagina) * 100) / 100;
    }
  },
});

registrar({
  nome: 'itens_contrato', tabela: 'itens_contrato', modulo: 'contratos', singular: 'Serviço adicional', plural: 'Serviços adicionais', pai: 'contrato_id',
  rotulo: 't.servico',
  campos: [
    { nome: 'contrato_id', rotulo: 'Contrato', tipo: 'ref', ref: 'contratos', obrigatorio: true, criarApenas: true },
    { nome: 'servico', rotulo: 'Serviço', tipo: 'opcao', opcoes: ['Preparação', 'Indexação', 'Locação de máquina', 'GED', 'Treinamento', 'Outro'], obrigatorio: true },
    { nome: 'unidade', rotulo: 'Unidade', tipo: 'opcao', opcoes: ['unidade', 'página', 'hora', 'mês', 'caixa'], obrigatorio: true, padrao: 'unidade', ajuda: 'Serviços em “mês” entram em toda medição' },
    { nome: 'quantidade', rotulo: 'Quantidade', tipo: 'numero', obrigatorio: true },
    { nome: 'valor_unitario', rotulo: 'Valor unitário', tipo: 'moeda', obrigatorio: true, monetario: true },
  ],
  lista: {
    from: 'from itens_contrato t',
    colunas: {
      servico: { sql: 't.servico', rotulo: 'Serviço' }, unidade: { sql: 't.unidade', rotulo: 'Unidade' },
      quantidade: { sql: 't.quantidade', rotulo: 'Quantidade', tipo: 'numero' },
      valor_unitario: { sql: 't.valor_unitario', rotulo: 'Valor unitário', tipo: 'moeda', monetario: true },
      total: { sql: 't.quantidade * t.valor_unitario', rotulo: 'Total', tipo: 'moeda', monetario: true },
    },
    busca: ['t.servico'], ordemPadrao: 't.criado_em',
  },
});

registrar({
  nome: 'aditivos', tabela: 'aditivos', modulo: 'contratos', singular: 'Aditivo', plural: 'Aditivos', pai: 'contrato_id',
  rotulo: `t.numero || ' (' || t.tipo || ')'`,
  campos: [
    { nome: 'contrato_id', rotulo: 'Contrato', tipo: 'ref', ref: 'contratos', obrigatorio: true, criarApenas: true },
    { nome: 'numero', rotulo: 'Número', tipo: 'texto', obrigatorio: true },
    { nome: 'tipo', rotulo: 'Tipo', tipo: 'opcao', opcoes: ['Prazo', 'Quantidade', 'Valor', 'Reajuste', 'Supressão'], obrigatorio: true },
    { nome: 'data', rotulo: 'Data', tipo: 'data', obrigatorio: true },
    { nome: 'nova_data_fim', rotulo: 'Nova data fim', tipo: 'data' },
    { nome: 'paginas_delta', rotulo: 'Páginas acrescidas (−suprimidas)', tipo: 'inteiro', padrao: 0 },
    { nome: 'novo_valor_pagina', rotulo: 'Novo valor por página', tipo: 'moeda', monetario: true },
    { nome: 'valor', rotulo: 'Valor do aditivo', tipo: 'moeda', monetario: true },
    { nome: 'justificativa', rotulo: 'Justificativa', tipo: 'texto_longo', largura: 3 },
  ],
  lista: {
    from: 'from aditivos t',
    colunas: {
      numero: { sql: 't.numero', rotulo: 'Número' }, tipo: { sql: 't.tipo', rotulo: 'Tipo', tipo: 'status' },
      data: { sql: 't.data', rotulo: 'Data', tipo: 'data' }, nova_data_fim: { sql: 't.nova_data_fim', rotulo: 'Nova data fim', tipo: 'data' },
      paginas_delta: { sql: 't.paginas_delta', rotulo: 'Páginas (±)', tipo: 'numero' },
      novo_valor_pagina: { sql: 't.novo_valor_pagina', rotulo: 'Novo valor/página', tipo: 'moeda', monetario: true },
      valor: { sql: 't.valor', rotulo: 'Valor', tipo: 'moeda', monetario: true },
    },
    busca: ['t.numero', 't.justificativa'], ordemPadrao: 't.data desc',
  },
});

registrar({
  nome: 'empenhos', tabela: 'empenhos', modulo: 'contratos', singular: 'Empenho', plural: 'Empenhos', pai: 'contrato_id',
  rotulo: `t.numero`,
  campos: [
    { nome: 'contrato_id', rotulo: 'Contrato', tipo: 'ref', ref: 'contratos', obrigatorio: true, criarApenas: true },
    { nome: 'numero', rotulo: 'Número', tipo: 'texto', obrigatorio: true },
    { nome: 'data', rotulo: 'Data', tipo: 'data', obrigatorio: true },
    { nome: 'valor', rotulo: 'Valor', tipo: 'moeda', obrigatorio: true, monetario: true },
    { nome: 'tipo', rotulo: 'Tipo', tipo: 'opcao', opcoes: ['Ordinário', 'Estimativo', 'Global'], padrao: 'Estimativo' },
    { nome: 'dotacao', rotulo: 'Dotação orçamentária', tipo: 'texto', largura: 2 },
  ],
  lista: {
    from: 'from empenhos t',
    colunas: {
      numero: { sql: 't.numero', rotulo: 'Número' }, data: { sql: 't.data', rotulo: 'Data', tipo: 'data' },
      tipo: { sql: 't.tipo', rotulo: 'Tipo' },
      valor: { sql: 't.valor', rotulo: 'Valor', tipo: 'moeda', monetario: true },
      valor_utilizado: { sql: 't.valor_utilizado', rotulo: 'Utilizado', tipo: 'moeda', monetario: true },
      saldo: { sql: 't.valor - t.valor_utilizado', rotulo: 'Saldo', tipo: 'moeda', monetario: true },
      pct_saldo: { sql: 'round((t.valor - t.valor_utilizado) * 100 / t.valor, 1)', rotulo: '% saldo', tipo: 'percentual' },
    },
    busca: ['t.numero', 't.dotacao'], ordemPadrao: 't.data desc',
  },
});

// ------------------------------------------------------------------ MÁQUINAS (Módulo 6)
const TIPOS_MAQ = ['Mesa', 'Produção', 'Planetário', 'A3', 'A0', 'Microfilme'];
const STATUS_MAQ = ['Ativa', 'Em manutenção', 'Inativa', 'Baixada'];
registrar({
  nome: 'maquinas', tabela: 'maquinas', modulo: 'maquinas', singular: 'Máquina', plural: 'Máquinas', rota: '/maquinas',
  rotulo: `t.codigo || ' — ' || t.marca || ' ' || t.modelo`,
  campos: [
    { nome: 'codigo', rotulo: 'Código', tipo: 'texto', grupo: 'Identificação', ajuda: 'Deixe em branco para gerar (MAQ-001)' },
    { nome: 'tipo', rotulo: 'Tipo', tipo: 'opcao', opcoes: TIPOS_MAQ, obrigatorio: true, grupo: 'Identificação' },
    { nome: 'marca', rotulo: 'Marca', tipo: 'texto', obrigatorio: true, grupo: 'Identificação' },
    { nome: 'modelo', rotulo: 'Modelo', tipo: 'texto', obrigatorio: true, grupo: 'Identificação' },
    { nome: 'serie', rotulo: 'Número de série', tipo: 'texto', obrigatorio: true, grupo: 'Identificação' },
    { nome: 'capacidade_hora', rotulo: 'Capacidade (páginas/hora)', tipo: 'inteiro', obrigatorio: true, grupo: 'Identificação' },
    { nome: 'situacao', rotulo: 'Situação', tipo: 'opcao', opcoes: ['Própria', 'Alugada', 'Comodato'], obrigatorio: true, padrao: 'Própria', grupo: 'Aquisição' },
    { nome: 'data_aquisicao', rotulo: 'Data de aquisição', tipo: 'data', grupo: 'Aquisição' },
    { nome: 'valor_aquisicao', rotulo: 'Valor de aquisição', tipo: 'moeda', monetario: true, grupo: 'Aquisição' },
    { nome: 'fornecedor_id', rotulo: 'Fornecedor', tipo: 'ref', ref: 'fornecedores', grupo: 'Aquisição' },
    { nome: 'nota_aquisicao', rotulo: 'Nota de aquisição', tipo: 'texto', grupo: 'Aquisição' },
    { nome: 'garantia_ate', rotulo: 'Garantia até', tipo: 'data', grupo: 'Aquisição' },
    { nome: 'valor_aluguel', rotulo: 'Valor do aluguel (mensal)', tipo: 'moeda', monetario: true, grupo: 'Aquisição', visivelSe: { campo: 'situacao', valores: ['Alugada'] } },
    { nome: 'vida_util_meses', rotulo: 'Vida útil (meses)', tipo: 'inteiro', padrao: 60, grupo: 'Aquisição' },
    { nome: 'contador_inicial', rotulo: 'Contador inicial', tipo: 'inteiro', obrigatorio: true, padrao: 0, criarApenas: true, grupo: 'Operação' },
    { nome: 'preventiva_dias', rotulo: 'Preventiva a cada (dias)', tipo: 'inteiro', grupo: 'Operação' },
    { nome: 'preventiva_paginas', rotulo: 'Preventiva a cada (páginas)', tipo: 'inteiro', grupo: 'Operação' },
    { nome: 'projeto_id', rotulo: 'Projeto (cidade) onde está', tipo: 'ref', ref: 'projetos', grupo: 'Operação' },
    { nome: 'unidade', rotulo: 'Unidade/local', tipo: 'texto', grupo: 'Operação', criarApenas: true },
    { nome: 'status', rotulo: 'Status', tipo: 'opcao', opcoes: ['Ativa', 'Inativa', 'Baixada'], padrao: 'Ativa', grupo: 'Operação', ajuda: '“Em manutenção” é automático com manutenção aberta' },
  ],
  antesSalvar: async (c, d) => {
    if (d.contador_inicial != null) d.contador_atual = d.contador_inicial;
    if (d.projeto_id) d.contrato_id = (await c.query(`select contrato_id from projetos where id = $1`, [d.projeto_id])).rows[0]?.contrato_id ?? null;
  },
  lista: {
    from: `from maquinas t join maquinas_indicadores i on i.id = t.id left join contratos ct on ct.id = t.contrato_id left join projetos pj on pj.id = t.projeto_id`,
    colunas: {
      codigo: { sql: 't.codigo', rotulo: 'Código' }, tipo: { sql: 't.tipo', rotulo: 'Tipo' },
      modelo: { sql: `t.marca || ' ' || t.modelo`, rotulo: 'Marca/modelo' }, serie: { sql: 't.serie', rotulo: 'Série' },
      situacao: { sql: 't.situacao', rotulo: 'Situação' },
      local: { sql: `coalesce(pj.nome || ' — ' || pj.cidade, ct.numero, t.unidade)`, rotulo: 'Projeto/local' },
      status: { sql: `case when t.arquivado then 'Arquivado' else t.status end`, rotulo: 'Status', tipo: 'status' },
      contador_atual: { sql: 't.contador_atual', rotulo: 'Contador', tipo: 'numero' },
      paginas_hoje: { sql: 'i.paginas_hoje', rotulo: 'Páginas hoje', tipo: 'numero' },
      proxima_preventiva: { sql: 'i.proxima_preventiva', rotulo: 'Próxima preventiva', tipo: 'data' },
    },
    busca: ['t.codigo', 't.marca', 't.modelo', 't.serie', 't.unidade'],
    filtros: { status: (p) => `t.status = ${p}`, tipo: (p) => `t.tipo = ${p}`, contrato_id: (p) => `t.contrato_id = ${p}::uuid`, projeto_id: (p) => `t.projeto_id = ${p}::uuid`, situacao: (p) => `t.situacao = ${p}` },
    ordemPadrao: 't.codigo',
  },
  filtros: [
    { chave: 'status', rotulo: 'Status', tipo: 'selecao', opcoes: ops(STATUS_MAQ) },
    { chave: 'tipo', rotulo: 'Tipo', tipo: 'selecao', opcoes: ops(TIPOS_MAQ) },
    { chave: 'situacao', rotulo: 'Situação', tipo: 'selecao', opcoes: ops(['Própria', 'Alugada', 'Comodato']) },
    { chave: 'projeto_id', rotulo: 'Projeto', tipo: 'selecao', ref: 'projetos' },
  ],
  extras: `(select row_to_json(i) from maquinas_indicadores i where i.id = x.id) as indicadores`,
});

registrar({
  nome: 'leituras', tabela: 'leituras_contador', modulo: 'maquinas', singular: 'Leitura', plural: 'Leituras do contador', pai: 'maquina_id',
  rotulo: `t.leitura::text`,
  campos: [
    { nome: 'maquina_id', rotulo: 'Máquina', tipo: 'ref', ref: 'maquinas', obrigatorio: true, criarApenas: true },
    { nome: 'data', rotulo: 'Data', tipo: 'data', obrigatorio: true },
    { nome: 'leitura', rotulo: 'Leitura do contador', tipo: 'inteiro', obrigatorio: true },
  ],
  lista: {
    from: 'from leituras_contador t',
    colunas: {
      data: { sql: 't.data', rotulo: 'Data', tipo: 'data' }, leitura: { sql: 't.leitura', rotulo: 'Leitura', tipo: 'numero' },
      origem: { sql: 't.origem', rotulo: 'Origem' }, usuario: { sql: nomeUsuario('t.usuario_id'), rotulo: 'Registrada por' },
      alerta: { sql: 't.alerta', rotulo: 'Alerta' },
    },
    busca: ['t.alerta'], ordemPadrao: 't.data desc, t.criado_em desc',
  },
});

registrar({
  nome: 'manutencoes', tabela: 'manutencoes', modulo: 'maquinas', singular: 'Manutenção', plural: 'Manutenções', pai: 'maquina_id',
  rotulo: `t.tipo || ' — ' || left(t.problema, 60)`,
  campos: [
    { nome: 'maquina_id', rotulo: 'Máquina', tipo: 'ref', ref: 'maquinas', obrigatorio: true, criarApenas: true },
    { nome: 'tipo', rotulo: 'Tipo', tipo: 'opcao', opcoes: ['Preventiva', 'Corretiva'], obrigatorio: true },
    { nome: 'problema', rotulo: 'Problema / serviço', tipo: 'texto_longo', obrigatorio: true, largura: 3 },
    { nome: 'abertura', rotulo: 'Abertura', tipo: 'datahora' },
    { nome: 'tecnico', rotulo: 'Técnico', tipo: 'texto' },
    { nome: 'pecas', rotulo: 'Peças', tipo: 'texto' },
    { nome: 'custo', rotulo: 'Custo', tipo: 'moeda', monetario: true, padrao: 0 },
    { nome: 'horas_parada', rotulo: 'Tempo parada (h)', tipo: 'numero' },
    { nome: 'status', rotulo: 'Status', tipo: 'opcao', opcoes: ['Aberta', 'Em andamento', 'Concluída'], padrao: 'Aberta', obrigatorio: true },
  ],
  lista: {
    from: 'from manutencoes t join maquinas m on m.id = t.maquina_id',
    colunas: {
      abertura: { sql: 't.abertura', rotulo: 'Abertura', tipo: 'datahora' }, maquina: { sql: 'm.codigo', rotulo: 'Máquina' },
      tipo: { sql: 't.tipo', rotulo: 'Tipo' }, problema: { sql: 't.problema', rotulo: 'Problema' },
      tecnico: { sql: 't.tecnico', rotulo: 'Técnico' }, custo: { sql: 't.custo', rotulo: 'Custo', tipo: 'moeda', monetario: true },
      horas_parada: { sql: 't.horas_parada', rotulo: 'Parada (h)', tipo: 'numero' },
      conclusao: { sql: 't.conclusao', rotulo: 'Conclusão', tipo: 'datahora' },
      status: { sql: 't.status', rotulo: 'Status', tipo: 'status' },
    },
    busca: ['t.problema', 'm.codigo', 't.tecnico'], ordemPadrao: `t.status = 'Concluída', t.abertura desc`,
    filtros: { status: (p) => `t.status = ${p}`, tipo: (p) => `t.tipo = ${p}` },
  },
  filtros: [{ chave: 'status', rotulo: 'Status', tipo: 'selecao', opcoes: ops(['Aberta', 'Em andamento', 'Concluída']) }],
});

registrar({
  nome: 'movimentacoes', tabela: 'movimentacoes_maquina', modulo: 'maquinas', singular: 'Movimentação', plural: 'Movimentações', pai: 'maquina_id',
  rotulo: `coalesce(t.de, '—') || ' → ' || t.para`,
  campos: [
    { nome: 'maquina_id', rotulo: 'Máquina', tipo: 'ref', ref: 'maquinas', obrigatorio: true, criarApenas: true },
    { nome: 'para', rotulo: 'Para (unidade/local)', tipo: 'texto', obrigatorio: true },
    { nome: 'para_contrato_id', rotulo: 'Contrato', tipo: 'ref', ref: 'contratos' },
    { nome: 'data', rotulo: 'Data', tipo: 'data', obrigatorio: true },
  ],
  lista: {
    from: 'from movimentacoes_maquina t',
    colunas: {
      data: { sql: 't.data', rotulo: 'Data', tipo: 'data' }, de: { sql: 't.de', rotulo: 'De' }, para: { sql: 't.para', rotulo: 'Para' },
      contrato: { sql: '(select numero from contratos c where c.id = t.para_contrato_id)', rotulo: 'Contrato' },
      usuario: { sql: nomeUsuario('t.usuario_id'), rotulo: 'Responsável' },
    },
    busca: ['t.de', 't.para'], ordemPadrao: 't.data desc',
  },
});

// ------------------------------------------------------------------ PRODUÇÃO (Módulo 7)
const STATUS_PROJETO = ['Planejado', 'Em andamento', 'Pausado', 'Concluído'];
const TIPOS_CUSTO = ['Aluguel do local', 'Café da manhã', 'Alimentação', 'Hospedagem', 'Transporte', 'Salários', 'Material', 'Outro'];
registrar({
  nome: 'projetos', tabela: 'projetos', modulo: 'projetos', singular: 'Projeto', plural: 'Projetos', rota: '/projetos', pai: 'contrato_id',
  rotulo: `t.nome || ' — ' || t.cidade || '/' || t.uf`,
  filtroOpcoes: `t.status in ('Planejado', 'Em andamento')`, ordemOpcoes: 't.cidade, t.nome',
  campos: [
    { nome: 'codigo', rotulo: 'Código', tipo: 'texto', somenteLeitura: true, oculto: true },
    { nome: 'contrato_id', rotulo: 'Contrato', tipo: 'ref', ref: 'contratos', obrigatorio: true, criarApenas: true, largura: 2, grupo: 'Projeto' },
    { nome: 'nome', rotulo: 'Nome do projeto', tipo: 'texto', obrigatorio: true, grupo: 'Projeto', ajuda: 'Ex.: Arquivo Municipal, Secretaria de Saúde' },
    { nome: 'cidade', rotulo: 'Cidade', tipo: 'texto', obrigatorio: true, grupo: 'Local' },
    { nome: 'uf', rotulo: 'UF', tipo: 'uf', obrigatorio: true, opcoes: UFS, grupo: 'Local' },
    { nome: 'endereco_local', rotulo: 'Endereço do local de trabalho', tipo: 'texto', grupo: 'Local' },
    { nome: 'status', rotulo: 'Status', tipo: 'opcao', opcoes: STATUS_PROJETO, padrao: 'Planejado', obrigatorio: true, grupo: 'Projeto' },
    { nome: 'inicio', rotulo: 'Início', tipo: 'data', grupo: 'Projeto' },
    { nome: 'fim', rotulo: 'Fim previsto', tipo: 'data', grupo: 'Projeto' },
    { nome: 'meta_diaria', rotulo: 'Meta diária (páginas)', tipo: 'inteiro', grupo: 'Metas' },
    { nome: 'paginas_previstas', rotulo: 'Páginas previstas no projeto', tipo: 'inteiro', grupo: 'Metas' },
    { nome: 'responsavel_id', rotulo: 'Gestor do projeto', tipo: 'ref', ref: 'usuarios', grupo: 'Projeto' },
    { nome: 'observacoes', rotulo: 'Observações', tipo: 'texto_longo', largura: 3, grupo: 'Projeto' },
    { nome: 'logo', rotulo: 'Logo do projeto', tipo: 'texto', oculto: true },
    { nome: 'painel_ativo', rotulo: 'Painel público ativo', tipo: 'booleano', oculto: true },
    { nome: 'painel_config', rotulo: 'Painel', tipo: 'json', oculto: true },
    { nome: 'campos_extras', rotulo: 'Campos extras', tipo: 'json', oculto: true },
  ],
  lista: {
    from: `from projetos t join projetos_resumo r on r.id = t.id join contratos c on c.id = t.contrato_id join clientes cl on cl.id = c.cliente_id`,
    colunas: {
      codigo: { sql: 't.codigo', rotulo: 'Código' },
      nome: { sql: 't.nome', rotulo: 'Projeto' },
      local: { sql: `t.cidade || '/' || t.uf`, rotulo: 'Cidade' },
      contrato: { sql: 'c.numero', rotulo: 'Contrato' },
      cliente: { sql: 'coalesce(cl.nome_fantasia, cl.razao_social)', rotulo: 'Cliente' },
      status: { sql: `case when t.arquivado then 'Arquivado' else t.status end`, rotulo: 'Status', tipo: 'status' },
      paginas_hoje: { sql: 'r.paginas_hoje', rotulo: 'Hoje', tipo: 'numero' },
      media_diaria: { sql: 'r.media_diaria', rotulo: 'Média/dia', tipo: 'numero' },
      meta_diaria: { sql: 't.meta_diaria', rotulo: 'Meta/dia', tipo: 'numero' },
      paginas_produzidas: { sql: 'r.paginas_produzidas', rotulo: 'Produzidas', tipo: 'numero' },
      pessoas: { sql: 'r.pessoas', rotulo: 'Pessoas', tipo: 'numero' },
      maquinas: { sql: 'r.maquinas', rotulo: 'Máquinas', tipo: 'numero' },
      custo_mes: { sql: 'r.custo_mes', rotulo: 'Custo do mês', tipo: 'moeda', monetario: true },
      responsavel: { sql: nomeUsuario('t.responsavel_id'), rotulo: 'Gestor' },
    },
    busca: ['t.nome', 't.cidade', 't.codigo', 'c.numero', 'cl.razao_social', 'cl.nome_fantasia'],
    filtros: {
      status: (p) => `t.status = ${p}`, contrato_id: (p) => `t.contrato_id = ${p}::uuid`, uf: (p) => `t.uf = ${p}`,
      responsavel_id: (p) => `t.responsavel_id = ${p}::uuid`,
    },
    ordemPadrao: `array_position(array['Em andamento','Planejado','Pausado','Concluído'], t.status), t.cidade, t.nome`,
  },
  filtros: [
    { chave: 'status', rotulo: 'Status', tipo: 'selecao', opcoes: ops(STATUS_PROJETO) },
    { chave: 'contrato_id', rotulo: 'Contrato', tipo: 'selecao', ref: 'contratos' },
    { chave: 'uf', rotulo: 'UF', tipo: 'selecao', opcoes: ops(UFS) },
    { chave: 'responsavel_id', rotulo: 'Gestor', tipo: 'selecao', ref: 'usuarios' },
  ],
  extras: `(select row_to_json(r) from projetos_resumo r where r.id = x.id) as resumo,
           (select row_to_json(s) from contratos_saldo s where s.id = x.contrato_id) as contrato_saldo,
           (select numero from contratos c where c.id = x.contrato_id) as contrato_numero,
           (select coalesce(nome_fantasia, razao_social) from clientes cl join contratos c on c.cliente_id = cl.id where c.id = x.contrato_id) as cliente_nome`,
  antesSalvar: async (c, d, _u, id) => {
    if (d.painel_config === null) d.painel_config = '{}';
    await validarCamposExtras(c, 'projetos', d, !id);
    if (typeof d.logo === 'string' && d.logo && !/^data:image\/(png|jpe?g|svg\+xml|webp|gif);base64,/.test(d.logo)) throw new ErroHttp(400, 'Logo: envie uma imagem PNG, JPG, SVG ou WebP');
    if (typeof d.logo === 'string' && d.logo.length > 1_500_000) throw new ErroHttp(400, 'Logo muito grande (máximo 1 MB)');
  },
});

registrar({
  nome: 'projeto_equipe', tabela: 'projeto_equipe', modulo: 'projetos', singular: 'Pessoa', plural: 'Equipe do projeto', pai: 'projeto_id',
  rotulo: 't.nome',
  campos: [
    { nome: 'projeto_id', rotulo: 'Projeto', tipo: 'ref', ref: 'projetos', obrigatorio: true, criarApenas: true },
    { nome: 'usuario_id', rotulo: 'Usuário do sistema', tipo: 'ref', ref: 'usuarios', ajuda: 'Escolha se a pessoa tem login (a produção dela aparece no painel)' },
    { nome: 'nome', rotulo: 'Nome', tipo: 'texto', ajuda: 'Preenchido pelo usuário, se escolhido' },
    { nome: 'funcao_id', rotulo: 'Função', tipo: 'ref', ref: 'funcoes' },
    { nome: 'telefone', rotulo: 'Telefone', tipo: 'telefone' },
    { nome: 'inicio', rotulo: 'Entrou em', tipo: 'data' },
    { nome: 'fim', rotulo: 'Saiu em', tipo: 'data' },
    { nome: 'mostrar_no_painel', rotulo: 'Pode aparecer no painel público', tipo: 'booleano', padrao: true },
  ],
  lista: {
    from: 'from projeto_equipe t left join funcoes f on f.id = t.funcao_id',
    colunas: {
      nome: { sql: 't.nome', rotulo: 'Nome' }, funcao: { sql: 'f.nome', rotulo: 'Função' },
      login: { sql: `case when t.usuario_id is null then 'Sem login' else 'Com login' end`, rotulo: 'Acesso' },
      telefone: { sql: 't.telefone', rotulo: 'Telefone' },
      inicio: { sql: 't.inicio', rotulo: 'Entrou em', tipo: 'data' }, fim: { sql: 't.fim', rotulo: 'Saiu em', tipo: 'data' },
      producao_mes: { sql: `(select coalesce(sum(a.paginas), 0) from apontamentos a where a.projeto_id = t.projeto_id and a.operador_id = t.usuario_id and not a.arquivado and a.data >= date_trunc('month', current_date))`, rotulo: 'Páginas no mês', tipo: 'numero' },
    },
    busca: ['t.nome', 'f.nome'], ordemPadrao: 'f.nome nulls last, t.nome',
  },
});

registrar({
  nome: 'projeto_custos', tabela: 'projeto_custos', modulo: 'projetos', singular: 'Custo', plural: 'Custos do local', pai: 'projeto_id',
  rotulo: `t.tipo || coalesce(' — ' || t.descricao, '')`,
  campos: [
    { nome: 'projeto_id', rotulo: 'Projeto', tipo: 'ref', ref: 'projetos', obrigatorio: true, criarApenas: true },
    { nome: 'tipo', rotulo: 'Tipo', tipo: 'opcao', opcoes: TIPOS_CUSTO, obrigatorio: true },
    { nome: 'descricao', rotulo: 'Descrição', tipo: 'texto', largura: 2 },
    { nome: 'valor', rotulo: 'Valor', tipo: 'moeda', obrigatorio: true, monetario: true },
    { nome: 'recorrencia', rotulo: 'Recorrência', tipo: 'opcao', opcoes: ['Mensal', 'Único'], padrao: 'Mensal', obrigatorio: true },
    { nome: 'dia_vencimento', rotulo: 'Dia do pagamento', tipo: 'inteiro', visivelSe: { campo: 'recorrencia', valores: ['Mensal'] } },
    { nome: 'inicio', rotulo: 'A partir de', tipo: 'data', obrigatorio: true },
    { nome: 'fim', rotulo: 'Até', tipo: 'data', visivelSe: { campo: 'recorrencia', valores: ['Mensal'] } },
  ],
  lista: {
    from: 'from projeto_custos t',
    colunas: {
      tipo: { sql: 't.tipo', rotulo: 'Tipo' }, descricao: { sql: 't.descricao', rotulo: 'Descrição' },
      valor: { sql: 't.valor', rotulo: 'Valor', tipo: 'moeda', monetario: true }, recorrencia: { sql: 't.recorrencia', rotulo: 'Recorrência' },
      dia: { sql: 't.dia_vencimento', rotulo: 'Dia', tipo: 'numero' },
      inicio: { sql: 't.inicio', rotulo: 'A partir de', tipo: 'data' }, fim: { sql: 't.fim', rotulo: 'Até', tipo: 'data' },
    },
    busca: ['t.tipo', 't.descricao'], ordemPadrao: 't.recorrencia, t.tipo',
  },
});

registrar({
  nome: 'apontamentos', tabela: 'apontamentos', modulo: 'producao', singular: 'Lançamento', plural: 'Produção lançada', pai: 'projeto_id',
  rotulo: `t.paginas || ' páginas em ' || to_char(t.data, 'DD/MM/YYYY')`,
  campos: [
    { nome: 'projeto_id', rotulo: 'Projeto (cidade)', tipo: 'ref', ref: 'projetos', obrigatorio: true, largura: 2 },
    { nome: 'maquina_id', rotulo: 'Máquina', tipo: 'ref', ref: 'maquinas' },
    { nome: 'operador_id', rotulo: 'Operador', tipo: 'ref', ref: 'usuarios' },
    { nome: 'data', rotulo: 'Data', tipo: 'data' },
    { nome: 'turno', rotulo: 'Turno', tipo: 'opcao', opcoes: ['Manhã', 'Tarde', 'Noite'] },
    { nome: 'paginas', rotulo: 'Páginas', tipo: 'inteiro', obrigatorio: true },
    { nome: 'imagens', rotulo: 'Imagens', tipo: 'inteiro' },
    { nome: 'horas', rotulo: 'Horas trabalhadas', tipo: 'numero' },
    { nome: 'observacao', rotulo: 'Observação', tipo: 'texto', largura: 3 },
    { nome: 'motivo_edicao', rotulo: 'Motivo da edição', tipo: 'texto', largura: 3, ajuda: 'Obrigatório ao editar lançamento de outro dia ou de outra pessoa' },
  ],
  lista: {
    from: `from apontamentos t join contratos c on c.id = t.contrato_id left join projetos p on p.id = t.projeto_id left join maquinas m on m.id = t.maquina_id`,
    colunas: {
      data: { sql: 't.data', rotulo: 'Data', tipo: 'data' }, turno: { sql: 't.turno', rotulo: 'Turno' },
      projeto: { sql: `coalesce(p.nome || ' — ' || p.cidade, 'Histórico importado')`, rotulo: 'Projeto' }, contrato: { sql: 'c.numero', rotulo: 'Contrato' },
      maquina: { sql: 'm.codigo', rotulo: 'Máquina' }, operador: { sql: nomeUsuario('t.operador_id'), rotulo: 'Operador' },
      paginas: { sql: 't.paginas', rotulo: 'Páginas', tipo: 'numero' }, imagens: { sql: 't.imagens', rotulo: 'Imagens', tipo: 'numero' },
      horas: { sql: 't.horas', rotulo: 'Horas', tipo: 'numero' },
      produtividade: { sql: 'round(t.paginas / nullif(t.horas, 0))', rotulo: 'Páginas/hora', tipo: 'numero' },
    },
    busca: ['p.nome', 'p.cidade', 'c.numero', 'm.codigo'],
    filtros: {
      contrato_id: (p) => `t.contrato_id = ${p}::uuid`, projeto_id: (p) => `t.projeto_id = ${p}::uuid`, maquina_id: (p) => `t.maquina_id = ${p}::uuid`,
      operador_id: (p) => `t.operador_id = ${p}::uuid`, de: (p) => `t.data >= ${p}::date`, ate: (p) => `t.data <= ${p}::date`,
      meus: (p) => `(${p} <> 'sim' or t.operador_id = app.usuario_id())`,
    },
    ordemPadrao: 't.data desc, t.criado_em desc',
  },
  filtros: [
    { chave: 'projeto_id', rotulo: 'Projeto', tipo: 'selecao', ref: 'projetos' },
    { chave: 'contrato_id', rotulo: 'Contrato', tipo: 'selecao', ref: 'contratos' },
    { chave: 'maquina_id', rotulo: 'Máquina', tipo: 'selecao', ref: 'maquinas' },
    { chave: 'operador_id', rotulo: 'Operador', tipo: 'selecao', ref: 'usuarios' },
    { chave: 'de', rotulo: 'De', tipo: 'data' }, { chave: 'ate', rotulo: 'Até', tipo: 'data' },
  ],
});

registrar({
  nome: 'metas', tabela: 'metas', modulo: 'producao', singular: 'Meta', plural: 'Metas',
  rotulo: `t.alvo || ' ' || t.quantidade`,
  campos: [
    { nome: 'alvo', rotulo: 'Meta de', tipo: 'opcao', opcoes: ['contrato', 'maquina', 'operador'], obrigatorio: true },
    { nome: 'alvo_id', rotulo: 'Contrato/máquina/operador', tipo: 'texto', obrigatorio: true, oculto: true },
    { nome: 'periodo', rotulo: 'Período', tipo: 'opcao', opcoes: ['dia', 'semana', 'mês'], obrigatorio: true, padrao: 'dia' },
    { nome: 'quantidade', rotulo: 'Páginas', tipo: 'inteiro', obrigatorio: true },
  ],
  lista: {
    from: `from metas t`,
    colunas: {
      alvo: { sql: `initcap(t.alvo)`, rotulo: 'Meta de' },
      nome: { sql: `coalesce((select numero from contratos where id = t.alvo_id), (select codigo from maquinas where id = t.alvo_id), (select nome from usuarios_nomes where id = t.alvo_id))`, rotulo: 'Quem' },
      periodo: { sql: 't.periodo', rotulo: 'Período' }, quantidade: { sql: 't.quantidade', rotulo: 'Páginas', tipo: 'numero' },
    },
    busca: ['t.alvo'], ordemPadrao: 't.alvo, t.criado_em',
  },
});

registrar({
  nome: 'ocorrencias', tabela: 'ocorrencias', modulo: 'producao', singular: 'Ocorrência', plural: 'Ocorrências',
  rotulo: `t.tipo || ' — ' || left(t.descricao, 50)`,
  campos: [
    { nome: 'tipo', rotulo: 'Tipo', tipo: 'opcao', opcoes: ['Falta de energia', 'Falha de equipamento', 'Documento danificado', 'Falta de material', 'Ausência de operador', 'Outro'], obrigatorio: true },
    { nome: 'data', rotulo: 'Data e hora', tipo: 'datahora' },
    { nome: 'projeto_id', rotulo: 'Projeto afetado', tipo: 'ref', ref: 'projetos' },
    { nome: 'maquina_id', rotulo: 'Máquina afetada', tipo: 'ref', ref: 'maquinas' },
    { nome: 'tempo_perdido_min', rotulo: 'Tempo perdido (min)', tipo: 'inteiro' },
    { nome: 'descricao', rotulo: 'Descrição', tipo: 'texto_longo', obrigatorio: true, largura: 3 },
  ],
  lista: {
    from: 'from ocorrencias t left join projetos l on l.id = t.projeto_id left join maquinas m on m.id = t.maquina_id',
    colunas: {
      data: { sql: 't.data', rotulo: 'Data', tipo: 'datahora' }, tipo: { sql: 't.tipo', rotulo: 'Tipo' },
      descricao: { sql: 't.descricao', rotulo: 'Descrição' }, projeto: { sql: `l.nome || ' — ' || l.cidade`, rotulo: 'Projeto' },
      maquina: { sql: 'm.codigo', rotulo: 'Máquina' }, tempo: { sql: 't.tempo_perdido_min', rotulo: 'Tempo perdido (min)', tipo: 'numero' },
      usuario: { sql: nomeUsuario('t.usuario_id'), rotulo: 'Registrada por' },
    },
    busca: ['t.descricao', 't.tipo', 'l.nome', 'm.codigo'], ordemPadrao: 't.data desc',
  },
});

// ------------------------------------------------------------------ MEDIÇÕES E NOTAS (Módulos 8 e 9)
const STATUS_MEDICAO = ['Rascunho', 'Enviada para aprovação', 'Aprovada', 'Enviada ao fiscal', 'Aceita pelo fiscal', 'Contestada', 'Liberada para nota', 'Faturada', 'Paga', 'Cancelada'];
registrar({
  nome: 'medicoes', tabela: 'medicoes', modulo: 'medicoes', singular: 'Medição', plural: 'Medições', rota: '/medicoes', pai: 'contrato_id',
  rotulo: `t.codigo || ' — ' || (select numero from contratos c where c.id = t.contrato_id)`,
  filtroOpcoes: `t.status = 'Liberada para nota'`,
  campos: [
    { nome: 'contrato_id', rotulo: 'Contrato', tipo: 'ref', ref: 'contratos', obrigatorio: true, criarApenas: true, largura: 2 },
    { nome: 'periodo_inicio', rotulo: 'Período de', tipo: 'data', obrigatorio: true },
    { nome: 'periodo_fim', rotulo: 'Período até', tipo: 'data', obrigatorio: true },
    { nome: 'empenho_id', rotulo: 'Empenho', tipo: 'ref', ref: 'empenhos' },
    { nome: 'glosas', rotulo: 'Glosas/descontos', tipo: 'moeda', monetario: true },
    { nome: 'motivo_glosa', rotulo: 'Motivo da glosa', tipo: 'texto', largura: 2 },
  ],
  lista: {
    from: `from medicoes t join contratos c on c.id = t.contrato_id join clientes cl on cl.id = c.cliente_id`,
    colunas: {
      codigo: { sql: 't.codigo', rotulo: 'Código' }, contrato: { sql: 'c.numero', rotulo: 'Contrato' },
      cliente: { sql: 'coalesce(cl.nome_fantasia, cl.razao_social)', rotulo: 'Cliente' },
      periodo: { sql: `to_char(t.periodo_inicio, 'DD/MM/YY') || ' a ' || to_char(t.periodo_fim, 'DD/MM/YY')`, rotulo: 'Período' },
      paginas: { sql: 't.paginas', rotulo: 'Páginas', tipo: 'numero' },
      valor_bruto: { sql: 't.valor_bruto', rotulo: 'Bruto', tipo: 'moeda', monetario: true },
      retencoes: { sql: 't.retencoes + t.glosas', rotulo: 'Glosas + retenções', tipo: 'moeda', monetario: true },
      valor_liquido: { sql: 't.valor_liquido', rotulo: 'Líquido', tipo: 'moeda', monetario: true },
      status: { sql: 't.status', rotulo: 'Status', tipo: 'status' },
      aprovado_em: { sql: 't.aprovado_em', rotulo: 'Aprovada em', tipo: 'datahora' },
      nota: { sql: `(select numero from notas_fiscais n where n.medicao_id = t.id and n.status = 'Autorizada' limit 1)`, rotulo: 'Nota' },
      origem: { sql: 't.origem', rotulo: 'Origem' },
    },
    busca: ['t.codigo', 'c.numero', 'cl.razao_social'],
    filtros: {
      status: (p) => `t.status = ${p}`, contrato_id: (p) => `t.contrato_id = ${p}::uuid`,
      atalho: (p) => `case ${p} when 'aprovacao' then t.status = 'Enviada para aprovação' when 'fiscal' then t.status = 'Enviada ao fiscal'
                       when 'liberadas' then t.status = 'Liberada para nota' when 'faturadas' then t.status in ('Faturada', 'Paga') else true end`,
    },
    ordemPadrao: 't.periodo_fim desc, t.codigo desc',
  },
  filtros: [
    { chave: 'status', rotulo: 'Status', tipo: 'selecao', opcoes: ops(STATUS_MEDICAO) },
    { chave: 'contrato_id', rotulo: 'Contrato', tipo: 'selecao', ref: 'contratos' },
  ],
  extras: `(select row_to_json(s) from contratos_saldo s where s.id = x.contrato_id) as contrato_saldo,
    (select json_build_object('numero', c.numero, 'exige_aceite_fiscal', c.exige_aceite_fiscal, 'retencoes', c.retencoes, 'cliente', coalesce(cl.nome_fantasia, cl.razao_social))
       from contratos c join clientes cl on cl.id = c.cliente_id where c.id = x.contrato_id) as contrato,
    (select json_build_object('numero', e.numero, 'saldo', app.rs(e.valor - e.valor_utilizado)) from empenhos e where e.id = x.empenho_id) as empenho,
    (select json_agg(json_build_object('id', n.id, 'numero', n.numero, 'status', n.status)) from notas_fiscais n where n.medicao_id = x.id) as notas`,
});

registrar({
  nome: 'itens_medicao', tabela: 'itens_medicao', modulo: 'medicoes', singular: 'Item', plural: 'Itens da medição', pai: 'medicao_id', excluirFilho: true,
  rotulo: 't.descricao',
  campos: [
    { nome: 'medicao_id', rotulo: 'Medição', tipo: 'ref', ref: 'medicoes', obrigatorio: true, criarApenas: true },
    { nome: 'tipo', rotulo: 'Tipo', tipo: 'opcao', opcoes: ['paginas', 'excedente', 'servico'], obrigatorio: true, padrao: 'servico' },
    { nome: 'projeto_id', rotulo: 'Projeto', tipo: 'ref', ref: 'projetos' },
    { nome: 'descricao', rotulo: 'Descrição', tipo: 'texto', obrigatorio: true, largura: 2 },
    { nome: 'unidade', rotulo: 'Unidade', tipo: 'texto', padrao: 'página' },
    { nome: 'quantidade', rotulo: 'Quantidade', tipo: 'numero', obrigatorio: true },
    { nome: 'valor_unitario', rotulo: 'Valor unitário', tipo: 'moeda', obrigatorio: true, monetario: true },
  ],
  lista: {
    from: 'from itens_medicao t left join projetos l on l.id = t.projeto_id',
    colunas: {
      descricao: { sql: 't.descricao', rotulo: 'Descrição' }, projeto: { sql: `l.nome || ' — ' || l.cidade`, rotulo: 'Projeto' },
      unidade: { sql: 't.unidade', rotulo: 'Unidade' }, quantidade: { sql: 't.quantidade', rotulo: 'Quantidade', tipo: 'numero' },
      valor_unitario: { sql: 't.valor_unitario', rotulo: 'Valor unitário', tipo: 'moeda', monetario: true },
      total: { sql: 't.total', rotulo: 'Total', tipo: 'moeda', monetario: true },
    },
    busca: ['t.descricao', 'l.nome'], ordemPadrao: `array_position(array['paginas','excedente','servico'], t.tipo), l.codigo`,
  },
});

const STATUS_NOTA = ['Rascunho', 'Enviada à prefeitura', 'Autorizada', 'Rejeitada', 'Cancelada', 'Substituída'];
registrar({
  nome: 'notas', tabela: 'notas_fiscais', modulo: 'notas', singular: 'Nota fiscal', plural: 'Notas fiscais', rota: '/notas',
  rotulo: `coalesce('NF ' || t.numero, 'Rascunho') || ' — ' || (select coalesce(nome_fantasia, razao_social) from clientes c where c.id = t.cliente_id)`,
  campos: [
    { nome: 'medicao_id', rotulo: 'Medição', tipo: 'ref', ref: 'medicoes', criarApenas: true, largura: 2, ajuda: 'Medições liberadas para nota' },
    { nome: 'cliente_id', rotulo: 'Tomador (cliente)', tipo: 'ref', ref: 'clientes', obrigatorio: true },
    { nome: 'contrato_id', rotulo: 'Contrato', tipo: 'ref', ref: 'contratos' },
    { nome: 'empenho_id', rotulo: 'Empenho', tipo: 'ref', ref: 'empenhos' },
    { nome: 'codigo_servico', rotulo: 'Código de serviço', tipo: 'texto' },
    { nome: 'descricao', rotulo: 'Descrição do serviço', tipo: 'texto_longo', obrigatorio: true, largura: 3 },
    { nome: 'valor_bruto', rotulo: 'Valor', tipo: 'moeda', obrigatorio: true, monetario: true },
    { nome: 'deducoes', rotulo: 'Deduções', tipo: 'moeda', monetario: true, padrao: 0 },
    { nome: 'valor_retencoes', rotulo: 'Retenções', tipo: 'moeda', monetario: true, padrao: 0 },
    { nome: 'retencoes', rotulo: 'Detalhe das retenções', tipo: 'json', oculto: true },
    { nome: 'iss_retido', rotulo: 'ISS retido', tipo: 'booleano' },
    { nome: 'vencimento', rotulo: 'Vencimento', tipo: 'data' },
    { nome: 'numero', rotulo: 'Número da nota', tipo: 'texto', ajuda: 'Para nota emitida fora do sistema' },
    { nome: 'serie', rotulo: 'Série', tipo: 'texto' },
    { nome: 'data_emissao', rotulo: 'Data de emissão', tipo: 'data' },
  ],
  lista: {
    from: `from notas_fiscais t join clientes cl on cl.id = t.cliente_id left join contratos c on c.id = t.contrato_id left join medicoes m on m.id = t.medicao_id
      left join lateral (select string_agg(distinct cr.status, ', ') st from contas_receber cr where cr.nota_id = t.id) pg on true`,
    colunas: {
      numero: { sql: 't.numero', rotulo: 'Número' }, serie: { sql: 't.serie', rotulo: 'Série' },
      data_emissao: { sql: 't.data_emissao', rotulo: 'Emissão', tipo: 'data' },
      cliente: { sql: 'coalesce(cl.nome_fantasia, cl.razao_social)', rotulo: 'Cliente' }, contrato: { sql: 'c.numero', rotulo: 'Contrato' },
      medicao: { sql: 'm.codigo', rotulo: 'Medição' },
      valor_bruto: { sql: 't.valor_bruto', rotulo: 'Bruto', tipo: 'moeda', monetario: true },
      valor_retencoes: { sql: 't.valor_retencoes', rotulo: 'Retenções', tipo: 'moeda', monetario: true },
      valor_liquido: { sql: 't.valor_liquido', rotulo: 'Líquido', tipo: 'moeda', monetario: true },
      status: { sql: 't.status', rotulo: 'Status', tipo: 'status' }, vencimento: { sql: 't.vencimento', rotulo: 'Vencimento', tipo: 'data' },
      pagamento: { sql: 'pg.st', rotulo: 'Pagamento', tipo: 'status' },
    },
    busca: ['t.numero', 'cl.razao_social', 'c.numero', 'm.codigo', 't.descricao'],
    filtros: { status: (p) => `t.status = ${p}`, cliente_id: (p) => `t.cliente_id = ${p}::uuid`, contrato_id: (p) => `t.contrato_id = ${p}::uuid` },
    ordemPadrao: 't.data_emissao desc nulls first, t.criado_em desc',
  },
  filtros: [
    { chave: 'status', rotulo: 'Status', tipo: 'selecao', opcoes: ops(STATUS_NOTA) },
    { chave: 'cliente_id', rotulo: 'Cliente', tipo: 'selecao', ref: 'clientes' },
  ],
  extras: `(select codigo from medicoes m where m.id = x.medicao_id) as medicao_codigo,
    (select json_agg(json_build_object('id', cr.id, 'status', cr.status, 'valor_liquido', cr.valor_liquido, 'recebido', cr.recebido, 'vencimento', cr.vencimento)) from contas_receber cr where cr.nota_id = x.id) as contas`,
});

// ------------------------------------------------------------------ FINANCEIRO (Módulo 11)
registrar({
  nome: 'categorias', tabela: 'categorias_financeiras', modulo: 'pagar', singular: 'Categoria', plural: 'Categorias',
  rotulo: `t.nome`,
  campos: [
    { nome: 'nome', rotulo: 'Nome', tipo: 'texto', obrigatorio: true, largura: 2 },
    { nome: 'tipo', rotulo: 'Tipo', tipo: 'opcao', opcoes: ['receita', 'despesa'], obrigatorio: true },
    { nome: 'grupo_dre', rotulo: 'Grupo no DRE', tipo: 'opcao', opcoes: ['Receita bruta', 'Impostos sobre receita', 'Custos diretos', 'Despesas administrativas', 'Despesas comerciais', 'Resultado financeiro'], obrigatorio: true },
  ],
  lista: {
    from: 'from categorias_financeiras t',
    colunas: { nome: { sql: 't.nome', rotulo: 'Nome' }, tipo: { sql: 'initcap(t.tipo)', rotulo: 'Tipo' }, grupo_dre: { sql: 't.grupo_dre', rotulo: 'Grupo DRE' } },
    busca: ['t.nome'], ordemPadrao: 't.tipo desc, t.grupo_dre, t.nome',
  },
});

registrar({
  nome: 'centros_custo', tabela: 'centros_custo', modulo: 'pagar', singular: 'Centro de custo', plural: 'Centros de custo',
  rotulo: `t.nome`,
  campos: [
    { nome: 'nome', rotulo: 'Nome', tipo: 'texto', obrigatorio: true, largura: 2 },
    { nome: 'contrato_id', rotulo: 'Contrato', tipo: 'ref', ref: 'contratos' },
  ],
  lista: {
    from: 'from centros_custo t left join contratos c on c.id = t.contrato_id',
    colunas: { nome: { sql: 't.nome', rotulo: 'Nome' }, contrato: { sql: 'c.numero', rotulo: 'Contrato' } },
    busca: ['t.nome', 'c.numero'], ordemPadrao: 't.contrato_id nulls first, t.nome',
  },
});

registrar({
  nome: 'fornecedores', tabela: 'fornecedores', modulo: 'pagar', singular: 'Fornecedor', plural: 'Fornecedores',
  rotulo: `t.razao_social`,
  campos: [
    { nome: 'razao_social', rotulo: 'Razão social / nome', tipo: 'texto', obrigatorio: true, largura: 2 },
    { nome: 'cnpj_cpf', rotulo: 'CNPJ/CPF', tipo: 'cnpj_cpf' },
    { nome: 'contato', rotulo: 'Contato', tipo: 'texto' },
    { nome: 'telefone', rotulo: 'Telefone', tipo: 'telefone' },
    { nome: 'email', rotulo: 'E-mail', tipo: 'email' },
    { nome: 'pix', rotulo: 'Chave Pix', tipo: 'texto' },
    { nome: 'banco', rotulo: 'Banco', tipo: 'texto' },
    { nome: 'agencia', rotulo: 'Agência', tipo: 'texto' },
    { nome: 'conta', rotulo: 'Conta', tipo: 'texto' },
    { nome: 'categoria_padrao_id', rotulo: 'Categoria padrão', tipo: 'ref', ref: 'categorias' },
  ],
  lista: {
    from: 'from fornecedores t',
    colunas: {
      razao_social: { sql: 't.razao_social', rotulo: 'Nome' }, cnpj_cpf: { sql: 't.cnpj_cpf', rotulo: 'CNPJ/CPF' },
      contato: { sql: 't.contato', rotulo: 'Contato' }, telefone: { sql: 't.telefone', rotulo: 'Telefone' },
      email: { sql: 't.email', rotulo: 'E-mail' },
      categoria: { sql: '(select nome from categorias_financeiras c where c.id = t.categoria_padrao_id)', rotulo: 'Categoria padrão' },
    },
    busca: ['t.razao_social', 't.cnpj_cpf', 't.contato'], ordemPadrao: 't.razao_social',
  },
});

registrar({
  nome: 'contas_bancarias', tabela: 'contas_bancarias', modulo: 'bancos', singular: 'Conta bancária', plural: 'Contas bancárias',
  rotulo: `t.banco || coalesce(' ' || t.agencia || '/' || t.conta, '') || coalesce(' — ' || t.descricao, '')`,
  campos: [
    { nome: 'banco', rotulo: 'Banco', tipo: 'texto', obrigatorio: true },
    { nome: 'agencia', rotulo: 'Agência', tipo: 'texto' },
    { nome: 'conta', rotulo: 'Conta', tipo: 'texto' },
    { nome: 'descricao', rotulo: 'Descrição', tipo: 'texto' },
    { nome: 'saldo_inicial', rotulo: 'Saldo inicial', tipo: 'moeda', monetario: true, padrao: 0 },
    { nome: 'data_saldo_inicial', rotulo: 'Data do saldo inicial', tipo: 'data', obrigatorio: true },
  ],
  lista: {
    from: 'from contas_bancarias t join contas_bancarias_saldo s on s.id = t.id',
    colunas: {
      banco: { sql: 't.banco', rotulo: 'Banco' }, agencia: { sql: 't.agencia', rotulo: 'Agência' }, conta: { sql: 't.conta', rotulo: 'Conta' },
      descricao: { sql: 't.descricao', rotulo: 'Descrição' }, saldo: { sql: 's.saldo', rotulo: 'Saldo atual', tipo: 'moeda', monetario: true },
      pendentes: { sql: '(select count(*)::int from extrato_linhas e where e.conta_bancaria_id = t.id and e.movimento_id is null and not e.arquivado)', rotulo: 'Extrato a conciliar', tipo: 'numero' },
    },
    busca: ['t.banco', 't.descricao'], ordemPadrao: 't.banco',
  },
});

const STATUS_RECEBER = ['Aberta', 'Paga parcial', 'Paga', 'Cancelada', 'Renegociada'];
registrar({
  nome: 'receber', tabela: 'contas_receber', modulo: 'receber', singular: 'Conta a receber', plural: 'Contas a receber', rota: '/receber',
  rotulo: `t.descricao`,
  campos: [
    { nome: 'cliente_id', rotulo: 'Cliente', tipo: 'ref', ref: 'clientes', obrigatorio: true, largura: 2 },
    { nome: 'contrato_id', rotulo: 'Contrato', tipo: 'ref', ref: 'contratos' },
    { nome: 'categoria_id', rotulo: 'Categoria', tipo: 'ref', ref: 'categorias' },
    { nome: 'descricao', rotulo: 'Descrição', tipo: 'texto', obrigatorio: true, largura: 3 },
    { nome: 'emissao', rotulo: 'Emissão', tipo: 'data' },
    { nome: 'vencimento', rotulo: 'Vencimento', tipo: 'data', obrigatorio: true },
    { nome: 'valor', rotulo: 'Valor', tipo: 'moeda', obrigatorio: true, monetario: true },
    { nome: 'retencoes', rotulo: 'Retenções', tipo: 'moeda', monetario: true, padrao: 0 },
    { nome: 'valor_liquido', rotulo: 'Valor líquido', tipo: 'moeda', monetario: true, ajuda: 'Valor – retenções (calculado se vazio)' },
  ],
  antesSalvar: (_c, d) => {
    if (d.valor != null && d.valor_liquido == null) d.valor_liquido = Number(d.valor) - Number(d.retencoes ?? 0);
  },
  lista: {
    from: 'from contas_receber t join clientes cl on cl.id = t.cliente_id left join contratos c on c.id = t.contrato_id left join notas_fiscais n on n.id = t.nota_id',
    colunas: {
      vencimento: { sql: 't.vencimento', rotulo: 'Vencimento', tipo: 'data' },
      cliente: { sql: 'coalesce(cl.nome_fantasia, cl.razao_social)', rotulo: 'Cliente' },
      descricao: { sql: 't.descricao', rotulo: 'Descrição' }, contrato: { sql: 'c.numero', rotulo: 'Contrato' }, nota: { sql: 'n.numero', rotulo: 'Nota' },
      valor_liquido: { sql: 't.valor_liquido', rotulo: 'Valor líquido', tipo: 'moeda', monetario: true },
      recebido: { sql: 't.recebido', rotulo: 'Recebido', tipo: 'moeda', monetario: true },
      aberto: { sql: `case when t.status in ('Aberta','Paga parcial') then t.valor_liquido - t.recebido end`, rotulo: 'Em aberto', tipo: 'moeda', monetario: true },
      dias_atraso: { sql: `case when t.status in ('Aberta','Paga parcial') and t.vencimento < current_date then current_date - t.vencimento end`, rotulo: 'Dias de atraso', tipo: 'numero' },
      status: { sql: `case when t.status in ('Aberta','Paga parcial') and t.vencimento < current_date then 'Atrasada' else t.status end`, rotulo: 'Status', tipo: 'status' },
    },
    busca: ['t.descricao', 'cl.razao_social', 'n.numero', 'c.numero'],
    filtros: {
      status: (p) => `case when ${p} = 'Atrasada' then t.status in ('Aberta','Paga parcial') and t.vencimento < current_date else t.status = ${p} end`,
      cliente_id: (p) => `t.cliente_id = ${p}::uuid`, de: (p) => `t.vencimento >= ${p}::date`, ate: (p) => `t.vencimento <= ${p}::date`,
      contrato_id: (p) => `t.contrato_id = ${p}::uuid`,
    },
    ordemPadrao: `t.status in ('Paga','Cancelada','Renegociada'), t.vencimento`,
  },
  filtros: [
    { chave: 'status', rotulo: 'Status', tipo: 'selecao', opcoes: ops([...STATUS_RECEBER, 'Atrasada']) },
    { chave: 'cliente_id', rotulo: 'Cliente', tipo: 'selecao', ref: 'clientes' },
    { chave: 'de', rotulo: 'Vence de', tipo: 'data' }, { chave: 'ate', rotulo: 'Vence até', tipo: 'data' },
  ],
  extras: `(select numero from notas_fiscais n where n.id = x.nota_id) as nota_numero,
    (select json_agg(json_build_object('id', m.id, 'data', m.data, 'valor', m.valor, 'juros', m.juros, 'multa', m.multa, 'desconto', m.desconto, 'conta', b.banco) order by m.data)
       from movimentos_bancarios m join contas_bancarias b on b.id = m.conta_bancaria_id where m.conta_receber_id = x.id and not m.arquivado) as baixas`,
});

registrar({
  nome: 'pagar', tabela: 'contas_pagar', modulo: 'pagar', singular: 'Conta a pagar', plural: 'Contas a pagar', rota: '/pagar',
  rotulo: `t.descricao`,
  campos: [
    { nome: 'fornecedor_id', rotulo: 'Fornecedor', tipo: 'ref', ref: 'fornecedores', obrigatorio: true, largura: 2 },
    { nome: 'categoria_id', rotulo: 'Categoria', tipo: 'ref', ref: 'categorias', obrigatorio: true },
    { nome: 'centro_custo_id', rotulo: 'Centro de custo', tipo: 'ref', ref: 'centros_custo' },
    { nome: 'descricao', rotulo: 'Descrição', tipo: 'texto', obrigatorio: true, largura: 2 },
    { nome: 'documento', rotulo: 'Documento', tipo: 'texto' },
    { nome: 'emissao', rotulo: 'Emissão (competência)', tipo: 'data' },
    { nome: 'vencimento', rotulo: 'Vencimento', tipo: 'data', obrigatorio: true },
    { nome: 'valor', rotulo: 'Valor', tipo: 'moeda', obrigatorio: true, monetario: true },
    { nome: 'forma_pagamento', rotulo: 'Forma de pagamento', tipo: 'opcao', opcoes: ['Boleto', 'Pix', 'Transferência', 'Cartão', 'Dinheiro'] },
    { nome: 'recorrencia', rotulo: 'Recorrência', tipo: 'opcao', opcoes: ['Única', 'Mensal'], padrao: 'Única', criarApenas: true },
    { nome: 'parcelas', rotulo: 'Número de meses', tipo: 'inteiro', criarApenas: true, visivelSe: { campo: 'recorrencia', valores: ['Mensal'] } },
    { nome: 'agendada_para', rotulo: 'Agendar pagamento para', tipo: 'data' },
  ],
  lista: {
    from: 'from contas_pagar t join fornecedores f on f.id = t.fornecedor_id join categorias_financeiras cat on cat.id = t.categoria_id left join centros_custo cc on cc.id = t.centro_custo_id',
    colunas: {
      vencimento: { sql: 't.vencimento', rotulo: 'Vencimento', tipo: 'data' }, fornecedor: { sql: 'f.razao_social', rotulo: 'Fornecedor' },
      descricao: { sql: `t.descricao || coalesce(' (' || t.parcela_numero || '/' || t.parcelas || ')', '')`, rotulo: 'Descrição' },
      categoria: { sql: 'cat.nome', rotulo: 'Categoria' }, centro_custo: { sql: 'cc.nome', rotulo: 'Centro de custo' },
      valor: { sql: 't.valor', rotulo: 'Valor', tipo: 'moeda', monetario: true },
      pago: { sql: 't.pago', rotulo: 'Pago', tipo: 'moeda', monetario: true },
      aprovacao: { sql: `case when t.aprovado_em is null then 'Aguardando aprovação' else 'Aprovada' end`, rotulo: 'Aprovação', tipo: 'status' },
      status: { sql: `case when t.status = 'Aberta' and t.vencimento < current_date then 'Atrasada' when t.status = 'Aberta' and t.vencimento = current_date then 'Vence hoje' else t.status end`, rotulo: 'Status', tipo: 'status' },
    },
    busca: ['t.descricao', 'f.razao_social', 't.documento'],
    filtros: {
      status: (p) => `case when ${p} = 'Atrasada' then t.status = 'Aberta' and t.vencimento < current_date else t.status = ${p} end`,
      fornecedor_id: (p) => `t.fornecedor_id = ${p}::uuid`, categoria_id: (p) => `t.categoria_id = ${p}::uuid`,
      de: (p) => `t.vencimento >= ${p}::date`, ate: (p) => `t.vencimento <= ${p}::date`,
      aprovacao: (p) => `(t.aprovado_em is null) = (${p} = 'pendente')`,
    },
    ordemPadrao: `t.status <> 'Aberta', t.vencimento`,
  },
  filtros: [
    { chave: 'status', rotulo: 'Status', tipo: 'selecao', opcoes: ops(['Aberta', 'Atrasada', 'Paga', 'Cancelada']) },
    { chave: 'fornecedor_id', rotulo: 'Fornecedor', tipo: 'selecao', ref: 'fornecedores' },
    { chave: 'categoria_id', rotulo: 'Categoria', tipo: 'selecao', ref: 'categorias' },
    { chave: 'aprovacao', rotulo: 'Aprovação', tipo: 'selecao', opcoes: [{ valor: 'pendente', rotulo: 'Aguardando' }, { valor: 'ok', rotulo: 'Aprovadas' }] },
    { chave: 'de', rotulo: 'Vence de', tipo: 'data' }, { chave: 'ate', rotulo: 'Vence até', tipo: 'data' },
  ],
  extras: `(select json_agg(json_build_object('id', r.id, 'centro', cc.nome, 'percentual', r.percentual)) from rateios r join centros_custo cc on cc.id = r.centro_custo_id where r.conta_pagar_id = x.id and not r.arquivado) as rateios,
    (select nome from usuarios_nomes n where n.id = x.aprovado_por) as aprovado_por_nome`,
});

registrar({
  nome: 'movimentos', tabela: 'movimentos_bancarios', modulo: 'bancos', singular: 'Movimento', plural: 'Movimentos bancários',
  rotulo: `to_char(t.data, 'DD/MM/YYYY') || ' ' || coalesce(t.descricao, t.tipo)`,
  campos: [
    { nome: 'conta_bancaria_id', rotulo: 'Conta bancária', tipo: 'ref', ref: 'contas_bancarias', obrigatorio: true, largura: 2 },
    { nome: 'data', rotulo: 'Data', tipo: 'data', obrigatorio: true },
    { nome: 'tipo', rotulo: 'Tipo', tipo: 'opcao', opcoes: ['Recebimento', 'Pagamento', 'Transferência', 'Juros recebidos', 'Juros pagos', 'Tarifa', 'Ajuste'], obrigatorio: true },
    { nome: 'valor', rotulo: 'Valor (negativo = saída)', tipo: 'moeda', obrigatorio: true, monetario: true },
    { nome: 'descricao', rotulo: 'Descrição', tipo: 'texto', largura: 3 },
  ],
  lista: {
    from: 'from movimentos_bancarios t join contas_bancarias b on b.id = t.conta_bancaria_id',
    colunas: {
      data: { sql: 't.data', rotulo: 'Data', tipo: 'data' }, conta: { sql: 'b.banco', rotulo: 'Conta' },
      tipo: { sql: 't.tipo', rotulo: 'Tipo' }, descricao: { sql: 't.descricao', rotulo: 'Descrição' },
      valor: { sql: 't.valor', rotulo: 'Valor', tipo: 'moeda', monetario: true },
      conciliado: { sql: 't.conciliado', rotulo: 'Conciliado', tipo: 'booleano' },
    },
    busca: ['t.descricao'], ordemPadrao: 't.data desc, t.criado_em desc',
    filtros: { conta_bancaria_id: (p) => `t.conta_bancaria_id = ${p}::uuid`, de: (p) => `t.data >= ${p}::date`, ate: (p) => `t.data <= ${p}::date` },
  },
  filtros: [
    { chave: 'conta_bancaria_id', rotulo: 'Conta', tipo: 'selecao', ref: 'contas_bancarias' },
    { chave: 'de', rotulo: 'De', tipo: 'data' }, { chave: 'ate', rotulo: 'Até', tipo: 'data' },
  ],
});

registrar({
  nome: 'regua', tabela: 'regua_cobranca', modulo: 'receber', singular: 'Etapa da régua', plural: 'Régua de cobrança',
  rotulo: `t.dias_relativos || ' dias — ' || t.canal`,
  campos: [
    { nome: 'dias_relativos', rotulo: 'Dias em relação ao vencimento', tipo: 'inteiro', obrigatorio: true, ajuda: 'Negativo = antes; 0 = no dia; positivo = depois' },
    { nome: 'canal', rotulo: 'Canal', tipo: 'opcao', opcoes: ['E-mail', 'WhatsApp', 'Aviso interno'], obrigatorio: true },
    { nome: 'ativo', rotulo: 'Ativa', tipo: 'booleano', padrao: true },
    { nome: 'modelo_mensagem', rotulo: 'Mensagem', tipo: 'texto_longo', obrigatorio: true, largura: 3, ajuda: 'Variáveis: {{cliente}}, {{vencimento}}' },
  ],
  lista: {
    from: 'from regua_cobranca t',
    colunas: {
      dias: { sql: 't.dias_relativos', rotulo: 'Dias', tipo: 'numero' }, canal: { sql: 't.canal', rotulo: 'Canal' },
      mensagem: { sql: 't.modelo_mensagem', rotulo: 'Mensagem' }, ativo: { sql: 't.ativo', rotulo: 'Ativa', tipo: 'booleano' },
    },
    busca: ['t.modelo_mensagem'], ordemPadrao: 't.dias_relativos',
  },
});

// ------------------------------------------------------------------ RENOVAÇÕES (Módulo 10)
registrar({
  nome: 'renovacoes', tabela: 'renovacoes', modulo: 'renovacoes', singular: 'Renovação', plural: 'Renovações', rota: '/renovacoes',
  rotulo: `'Renovação ' || (select numero from contratos c where c.id = t.contrato_id)`,
  campos: [
    { nome: 'contrato_id', rotulo: 'Contrato', tipo: 'ref', ref: 'contratos', obrigatorio: true, criarApenas: true },
    { nome: 'motivo', rotulo: 'Motivo', tipo: 'opcao', opcoes: ['Saldo esgotado', 'Vigência'], obrigatorio: true },
    { nome: 'responsavel_id', rotulo: 'Responsável', tipo: 'ref', ref: 'usuarios' },
  ],
  lista: {
    from: `from renovacoes t join contratos c on c.id = t.contrato_id join clientes cl on cl.id = c.cliente_id left join propostas p on p.id = t.proposta_id`,
    colunas: {
      contrato: { sql: 'c.numero', rotulo: 'Contrato' }, cliente: { sql: 'coalesce(cl.nome_fantasia, cl.razao_social)', rotulo: 'Cliente' },
      motivo: { sql: 't.motivo', rotulo: 'Motivo' }, data_gatilho: { sql: 't.data_gatilho', rotulo: 'Gatilho em', tipo: 'data' },
      proposta: { sql: 'p.codigo', rotulo: 'Proposta' },
      valor: { sql: 'p.valor_total', rotulo: 'Valor proposto', tipo: 'moeda', monetario: true },
      responsavel: { sql: nomeUsuario('t.responsavel_id'), rotulo: 'Responsável' },
      status: { sql: 't.status', rotulo: 'Status', tipo: 'status' },
    },
    busca: ['c.numero', 'cl.razao_social', 'p.codigo'],
    filtros: { status: (p) => `t.status = ${p}`, motivo: (p) => `t.motivo = ${p}` },
    ordemPadrao: `t.status not in ('Pendente', 'Proposta enviada'), t.data_gatilho desc`,
  },
  filtros: [
    { chave: 'status', rotulo: 'Status', tipo: 'selecao', opcoes: ops(['Pendente', 'Proposta enviada', 'Aprovada', 'Recusada', 'Nova licitação']) },
    { chave: 'motivo', rotulo: 'Motivo', tipo: 'selecao', opcoes: ops(['Saldo esgotado', 'Vigência']) },
  ],
  extras: `(select row_to_json(s) from contratos_saldo s where s.id = x.contrato_id) as contrato_saldo,
    (select json_build_object('id', p.id, 'codigo', p.codigo, 'status', p.status, 'valor_total', app.rs(p.valor_total)) from propostas p where p.id = x.proposta_id) as proposta`,
});

// ------------------------------------------------------------------ COMERCIAL (Módulo 3)
const ETAPAS_FUNIL = ['Prospecção', 'Qualificação', 'Proposta/Licitação', 'Negociação', 'Ganho', 'Perdido'];
registrar({
  nome: 'oportunidades', tabela: 'oportunidades', modulo: 'funil', singular: 'Oportunidade', plural: 'Oportunidades',
  rotulo: `t.titulo`,
  campos: [
    { nome: 'cliente_id', rotulo: 'Cliente', tipo: 'ref', ref: 'clientes', obrigatorio: true, largura: 2 },
    { nome: 'titulo', rotulo: 'Título', tipo: 'texto', obrigatorio: true, largura: 3 },
    { nome: 'etapa_funil', rotulo: 'Etapa', tipo: 'opcao', opcoes: ETAPAS_FUNIL, obrigatorio: true, padrao: 'Prospecção' },
    { nome: 'valor_estimado', rotulo: 'Valor estimado', tipo: 'moeda', monetario: true },
    { nome: 'paginas_estimadas', rotulo: 'Páginas estimadas', tipo: 'inteiro' },
    { nome: 'responsavel_id', rotulo: 'Responsável', tipo: 'ref', ref: 'usuarios' },
    { nome: 'proximo_passo', rotulo: 'Próximo passo', tipo: 'texto', largura: 2 },
    { nome: 'data_proximo_passo', rotulo: 'Data do próximo passo', tipo: 'data' },
    { nome: 'motivo_perda', rotulo: 'Motivo da perda', tipo: 'opcao', opcoes: ['Preço', 'Prazo', 'Documentação', 'Concorrente', 'Desistência', 'Outro'], visivelSe: { campo: 'etapa_funil', valores: ['Perdido'] } },
  ],
  lista: {
    from: 'from oportunidades t join clientes cl on cl.id = t.cliente_id',
    colunas: {
      titulo: { sql: 't.titulo', rotulo: 'Título' }, cliente: { sql: 'coalesce(cl.nome_fantasia, cl.razao_social)', rotulo: 'Cliente' },
      etapa_funil: { sql: 't.etapa_funil', rotulo: 'Etapa', tipo: 'status' },
      valor_estimado: { sql: 't.valor_estimado', rotulo: 'Valor estimado', tipo: 'moeda', monetario: true },
      paginas_estimadas: { sql: 't.paginas_estimadas', rotulo: 'Páginas', tipo: 'numero' },
      responsavel: { sql: nomeUsuario('t.responsavel_id'), rotulo: 'Responsável' },
      proximo_passo: { sql: 't.proximo_passo', rotulo: 'Próximo passo' },
      data_proximo_passo: { sql: 't.data_proximo_passo', rotulo: 'Data', tipo: 'data' },
    },
    busca: ['t.titulo', 'cl.razao_social'],
    filtros: { etapa: (p) => `t.etapa_funil = ${p}`, responsavel_id: (p) => `t.responsavel_id = ${p}::uuid`, cliente_id: (p) => `t.cliente_id = ${p}::uuid` },
    ordemPadrao: 't.ordem, t.criado_em desc',
  },
  filtros: [
    { chave: 'etapa', rotulo: 'Etapa', tipo: 'selecao', opcoes: ops(ETAPAS_FUNIL) },
    { chave: 'responsavel_id', rotulo: 'Responsável', tipo: 'selecao', ref: 'usuarios' },
  ],
});

const STATUS_PROPOSTA = ['Rascunho', 'Aguardando aprovação', 'Enviada', 'Aprovada', 'Recusada', 'Expirada'];
registrar({
  nome: 'propostas', tabela: 'propostas', modulo: 'propostas', singular: 'Proposta', plural: 'Propostas', rota: '/propostas', pai: 'cliente_id',
  rotulo: `t.codigo || ' — ' || (select coalesce(nome_fantasia, razao_social) from clientes c where c.id = t.cliente_id)`,
  campos: [
    { nome: 'cliente_id', rotulo: 'Cliente', tipo: 'ref', ref: 'clientes', obrigatorio: true, largura: 2 },
    { nome: 'contato_id', rotulo: 'A/C (contato)', tipo: 'ref', ref: 'contatos' },
    { nome: 'oportunidade_id', rotulo: 'Oportunidade', tipo: 'ref', ref: 'oportunidades' },
    { nome: 'licitacao_id', rotulo: 'Licitação', tipo: 'ref', ref: 'licitacoes' },
    { nome: 'data', rotulo: 'Data', tipo: 'data' },
    { nome: 'validade', rotulo: 'Validade', tipo: 'data', obrigatorio: true },
    { nome: 'responsavel_id', rotulo: 'Responsável', tipo: 'ref', ref: 'usuarios' },
    { nome: 'condicoes_pagamento', rotulo: 'Condições de pagamento', tipo: 'texto', largura: 2 },
    { nome: 'prazo_execucao', rotulo: 'Prazo de execução', tipo: 'texto' },
    { nome: 'observacoes', rotulo: 'Observações', tipo: 'texto_longo', largura: 3 },
  ],
  lista: {
    from: 'from propostas t join clientes cl on cl.id = t.cliente_id',
    colunas: {
      codigo: { sql: 't.codigo', rotulo: 'Código' }, cliente: { sql: 'coalesce(cl.nome_fantasia, cl.razao_social)', rotulo: 'Cliente' },
      data: { sql: 't.data', rotulo: 'Data', tipo: 'data' }, validade: { sql: 't.validade', rotulo: 'Validade', tipo: 'data' },
      valor_total: { sql: 't.valor_total', rotulo: 'Valor', tipo: 'moeda', monetario: true },
      tipo: { sql: `case when t.renovacao_contrato_id is not null then 'Renovação' when t.licitacao_id is not null then 'Licitação' else 'Venda direta' end`, rotulo: 'Origem' },
      responsavel: { sql: nomeUsuario('t.responsavel_id'), rotulo: 'Responsável' },
      status: { sql: `case when t.status in ('Rascunho','Enviada') and t.validade < current_date then 'Expirada' else t.status end`, rotulo: 'Status', tipo: 'status' },
    },
    busca: ['t.codigo', 'cl.razao_social', 't.observacoes'],
    filtros: { status: (p) => `t.status = ${p}`, cliente_id: (p) => `t.cliente_id = ${p}::uuid` },
    ordemPadrao: 't.data desc, t.codigo desc',
  },
  filtros: [
    { chave: 'status', rotulo: 'Status', tipo: 'selecao', opcoes: ops(STATUS_PROPOSTA) },
    { chave: 'cliente_id', rotulo: 'Cliente', tipo: 'selecao', ref: 'clientes' },
  ],
  extras: `(select max(desconto) from itens_proposta i where i.proposta_id = x.id and not i.arquivado) as maior_desconto,
    (select nome from usuarios_nomes n where n.id = x.desconto_aprovado_por) as desconto_aprovado_por_nome,
    (select numero from contratos c where c.id = x.renovacao_contrato_id) as renovacao_contrato_numero,
    (select json_agg(json_build_object('id', c.id, 'numero', c.numero)) from contratos c where c.proposta_id = x.id) as contratos_gerados`,
});

registrar({
  nome: 'itens_proposta', tabela: 'itens_proposta', modulo: 'propostas', singular: 'Item', plural: 'Itens da proposta', pai: 'proposta_id', excluirFilho: true,
  rotulo: 't.servico',
  campos: [
    { nome: 'proposta_id', rotulo: 'Proposta', tipo: 'ref', ref: 'propostas', obrigatorio: true, criarApenas: true },
    { nome: 'servico', rotulo: 'Serviço', tipo: 'texto', obrigatorio: true, largura: 2 },
    { nome: 'unidade', rotulo: 'Unidade', tipo: 'opcao', opcoes: ['página', 'unidade', 'hora', 'mês', 'caixa'], padrao: 'página' },
    { nome: 'quantidade', rotulo: 'Quantidade', tipo: 'numero', obrigatorio: true },
    { nome: 'valor_unitario', rotulo: 'Valor unitário', tipo: 'moeda', obrigatorio: true, monetario: true },
    { nome: 'desconto', rotulo: 'Desconto (%)', tipo: 'percentual', padrao: 0 },
  ],
  lista: {
    from: 'from itens_proposta t',
    colunas: {
      servico: { sql: 't.servico', rotulo: 'Serviço' }, unidade: { sql: 't.unidade', rotulo: 'Unidade' },
      quantidade: { sql: 't.quantidade', rotulo: 'Quantidade', tipo: 'numero' },
      valor_unitario: { sql: 't.valor_unitario', rotulo: 'Valor unitário', tipo: 'moeda', monetario: true },
      desconto: { sql: 't.desconto', rotulo: 'Desconto', tipo: 'percentual' },
      total: { sql: 't.total', rotulo: 'Total', tipo: 'moeda', monetario: true },
    },
    busca: ['t.servico'], ordemPadrao: 't.criado_em',
  },
});

// ------------------------------------------------------------------ LICITAÇÕES (Módulo 4)
const STATUS_LIC = ['Encontrada', 'Em análise', 'Participar', 'Talvez', 'Descartada', 'Em preparação', 'Proposta enviada', 'Em sessão', 'Habilitação',
  'Vencedora', 'Perdida', 'Desclassificada', 'Deserta', 'Fracassada', 'Revogada', 'Homologada', 'Contrato criado'];
registrar({
  nome: 'licitacoes', tabela: 'licitacoes', modulo: 'licitacoes', singular: 'Licitação', plural: 'Licitações', rota: '/licitacoes',
  rotulo: `t.codigo || ' — ' || coalesce(t.orgao_nome, (select razao_social from clientes c where c.id = t.orgao_cliente_id), '')`,
  campos: [
    { nome: 'orgao_cliente_id', rotulo: 'Órgão (cliente cadastrado)', tipo: 'ref', ref: 'clientes', grupo: 'Identificação' },
    { nome: 'orgao_nome', rotulo: 'Órgão (nome)', tipo: 'texto', grupo: 'Identificação', largura: 2 },
    { nome: 'numero_edital', rotulo: 'Número do edital', tipo: 'texto', grupo: 'Identificação' },
    { nome: 'numero_processo', rotulo: 'Número do processo', tipo: 'texto', grupo: 'Identificação' },
    { nome: 'modalidade', rotulo: 'Modalidade', tipo: 'opcao', opcoes: ['Pregão eletrônico', 'Pregão presencial', 'Concorrência', 'Dispensa', 'Inexigibilidade', 'Ata de registro de preços', 'Tomada de preços', 'Outra'], obrigatorio: true, padrao: 'Pregão eletrônico', grupo: 'Identificação' },
    { nome: 'criterio', rotulo: 'Critério de julgamento', tipo: 'opcao', opcoes: ['Menor preço', 'Maior desconto', 'Técnica e preço'], grupo: 'Identificação' },
    { nome: 'portal', rotulo: 'Portal', tipo: 'texto', grupo: 'Identificação' },
    { nome: 'link', rotulo: 'Link', tipo: 'texto', grupo: 'Identificação', largura: 2 },
    { nome: 'uasg', rotulo: 'UASG', tipo: 'texto', grupo: 'Identificação' },
    { nome: 'objeto', rotulo: 'Objeto', tipo: 'texto_longo', obrigatorio: true, grupo: 'Identificação', largura: 3 },
    { nome: 'uf', rotulo: 'UF', tipo: 'uf', opcoes: UFS, grupo: 'Identificação' },
    { nome: 'cidade', rotulo: 'Cidade', tipo: 'texto', grupo: 'Identificação' },
    { nome: 'valor_estimado', rotulo: 'Valor estimado', tipo: 'moeda', monetario: true, grupo: 'Quantidades' },
    { nome: 'paginas_estimadas', rotulo: 'Páginas estimadas', tipo: 'inteiro', grupo: 'Quantidades' },
    { nome: 'prazo_execucao', rotulo: 'Prazo de execução', tipo: 'texto', grupo: 'Quantidades' },
    { nome: 'local_execucao', rotulo: 'Local de execução', tipo: 'texto', grupo: 'Quantidades' },
    { nome: 'data_publicacao', rotulo: 'Publicação', tipo: 'data', grupo: 'Datas' },
    { nome: 'limite_esclarecimento', rotulo: 'Limite p/ esclarecimento', tipo: 'datahora', grupo: 'Datas' },
    { nome: 'limite_impugnacao', rotulo: 'Limite p/ impugnação', tipo: 'datahora', grupo: 'Datas' },
    { nome: 'visita_tecnica', rotulo: 'Visita técnica', tipo: 'datahora', grupo: 'Datas' },
    { nome: 'data_abertura', rotulo: 'Abertura (sessão)', tipo: 'datahora', grupo: 'Datas' },
    { nome: 'prazo_recurso', rotulo: 'Prazo de recurso', tipo: 'datahora', grupo: 'Datas' },
    { nome: 'responsavel_id', rotulo: 'Responsável', tipo: 'ref', ref: 'usuarios', grupo: 'Gestão' },
    { nome: 'preco_ideal', rotulo: 'Preço ideal por página', tipo: 'moeda', monetario: true, grupo: 'Preço' },
    { nome: 'preco_minimo', rotulo: 'Preço mínimo por página', tipo: 'moeda', monetario: true, grupo: 'Preço', ajuda: 'Abaixo do seu limite, precisa de aprovação do ADM' },
    { nome: 'nota_aderencia', rotulo: 'Nota de aderência', tipo: 'inteiro', grupo: 'Gestão', somenteLeitura: true },
  ],
  antesSalvar: async (c, d) => {
    if (d.objeto) d.nota_aderencia = (await c.query('select app.nota_aderencia($1) as n', [d.objeto])).rows[0].n;
  },
  lista: {
    from: 'from licitacoes t left join clientes cl on cl.id = t.orgao_cliente_id',
    colunas: {
      codigo: { sql: 't.codigo', rotulo: 'Código' },
      orgao: { sql: 'coalesce(t.orgao_nome, cl.razao_social)', rotulo: 'Órgão' },
      uf: { sql: `coalesce(t.cidade || '/', '') || t.uf`, rotulo: 'Local' },
      modalidade: { sql: 't.modalidade', rotulo: 'Modalidade' },
      objeto: { sql: 'left(t.objeto, 120)', rotulo: 'Objeto' },
      data_abertura: { sql: 't.data_abertura', rotulo: 'Abertura', tipo: 'datahora' },
      valor_estimado: { sql: 't.valor_estimado', rotulo: 'Valor estimado', tipo: 'moeda', monetario: true },
      nota_aderencia: { sql: 't.nota_aderencia', rotulo: 'Aderência', tipo: 'numero' },
      responsavel: { sql: nomeUsuario('t.responsavel_id'), rotulo: 'Responsável' },
      status: { sql: 't.status', rotulo: 'Status', tipo: 'status' },
    },
    busca: ['t.codigo', 't.objeto', 't.orgao_nome', 'cl.razao_social', 't.numero_edital'],
    filtros: {
      status: (p) => `t.status = ${p}`, uf: (p) => `t.uf = ${p}`, modalidade: (p) => `t.modalidade = ${p}`,
      nota_min: (p) => `t.nota_aderencia >= ${p}::int`,
      caixa: (p) => `case ${p} when 'entrada' then t.status in ('Encontrada', 'Em análise', 'Talvez')
                              when 'andamento' then t.status in ('Participar', 'Em preparação', 'Proposta enviada', 'Em sessão', 'Habilitação')
                              when 'encerradas' then t.status in ('Vencedora', 'Perdida', 'Desclassificada', 'Deserta', 'Fracassada', 'Revogada', 'Homologada', 'Contrato criado', 'Descartada')
                              else true end`,
      responsavel_id: (p) => `t.responsavel_id = ${p}::uuid`,
    },
    ordemPadrao: `t.data_abertura < now(), t.data_abertura nulls last`,
  },
  filtros: [
    { chave: 'status', rotulo: 'Status', tipo: 'selecao', opcoes: ops(STATUS_LIC) },
    { chave: 'uf', rotulo: 'UF', tipo: 'selecao', opcoes: ops(UFS) },
    { chave: 'nota_min', rotulo: 'Aderência mínima', tipo: 'selecao', opcoes: ['30', '50', '70'].map((v) => ({ valor: v, rotulo: v })) },
    { chave: 'responsavel_id', rotulo: 'Responsável', tipo: 'selecao', ref: 'usuarios' },
  ],
  extras: `(select nome from usuarios_nomes n where n.id = x.preco_minimo_aprovado_por) as preco_minimo_aprovado_por_nome,
    (select json_build_object('resumo', a.resumo, 'exigencias', a.exigencias, 'riscos', a.riscos, 'criterios_nota', a.criterios_nota, 'origem', a.origem)
       from analises_edital a where a.licitacao_id = x.id order by a.criado_em desc limit 1) as analise,
    (select json_agg(json_build_object('id', c.id, 'numero', c.numero)) from contratos c where c.licitacao_id = x.id) as contratos_gerados`,
});

registrar({
  nome: 'checklist', tabela: 'checklist_licitacao', modulo: 'licitacoes', singular: 'Item do checklist', plural: 'Checklist', pai: 'licitacao_id',
  rotulo: 't.item',
  campos: [
    { nome: 'licitacao_id', rotulo: 'Licitação', tipo: 'ref', ref: 'licitacoes', obrigatorio: true, criarApenas: true },
    { nome: 'item', rotulo: 'Item', tipo: 'texto', obrigatorio: true, largura: 3 },
    { nome: 'prazo', rotulo: 'Prazo', tipo: 'data' },
    { nome: 'responsavel_id', rotulo: 'Responsável', tipo: 'ref', ref: 'usuarios' },
    { nome: 'status', rotulo: 'Status', tipo: 'opcao', opcoes: ['Pendente', 'Em andamento', 'Concluído', 'Não se aplica'], padrao: 'Pendente' },
  ],
  lista: {
    from: 'from checklist_licitacao t',
    colunas: {
      item: { sql: 't.item', rotulo: 'Item' }, prazo: { sql: 't.prazo', rotulo: 'Prazo', tipo: 'data' },
      responsavel: { sql: nomeUsuario('t.responsavel_id'), rotulo: 'Responsável' }, status: { sql: 't.status', rotulo: 'Status', tipo: 'status' },
    },
    busca: ['t.item'], ordemPadrao: 't.ordem, t.criado_em',
  },
});

registrar({
  nome: 'lances', tabela: 'lances', modulo: 'licitacoes', singular: 'Lance', plural: 'Lances', pai: 'licitacao_id', excluirFilho: true,
  rotulo: `to_char(t.valor, 'FM999G999G990D00')`,
  campos: [
    { nome: 'licitacao_id', rotulo: 'Licitação', tipo: 'ref', ref: 'licitacoes', obrigatorio: true, criarApenas: true },
    { nome: 'nosso', rotulo: 'Nosso lance', tipo: 'booleano', padrao: true },
    { nome: 'concorrente_id', rotulo: 'Concorrente', tipo: 'ref', ref: 'concorrentes', visivelSe: { campo: 'nosso', valores: [false] } },
    { nome: 'valor', rotulo: 'Valor', tipo: 'moeda', obrigatorio: true, monetario: true },
    { nome: 'data_hora', rotulo: 'Data e hora', tipo: 'datahora' },
  ],
  lista: {
    from: 'from lances t left join concorrentes c on c.id = t.concorrente_id',
    colunas: {
      data_hora: { sql: 't.data_hora', rotulo: 'Quando', tipo: 'datahora' },
      quem: { sql: `case when t.nosso then 'DigitalGov' else coalesce(c.razao_social, 'Concorrente') end`, rotulo: 'Quem' },
      valor: { sql: 't.valor', rotulo: 'Valor', tipo: 'moeda', monetario: true },
    },
    busca: ['c.razao_social'], ordemPadrao: 't.data_hora',
  },
});

registrar({
  nome: 'concorrentes', tabela: 'concorrentes', modulo: 'licitacoes', singular: 'Concorrente', plural: 'Concorrentes',
  rotulo: 't.razao_social',
  campos: [
    { nome: 'razao_social', rotulo: 'Razão social', tipo: 'texto', obrigatorio: true, largura: 2 },
    { nome: 'cnpj', rotulo: 'CNPJ', tipo: 'cnpj_cpf' },
    { nome: 'observacoes', rotulo: 'Observações', tipo: 'texto_longo', largura: 3 },
  ],
  lista: {
    from: 'from concorrentes t',
    colunas: {
      razao_social: { sql: 't.razao_social', rotulo: 'Razão social' }, cnpj: { sql: 't.cnpj', rotulo: 'CNPJ' },
      disputas: { sql: '(select count(distinct licitacao_id)::int from lances l where l.concorrente_id = t.id)', rotulo: 'Disputas', tipo: 'numero' },
      menor_lance: { sql: '(select min(valor) from lances l where l.concorrente_id = t.id)', rotulo: 'Menor lance', tipo: 'moeda', monetario: true },
      observacoes: { sql: 't.observacoes', rotulo: 'Observações' },
    },
    busca: ['t.razao_social', 't.cnpj'], ordemPadrao: 't.razao_social',
  },
});

registrar({
  nome: 'certidoes', tabela: 'certidoes', modulo: 'licitacoes', singular: 'Certidão', plural: 'Certidões',
  rotulo: `t.tipo || ' (até ' || to_char(t.validade, 'DD/MM/YYYY') || ')'`,
  campos: [
    { nome: 'tipo', rotulo: 'Tipo', tipo: 'opcao', opcoes: ['CND Federal (Receita/PGFN)', 'FGTS (CRF)', 'Trabalhista (CNDT)', 'Estadual', 'Municipal', 'Falência e recuperação judicial', 'Outra'], obrigatorio: true, largura: 2 },
    { nome: 'orgao_emissor', rotulo: 'Órgão emissor', tipo: 'texto' },
    { nome: 'numero', rotulo: 'Número', tipo: 'texto' },
    { nome: 'emissao', rotulo: 'Emissão', tipo: 'data' },
    { nome: 'validade', rotulo: 'Validade', tipo: 'data', obrigatorio: true },
  ],
  lista: {
    from: 'from certidoes t',
    colunas: {
      tipo: { sql: 't.tipo', rotulo: 'Tipo' }, orgao_emissor: { sql: 't.orgao_emissor', rotulo: 'Órgão' }, numero: { sql: 't.numero', rotulo: 'Número' },
      emissao: { sql: 't.emissao', rotulo: 'Emissão', tipo: 'data' }, validade: { sql: 't.validade', rotulo: 'Validade', tipo: 'data' },
      situacao: { sql: `case when t.validade < current_date then 'Vencida' when t.validade <= current_date + 15 then 'Vence em breve' else 'Válida' end`, rotulo: 'Situação', tipo: 'status' },
    },
    busca: ['t.tipo', 't.numero'], ordemPadrao: 't.validade',
  },
});

registrar({
  nome: 'atestados', tabela: 'atestados', modulo: 'licitacoes', singular: 'Atestado', plural: 'Atestados de capacidade técnica',
  rotulo: `left(t.objeto, 60)`,
  campos: [
    { nome: 'cliente_id', rotulo: 'Cliente (emissor)', tipo: 'ref', ref: 'clientes', obrigatorio: true },
    { nome: 'contrato_id', rotulo: 'Contrato', tipo: 'ref', ref: 'contratos' },
    { nome: 'objeto', rotulo: 'Objeto', tipo: 'texto_longo', obrigatorio: true, largura: 3 },
    { nome: 'paginas_atestadas', rotulo: 'Páginas atestadas', tipo: 'inteiro' },
    { nome: 'periodo_inicio', rotulo: 'Período de', tipo: 'data' },
    { nome: 'periodo_fim', rotulo: 'Período até', tipo: 'data' },
    { nome: 'status', rotulo: 'Status', tipo: 'opcao', opcoes: ['Gerado', 'Enviado para assinatura', 'Emitido'], padrao: 'Emitido' },
  ],
  lista: {
    from: 'from atestados t left join clientes cl on cl.id = t.cliente_id left join contratos c on c.id = t.contrato_id',
    colunas: {
      cliente: { sql: 'coalesce(cl.nome_fantasia, cl.razao_social)', rotulo: 'Emissor' }, contrato: { sql: 'c.numero', rotulo: 'Contrato' },
      objeto: { sql: 'left(t.objeto, 100)', rotulo: 'Objeto' }, paginas: { sql: 't.paginas_atestadas', rotulo: 'Páginas', tipo: 'numero' },
      periodo: { sql: `to_char(t.periodo_inicio, 'MM/YYYY') || ' a ' || to_char(t.periodo_fim, 'MM/YYYY')`, rotulo: 'Período' },
      status: { sql: 't.status', rotulo: 'Status', tipo: 'status' },
    },
    busca: ['t.objeto', 'cl.razao_social'], ordemPadrao: 't.periodo_fim desc nulls first',
  },
});

registrar({
  nome: 'palavras_chave', tabela: 'palavras_chave', modulo: 'licitacoes', singular: 'Palavra-chave', plural: 'Palavras-chave do radar',
  rotulo: 't.termo',
  campos: [
    { nome: 'termo', rotulo: 'Termo', tipo: 'texto', obrigatorio: true },
    { nome: 'peso', rotulo: 'Peso (0 a 100)', tipo: 'inteiro', obrigatorio: true, padrao: 10 },
    { nome: 'negativa', rotulo: 'Negativa (desconta)', tipo: 'booleano' },
    { nome: 'grupo', rotulo: 'Grupo', tipo: 'texto' },
  ],
  lista: {
    from: 'from palavras_chave t',
    colunas: {
      termo: { sql: 't.termo', rotulo: 'Termo' }, peso: { sql: 't.peso', rotulo: 'Peso', tipo: 'numero' },
      negativa: { sql: 't.negativa', rotulo: 'Negativa', tipo: 'booleano' }, grupo: { sql: 't.grupo', rotulo: 'Grupo' },
    },
    busca: ['t.termo', 't.grupo'], ordemPadrao: 't.negativa, t.peso desc',
  },
});

registrar({
  nome: 'fontes', tabela: 'fontes_licitacao', modulo: 'licitacoes', singular: 'Fonte', plural: 'Fontes do radar',
  rotulo: 't.nome',
  campos: [
    { nome: 'nome', rotulo: 'Nome', tipo: 'texto', obrigatorio: true, largura: 2 },
    { nome: 'tipo', rotulo: 'Tipo', tipo: 'opcao', opcoes: ['api', 'rss', 'pagina'], obrigatorio: true },
    { nome: 'url', rotulo: 'Endereço', tipo: 'texto', obrigatorio: true, largura: 3 },
    { nome: 'ativa', rotulo: 'Ativa', tipo: 'booleano', padrao: true },
  ],
  lista: {
    from: 'from fontes_licitacao t',
    colunas: {
      nome: { sql: 't.nome', rotulo: 'Nome' }, tipo: { sql: 't.tipo', rotulo: 'Tipo' }, ativa: { sql: 't.ativa', rotulo: 'Ativa', tipo: 'booleano' },
      ultima_busca: { sql: 't.ultima_busca', rotulo: 'Última busca', tipo: 'datahora' }, ultimo_resultado: { sql: 't.ultimo_resultado', rotulo: 'Resultado' },
    },
    busca: ['t.nome'], ordemPadrao: 't.nome',
  },
});

// ------------------------------------------------------------------ TAREFAS E AGENDA (Módulo 13)
registrar({
  nome: 'tarefas', tabela: 'tarefas', modulo: 'tarefas', singular: 'Tarefa', plural: 'Tarefas',
  rotulo: 't.titulo',
  campos: [
    { nome: 'titulo', rotulo: 'Título', tipo: 'texto', obrigatorio: true, largura: 3 },
    { nome: 'responsavel_id', rotulo: 'Responsável', tipo: 'ref', ref: 'usuarios', obrigatorio: true },
    { nome: 'prazo', rotulo: 'Prazo', tipo: 'data', obrigatorio: true },
    { nome: 'prioridade', rotulo: 'Prioridade', tipo: 'opcao', opcoes: ['Baixa', 'Média', 'Alta', 'Crítica'], padrao: 'Média' },
    { nome: 'status', rotulo: 'Status', tipo: 'opcao', opcoes: ['A fazer', 'Fazendo', 'Feita'], padrao: 'A fazer' },
    { nome: 'descricao', rotulo: 'Descrição', tipo: 'texto_longo', largura: 3 },
    { nome: 'tabela', rotulo: 'Vinculada a', tipo: 'texto', oculto: true, criarApenas: true },
    { nome: 'registro_id', rotulo: 'Registro', tipo: 'texto', oculto: true, criarApenas: true },
    { nome: 'checklist', rotulo: 'Checklist', tipo: 'json', oculto: true },
  ],
  antesSalvar: (_c, d, u) => { if (!d.responsavel_id && u) d.responsavel_id = u.id; if (d.registro_id === '') d.registro_id = null; },
  lista: {
    from: `from tarefas t`,
    colunas: {
      titulo: { sql: 't.titulo', rotulo: 'Tarefa' }, prazo: { sql: 't.prazo', rotulo: 'Prazo', tipo: 'data' },
      prioridade: { sql: 't.prioridade', rotulo: 'Prioridade', tipo: 'status' },
      responsavel: { sql: nomeUsuario('t.responsavel_id'), rotulo: 'Responsável' },
      vinculo: { sql: `case t.tabela when 'clientes' then 'Cliente' when 'contratos' then 'Contrato' when 'renovacoes' then 'Renovação' when 'licitacoes' then 'Licitação' when 'propostas' then 'Proposta' when 'medicoes' then 'Medição' when 'lotes' then 'Lote' when 'maquinas' then 'Máquina' end`, rotulo: 'Vínculo' },
      status: { sql: `case when t.status <> 'Feita' and t.prazo < current_date then 'Atrasada' else t.status end`, rotulo: 'Status', tipo: 'status' },
      origem: { sql: 't.origem', rotulo: 'Origem' },
    },
    busca: ['t.titulo', 't.descricao'],
    filtros: {
      status: (p) => `case when ${p} = 'Atrasada' then t.status <> 'Feita' and t.prazo < current_date else t.status = ${p} end`,
      responsavel_id: (p) => `t.responsavel_id = ${p}::uuid`, minhas: (p) => `(${p} <> 'sim' or t.responsavel_id = app.usuario_id())`,
      abertas: (p) => `(${p} <> 'sim' or t.status <> 'Feita')`,
      prioridade: (p) => `t.prioridade = ${p}`,
      tabela: (p) => `t.tabela = ${p}`, registro_id: (p) => `t.registro_id = ${p}::uuid`,
    },
    ordemPadrao: `t.status = 'Feita', t.prazo, array_position(array['Crítica','Alta','Média','Baixa'], t.prioridade)`,
  },
  filtros: [
    { chave: 'status', rotulo: 'Status', tipo: 'selecao', opcoes: ops(['A fazer', 'Fazendo', 'Feita', 'Atrasada']) },
    { chave: 'responsavel_id', rotulo: 'Responsável', tipo: 'selecao', ref: 'usuarios' },
    { chave: 'prioridade', rotulo: 'Prioridade', tipo: 'selecao', opcoes: ops(['Baixa', 'Média', 'Alta', 'Crítica']) },
  ],
});

registrar({
  nome: 'agenda', tabela: 'eventos_agenda', modulo: 'tarefas', singular: 'Compromisso', plural: 'Agenda',
  rotulo: 't.titulo',
  campos: [
    { nome: 'titulo', rotulo: 'Título', tipo: 'texto', obrigatorio: true, largura: 2 },
    { nome: 'tipo', rotulo: 'Tipo', tipo: 'opcao', opcoes: ['Visita', 'Reunião', 'Entrega', 'Sessão de licitação', 'Manutenção', 'Outro'], obrigatorio: true, padrao: 'Reunião' },
    { nome: 'inicio', rotulo: 'Início', tipo: 'datahora', obrigatorio: true },
    { nome: 'fim', rotulo: 'Fim', tipo: 'datahora' },
    { nome: 'local', rotulo: 'Local', tipo: 'texto', largura: 2 },
    { nome: 'lembrete_min', rotulo: 'Lembrete (min antes)', tipo: 'inteiro', padrao: 60 },
    { nome: 'participantes', rotulo: 'Participantes', tipo: 'lista_ids', ref: 'usuarios', largura: 3 },
  ],
  lista: {
    from: 'from eventos_agenda t',
    colunas: {
      inicio: { sql: 't.inicio', rotulo: 'Quando', tipo: 'datahora' }, titulo: { sql: 't.titulo', rotulo: 'Título' },
      tipo: { sql: 't.tipo', rotulo: 'Tipo', tipo: 'status' }, local: { sql: 't.local', rotulo: 'Local' },
      participantes: { sql: '(select string_agg(nome, \', \') from usuarios_nomes n where n.id = any (t.participantes))', rotulo: 'Participantes' },
    },
    busca: ['t.titulo', 't.local'],
    filtros: { de: (p) => `t.inicio >= ${p}::date`, ate: (p) => `t.inicio < ${p}::date + 1` },
    ordemPadrao: 't.inicio',
  },
});

// ------------------------------------------------------------------ RELATÓRIOS (Módulo 14)
registrar({
  nome: 'modelos', tabela: 'modelos_relatorio', modulo: 'relatorios', singular: 'Modelo', plural: 'Modelos de documento',
  rotulo: 't.nome',
  campos: [
    { nome: 'nome', rotulo: 'Nome', tipo: 'texto', obrigatorio: true, largura: 2 },
    { nome: 'categoria', rotulo: 'Categoria', tipo: 'texto', obrigatorio: true },
    { nome: 'conteudo', rotulo: 'Conteúdo', tipo: 'texto_longo', largura: 3, ajuda: 'Use {{variavel}} para os campos preenchidos automaticamente' },
  ],
  antesSalvar: async (c, d, _u, id) => {
    if (id && d.conteudo !== undefined) {
      await c.query('update modelos_relatorio set versao = versao + 1 where id = $1', [id]);
    }
  },
  lista: {
    from: 'from modelos_relatorio t',
    colunas: {
      nome: { sql: 't.nome', rotulo: 'Nome' }, categoria: { sql: 't.categoria', rotulo: 'Categoria' },
      versao: { sql: 't.versao', rotulo: 'Versão', tipo: 'numero' }, atualizado_em: { sql: 't.atualizado_em', rotulo: 'Atualizado em', tipo: 'datahora' },
    },
    busca: ['t.nome', 't.categoria'], ordemPadrao: 't.categoria, t.nome',
  },
});

registrar({
  nome: 'agendamentos', tabela: 'agendamentos_relatorio', modulo: 'relatorios', singular: 'Agendamento', plural: 'Relatórios agendados',
  rotulo: 't.relatorio',
  campos: [
    { nome: 'relatorio', rotulo: 'Relatório', tipo: 'opcao', opcoes: ['contratos', 'producao', 'medicoes', 'financeiro', 'licitacoes', 'maquinas'], obrigatorio: true },
    { nome: 'frequencia', rotulo: 'Frequência', tipo: 'opcao', opcoes: ['Diário', 'Semanal', 'Mensal'], obrigatorio: true },
    { nome: 'destinatarios', rotulo: 'Destinatários (e-mails separados por vírgula)', tipo: 'texto', obrigatorio: true, largura: 3 },
    { nome: 'proxima_execucao', rotulo: 'Próxima execução', tipo: 'data' },
    { nome: 'ativo', rotulo: 'Ativo', tipo: 'booleano', padrao: true },
  ],
  lista: {
    from: 'from agendamentos_relatorio t',
    colunas: {
      relatorio: { sql: 'initcap(t.relatorio)', rotulo: 'Relatório' }, frequencia: { sql: 't.frequencia', rotulo: 'Frequência' },
      destinatarios: { sql: 't.destinatarios', rotulo: 'Destinatários' }, proxima: { sql: 't.proxima_execucao', rotulo: 'Próxima', tipo: 'data' },
      ultima: { sql: 't.ultima_execucao', rotulo: 'Última', tipo: 'datahora' }, ativo: { sql: 't.ativo', rotulo: 'Ativo', tipo: 'booleano' },
    },
    busca: ['t.relatorio', 't.destinatarios'], ordemPadrao: 't.proxima_execucao',
  },
});

// ------------------------------------------------------------------ PORTAL (Módulo 17) — gestão interna
registrar({
  nome: 'usuarios_portal', tabela: 'usuarios_portal', modulo: 'clientes', singular: 'Acesso ao portal', plural: 'Acessos ao portal', pai: 'cliente_id',
  rotulo: 't.nome',
  campos: [
    { nome: 'cliente_id', rotulo: 'Cliente', tipo: 'ref', ref: 'clientes', obrigatorio: true, criarApenas: true },
    { nome: 'nome', rotulo: 'Nome', tipo: 'texto', obrigatorio: true },
    { nome: 'email', rotulo: 'E-mail', tipo: 'email', obrigatorio: true },
    { nome: 'ativo', rotulo: 'Ativo', tipo: 'booleano', padrao: true },
  ],
  lista: {
    from: 'from usuarios_portal t join clientes cl on cl.id = t.cliente_id',
    colunas: {
      nome: { sql: 't.nome', rotulo: 'Nome' }, email: { sql: 't.email::text', rotulo: 'E-mail' },
      cliente: { sql: 'coalesce(cl.nome_fantasia, cl.razao_social)', rotulo: 'Cliente' },
      ultimo_acesso: { sql: 't.ultimo_acesso', rotulo: 'Último acesso', tipo: 'datahora' }, ativo: { sql: 't.ativo', rotulo: 'Ativo', tipo: 'booleano' },
    },
    busca: ['t.nome', 't.email::text', 'cl.razao_social'], ordemPadrao: 't.nome',
  },
});

registrar({
  nome: 'solicitacoes', tabela: 'solicitacoes_portal', modulo: 'clientes', singular: 'Solicitação', plural: 'Solicitações do portal', pai: 'cliente_id',
  rotulo: 't.assunto',
  campos: [
    { nome: 'status', rotulo: 'Status', tipo: 'opcao', opcoes: ['Aberta', 'Em atendimento', 'Concluída'] },
    { nome: 'resposta', rotulo: 'Resposta', tipo: 'texto_longo', largura: 3 },
  ],
  antesSalvar: (_c, _d, _u, id) => { if (!id) throw new ErroHttp(400, 'Solicitações são abertas pelo cliente no portal'); },
  lista: {
    from: 'from solicitacoes_portal t join clientes cl on cl.id = t.cliente_id',
    colunas: {
      criado_em: { sql: 't.criado_em', rotulo: 'Aberta em', tipo: 'datahora' }, cliente: { sql: 'coalesce(cl.nome_fantasia, cl.razao_social)', rotulo: 'Cliente' },
      assunto: { sql: 't.assunto', rotulo: 'Assunto' }, mensagem: { sql: 't.mensagem', rotulo: 'Mensagem' },
      status: { sql: 't.status', rotulo: 'Status', tipo: 'status' },
    },
    busca: ['t.assunto', 't.mensagem', 'cl.razao_social'], ordemPadrao: `t.status = 'Concluída', t.criado_em desc`,
    filtros: { status: (p) => `t.status = ${p}` },
  },
});

export type { Campo, FiltroFront };

// ------------------------------------------------------------------ EQUIPE E PERSONALIZAÇÃO
registrar({
  nome: 'funcoes', tabela: 'funcoes', modulo: 'usuarios', singular: 'Função', plural: 'Funções da equipe',
  rotulo: 't.nome', filtroOpcoes: 't.ativa', ordemOpcoes: 't.nome',
  campos: [
    { nome: 'nome', rotulo: 'Nome da função', tipo: 'texto', obrigatorio: true },
    { nome: 'descricao', rotulo: 'O que faz', tipo: 'texto', largura: 2 },
    { nome: 'ativa', rotulo: 'Ativa', tipo: 'booleano', padrao: true },
  ],
  lista: {
    from: 'from funcoes t',
    colunas: {
      nome: { sql: 't.nome', rotulo: 'Função' }, descricao: { sql: 't.descricao', rotulo: 'O que faz' },
      pessoas: { sql: `(select count(*)::int from usuarios_nomes u where u.funcao_id = t.id and u.ativo) + (select count(*)::int from projeto_equipe e where e.funcao_id = t.id and e.usuario_id is null and not e.arquivado)`, rotulo: 'Pessoas', tipo: 'numero' },
      ativa: { sql: `case when t.ativa then 'Ativa' else 'Inativa' end`, rotulo: 'Situação', tipo: 'status' },
    },
    busca: ['t.nome', 't.descricao'], ordemPadrao: 't.nome',
  },
});

registrar({
  nome: 'campos_extras', tabela: 'campos_extras', modulo: 'configuracoes', singular: 'Campo extra', plural: 'Campos extras',
  rotulo: 't.rotulo', ordemOpcoes: 't.ordem, t.rotulo',
  campos: [
    { nome: 'tabela', rotulo: 'Onde aparece', tipo: 'opcao', opcoes: ['contratos', 'projetos'], obrigatorio: true, padrao: 'contratos', criarApenas: true },
    { nome: 'rotulo', rotulo: 'Nome do campo', tipo: 'texto', obrigatorio: true, largura: 2 },
    { nome: 'chave', rotulo: 'Identificador', tipo: 'texto', criarApenas: true, ajuda: 'Gerado a partir do nome, se ficar em branco' },
    { nome: 'tipo', rotulo: 'Tipo', tipo: 'opcao', opcoes: ['texto', 'texto_longo', 'numero', 'moeda', 'data', 'lista', 'sim_nao'], obrigatorio: true, padrao: 'texto' },
    { nome: 'opcoes', rotulo: 'Opções da lista', tipo: 'texto_longo', largura: 3, ajuda: 'Separe por vírgula ou uma por linha', visivelSe: { campo: 'tipo', valores: ['lista'] } },
    { nome: 'obrigatorio', rotulo: 'Obrigatório', tipo: 'booleano' },
    { nome: 'ajuda', rotulo: 'Texto de ajuda', tipo: 'texto', largura: 2 },
    { nome: 'ordem', rotulo: 'Ordem', tipo: 'inteiro', padrao: 0 },
    { nome: 'ativo', rotulo: 'Ativo', tipo: 'booleano', padrao: true },
  ],
  antesSalvar: (_c, d) => {
    if (!d.chave && typeof d.rotulo === 'string') {
      d.chave = d.rotulo.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^(\d)/, 'c_$1').slice(0, 40) || 'campo';
    }
    if (d.opcoes !== undefined) {
      const v = typeof d.opcoes === 'string' ? (() => { try { const j = JSON.parse(d.opcoes as string); if (Array.isArray(j)) return j; } catch { /* texto */ } return (d.opcoes as string).split(/\r?\n|,/); })() : d.opcoes;
      d.opcoes = Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean) : null;
    }
  },
  lista: {
    from: 'from campos_extras t',
    colunas: {
      tabela: { sql: 'initcap(t.tabela)', rotulo: 'Onde' }, rotulo: { sql: 't.rotulo', rotulo: 'Campo' }, tipo: { sql: 't.tipo', rotulo: 'Tipo' },
      obrigatorio: { sql: `case when t.obrigatorio then 'Sim' else 'Não' end`, rotulo: 'Obrigatório' }, ordem: { sql: 't.ordem', rotulo: 'Ordem', tipo: 'numero' },
      ativo: { sql: `case when t.ativo then 'Ativo' else 'Inativo' end`, rotulo: 'Situação', tipo: 'status' },
    },
    busca: ['t.rotulo', 't.chave'], ordemPadrao: 't.tabela, t.ordem, t.rotulo',
    filtros: { tabela: (p) => `t.tabela = ${p}` },
  },
});
