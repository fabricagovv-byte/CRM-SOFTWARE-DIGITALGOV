-- 0010: meta diária visível nos painéis de produtividade (sem expor o restante do cadastro de usuários).
create or replace view public.usuarios_nomes with (security_barrier) as
  select id, nome, perfil, ativo, meta_diaria_paginas from public.usuarios where not arquivado;

-- o status da conta a receber é calculado por gatilho (não vem no UPDATE): "update of status" nunca disparava,
-- e a medição não passava para "Paga" na baixa.
drop trigger efeitos on public.contas_receber;
create trigger efeitos after update on public.contas_receber for each row
  when (old.status is distinct from new.status) execute function app.tg_receber_depois();
