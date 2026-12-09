# Prompt do Lovable: estrutura das abas do sistema inteiro

Este arquivo define **onde fica cada coisa**: o menu e as abas de cada tela, módulo por módulo.
Cole no Lovable **uma parte por vez e na ordem** (Parte 1, depois 2, depois 3). Espere terminar e teste antes da próxima.

---

## Parte 1: regras das abas e menu

```text
Organize o sistema inteiro com esta ESTRUTURA DE MENU E ABAS. Não crie telas soltas: tudo fica dentro do menu e das abas abaixo.

REGRAS DE TODAS AS ABAS
- Barra de abas logo abaixo do cabeçalho da tela, com ícone + nome + contador quando fizer sentido (ex.: "Equipe 5", "Medições 3"). A aba ativa fica com sublinhado na cor do grupo do menu.
- A aba aberta fica no endereço (ex.: /projetos/123?aba=equipe), então recarregar ou mandar o link abre na mesma aba.
- Cada aba carrega o conteúdo só quando é aberta, com esqueleto enquanto carrega.
- Aba vazia nunca mostra só "Nenhum registro": mostra um texto explicando e o botão da ação (ex.: "+ Adicionar pessoa").
- Abas que a pessoa não pode ver (pelo perfil) não aparecem.
- No celular as abas rolam na horizontal; o cabeçalho da tela encolhe ao rolar.
- Toda tela de DETALHE tem, no fim, as abas fixas: Documentos (anexos com prévia e upload arrastando), Histórico (linha do tempo de alterações: quem, quando, antes → depois) e Comentários (com @menção que gera aviso).

MENU LATERAL (grupos com cor própria; o item ativo fica destacado)
- Visão geral (índigo): Dashboard · Avisos · Tarefas e agenda
- Comercial (fúcsia): Clientes · Funil · Propostas · Licitações
- Contratos (azul): Contratos · Projetos (cidades) · Medições · Renovações
- Operação (verde): Lançar produção · Produção · Máquinas
- Financeiro (âmbar): Notas fiscais · Contas a receber · Contas a pagar · Fluxo de caixa · Bancos · DRE
- Relatórios (ciano): Relatórios
- Administração (vermelho): Usuários · Configurações · Importação · Auditoria
Barra superior: busca geral (Ctrl+K), "+ Novo", avisos, assistente de IA e menu do usuário.
```

---

## Parte 2: abas de Visão geral, Comercial, Contratos e Operação

```text
Crie estas abas exatamente nesta ordem.

DASHBOARD (abas conforme o perfil)
- Hoje: produção de hoje × meta, por projeto e por máquina; avisos críticos; minhas tarefas.
- Produção: gráfico diário 30 dias com meta, por cidade, por pessoa.
- Contratos: saldo dos contratos ativos, a vencer, previsão de término.
- Financeiro (só ADM): a faturar, faturado, a receber, caixa, receita × despesa.
- Comercial: funil, propostas abertas, licitações da semana.

AVISOS: Abertos · Lidos · Regras (só ADM)
TAREFAS E AGENDA: Minhas · Da equipe · Quadro (Kanban) · Calendário

CLIENTE (detalhe)
Resumo (dados, endereço, CNPJ) · Contatos (gestor, fiscal, com telefone/WhatsApp) · Contratos · Projetos · Propostas · Licitações · Financeiro (notas e contas a receber) · Portal do cliente (acessos do fiscal) · Documentos · Histórico · Comentários

FUNIL: Quadro por etapa · Lista · Metas
PROPOSTAS: Lista · Gerador de propostas (modelos com papel timbrado) · Simulador de preço
PROPOSTA (detalhe): Resumo · Itens e valores · Documento (gerar no papel timbrado, PDF e Word) · Aprovação (desconto e quem aprovou) · Documentos · Histórico · Comentários
LICITAÇÕES: Radar · Em andamento (quadro) · Calendário de sessões · Certidões · Atestados
LICITAÇÃO (detalhe): Resumo (órgão, objeto, data e hora da sessão) · Edital (leitura pela IA, exigências) · Checklist de documentos · Proposta · Sessão e resultado · Documentos · Histórico · Comentários

CONTRATOS: Lista em cartões · Quadro por status · A vencer
CONTRATO (detalhe)
1. Resumo: objeto, cliente e contatos, valores e reajuste, faturamento e pagamento, retenções, campos extras, resumo da IA.
2. Projetos (cidades): cartões dos projetos com hoje × meta e total; "+ Novo projeto".
3. Consumo: consumido × ritmo ideal, páginas por mês, consumo por projeto, previsão de término.
4. Medições: linha do tempo das medições; "Montar medição".
5. Financeiro: notas fiscais, contas a receber, faturado × recebido.
6. Aditivos.
7. Empenhos (com saldo de cada um).
8. Serviços adicionais.
9. Equipe: pessoas de todos os projetos do contrato.
10. Renovação: situação, histórico do contrato anterior, proposta de renovação.
Depois: Documentos · Histórico · Comentários

PROJETOS (cidades): Cartões · Quadro por status · Mapa/lista por cidade
PROJETO (detalhe)
1. Visão geral: endereço (abrir no mapa), datas, meta, gestor, quem trabalhou hoje, avisos do projeto.
2. Produção: gráfico 30 dias com meta, por máquina, por pessoa, lançamentos; "Lançar produção".
3. Equipe: cartões das pessoas com função, telefone, com ou sem login, páginas no mês.
4. Máquinas: máquinas do local com status e contador.
5. Custos do local: aluguel, café da manhã, alimentação, hospedagem, transporte, salários, material; total mensal e custo por página.
6. Medições: o que já foi medido e o que falta medir deste projeto.
7. Ocorrências: paradas e problemas com tempo perdido.
8. Painel do gestor: link secreto, logo, o que aparece, quem aparece, prévia.
Depois: Documentos · Histórico · Comentários

MEDIÇÕES: Rascunho · Aguardando aprovação · Com o fiscal · Para faturar · Todas
MEDIÇÃO (detalhe): Itens (um por projeto) · Conferências · Boletim (gerar e imprimir) · Aceite do fiscal · Nota fiscal · Documentos · Histórico · Comentários
RENOVAÇÕES: Em andamento (quadro por etapa) · Concluídas
RENOVAÇÃO (detalhe): Resumo · Consumo do contrato atual · Proposta · Checklist · Documentos · Histórico

LANÇAR PRODUÇÃO: tela única (sem abas): projeto → dia → páginas por máquina → "Lançar".
PRODUÇÃO: Painel · Lançamentos · Ocorrências · Metas
MÁQUINAS: Cartões · Manutenções
MÁQUINA (detalhe): Resumo · Produção · Leituras do contador · Manutenções · Documentos · Histórico
```

---

## Parte 3: abas de Financeiro, Relatórios e Administração

```text
Crie estas abas exatamente nesta ordem.

NOTAS FISCAIS: Para emitir · Emitidas · Canceladas
NOTA (detalhe): Resumo · Retenções · Conta a receber · Arquivos (PDF e XML) · Histórico

CONTAS A RECEBER: Em aberto · Atrasadas · Recebidas · Régua de cobrança
CONTA A RECEBER (detalhe): Resumo · Recebimentos (baixas) · Cobranças enviadas · Documentos · Histórico

CONTAS A PAGAR: A pagar · Aguardando aprovação · Pagas · Fornecedores · Categorias · Centros de custo
CONTA A PAGAR (detalhe): Resumo · Rateio por centro de custo · Pagamentos · Documentos · Histórico

FLUXO DE CAIXA: Por período · Por categoria · Lançamentos · Contas
(filtros no topo: período, agrupar por dia/semana/mês, conta, incluir custos dos projetos, incluir medições sem nota)

BANCOS: Contas · Movimentos · Conciliação · Transferências
DRE: Mensal · Acumulada · Margem por contrato · Margem por projeto

RELATÓRIOS: Relatórios (catálogo por categoria; PDF, Word, Excel e CSV com a logo) · Modelos de documento · Agendados

USUÁRIOS: Usuários · Funções · Permissões por perfil · Limites de aprovação
USUÁRIO (detalhe): Resumo · Dados · Projetos e equipes · Produção · Acessos e sessões · Histórico

CONFIGURAÇÕES: Empresa (dados e logo) · Documentos (papel timbrado) · Campos extras · Segurança · LGPD · Avisos · Simulador · Integrações (chaves ficam em Secrets) · Numeração dos códigos · Feriados

IMPORTAÇÃO: Nova importação (4 passos) · Histórico
AUDITORIA: Alterações · Acessos · Exportações

Depois revise: abra cada tela e cada aba com os perfis ADM, GERENTE e SUPORTE, recarregue a página dentro de uma aba e confirme que ela continua aberta, e que nenhuma aba aparece vazia sem explicação.
```
