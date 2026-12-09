# Prompt do Lovable: cadastro em modo planilha (contratos, projetos, equipe, custos e produção)

Cole os prompts abaixo no Lovable, **um por vez e na ordem**. Espere terminar e teste antes de mandar o próximo.
Eles transformam as telas de cadastro numa planilha completa, parecida com o Excel. Com isso, o contrato, os projetos (cidades), a equipe, os custos do local e a produção ficam numa coisa só, ligada.

---

## Prompt A: componente de planilha (base para todas as telas)

```text
Crie um componente reutilizável <Planilha> e use em todas as telas de cadastro. Ele deve parecer e funcionar como uma planilha do Excel / Google Sheets, conectado ao banco (Supabase), sem botão "Salvar".

APARÊNCIA
- Grade com linhas finas, cabeçalho fixo no topo (fundo cinza-claro, texto em maiúsculas pequenas), primeira coluna (código/nome) congelada à esquerda ao rolar para o lado, números de linha à esquerda, linhas zebradas bem suaves.
- Altura de linha compacta (36 px), fonte 14 px, números alinhados à direita com separador brasileiro (1.234,56), moeda R$, datas dd/mm/aaaa.
- Linha de TOTAIS fixa no rodapé (soma das colunas de número e moeda; contagem na primeira coluna).
- Status como etiqueta colorida dentro da célula (verde Ativo/Em andamento, azul Planejado, amarelo Pausado, cinza Concluído/Encerrado, vermelho Atrasado).
- No celular: a grade rola para o lado com a primeira coluna congelada; botão "Abrir" em cada linha mostra o registro em formulário de tela cheia.

EDIÇÃO
- Clicar numa célula seleciona (borda azul); Enter ou digitar começa a editar; Enter grava e desce; Tab grava e vai para a direita; Esc cancela; setas navegam; Delete limpa a célula.
- Editor certo para cada tipo: texto, número, moeda, data (calendário), lista (menu), sim/não (caixa), referência a outro cadastro (busca com autocompletar, ex.: escolher o contrato ou o usuário digitando).
- Gravação automática célula a célula (update só daquela coluna). Enquanto grava, um pontinho cinza na célula; gravou, some; deu erro, a célula fica vermelha com a mensagem do banco no balão (ex.: "Preencha o campo Cidade", "Contrato encerrado").
- Última linha sempre vazia, escrita "+ nova linha": começar a digitar nela cria o registro. Campos obrigatórios que faltam ficam com fundo amarelo até preencher; o registro só é criado no banco quando todos os obrigatórios estiverem preenchidos.
- Colar do Excel: Ctrl+V com várias linhas e colunas preenche a grade a partir da célula selecionada (cria linhas novas se precisar), valida cada célula e mostra um resumo "12 linhas coladas, 2 com erro" com as células de erro em vermelho.
- Selecionar várias linhas (caixa à esquerda) e: Arquivar, Duplicar, Alterar campo em massa (ex.: status de todas), Exportar.
- Desfazer (Ctrl+Z) da última alteração.

FILTROS E VISUALIZAÇÃO
- Barra acima da grade: busca geral, botão Filtros (por coluna), Ordenar clicando no cabeçalho, Colunas (mostrar/ocultar/reordenar arrastando, largura arrastando a borda), Agrupar por (ex.: por cidade, por contrato, por status) com subtotal em cada grupo.
- Guardar o jeito de ver por usuário (colunas, filtros, ordem) e "Visões salvas" (ex.: "Projetos em andamento de MG").
- Botões Exportar Excel / CSV / PDF (com a logo da empresa) e Importar planilha (conferência antes de gravar).

SEGURANÇA
- Respeitar as permissões (RLS): coluna de valor em R$ some para quem não pode ver valores; célula de quem só pode ver fica cinza e não edita.
- Toda alteração vai para a linha do tempo/auditoria (quem, quando, valor antigo → novo).
```

---

## Prompt B: contrato com projetos, equipe, custos e produção numa planilha só

```text
Use a <Planilha> para montar o cadastro completo e ligado: CONTRATO → PROJETOS (cidades) → EQUIPE, CUSTOS DO LOCAL e PRODUÇÃO.

1) TELA CONTRATOS (planilha)
Colunas: Código (automático CT-AAAA-NNN), Nº do contrato, Cliente (referência), Objeto, Início, Fim, Páginas contratadas, Valor por página (R$), Valor total (calculado = páginas × valor, só leitura), Consumido (calculado), Saldo de páginas (calculado), % consumido (barra dentro da célula), Status, Responsável, e os Campos extras que o ADM criou.
- Cada linha tem uma seta ▸ à esquerda: ao abrir, aparece embaixo dela uma SUBPLANILHA com os PROJETOS daquele contrato (planilha dentro da planilha, recuada), onde já dá para digitar novos projetos sem sair da tela.
- Ao criar um contrato, a subplanilha de projetos abre sozinha com uma linha vazia, pedindo a primeira cidade.

2) TELA PROJETOS (planilha)
Colunas: Código (PRJ-AAAA-NNN), Contrato (referência, obrigatório), Nome do projeto, Cidade, UF, Endereço do local, Status (Planejado | Em andamento | Pausado | Concluído), Início, Fim previsto, Meta diária (páginas), Páginas previstas, Produzido hoje (calculado), Produzido no mês (calculado), Total produzido (calculado), % das previstas (barra), Pessoas (contagem), Máquinas (contagem), Custo do mês (R$, calculado), Gestor do projeto, Painel no ar (sim/não).
- Agrupar por Cidade ou por Contrato com subtotais.
- Seta ▸ em cada projeto abre três abas embaixo da linha: Equipe, Custos do local, Produção (cada uma é uma subplanilha editável).
- Botão "Quadro" alterna para o Kanban por status (arrastar muda o status), mantendo os mesmos filtros.

3) SUBPLANILHA EQUIPE DO PROJETO
Colunas: Pessoa (usuário do sistema — opcional), Nome (preenchido sozinho se escolher o usuário), Função (referência à tabela de funções), Telefone/WhatsApp, Entrou em, Saiu em, Aparece no painel do gestor (sim/não), Páginas no mês (calculado).

4) SUBPLANILHA CUSTOS DO LOCAL
Colunas: Tipo (Aluguel do local | Café da manhã | Alimentação | Hospedagem | Transporte | Salários | Material | Outro), Descrição, Valor (R$), Recorrência (Mensal | Único), Dia do pagamento, A partir de, Até.
Rodapé com "Custo mensal" e "Custo total previsto até o fim do projeto". Esses custos entram no fluxo de caixa como saídas previstas, mês a mês.

5) PLANILHA DE PRODUÇÃO (lançamentos)
Colunas: Data, Projeto (cidade), Máquina (só as do projeto), Operador, Turno, Páginas, Horas, Páginas/hora (calculado), Observação.
- Modo "Lançar o dia": escolho Projeto e Data no topo e a planilha já vem com UMA LINHA POR MÁQUINA do projeto; só digito páginas e horas e aperto "Lançar tudo" (grava tudo de uma vez; se uma linha der erro, nenhuma é gravada).
- Regras do banco: data no futuro não pode; projeto Pausado/Concluído não pode; máquina em manutenção não pode; o lançamento desconta o saldo do contrato na hora.
- Agrupar por dia/projeto/máquina/operador com subtotais e meta do dia (célula vermelha se abaixo da meta).

6) LIGAÇÕES E TOTAIS (tudo calculado no banco, nunca no navegador)
- Views: contratos_saldo (consumido = soma dos lançamentos; saldo; % consumido; previsão de término pela média dos últimos 30 dias) e projetos_resumo (hoje, mês, total, média por dia, pessoas, máquinas, custo do mês).
- Mudou um lançamento → contrato, projeto, dashboard e painel do gestor atualizam sozinhos (realtime do Supabase).

7) DADOS DE EXEMPLO (seed no banco)
2 clientes, 3 contratos, 6 projetos em 3 cidades (1 Planejado), 7 funções, equipe com e sem login, custos (aluguel, café da manhã, hospedagem), 4 máquinas ligadas aos projetos e 30 dias de produção. Assim nenhuma tela abre vazia ("Nenhum registro").
```

---

## Prompt C: conferência final

```text
Revise as planilhas:
1. Crie um contrato digitando direto na planilha, abra a seta, cadastre 2 cidades, cole 3 pessoas da equipe do Excel (Ctrl+V), lance a produção do dia: confira se saldo do contrato, totais do projeto, dashboard e fluxo de caixa mudaram após recarregar a página.
2. Tente gravar algo errado (cidade vazia, data no futuro, máquina em manutenção, valor em texto): a célula deve ficar vermelha com a mensagem e nada errado pode ser gravado.
3. Entre como Operador: não vê valores em R$, não edita contratos, só lança produção nos projetos da sua equipe.
4. Teste no celular: primeira coluna congelada, rolagem lateral e o botão "Abrir" com o formulário.
```

---

### Dica

Se o Lovable mostrar "Nenhum registro" (como na tela de Projetos), mande: **"Cadastre os dados de exemplo do Prompt B item 7 direto no banco (migração/seed) e confira se a planilha de Projetos lista os 6 projetos."**
