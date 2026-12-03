-- =====================================================================
-- 0006: dados de referência dos módulos (regras de aviso, plano de contas,
-- régua de cobrança, radar e modelos de documento). Editáveis na tela.
-- =====================================================================

insert into public.regras_aviso (tipo, descricao, prioridade, destinatarios) values
  ('saldo_contrato',      'Saldo do contrato atingiu 70/85/95/100%',            'Alta',    '{"perfis": ["ADM", "GERENTE"]}'),
  ('vigencia_contrato',   'Vigência do contrato vencendo (90/60/30/15 dias)',   'Alta',    '{"perfis": ["ADM", "GERENTE"]}'),
  ('renovacao',           'Renovação iniciada automaticamente',                 'Alta',    '{"perfis": ["ADM", "GERENTE"]}'),
  ('aditivo_limite',      'Aditivos acima do limite legal (25%)',                'Alta',    '{"perfis": ["ADM"]}'),
  ('empenho_baixo',       'Empenho com saldo abaixo de 20%',                     'Alta',    '{"perfis": ["ADM", "GERENTE"]}'),
  ('medicao_gerada',      'Medição criada pelo gatilho de faturamento',          'Média',   '{"perfis": ["ADM", "GERENTE"]}'),
  ('medicao_contestada',  'Medição contestada pelo fiscal',                      'Alta',    '{"perfis": ["ADM", "GERENTE"]}'),
  ('preventiva',          'Manutenção preventiva próxima (data ou páginas)',     'Alta',    '{"perfis": ["ADM", "GERENTE", "SUPORTE"]}'),
  ('maquina_ociosa',      'Máquina ativa sem apontamento',                       'Média',   '{"perfis": ["ADM", "GERENTE"]}'),
  ('leitura_contador',    'Leitura de contador divergente',                      'Média',   '{"perfis": ["ADM", "GERENTE"]}'),
  ('lote_parado',         'Lote parado na mesma etapa',                          'Média',   '{"perfis": ["ADM", "GERENTE", "SUPORTE"]}'),
  ('certidao_vencendo',   'Certidão vencendo (30/15/5 dias)',                    'Alta',    '{"perfis": ["ADM", "GERENTE"]}'),
  ('certidao_licitacao',  'Certidão vence antes da abertura de uma licitação',   'Crítica', '{"perfis": ["ADM", "GERENTE"]}'),
  ('sessao_licitacao',    'Sessão de licitação próxima (1 dia, 2 h, 15 min)',    'Crítica', '{"perfis": ["ADM", "GERENTE"]}'),
  ('prazo_licitacao',     'Prazo de esclarecimento, impugnação ou recurso',      'Alta',    '{"perfis": ["ADM", "GERENTE"]}'),
  ('licitacao_aderente',  'Licitação nova com nota de aderência alta',           'Alta',    '{"perfis": ["ADM", "GERENTE"]}'),
  ('preco_minimo',        'Preço mínimo de licitação aguardando aprovação',      'Alta',    '{"perfis": ["ADM"]}'),
  ('desconto_proposta',   'Desconto de proposta aguardando aprovação',           'Alta',    '{"perfis": ["ADM"]}'),
  ('pagar_hoje',          'Conta a pagar vence hoje',                            'Média',   '{"perfis": ["ADM"]}'),
  ('pagar_atraso',        'Conta a pagar em atraso',                             'Alta',    '{"perfis": ["ADM"]}'),
  ('receber_atraso',      'Conta a receber em atraso',                           'Alta',    '{"perfis": ["ADM", "GERENTE"]}'),
  ('regua_cobranca',      'Etapa da régua de cobrança',                          'Média',   '{"perfis": ["ADM"]}'),
  ('caixa_negativo',      'Saldo de caixa previsto negativo',                    'Crítica', '{"perfis": ["ADM"]}'),
  ('atestado',            'Atestado de capacidade técnica gerado',               'Média',   '{"perfis": ["ADM", "GERENTE"]}'),
  ('portal_solicitacao',  'Nova solicitação pelo portal do cliente',             'Média',   '{"perfis": ["ADM", "GERENTE"]}'),
  ('portal_aceite',       'Fiscal respondeu medição pelo portal',                'Alta',    '{"perfis": ["ADM", "GERENTE"]}');

insert into public.categorias_financeiras (nome, tipo, grupo_dre) values
  ('Serviços de digitalização', 'receita', 'Receita bruta'),
  ('Locação de equipamentos', 'receita', 'Receita bruta'),
  ('Impostos sobre faturamento', 'despesa', 'Impostos sobre receita'),
  ('Folha de pagamento — operação', 'despesa', 'Custos diretos'),
  ('Manutenção de máquinas', 'despesa', 'Custos diretos'),
  ('Aluguel de máquinas', 'despesa', 'Custos diretos'),
  ('Deslocamento e diárias', 'despesa', 'Custos diretos'),
  ('Materiais e insumos', 'despesa', 'Custos diretos'),
  ('Aluguel e condomínio', 'despesa', 'Despesas administrativas'),
  ('Software e internet', 'despesa', 'Despesas administrativas'),
  ('Contabilidade e jurídico', 'despesa', 'Despesas administrativas'),
  ('Folha administrativa', 'despesa', 'Despesas administrativas'),
  ('Garantias e taxas de licitação', 'despesa', 'Despesas comerciais'),
  ('Marketing e viagens comerciais', 'despesa', 'Despesas comerciais'),
  ('Tarifas bancárias e juros', 'despesa', 'Resultado financeiro');

insert into public.centros_custo (nome) values ('Administrativo'), ('Comercial'), ('Produção — sede DigitalGov');

insert into public.regua_cobranca (dias_relativos, canal, modelo_mensagem) values
  (-3, 'E-mail', 'Prezado(a) {{cliente}}, lembramos que a nota fiscal vence em {{vencimento}}. Segue boleto/Pix em anexo.'),
  (0, 'E-mail', 'Prezado(a) {{cliente}}, a nota fiscal vence hoje ({{vencimento}}).'),
  (3, 'Aviso interno', 'Ligar para o financeiro de {{cliente}}: nota vencida em {{vencimento}}.'),
  (10, 'E-mail', 'Prezado(a) {{cliente}}, identificamos pendência vencida em {{vencimento}}. Pedimos a gentileza de verificar.'),
  (30, 'Aviso interno', 'Escalar cobrança de {{cliente}} (30 dias de atraso).');

insert into public.fontes_licitacao (nome, tipo, url) values
  ('PNCP — Portal Nacional de Contratações Públicas', 'api', 'https://pncp.gov.br/api/consulta/v1/contratacoes/publicacao'),
  ('Compras.gov.br', 'pagina', 'https://www.gov.br/compras/pt-br');
update public.fontes_licitacao set ativa = false where nome = 'Compras.gov.br';

insert into public.palavras_chave (termo, peso, negativa, grupo) values
  ('digitalização', 40, false, 'Objeto'), ('digitalizacao', 40, false, 'Objeto'), ('gestão eletrônica de documentos', 30, false, 'Objeto'),
  ('GED', 20, false, 'Objeto'), ('microfilmagem', 25, false, 'Objeto'), ('indexação', 15, false, 'Objeto'),
  ('acervo', 15, false, 'Objeto'), ('arquivo', 10, false, 'Objeto'), ('escaneamento', 30, false, 'Objeto'),
  ('guarda de documentos', 10, false, 'Objeto'), ('obra', 30, true, 'Excluir'), ('pavimentação', 50, true, 'Excluir'),
  ('medicamentos', 50, true, 'Excluir'), ('gêneros alimentícios', 50, true, 'Excluir');

insert into public.modelos_relatorio (chave, nome, categoria, variaveis, conteudo) values
('boletim_medicao', 'Boletim de medição', 'Medições',
 '["empresa_nome","empresa_cnpj","cliente_nome","cliente_cnpj","contrato_numero","empenho_numero","periodo","medicao_codigo","itens_tabela","paginas_contratadas","paginas_medidas_acumulado","paginas_medidas_agora","saldo_paginas","valor_bruto","glosas","retencoes","valor_liquido","fiscal_nome","data_hoje"]',
 '<h1>Boletim de Medição {{medicao_codigo}}</h1>
<p><strong>{{empresa_nome}}</strong> — CNPJ {{empresa_cnpj}}<br>Contratante: <strong>{{cliente_nome}}</strong> — CNPJ {{cliente_cnpj}}</p>
<p>Contrato nº {{contrato_numero}} · Empenho {{empenho_numero}} · Período {{periodo}}</p>
{{itens_tabela}}
<h2>Resumo do saldo</h2>
<table><tr><th>Contratado</th><th>Medido acumulado</th><th>Medido agora</th><th>Saldo</th></tr>
<tr><td>{{paginas_contratadas}}</td><td>{{paginas_medidas_acumulado}}</td><td>{{paginas_medidas_agora}}</td><td>{{saldo_paginas}}</td></tr></table>
<h2>Totais</h2>
<table><tr><td>Valor bruto</td><td>{{valor_bruto}}</td></tr><tr><td>Glosas</td><td>{{glosas}}</td></tr>
<tr><td>Retenções</td><td>{{retencoes}}</td></tr><tr><th>Valor líquido</th><th>{{valor_liquido}}</th></tr></table>
<div class="assinaturas"><div>Responsável {{empresa_nome}}</div><div>Fiscal do contrato<br>{{fiscal_nome}}</div></div>
<p class="data">{{data_hoje}}</p>'),
('proposta_comercial', 'Proposta comercial', 'Comercial',
 '["empresa_nome","empresa_cnpj","proposta_codigo","cliente_nome","contato_nome","data","validade","itens_tabela","valor_total","condicoes_pagamento","prazo_execucao","observacoes"]',
 '<h1>Proposta Comercial {{proposta_codigo}}</h1>
<p><strong>{{empresa_nome}}</strong> — CNPJ {{empresa_cnpj}}</p>
<p>A/C: {{contato_nome}} — {{cliente_nome}}<br>Data: {{data}} · Validade: {{validade}}</p>
<p>Apresentamos nossa proposta para prestação de serviços de digitalização de documentos, conforme itens abaixo.</p>
{{itens_tabela}}
<p><strong>Valor total: {{valor_total}}</strong></p>
<p>Condições de pagamento: {{condicoes_pagamento}}<br>Prazo de execução: {{prazo_execucao}}</p>
<p>{{observacoes}}</p>
<div class="assinaturas"><div>{{empresa_nome}}</div></div>'),
('termo_recebimento', 'Termo de recebimento de caixas', 'Produção',
 '["empresa_nome","protocolo","data","cliente_nome","contrato_numero","caixas","descricao","recebido_de","recebido_por","lotes_lista"]',
 '<h1>Termo de Recebimento — Protocolo {{protocolo}}</h1>
<p>Em {{data}}, {{empresa_nome}} recebeu de <strong>{{recebido_de}}</strong> ({{cliente_nome}}), no âmbito do contrato {{contrato_numero}},
<strong>{{caixas}}</strong> caixa(s) contendo: {{descricao}}.</p>
<p>Lotes gerados: {{lotes_lista}}</p>
<div class="assinaturas"><div>Entregue por<br>{{recebido_de}}</div><div>Recebido por<br>{{recebido_por}}</div></div>'),
('atestado_capacidade', 'Atestado de capacidade técnica', 'Licitações',
 '["cliente_nome","cliente_cnpj","empresa_nome","empresa_cnpj","contrato_numero","objeto","periodo","paginas","data_hoje"]',
 '<h1>Atestado de Capacidade Técnica</h1>
<p>Atestamos, para os devidos fins, que <strong>{{empresa_nome}}</strong>, CNPJ {{empresa_cnpj}}, prestou a <strong>{{cliente_nome}}</strong>,
CNPJ {{cliente_cnpj}}, por meio do contrato nº {{contrato_numero}}, no período de {{periodo}}, os serviços de: {{objeto}},
totalizando <strong>{{paginas}}</strong> páginas digitalizadas, de forma satisfatória, nada constando que desabone sua conduta técnica.</p>
<p class="data">{{data_hoje}}</p>
<div class="assinaturas"><div>Gestor do contrato — {{cliente_nome}}</div></div>'),
('relatorio_contrato', 'Relatório de execução do contrato', 'Contratos',
 '["contrato_numero","cliente_nome","vigencia","paginas_contratadas","paginas_aditivos","paginas_consumidas","saldo_paginas","pct_consumido","previsao_termino","data_hoje"]',
 '<h1>Execução do contrato {{contrato_numero}}</h1>
<p>{{cliente_nome}} · Vigência {{vigencia}}</p>
<table><tr><th>Contratadas</th><th>Aditivos</th><th>Consumidas</th><th>Saldo</th><th>% consumido</th><th>Previsão de término</th></tr>
<tr><td>{{paginas_contratadas}}</td><td>{{paginas_aditivos}}</td><td>{{paginas_consumidas}}</td><td>{{saldo_paginas}}</td><td>{{pct_consumido}}</td><td>{{previsao_termino}}</td></tr></table>
<p class="data">{{data_hoje}}</p>');
