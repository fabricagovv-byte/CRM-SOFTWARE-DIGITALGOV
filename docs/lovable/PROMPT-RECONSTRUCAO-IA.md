# Reconstrução do DigitalGov no Lovable: automático e com IA

Prompts para o projeto **profile-goals-access-hub**, que roda em TanStack Start com Supabase e o gateway de IA do Lovable.

## O que está errado hoje

1. **Tudo fica numa tabela só.** O banco é a tabela `registros`, com os campos soltos num JSON `dados`. Por isso:
   - não há soma de verdade;
   - não há regra entre os dados;
   - o sistema não calcula nada sozinho.
2. **As ligações dependem do nome digitado.** Para saber de que cliente é um contrato, ou de que contrato é um projeto, o sistema compara o nome escrito (`RELACOES` e `ligado()`). Um acento diferente já quebra a ligação.
3. **Os números são todos digitados.** Ninguém calcula:
   - o saldo do contrato;
   - as páginas medidas;
   - o atraso;
   - a previsão de término.
4. **A IA faz uma coisa só:** ler um PDF e sugerir campos.
5. **Não há automação nenhuma.** Os avisos, as renovações e as cobranças são criados à mão.

## Como usar

- Cole um prompt por vez, na ordem.
- Espere o Lovable terminar e teste antes de passar ao próximo.
- Se algum prompt quebrar algo, cole: *"Desfaça a última mudança e refaça só a parte X"*.
- **Chaves e segredos nunca entram no prompt.** Use *Cloud → Secrets*. O gateway de IA do Lovable já está configurado.

---

## PROMPT 0: Regras gerais (cole primeiro)

```
Vamos reconstruir este CRM do zero por dentro, mantendo login, primeiro acesso, empresa, usuários, perfis (ADM, GERENTE, SUPORTE), auditoria e o visual atual (shadcn).

Regras que valem para TODOS os próximos prompts:
1. Nada de tabela genérica. Cada coisa tem sua tabela própria com colunas tipadas e chaves estrangeiras (uuid) — nunca ligar registros pelo nome digitado.
2. Tudo que pode ser calculado é calculado pelo banco (views, colunas geradas, triggers) — o usuário nunca digita saldo, total, atraso, percentual ou previsão.
3. Todo formulário tem: autocompletar com busca para chaves estrangeiras, valores padrão inteligentes (data de hoje, responsável = usuário logado, cliente do contexto), e um botão "Preencher com IA" (ler PDF/foto) quando fizer sentido.
4. Toda tela de lista é em CARTÕES (não planilha), com busca, filtros em chips e ações rápidas no cartão.
5. Toda tela de detalhe tem cabeçalho com indicadores calculados e ABAS (Resumo primeiro, Histórico e Comentários por último).
6. A IA sempre SUGERE e o usuário CONFIRMA: nada que a IA gera é gravado sem um botão "Aplicar". Toda sugestão aplicada vai para o log de auditoria com a marca "via IA".
7. SUPORTE não vê valores em R$ (nem nas respostas da IA). RLS por empresa_id em todas as tabelas.
8. Usar o gateway de IA do Lovable que já existe em src/lib/ia.functions.ts (createServerFn + requireSupabaseAuth + streamResponse com saída json_schema). Não trocar o provedor nem colocar chave no código.
9. Tudo em português do Brasil, datas dd/mm/aaaa, dinheiro R$ 1.234,56.
10. Escrever testes (vitest) para cada regra de cálculo nova.

Neste prompt, só confirme que entendeu e liste os arquivos que vai precisar mudar. Não altere nada ainda.
```

---

## PROMPT 1: O banco de verdade (sem a tabela `registros`)

```
Crie as migrações do banco novo. Todas as tabelas têm: id uuid, empresa_id (default minha_empresa()), criado_em, criado_por, atualizado_em, arquivado boolean, RLS por empresa e trigger de auditoria em log_auditoria (igual ao que já existe).

Tabelas:
- clientes: razao_social, nome_fantasia, cnpj (único por empresa, validado), tipo (publico|privado), esfera (municipal|estadual|federal), cidade, uf, endereco, telefone, email, site, situacao (prospect|ativo|inativo).
- contatos: cliente_id FK, nome, cargo, telefone, email, principal boolean.
- oportunidades: cliente_id FK, titulo, etapa (prospeccao|qualificacao|proposta|negociacao|ganho|perdido), valor_estimado, paginas_estimadas, probabilidade (0–100), previsao_fechamento, motivo_perda, responsavel_id FK profiles, origem (indicacao|licitacao|site|outro).
- licitacoes: orgao (texto) e cliente_id FK opcional, numero_edital, modalidade, objeto, uf, cidade, data_sessao (timestamp), valor_estimado, situacao (analisar|participar|talvez|descartar|ganha|perdida), edital_url (Storage), nota_ia (0–100), resumo_ia (texto), riscos_ia (jsonb), checklist_ia (jsonb).
- propostas: cliente_id FK, oportunidade_id FK opcional, licitacao_id FK opcional, numero (sequencial automático AAAA-NNN), paginas, valor_pagina, valor_total (coluna gerada = paginas*valor_pagina), validade, situacao (rascunho|enviada|aprovada|recusada), html (texto gerado), arquivo_url.
- contratos: cliente_id FK, proposta_id FK opcional, numero, objeto, inicio, fim, paginas_contratadas, valor_pagina, valor_total (gerado), indice_reajuste, gestor_nome, fiscal_nome, fiscal_email, situacao (rascunho|ativo|suspenso|em_renovacao|renovado|encerrado|cancelado), arquivo_url.
- aditivos: contrato_id FK, tipo (prazo|valor|paginas|reajuste), novo_fim, paginas_extra, novo_valor_pagina, data, arquivo_url.
- projetos: contrato_id FK, nome, cidade, uf, endereco, meta_diaria, paginas_previstas, inicio, previsao_fim, responsavel_id FK, situacao (planejado|em_andamento|pausado|concluido), token_painel (texto aleatório único, para link público).
- maquinas: projeto_id FK opcional, tipo (scanner|planetario|impressora|outro), marca, modelo, serie, contador_atual, situacao (ativa|manutencao|parada|baixada), valor_aquisicao.
- producao: projeto_id FK, maquina_id FK, operador_id FK profiles, data, turno (manha|tarde|noite), paginas, horas, medicao_id FK opcional (preenchido quando medido), observacao. Índice único (projeto_id, maquina_id, data, turno) para não lançar duas vezes.
- medicoes: contrato_id FK, numero sequencial por contrato, periodo_inicio, periodo_fim, paginas (calculado pela soma da produção vinculada), valor_bruto (gerado), retencoes, valor_liquido (gerado), situacao (rascunho|enviada_aprovacao|aprovada|enviada_fiscal|aceita|contestada|faturada|paga|cancelada).
- financeiro: tipo (receita|despesa), descricao, cliente_id FK opcional, fornecedor (texto), projeto_id FK opcional, contrato_id FK opcional, medicao_id FK opcional, categoria_id FK, conta_id FK, valor, vencimento, pago_em, situacao (aberto|pago|cancelado), nota_fiscal, recorrencia (nenhuma|mensal|anual), anexo_url. "Atrasado" NÃO é situação: é calculado (aberto e vencimento < hoje).
- categorias_financeiras: nome, tipo, cor. contas: nome, banco, saldo_inicial.
- tarefas: titulo, descricao, prazo, prioridade (critica|alta|media|baixa), responsavel_id FK, situacao (a_fazer|fazendo|feita), vinculo_tipo + vinculo_id (a que registro pertence), criada_por_automacao boolean.
- avisos: usuario_id FK (para quem), titulo, mensagem, prioridade, link, lido_em, adiado_ate, origem (manual|automacao|ia|mencao), chave_unica (texto, para a automação não duplicar o mesmo aviso).
- comentarios: vinculo_tipo, vinculo_id, autor_id, texto, mencoes uuid[].
- anexos: vinculo_tipo, vinculo_id, nome, url, tipo_mime, texto_extraido (para a IA pesquisar), resumo_ia.

Views calculadas (security_invoker = true):
- vw_contratos: contrato + paginas_produzidas, paginas_medidas, saldo_paginas, saldo_valor, percentual_consumido, dias_para_vencer, ritmo_medio_30d (páginas/dia), previsao_esgotar_saldo (data em que o saldo acaba no ritmo atual), alerta (vencendo|saldo_baixo|ok).
- vw_projetos: projeto + paginas_hoje, paginas_semana, paginas_mes, paginas_total, percentual_meta_hoje, ritmo_7d, previsao_termino, dias_sem_producao, paginas_a_medir (produção sem medição).
- vw_fluxo_caixa: por dia: entradas, saidas, saldo_acumulado (realizado + previsto separados).
- vw_maquinas: máquina + paginas_mes, horas_mes, paginas_por_hora, dias_parada.

Depois de criar, MIGRE os dados que já estão em registros para as tabelas novas (casando cliente/contrato/projeto pelo nome normalizado, sem acento e minúsculo). O que não casar vai para uma tabela migracao_pendencias com o motivo, e mostre uma tela "Pendências da migração" em Configurações para o ADM ligar à mão. Só depois disso, deixe registros como somente leitura (não apague).
```

---

## PROMPT 2: Automação sem IA (triggers e agendamento)

```
Crie automações no banco (triggers + pg_cron diário às 06:00 de Brasília) usando uma função gerar_aviso(usuario, titulo, mensagem, prioridade, link, chave_unica) que NÃO duplica aviso com a mesma chave_unica em aberto.

Gatilhos imediatos (triggers):
1. Oportunidade passou para "ganho" → cria proposta em rascunho (se não houver) e tarefa "Preparar contrato" para o responsável.
2. Proposta "aprovada" → cria contrato em rascunho já preenchido (cliente, páginas, valor por página, proposta_id) e aviso para o ADM.
3. Contrato passou para "ativo" → cria automaticamente 1 projeto "Projeto <cidade do cliente>" em planejado, com meta_diaria sugerida = paginas_contratadas / dias úteis da vigência; cria lançamentos previstos em financeiro (receita mensal estimada) até o fim da vigência.
4. Licitação "ganha" → cria cliente (se não existir pelo CNPJ/órgão), oportunidade em "ganho" e tarefa "Cadastrar contrato".
5. Produção lançada → atualiza contador da máquina; se o projeto estava "planejado", passa para "em_andamento".
6. Medição "faturada" → cria receita em financeiro (aberto, vencimento = hoje + 30 dias, contrato e medição ligados). Medição "paga" → baixa essa receita.
7. Comentário com @menção → aviso para cada pessoa mencionada (usar mencoes uuid[], não comparar nomes).
8. Financeiro pago com recorrência mensal → cria o próximo lançamento do mês seguinte.

Rotina diária (pg_cron):
- Contrato vencendo em 90, 60, 30 e 15 dias → aviso + cria registro em renovações (se não existir) com páginas sugeridas = ritmo atual × 365.
- Contrato com saldo de páginas < 15% ou previsão de esgotar o saldo em < 60 dias → aviso.
- Projeto em andamento sem produção há 2 dias úteis → aviso para o responsável.
- Projeto com produção de ontem abaixo de 70% da meta → aviso.
- Produção não medida há mais de 30 dias → aviso "Gerar medição" com link.
- Contas a receber vencidas → aviso; a pagar vencendo em 3 dias → aviso.
- Licitação com sessão em 3 dias e situação "participar" → aviso + tarefa "Conferir documentos".
- Máquina sem produção há 5 dias mas com situação "ativa" → aviso "Máquina parada?".
- Tarefa vencida → aviso para o responsável.

Feriados: usar a tabela feriados que já existe para contar dias úteis.

Na tela Configurações → Automações: lista de cada automação com liga/desliga, descrição em linguagem simples, quantas vezes rodou nos últimos 30 dias e botão "Rodar agora" (só ADM). Testes vitest para as funções de dia útil, meta sugerida e previsão de término.
```

---

## PROMPT 3: O motor de IA (uma base para tudo)

```
Crie src/lib/ia/ com uma base única para todas as funções de IA, reutilizando o padrão de src/lib/ia.functions.ts (createServerFn, requireSupabaseAuth, streamResponse do gateway do Lovable com json_schema strict):

- ia/base.ts: função interna perguntarIA({instrucoes, entrada, schema, arquivos?}) que retorna o JSON validado com zod; tratar erro, tempo limite de 60s e devolver mensagem amigável ("Não foi possível agora, tente de novo ou preencha à mão").
- Tabela ia_execucoes: funcao, usuario_id, vinculo_tipo, vinculo_id, entrada_resumo, saida jsonb, aplicada boolean, aplicada_em, avaliacao (util|nao_util), criado_em. Toda chamada grava aqui.
- Limite por empresa configurável (ex.: 500 chamadas/dia) em configuracoes; mostrar uso no painel do ADM.
- Regra de perfil: SUPORTE pode usar IA, mas a função remove valores em R$ do contexto antes de mandar e da resposta antes de devolver.
- Componente <SugestaoIA> reutilizável: mostra o que a IA sugeriu campo a campo (valor atual → valor sugerido), com caixas para marcar o que aplicar, botões "Aplicar selecionados" e "Descartar", e 👍/👎 que grava a avaliação.
- Componente <BotaoIA label="..." onClick> com ícone de brilho, estado carregando e o mesmo visual em todo o sistema.

Não crie nenhuma função de negócio ainda, só a base, a tabela e os componentes, com testes dos utilitários.
```

---

## PROMPT 4: IA no cadastro (preencher sozinho)

```
Usando a base de IA:

1. "Preencher com IA" em TODOS os formulários (cliente, contrato, aditivo, proposta, licitação, financeiro, máquina): o usuário solta PDF, foto ou cola um texto (ex.: e-mail, WhatsApp) e a IA preenche os campos do formulário daquela tabela, inclusive escolhendo o cliente/contrato existente certo (mandar para a IA a lista de id+nome dos candidatos mais parecidos; ela devolve o id). Mostrar no <SugestaoIA> antes de gravar.
2. Ao enviar QUALQUER anexo (tabela anexos), extrair o texto e gerar resumo_ia em 3 linhas automaticamente (em segundo plano).
3. Cliente: ao digitar o CNPJ, buscar os dados públicos (BrasilAPI cnpj, sem chave) e preencher razão social, endereço, cidade, UF, telefone; para órgão público, sugerir esfera.
4. Detector de duplicados: ao salvar cliente, avisar "Parece com X (mesmo CNPJ / nome parecido)" e oferecer abrir o existente.
5. Financeiro: ao colar/enviar uma nota fiscal ou boleto, a IA preenche descrição, fornecedor, valor, vencimento e SUGERE a categoria com base nas categorias usadas antes para o mesmo fornecedor (passar o histórico como contexto).
6. Contrato a partir do PDF: além dos campos, a IA extrai uma lista de obrigações e prazos do contrato e oferece criar as tarefas correspondentes (cada uma com data), e preenche gestor/fiscal.
```

---

## PROMPT 5: IA no comercial (licitação, proposta, funil)

```
1. Licitações: ao enviar o edital (PDF), a IA gera e grava em licitacoes:
   - resumo_ia (objeto, prazo, local, quantidade estimada de páginas, critério de julgamento);
   - checklist_ia (documentos exigidos: habilitação jurídica, fiscal, técnica, econômica — cada item com status "temos/não temos/verificar" comparando com os documentos da empresa cadastrados em Empresa);
   - riscos_ia (cláusulas perigosas: multa alta, prazo curto, exigência de atestado específico);
   - nota_ia 0–100 de "vale a pena participar", com o porquê em 3 tópicos, considerando distância (UF da empresa), tamanho, histórico de licitações ganhas/perdidas parecidas.
   Na lista de licitações, ordenar por nota_ia e mostrar um selo colorido.
2. Proposta automática: botão "Gerar proposta com IA" na oportunidade/licitação: puxa cliente, páginas, preço médio por página das propostas aprovadas anteriores (sugerir valor_pagina com faixa mín/méd/máx), e escreve o texto da proposta no modelo da empresa (timbrado com logo de Empresa). Editor para ajustar, depois PDF e Word.
3. Funil inteligente: para cada oportunidade aberta, a IA calcula probabilidade sugerida e "próximo passo recomendado" (ex.: "ligar para o secretário, proposta enviada há 12 dias sem resposta"), mostrado no cartão. Rodar sozinho todo dia às 07:00 para oportunidades paradas há mais de 7 dias e criar tarefa para o responsável.
4. Motivo de perda: ao marcar "perdido", a IA sugere o motivo a partir dos comentários e anexos; no relatório, agrupar motivos.
5. E-mail de follow-up: botão "Escrever e-mail" que gera o texto (cobrar retorno de proposta, enviar medição ao fiscal, avisar renovação) para copiar — não envia sozinho.
```

---

## PROMPT 6: IA na operação (produção, previsão, anomalia)

```
1. Lançar produção rápido: tela "Lançar produção" com cartões dos projetos do usuário; ao abrir, já vem cada máquina do projeto em uma linha com o operador da última vez e as horas padrão do turno; o usuário só digita páginas. Botão "Lançar por foto": tira foto da folha de controle/contador e a IA preenche as linhas (máquina, páginas, horas) para conferir.
2. Detecção de anomalia (sem IA, regra estatística no banco): marcar lançamento como suspeito se paginas/hora estiver fora de 3 desvios do histórico da máquina, ou se o contador da máquina não bater com as páginas lançadas; mostrar selo "Conferir" e aviso para o responsável.
3. Previsão: no detalhe do projeto e do contrato, gráfico de produção real × meta com a linha de previsão até o fim (ritmo dos últimos 14 dias), e a frase calculada "No ritmo atual, termina em DD/MM (X dias antes/depois do previsto)". A IA escreve 2 sugestões práticas se estiver atrasado (ex.: "adicionar 1 turno à tarde na máquina X recupera o atraso em 9 dias").
4. Medição automática: botão "Gerar medição" no contrato: pega toda produção não medida do período, cria a medição com páginas e valores calculados, vincula a produção e gera o PDF do relatório de medição com logo. A IA escreve o texto do relatório (resumo do período, ocorrências).
5. Relatório do dia (automático 18:00): para cada projeto com produção, montar o resumo do dia (páginas, % da meta, melhor máquina, ocorrências) e deixar disponível no painel público do projeto e como aviso para o gestor.
```

---

## PROMPT 7: IA no financeiro

```
1. Conciliação: tela "Importar extrato" (OFX ou CSV do banco). Para cada linha, o sistema casa automaticamente com lançamentos em aberto (mesmo valor ±1% e data ±5 dias); a IA sugere o casamento dos que sobraram e a categoria dos que não existem. O usuário confirma em lote.
2. Previsão de caixa: fluxo de caixa para os próximos 90 dias = lançamentos previstos + medições a faturar (pela produção não medida × valor por página) + despesas recorrentes. Alerta "saldo fica negativo em DD/MM" no topo do dashboard do ADM.
3. Custo por projeto: margem de cada projeto (receitas das medições − despesas ligadas ao projeto − custo das máquinas rateado), com selo verde/amarelo/vermelho. A IA comenta em 2 linhas os projetos com margem abaixo de 15%.
4. Cobrança: para receitas vencidas, botão "Escrever cobrança" (texto educado com número da nota, valor e vencimento) — SUPORTE não vê.
```

---

## PROMPT 8: Assistente com perguntas livres (ferramentas)

```
Crie o "Assistente DigitalGov": botão flutuante em todas as telas (e atalho Ctrl+K) que abre um chat lateral.

- Funciona com chamada de ferramentas (tool calling) pelo gateway de IA do Lovable. As ferramentas são funções do servidor que consultam o banco COM o RLS do usuário logado (nunca service role):
  buscar_clientes, buscar_contratos (com saldo e vencimento da vw_contratos), producao_periodo(projeto, de, até), fluxo_caixa(de, até), licitacoes_abertas, minhas_tarefas, avisos_abertos, resumo_registro(tipo, id).
- Ferramentas que ALTERAM dados (criar_tarefa, criar_aviso, lancar_producao, mudar_situacao) só executam depois que o usuário clicar em "Confirmar" num cartão que mostra exatamente o que será feito.
- Sabe em que tela o usuário está (passar tipo+id da página atual como contexto): "resuma este contrato", "quanto falta medir aqui?".
- Respostas curtas, com links para os registros citados, números formatados e, quando pedir, uma tabela ou gráfico simples.
- Guardar conversas em ia_conversas (por usuário). SUPORTE: sem valores em R$.
- Exemplos para mostrar como sugestões ao abrir: "Quais contratos vencem nos próximos 60 dias?", "Quanto a cidade X produziu este mês?", "Quais licitações valem a pena esta semana?", "Crie uma tarefa para ligar ao fiscal de Y amanhã".
```

---

## PROMPT 9: Dashboard inteligente e briefing diário

```
1. Dashboard por perfil:
   - ADM/GERENTE: caixa previsto 30/90 dias, contratos em risco (vencendo / saldo baixo), produção do mês × meta, medições a faturar em R$, funil comercial, licitações com melhor nota.
   - SUPORTE (operação): meus projetos com % da meta de hoje, máquinas paradas, minhas tarefas, botão grande "Lançar produção".
2. "Bom dia" (briefing): ao primeiro acesso do dia, cartão no topo com 5 a 8 itens priorizados gerados pela IA a partir dos avisos, tarefas e indicadores do usuário (ex.: "Contrato 045/2025 de Cidade X vence em 30 dias e tem 22% de saldo — iniciar renovação"), cada item com link e botão "Feito"/"Adiar". Gerar uma vez por dia por usuário (guardar em ia_execucoes) para não gastar chamada a cada visita.
3. Central de avisos: agrupar por prioridade, ações em massa (resolver, adiar 1/3/7 dias), contador no sino do topo, e o próprio aviso traz o botão da ação (ex.: "Gerar medição", "Abrir renovação").
4. Painel público do projeto (/p/:token): produção do dia/semana/mês, gráfico, meta, equipe e o resumo do dia gerado no Prompt 6, atualizando a cada 60 s, sem login e sem valores em R$.
```

---

## PROMPT 10: Telas em abas e acabamento

```
Refaça as telas sobre as tabelas novas (apagar o modulo.tsx/detalhe.tsx genéricos depois que tudo estiver migrado):

Menu: Início | Comercial (Clientes, Oportunidades, Licitações, Propostas) | Contratos | Operação (Projetos, Lançar produção, Máquinas, Medições) | Financeiro (Fluxo de caixa, Lançamentos, Conciliação) | Relatórios | Avisos | Administração.

Detalhe do contrato — abas: Resumo (indicadores da vw_contratos + previsão + texto da IA "situação do contrato em 3 linhas") | Projetos | Produção | Medições | Aditivos | Financeiro | Documentos (anexos com resumo IA) | Renovação | Histórico | Comentários.
Detalhe do projeto — abas: Resumo (meta, ritmo, previsão, gráfico) | Lançamentos | Máquinas | Equipe | Custos | Medições | Painel público (link, liga/desliga, prévia) | Histórico | Comentários.
Detalhe do cliente — abas: Resumo | Contatos | Oportunidades | Propostas | Contratos | Projetos | Financeiro | Documentos | Histórico.
Detalhe da licitação — abas: Análise IA (nota, resumo, riscos, checklist) | Dados | Documentos | Proposta | Histórico.

Em toda lista: cartões, busca, filtros em chips, ordenação, "Novo" com Preencher com IA, ações rápidas (mudar situação, abrir, arquivar). Projetos também com visão Quadro (kanban por situação, arrastar muda a situação).

Relatórios: produção por período/projeto/máquina, contratos (saldo e vigência), medições, financeiro, funil — exportar PDF (com logo da empresa), Excel e CSV. Botão "Explicar com IA" que escreve uma análise curta do relatório gerado.

Ao final: rode todos os testes, corrija o que falhar, e me mostre uma lista do que foi feito e do que ficou pendente.
```

---

## Ordem recomendada e checagem

| Passo | Prompt | Como testar |
|---|---|---|
| 1 | 0 e 1 | Pendências da migração vazias ou resolvidas; contrato mostra saldo calculado |
| 2 | 2 | Aprovar uma proposta e ver o contrato criado; ativar o contrato e ver o projeto e o financeiro criados |
| 3 | 3 e 4 | Enviar o PDF de um contrato e conferir a sugestão campo a campo |
| 4 | 5 | Enviar um edital e ver a nota, os riscos e o checklist |
| 5 | 6 | Lançar produção por foto; gerar uma medição e o PDF dela |
| 6 | 7 | Importar um extrato e conciliar |
| 7 | 8 | Perguntar ao assistente "quais contratos vencem em 60 dias?" |
| 8 | 9 e 10 | Briefing do dia, abas completas, relatório em PDF |

**Custo de IA:** os itens 2, 3, 5 e 6 do Prompt 2 e as previsões do Prompt 6 são **regra no banco** e não gastam IA. A IA só entra para:
- ler documentos;
- escrever textos;
- sugerir;
- responder no assistente.

O briefing é gerado uma vez por dia.
