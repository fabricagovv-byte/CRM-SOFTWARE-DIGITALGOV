-- Radar de licitações (registro do que as fontes devolvem) e Portal do cliente (Módulo 17).
-- O portal NÃO usa o login interno: cada função valida a sessão do portal e só devolve dados do próprio cliente.

insert into public.configuracoes (chave, grupo, rotulo, descricao, tipo, valor, sensivel, ordem, opcoes) values
  ('radar.ufs',          'Radar de licitações', 'UFs monitoradas', 'Siglas separadas por vírgula. Vazio = todas.', 'texto', '""', false, 1, null),
  ('radar.valor_minimo', 'Radar de licitações', 'Valor estimado mínimo (R$)', null, 'moeda', '0', false, 2, null),
  ('radar.nota_minima',  'Radar de licitações', 'Nota mínima para entrar na caixa de entrada', null, 'numero', '20', false, 3, null),
  ('radar.nota_alerta',  'Radar de licitações', 'Nota a partir da qual avisar', null, 'numero', '60', false, 4, null),
  ('radar.dias',         'Radar de licitações', 'Dias de publicação consultados em cada busca', null, 'numero', '3', false, 5, null),
  ('radar.modalidades',  'Radar de licitações', 'Modalidades PNCP consultadas', 'Códigos do PNCP: 6 = Pregão eletrônico, 8 = Dispensa, 9 = Inexigibilidade, 7 = Pregão presencial.', 'texto', '"6,8"', false, 6, null),
  ('portal.sessao_horas','Portal do cliente', 'Duração da sessão do portal (horas)', null, 'numero', '12', false, 1, null)
on conflict (chave) do nothing;

insert into public.regras_aviso (tipo, descricao, prioridade, destinatarios) values
  ('medicao_aceita', 'Medição aceita pelo fiscal no portal do cliente', 'Média', '{"perfis": ["ADM", "GERENTE"]}')
on conflict do nothing;

-- ---------------------------------------------------------------- radar
-- p_itens: [{id_externo, orgao_nome, orgao_cnpj, uf, cidade, modalidade, objeto, valor_estimado, numero_edital,
--            numero_processo, link, uasg, data_publicacao, data_abertura, portal}]
create function app.radar_registrar(p_fonte uuid, p_itens jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  i jsonb; v_nota int; v_novas int := 0; v_dup int := 0; v_desc int := 0; v_id uuid;
  v_ufs text[] := array_remove(string_to_array(upper(replace(coalesce(app.config('radar.ufs') #>> '{}', ''), ' ', '')), ','), '');
  v_min numeric := app.config_num('radar.valor_minimo', 0);
  v_nmin int := app.config_num('radar.nota_minima', 20);
  v_alerta int := app.config_num('radar.nota_alerta', 60);
  v_mod text;
begin
  for i in select * from jsonb_array_elements(coalesce(p_itens, '[]')) loop
    if exists (select 1 from licitacoes where id_externo = i->>'id_externo') then v_dup := v_dup + 1; continue; end if;
    v_nota := app.nota_aderencia(coalesce(i->>'objeto', '') || ' ' || coalesce(i->>'orgao_nome', ''));
    if v_nota < v_nmin
       or (cardinality(v_ufs) > 0 and upper(coalesce(i->>'uf', '')) <> all (v_ufs))
       or coalesce((i->>'valor_estimado')::numeric, 0) < v_min and (i->>'valor_estimado') is not null then
      v_desc := v_desc + 1; continue;
    end if;
    v_mod := case
      when i->>'modalidade' ilike '%pregão%eletr%' then 'Pregão eletrônico'
      when i->>'modalidade' ilike '%pregão%presen%' then 'Pregão presencial'
      when i->>'modalidade' ilike '%dispensa%' then 'Dispensa'
      when i->>'modalidade' ilike '%inexig%' then 'Inexigibilidade'
      else coalesce(nullif(i->>'modalidade', ''), 'Pregão eletrônico') end;
    insert into licitacoes (fonte_id, id_externo, orgao_nome, orgao_cliente_id, uf, cidade, modalidade, objeto, valor_estimado,
                            numero_edital, numero_processo, link, uasg, portal, data_publicacao, data_abertura, nota_aderencia, status)
    values (p_fonte, i->>'id_externo', i->>'orgao_nome',
            (select id from clientes where cnpj_cpf = app.so_digitos(i->>'orgao_cnpj') and not arquivado limit 1),
            nullif(upper(left(i->>'uf', 2)), ''), i->>'cidade', v_mod, coalesce(nullif(i->>'objeto', ''), '(sem objeto informado)'),
            (i->>'valor_estimado')::numeric, i->>'numero_edital', i->>'numero_processo', i->>'link', i->>'uasg', i->>'portal',
            (i->>'data_publicacao')::date, (i->>'data_abertura')::timestamptz, v_nota, 'Encontrada')
    returning id into v_id;
    v_novas := v_novas + 1;
    if v_nota >= v_alerta then
      perform app.gerar_aviso('licitacao_aderente',
        format('Nova licitação com nota %s: %s — %s', v_nota, coalesce(i->>'orgao_nome', ''), left(i->>'objeto', 120)), 'licitacoes', v_id);
    end if;
  end loop;
  update fontes_licitacao set ultima_busca = now(),
         ultimo_resultado = format('%s novas, %s já existentes, %s fora dos critérios', v_novas, v_dup, v_desc)
   where id = p_fonte;
  return jsonb_build_object('novas', v_novas, 'duplicadas', v_dup, 'descartadas', v_desc);
end $$;
grant execute on function app.radar_registrar(uuid, jsonb) to dg_app;

create function app.radar_erro(p_fonte uuid, p_erro text) returns void language sql security definer set search_path = public, pg_temp as $$
  update fontes_licitacao set ultima_busca = now(), ultimo_resultado = 'Erro: ' || left(p_erro, 300) where id = p_fonte
$$;
grant execute on function app.radar_erro(uuid, text) to dg_app;

-- fontes ativas (lidas pelo agendador, que roda sem usuário)
create function app.radar_fontes() returns table (id uuid, nome text, tipo text, url text) language sql stable security definer
set search_path = public, pg_temp as $$ select id, nome, tipo, url from fontes_licitacao where ativa and not arquivado $$;
grant execute on function app.radar_fontes() to dg_app;

-- ---------------------------------------------------------------- portal do cliente
-- o interno (ADM/GERENTE com permissão de editar clientes) gera uma senha provisória para o acesso do portal
create function app.portal_gerar_senha(p_usuario uuid) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_senha text := upper(substr(encode(gen_random_bytes(6), 'hex'), 1, 4)) || '-' || substr(encode(gen_random_bytes(6), 'hex'), 1, 6);
begin
  if not app.pode('clientes', 'editar') then perform app.erro('Seu perfil não pode criar acessos ao portal'); end if;
  update usuarios_portal set senha_hash = crypt(v_senha, gen_salt('bf', 10)), ativo = true where id = p_usuario and not arquivado;
  if not found then perform app.erro('Acesso não encontrado'); end if;
  update auth.sessoes_portal set revogada_em = now() where usuario_portal_id = p_usuario and revogada_em is null;
  insert into log_auditoria (usuario_id, tabela, registro_id, acao, descricao, ip)
  values (app.usuario_id(), 'usuarios_portal', p_usuario, 'editar', 'Senha do portal gerada', app.ip());
  return v_senha;
end $$;
grant execute on function app.portal_gerar_senha(uuid) to dg_app;

create function app.portal_login(p_email text, p_senha text, p_ip text) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare u usuarios_portal; v_token text;
begin
  select * into u from usuarios_portal where email = p_email::citext and ativo and not arquivado;
  if u.id is null or u.senha_hash is null or crypt(coalesce(p_senha, ''), u.senha_hash) <> u.senha_hash then
    perform crypt('x', gen_salt('bf', 10)); -- tempo parecido nos dois casos
    return null;
  end if;
  v_token := encode(gen_random_bytes(32), 'hex');
  insert into auth.sessoes_portal (usuario_portal_id, token_hash, expira_em, ip)
  values (u.id, digest(v_token, 'sha256'), now() + make_interval(hours => app.config_num('portal.sessao_horas', 12)::int), nullif(p_ip, '')::inet);
  update usuarios_portal set ultimo_acesso = now() where id = u.id;
  return v_token;
end $$;
grant execute on function app.portal_login(text, text, text) to dg_app;

create function app.portal_sessao(p_token text) returns usuarios_portal
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare u usuarios_portal;
begin
  select p.* into u from auth.sessoes_portal s join usuarios_portal p on p.id = s.usuario_portal_id
   where s.token_hash = digest(coalesce(p_token, ''), 'sha256') and s.revogada_em is null and s.expira_em > now()
     and p.ativo and not p.arquivado;
  if u.id is null then raise exception 'Sessão do portal expirada' using errcode = 'P0002'; end if;
  return u;
end $$;

create function app.portal_sair(p_token text) returns void language sql security definer set search_path = public, pg_temp as $$
  update auth.sessoes_portal set revogada_em = now() where token_hash = digest(coalesce(p_token, ''), 'sha256')
$$;
grant execute on function app.portal_sair(text) to dg_app;

create function app.portal_dados(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare u usuarios_portal := app.portal_sessao(p_token);
begin
  return jsonb_build_object(
    'usuario', jsonb_build_object('nome', u.nome, 'email', u.email),
    'cliente', (select jsonb_build_object('razao_social', razao_social, 'nome_fantasia', nome_fantasia, 'cnpj', cnpj_cpf)
                  from clientes where id = u.cliente_id),
    'contratos', coalesce((select jsonb_agg(jsonb_build_object(
        'id', c.id, 'codigo', c.codigo, 'numero', c.numero, 'objeto', c.objeto, 'status', c.status, 'inicio', c.inicio, 'fim', c.fim,
        'paginas_totais', s.paginas_totais, 'paginas_consumidas', s.paginas_anteriores_crm + s.paginas_aprovadas,
        'saldo_paginas', s.saldo_paginas, 'pct_consumido', s.pct_consumido, 'previsao_termino', s.previsao_termino) order by c.inicio desc)
      from contratos c join contratos_saldo s on s.id = c.id
     where c.cliente_id = u.cliente_id and not c.arquivado and c.status not in ('Rascunho', 'Cancelado')), '[]'),
    'medicoes', coalesce((select jsonb_agg(jsonb_build_object(
        'id', m.id, 'codigo', m.codigo, 'contrato', c.numero, 'periodo_inicio', m.periodo_inicio, 'periodo_fim', m.periodo_fim,
        'paginas', m.paginas, 'valor_liquido', m.valor_liquido, 'status', m.status, 'aceito_por', m.aceito_por,
        'motivo_contestacao', m.motivo_contestacao) order by m.periodo_fim desc)
      from medicoes m join contratos c on c.id = m.contrato_id
     where c.cliente_id = u.cliente_id and not m.arquivado
       and m.status in ('Enviada ao fiscal', 'Aceita pelo fiscal', 'Contestada', 'Liberada para nota', 'Faturada', 'Paga')), '[]'),
    'notas', coalesce((select jsonb_agg(jsonb_build_object(
        'numero', n.numero, 'data_emissao', n.data_emissao, 'vencimento', n.vencimento, 'valor_liquido', n.valor_liquido,
        'status', n.status, 'descricao', n.descricao) order by n.data_emissao desc nulls last)
      from notas_fiscais n where n.cliente_id = u.cliente_id and not n.arquivado and n.status = 'Autorizada'), '[]'),
    'faturas', coalesce((select jsonb_agg(jsonb_build_object(
        'descricao', r.descricao, 'vencimento', r.vencimento, 'valor', r.valor_liquido, 'recebido', r.recebido,
        'status', case when r.status in ('Aberta', 'Paga parcial') and r.vencimento < current_date then 'Vencida' else r.status end)
        order by r.vencimento desc)
      from contas_receber r where r.cliente_id = u.cliente_id and not r.arquivado and r.status <> 'Cancelada'), '[]'),
    'solicitacoes', coalesce((select jsonb_agg(jsonb_build_object(
        'id', s.id, 'assunto', s.assunto, 'mensagem', s.mensagem, 'status', s.status, 'resposta', s.resposta, 'criado_em', s.criado_em)
        order by s.criado_em desc)
      from solicitacoes_portal s where s.cliente_id = u.cliente_id and not s.arquivado), '[]'),
    'producao', coalesce((select jsonb_agg(jsonb_build_object('mes', mes, 'paginas', paginas) order by mes)
      from (select to_char(date_trunc('month', a.data), 'YYYY-MM') mes, sum(a.paginas)::bigint paginas
              from apontamentos a join contratos c on c.id = a.contrato_id
             where c.cliente_id = u.cliente_id and not a.arquivado and a.data >= date_trunc('month', current_date) - interval '11 months'
             group by 1) x), '[]')
  );
end $$;
grant execute on function app.portal_dados(text) to dg_app;

-- o fiscal do cliente aceita ou contesta a medição pelo portal
create function app.portal_responder_medicao(p_token text, p_medicao uuid, p_aceitar boolean, p_comentario text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare u usuarios_portal := app.portal_sessao(p_token); m medicoes;
begin
  select m2.* into m from medicoes m2 join contratos c on c.id = m2.contrato_id where m2.id = p_medicao and c.cliente_id = u.cliente_id;
  if m.id is null then perform app.erro('Medição não encontrada'); end if;
  if m.status <> 'Enviada ao fiscal' then perform app.erro('Esta medição não está aguardando aceite'); end if;
  if p_aceitar then
    update medicoes set status = 'Aceita pelo fiscal', aceito_fiscal_em = now(), aceito_por = u.nome || ' (portal)' where id = m.id;
    perform app.gerar_aviso('medicao_aceita', format('Medição %s aceita pelo fiscal %s no portal', m.codigo, u.nome), 'medicoes', m.id, m.id || ':aceite', 'Média');
  else
    if coalesce(trim(p_comentario), '') = '' then perform app.erro('Informe o motivo da contestação'); end if;
    update medicoes set status = 'Contestada', motivo_contestacao = p_comentario || ' — ' || u.nome || ' (portal)' where id = m.id;
    perform app.gerar_aviso('medicao_contestada', format('Medição %s contestada pelo fiscal %s: %s', m.codigo, u.nome, p_comentario), 'medicoes', m.id);
  end if;
  insert into log_auditoria (usuario_id, tabela, registro_id, acao, descricao)
  values (null, 'medicoes', m.id, 'editar', format('%s pelo portal do cliente (%s)', case when p_aceitar then 'Aceita' else 'Contestada' end, u.email));
end $$;
grant execute on function app.portal_responder_medicao(text, uuid, boolean, text) to dg_app;

create function app.portal_solicitar(p_token text, p_contrato uuid, p_assunto text, p_mensagem text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare u usuarios_portal := app.portal_sessao(p_token); v_id uuid;
begin
  if coalesce(trim(p_assunto), '') = '' or coalesce(trim(p_mensagem), '') = '' then perform app.erro('Preencha o assunto e a mensagem'); end if;
  if p_contrato is not null and not exists (select 1 from contratos where id = p_contrato and cliente_id = u.cliente_id) then
    perform app.erro('Contrato não encontrado');
  end if;
  insert into solicitacoes_portal (cliente_id, usuario_portal_id, contrato_id, assunto, mensagem)
  values (u.cliente_id, u.id, p_contrato, left(p_assunto, 200), left(p_mensagem, 4000)) returning id into v_id;
  perform app.gerar_aviso('portal_solicitacao', format('Solicitação do portal (%s): %s', u.nome, left(p_assunto, 100)), 'solicitacoes_portal', v_id);
  return v_id;
end $$;
grant execute on function app.portal_solicitar(text, uuid, text, text) to dg_app;

-- ---------------------------------------------------------------- todos os módulos das etapas 2 a 12 estão prontos
update public.modulos set disponivel = true;
