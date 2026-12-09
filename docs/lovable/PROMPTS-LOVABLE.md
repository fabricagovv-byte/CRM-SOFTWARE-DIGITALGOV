# DigitalGov CRM: prompts para o Lovable (versão colorida)

Este arquivo recria o CRM da DigitalGov no **Lovable** em 14 prompts. Ele tem o mesmo escopo do código deste repositório (branch `crm-completo`) e o visual colorido.

## Como usar

1. Crie um projeto novo no Lovable e **ative o Lovable Cloud** (banco Supabase com login, RLS, arquivos e Edge Functions).
2. Cole **um prompt por vez**, na ordem. Espere o Lovable terminar e teste antes de mandar o próximo. Prompts grandes demais de uma vez costumam sair incompletos.
3. Depois de cada prompt, faça o **teste de persistência**: cadastre algo, recarregue a página e confira se o dado continua lá e se os totais mudaram.
4. **Chaves de API** (IA, e-mail, NFS-e, boleto) vão em **Cloud → Secrets**. Nunca cole uma chave dentro de um prompt.
5. Se algo sair errado, responda com o problema exato, por exemplo: "o saldo do contrato não desconta a produção aprovada; corrija a função do saldo".

---

## Prompt 0: base, design colorido, login e perfis

```text
Construa um CRM INTERNO (não é site, não é landing page) para a DIGITALGOV, empresa de digitalização de documentos que atende órgãos públicos (prefeituras, câmaras, secretarias, autarquias) e empresas privadas. Tudo em português do Brasil.

REGRAS GERAIS
- Nada de dados fixos no código: tudo vem do banco (Lovable Cloud / Supabase).
- Sem página pública, sem marketing, meta robots noindex. Ao abrir vai para o login; após o login abre o dashboard do perfil.
- Segurança aplicada NO BANCO com RLS por perfil, não só escondendo botões.
- Excluir = arquivar (campo arquivado). Exclusão definitiva só ADM. Toda alteração vai para log_auditoria (trigger).
- Toda tabela tem: id uuid, criado_em, criado_por, atualizado_em, atualizado_por, arquivado.
- Datas dd/mm/aaaa, moeda R$ 1.234,56, números com algarismos tabulares.

PERFIS (tabela usuarios ligada ao auth: nome, email, perfil ADM|GERENTE|SUPORTE, meta_diaria_paginas, ativo, dois_fatores, ultimo_acesso)
- ADM: tudo, inclusive configurações, usuários, integrações e auditoria. 2 fatores obrigatório.
- GERENTE: opera e vende; não vê caixa geral, bancos, DRE nem contas a pagar.
- SUPORTE: operadores; NÃO vê nenhum valor em R$ (tela, relatório, exportação).
- Tabelas permissoes (perfil, modulo, ver, criar, editar, arquivar, aprovar) e limites_aprovacao (perfil, tipo desconto|preco_minimo|medicao|conta_pagar, valor_limite), editáveis pelo ADM numa tela de matriz.
- Tabela modulos (codigo, nome, grupo, rota, icone, ordem) alimenta o menu; só aparecem os módulos permitidos.
- Bloqueio após 5 tentativas de senha, sessão que expira, termo de confidencialidade (LGPD) aceito no primeiro acesso, troca de senha obrigatória no primeiro acesso.

DESIGN COLORIDO (muito importante)
- Fonte Inter. Fundo da área de trabalho #F8FAFC, cartões brancos com borda #E2E8F0, cantos 10px, sombras leves. Modo escuro completo (alternar no menu do usuário e salvar a preferência no usuário).
- CADA GRUPO DO MENU TEM UMA COR, usada no menu, no cabeçalho da página, na aba ativa, nos títulos dos cartões e nos destaques:
  - Visão geral: índigo #6366F1 (gradiente índigo → azul → céu #38BDF8)
  - Comercial: fúcsia #D946EF (gradiente fúcsia → roxo #A855F7 → violeta #8B5CF6)
  - Contratos: azul #2563EB (gradiente azul → #3B82F6 → ciano #22D3EE)
  - Operação: verde #10B981 (gradiente esmeralda → teal #14B8A6 → ciano)
  - Financeiro: âmbar #F59E0B (gradiente âmbar → laranja #F97316 → rosa #F43F5E)
  - Relatórios: ciano #06B6D4 (gradiente ciano → céu → índigo)
  - Administração: rosa #F43F5E (gradiente rosa → pink #EC4899 → fúcsia)
- Menu lateral (240px, recolhível só com ícones; vira gaveta no celular): título do grupo em maiúsculas na cor do grupo com uma bolinha colorida; cada item tem o ícone dentro de um quadradinho arredondado com fundo claro da cor do grupo; o item ativo fica com fundo suave da cor e texto em negrito.
- Faixa de 4px no topo da tela com o gradiente do grupo da página atual.
- Título da página em negrito 24px com um traço de 64x4px em gradiente logo abaixo; caminho (breadcrumb) acima.
- Botão principal com gradiente azul #2563EB → índigo #4F46E5 → violeta #7C3AED e sombra colorida; botão de perigo gradiente rosa → vermelho; botão de sucesso esmeralda → teal.
- Cartões: título com uma barrinha vertical em gradiente da cor do grupo à esquerda.
- Indicadores (KPIs): cartão com faixa de 6px em gradiente no topo, ícone dentro de um quadradinho colorido, valor grande; cada indicador ganha uma cor diferente da paleta (azul, fúcsia, verde, âmbar, ciano, rosa, índigo), fixa pelo nome. Valor em vermelho quando crítico, laranja quando alerta, verde quando ok.
- Abas: a ativa tem borda inferior, texto e fundo suave na cor do grupo.
- Quadros Kanban: cada coluna com fundo suave de uma cor da paleta e faixa de gradiente no topo; título da coluna na cor.
- Etiquetas de status SEMPRE com texto (nunca só cor): verde = ativo/aprovado/pago/ganha; azul = em andamento/enviado; amarelo = pendente/atenção; laranja = alerta alto; vermelho = crítico/atrasado/reprovado; cinza = encerrado/cancelado/arquivado.
- Login com fundo em gradiente suave (índigo-100 → fúcsia-50 → ciano-100) e cartão com faixa colorida no topo.
- Gráficos: barras com cantos arredondados de 4px, linha de meta tracejada cinza, legenda + rótulo no fim de cada linha, tooltip ao passar o mouse; nunca dois eixos Y.

LAYOUT FIXO
- Barra superior: busca global (clientes, contratos, lotes, notas, licitações; atalho Ctrl+K), botão "+ Novo" (Cliente, Contrato, Registrar produção, Tarefa, Usuário), sino de avisos com contador (vermelho se houver crítico), botão do assistente (ícone de brilho fúcsia), nome/perfil e menu (Meu perfil, Modo escuro, Sair).

PADRÕES DE TELA (criar componentes reutilizáveis)
- LISTA: busca, painel de filtros, chips dos filtros ativos, colunas configuráveis, ordenação, paginação 25/50/100, seleção múltipla com ações em lote, exportar Excel, "+ Novo", linha clicável abre o detalhe, estado vazio com botão "Cadastrar o primeiro", esqueleto ao carregar.
- FORMULÁRIO: painel lateral (rápidos) ou página (grandes), seções com título, obrigatórios com *, validação em tempo real de CPF/CNPJ, e-mail, telefone, CEP (preenche endereço via BrasilAPI), datas (fim > início), valores ≥ 0; máscaras; "Salvar", "Salvar e novo", "Cancelar"; aviso ao sair com alterações; toast de sucesso.
- DETALHE: cabeçalho com código, nome, status, números principais e botões de ação; abas Dados | (abas do módulo) | Linha do tempo | Anexos (arrastar e soltar, ver PDF/imagem) | Comentários. A aba ativa fica na URL (?aba=).
- Ações importantes pedem confirmação em modal e, quando for o caso, o motivo.
- Códigos sequenciais por ano gerados no banco: CLI-0001, CT-2026-001, LOT-2026-0001, MED-2026-001, LIC-2026-001, MAQ-001, PRP-2026-001.

NESTA ETAPA CONSTRUA: login, primeiro acesso (troca de senha + termo), 2 fatores TOTP para ADM, layout colorido completo, módulo Usuários (lista, convite, perfil, meta diária, ativar/desativar, matriz de permissões, limites de aprovação), Configurações (dados da empresa, feriados, integrações, parâmetros), Auditoria (lista filtrável e imutável), Meu perfil. Os demais itens do menu aparecem com a etiqueta "em breve".
```

---

## Prompt 1: clientes

```text
Construa o módulo CLIENTES (grupo Comercial, cor fúcsia), usando os padrões de lista/formulário/detalhe já criados.

Tabelas: clientes (codigo CLI-0001, tipo_pessoa, cnpj_cpf único, razao_social, nome_fantasia, tipo público/privado, esfera municipal/estadual/federal, poder executivo/legislativo/judiciário/autarquia, cep, endereco, cidade, uf, responsavel_id, origem, status Prospect|Ativo|Inativo); contatos (cliente_id, nome, cargo, setor, email, telefone, whatsapp, papel gestor|fiscal|financeiro|outro, principal); interacoes (cliente_id, contato_id, tipo ligação|e-mail|reunião|visita|WhatsApp, data_hora, resumo, proximo_passo, data_proximo_passo, usuario_id).

- Botão "Consultar" ao lado do CNPJ preenche razão social e endereço pela BrasilAPI; CEP preenche o endereço.
- Detalhe do cliente: aba Resumo com indicadores coloridos (contratos ativos, páginas digitalizadas, faturado, a receber, em atraso; valores ocultos para SUPORTE) e gráfico de produção por mês; abas Contratos, Contatos, Interações, Propostas, Portal do cliente (acessos do fiscal), Linha do tempo, Anexos, Comentários.
- Ações no detalhe: "Novo contrato", "Nova proposta", "Registrar interação".
- SUPORTE só vê e registra interação.
```

## Prompt 2: contratos (com leitura de PDF por IA)

```text
Construa o módulo CONTRATOS (grupo Contratos, cor azul).

Tabelas: contratos (codigo CT-AAAA-NNN, numero, numero_processo, licitacao_id, proposta_id, modalidade, cliente_id, objeto, data_assinatura, inicio, fim, prorrogavel, paginas_contratadas, valor_pagina, valor_total, permite_excedente, valor_pagina_excedente, limite_excedente_pct, tipo_cobranca, gatilho_faturamento tipo+parâmetro (mensal no dia X | a cada N páginas | por lote entregue), dia_vencimento, prazo_pagamento_dias, exige_aceite_fiscal, indice_reajuste, data_base_reajuste, codigo_servico_municipal, aliquota_iss, retencoes jsonb, gestor_contato_id, fiscal_contato_id, responsavel_id, meta_diaria, paginas_anteriores_crm, data_corte, valor_ja_faturado, valor_ja_recebido, status, contrato_anterior_id, centro_custo_id, resumo_ia); itens_contrato; aditivos (numero, tipo prazo|quantidade|valor|reajuste, data, nova_data_fim, paginas_delta, novo_valor_pagina, valor, justificativa); empenhos (numero, data, valor, dotacao, tipo, valor_utilizado).

CÁLCULOS (view contratos_saldo no banco):
- paginas_totais = contratadas + soma dos aditivos (±)
- saldo = paginas_totais − paginas_anteriores_crm − produção APROVADA no controle de qualidade
- pct_consumido, média diária dos últimos 30 dias, previsao_termino = hoje + saldo / média, dias_para_vencer, paginas_a_faturar (aprovadas e ainda não medidas) e valor a faturar.

STATUS: Rascunho → Ativo | Cancelado; Ativo → Suspenso | Em renovação | Encerrado | Cancelado; Suspenso → Ativo | Encerrado | Cancelado; Em renovação → Ativo | Renovado | Encerrado | Cancelado; Renovado → Encerrado. Mudanças por botões no detalhe, com motivo quando cancelar/suspender.

TELAS
- Lista com atalhos em chips (Ativos, Acima de 85%, Vencem em 90 dias, Em renovação) e coluna de consumo com barra colorida (verde < 70%, laranja 70–85%, vermelho > 85%).
- Novo contrato de 3 formas: manual; a partir de licitação ganha ou proposta aprovada (já preenchido); ou "Enviar PDF do contrato": uma Edge Function manda o PDF para a IA (API da Anthropic, modelo claude-opus-5-5, chave em Secrets ANTHROPIC_API_KEY), que devolve os campos e a confiança de cada um; campos com confiança < 0,7 ficam destacados em amarelo para conferência; o PDF vira anexo.
- Detalhe: números no cabeçalho (contratadas, saldo, consumo com barra, vigência e dias restantes, valor total, a faturar), banner com o resumo do contrato em linguagem simples gerado pela IA, aba Consumo com gráfico de linhas "consumido acumulado × ritmo ideal" (linha ideal tracejada) e barras de páginas por mês; abas Aditivos, Empenhos, Itens, Lotes, Medições.
- Ações: mudar status, Iniciar renovação, Montar medição, Relatório do contrato e Atestado de capacidade técnica (documentos imprimíveis a partir de modelos).
- SUPORTE vê contratos sem valores.
```

## Prompt 3: máquinas

```text
Construa o módulo MÁQUINAS (grupo Operação, cor verde).
Tabelas: maquinas (codigo MAQ-001, tipo scanner|planetário|impressora|outro, marca, modelo, serie, capacidade_hora, data_aquisicao, valor_aquisicao, fornecedor_id, garantia_ate, situacao própria|alugada, valor_aluguel, vida_util_meses, contador_inicial, contador_atual, preventiva_dias, preventiva_paginas, contrato_id, unidade, status Ativa|Em manutenção|Parada|Baixada); leituras_contador (maquina_id, data, leitura, origem manual|foto, foto_id, usuario_id); manutencoes (tipo preventiva|corretiva, problema, abertura, conclusao, tecnico, pecas, custo, horas_parada, status Aberta|Em andamento|Concluída); movimentacoes_maquina (de, para, data).
- Detalhe com gráfico de produção dos últimos 30 dias, próxima preventiva (vence por data OU por páginas, o que vier primeiro) e abas Leituras, Manutenções, Movimentações.
- "Ler contador pela foto": envia a foto para a IA (Edge Function) que devolve a leitura e a confiança; o usuário confere antes de salvar. Leitura menor que a anterior gera alerta.
- Abrir manutenção muda a máquina para "Em manutenção"; concluir volta para "Ativa".
```

## Prompt 4: produção, lotes e qualidade

```text
Construa o módulo PRODUÇÃO (grupo Operação, cor verde).
Tabelas: recebimentos (contrato_id, protocolo, data, caixas, descricao, recebido_de, recebido_por, termo); lotes (codigo LOT-AAAA-NNNN, recebimento_id, contrato_id, etapa_atual, etapa_desde, paginas_estimadas, paginas_digitalizadas, paginas_aprovadas, responsavel_id, status Em andamento|Concluído|Devolvido); etapas_lote (histórico); apontamentos (lote_id, contrato_id, maquina_id, operador_id, data, turno, paginas, imagens, horas); controle_qualidade (lote_id, data, amostra, aprovadas, reprovadas, motivos jsonb); metas (alvo contrato|maquina|operador, alvo_id, periodo, quantidade); ocorrencias (tipo, data, descricao, lote_id, maquina_id, tempo_perdido).
Etapas do lote: Recebido → Preparação → Digitalização → Indexação → Qualidade → Entrega (e Devolução).

REGRAS NO BANCO
- Não aponta produção em contrato que não está Ativo nem em máquina Em manutenção; com saldo zerado só se o contrato permitir excedente.
- O apontamento soma no contador da máquina e na meta do operador.
- Só a produção aprovada no controle de qualidade desconta o saldo do contrato e entra em medição.

TELAS
- "Registrar produção" pensada para TABLET: campo grande do código do lote (aceita leitura de QR Code pela câmera), botões grandes com as máquinas ativas, campos de páginas e horas, botão enorme "Registrar"; mostra a produção do dia × meta do operador.
- Produção com abas: Painel (indicadores coloridos do dia, gráfico diário com meta tracejada, ranking por máquina e por operador), Apontamentos, Recebimentos, Qualidade, Ocorrências, Metas.
- Lotes: alternar Quadro (Kanban colorido por etapa, arrastar muda a etapa e grava o histórico) / Lista; cartão mostra contrato, páginas digitalizadas/estimadas com barra e dias na etapa.
- Botão "Etiquetas" gera etiquetas com QR Code dos lotes para imprimir.
```

## Prompt 5: dashboards

```text
Construa o DASHBOARD por perfil (grupo Visão geral, cor índigo), com tudo calculado no banco (função RPC) e respeitando o RLS. Filtros no topo: período (de/até, padrão = mês atual), cliente e contrato.
- SUPORTE ("Meu dia"): minha produção hoje × meta (indicador colorido), lotes comigo, tarefas abertas/atrasadas, botão grande "Registrar produção", gráfico diário com meta tracejada, listas dos meus lotes, tarefas e avisos.
- ADM e GERENTE: indicadores coloridos (produção hoje, páginas no mês com variação vs. mesmo período do mês anterior, a faturar, faturado no mês, a receber com valor em atraso, saldo em caixa e margem média só ADM); avisos críticos e altos; produção diária; lotes por etapa; produção por máquina e por operador (barras horizontais); tabela de saldo dos contratos ativos (barra de consumo, previsão de término, dias para vencer); medições aguardando aprovação; licitações dos próximos 7 dias; faturamento 12 meses; receita × despesa 6 meses (2 linhas); contratos com maior margem; faturas vencidas.
- ADM: bloco recolhível "Usuários, acessos e segurança" (ativos, aguardando 1º acesso, falhas de login 24 h, alterações hoje, acessos por dia, atividade recente).
- Cada indicador e linha é clicável e leva para a lista filtrada.
```

## Prompt 6: avisos e tarefas (com rotinas agendadas)

```text
Construa a CENTRAL DE AVISOS e TAREFAS E AGENDA (grupo Visão geral).
Tabelas: regras_aviso (tipo, condicao jsonb, prioridade Crítica|Alta|Média|Baixa, destinatarios, canais, ativa); avisos (regra_id, tipo, prioridade, mensagem, tabela, registro_id, chave_unica para não duplicar, status Aberto|Resolvido, lido_por uuid[], resolvido_por, resolvido_em, comentario_resolucao, adiado_ate); tarefas (titulo, descricao, tabela, registro_id, responsavel_id, prazo, prioridade, status A fazer|Fazendo|Feita, checklist jsonb); eventos_agenda (titulo, tipo, inicio, fim, tabela, registro_id, participantes, lembrete).

ROTINAS (pg_cron ou Edge Function agendada; mensagens com números no formato brasileiro):
saldo do contrato em 70/85/95/100%; vigência em 90/60/30/15 dias (dispara renovação); manutenção preventiva próxima; máquina ociosa; lote parado na mesma etapa há mais de X dias; certidões em 30/15/5 dias e vencendo antes de uma abertura; sessão de licitação (1 dia, 2 h); contas a pagar do dia e atrasadas; faturas vencidas; empenho abaixo de 20%; fluxo de caixa com saldo negativo previsto.

TELAS
- Avisos: abas Abertos | Adiados | Resolvidos, filtro de prioridade (etiquetas coloridas), busca, "Marcar todos como lidos", Resolver (com comentário), Adiar (até uma data), link para o registro de origem. O sino da barra superior mostra o contador de não lidos (vermelho se houver crítico).
- Tarefas: abas Quadro (Kanban colorido A fazer / Fazendo / Feita; "minhas" ou "todas" para ADM/GERENTE), Agenda (calendário mensal com eventos coloridos por tipo: sessões de licitação, vencimentos, manutenções, tarefas, compromissos) e Lista. "+ Nova tarefa" em painel lateral.
```

## Prompt 7: medições e notas fiscais

```text
Construa MEDIÇÕES (grupo Contratos) e NOTAS FISCAIS (grupo Financeiro, cor âmbar).
Tabelas: medicoes (codigo MED-AAAA-NNN, contrato_id, empenho_id, periodo_inicio, periodo_fim, paginas, valor_bruto, glosas, retencoes, valor_liquido, status, aprovado_por, aceito_fiscal_em, aceito_por, motivo_contestacao); itens_medicao (tipo paginas|excedente|servico, lote_id, descricao, quantidade, valor_unitario, total); notas_fiscais (medicao_id, contrato_id, cliente_id, numero, serie, data_emissao, vencimento, codigo_servico, descricao, valor_bruto, retencoes jsonb, valor_liquido, status, pdf, xml, motivo_rejeicao, motivo_cancelamento).

REGRAS: uma página só pode estar em UMA medição; só entra produção aprovada no CQ; valor não ultrapassa o saldo do contrato nem do empenho sem autorização do ADM; o GERENTE aprova até o limite de aprovação; nota só sai de medição aprovada (e aceita pelo fiscal se o contrato exigir). A rotina de gatilho cria a medição em rascunho automaticamente.

STATUS DA MEDIÇÃO: Rascunho → Enviada para aprovação → Aprovada → Enviada ao fiscal → Aceita pelo fiscal | Contestada → Liberada para nota → Faturada → Paga; Contestada volta para Rascunho; Cancelada com motivo.
STATUS DA NOTA: Rascunho → Enviada à prefeitura | Autorizada | Cancelada; Enviada → Autorizada | Rejeitada; Rejeitada → Rascunho | Cancelada; Autorizada → Cancelada | Substituída (só ADM).

TELAS
- "Montar medição" (a partir do contrato): escolhe o período, o sistema traz os lotes com produção aprovada ainda não medida, calcula páginas, excedente, retenções (ISS e demais do contrato) e valor líquido.
- Detalhe da medição: banner de conferências (lotes com páginas sem CQ, saldo/empenho insuficiente) só enquanto Rascunho; itens editáveis só em Rascunho ("Incluir lote"); botões de status; "Gerar nota fiscal"; "Boletim de medição" imprimível a partir do modelo.
- Nota: emitir por API de NFS-e (secret) ou "Registrar nota emitida fora" (número e data → Autorizada). Nota autorizada gera a conta a receber.
```

## Prompt 8: financeiro

```text
Construa o FINANCEIRO (grupo Financeiro, cor âmbar). Só ADM vê caixa, bancos, DRE e contas a pagar; GERENTE vê contas a receber dos seus contratos.
Tabelas: categorias_financeiras (nome, tipo receita|despesa, grupo_dre), centros_custo, contas_bancarias (banco, agencia, conta, saldo_inicial, data_saldo_inicial) + view de saldo, fornecedores, contas_receber (cliente_id, contrato_id, nota_id, descricao, emissao, vencimento, valor, retencoes, valor_liquido, recebido, status Aberta|Paga parcial|Paga|Cancelada, boleto_pix jsonb, renegociada_de_id), contas_pagar (fornecedor_id, categoria_id, descricao, documento, emissao, vencimento, valor, forma_pagamento, recorrencia, status Aguardando aprovação|Aprovada|Paga|Cancelada, aprovado_por), rateios (conta_pagar_id, centro_custo_id, percentual; soma 100%), movimentos_bancarios (conta_bancaria_id, data, valor, tipo, descricao, conta_receber_id, conta_pagar_id, conciliado), regua_cobranca (dias_relativos, canal, modelo_mensagem, ativo).

TELAS
- Contas a receber: lista com dias de atraso e status colorido ("Atrasada" calculado); baixa total/parcial (gera movimento bancário), renegociar (gera nova conta ligada); aba Régua de cobrança.
- Contas a pagar: aprovação conforme limite, baixa, rateio por centro de custo em modal, abas Fornecedores, Categorias, Centros de custo.
- Bancos: contas e saldos, movimentos, transferência entre contas, Conciliação: importar OFX/CSV e o sistema sugere o casamento com contas a receber/pagar.
- Fluxo de caixa: indicadores coloridos, gráfico de saldo projetado 90 dias, tabela por conta.
- DRE gerencial mensal e acumulada (grupos recolhíveis) e margem por contrato (receita − custos rateados).
```

## Prompt 9: renovações

```text
Construa RENOVAÇÕES (grupo Contratos).
Tabela renovacoes (contrato_id, motivo Saldo|Vigência, data_gatilho, sugestao jsonb, proposta_id, status Pendente|Proposta enviada|Aprovada aditivo|Aprovada novo contrato|Haverá nova licitação|Recusada, responsavel_id).
- A rotina de saldo/vigência cria a renovação, uma tarefa para o responsável e muda o contrato para "Em renovação".
- A sugestão é calculada no banco a partir do consumo real dos últimos 12 meses + margem e do índice de reajuste: nova vigência (início/fim), páginas sugeridas, valor por página reajustado, média mensal, total consumido e valor total estimado.
- Detalhe com a sugestão em destaque e ações: Aprovar por aditivo (cria o aditivo), Novo contrato (cria contrato vinculado ao anterior), Proposta enviada, Haverá nova licitação, Recusada.
```

## Prompt 10: comercial e licitações

```text
Construa o COMERCIAL e as LICITAÇÕES (grupo Comercial, cor fúcsia).
Tabelas: oportunidades (cliente_id, titulo, etapa_funil Prospecção|Qualificação|Proposta|Negociação|Ganho|Perdido, valor_estimado, paginas_estimadas, responsavel_id, motivo_perda); propostas (codigo PRP-AAAA-NNN, cliente_id, oportunidade_id, licitacao_id, data, validade, valor_total, status Rascunho|Enviada|Aprovada|Recusada|Expirada) + itens_proposta; simulacoes (entrada jsonb, resultado jsonb); fontes_licitacao, palavras_chave (termo, peso, negativa), licitacoes (codigo LIC-AAAA-NNN, orgão, edital, processo, modalidade, critério, portal, link, objeto, valor_estimado, paginas_estimadas, uf, cidade, datas de publicação/esclarecimento/impugnação/abertura, nota_aderencia, status, preco_ideal, preco_minimo, resultado, vencedor, valor_vencedor, motivo_perda), analises_edital, checklist_licitacao, lances, concorrentes, certidoes (tipo, órgão, número, emissão, validade), atestados.

- Funil: Kanban colorido; arrastar para "Perdido" pede o motivo; "Ganho" sugere criar proposta/contrato.
- Simulador de preço: entradas (páginas, prazo, máquinas, operadores, custos, impostos, margem; parâmetros padrão nas configurações, ADM pode sobrescrever) → custo por página, preço por página, preço mínimo e valor total; salvar na proposta ou na licitação.
- Propostas: detalhe com status, duplicar, documento "Proposta comercial" imprimível, "Criar contrato" quando aprovada. Desconto acima do limite do perfil exige aprovação.
- Licitações com abas: Radar (caixa de entrada com triagem Analisar/Participar/Talvez/Descartar e botão "Buscar agora" — Edge Function agendada a cada 4 h consulta a API do PNCP, aplica palavras-chave, remove duplicadas e calcula a nota de aderência), Quadro (Kanban colorido por status), Calendário, Todas, Certidões (situação com cores), Atestados, Concorrentes (estatísticas), Radar: configuração.
- Detalhe da licitação: nota de aderência em círculo colorido, abas Análise do edital (enviar PDF → IA resume, lista exigências e riscos e explica a nota), Sessão e lances, Preço (simulador), Checklist de documentos; resultado Ganha → "Criar contrato" com um clique; Perdida/Desclassificada pede vencedor, valor e motivo.
- O sistema PREPARA a participação, mas NUNCA envia proposta nem dá lance sozinho no portal.
```

## Prompt 11: relatórios, modelos e importação

```text
Construa RELATÓRIOS (grupo Relatórios, cor ciano) e IMPORTAÇÃO (grupo Administração).
- Catálogo de relatórios por categoria: Produção diária, Produtividade por operador, Saldo de contratos, Contratos a vencer, Medições do período, Notas fiscais emitidas, Contas a receber em aberto, Margem por contrato, Desempenho em licitações, Máquinas e manutenções, Controle de qualidade. Cada um tem os filtros que fazem sentido (período, cliente, contrato, operador, máquina), mostra a tabela na tela com linha de totais, exporta Excel e envia por e-mail (planilha anexa). Relatórios com R$ não aparecem para SUPORTE.
- Modelos de documento (só ADM edita): boletim de medição, proposta comercial, termo de recebimento, atestado de capacidade técnica, relatório do contrato. Editor HTML com variáveis {{nome_variavel}}, prévia ao lado com dados reais (variável sem dado fica destacada em amarelo), cada gravação cria uma nova versão.
- Agendados: relatório + filtros + frequência + destinatários, enviado por e-mail pela rotina.
- Importação (assistente em 4 passos: tipo de dado → planilha → conferência → concluído): clientes, contatos, contratos, máquinas, apontamentos históricos, contas a receber/pagar. Baixar modelo Excel; enviar XLSX/CSV; conferência linha a linha com OK / Erro (motivo) / Duplicada SEM gravar; confirmar importa só as linhas OK; histórico das importações.
```

## Prompt 12: portal do cliente e assistente

```text
Construa o PORTAL DO CLIENTE e o ASSISTENTE.
PORTAL (/portal, login próprio separado da equipe; tabela usuarios_portal: cliente_id, nome, email, senha, ativo; o acesso e a senha são gerados pela equipe na aba "Portal do cliente" do detalhe do cliente):
- Visual colorido próprio: faixa em gradiente esmeralda → ciano → azul no topo, fundo em gradiente suave.
- O fiscal vê SOMENTE os dados do próprio cliente (funções security definer): contratos com barra de consumo, saldo, vigência e previsão de término; páginas digitalizadas por mês; medições com "Boletim", "Aceitar" e "Contestar" (motivo obrigatório; gera aviso para a equipe e muda o status); notas autorizadas e faturas (com "Vencida" em vermelho); solicitações (nova solicitação com contrato opcional, assunto e mensagem; a equipe responde pelo CRM).
ASSISTENTE (botão de brilho fúcsia na barra superior abre um painel de chat no canto):
- Edge Function com a API da Anthropic (modelo claude-opus-5-5, chave em Secrets) com ferramentas que consultam o banco COM AS PERMISSÕES DE QUEM PERGUNTA (produção, saldo de contratos, a faturar, a receber, licitações da semana, medições).
- Só consulta, nunca altera; responde em português, curto, com números no formato brasileiro; sugestões de perguntas prontas; se a IA não estiver configurada, mostra um aviso para o ADM cadastrar a chave.
```

## Prompt 13: dados de exemplo e revisão final

```text
Cadastre DADOS DE EXEMPLO direto no banco (migração/seed, nunca no código):
3 usuários (ADM, GERENTE, SUPORTE com meta de 6.000 páginas/dia); 3 clientes públicos e 1 privado com gestor e fiscal; 4 contratos (1 importado com histórico anterior ao CRM, 1 com 92% consumido, 1 em renovação, 1 com produção pronta para faturar); 2 empenhos e 1 aditivo; 6 máquinas (1 em manutenção) com leituras; 60 dias de apontamentos; lotes em todas as etapas com controle de qualidade; 3 medições (rascunho, aguardando aceite, faturada); 2 notas; contas a receber (1 atrasada); 10 contas a pagar; 5 licitações (nova no radar, em preparação com checklist, sessão amanhã, ganha, perdida); 6 certidões (1 vencendo); 3 atestados; regras de aviso padrão; modelos de documento prontos; 1 acesso de portal para o fiscal de um cliente.

Depois revise o sistema inteiro:
1. Entre com cada perfil e confirme que o menu, os valores em R$ e as ações respeitam a matriz de permissões (teste também acessando a URL direto).
2. Teste de persistência em cada módulo: cadastrar → recarregar → o dado continua e os totais do dashboard mudaram.
3. Fluxo completo: apontar produção → aprovar no CQ → saldo do contrato cai → montar medição → aprovar → fiscal aceita no portal → gerar nota → conta a receber → baixa → caixa e DRE atualizados.
4. Confira o visual colorido em todas as telas, no modo claro e no escuro, no desktop, tablet e celular.
```

---

### Observações

- O Lovable usa **Supabase**. No repositório deste projeto o mesmo sistema roda em **Node (Fastify) + PostgreSQL próprio**. A pasta `db/migrations` tem todas as tabelas, funções, views e regras de RLS e pode servir de referência se o Lovable errar alguma regra.
- Integrações que dependem de contrato com terceiros (NFS-e, boleto/Pix, WhatsApp, assinatura eletrônica) ficam com a alternativa manual até as chaves serem cadastradas em Secrets.
