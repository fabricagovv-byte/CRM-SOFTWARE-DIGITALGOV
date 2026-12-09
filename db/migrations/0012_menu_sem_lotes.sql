-- Lotes saíram do sistema (produção é lançada por projeto + máquina + dia): o item some do menu.
-- A tabela continua guardando o histórico antigo.
update public.modulos set arquivado = true where codigo = 'lotes';
