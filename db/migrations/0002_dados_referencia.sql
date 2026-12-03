-- =====================================================================
-- 0002: dados de referência necessários ao funcionamento
-- (catálogo de módulos/menu, matriz padrão de permissões, limites,
--  configurações, numeração e feriados nacionais)
-- =====================================================================

-- Catálogo de módulos = menu lateral. "etapa" segue a ordem de construção (A.12);
-- "disponivel" é ligado pela migração de cada etapa.
insert into public.modulos (codigo, nome, grupo, ordem_grupo, ordem, rota, icone, etapa, disponivel, somente_adm) values
  ('dashboard',     'Dashboard',          'Visão geral',    1, 1, '/',              'LayoutDashboard', 1,  true,  false),
  ('avisos',        'Avisos',             'Visão geral',    1, 2, '/avisos',        'Bell',            7,  false, false),
  ('tarefas',       'Tarefas e agenda',   'Visão geral',    1, 3, '/tarefas',       'ListChecks',      7,  false, false),
  ('clientes',      'Clientes',           'Comercial',      2, 1, '/clientes',      'Building2',       2,  false, false),
  ('funil',         'Funil',              'Comercial',      2, 2, '/funil',         'Filter',          11, false, false),
  ('propostas',     'Propostas',          'Comercial',      2, 3, '/propostas',     'FileSignature',   11, false, false),
  ('licitacoes',    'Licitações',         'Comercial',      2, 4, '/licitacoes',    'Gavel',           11, false, false),
  ('contratos',     'Contratos',          'Contratos',      3, 1, '/contratos',     'FileText',        3,  false, false),
  ('medicoes',      'Medições',           'Contratos',      3, 2, '/medicoes',      'Ruler',           8,  false, false),
  ('renovacoes',    'Renovações',         'Contratos',      3, 3, '/renovacoes',    'RefreshCw',       10, false, false),
  ('producao',      'Produção',           'Operação',       4, 1, '/producao',      'ScanLine',        5,  false, false),
  ('lotes',         'Lotes',              'Operação',       4, 2, '/lotes',         'Boxes',           5,  false, false),
  ('maquinas',      'Máquinas',           'Operação',       4, 3, '/maquinas',      'Printer',         4,  false, false),
  ('notas',         'Notas fiscais',      'Financeiro',     5, 1, '/notas',         'Receipt',         8,  false, false),
  ('receber',       'Contas a receber',   'Financeiro',     5, 2, '/receber',       'ArrowDownCircle', 9,  false, false),
  ('pagar',         'Contas a pagar',     'Financeiro',     5, 3, '/pagar',         'ArrowUpCircle',   9,  false, true),
  ('caixa',         'Fluxo de caixa',     'Financeiro',     5, 4, '/caixa',         'TrendingUp',      9,  false, true),
  ('bancos',        'Bancos',             'Financeiro',     5, 5, '/bancos',        'Landmark',        9,  false, true),
  ('dre',           'DRE',                'Financeiro',     5, 6, '/dre',           'BarChart3',       9,  false, true),
  ('relatorios',    'Relatórios',         'Relatórios',     6, 1, '/relatorios',    'FileBarChart',    12, false, false),
  ('usuarios',      'Usuários',           'Administração',  7, 1, '/usuarios',      'Users',           1,  true,  true),
  ('configuracoes', 'Configurações',      'Administração',  7, 2, '/configuracoes', 'Settings',        1,  true,  true),
  ('importacao',    'Importação',         'Administração',  7, 3, '/importacao',    'Upload',          12, false, true),
  ('auditoria',     'Auditoria',          'Administração',  7, 4, '/auditoria',     'ShieldCheck',     1,  true,  true);

-- Matriz padrão (A.4). ADM é sempre total (garantido por gatilho).
insert into public.permissoes (perfil, modulo, ver, criar, editar, arquivar, aprovar, escopo)
select p.perfil::public.perfil_usuario, m.codigo, false, false, false, false, false, 'todos'
  from public.modulos m cross join (values ('ADM'), ('GERENTE'), ('SUPORTE')) p(perfil);

update public.permissoes set ver = v.ver, criar = v.criar, editar = v.editar, arquivar = v.arquivar,
       aprovar = v.aprovar, escopo = v.escopo
  from (values
  --  perfil      modulo         ver   criar  editar arquivar aprovar escopo
    ('GERENTE', 'dashboard',     true, false, false, false, false, 'equipe'),
    ('GERENTE', 'avisos',        true, true,  true,  false, false, 'equipe'),
    ('GERENTE', 'tarefas',       true, true,  true,  true,  false, 'equipe'),
    ('GERENTE', 'clientes',      true, true,  true,  true,  true,  'todos'),
    ('GERENTE', 'funil',         true, true,  true,  true,  true,  'todos'),
    ('GERENTE', 'propostas',     true, true,  true,  true,  true,  'todos'),
    ('GERENTE', 'licitacoes',    true, true,  true,  true,  true,  'todos'),
    ('GERENTE', 'contratos',     true, true,  true,  true,  true,  'todos'),
    ('GERENTE', 'medicoes',      true, true,  true,  false, true,  'todos'),
    ('GERENTE', 'renovacoes',    true, true,  true,  true,  true,  'todos'),
    ('GERENTE', 'producao',      true, true,  true,  true,  true,  'todos'),
    ('GERENTE', 'lotes',         true, true,  true,  true,  true,  'todos'),
    ('GERENTE', 'maquinas',      true, true,  true,  true,  true,  'todos'),
    ('GERENTE', 'notas',         true, true,  true,  false, false, 'todos'),
    ('GERENTE', 'receber',       true, false, false, false, false, 'proprios'),
    ('GERENTE', 'relatorios',    true, false, false, false, false, 'todos'),
    ('SUPORTE', 'dashboard',     true, false, false, false, false, 'proprios'),
    ('SUPORTE', 'avisos',        true, false, true,  false, false, 'proprios'),
    ('SUPORTE', 'tarefas',       true, true,  true,  false, false, 'proprios'),
    ('SUPORTE', 'clientes',      true, false, false, false, false, 'todos'),
    ('SUPORTE', 'licitacoes',    true, false, false, false, false, 'proprios'),
    ('SUPORTE', 'contratos',     true, false, false, false, false, 'todos'),
    ('SUPORTE', 'producao',      true, true,  true,  false, false, 'todos'),
    ('SUPORTE', 'lotes',         true, true,  true,  false, false, 'todos'),
    ('SUPORTE', 'maquinas',      true, true,  false, false, false, 'todos'),
    ('SUPORTE', 'relatorios',    true, false, false, false, false, 'proprios')
  ) v(perfil, modulo, ver, criar, editar, arquivar, aprovar, escopo)
 where permissoes.perfil = v.perfil::public.perfil_usuario and permissoes.modulo = v.modulo;

insert into public.tipos_limite (tipo, descricao, unidade, ordem) values
  ('desconto',     'Desconto máximo em proposta',                         'percentual', 1),
  ('preco_minimo', 'Preço mínimo de licitação (máx. abaixo do preço ideal)', 'percentual', 2),
  ('medicao',      'Valor de medição que pode aprovar',                    'reais',      3),
  ('conta_pagar',  'Valor de conta a pagar que pode aprovar',              'reais',      4);

insert into public.limites_aprovacao (perfil, tipo, valor_limite) values
  ('ADM', 'desconto', null), ('ADM', 'preco_minimo', null), ('ADM', 'medicao', null), ('ADM', 'conta_pagar', null),
  ('GERENTE', 'desconto', 10), ('GERENTE', 'preco_minimo', 15), ('GERENTE', 'medicao', 50000), ('GERENTE', 'conta_pagar', 0),
  ('SUPORTE', 'desconto', 0), ('SUPORTE', 'preco_minimo', 0), ('SUPORTE', 'medicao', 0), ('SUPORTE', 'conta_pagar', 0);

insert into public.numeracao (tipo, descricao, prefixo, por_ano, digitos) values
  ('cliente',    'Clientes',    'CLI', false, 4),
  ('contrato',   'Contratos',   'CT',  true,  3),
  ('lote',       'Lotes',       'LOT', true,  4),
  ('medicao',    'Medições',    'MED', true,  3),
  ('licitacao',  'Licitações',  'LIC', true,  3),
  ('maquina',    'Máquinas',    'MAQ', false, 3),
  ('proposta',   'Propostas',   'PRP', true,  3),
  ('recebimento','Recebimentos (protocolo)', 'REC', true, 4);

insert into public.configuracoes (chave, grupo, rotulo, descricao, tipo, valor, sensivel, ordem, opcoes) values
  -- Empresa
  ('empresa.razao_social',   'Empresa', 'Razão social',        null, 'texto', '"DIGITALGOV"', false, 1, null),
  ('empresa.nome_fantasia',  'Empresa', 'Nome fantasia',       null, 'texto', '"DigitalGov"', false, 2, null),
  ('empresa.cnpj',           'Empresa', 'CNPJ',                null, 'texto', '""', false, 3, null),
  ('empresa.inscricao_municipal', 'Empresa', 'Inscrição municipal', null, 'texto', '""', false, 4, null),
  ('empresa.endereco',       'Empresa', 'Endereço completo',   null, 'texto_longo', '""', false, 5, null),
  ('empresa.telefone',       'Empresa', 'Telefone',            null, 'texto', '""', false, 6, null),
  ('empresa.email',          'Empresa', 'E-mail',              null, 'email', '""', false, 7, null),
  -- Segurança
  ('seguranca.tentativas_max',     'Segurança', 'Tentativas de login antes do bloqueio', null, 'numero', '5', false, 1, null),
  ('seguranca.bloqueio_minutos',   'Segurança', 'Tempo de bloqueio (minutos)',          null, 'numero', '15', false, 2, null),
  ('seguranca.sessao_horas',       'Segurança', 'Duração máxima da sessão (horas)',     null, 'numero', '10', false, 3, null),
  ('seguranca.inatividade_minutos','Segurança', 'Sessão expira após inatividade (minutos)', null, 'numero', '60', false, 4, null),
  -- LGPD
  ('lgpd.termo_versao', 'LGPD', 'Versão do termo de confidencialidade', 'Ao mudar a versão, todos aceitam de novo no próximo acesso', 'texto', '"1.0"', false, 1, null),
  ('lgpd.termo_texto',  'LGPD', 'Termo de confidencialidade', null, 'texto_longo',
   to_jsonb('Ao acessar o CRM da DigitalGov, declaro que: (1) usarei os dados de clientes, contratos, órgãos públicos e colaboradores somente para as atividades da empresa; (2) não copiarei, divulgarei nem levarei para fora do sistema informações confidenciais sem autorização; (3) manterei minha senha e meu segundo fator em sigilo; (4) estou ciente de que todos os acessos e alterações são registrados (Lei nº 13.709/2018 — LGPD).'::text), false, 2, null),
  ('lgpd.encarregado', 'LGPD', 'Encarregado de dados (DPO)', null, 'texto', '""', false, 3, null),
  -- Avisos (percentuais e prazos usados pelas automações)
  ('avisos.saldo_percentuais',     'Avisos', 'Saldo do contrato: avisar em (%)',          null, 'lista_numeros', '[70, 85, 95, 100]', false, 1, null),
  ('avisos.vigencia_dias',         'Avisos', 'Vigência: avisar faltando (dias)',          null, 'lista_numeros', '[90, 60, 30, 15]', false, 2, null),
  ('avisos.certidoes_dias',        'Avisos', 'Certidões: avisar faltando (dias)',         null, 'lista_numeros', '[30, 15, 5]', false, 3, null),
  ('avisos.empenho_percentual',    'Avisos', 'Empenho: avisar com saldo abaixo de (%)',   null, 'percentual', '20', false, 4, null),
  ('avisos.lote_parado_dias',      'Avisos', 'Lote parado na mesma etapa por mais de (dias)', null, 'numero', '5', false, 5, null),
  ('avisos.maquina_ociosa_dias',   'Avisos', 'Máquina ativa sem apontamento por (dias)',  null, 'numero', '3', false, 6, null),
  ('avisos.preventiva_antecedencia_dias', 'Avisos', 'Preventiva: avisar com antecedência de (dias)', null, 'numero', '7', false, 7, null),
  ('avisos.preventiva_antecedencia_paginas', 'Avisos', 'Preventiva: avisar faltando (páginas)', null, 'numero', '20000', false, 8, null),
  ('avisos.margem_minima_pct',     'Avisos', 'Margem mínima por contrato (%)',            null, 'percentual', '15', false, 9, null),
  ('avisos.aditivo_limite_pct',    'Avisos', 'Limite legal de acréscimo por aditivo (%)', null, 'percentual', '25', false, 10, null),
  -- Simulador de preço
  ('simulador.produtividade_hora', 'Simulador', 'Produtividade média por máquina (páginas/hora)', null, 'numero', '800', false, 1, null),
  ('simulador.custo_hora_operador','Simulador', 'Custo hora do operador (R$)', null, 'moeda', '28.50', false, 2, null),
  ('simulador.custo_pagina_maquina','Simulador', 'Custo por página da máquina (R$)', null, 'moeda', '0.012', false, 3, null),
  ('simulador.custo_km',           'Simulador', 'Custo de deslocamento (R$/km)', null, 'moeda', '1.80', false, 4, null),
  ('simulador.impostos_pct',       'Simulador', 'Impostos sobre a receita (%)', null, 'percentual', '14.25', false, 5, null),
  ('simulador.margem_pct',         'Simulador', 'Margem desejada (%)', null, 'percentual', '25', false, 6, null),
  ('simulador.horas_dia',          'Simulador', 'Horas produtivas por dia', null, 'numero', '7', false, 7, null),
  ('renovacao.margem_paginas_pct', 'Simulador', 'Renovação: margem sobre a média × 12 meses (%)', null, 'percentual', '10', false, 8, null),
  -- Integrações (valores sensíveis só aparecem para o ADM e são mascarados na auditoria)
  ('integracao.nfse_provedor', 'Integrações', 'Emissor de NFS-e', null, 'opcao', '"Manual"', false, 1, array['Manual', 'Focus NFe', 'NFE.io', 'PlugNotas', 'eNotas']),
  ('integracao.nfse_token',    'Integrações', 'Token do emissor de NFS-e', null, 'segredo', '""', true, 2, null),
  ('integracao.boleto_provedor','Integrações', 'Boleto e Pix (banco/intermediador)', null, 'texto', '""', false, 3, null),
  ('integracao.boleto_token',  'Integrações', 'Credencial de boleto/Pix', null, 'segredo', '""', true, 4, null),
  ('integracao.smtp_host',     'Integrações', 'Servidor de e-mail (SMTP)', null, 'texto', '""', false, 5, null),
  ('integracao.smtp_usuario',  'Integrações', 'Usuário SMTP', null, 'texto', '""', false, 6, null),
  ('integracao.smtp_senha',    'Integrações', 'Senha SMTP', null, 'segredo', '""', true, 7, null),
  ('integracao.email_remetente','Integrações', 'E-mail remetente', null, 'email', '""', false, 8, null),
  ('integracao.whatsapp_token','Integrações', 'Token do WhatsApp', null, 'segredo', '""', true, 9, null),
  ('integracao.ia_token',      'Integrações', 'Chave da IA / OCR', null, 'segredo', '""', true, 10, null),
  ('integracao.url_sistema',   'Integrações', 'Endereço do sistema (para links em e-mails)', null, 'url', '""', false, 11, null);

-- Feriados nacionais (ponto facultativo também conta como dia não útil)
insert into public.feriados (data, descricao, abrangencia) values
  ('2026-01-01', 'Confraternização Universal', 'Nacional'),
  ('2026-02-16', 'Carnaval', 'Ponto facultativo'),
  ('2026-02-17', 'Carnaval', 'Ponto facultativo'),
  ('2026-04-03', 'Paixão de Cristo', 'Nacional'),
  ('2026-04-21', 'Tiradentes', 'Nacional'),
  ('2026-05-01', 'Dia do Trabalho', 'Nacional'),
  ('2026-06-04', 'Corpus Christi', 'Ponto facultativo'),
  ('2026-09-07', 'Independência do Brasil', 'Nacional'),
  ('2026-10-12', 'Nossa Senhora Aparecida', 'Nacional'),
  ('2026-11-02', 'Finados', 'Nacional'),
  ('2026-11-15', 'Proclamação da República', 'Nacional'),
  ('2026-11-20', 'Dia Nacional de Zumbi e da Consciência Negra', 'Nacional'),
  ('2026-12-25', 'Natal', 'Nacional'),
  ('2027-01-01', 'Confraternização Universal', 'Nacional'),
  ('2027-02-08', 'Carnaval', 'Ponto facultativo'),
  ('2027-02-09', 'Carnaval', 'Ponto facultativo'),
  ('2027-03-26', 'Paixão de Cristo', 'Nacional'),
  ('2027-04-21', 'Tiradentes', 'Nacional'),
  ('2027-05-01', 'Dia do Trabalho', 'Nacional'),
  ('2027-05-27', 'Corpus Christi', 'Ponto facultativo'),
  ('2027-09-07', 'Independência do Brasil', 'Nacional'),
  ('2027-10-12', 'Nossa Senhora Aparecida', 'Nacional'),
  ('2027-11-02', 'Finados', 'Nacional'),
  ('2027-11-15', 'Proclamação da República', 'Nacional'),
  ('2027-11-20', 'Dia Nacional de Zumbi e da Consciência Negra', 'Nacional'),
  ('2027-12-25', 'Natal', 'Nacional');
