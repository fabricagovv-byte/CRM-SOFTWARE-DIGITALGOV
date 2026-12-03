-- Apoio ao agendador do servidor: relatórios agendados (executados com a visão de quem agendou)
-- e envio por e-mail das etapas da régua de cobrança.

create function app.agendamentos_devidos() returns setof public.agendamentos_relatorio
language sql stable security definer set search_path = public, pg_temp as $$
  select * from agendamentos_relatorio
   where ativo and not arquivado and coalesce(proxima_execucao, current_date) <= current_date
     and criado_por in (select id from usuarios where ativo and not arquivado)
   order by proxima_execucao nulls first
$$;
grant execute on function app.agendamentos_devidos() to dg_app;

-- assume, só nesta transação, o contexto de quem criou o agendamento (e só se ele estiver devido)
create function app.contexto_agendamento(p_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare u usuarios;
begin
  select us.* into u from agendamentos_relatorio a join usuarios us on us.id = a.criado_por
   where a.id = p_id and a.ativo and not a.arquivado and coalesce(a.proxima_execucao, current_date) <= current_date
     and us.ativo and not us.arquivado;
  if u.id is null then perform app.erro('Agendamento não está devido'); end if;
  perform set_config('app.usuario_id', u.id::text, true);
  perform set_config('app.perfil', u.perfil::text, true);
  perform set_config('app.ip', '', true);
end $$;
grant execute on function app.contexto_agendamento(uuid) to dg_app;

create function app.agendamento_executado(p_id uuid, p_erro text) returns void
language sql security definer set search_path = public, pg_temp as $$
  update agendamentos_relatorio set ultima_execucao = now(),
         proxima_execucao = current_date + case frequencia when 'Diário' then 1 when 'Semanal' then 7 else 0 end
                            + case when frequencia = 'Mensal' then (current_date + interval '1 month')::date - current_date else 0 end
   where id = p_id;
  select app.gerar_aviso('relatorio_agendado', format('Relatório agendado "%s" não foi enviado: %s', relatorio, p_erro),
                         'agendamentos_relatorio', id, id || ':' || current_date, 'Média', criado_por)
    from agendamentos_relatorio where id = p_id and p_erro is not null;
$$;
grant execute on function app.agendamento_executado(uuid, text) to dg_app;

insert into public.regras_aviso (tipo, descricao, prioridade, destinatarios) values
  ('relatorio_agendado', 'Falha no envio de relatório agendado', 'Média', '{"perfis": ["ADM"]}'),
  ('cobranca_email', 'Falha no envio de cobrança por e-mail', 'Média', '{"perfis": ["ADM", "GERENTE"]}')
on conflict do nothing;

-- ---------------------------------------------------------------- régua: cobranças por e-mail
create table app.envios_cobranca (
  conta_receber_id uuid not null references public.contas_receber (id) on delete cascade,
  dias_relativos integer not null, data date not null default current_date, para text, erro text, enviado_em timestamptz,
  primary key (conta_receber_id, dias_relativos, data)
);

create function app.cobrancas_email_pendentes()
returns table (conta_receber_id uuid, dias_relativos integer, para text, assunto text, mensagem text)
language sql stable security definer set search_path = public, pg_temp as $$
  select cr.id, g.dias_relativos,
         (select string_agg(distinct ct.email, ', ') from contatos ct
           where ct.cliente_id = cr.cliente_id and not ct.arquivado and coalesce(ct.email, '') <> '' and (ct.papel = 'Financeiro' or ct.principal)),
         format('%s — %s (vencimento %s)', coalesce(app.config('empresa.nome_fantasia') #>> '{}', 'DigitalGov'), cr.descricao, to_char(cr.vencimento, 'DD/MM/YYYY')),
         replace(replace(replace(g.modelo_mensagem, '{{cliente}}', c.razao_social), '{{vencimento}}', to_char(cr.vencimento, 'DD/MM/YYYY')),
                 '{{valor}}', to_char(cr.valor_liquido - cr.recebido, 'FM999G999G990D00'))
    from regua_cobranca g join contas_receber cr on cr.vencimento + g.dias_relativos = current_date
    join clientes c on c.id = cr.cliente_id
   where g.ativo and not g.arquivado and g.canal = 'E-mail' and cr.status in ('Aberta', 'Paga parcial') and not cr.arquivado
     and not exists (select 1 from app.envios_cobranca e where e.conta_receber_id = cr.id and e.dias_relativos = g.dias_relativos and e.data = current_date)
$$;
grant execute on function app.cobrancas_email_pendentes() to dg_app;

create function app.cobranca_enviada(p_conta uuid, p_dias integer, p_para text, p_erro text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into app.envios_cobranca (conta_receber_id, dias_relativos, para, erro, enviado_em)
  values (p_conta, p_dias, p_para, p_erro, case when p_erro is null then now() end) on conflict do nothing;
  perform app.registrar_evento('contas_receber', p_conta::text, 'cobranca',
    case when p_erro is null then format('Cobrança enviada por e-mail para %s', p_para) else 'Cobrança por e-mail não enviada: ' || p_erro end);
  if p_erro is not null then
    perform app.gerar_aviso('cobranca_email', 'Cobrança por e-mail não enviada: ' || p_erro, 'contas_receber', p_conta, p_conta || ':' || current_date);
  end if;
end $$;
grant execute on function app.cobranca_enviada(uuid, integer, text, text) to dg_app;

-- execuções recentes das rotinas (tela de Configurações › Automações)
create function app.execucoes_recentes() returns setof app.execucoes_rotina language sql stable security definer set search_path = public, pg_temp as $$
  select * from app.execucoes_rotina where app.is_adm() order by inicio desc limit 100
$$;
grant execute on function app.execucoes_recentes() to dg_app;

-- registro de execuções feitas pelo servidor (radar, relatórios, cobranças)
create function app.registrar_execucao(p_rotina text, p_inicio timestamptz, p_resultado text, p_erro text) returns void
language sql security definer set search_path = public, pg_temp as $$
  insert into app.execucoes_rotina (rotina, inicio, fim, resultado, erro) values (p_rotina, p_inicio, clock_timestamp(), left(p_resultado, 2000), left(p_erro, 2000))
$$;
grant execute on function app.registrar_execucao(text, timestamptz, text, text) to dg_app;
