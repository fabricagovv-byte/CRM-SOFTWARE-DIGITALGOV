# DIGITALGOV CRM — ROTEIRO MESTRE COMPLETO

> Este é o roteiro único do sistema. Ele tem duas partes:
> - **PARTE A — Instruções gerais, regras, perfis, banco de dados, automações e entrega.**
> - **PARTE B — Design e detalhamento de cada módulo (telas, campos, status, ações, cálculos).**
>
> Como usar: envie primeiro a PARTE A inteira e depois um módulo da PARTE B por vez, na ordem do item A.12. Em cada envio, diga: "Implemente exatamente isto, ligado ao banco de dados, seguindo a Parte A e a Parte 0 de design."

---

# PARTE A — INSTRUÇÕES GERAIS

## A.1 Papel e objetivo
Você é um engenheiro de software sênior, especialista em CRM/ERP. Construa um **CRM interno, funcional e integrado** para a **DIGITALGOV**, empresa de **digitalização de documentos** que atende principalmente órgãos públicos (prefeituras, câmaras, secretarias, autarquias) e também empresas privadas.

O sistema é usado todos os dias pela equipe para **cadastrar, registrar, aprovar, calcular e acompanhar**. Ele NÃO é um site, uma vitrine nem uma landing page.

## A.2 O que este sistema NÃO pode ser (regras anti-site)
- Proibido usar dados fixos no código (arrays de exemplo, números digitados à mão, datas fixas). **Tudo vem do banco de dados.**
- Proibido ter página pública, banner, textos de marketing ou meta tags de redes sociais (og:, twitter:). Use `noindex`.
- Ao abrir, vai para o **login**; após o login, abre o **dashboard do perfil**.
- O perfil vem do cadastro do usuário no banco, não de um seletor na tela.
- A segurança é aplicada **no banco** (regras por perfil / RLS), não apenas escondendo elementos na tela.
- Toda tela de módulo tem lista, botão "+ Novo", formulário que salva, detalhe e ações.
- Teste obrigatório: cadastrar → fechar a página → abrir de novo → o dado continua lá e os totais mudaram.

## A.3 Fluxo integrado do negócio
```
Radar de licitações / Venda direta
        ↓
Licitação ganha ou proposta aprovada → CONTRATO (franquia de páginas + valor por página)
        ↓
Recebimento de caixas → LOTES → etapas (preparação, digitalização, indexação, qualidade, entrega, devolução)
        ↓
APONTAMENTO DE PRODUÇÃO (lote + máquina + operador + páginas)
        ↓                      ↓                         ↓
desconta o saldo do      soma no contador          atualiza metas e
contrato (após           da máquina                produtividade
aprovação na qualidade)
        ↓
Gatilho de faturamento → MEDIÇÃO → aprovação interna → aceite do fiscal → NOTA FISCAL → CONTA A RECEBER → boleto/Pix → baixa
        ↓
Saldo em 70/85/95/100% ou vigência vencendo → AVISOS → RENOVAÇÃO (proposta automática → aditivo ou novo contrato / nova licitação)
        ↓
Tudo alimenta: FINANCEIRO (caixa, DRE, margem por contrato), RELATÓRIOS e DASHBOARDS
```

## A.4 Perfis de acesso (3 internos + portal do cliente)

| Módulo | ADM | GERENTE | SUPORTE |
|---|---|---|---|
| Dashboard | Geral da empresa | Operação e comercial | Pessoal ("Meu dia") |
| Clientes | Total | Total | Ver + registrar interação |
| Funil / Propostas / Simulador | Total | Total | — |
| Licitações | Total | Total | Só tarefas atribuídas |
| Contratos | Total | Total | Ver sem valores |
| Produção / Lotes / Qualidade | Total | Total | Apontar e mover etapas |
| Máquinas / Manutenção | Total | Total | Leitura, chamado, ocorrência |
| Avisos | Todos | Da equipe | Os seus |
| Tarefas / Agenda | Todas | Da equipe | As suas |
| Medições | Total | Gera e aprova até o limite | — |
| Notas fiscais | Total (inclui cancelar) | Solicita / emite se liberado | — |
| Contas a receber | Total | Ver dos seus contratos | — |
| Contas a pagar / Caixa / Bancos / DRE | Total | — | — |
| Relatórios | Todos | Operacionais e comerciais | Produção própria |
| Importação | Total | — | — |
| Usuários / Configurações / Auditoria | Total | — | — |

- **ADM:** dono/diretoria. Acesso total e exclusivo às configurações, aos usuários, às integrações e à auditoria.
- **GERENTE:** opera e vende. Não vê caixa geral, DRE, contas bancárias nem folha.
- **SUPORTE:** atendimento e operadores. Não vê valores em R$ em nenhuma tela, relatório ou exportação.
- **CLIENTE (portal externo):** vê apenas os próprios contratos, saldos, produção, medições (aceita/contesta), notas e boletos.
- O ADM pode ajustar a matriz e os **limites de aprovação** (desconto, preço mínimo de licitação, valor de medição, valor de conta a pagar).

## A.5 Regras de negócio globais
1. **Saldo do contrato** = páginas contratadas + aditivos (±) – páginas anteriores ao CRM – produção aprovada.
2. Só a produção **aprovada no controle de qualidade** desconta o saldo e entra em medição.
3. Uma página só pode estar em **uma** medição; páginas faturadas nunca são cobradas de novo.
4. Não se aponta produção em contrato que não esteja ativo, nem em máquina em manutenção. Com saldo zerado, só se o contrato permitir excedente.
5. Medição só vira nota depois de aprovada (e aceita pelo fiscal, se o contrato exigir).
6. Faturamento não ultrapassa o saldo do contrato nem o saldo do empenho sem autorização do ADM.
7. A manutenção preventiva vence por data **ou** por páginas, o que vier primeiro.
8. Licitação ganha e proposta aprovada viram contrato com um clique; renovação aprovada vira aditivo ou contrato vinculado.
9. O sistema **prepara** a participação em licitações, mas **nunca envia proposta nem dá lance sozinho** no portal.
10. Excluir = arquivar. Exclusão definitiva só para o ADM. Toda alteração vai para a auditoria.
11. Códigos sequenciais por ano: CLI-0001, CT-2026-001, LOT-2026-0001, MED-2026-001, NF (número da prefeitura), LIC-2026-001, MAQ-001, PRP-2026-001.
12. Datas no formato dd/mm/aaaa, moeda R$, dias úteis considerando os feriados cadastrados.

## A.6 Dicionário do banco de dados (tabelas e campos principais)
> Todas as tabelas têm: `id`, `criado_em`, `criado_por`, `atualizado_em`, `atualizado_por`, `arquivado` (sim/não).

**Acesso e configuração**
- `usuarios`: nome, email, perfil (ADM/GERENTE/SUPORTE), meta_diaria_paginas, ativo, dois_fatores, ultimo_acesso.
- `permissoes`: perfil, modulo, ver, criar, editar, arquivar, aprovar.
- `limites_aprovacao`: perfil, tipo (desconto/preco_minimo/medicao/conta_pagar), valor_limite.
- `configuracoes`: chave, valor (dados da empresa, parâmetros do simulador, percentuais de aviso, integrações).
- `feriados`: data, descricao, abrangencia.
- `log_auditoria`: usuario_id, tabela, registro_id, acao, valor_antes, valor_depois, ip, data_hora.

**Comercial**
- `clientes`: codigo, tipo_pessoa, cnpj_cpf, razao_social, nome_fantasia, tipo (publico/privado), esfera, poder, cep, endereco, cidade, uf, responsavel_id, origem, status.
- `contatos`: cliente_id, nome, cargo, setor, email, telefone, whatsapp, papel (gestor/fiscal/financeiro/outro), principal.
- `interacoes`: cliente_id, contato_id, tipo, data_hora, resumo, proximo_passo, data_proximo_passo, usuario_id.
- `oportunidades`: cliente_id, titulo, etapa_funil, valor_estimado, paginas_estimadas, responsavel_id, motivo_perda.
- `propostas`: codigo, cliente_id, oportunidade_id, licitacao_id, data, validade, valor_total, status, modelo_id.
- `itens_proposta`: proposta_id, servico, unidade, quantidade, valor_unitario, desconto, total.
- `simulacoes`: parâmetros de entrada (json), resultado (json), proposta_id/licitacao_id.

**Licitações**
- `fontes_licitacao`: nome, tipo (api/rss/pagina), url, ativa, ultima_busca.
- `palavras_chave`: termo, peso, negativa (sim/não), grupo.
- `licitacoes`: codigo, fonte_id, id_externo, orgao_cliente_id, numero_edital, numero_processo, modalidade, criterio, portal, link, objeto, valor_estimado, paginas_estimadas, preco_pagina_implicito, uf, cidade, data_publicacao, limite_esclarecimento, limite_impugnacao, data_abertura, nota_aderencia, status, responsavel_id, preco_ideal, preco_minimo, preco_minimo_aprovado_por, resultado, vencedor, valor_vencedor, motivo_perda.
- `analises_edital`: licitacao_id, resumo, exigencias (json), riscos (json), criterios_nota (json).
- `checklist_licitacao`: licitacao_id, item, prazo, responsavel_id, status, anexo_id.
- `lances`: licitacao_id, participante (nos/concorrente_id), valor, data_hora.
- `concorrentes`: cnpj, razao_social, observacoes.
- `atas_registro_preco`: licitacao_id, vigencia_fim, quantidade_registrada, saldo, adesoes (json).
- `certidoes`: tipo, orgao_emissor, numero, emissao, validade, anexo_id.
- `atestados`: cliente_id, contrato_id, objeto, paginas_atestadas, periodo_inicio, periodo_fim, anexo_id.

**Contratos**
- `contratos`: codigo, numero, numero_processo, licitacao_id, proposta_id, modalidade, cliente_id, objeto, data_assinatura, inicio, fim, prorrogavel, paginas_contratadas, valor_pagina, valor_total, permite_excedente, valor_pagina_excedente, limite_excedente_pct, tipo_cobranca, gatilho_faturamento (tipo + parâmetro), dia_vencimento, prazo_pagamento_dias, exige_aceite_fiscal, indice_reajuste, data_base_reajuste, codigo_servico_municipal, aliquota_iss, retencoes (json), gestor_contato_id, fiscal_contato_id, responsavel_id, local_execucao, meta_diaria, paginas_anteriores_crm, data_corte, valor_ja_faturado, valor_ja_recebido, status, contrato_anterior_id, centro_custo_id.
- `itens_contrato`: contrato_id, servico, unidade, quantidade, valor_unitario.
- `aditivos`: contrato_id, numero, tipo, data, nova_data_fim, paginas_delta, novo_valor_pagina, valor, justificativa, anexo_id.
- `empenhos`: contrato_id, numero, data, valor, dotacao, tipo, valor_utilizado.
- `renovacoes`: contrato_id, motivo, data_gatilho, proposta_id, status, responsavel_id.
- `extracoes_documento`: anexo_id, tipo_documento, campos_extraidos (json), confianca (json), revisado_por.

**Operação**
- `maquinas`: codigo, tipo, marca, modelo, serie, capacidade_hora, data_aquisicao, valor_aquisicao, fornecedor_id, garantia_ate, situacao, valor_aluguel, vida_util_meses, contador_inicial, contador_atual, preventiva_dias, preventiva_paginas, contrato_id, unidade, status.
- `leituras_contador`: maquina_id, data, leitura, origem (manual/foto), foto_id, usuario_id.
- `manutencoes`: maquina_id, tipo, problema, abertura, conclusao, tecnico, pecas, custo, horas_parada, status.
- `movimentacoes_maquina`: maquina_id, de, para, data, usuario_id.
- `recebimentos`: contrato_id, protocolo, data, caixas, descricao, recebido_de, recebido_por, termo_anexo_id.
- `lotes`: codigo, recebimento_id, contrato_id, etapa_atual, paginas_estimadas, paginas_aprovadas, responsavel_id, status.
- `etapas_lote`: lote_id, etapa, inicio, fim, responsavel_id.
- `apontamentos`: lote_id, contrato_id, maquina_id, operador_id, data, turno, paginas, imagens, horas, historico (sim/não).
- `controle_qualidade`: lote_id, data, amostra, aprovadas, reprovadas, motivos (json), usuario_id.
- `metas`: alvo (contrato/maquina/operador), alvo_id, periodo, quantidade.
- `ocorrencias`: tipo, data, descricao, lote_id, maquina_id, tempo_perdido, fotos.

**Faturamento e financeiro**
- `medicoes`: codigo, contrato_id, empenho_id, periodo_inicio, periodo_fim, valor_bruto, glosas, retencoes, valor_liquido, status, aprovado_por, aceito_fiscal_em, motivo_contestacao.
- `itens_medicao`: medicao_id, tipo (paginas/excedente/servico), lote_id, descricao, quantidade, valor_unitario, total.
- `notas_fiscais`: medicao_id, contrato_id, cliente_id, numero, serie, data_emissao, codigo_servico, descricao, valor_bruto, retencoes (json), valor_liquido, status, pdf_id, xml_id, motivo_cancelamento.
- `categorias_financeiras`: nome, tipo (receita/despesa), grupo_dre.
- `centros_custo`: nome, contrato_id (opcional).
- `contas_bancarias`: banco, agencia, conta, saldo_inicial, data_saldo_inicial.
- `fornecedores`: cnpj_cpf, razao_social, contato, pix, categoria_padrao_id.
- `contas_receber`: cliente_id, contrato_id, nota_id, descricao, emissao, vencimento, valor, retencoes, valor_liquido, recebido, status, boleto_pix (json), renegociada_de_id.
- `contas_pagar`: fornecedor_id, categoria_id, descricao, documento, emissao, vencimento, valor, forma_pagamento, recorrencia, status, aprovado_por, anexo_id.
- `rateios`: conta_pagar_id, centro_custo_id, percentual.
- `movimentos_bancarios`: conta_bancaria_id, data, valor, tipo, descricao, conta_receber_id, conta_pagar_id, conciliado.
- `regua_cobranca`: dias_relativos, canal, modelo_mensagem, ativo.

**Comunicação e documentos**
- `regras_aviso`: tipo, condicao (json), prioridade, destinatarios (json), canais (json), ativa.
- `avisos`: regra_id, tipo, prioridade, mensagem, tabela, registro_id, status, resolvido_por, resolvido_em, adiado_ate.
- `tarefas`: titulo, descricao, tabela, registro_id, responsavel_id, prazo, prioridade, status, checklist (json).
- `eventos_agenda`: titulo, tipo, inicio, fim, tabela, registro_id, participantes (json), lembrete.
- `comentarios`: tabela, registro_id, usuario_id, texto, mencoes (json).
- `anexos`: tabela, registro_id, nome, tipo, tamanho, url, versao, texto_extraido.
- `modelos_relatorio`: nome, categoria, conteudo, variaveis (json), versao.
- `relatorios_gerados`: modelo_id, filtros (json), arquivo_id, gerado_por.
- `agendamentos_relatorio`: modelo_id, filtros (json), frequencia, destinatarios.
- `importacoes`: tipo, arquivo_id, linhas_ok, linhas_erro, relatorio (json), usuario_id.
- `usuarios_portal`: cliente_id, nome, email, ativo.

## A.7 Automações (rotinas agendadas)
| Rotina | Frequência | O que faz |
|---|---|---|
| Radar de licitações | a cada 4 horas | Busca nas fontes ativas, aplica palavras-chave, remove duplicadas, a IA lê o edital, calcula a nota de aderência e avisa quando a nota for alta |
| Saldo de contratos | a cada apontamento + diária | Recalcula o saldo e a previsão de término; avisos em 70/85/95/100% |
| Vigência | diária | Avisos em 90/60/30/15 dias; dispara a renovação |
| Renovação | ao atingir o gatilho | Gera a proposta de renovação, cria tarefa e muda o status do contrato |
| Gatilho de faturamento | diária + a cada apontamento | Cria a medição em rascunho quando o gatilho é atingido |
| Empenho | a cada nota | Baixa o saldo; aviso abaixo de 20% |
| Manutenção preventiva | diária | Avisa quando a data ou a quantidade de páginas está próxima |
| Máquina ociosa | diária | Avisa se a máquina ativa ficou sem apontamento por X dias |
| Lote parado | diária | Avisa se o lote ficou na mesma etapa por mais de X dias |
| Certidões | diária | Avisos em 30/15/5 dias e quando a certidão vence antes de uma abertura |
| Licitação | por evento | Alertas da sessão (1 dia, 2 h, 15 min) e prazos de esclarecimento, impugnação e recurso |
| Régua de cobrança | diária | Envia lembretes e cobranças conforme a régua |
| Contas a pagar | diária | Avisa vencimentos do dia e atrasos |
| Fluxo de caixa | diária | Projeta 90 dias e avisa se houver saldo negativo previsto |
| Relatórios agendados | conforme agendamento | Gera e envia por e-mail |
| Contratos encerrados | diária | Gera o atestado de capacidade técnica para o cliente assinar |

## A.8 Inteligência artificial (onde usar)
- **Leitura de documentos (OCR + IA):** contratos, aditivos, empenhos, editais, notas e boletos de fornecedores, foto do contador da máquina. Sempre com tela de conferência e destaque nos campos de baixa confiança.
- **Triagem de editais:** resumo, exigências, riscos e nota de aderência explicada.
- **Resumo de contrato** em linguagem simples.
- **Assistente no sistema:** responde perguntas sobre os dados respeitando o perfil (ex.: "quanto falta do contrato da Prefeitura X?", "o que tenho a faturar este mês?", "tem pregão novo de digitalização em MG?").

## A.9 Integrações
- Licitações: PNCP (API de consulta), Compras.gov.br e demais portais/diários configurados.
- Consulta de CNPJ e CEP para preencher cadastros.
- Emissão de NFS-e por um emissor com API (ex.: Focus NFe, NFE.io, PlugNotas, eNotas), com alternativa manual.
- Boleto e Pix (banco ou intermediador com API).
- E-mail (SMTP ou serviço transacional) e WhatsApp (API oficial ou provedor).
- Assinatura eletrônica de termos e aceites.
- Extrato bancário OFX/CSV para conciliação.
- API REST própria documentada.

## A.10 Requisitos técnicos
- Web responsivo (desktop, tablet e celular); tela de produção otimizada para tablet com leitura de QR Code pela câmera.
- Stack sugerida (pode adaptar à ferramenta): React + TypeScript + Tailwind + componentes shadcn/ui; banco PostgreSQL (ex.: Supabase / Lovable Cloud) com autenticação e regras de segurança por perfil; armazenamento de arquivos; funções no servidor para automações, IA e integrações; geração de PDF no servidor.
- Busca global, filtros e exportação para Excel em todas as listas.
- Senhas criptografadas, 2 fatores (obrigatório para o ADM), bloqueio por tentativas, sessão que expira, backup diário, LGPD (termo de confidencialidade e registro de tratamento).

## A.11 Dados de exemplo (cadastrar NO BANCO, nunca no código)
- 3 usuários: 1 ADM, 1 GERENTE, 1 SUPORTE (operador).
- 3 clientes públicos e 1 privado, com contatos (gestor e fiscal).
- 4 contratos: 1 importado com histórico anterior; 1 com 92% consumido; 1 em renovação; 1 com produção pronta para faturar.
- 2 empenhos, 1 aditivo.
- 6 máquinas (1 em manutenção), leituras de contador.
- 60 dias de apontamentos, lotes em todas as etapas, controle de qualidade.
- 3 medições (rascunho, aguardando aceite, faturada), 2 notas, contas a receber (1 atrasada), 10 contas a pagar.
- 5 licitações (nova na caixa de entrada, em preparação com checklist, sessão amanhã, ganha, perdida), 6 certidões (1 vencendo), 3 atestados.
- Regras de aviso padrão e modelos de relatório prontos.

## A.12 Ordem de construção
1. Parte 0 (design) + login, perfis, usuários, permissões e auditoria (Módulo 16)
2. Clientes (Módulo 2)
3. Contratos com aditivos, empenhos e leitura de PDF (Módulo 5)
4. Máquinas (Módulo 6)
5. Produção: recebimento, lotes, apontamento e qualidade (Módulo 7)
6. Dashboards ligados ao banco (Módulo 1)
7. Avisos e Tarefas (Módulos 12 e 13)
8. Medições e Notas fiscais (Módulos 8 e 9)
9. Financeiro (Módulo 11)
10. Renovações (Módulo 10)
11. Comercial e Licitações (Módulos 3 e 4)
12. Relatórios, Importação e Portal do Cliente (Módulos 14, 15 e 17)

Ao terminar cada etapa: mostre funcionando, rode o teste de persistência (A.2) e confirme que os módulos anteriores continuam integrados.

---

# PARTE B — DESIGN E DETALHAMENTO DOS MÓDULOS


---

## PARTE 0 — PADRÕES GERAIS E DESIGN DO SISTEMA

### 0.1 Princípios
- É um CRM interno de gestão, NÃO um site. Sem landing page, sem banner, sem textos de marketing, sem meta tags de redes sociais (usar noindex).
- Toda informação vem do banco de dados. Nenhum número fixo no código.
- Toda tela tem uma ação clara: cadastrar, editar, aprovar, registrar.
- Densidade de informação alta, mas organizada: tabelas, abas, cartões e formulários.

### 0.2 Identidade visual
- Cor primária: azul institucional `#1E40AF` (botões principais, links, item ativo do menu).
- Cor secundária: verde-água `#0F766E` (destaques de produção).
- Fundo da área de trabalho: `#F8FAFC`; cartões: branco; bordas: `#E2E8F0`.
- Texto principal `#0F172A`; texto secundário `#64748B`.
- Modo escuro opcional (alternar no menu do usuário).
- Fonte: Inter (ou similar sem serifa). Números com algarismos tabulares (alinhados).
- Tamanhos: título da página 24px; título de cartão 16px; texto 14px; tabela 13–14px.
- Cantos arredondados 8px; sombras leves só em cartões e modais.
- Logo da DigitalGov no topo do menu lateral.

### 0.3 Cores de status (usar em TODO o sistema, sempre com texto, nunca só a cor)
| Situação | Cor | Exemplos |
|---|---|---|
| Ativo / Aprovado / Pago / Ganha | Verde | contrato ativo, nota paga |
| Em andamento / Enviado | Azul | lote em digitalização, proposta enviada |
| Atenção / Pendente | Amarelo | saldo 70–85%, aguardando aprovação |
| Alerta alto | Laranja | saldo 85–95%, vence em 30 dias |
| Crítico / Atrasado / Reprovado | Vermelho | saldo >95%, fatura vencida |
| Encerrado / Cancelado / Arquivado | Cinza | contrato encerrado |

### 0.4 Estrutura da tela (layout fixo)
- **Menu lateral esquerdo** (240px, recolhível para ícones): mostra apenas os módulos permitidos ao perfil, agrupados:
  - Visão geral: Dashboard, Avisos, Tarefas/Agenda
  - Comercial: Clientes, Funil, Propostas, Licitações
  - Contratos: Contratos, Medições
  - Operação: Produção, Lotes, Máquinas
  - Financeiro: Notas fiscais, Contas a receber, Contas a pagar, Fluxo de caixa, Bancos, DRE
  - Relatórios
  - Administração: Usuários, Configurações, Importação, Auditoria
- **Barra superior**: busca global (clientes, contratos, lotes, notas, licitações), botão "+ Novo" rápido, sino de avisos com contador, nome/perfil do usuário e "Sair".
- **Área de trabalho**: título da página + caminho (ex.: Contratos › CT-2026-014) + botões de ação à direita.

### 0.5 Padrão de LISTA (todas as listagens)
- Barra: busca, filtros (abre painel lateral), filtros salvos, botão "Exportar Excel", botão "+ Novo".
- Tabela com colunas configuráveis (o usuário escolhe quais aparecem), ordenação por coluna, paginação (25/50/100).
- Seleção múltipla com ações em lote (ex.: exportar, arquivar, atribuir responsável).
- Linha clicável abre o DETALHE.
- Valores em R$ alinhados à direita; datas dd/mm/aaaa; status com etiqueta colorida.
- Estado vazio: ícone + frase + botão "Cadastrar o primeiro".
- Carregamento: esqueleto (skeleton) da tabela.

### 0.6 Padrão de FORMULÁRIO
- Abre em página própria (cadastros grandes) ou em painel lateral (cadastros rápidos).
- Campos agrupados em seções com título; obrigatórios marcados com *.
- Validação em tempo real: CPF/CNPJ, e-mail, telefone, CEP (preenche endereço), datas (fim > início), valores ≥ 0.
- Máscaras: R$ 1.234,56; 00.000.000/0000-00; (00) 00000-0000.
- Botões: "Salvar", "Salvar e novo", "Cancelar". Aviso se sair com alterações não salvas.
- Após salvar: mensagem de sucesso (toast) e abre o detalhe.

### 0.7 Padrão de DETALHE
- Cabeçalho: código, nome, status (etiqueta), principais números e botões de ação.
- Abas padrão: **Resumo | Dados | Linha do tempo | Anexos | Tarefas | Comentários** + abas específicas do módulo.
- Linha do tempo: tudo o que aconteceu, com data, hora, usuário e o que mudou.
- Anexos: arrastar e soltar, visualizar PDF/imagem sem baixar, versão do arquivo.

### 0.8 Padrões de comportamento
- Excluir = ARQUIVAR (recuperável). Exclusão definitiva só para ADM.
- Ações importantes pedem confirmação (modal) e, quando for o caso, o motivo.
- Toda alteração grava no log de auditoria.
- Códigos automáticos e sequenciais por ano: CLI-0001, CT-2026-001, LOT-2026-0001, MED-2026-001, LIC-2026-001, MAQ-001.
- Campos de valor (R$) ficam ocultos para quem não tem permissão (tela, relatório e exportação).
- Responsivo: no celular, o menu vira gaveta e as tabelas viram cartões.

---

## MÓDULO 1 — DASHBOARD

**Objetivo:** visão do dia e do mês, diferente para cada perfil, 100% calculada pelo banco.

**Filtro no topo:** período (hoje, semana, mês, ano, personalizado), cliente, contrato.

**ADM vê:**
- Cartões: páginas hoje x meta; páginas no mês (variação vs. mês anterior); faturado no mês; a faturar (produção aprovada não medida); a receber; em atraso; saldo em caixa; margem média.
- Gráficos: produção diária x meta (barras); faturamento 12 meses (linha); receita x despesa (barras); top 5 contratos por margem.
- Listas: contratos com saldo crítico; licitações com sessão nos próximos 7 dias; faturas vencidas; avisos críticos.

**GERENTE vê:** produção x meta, produção por máquina e operador, saldo de todos os contratos (barras de progresso), lotes por etapa (mini kanban), medições a aprovar, licitações da semana, avisos da equipe.

**SUPORTE vê:** minha produção hoje x minha meta, lotes na minha etapa, minhas tarefas, meus avisos, botão grande "REGISTRAR PRODUÇÃO".

**Regras:** clicar em qualquer cartão ou gráfico abre a lista já filtrada.

---

## MÓDULO 2 — CLIENTES

**Lista — colunas:** código, razão social, CNPJ, tipo, esfera, cidade/UF, contratos ativos, saldo total de páginas, a receber (oculto p/ Suporte), responsável, status.

**Filtros:** tipo, esfera, UF/cidade, status, responsável, com contrato ativo (sim/não).

**Formulário:**
- Identificação: tipo de pessoa (PJ/PF)*, CNPJ/CPF* (botão "Buscar dados" preenche razão social e endereço), razão social*, nome fantasia, inscrição estadual/municipal.
- Classificação: tipo* (Órgão público / Empresa privada), esfera (Municipal/Estadual/Federal), poder (Executivo/Legislativo/Judiciário/Autarquia), porte.
- Endereço: CEP*, logradouro, número, complemento, bairro, cidade*, UF*.
- Contatos (vários): nome, cargo, setor, e-mail, telefone, WhatsApp, papel (Gestor do contrato / Fiscal / Financeiro / Outro), contato principal (sim/não).
- Comercial: responsável interno*, origem (Licitação / Indicação / Prospecção / Site), observações.
- Status: Prospect / Ativo / Inativo.

**Detalhe — abas extras:** Contratos | Licitações | Propostas | Produção | Financeiro | Interações.
- Cabeçalho mostra: contratos ativos, páginas contratadas, consumidas e saldo, valor a receber.

**Ações:** Nova interação, Nova proposta, Novo contrato, Enviar e-mail, Abrir no portal do cliente (criar acesso).

**Regras:** CNPJ único; não arquivar cliente com contrato ativo.

---

## MÓDULO 3 — COMERCIAL (FUNIL, INTERAÇÕES, PROPOSTAS, SIMULADOR)

### 3.1 Funil (Kanban)
- Colunas: Prospecção → Qualificação → Proposta/Licitação → Negociação → Ganho / Perdido.
- Cartão: cliente, valor estimado, páginas estimadas, responsável, próximo passo e data.
- Arrastar entre colunas; ao marcar "Perdido", pedir motivo (Preço / Prazo / Documentação / Concorrente / Desistência / Outro).
- Totais por coluna (quantidade e valor).

### 3.2 Interações
- Campos: cliente*, contato, tipo* (Ligação / E-mail / Reunião / Visita / WhatsApp), data e hora*, resumo*, próximo passo, data do próximo passo (gera tarefa automaticamente).

### 3.3 Simulador de preço
- Entradas: quantidade de páginas, tipo de documento (A4 solto / encadernado / grande formato / frágil), % de páginas que precisam de preparação, indexação (campos por documento), local (sede do cliente / DigitalGov), prazo em meses, distância (km).
- Parâmetros (configurados pelo ADM): produtividade por máquina/hora, custo hora do operador, custo por página de cada máquina, custo de deslocamento, impostos (%), margem desejada (%).
- Saídas: máquinas necessárias, operadores necessários, custo total, custo por página, preço sugerido por página, preço total, margem em R$ e %. Gráfico de composição de custo.
- Botão "Usar na proposta" ou "Usar na licitação".

### 3.4 Propostas
- Lista: número, cliente, data, validade, valor, status, responsável.
- Formulário: cliente*, contato, validade*, modelo de documento*, itens (serviço, unidade, quantidade, valor unitário, desconto, total), condições de pagamento, prazo de execução, observações.
- Status: Rascunho → Enviada → Aprovada / Recusada / Expirada (automático após a validade).
- Ações: Gerar PDF, Enviar por e-mail, Duplicar, Aprovar → **Criar contrato** (preenche tudo).
- Regra: desconto acima do limite do perfil exige aprovação do ADM.

---

## MÓDULO 4 — LICITAÇÕES

### 4.1 Telas
- **Caixa de entrada (radar):** licitações encontradas automaticamente. Colunas: nota de aderência (0–100, colorida), órgão, UF, modalidade, objeto (resumo), valor estimado, preço/página implícito, data de abertura, dias restantes, fonte. Ações por linha: Vamos participar / Talvez / Descartar.
- **Kanban:** Encontradas → Em análise → Vamos participar → Em preparação → Sessão → Habilitação/Recurso → Resultado.
- **Calendário:** aberturas, prazos de esclarecimento, impugnação e recursos.
- **Configuração do radar (ADM/Gerente):** fontes ativas, palavras-chave com peso, palavras negativas, UFs, valor mínimo, frequência da busca.

### 4.2 Cadastro da licitação (automático pelo radar ou manual)
- Órgão (vínculo com cliente; cria se não existir), número do edital, número do processo, modalidade*, critério de julgamento, portal, link, UASG/código, objeto*, valor estimado, quantidade de páginas estimada, prazo de execução, local de execução.
- Datas: publicação, limite para esclarecimento, limite para impugnação, abertura da sessão* (data e hora), visita técnica.
- Exigências: atestados (quantidade mínima de páginas), certidões, balanço, capital social mínimo, garantia de proposta (%), visita técnica obrigatória.
- Anexos: edital, termo de referência, anexos, atas.

### 4.3 Detalhe — abas
- **Análise (IA):** resumo, exigências, riscos, nota de aderência com o motivo de cada ponto.
- **Checklist:** itens gerados automaticamente com prazo, responsável, status e anexo. Barra de progresso.
- **Documentos:** pacote montado (certidões válidas, atestados, declarações geradas). Itens faltando em vermelho. Botão "Baixar pacote (ZIP)".
- **Preço:** planilha de custos (vinda do simulador), preço ideal, preço mínimo (com status de aprovação), margem em cada faixa.
- **Sessão:** registro de lances (nosso/concorrente, valor, hora), calculadora de margem, alerta perto do preço mínimo.
- **Resultado:** status final, vencedor, valor vencedor, motivo, prazos de recurso.

### 4.4 Status e fluxo
Encontrada → Em análise → Participar / Descartada → Em preparação → Proposta enviada → Em sessão → Habilitação → Vencedora / Perdida / Desclassificada / Deserta / Fracassada / Revogada → (Vencedora) Homologada → **Contrato criado**.

### 4.5 Regras
- "Vamos participar" gera checklist, tarefas, pacote de documentos e alertas da sessão.
- Preço mínimo precisa ser aprovado (Gerente até o limite X; acima disso, ADM).
- Certidão que vence antes da abertura gera aviso crítico.
- O sistema NUNCA envia proposta nem dá lance no portal sozinho.
- Ganhou → botão "Criar contrato" com dados do edital e da proposta.

### 4.6 Cadastros de apoio
- **Certidões:** tipo, órgão emissor, número, emissão, validade, arquivo, status (Válida/Vence em breve/Vencida).
- **Atestados:** cliente/órgão, objeto, páginas atestadas, período, arquivo.
- **Concorrentes:** razão social, CNPJ, licitações em que participou, vitórias, preço médio por página.

---

## MÓDULO 5 — CONTRATOS (DETALHADO)

### 5.1 Lista
- Colunas: código, número do contrato, cliente, modalidade, vigência (início–fim), dias para vencer, páginas contratadas, consumidas, saldo, % consumido (barra colorida), valor total (oculto p/ Suporte), status, responsável.
- Filtros: status, cliente, vence em (30/60/90 dias), faixa de % consumido, tipo de cobrança, responsável.
- Atalhos no topo: "Saldo crítico", "Vencendo em 90 dias", "Em renovação", "Com produção a faturar".

### 5.2 Novo contrato — 3 formas
1. **Manual** (formulário abaixo).
2. **A partir de PDF:** subir arquivo → IA extrai os dados → tela de conferência lado a lado (PDF à esquerda, campos à direita, campos de baixa confiança em amarelo) → Salvar.
3. **A partir de licitação ganha ou proposta aprovada:** dados já preenchidos.

### 5.3 Formulário
- **Identificação:** número do contrato*, número do processo, licitação vinculada, modalidade* (Pregão eletrônico / Pregão presencial / Dispensa / Inexigibilidade / Ata de registro de preços / Privado), cliente*, objeto*.
- **Vigência:** data de assinatura*, início*, fim*, prorrogável (sim/não), limite de prorrogação.
- **Quantidades e preços:** páginas contratadas*, valor por página*, valor total (calculado, editável), permite excedente (sim/não), valor da página excedente, limite de excedente (%).
- **Serviços adicionais (itens):** preparação, indexação, locação de máquina, GED, treinamento — cada um com unidade, quantidade e valor.
- **Cobrança:** tipo* (Medição / Mensal fixo / Misto), gatilho de faturamento* (Medição mensal no dia X / A cada N páginas / Por entrega aceita / Parcela fixa), dia de vencimento, prazo de pagamento (dias), exige aceite do fiscal (sim/não).
- **Reajuste:** índice (IPCA / IGP-M / INPC / Nenhum), data-base, periodicidade (12 meses).
- **Fiscal:** código de serviço municipal, alíquota de ISS, retenções aplicáveis (ISS, IR, INSS, PIS, COFINS, CSLL) com alíquotas configuráveis.
- **Gestão:** gestor do contrato (cliente), fiscal do contrato (cliente), responsável interno*, multas (texto), garantia contratual (% e validade).
- **Operação:** local de execução (sede do cliente / DigitalGov), máquinas alocadas, equipe alocada, meta diária de páginas.
- **Histórico (implantação):** páginas consumidas antes do CRM, data de corte, valor já faturado, valor já recebido.
- **Anexos:** contrato assinado*, ordem de serviço, publicação no diário oficial.

### 5.4 Detalhe do contrato
- **Cabeçalho:** número, cliente, status, vigência com "faltam X dias", e um **painel de saldo** grande:
  - Contratadas | Aditivos | Anteriores ao CRM | Produzidas (aprovadas) | **Saldo** | % consumido (barra colorida) | Previsão de término do saldo (data).
- **Abas:**
  - **Resumo:** gráfico de consumo acumulado x linha ideal; produção mensal; resumo da IA (obrigações, prazos, multas).
  - **Dados:** todos os campos.
  - **Aditivos:** lista + "Novo aditivo".
  - **Empenhos:** lista com valor, utilizado, saldo + "Novo empenho".
  - **Produção:** apontamentos e lotes do contrato.
  - **Medições:** todas as medições do contrato, valores e status.
  - **Financeiro:** notas, recebimentos, a receber, custos alocados e **margem do contrato**.
  - **Máquinas e equipe.**
  - **Linha do tempo | Anexos | Tarefas | Comentários.**

### 5.5 Aditivos
- Campos: número*, tipo* (Prazo / Quantidade / Valor / Reajuste / Supressão), data*, nova data fim, páginas acrescidas/suprimidas, novo valor por página, valor do aditivo, justificativa, arquivo (com leitura automática do PDF).
- Regras: atualiza o saldo e a vigência automaticamente; aviso se o acréscimo passar de 25% do valor inicial (limite legal comum em contratos públicos, configurável).

### 5.6 Empenhos
- Campos: número*, data*, valor*, dotação orçamentária, tipo (Ordinário / Estimativo / Global), arquivo.
- Saldo do empenho = valor – notas emitidas contra ele.
- Regra: medição/nota não pode passar do saldo do empenho sem autorização; aviso com saldo abaixo de 20%.

### 5.7 Status e transições
Rascunho → Ativo → (Suspenso ↔ Ativo) → Em renovação → Renovado (vira aditivo/novo contrato) ou Encerrado. Cancelado a qualquer momento, com motivo (só ADM/Gerente).

### 5.8 Cálculos
- Saldo = contratadas + aditivos (+/–) – anteriores ao CRM – produção aprovada.
- % consumido = (contratadas + aditivos – saldo) / (contratadas + aditivos).
- Média diária = produção aprovada dos últimos 30 dias / dias úteis.
- Previsão de término = hoje + saldo / média diária (em dias úteis).
- Valor reajustado = valor por página × (1 + índice acumulado no período).

### 5.9 Automações
- Avisos de saldo em 70/85/95/100% e de vencimento em 90/60/30/15 dias.
- Renovação automática (gera proposta, tarefa e muda status) — ver Módulo 10.
- Ao fim do contrato: gerar atestado de capacidade técnica para o cliente assinar.

### 5.10 Permissões
- ADM e Gerente: tudo. Suporte: vê número, cliente, saldo, prazos e lotes (sem valores), sem editar.

---

## MÓDULO 6 — MÁQUINAS

**Lista:** código, tipo, marca/modelo, série, situação (própria/alugada/comodato), local/contrato, status, contador atual, páginas hoje, próxima manutenção.

**Formulário:** código*, tipo* (Mesa / Produção / Planetário / A3 / A0 / Microfilme), marca*, modelo*, número de série*, capacidade (páginas/hora)*, aquisição (data, valor, fornecedor, nota), garantia até, situação*, valor do aluguel (se alugada), vida útil (meses), contador inicial*, intervalo de preventiva (dias e/ou páginas), unidade/contrato atual, foto.

**Detalhe — abas:** Resumo (produção 30 dias, produtividade real x nominal, custo por página) | Leituras do contador | Manutenções | Movimentações | Produção | Anexos.

**Ações:**
- **Registrar leitura** (digitando ou por foto do display com OCR). Aviso se a leitura for menor que a anterior ou muito diferente da soma dos apontamentos.
- **Abrir manutenção:** tipo (Preventiva/Corretiva), problema, data, técnico, peças, custo, tempo parada; status Aberta → Em andamento → Concluída. Enquanto aberta, máquina fica "Em manutenção" e bloqueada para apontamento.
- **Movimentar:** de/para (unidade/contrato), data, responsável.

**Cálculos:** custo por página = (depreciação mensal + manutenção do mês + aluguel) / páginas do mês. Próxima preventiva = a que vier primeiro entre data e páginas.

---

## MÓDULO 7 — PRODUÇÃO (RECEBIMENTO, LOTES, APONTAMENTO, QUALIDADE)

### 7.1 Recebimento
- Campos: contrato*, data*, quantidade de caixas*, descrição/tipo documental, recebido de (nome), recebido por, fotos.
- Gera: protocolo, termo de recebimento (PDF com assinatura eletrônica) e os lotes (um por caixa ou agrupados), com etiquetas QR Code para imprimir.

### 7.2 Lotes
- Lista e Kanban por etapa: Recebido → Preparação → Digitalização → Indexação → Qualidade → Entrega → Devolvido.
- Cartão: código, contrato/cliente, páginas, dias na etapa (vermelho se passar do limite), responsável.
- Detalhe: etapas com data de início/fim e responsável, apontamentos, qualidade, ocorrências.
- Mover de etapa: arrastar ou botão; registra quem e quando.

### 7.3 Registrar produção (tela rápida, pensada para tablet)
1. Ler QR Code do lote (ou buscar) → mostra contrato e saldo.
2. Escolher máquina (só as ativas do contrato).
3. Informar páginas* e imagens (opcional), horas trabalhadas.
4. Salvar → mensagem "Registrado! Saldo do contrato: X páginas".
- Operador, data e turno preenchidos automaticamente.
- Bloqueios: contrato não ativo, máquina em manutenção, saldo zerado (se o contrato não permitir excedente).
- Edição de apontamento só no mesmo dia pelo próprio usuário; depois, só Gerente/ADM com motivo.

### 7.4 Controle de qualidade
- Por lote: amostra verificada, páginas aprovadas, páginas reprovadas, motivos (Ilegível / Cortada / Torta / Faltando / Indexação errada), observação.
- Reprovado → volta para Digitalização (redigitalização) e conta como retrabalho.
- **Só páginas aprovadas descontam o saldo e entram em medição.**

### 7.5 Metas, produtividade e ocorrências
- Metas por contrato, máquina e operador (dia/semana/mês).
- Painel de produtividade: páginas/hora, real x meta, ranking, índice de qualidade, retrabalho.
- Ocorrências: tipo, data, descrição, fotos, lote/máquina afetada, tempo perdido.

---

## MÓDULO 8 — MEDIÇÕES (DETALHADO)

### 8.1 Objetivo
Transformar a produção aprovada em valor a faturar, com aprovação interna e aceite do cliente, gerando o boletim de medição e liberando a nota fiscal.

### 8.2 Lista
- Colunas: código, contrato, cliente, período, páginas medidas, valor bruto, retenções, valor líquido, status, data de aprovação, nota vinculada.
- Atalhos: "Aguardando aprovação interna", "Aguardando aceite do cliente", "Liberadas para nota", "Faturadas".

### 8.3 Como uma medição nasce
- **Automática:** pelo gatilho do contrato (dia X do mês, a cada N páginas, por entrega aceita).
- **Manual:** botão "Nova medição" → escolher contrato e período.

### 8.4 Composição (tela de montagem)
- Período (de/até).
- **Itens puxados automaticamente:**
  - Páginas digitalizadas e aprovadas no período e ainda não medidas (lista por lote, com possibilidade de desmarcar).
  - Páginas excedentes (acima do saldo, se permitido).
  - Serviços adicionais do período (preparação, indexação, locação etc.).
- **Para cada item:** descrição, quantidade, unidade, valor unitário (já reajustado, se for o caso), total.
- **Totais:**
  - Valor bruto = Σ (quantidade × valor unitário).
  - Glosas/descontos (com motivo) — ex.: penalidade, páginas recusadas pelo fiscal.
  - Retenções (ISS, IR, INSS, PIS, COFINS, CSLL) conforme o contrato.
  - **Valor líquido = bruto – glosas – retenções.**
- **Conferências automáticas (alertas na tela):**
  - Valor maior que o saldo do empenho.
  - Quantidade maior que o saldo do contrato.
  - Período sobreposto a outra medição.
  - Produção sem aprovação de qualidade.

### 8.5 Fluxo e status
Rascunho → Enviada para aprovação interna → Aprovada internamente → (se exigido) Enviada ao fiscal → Aceita pelo fiscal / Contestada → Liberada para nota → Faturada (nota emitida) → Paga.
- **Contestada:** registra o motivo; volta para Rascunho para ajuste, mantendo o histórico.
- **Cancelada:** só antes de faturada; libera as páginas para nova medição.

### 8.6 Ações
- Gerar boletim de medição (PDF pelo modelo), Enviar ao fiscal (e-mail com link de aceite eletrônico pelo portal do cliente), Aprovar, Contestar, **Emitir nota fiscal**.

### 8.7 Regras
- Uma página só pode estar em UMA medição.
- Medição só gera nota depois de "Liberada para nota".
- Aprovação interna: Gerente até o valor X; acima disso, ADM.
- Ao faturar: as páginas ficam marcadas como faturadas, o saldo do empenho é baixado e a conta a receber é criada.

### 8.8 Boletim de medição (modelo)
Cabeçalho da DigitalGov e do cliente; contrato, empenho e período; tabela de itens; resumo de saldo (contratado, medido acumulado, medido agora, saldo); totais; campos de assinatura (responsável DigitalGov e fiscal do contrato); data.

---

## MÓDULO 9 — NOTAS FISCAIS

**Lista:** número, série, data, cliente, contrato, medição, valor bruto, retenções, líquido, status, vencimento, situação de pagamento.

**Emissão (a partir da medição ou avulsa):**
- Tomador (dados do cliente), código de serviço municipal, descrição (gerada automaticamente: "Serviços de digitalização de documentos — Contrato X — Empenho Y — Período dd/mm a dd/mm — N páginas"), valor, deduções, retenções (com alíquotas do contrato), ISS retido (sim/não), vencimento.
- Botões: "Pré-visualizar", "Emitir" (via integração com emissor de NFS-e) ou "Registrar nota emitida fora do sistema" (número + PDF + XML).

**Status:** Rascunho → Enviada à prefeitura → Autorizada / Rejeitada (com motivo) → Cancelada / Substituída.

**Ao autorizar:** guardar PDF e XML, criar a conta a receber, gerar boleto/Pix, enviar e-mail ao cliente com nota + boleto + boletim de medição.

**Regras:** cancelar nota exige motivo e permissão ADM; nota cancelada reabre a medição para "Liberada para nota".

---

## MÓDULO 10 — RENOVAÇÕES

**Lista:** contrato, cliente, motivo (Saldo esgotado / Vigência), data do gatilho, proposta gerada, responsável, status (Pendente / Proposta enviada / Aprovada / Recusada / Nova licitação).

**Proposta de renovação gerada automaticamente com:** consumo mensal médio, total consumido, sugestão de páginas (média mensal × 12 meses + margem configurável), valor por página reajustado, nova vigência.

**Ações:** Revisar e enviar, Aprovar → gera aditivo ou novo contrato vinculado, Marcar "Órgão vai licitar" → coloca o órgão no radar de licitações com palavras-chave dele.

---

## MÓDULO 11 — FINANCEIRO (DETALHADO)

### 11.1 Cadastros de apoio
- **Plano de contas / categorias:**
  - Receitas: Digitalização, Indexação, Locação de equipamento, GED, Outras.
  - Despesas: Folha e encargos, Manutenção de máquinas, Aluguel de máquinas, Aluguel de imóvel, Energia/Internet, Transporte, Insumos, Impostos, Garantias de licitação, Software, Administrativo, Outras.
- **Centros de custo:** um por contrato (criado automaticamente) + Administrativo + Comercial.
- **Contas bancárias:** banco, agência, conta, saldo inicial, data do saldo inicial.
- **Fornecedores:** CNPJ/CPF, razão social, contato, dados bancários/Pix, categoria padrão.
- **Formas de pagamento:** Boleto, Pix, Transferência, Cartão, Dinheiro.

### 11.2 Contas a receber
- **Origem:** medição/nota (automática), parcela fixa de contrato (automática) ou avulsa (manual).
- **Lista:** cliente, contrato, nota, emissão, vencimento, valor, retenções, líquido, recebido, saldo, dias de atraso, status (A vencer / Vence hoje / Atrasada / Paga parcial / Paga / Cancelada).
- **Ações:** Receber (data, valor, conta bancária, juros, multa, desconto — permite parcial), Gerar 2ª via de boleto/Pix, Enviar cobrança, Renegociar (gera novas parcelas e guarda a original).
- **Régua de cobrança automática** (configurável): lembrete 5 dias antes, no dia, 3, 10 e 30 dias após o vencimento (e-mail/WhatsApp); a partir de 30 dias, aviso para o Gerente/ADM.

### 11.3 Contas a pagar
- **Formulário:** fornecedor*, categoria*, centro de custo* (pode ratear entre contratos em %), descrição, número do documento, emissão, vencimento*, valor*, forma de pagamento, recorrência (mensal, com quantidade de parcelas ou sem fim), anexo (boleto/nota — com leitura automática do código de barras, valor e vencimento).
- **Status:** A vencer / Vence hoje / Atrasada / Paga / Cancelada.
- **Aprovação:** contas acima de X precisam de aprovação do ADM antes de pagar.
- **Ações:** Pagar (data, conta, juros, desconto, comprovante), Agendar, Duplicar.

### 11.4 Fluxo de caixa
- Visão diária, semanal e mensal; realizado x previsto; saldo inicial, entradas, saídas, saldo final; por conta bancária ou consolidado.
- Gráfico de saldo projetado para os próximos 90 dias, com alerta de saldo negativo previsto.

### 11.5 Conciliação bancária
- Importar extrato (OFX/CSV) → o sistema sugere o casamento com contas a receber/pagar (por valor e data) → usuário confirma, ou cria o lançamento a partir da linha do extrato.
- Transferências entre contas.

### 11.6 DRE gerencial (mensal e acumulado)
- Receita bruta
- (–) Impostos sobre receita
- = Receita líquida
- (–) Custos diretos (folha da produção, máquinas, manutenção, transporte, insumos)
- = Lucro bruto / margem bruta
- (–) Despesas administrativas e comerciais
- = Resultado operacional
- (+/–) Resultado financeiro (juros recebidos/pagos)
- = Resultado do período
- Filtro por centro de custo (= DRE de cada contrato).

### 11.7 Margem por contrato
- Receita faturada – custos alocados (rateio de folha por horas apontadas, custo por página das máquinas, manutenções, despesas lançadas no centro de custo) = margem em R$ e %.
- Ranking de contratos por margem; alerta para contrato com margem abaixo de X%.

### 11.8 Indicadores financeiros
Faturamento do mês e do ano, ticket médio por contrato, prazo médio de recebimento, inadimplência (% e R$), receita por página, custo por página, margem média, previsão de faturamento (produção a medir + medições liberadas).

### 11.9 Permissões
- ADM: tudo.
- Gerente: contas a receber, inadimplência e margem dos contratos dele; NÃO vê contas bancárias, fluxo de caixa geral, DRE e folha.
- Suporte: sem acesso.

---

## MÓDULO 12 — CENTRAL DE AVISOS

- **Lista:** prioridade, tipo, mensagem, vínculo (contrato/lote/máquina/licitação/fatura), data, destinatários, status (Novo / Lido / Resolvido), resolvido por.
- **Sino na barra superior:** últimos 10, com contador de não lidos; clicar leva ao registro de origem.
- **Ações:** Marcar como lido, Resolver (com comentário), Transformar em tarefa, Adiar (lembrar em X dias).
- **Regras de aviso (ADM):** tipo, condição (ex.: % consumido ≥ 85), prioridade, destinatários (perfis ou usuários), canais (sistema/e-mail/WhatsApp), ativo/inativo.
- **Não duplicar:** o mesmo aviso para o mesmo registro não é criado de novo enquanto estiver aberto.

---

## MÓDULO 13 — TAREFAS E AGENDA

- **Tarefa:** título*, descrição, vínculo (cliente/contrato/licitação/lote/máquina), responsável*, prazo*, prioridade, status (A fazer / Fazendo / Feita), checklist interno, anexos.
- **Visões:** Minhas tarefas, Da equipe (Gerente/ADM), Kanban, Calendário.
- **Agenda:** eventos (visita, reunião, entrega, sessão de licitação, manutenção) com lembrete.
- Tarefas criadas automaticamente por: interações (próximo passo), checklist de licitação, renovação, avisos.

---

## MÓDULO 14 — RELATÓRIOS E MODELOS

- **Central de relatórios:** cartões por categoria (Produção, Contratos, Medições, Financeiro, Licitações, Máquinas, Qualidade).
- **Cada relatório:** filtros (período, cliente, contrato, operador, máquina), pré-visualização na tela, exportar PDF/Excel/Word, agendar envio por e-mail (diário/semanal/mensal, destinatários).
- **Editor de modelos (ADM):** editor de texto com cabeçalho/rodapé, logo, tabelas e variáveis `{{...}}` inseridas por lista (o usuário clica e a variável entra no texto). Pré-visualização com dados reais. Versões do modelo.
- **Modelos prontos:** boletim de medição, relatório de produção, saldo de contrato, proposta comercial, proposta de renovação, proposta de preços para licitação, declarações de licitação, esclarecimento/impugnação/recurso, termos de recebimento/devolução/aceite, controle de qualidade, máquinas e manutenções, desempenho em licitações, financeiro, atestado de capacidade técnica.

---

## MÓDULO 15 — IMPORTAÇÃO (IMPLANTAÇÃO)

- Passo 1: escolher o tipo (Clientes, Contratos com histórico, Produção histórica, Máquinas, Contas a receber/pagar, Certidões, Atestados).
- Passo 2: baixar a planilha modelo.
- Passo 3: subir a planilha preenchida.
- Passo 4: pré-visualização com cada linha marcada como OK / Erro (com o motivo) / Duplicada.
- Passo 5: importar só as linhas OK; relatório final.
- Registros importados ficam marcados como "Histórico importado".

---

## MÓDULO 16 — ADMINISTRAÇÃO

- **Usuários:** nome, e-mail, perfil (ADM / GERENTE / SUPORTE), meta diária (se operador), ativo/inativo, 2 fatores, último acesso. Ações: convidar, redefinir senha, desativar.
- **Permissões:** matriz perfil × módulo × ação (ver, criar, editar, arquivar, aprovar), editável pelo ADM.
- **Limites de aprovação:** desconto máximo, preço mínimo de licitação, valor de medição e de conta a pagar que cada perfil aprova.
- **Configurações:** dados da empresa (CNPJ, endereço, logo), parâmetros do simulador, percentuais dos avisos, numeração dos códigos, integrações (NFS-e, boleto/Pix, e-mail, WhatsApp, fontes de licitação, IA/OCR), feriados (para dias úteis).
- **Auditoria:** quem, o quê, quando, valor antes e depois, IP; filtros por usuário, módulo e data.

---

## MÓDULO 17 — PORTAL DO CLIENTE

- Login próprio do cliente (criado a partir do cadastro do cliente).
- Vê apenas os próprios contratos: saldo de páginas (painel), produção por mês, lotes e etapa atual, medições (com botão **Aceitar / Contestar**), notas, boletos e relatórios.
- Pode abrir solicitações (ex.: "enviar nova remessa de caixas").
- Visual simples, com a marca da DigitalGov.

---

## ORDEM SUGERIDA DE ENVIO PARA A FERRAMENTA

1. Parte 0 (padrões e design) + Módulo 16 (usuários e perfis)
2. Módulo 2 (Clientes)
3. Módulo 5 (Contratos)
4. Módulo 6 (Máquinas)
5. Módulo 7 (Produção)
6. Módulo 1 (Dashboard)
7. Módulo 12 (Avisos) e 13 (Tarefas)
8. Módulo 8 (Medições) e 9 (Notas fiscais)
9. Módulo 11 (Financeiro)
10. Módulo 10 (Renovações)
11. Módulo 3 (Comercial) e 4 (Licitações)
12. Módulo 14 (Relatórios), 15 (Importação) e 17 (Portal do cliente)

Depois de cada envio, teste: cadastre algo, feche, abra de novo e confira se ficou salvo e se os números se atualizaram.
