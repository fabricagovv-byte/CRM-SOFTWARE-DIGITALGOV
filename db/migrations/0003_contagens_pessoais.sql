-- Contagem dos próprios acessos (o log completo continua visível só para o ADM)
create function app.meus_acessos(p_desde timestamptz) returns integer
language sql stable security definer set search_path = public, pg_temp as $$
  select count(*)::int from log_auditoria
   where usuario_id = app.usuario_id() and acao = 'login' and data_hora >= p_desde
$$;
revoke execute on function app.meus_acessos(timestamptz) from public;
grant execute on function app.meus_acessos(timestamptz) to dg_app;
