# Prompt do Lovable: tirar a cara de planilha e deixar as abas completas

Cole os prompts abaixo no Lovable, **um por vez e na ordem**. Espere terminar e teste antes de mandar o próximo.
O objetivo é que as telas deixem de parecer uma tabela de planilha (como a tela de Projetos com "Código | Nome do projeto | Contrato | Cidade | UF") e virem telas de sistema: cartões nas listas e detalhes com abas completas.

---

## Prompt A: listas em cartões (sem cara de planilha)

```text
Mude o visual de TODAS as telas de lista (Contratos, Projetos, Clientes, Máquinas, Propostas, Medições, Usuários). Elas não podem parecer planilha: nada de grade com cabeçalho cinza e colunas "Código | Nome | Contrato | Cidade | UF".

PADRÃO NOVO DAS LISTAS
- Topo: título, botão "+ Novo …" colorido, busca grande e filtros em "chips" clicáveis (ex.: Todos · Em andamento · Planejado · Pausado · Concluído, com a contagem em cada um). "Ver arquivados" vira um chip discreto no fim.
- Lista em CARTÕES (grade de 3 colunas no computador, 2 no tablet, 1 no celular). Cada cartão mostra o que importa com hierarquia:
  - linha 1: ícone + nome em destaque e a etiqueta colorida do status no canto;
  - linha 2: informação secundária em cinza (cidade/UF, cliente, nº do contrato);
  - meio: 2 ou 3 números grandes (ex.: "Hoje 1.560 / meta 2.000" com barra de progresso colorida, "Saldo 137.697 pág.");
  - rodapé do cartão: ícones pequenos com contagens (pessoas, máquinas) e a data da última atualização.
- O cartão inteiro é clicável e abre o DETALHE. Passar o mouse levanta o cartão (sombra).
- Alternar visualização (ícones no topo): Cartões (padrão) · Quadro por status (Kanban, arrastar muda o status) · Lista compacta (linhas com avatar/ícone, nome, status e números, SEM grade de planilha).
- Lista vazia: ilustração + texto explicando + botão "Cadastrar o primeiro projeto". Nunca só "Nenhum registro."
- Cadastrar e editar abrem um PAINEL LATERAL com o formulário em seções (não edita dentro da lista).
- No celular: cartões em uma coluna, filtros em carrossel horizontal, botão "+" flutuante no canto.
```

---

## Prompt B: detalhe do CONTRATO com abas completas

```text
Refaça a tela de DETALHE DO CONTRATO (abre ao clicar no cartão).

CABEÇALHO (fixo no topo da página)
- Código e nº do contrato, nome do cliente, etiqueta de status, vigência "até 18/01/2027 · faltam 40 dias" (laranja se < 60 dias, vermelho se < 30).
- Botões: Editar, Lançar produção, Montar medição, Iniciar renovação, Gerar documento (relatório, atestado), menu ⋯ (Arquivar, Duplicar).
- Faixa de indicadores coloridos: Páginas contratadas · Consumido (barra %) · Saldo · Valor total · A faturar · Recebido · Previsão de término.

ABAS (cada uma com conteúdo completo, contador no nome da aba quando fizer sentido)
1. Resumo: dados principais em blocos (Objeto, Cliente e contatos — gestor e fiscal com telefone/WhatsApp clicável —, Valores e reajuste, Faturamento e pagamento, Retenções), resumo do contrato gerado pela IA, campos extras personalizados, alertas ativos do contrato.
2. Projetos (cidades): cartões de cada projeto com cidade/UF, status, hoje × meta com barra, total produzido e botão "+ Novo projeto" (já ligado a este contrato). Mapa/lista das cidades.
3. Consumo: gráfico consumido acumulado × ritmo ideal (linha tracejada), páginas por mês, consumo por projeto (barras), previsão de término.
4. Medições: linha do tempo das medições (período, páginas, valor líquido, status colorido, aceite do fiscal) e botão "Montar medição".
5. Financeiro: notas fiscais, contas a receber (pago/aberto/atrasado), total faturado × recebido, empenhos com saldo de cada um.
6. Aditivos e empenhos: lista em cartões com tipo, data, efeito (prazo, páginas, valor) e justificativa; botões de novo aditivo e novo empenho.
7. Equipe: todas as pessoas dos projetos deste contrato com função, cidade e telefone.
8. Documentos: arquivos anexados (contrato assinado, aditivos, ordem de serviço) com prévia, upload arrastando, e documentos gerados (boletins, relatórios).
9. Histórico: linha do tempo de tudo (quem fez o quê e quando, valor antigo → novo) e comentários com @menção.
```

---

## Prompt C: detalhe do PROJETO (cidade) com abas completas

```text
Refaça a tela de DETALHE DO PROJETO.

CABEÇALHO
- Logo do projeto (se tiver), nome, "Cidade/UF · Contrato nº · Cliente", etiqueta de status, gestor do projeto com foto/iniciais.
- Botões: Lançar produção (principal), Iniciar / Pausar / Concluir / Reabrir conforme o status, Editar, Ver contrato, Copiar link do painel.
- Indicadores coloridos: Hoje × meta (com %) · No mês · Média por dia · Total produzido / previstas (barra) · A medir · Custo do local no mês · Saldo do contrato.

ABAS
1. Visão geral: endereço do local com botão "Abrir no mapa", datas de início e fim, meta diária, observações, campos extras; cartões "Produção de hoje por máquina" e "Quem trabalhou hoje"; avisos do projeto (máquina parada, abaixo da meta, custo vencendo).
2. Produção: gráfico dos últimos 30 dias com a meta tracejada, filtro de período, totais por máquina e por pessoa (páginas, dias trabalhados, média, páginas/hora), lista dos lançamentos com quem lançou; botão "Lançar produção" já com este projeto escolhido.
3. Equipe: cartões das pessoas (iniciais, nome, função, telefone/WhatsApp clicável, com ou sem login, desde quando, páginas no mês); "+ Adicionar pessoa" (escolher usuário do sistema ou só nome); marcar quem aparece no painel do gestor.
4. Máquinas: cartões das máquinas do local (código, modelo, status colorido, contador, páginas no mês, próxima manutenção); "Trazer máquina para este projeto".
5. Custos do local: cartões por tipo (Aluguel do local, Café da manhã, Alimentação, Hospedagem, Transporte, Salários, Material, Outro) com valor, mensal ou único, dia do pagamento e período; total mensal em destaque e custo por página produzida; esses custos entram no fluxo de caixa.
6. Ocorrências: máquina parada, falta de energia, atraso do órgão, etc., com tempo perdido e quem registrou.
7. Painel do gestor: link secreto (copiar, abrir, gerar novo), liga/desliga, título, subtítulo, logo, o que aparece e quem aparece, com prévia ao lado.
8. Documentos: fotos do local, termos, autorizações (upload arrastando, prévia).
9. Histórico: linha do tempo e comentários.
```

---

## Prompt D: formulários e acabamento

```text
Acabamento geral:
- Formulários de cadastro em PAINEL LATERAL, divididos em seções com título (ex.: Projeto · Local · Metas · Responsável), campos grandes, ajuda embaixo de cada campo, obrigatórios com *, validação na hora e botões "Salvar" e "Salvar e novo" fixos no rodapé do painel.
- Ao criar um contrato, a próxima tela já pergunta "Cadastrar as cidades (projetos) deste contrato?" com um formulário rápido para adicionar várias cidades seguidas.
- Abas: guardar a aba aberta no endereço (?aba=equipe), mostrar contador (Equipe 5, Medições 3), rolar na horizontal no celular, carregar o conteúdo só ao abrir a aba, esqueleto enquanto carrega e estado vazio com botão de ação em cada aba.
- Cores por grupo do menu mantidas (Contratos azul, Operação verde, Financeiro âmbar…), cartões com cantos arredondados, sombra suave e faixa colorida no topo; modo escuro em tudo.
- Cadastre dados de exemplo no banco (seed): 3 contratos, 6 projetos em 3 cidades com equipe, máquinas, custos e 30 dias de produção, para nenhuma tela abrir vazia.
- Teste: abra cada aba de um contrato e de um projeto, recarregue a página e confira se os números batem com os lançamentos.
```
