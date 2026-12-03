-- =====================================================================
-- 0005: regras de negócio (A.5), cálculos e rotinas automáticas (A.7)
-- Tudo no banco: a tela só exibe. Transições feitas pelo próprio sistema
-- (gatilho dentro de gatilho ou rotina sem usuário) não passam pelas
-- validações de quem clica.
-- =====================================================================

create function app.sistema() returns boolean language sql stable as
$$ select pg_trigger_depth() > 1 or app.usuario_id() is null $$;

create function app.erro(p_msg text) returns void language plpgsql as
$$ begin raise exception '%', p_msg using errcode = 'P0001'; end $$;

-- valores em R$ ficam nulos para o Suporte (A.4), inclusive nas visões
create function app.rs(v numeric) returns numeric language sql stable as
$$ select case when app.perfil() = 'SUPORTE' then null else v end $$;

-- =============================================================== AVISOS
-- cria um aviso a partir da regra; nunca duplica (mesmo tipo + chave)
create function app.gerar_aviso(p_tipo text, p_mensagem text, p_tabela text default null, p_registro uuid default null,
                                p_chave text default null, p_prioridade text default null, p_usuario uuid default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare r regras_aviso; v_chave text := coalesce(p_chave, p_registro::text, ''); v_id uuid; v_perfis text[];
begin
  select * into r from regras_aviso where tipo = p_tipo and not arquivado;
  if found and not r.ativa then return null; end if;
  if exists (select 1 from avisos where tipo = p_tipo and coalesce(chave, registro_id::text, '') = v_chave) then return null; end if;
  select coalesce(array_agg(x), array['ADM', 'GERENTE']) into v_perfis
    from jsonb_array_elements_text(coalesce(r.destinatarios -> 'perfis', '["ADM","GERENTE"]')) x;
  insert into avisos (regra_id, tipo, prioridade, mensagem, tabela, registro_id, chave, destinatario_perfis, destinatario_usuario_id)
  values (r.id, p_tipo, coalesce(p_prioridade, r.prioridade, 'Média'), p_mensagem, p_tabela, p_registro, v_chave,
          case when p_usuario is null then v_perfis else array['ADM'] end, p_usuario)
  on conflict do nothing returning id into v_id;
  return v_id;
end $$;

-- =============================================================== SALDO DO CONTRATO (A.5 regra 1, 5.8)
create view public.contratos_saldo with (security_invoker = true) as
select c.id, c.codigo, c.numero, c.cliente_id, c.status, c.inicio, c.fim, c.responsavel_id, c.permite_excedente,
       c.paginas_contratadas,
       coalesce(a.paginas, 0)::bigint as paginas_aditivos,
       c.paginas_anteriores_crm,
       coalesce(l.aprovadas, 0)::bigint as paginas_aprovadas,
       coalesce(l.digitalizadas, 0)::bigint as paginas_digitalizadas,
       (c.paginas_contratadas + coalesce(a.paginas, 0))::bigint as paginas_totais,
       (c.paginas_contratadas + coalesce(a.paginas, 0) - c.paginas_anteriores_crm - coalesce(l.aprovadas, 0))::bigint as saldo_paginas,
       case when c.paginas_contratadas + coalesce(a.paginas, 0) > 0 then
         round((c.paginas_anteriores_crm + coalesce(l.aprovadas, 0)) * 100.0 / (c.paginas_contratadas + coalesce(a.paginas, 0)), 1) end as pct_consumido,
       round(coalesce(q.ult30, 0)::numeric / greatest(app.dias_uteis(current_date - 29, current_date), 1), 1) as media_diaria,
       case when coalesce(q.ult30, 0) > 0 and c.paginas_contratadas + coalesce(a.paginas, 0) - c.paginas_anteriores_crm - coalesce(l.aprovadas, 0) > 0 then
         app.somar_dias_uteis(current_date, ceil((c.paginas_contratadas + coalesce(a.paginas, 0) - c.paginas_anteriores_crm - coalesce(l.aprovadas, 0))
           / (q.ult30::numeric / greatest(app.dias_uteis(current_date - 29, current_date), 1)))::int) end as previsao_termino,
       (c.fim - current_date) as dias_para_vencer,
       coalesce(m.medidas, 0)::bigint as paginas_medidas,
       greatest(coalesce(l.aprovadas, 0) - coalesce(m.medidas, 0), 0)::bigint as paginas_a_faturar,
       app.rs(round(c.valor_pagina * (1 + c.indice_acumulado_pct / 100), 4)) as valor_pagina_atual,
       app.rs(c.valor_total) as valor_total,
       app.rs(c.valor_ja_faturado + coalesce(n.faturado, 0)) as valor_faturado,
       app.rs(c.valor_ja_recebido + coalesce(r.recebido, 0)) as valor_recebido,
       app.rs(coalesce(r.a_receber, 0)) as valor_a_receber
  from contratos c
  left join lateral (select sum(paginas_delta) paginas from aditivos where contrato_id = c.id and not arquivado) a on true
  left join lateral (select sum(paginas_aprovadas) aprovadas, sum(paginas_digitalizadas) digitalizadas from lotes where contrato_id = c.id and not arquivado) l on true
  left join lateral (select sum(q.aprovadas) ult30 from controle_qualidade q join lotes lo on lo.id = q.lote_id
                      where lo.contrato_id = c.id and not q.arquivado and q.data > current_date - 30) q on true
  left join lateral (select sum(i.quantidade) medidas from itens_medicao i join medicoes me on me.id = i.medicao_id
                      where me.contrato_id = c.id and i.tipo in ('paginas', 'excedente') and me.status <> 'Cancelada' and not me.arquivado) m on true
  left join lateral (select sum(valor_bruto) faturado from notas_fiscais where contrato_id = c.id and status = 'Autorizada') n on true
  left join lateral (select sum(recebido) recebido, sum(valor_liquido - recebido) filter (where status in ('Aberta', 'Paga parcial')) a_receber
                       from contas_receber where contrato_id = c.id and not arquivado) r on true;
grant select on public.contratos_saldo to dg_app;

-- páginas aprovadas de cada lote que ainda não estão em medição (regra 3)
create view public.lotes_a_medir with (security_invoker = true) as
select l.id, l.codigo, l.contrato_id, l.paginas_aprovadas,
       coalesce(m.medidas, 0)::bigint as paginas_medidas,
       (l.paginas_aprovadas - coalesce(m.medidas, 0))::bigint as disponivel,
       (select max(data) from controle_qualidade q where q.lote_id = l.id and not q.arquivado) as ultima_qualidade
  from lotes l
  left join lateral (select sum(i.quantidade) medidas from itens_medicao i join medicoes me on me.id = i.medicao_id
                      where i.lote_id = l.id and me.status <> 'Cancelada') m on true
 where not l.arquivado;
grant select on public.lotes_a_medir to dg_app;

create function app.saldo_contrato(p_contrato uuid) returns bigint language sql stable security definer set search_path = public, pg_temp as
$$ select saldo_paginas from contratos_saldo where id = p_contrato $$;

-- avisos de saldo em 70/85/95/100% e renovação ao chegar no penúltimo patamar
create function app.avisar_saldo(p_contrato uuid) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare s record; t numeric; v_lim numeric[]; v_hit numeric;
begin
  select cs.*, c.codigo cod from contratos_saldo cs join contratos c on c.id = cs.id where cs.id = p_contrato into s;
  if s is null or s.status not in ('Ativo', 'Em renovação') or s.pct_consumido is null then return; end if;
  select array_agg(x::numeric order by x::numeric) into v_lim from jsonb_array_elements_text(coalesce(app.config('avisos.saldo_percentuais'), '[70,85,95,100]')) x;
  foreach t in array v_lim loop if s.pct_consumido >= t then v_hit := t; end if; end loop;
  if v_hit is null then return; end if;
  perform app.gerar_aviso('saldo_contrato', format('Contrato %s atingiu %s%% do saldo (%s páginas restantes)', s.cod, v_hit, s.saldo_paginas),
    'contratos', p_contrato, p_contrato || ':' || v_hit,
    case when v_hit >= v_lim[greatest(array_length(v_lim, 1) - 1, 1)] then 'Crítica' when v_hit >= v_lim[2] then 'Alta' else 'Média' end);
  if array_length(v_lim, 1) >= 2 and v_hit >= v_lim[array_length(v_lim, 1) - 1] then
    perform app.gerar_renovacao(p_contrato, 'Saldo esgotado');
  end if;
end $$;

-- =============================================================== RENOVAÇÃO (Módulo 10)
create function app.gerar_renovacao(p_contrato uuid, p_motivo text) returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare c contratos; s contratos_saldo; v_media numeric; v_meses numeric; v_pag bigint; v_prop uuid; v_ren uuid; v_resp uuid; v_inicio date; v_fim date;
begin
  select * into c from contratos where id = p_contrato;
  if c.status not in ('Ativo', 'Em renovação') then return null; end if;
  if exists (select 1 from renovacoes where contrato_id = p_contrato and status in ('Pendente', 'Proposta enviada') and not arquivado) then return null; end if;
  select * into s from contratos_saldo where id = p_contrato;
  select sum(q.aprovadas) / 6.0 into v_media from controle_qualidade q join lotes l on l.id = q.lote_id
   where l.contrato_id = p_contrato and q.data > current_date - 180 and not q.arquivado;
  if coalesce(v_media, 0) = 0 then
    v_meses := greatest((current_date - c.inicio) / 30.0, 1);
    v_media := (c.paginas_anteriores_crm + s.paginas_aprovadas) / v_meses;
  end if;
  v_pag := greatest(ceil(v_media * 12 * (1 + app.config_num('renovacao.margem_paginas_pct', 10) / 100)), 1);
  v_inicio := greatest(c.fim + 1, current_date);
  v_fim := (v_inicio + interval '1 year' - interval '1 day')::date;
  v_resp := coalesce(c.responsavel_id, (select id from usuarios where perfil = 'ADM' and ativo and not arquivado order by criado_em limit 1));
  insert into propostas (cliente_id, validade, status, renovacao_contrato_id, responsavel_id, prazo_execucao, observacoes)
  values (c.cliente_id, current_date + 30, 'Rascunho', p_contrato, v_resp,
          format('%s a %s', to_char(v_inicio, 'DD/MM/YYYY'), to_char(v_fim, 'DD/MM/YYYY')),
          format('Renovação do contrato %s (%s). Consumo médio mensal: %s páginas; total consumido: %s páginas.',
                 c.numero, p_motivo, round(v_media), c.paginas_anteriores_crm + s.paginas_aprovadas))
  returning id into v_prop;
  insert into itens_proposta (proposta_id, servico, unidade, quantidade, valor_unitario)
  values (v_prop, 'Digitalização de documentos (renovação)', 'página', v_pag, round(c.valor_pagina * (1 + c.indice_acumulado_pct / 100), 4));
  insert into renovacoes (contrato_id, motivo, proposta_id, responsavel_id, sugestao)
  values (p_contrato, p_motivo, v_prop, v_resp, jsonb_build_object(
    'media_mensal', round(v_media), 'total_consumido', c.paginas_anteriores_crm + s.paginas_aprovadas, 'paginas_sugeridas', v_pag,
    'valor_pagina', round(c.valor_pagina * (1 + c.indice_acumulado_pct / 100), 4), 'inicio', v_inicio, 'fim', v_fim))
  returning id into v_ren;
  update contratos set status = 'Em renovação' where id = p_contrato and status = 'Ativo';
  insert into tarefas (titulo, descricao, tabela, registro_id, responsavel_id, prazo, prioridade, origem)
  values (format('Revisar e enviar proposta de renovação — %s', c.numero), format('Gatilho: %s', p_motivo),
          'renovacoes', v_ren, v_resp, app.somar_dias_uteis(current_date, 5), 'Alta', 'renovacao');
  perform app.gerar_aviso('renovacao', format('Renovação iniciada para o contrato %s (%s)', c.numero, p_motivo), 'renovacoes', v_ren);
  return v_ren;
end $$;

-- =============================================================== CLIENTES
create function app.tg_clientes() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  new.cnpj_cpf := trim(new.cnpj_cpf);
  if new.tipo_pessoa = 'PJ' and length(app.so_digitos(new.cnpj_cpf)) <> 14 then perform app.erro('CNPJ deve ter 14 dígitos'); end if;
  if new.tipo_pessoa = 'PF' and length(app.so_digitos(new.cnpj_cpf)) <> 11 then perform app.erro('CPF deve ter 11 dígitos'); end if;
  new.uf := upper(new.uf);
  if tg_op = 'UPDATE' and new.arquivado and not old.arquivado
     and exists (select 1 from contratos where cliente_id = new.id and status in ('Ativo', 'Suspenso', 'Em renovação') and not arquivado) then
    perform app.erro('Não é possível arquivar um cliente com contrato ativo');
  end if;
  return new;
end $$;
create trigger regras before insert or update on public.clientes for each row execute function app.tg_clientes();

-- um único contato principal por cliente
create function app.tg_contatos() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.principal then update contatos set principal = false where cliente_id = new.cliente_id and id <> new.id and principal; end if;
  return null;
end $$;
create trigger principal after insert or update of principal on public.contatos for each row execute function app.tg_contatos();

-- interação com próximo passo vira tarefa (Módulo 3.2)
create function app.tg_interacoes() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.proximo_passo is not null and new.data_proximo_passo is not null then
    insert into tarefas (titulo, tabela, registro_id, responsavel_id, prazo, origem)
    values (left(new.proximo_passo, 200), 'clientes', new.cliente_id, coalesce(new.usuario_id, app.usuario_id()), new.data_proximo_passo, 'interacao');
  end if;
  return null;
end $$;
create trigger proximo_passo after insert on public.interacoes for each row execute function app.tg_interacoes();

-- =============================================================== CONTRATOS
create function app.tg_contratos() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare ok boolean;
begin
  if tg_op = 'INSERT' then
    if new.status not in ('Rascunho', 'Ativo') and not app.sistema() and not new.historico_importado then
      perform app.erro('Contrato novo começa como Rascunho ou Ativo');
    end if;
  elsif new.status is distinct from old.status and not app.sistema() then
    ok := case old.status
      when 'Rascunho' then new.status in ('Ativo', 'Cancelado')
      when 'Ativo' then new.status in ('Suspenso', 'Em renovação', 'Encerrado', 'Cancelado')
      when 'Suspenso' then new.status in ('Ativo', 'Encerrado', 'Cancelado')
      when 'Em renovação' then new.status in ('Ativo', 'Renovado', 'Encerrado', 'Cancelado')
      when 'Renovado' then new.status in ('Encerrado')
      else false end;
    if not ok then perform app.erro(format('Não é possível passar de "%s" para "%s"', old.status, new.status)); end if;
    if new.status in ('Cancelado', 'Suspenso') and coalesce(trim(new.motivo_status), '') = '' then perform app.erro('Informe o motivo'); end if;
    if new.status = 'Cancelado' and app.perfil() not in ('ADM', 'GERENTE') then perform app.erro('Só ADM ou Gerente cancelam contrato'); end if;
  end if;
  return new;
end $$;
create trigger regras before insert or update on public.contratos for each row execute function app.tg_contratos();

create function app.tg_contratos_depois() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.status in ('Ativo', 'Em renovação') then
    update clientes set status = 'Ativo' where id = new.cliente_id and status <> 'Ativo';
  end if;
  if tg_op = 'INSERT' then
    if new.licitacao_id is not null then update licitacoes set status = 'Contrato criado' where id = new.licitacao_id; end if;
    if new.proposta_id is not null then update propostas set status = 'Aprovada' where id = new.proposta_id and status <> 'Aprovada'; end if;
    if new.contrato_anterior_id is not null then
      update contratos set status = 'Renovado' where id = new.contrato_anterior_id and status in ('Ativo', 'Em renovação');
      update renovacoes set status = 'Aprovada', resultado_contrato_id = new.id where contrato_id = new.contrato_anterior_id and status in ('Pendente', 'Proposta enviada');
    end if;
    insert into centros_custo (nome, contrato_id) values ('Contrato ' || new.numero, new.id);
    update contratos set centro_custo_id = (select id from centros_custo where contrato_id = new.id limit 1) where id = new.id;
  end if;
  return null;
end $$;
create trigger depois after insert or update of status on public.contratos for each row execute function app.tg_contratos_depois();

-- aditivo atualiza vigência e preço; acima do limite legal (25%) gera aviso
create function app.tg_aditivos() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare c contratos; v_acum numeric; v_lim numeric := app.config_num('avisos.aditivo_limite_pct', 25);
begin
  select * into c from contratos where id = new.contrato_id;
  if new.nova_data_fim is not null and new.nova_data_fim <> c.fim then update contratos set fim = new.nova_data_fim where id = c.id; end if;
  if new.novo_valor_pagina is not null then update contratos set valor_pagina = new.novo_valor_pagina where id = c.id; end if;
  select coalesce(sum(coalesce(valor, paginas_delta * c.valor_pagina)), 0) into v_acum from aditivos
   where contrato_id = c.id and not arquivado and tipo in ('Quantidade', 'Valor') and coalesce(valor, paginas_delta * c.valor_pagina) > 0;
  if c.valor_total > 0 and v_acum > c.valor_total * v_lim / 100 then
    perform app.gerar_aviso('aditivo_limite', format('Aditivos do contrato %s somam %s%% do valor inicial (limite %s%%)', c.numero,
      round(v_acum * 100 / c.valor_total, 1), v_lim), 'contratos', c.id, c.id || ':' || new.id, 'Alta');
  end if;
  perform app.avisar_saldo(c.id);
  return null;
end $$;
create trigger efeitos after insert or update on public.aditivos for each row execute function app.tg_aditivos();

-- empenho: saldo = valor – notas autorizadas contra ele; aviso abaixo de 20%
create view public.empenhos_saldo with (security_invoker = true) as
select e.id, e.contrato_id, e.numero, e.data, e.tipo, app.rs(e.valor) valor, app.rs(e.valor_utilizado) valor_utilizado,
       app.rs(e.valor - e.valor_utilizado) saldo, round((e.valor - e.valor_utilizado) * 100 / e.valor, 1) pct_saldo
  from empenhos e where not e.arquivado;
grant select on public.empenhos_saldo to dg_app;

create function app.mover_empenho(p_empenho uuid, p_valor numeric) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare e empenhos;
begin
  if p_empenho is null then return; end if;
  update empenhos set valor_utilizado = valor_utilizado + p_valor where id = p_empenho returning * into e;
  if (e.valor - e.valor_utilizado) * 100 / e.valor < app.config_num('avisos.empenho_percentual', 20) then
    perform app.gerar_aviso('empenho_baixo', format('Empenho %s com saldo de %s%%', e.numero, round((e.valor - e.valor_utilizado) * 100 / e.valor, 1)),
      'contratos', e.contrato_id, 'empenho:' || e.id, 'Alta');
  end if;
end $$;

-- =============================================================== MÁQUINAS
create function app.tg_manutencoes() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare m maquinas;
begin
  select * into m from maquinas where id = new.maquina_id;
  if new.status = 'Concluída' and new.conclusao is null then
    update manutencoes set conclusao = now() where id = new.id;
  end if;
  if exists (select 1 from manutencoes where maquina_id = m.id and status <> 'Concluída' and not arquivado) then
    update maquinas set status = 'Em manutenção' where id = m.id and status <> 'Em manutenção';
  elsif m.status = 'Em manutenção' then
    update maquinas set status = 'Ativa' where id = m.id;
  end if;
  if new.status = 'Concluída' and new.tipo = 'Preventiva' and (tg_op = 'INSERT' or old.status <> 'Concluída') then
    update maquinas set ultima_preventiva_data = current_date, ultima_preventiva_contador = contador_atual where id = m.id;
  end if;
  return null;
end $$;
create trigger efeitos after insert or update on public.manutencoes for each row execute function app.tg_manutencoes();

create function app.tg_leituras() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_ant leituras_contador; v_apont bigint; v_dif bigint;
begin
  select * into v_ant from leituras_contador where maquina_id = new.maquina_id and not arquivado order by data desc, criado_em desc limit 1;
  if v_ant.id is not null then
    if new.leitura < v_ant.leitura then
      new.alerta := format('Leitura menor que a anterior (%s)', v_ant.leitura);
    else
      select coalesce(sum(paginas), 0) into v_apont from apontamentos where maquina_id = new.maquina_id and data > v_ant.data and data <= new.data and not arquivado;
      v_dif := new.leitura - v_ant.leitura;
      if v_apont > 0 and abs(v_dif - v_apont) > greatest(v_apont, v_dif) * 0.2 then
        new.alerta := format('Diferença de %s páginas entre o contador (%s) e os apontamentos (%s)', abs(v_dif - v_apont), v_dif, v_apont);
      end if;
    end if;
  end if;
  return new;
end $$;
create trigger conferir before insert on public.leituras_contador for each row execute function app.tg_leituras();

create function app.tg_leituras_depois() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update maquinas set contador_atual = greatest(contador_atual, new.leitura) where id = new.maquina_id;
  if new.alerta is not null then
    perform app.gerar_aviso('leitura_contador', format('Máquina %s: %s', (select codigo from maquinas where id = new.maquina_id), new.alerta),
      'maquinas', new.maquina_id, 'leitura:' || new.id);
  end if;
  return null;
end $$;
create trigger efeitos after insert on public.leituras_contador for each row execute function app.tg_leituras_depois();

create function app.tg_movimentacoes() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update maquinas set contrato_id = new.para_contrato_id, unidade = new.para where id = new.maquina_id;
  return null;
end $$;
create trigger efeitos after insert on public.movimentacoes_maquina for each row execute function app.tg_movimentacoes();

create function app.tg_movimentacoes_antes() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.de is null then
    select coalesce(m.unidade, c.numero) into new.de from maquinas m left join contratos c on c.id = m.contrato_id where m.id = new.maquina_id;
  end if;
  return new;
end $$;
create trigger origem before insert on public.movimentacoes_maquina for each row execute function app.tg_movimentacoes_antes();

-- custo por página no mês: (depreciação + manutenção + aluguel) / páginas
create view public.maquinas_indicadores with (security_invoker = true) as
select m.id,
       coalesce(h.paginas, 0)::bigint as paginas_hoje,
       coalesce(p.paginas, 0)::bigint as paginas_30d,
       coalesce(p.horas, 0) as horas_30d,
       case when coalesce(p.horas, 0) > 0 then round(p.paginas / p.horas) end as produtividade_real,
       app.rs(case when coalesce(mes.paginas, 0) > 0 then round((coalesce(m.valor_aquisicao / nullif(m.vida_util_meses, 0), 0)
              + coalesce(mm.custo, 0) + case when m.situacao = 'Alugada' then coalesce(m.valor_aluguel, 0) else 0 end) / mes.paginas, 4) end) as custo_pagina_mes,
       least(case when m.preventiva_dias is not null then coalesce(m.ultima_preventiva_data, m.data_aquisicao, m.criado_em::date) + m.preventiva_dias end,
             case when m.preventiva_paginas is not null and m.capacidade_hora > 0 then
               current_date + greatest(((coalesce(m.ultima_preventiva_contador, m.contador_inicial) + m.preventiva_paginas - m.contador_atual)
                 / greatest(coalesce(p.paginas, 0) / 30.0, 1))::int, 0) end) as proxima_preventiva,
       case when m.preventiva_paginas is not null then coalesce(m.ultima_preventiva_contador, m.contador_inicial) + m.preventiva_paginas - m.contador_atual end as paginas_ate_preventiva,
       (select max(data) from apontamentos a where a.maquina_id = m.id and not a.arquivado) as ultimo_apontamento
  from maquinas m
  left join lateral (select sum(paginas) paginas from apontamentos where maquina_id = m.id and data = current_date and not arquivado) h on true
  left join lateral (select sum(paginas) paginas, sum(horas) horas from apontamentos where maquina_id = m.id and data > current_date - 30 and not arquivado) p on true
  left join lateral (select sum(paginas) paginas from apontamentos where maquina_id = m.id and data >= date_trunc('month', current_date) and not arquivado) mes on true
  left join lateral (select sum(custo) custo from manutencoes where maquina_id = m.id and abertura >= date_trunc('month', current_date) and not arquivado) mm on true;
grant select on public.maquinas_indicadores to dg_app;

-- =============================================================== PRODUÇÃO
-- recebimento gera os lotes (um por caixa ou agrupados)
create function app.tg_recebimentos() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare i integer; n integer := ceil(new.caixas::numeric / new.agrupar_por);
begin
  if (select status from contratos where id = new.contrato_id) not in ('Ativo', 'Em renovação') then
    perform app.erro('Só é possível receber caixas de contrato ativo');
  end if;
  for i in 1 .. n loop
    insert into lotes (recebimento_id, contrato_id, paginas_estimadas, descricao, responsavel_id)
    values (new.id, new.contrato_id,
            new.paginas_estimadas_caixa * least(new.agrupar_por, new.caixas - (i - 1) * new.agrupar_por),
            format('%s — caixa(s) %s a %s de %s', coalesce(new.descricao, 'Recebimento ' || new.protocolo),
                   (i - 1) * new.agrupar_por + 1, least(i * new.agrupar_por, new.caixas), new.caixas),
            new.recebido_por);
  end loop;
  return null;
end $$;
create trigger lotes after insert on public.recebimentos for each row execute function app.tg_recebimentos();

-- etapas do lote: registra quem e quando
create function app.tg_lotes_etapa() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'INSERT' or new.etapa_atual is distinct from old.etapa_atual then
    if tg_op = 'UPDATE' then
      update etapas_lote set fim = now() where lote_id = new.id and fim is null;
    end if;
    insert into etapas_lote (lote_id, etapa, responsavel_id) values (new.id, new.etapa_atual, coalesce(app.usuario_id(), new.responsavel_id));
    if new.etapa_atual = 'Devolvido' then update lotes set status = 'Concluído' where id = new.id and status = 'Em andamento'; end if;
  end if;
  return null;
end $$;
create trigger etapas after insert or update of etapa_atual on public.lotes for each row execute function app.tg_lotes_etapa();

create function app.tg_lotes_antes() returns trigger language plpgsql as $$
begin
  if new.etapa_atual is distinct from old.etapa_atual then new.etapa_desde := now(); end if;
  return new;
end $$;
create trigger etapa_desde before update on public.lotes for each row execute function app.tg_lotes_antes();

-- apontamento: bloqueios do 7.3 e da regra 4
create function app.tg_apontamentos() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare l lotes; c contratos; m maquinas; v_saldo bigint;
begin
  if tg_op = 'UPDATE' and not app.sistema() then
    if not (old.operador_id = app.usuario_id() and old.criado_em::date = current_date) then
      if app.perfil() not in ('ADM', 'GERENTE') then perform app.erro('Apontamento só pode ser editado no mesmo dia por quem registrou'); end if;
      if coalesce(trim(new.motivo_edicao), '') = '' or new.motivo_edicao is not distinct from old.motivo_edicao then
        perform app.erro('Informe o motivo da edição');
      end if;
    end if;
    if new.arquivado and not old.arquivado then return new; end if;
  end if;
  select * into l from lotes where id = new.lote_id;
  new.contrato_id := l.contrato_id;
  if new.historico then return new; end if;
  select * into c from contratos where id = l.contrato_id;
  if c.status not in ('Ativo', 'Em renovação') then perform app.erro(format('O contrato %s não está ativo (%s)', c.numero, c.status)); end if;
  if l.status <> 'Em andamento' then perform app.erro('O lote não está em andamento'); end if;
  if new.maquina_id is not null then
    select * into m from maquinas where id = new.maquina_id;
    if m.status = 'Em manutenção' then perform app.erro(format('A máquina %s está em manutenção', m.codigo)); end if;
    if m.status <> 'Ativa' then perform app.erro(format('A máquina %s não está ativa', m.codigo)); end if;
  end if;
  if tg_op = 'INSERT' then
    v_saldo := app.saldo_contrato(c.id);
    if v_saldo <= 0 and not c.permite_excedente then
      perform app.erro('Saldo do contrato zerado e o contrato não permite excedente');
    end if;
  end if;
  return new;
end $$;
create trigger regras before insert or update on public.apontamentos for each row execute function app.tg_apontamentos();

create function app.recalcular_lote(p_lote uuid) returns void language sql security definer set search_path = public, pg_temp as $$
  update lotes l set
    paginas_digitalizadas = coalesce((select sum(paginas) from apontamentos where lote_id = l.id and not arquivado), 0),
    paginas_aprovadas = coalesce((select sum(aprovadas) from controle_qualidade where lote_id = l.id and not arquivado), 0),
    paginas_reprovadas = coalesce((select sum(reprovadas) from controle_qualidade where lote_id = l.id and not arquivado), 0)
  where l.id = p_lote
$$;

create function app.tg_apontamentos_depois() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare r record;
begin
  for r in select distinct x.lote_id, x.maquina_id from (select new.lote_id, new.maquina_id union all select old.lote_id, old.maquina_id) x where x.lote_id is not null loop
    perform app.recalcular_lote(r.lote_id);
    if r.maquina_id is not null then
      update maquinas set paginas_apontadas = coalesce((select sum(paginas) from apontamentos where maquina_id = r.maquina_id and not arquivado), 0) where id = r.maquina_id;
    end if;
  end loop;
  if tg_op = 'INSERT' and not new.historico then
    update lotes set etapa_atual = 'Digitalização' where id = new.lote_id and etapa_atual in ('Recebido', 'Preparação');
  end if;
  return null;
end $$;
create trigger efeitos after insert or update or delete on public.apontamentos for each row execute function app.tg_apontamentos_depois();

-- qualidade: só aprovadas descontam o saldo; reprovação volta o lote para Digitalização
create function app.tg_qualidade() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare l lotes; v_aprov bigint;
begin
  select * into l from lotes where id = new.lote_id;
  select coalesce(sum(aprovadas), 0) into v_aprov from controle_qualidade where lote_id = l.id and not arquivado and id <> new.id;
  if not new.arquivado and v_aprov + new.aprovadas > l.paginas_digitalizadas then
    perform app.erro(format('Aprovadas (%s) não podem passar das páginas digitalizadas do lote (%s)', v_aprov + new.aprovadas, l.paginas_digitalizadas));
  end if;
  return new;
end $$;
create trigger regras before insert or update on public.controle_qualidade for each row execute function app.tg_qualidade();

create function app.tg_qualidade_depois() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform app.recalcular_lote(coalesce(new.lote_id, old.lote_id));
  if tg_op = 'INSERT' then
    if new.reprovadas > 0 then
      update lotes set etapa_atual = 'Digitalização' where id = new.lote_id and etapa_atual <> 'Digitalização';
    else
      update lotes set etapa_atual = 'Entrega' where id = new.lote_id and etapa_atual in ('Digitalização', 'Indexação', 'Qualidade');
    end if;
  end if;
  perform app.avisar_saldo((select contrato_id from lotes where id = coalesce(new.lote_id, old.lote_id)));
  return null;
end $$;
create trigger efeitos after insert or update or delete on public.controle_qualidade for each row execute function app.tg_qualidade_depois();

-- =============================================================== MEDIÇÕES (Módulo 8)
create function app.recalcular_medicao(p_id uuid) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_pct numeric;
begin
  select coalesce(sum(value::numeric), 0) into v_pct from medicoes me join contratos c on c.id = me.contrato_id, jsonb_each_text(c.retencoes)
   where me.id = p_id and value ~ '^[0-9.]+$';
  update medicoes set
    valor_bruto = coalesce((select sum(total) from itens_medicao where medicao_id = p_id), 0),
    paginas = coalesce((select sum(quantidade) from itens_medicao where medicao_id = p_id and tipo in ('paginas', 'excedente')), 0)
  where id = p_id;
  update medicoes set retencoes = round(greatest(valor_bruto - glosas, 0) * v_pct / 100, 2),
                      valor_liquido = valor_bruto - glosas - round(greatest(valor_bruto - glosas, 0) * v_pct / 100, 2)
   where id = p_id;
end $$;

create function app.tg_itens_medicao() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare me medicoes; v_lote lotes; v_disp bigint;
begin
  select * into me from medicoes where id = coalesce(new.medicao_id, old.medicao_id);
  if me.status <> 'Rascunho' and not app.sistema() then perform app.erro('Itens só podem ser alterados com a medição em Rascunho'); end if;
  if tg_op <> 'DELETE' and new.lote_id is not null then
    select * into v_lote from lotes where id = new.lote_id;
    if v_lote.contrato_id <> me.contrato_id then perform app.erro('O lote é de outro contrato'); end if;
    select v_lote.paginas_aprovadas - coalesce(sum(i.quantidade), 0) into v_disp
      from itens_medicao i join medicoes m on m.id = i.medicao_id
     where i.lote_id = new.lote_id and m.status <> 'Cancelada' and i.id <> new.id;
    if new.quantidade > v_disp then
      perform app.erro(format('Lote %s: só %s páginas aprovadas ainda não medidas', v_lote.codigo, greatest(v_disp, 0)));
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
create trigger regras before insert or update or delete on public.itens_medicao for each row execute function app.tg_itens_medicao();

create function app.tg_itens_medicao_depois() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform app.recalcular_medicao(coalesce(new.medicao_id, old.medicao_id));
  return null;
end $$;
create trigger totais after insert or update or delete on public.itens_medicao for each row execute function app.tg_itens_medicao_depois();

create function app.tg_medicoes() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare ok boolean; c contratos; v_saldo_emp numeric;
begin
  if tg_op = 'INSERT' then
    if (select status from contratos where id = new.contrato_id) not in ('Ativo', 'Em renovação', 'Encerrado', 'Renovado') then
      perform app.erro('Contrato sem situação para medição');
    end if;
    if new.status <> 'Rascunho' and not app.sistema() then perform app.erro('Medição nova começa como Rascunho'); end if;
    return new;
  end if;
  if new.glosas is distinct from old.glosas then
    if old.status <> 'Rascunho' and not app.sistema() then perform app.erro('Glosas só podem ser alteradas em Rascunho'); end if;
    if new.glosas > 0 and coalesce(trim(new.motivo_glosa), '') = '' then perform app.erro('Informe o motivo da glosa'); end if;
    if new.glosas > new.valor_bruto then perform app.erro('Glosa maior que o valor bruto'); end if;
    perform 1;
  end if;
  if (new.periodo_inicio, new.periodo_fim, new.contrato_id) is distinct from (old.periodo_inicio, old.periodo_fim, old.contrato_id)
     and old.status <> 'Rascunho' and not app.sistema() then
    perform app.erro('Período só pode ser alterado em Rascunho');
  end if;
  if new.status is not distinct from old.status or app.sistema() then return new; end if;
  select * into c from contratos where id = new.contrato_id;
  ok := case old.status
    when 'Rascunho' then new.status in ('Enviada para aprovação', 'Cancelada')
    when 'Enviada para aprovação' then new.status in ('Aprovada', 'Rascunho', 'Cancelada')
    when 'Aprovada' then new.status in ('Enviada ao fiscal', 'Liberada para nota', 'Cancelada')
    when 'Enviada ao fiscal' then new.status in ('Aceita pelo fiscal', 'Contestada', 'Cancelada')
    when 'Aceita pelo fiscal' then new.status in ('Liberada para nota', 'Cancelada')
    when 'Contestada' then new.status in ('Rascunho', 'Cancelada')
    when 'Liberada para nota' then new.status in ('Cancelada')
    else false end;
  if not ok then perform app.erro(format('Não é possível passar de "%s" para "%s"', old.status, new.status)); end if;
  if new.status = 'Enviada para aprovação' and new.valor_bruto <= 0 then perform app.erro('A medição não tem itens'); end if;
  if new.status = 'Aprovada' then
    if not app.pode('medicoes', 'aprovar') then perform app.erro('Seu perfil não aprova medições'); end if;
    if not app.pode_aprovar_valor('medicao', new.valor_bruto) then
      perform app.erro('Valor acima do seu limite de aprovação: a aprovação é do ADM');
    end if;
    select e.valor - e.valor_utilizado into v_saldo_emp from empenhos e where e.id = new.empenho_id;
    if v_saldo_emp is not null and new.valor_bruto > v_saldo_emp and not app.is_adm() then
      perform app.erro('Valor maior que o saldo do empenho: só o ADM autoriza');
    end if;
    new.aprovado_por := app.usuario_id(); new.aprovado_em := now();
  end if;
  if new.status = 'Liberada para nota' and old.status = 'Aprovada' and c.exige_aceite_fiscal then
    perform app.erro('Este contrato exige o aceite do fiscal antes da nota');
  end if;
  if new.status = 'Enviada ao fiscal' then new.enviado_fiscal_em := now(); end if;
  if new.status = 'Aceita pelo fiscal' then new.aceito_fiscal_em := now(); new.aceito_por := coalesce(new.aceito_por, (select nome from usuarios_nomes where id = app.usuario_id())); end if;
  if new.status = 'Contestada' and coalesce(trim(new.motivo_contestacao), '') = '' then perform app.erro('Informe o motivo da contestação'); end if;
  if new.status = 'Cancelada' and coalesce(trim(new.motivo_cancelamento), '') = '' then perform app.erro('Informe o motivo do cancelamento'); end if;
  return new;
end $$;
create trigger regras before insert or update on public.medicoes for each row execute function app.tg_medicoes();

create function app.tg_medicoes_totais() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.glosas is distinct from old.glosas then perform app.recalcular_medicao(new.id); end if;
  if new.status = 'Contestada' and old.status <> 'Contestada' then
    perform app.gerar_aviso('medicao_contestada', format('Medição %s contestada: %s', new.codigo, new.motivo_contestacao), 'medicoes', new.id);
  end if;
  return null;
end $$;
create trigger totais after update on public.medicoes for each row execute function app.tg_medicoes_totais();

-- monta a medição do período com as páginas aprovadas ainda não medidas (8.4)
create function app.montar_medicao(p_contrato uuid, p_inicio date, p_fim date, p_origem text default 'Manual') returns uuid
language plpgsql as $$
declare c contratos; s contratos_saldo; v_id uuid; v_rest bigint; v_q bigint; v_ex bigint; l record; i record; v_meses integer; v_vp numeric;
begin
  select * into c from contratos where id = p_contrato;
  if c.id is null then perform app.erro('Contrato não encontrado'); end if;
  select * into s from contratos_saldo where id = p_contrato;
  v_vp := round(c.valor_pagina * (1 + c.indice_acumulado_pct / 100), 4);
  insert into medicoes (contrato_id, periodo_inicio, periodo_fim, origem, empenho_id)
  values (p_contrato, p_inicio, p_fim, p_origem,
          (select id from empenhos where contrato_id = p_contrato and not arquivado and valor > valor_utilizado order by data limit 1))
  returning id into v_id;
  v_rest := s.paginas_totais - c.paginas_anteriores_crm - s.paginas_medidas;
  for l in select * from lotes_a_medir where contrato_id = p_contrato and disponivel > 0 and ultima_qualidade <= p_fim order by ultima_qualidade, codigo loop
    v_q := least(l.disponivel, greatest(v_rest, 0));
    v_ex := case when c.permite_excedente then l.disponivel - v_q else 0 end;
    if v_q > 0 then
      insert into itens_medicao (medicao_id, tipo, lote_id, descricao, quantidade, valor_unitario)
      values (v_id, 'paginas', l.id, format('Digitalização — lote %s', l.codigo), v_q, v_vp);
      v_rest := v_rest - v_q;
    end if;
    if v_ex > 0 then
      insert into itens_medicao (medicao_id, tipo, lote_id, descricao, quantidade, valor_unitario)
      values (v_id, 'excedente', l.id, format('Páginas excedentes — lote %s', l.codigo), v_ex, coalesce(c.valor_pagina_excedente, v_vp));
    end if;
  end loop;
  v_meses := greatest((extract(year from age(p_fim + 1, p_inicio)) * 12 + extract(month from age(p_fim + 1, p_inicio)))::int, 1);
  for i in select * from itens_contrato where contrato_id = p_contrato and not arquivado and lower(unidade) in ('mês', 'mes', 'mensal') loop
    insert into itens_medicao (medicao_id, tipo, descricao, unidade, quantidade, valor_unitario)
    values (v_id, 'servico', i.servico, i.unidade, v_meses, i.valor_unitario);
  end loop;
  return v_id;
end $$;
grant execute on function app.montar_medicao(uuid, date, date, text) to dg_app;

-- =============================================================== NOTAS FISCAIS (Módulo 9)
create function app.tg_notas() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare me medicoes; ok boolean; v_saldo numeric;
begin
  new.valor_liquido := new.valor_bruto - new.deducoes - new.valor_retencoes;
  if tg_op = 'INSERT' then
    if new.medicao_id is not null then
      select * into me from medicoes where id = new.medicao_id;
      if me.status <> 'Liberada para nota' then perform app.erro('A medição precisa estar "Liberada para nota"'); end if;
      if exists (select 1 from notas_fiscais where medicao_id = new.medicao_id and status not in ('Cancelada', 'Rejeitada', 'Substituída')) then
        perform app.erro('Esta medição já tem nota');
      end if;
      new.contrato_id := me.contrato_id;
      new.empenho_id := coalesce(new.empenho_id, me.empenho_id);
    end if;
    if new.contrato_id is not null then new.cliente_id := (select cliente_id from contratos where id = new.contrato_id); end if;
    if new.status not in ('Rascunho', 'Autorizada') and not app.sistema() then perform app.erro('Nota nova começa como Rascunho'); end if;
  elsif new.status is distinct from old.status and not app.sistema() then
    ok := case old.status
      when 'Rascunho' then new.status in ('Enviada à prefeitura', 'Autorizada', 'Cancelada')
      when 'Enviada à prefeitura' then new.status in ('Autorizada', 'Rejeitada')
      when 'Rejeitada' then new.status in ('Rascunho', 'Cancelada')
      when 'Autorizada' then new.status in ('Cancelada', 'Substituída')
      else false end;
    if not ok then perform app.erro(format('Não é possível passar de "%s" para "%s"', old.status, new.status)); end if;
    if new.status = 'Rejeitada' and coalesce(trim(new.motivo_rejeicao), '') = '' then perform app.erro('Informe o motivo da rejeição'); end if;
    if new.status in ('Cancelada', 'Substituída') and old.status = 'Autorizada' then
      if not app.is_adm() then perform app.erro('Só o ADM cancela nota autorizada'); end if;
    end if;
    if new.status = 'Cancelada' and coalesce(trim(new.motivo_cancelamento), '') = '' then perform app.erro('Informe o motivo do cancelamento'); end if;
  elsif tg_op = 'UPDATE' and old.status in ('Autorizada', 'Cancelada', 'Substituída') and not app.sistema()
        and (new.valor_bruto, new.numero, new.cliente_id) is distinct from (old.valor_bruto, old.numero, old.cliente_id) then
    perform app.erro('Nota autorizada não pode ser alterada');
  end if;
  if new.status = 'Autorizada' and (tg_op = 'INSERT' or old.status <> 'Autorizada') then
    if coalesce(trim(new.numero), '') = '' then perform app.erro('Informe o número da nota'); end if;
    new.data_emissao := coalesce(new.data_emissao, current_date);
    new.vencimento := coalesce(new.vencimento, new.data_emissao + coalesce((select prazo_pagamento_dias from contratos where id = new.contrato_id), 30));
    select valor - valor_utilizado into v_saldo from empenhos where id = new.empenho_id;
    if v_saldo is not null and new.valor_bruto > v_saldo and not app.is_adm() then
      perform app.erro('Valor maior que o saldo do empenho: só o ADM autoriza');
    end if;
  end if;
  return new;
end $$;
create trigger regras before insert or update on public.notas_fiscais for each row execute function app.tg_notas();

create function app.tg_notas_depois() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.status = 'Autorizada' and (tg_op = 'INSERT' or old.status <> 'Autorizada') then
    insert into contas_receber (cliente_id, contrato_id, nota_id, descricao, emissao, vencimento, valor, retencoes, valor_liquido,
                                categoria_id)
    values (new.cliente_id, new.contrato_id, new.id, format('NF %s — %s', new.numero, left(new.descricao, 150)), new.data_emissao, new.vencimento,
            new.valor_bruto, new.valor_retencoes + new.deducoes, new.valor_liquido,
            (select id from categorias_financeiras where tipo = 'receita' and grupo_dre = 'Receita bruta' and not arquivado order by criado_em limit 1));
    if new.medicao_id is not null then update medicoes set status = 'Faturada' where id = new.medicao_id; end if;
    perform app.mover_empenho(new.empenho_id, new.valor_bruto);
  elsif tg_op = 'UPDATE' and old.status = 'Autorizada' and new.status in ('Cancelada', 'Substituída') then
    update contas_receber set status = 'Cancelada' where nota_id = new.id and status <> 'Paga';
    if new.medicao_id is not null then update medicoes set status = 'Liberada para nota' where id = new.medicao_id and status = 'Faturada'; end if;
    perform app.mover_empenho(new.empenho_id, -new.valor_bruto);
  end if;
  return null;
end $$;
create trigger efeitos after insert or update of status on public.notas_fiscais for each row execute function app.tg_notas_depois();

-- =============================================================== FINANCEIRO (Módulo 11)
create function app.tg_receber() returns trigger language plpgsql as $$
begin
  if new.status not in ('Cancelada', 'Renegociada') then
    new.status := case when new.recebido >= new.valor_liquido then 'Paga' when new.recebido > 0 then 'Paga parcial' else 'Aberta' end;
  end if;
  return new;
end $$;
create trigger status before insert or update on public.contas_receber for each row execute function app.tg_receber();

create function app.tg_receber_depois() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_med uuid;
begin
  if new.status = 'Paga' and old.status <> 'Paga' and new.nota_id is not null then
    select medicao_id into v_med from notas_fiscais where id = new.nota_id;
    if v_med is not null then update medicoes set status = 'Paga' where id = v_med and status = 'Faturada'; end if;
  end if;
  return null;
end $$;
create trigger efeitos after update of status on public.contas_receber for each row execute function app.tg_receber_depois();

create function app.tg_pagar() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    if app.usuario_id() is null or app.pode_aprovar_valor('conta_pagar', new.valor) then
      new.aprovado_por := app.usuario_id(); new.aprovado_em := now();
    else
      new.aprovado_por := null; new.aprovado_em := null;
    end if;
  elsif new.aprovado_em is distinct from old.aprovado_em and new.aprovado_em is not null and not app.sistema() then
    if not app.pode_aprovar_valor('conta_pagar', new.valor) then perform app.erro('Valor acima do seu limite de aprovação'); end if;
    new.aprovado_por := app.usuario_id();
  end if;
  if new.status <> 'Cancelada' then new.status := case when new.pago >= new.valor then 'Paga' else 'Aberta' end; end if;
  return new;
end $$;
create trigger regras before insert or update on public.contas_pagar for each row execute function app.tg_pagar();

create function app.tg_pagar_recorrencia() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare i integer;
begin
  if new.recorrencia = 'Mensal' and new.recorrencia_origem_id is null and coalesce(new.parcelas, 1) > 1 then
    update contas_pagar set parcela_numero = 1 where id = new.id;
    for i in 2 .. new.parcelas loop
      insert into contas_pagar (fornecedor_id, categoria_id, centro_custo_id, descricao, documento, emissao, vencimento, valor, forma_pagamento,
                                recorrencia, parcelas, parcela_numero, recorrencia_origem_id, aprovado_por, aprovado_em)
      values (new.fornecedor_id, new.categoria_id, new.centro_custo_id, new.descricao, new.documento, new.emissao,
              (new.vencimento + make_interval(months => i - 1))::date, new.valor, new.forma_pagamento,
              'Mensal', new.parcelas, i, new.id, new.aprovado_por, new.aprovado_em);
    end loop;
  end if;
  return null;
end $$;
create trigger recorrencia after insert on public.contas_pagar for each row execute function app.tg_pagar_recorrencia();

create function app.tg_rateios() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if (select coalesce(sum(percentual), 0) from rateios where conta_pagar_id = new.conta_pagar_id and not arquivado) > 100 then
    perform app.erro('O rateio passa de 100%');
  end if;
  return null;
end $$;
create trigger total after insert or update on public.rateios for each row execute function app.tg_rateios();

-- baixa: movimento bancário ligado a conta a receber/pagar atualiza o valor pago
create function app.tg_movimentos() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_sinal integer := case when tg_op = 'DELETE' then -1 else 1 end; r movimentos_bancarios := coalesce(new, old);
begin
  if tg_op = 'INSERT' and r.conta_pagar_id is not null
     and (select aprovado_em from contas_pagar where id = r.conta_pagar_id) is null then
    perform app.erro('Conta a pagar aguardando aprovação');
  end if;
  if r.conta_receber_id is not null then
    update contas_receber set recebido = recebido + v_sinal * (abs(r.valor) - r.juros - r.multa + r.desconto) where id = r.conta_receber_id;
  end if;
  if r.conta_pagar_id is not null then
    update contas_pagar set pago = pago + v_sinal * (abs(r.valor) - r.juros - r.multa + r.desconto) where id = r.conta_pagar_id;
  end if;
  return null;
end $$;
create trigger baixa after insert or delete on public.movimentos_bancarios for each row execute function app.tg_movimentos();

create view public.contas_bancarias_saldo with (security_invoker = true) as
select b.id, b.banco, b.agencia, b.conta, b.descricao,
       b.saldo_inicial + coalesce((select sum(valor) from movimentos_bancarios m where m.conta_bancaria_id = b.id and not m.arquivado and m.data >= b.data_saldo_inicial), 0) as saldo
  from contas_bancarias b where not b.arquivado;
grant select on public.contas_bancarias_saldo to dg_app;

-- fluxo de caixa projetado (realizado + a receber + a pagar), dia a dia
create function app.fluxo_caixa(p_dias integer default 90)
returns table (dia date, entradas numeric, saidas numeric, saldo numeric) language sql stable as $$
  with inicial as (select coalesce(sum(saldo), 0) s from contas_bancarias_saldo),
  dias as (select d::date dia from generate_series(current_date, current_date + p_dias - 1, interval '1 day') d),
  mov as (
    select d.dia,
           coalesce((select sum(valor_liquido - recebido) from contas_receber r where r.status in ('Aberta', 'Paga parcial') and not r.arquivado
                      and greatest(r.vencimento, current_date) = d.dia), 0) entradas,
           coalesce((select sum(valor - pago) from contas_pagar p where p.status = 'Aberta' and not p.arquivado
                      and greatest(coalesce(p.agendada_para, p.vencimento), current_date) = d.dia), 0) saidas
      from dias d)
  select dia, entradas, saidas, (select s from inicial) + sum(entradas - saidas) over (order by dia) from mov order by dia
$$;
grant execute on function app.fluxo_caixa(integer) to dg_app;

-- DRE gerencial por competência (receita = notas autorizadas; despesa = contas a pagar pela emissão)
create function app.dre(p_inicio date, p_fim date)
returns table (grupo text, categoria text, mes date, valor numeric) language sql stable as $$
  select 'Receita bruta', 'Notas fiscais autorizadas', date_trunc('month', n.data_emissao)::date, sum(n.valor_bruto)
    from notas_fiscais n where n.status = 'Autorizada' and n.data_emissao between p_inicio and p_fim group by 3
  union all
  select 'Impostos sobre receita', 'ISS e retenções', date_trunc('month', n.data_emissao)::date, -sum(n.valor_retencoes)
    from notas_fiscais n where n.status = 'Autorizada' and n.data_emissao between p_inicio and p_fim group by 3
  union all
  select c.grupo_dre, c.nome, date_trunc('month', p.emissao)::date, -sum(p.valor)
    from contas_pagar p join categorias_financeiras c on c.id = p.categoria_id
   where p.status <> 'Cancelada' and not p.arquivado and p.emissao between p_inicio and p_fim group by 1, 2, 3
  union all
  select 'Resultado financeiro', m.tipo, date_trunc('month', m.data)::date, sum(m.valor)
    from movimentos_bancarios m where m.tipo in ('Juros recebidos', 'Juros pagos', 'Tarifa') and not m.arquivado and m.data between p_inicio and p_fim group by 2, 3
$$;
grant execute on function app.dre(date, date) to dg_app;

-- margem por contrato: receita faturada – custos alocados (centro de custo direto e rateios)
create view public.contratos_margem with (security_invoker = true) as
select c.id, c.codigo, c.numero, c.cliente_id,
       coalesce(n.receita, 0) as receita, coalesce(n.impostos, 0) as impostos,
       coalesce(d.custos, 0) + coalesce(r.custos, 0) as custos,
       coalesce(n.receita, 0) - coalesce(n.impostos, 0) - coalesce(d.custos, 0) - coalesce(r.custos, 0) as margem,
       case when coalesce(n.receita, 0) > 0 then round((coalesce(n.receita, 0) - coalesce(n.impostos, 0) - coalesce(d.custos, 0) - coalesce(r.custos, 0)) * 100 / n.receita, 1) end as margem_pct
  from contratos c
  left join lateral (select sum(valor_bruto) receita, sum(valor_retencoes) impostos from notas_fiscais where contrato_id = c.id and status = 'Autorizada') n on true
  left join lateral (select sum(p.valor) custos from contas_pagar p where p.centro_custo_id = c.centro_custo_id and p.status <> 'Cancelada' and not p.arquivado
                       and not exists (select 1 from rateios x where x.conta_pagar_id = p.id and not x.arquivado)) d on true
  left join lateral (select sum(p.valor * x.percentual / 100) custos from rateios x join contas_pagar p on p.id = x.conta_pagar_id
                      where x.centro_custo_id = c.centro_custo_id and not x.arquivado and p.status <> 'Cancelada') r on true
 where app.perfil() = 'ADM' or app.pode('contratos', 'aprovar');
grant select on public.contratos_margem to dg_app;

-- =============================================================== COMERCIAL
create function app.tg_itens_proposta() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update propostas set valor_total = coalesce((select sum(total) from itens_proposta where proposta_id = coalesce(new.proposta_id, old.proposta_id) and not arquivado), 0)
   where id = coalesce(new.proposta_id, old.proposta_id);
  return null;
end $$;
create trigger total after insert or update or delete on public.itens_proposta for each row execute function app.tg_itens_proposta();

create function app.tg_propostas() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_desc numeric;
begin
  if tg_op = 'UPDATE' and new.status is distinct from old.status and not app.sistema()
     and new.status in ('Enviada', 'Aprovada') and new.desconto_aprovado_por is null then
    select coalesce(max(desconto), 0) into v_desc from itens_proposta where proposta_id = new.id and not arquivado;
    if v_desc > 0 then
      if app.pode_aprovar_valor('desconto', v_desc) then
        new.desconto_aprovado_por := app.usuario_id();
      else
        new.status := 'Aguardando aprovação';
        perform app.gerar_aviso('desconto_proposta', format('Proposta %s com desconto de %s%% aguarda aprovação', new.codigo, v_desc), 'propostas', new.id);
      end if;
    end if;
  end if;
  if tg_op = 'UPDATE' and new.status is distinct from old.status and old.status = 'Aguardando aprovação' and new.status in ('Enviada', 'Aprovada', 'Rascunho') and not app.sistema() then
    select coalesce(max(desconto), 0) into v_desc from itens_proposta where proposta_id = new.id and not arquivado;
    if new.status <> 'Rascunho' then
      if not app.pode_aprovar_valor('desconto', v_desc) then perform app.erro('Desconto acima do seu limite: a aprovação é do ADM'); end if;
      new.desconto_aprovado_por := app.usuario_id();
    end if;
  end if;
  if tg_op = 'UPDATE' and new.status = 'Proposta enviada' then null; end if;
  return new;
end $$;
create trigger regras before update on public.propostas for each row execute function app.tg_propostas();

create function app.tg_propostas_depois() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.renovacao_contrato_id is not null and new.status = 'Enviada' then
    update renovacoes set status = 'Proposta enviada' where proposta_id = new.id and status = 'Pendente';
  elsif new.renovacao_contrato_id is not null and new.status = 'Recusada' then
    update renovacoes set status = 'Recusada' where proposta_id = new.id and status in ('Pendente', 'Proposta enviada');
  end if;
  if new.oportunidade_id is not null and new.status = 'Enviada' then
    update oportunidades set etapa_funil = 'Proposta/Licitação' where id = new.oportunidade_id and etapa_funil in ('Prospecção', 'Qualificação');
  elsif new.oportunidade_id is not null and new.status = 'Aprovada' then
    update oportunidades set etapa_funil = 'Ganho' where id = new.oportunidade_id;
  end if;
  return null;
end $$;
create trigger efeitos after update of status on public.propostas for each row execute function app.tg_propostas_depois();

create function app.tg_oportunidades() returns trigger language plpgsql as $$
begin
  if new.etapa_funil = 'Perdido' and new.motivo_perda is null then perform app.erro('Informe o motivo da perda'); end if;
  return new;
end $$;
create trigger regras before insert or update on public.oportunidades for each row execute function app.tg_oportunidades();

-- preço mínimo de licitação abaixo do limite precisa de aprovação do ADM
create function app.tg_licitacoes() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_pct numeric;
begin
  if new.preco_minimo is not null and new.preco_ideal is not null and new.preco_ideal > 0
     and (tg_op = 'INSERT' or (new.preco_minimo, new.preco_ideal) is distinct from (old.preco_minimo, old.preco_ideal)) then
    v_pct := (1 - new.preco_minimo / new.preco_ideal) * 100;
    if app.usuario_id() is null or app.pode_aprovar_valor('preco_minimo', v_pct) then
      new.preco_minimo_aprovado_por := app.usuario_id(); new.preco_minimo_aprovado_em := now();
    else
      new.preco_minimo_aprovado_por := null; new.preco_minimo_aprovado_em := null;
      perform app.gerar_aviso('preco_minimo', format('Licitação %s: preço mínimo %s%% abaixo do ideal aguarda aprovação do ADM', new.codigo, round(v_pct, 1)),
        'licitacoes', new.id, new.id || ':' || new.preco_minimo);
    end if;
  end if;
  if new.status in ('Perdida', 'Desclassificada') and coalesce(trim(new.motivo_perda), '') = '' and not app.sistema() then
    perform app.erro('Informe o motivo');
  end if;
  return new;
end $$;
create trigger regras before insert or update on public.licitacoes for each row execute function app.tg_licitacoes();

-- checklist padrão ao decidir participar
create function app.tg_licitacoes_checklist() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare t text; i integer := 0;
begin
  if new.status in ('Participar', 'Em preparação') and not exists (select 1 from checklist_licitacao where licitacao_id = new.id) then
    foreach t in array array['Ler o edital completo e registrar dúvidas', 'Certidões negativas válidas', 'Atestados de capacidade técnica',
      'Documentos de habilitação jurídica e fiscal', 'Balanço e índices econômicos', 'Planilha de formação de preço',
      'Declarações exigidas no edital', 'Proposta comercial revisada', 'Cadastro no portal e credenciamento'] loop
      i := i + 1;
      insert into checklist_licitacao (licitacao_id, item, ordem, prazo, responsavel_id)
      values (new.id, t, i, case when new.data_abertura is not null then app.somar_dias_uteis(new.data_abertura::date, -2) end, new.responsavel_id);
    end loop;
  end if;
  return null;
end $$;
create trigger checklist after insert or update of status on public.licitacoes for each row execute function app.tg_licitacoes_checklist();

-- nota de aderência por palavras-chave (pesos configuráveis; negativas descontam)
create function app.nota_aderencia(p_texto text) returns integer language sql stable security definer set search_path = public, pg_temp as $$
  select greatest(least(coalesce(sum(case when negativa then -abs(peso) else peso end), 0), 100), 0)::int
    from palavras_chave where not arquivado and app.norm(p_texto) like '%' || app.norm(termo) || '%'
$$;
grant execute on function app.nota_aderencia(text) to dg_app;

-- =============================================================== TAREFAS
create function app.tg_tarefas() returns trigger language plpgsql as $$
begin
  if new.status = 'Feita' and (tg_op = 'INSERT' or old.status <> 'Feita') then new.concluida_em := now(); end if;
  if new.status <> 'Feita' then new.concluida_em := null; end if;
  return new;
end $$;
create trigger regras before insert or update on public.tarefas for each row execute function app.tg_tarefas();

create function app.tg_avisos() returns trigger language plpgsql as $$
begin
  if new.status = 'Resolvido' and old.status <> 'Resolvido' then new.resolvido_por := app.usuario_id(); new.resolvido_em := now(); end if;
  return new;
end $$;
create trigger regras before update on public.avisos for each row execute function app.tg_avisos();

-- =============================================================== ROTINAS AGENDADAS (A.7)
create table app.execucoes_rotina (
  id bigserial primary key, rotina text not null, inicio timestamptz not null default now(), fim timestamptz, resultado text, erro text
);

create function app.rotina_contratos() returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare c record; n integer := 0; v_lim integer[]; t integer; v_hit integer;
begin
  select array_agg(x::int order by x::int) into v_lim from jsonb_array_elements_text(coalesce(app.config('avisos.vigencia_dias'), '[90,60,30,15]')) x;
  for c in select * from contratos_saldo where status in ('Ativo', 'Em renovação') loop
    perform app.avisar_saldo(c.id);
    v_hit := null;
    foreach t in array v_lim loop if c.dias_para_vencer <= t then v_hit := t; exit; end if; end loop;
    -- v_lim em ordem crescente: o primeiro patamar que cobre os dias restantes
    if v_hit is not null and c.dias_para_vencer >= 0 then
      perform app.gerar_aviso('vigencia_contrato', format('Contrato %s vence em %s dias (%s)', c.numero, c.dias_para_vencer, to_char(c.fim, 'DD/MM/YYYY')),
        'contratos', c.id, c.id || ':' || v_hit, case when v_hit <= 30 then 'Crítica' when v_hit <= 60 then 'Alta' else 'Média' end);
      if v_hit = v_lim[array_length(v_lim, 1)] or c.dias_para_vencer <= 90 then perform app.gerar_renovacao(c.id, 'Vigência'); end if;
      n := n + 1;
    end if;
  end loop;
  -- contratos encerrados geram atestado de capacidade técnica
  for c in select ct.* from contratos ct where ct.status = 'Encerrado' and not exists (select 1 from atestados a where a.contrato_id = ct.id) loop
    insert into atestados (cliente_id, contrato_id, objeto, paginas_atestadas, periodo_inicio, periodo_fim, status)
    values (c.cliente_id, c.id, c.objeto, (select paginas_anteriores_crm + paginas_aprovadas from contratos_saldo where id = c.id), c.inicio, c.fim, 'Gerado');
    perform app.gerar_aviso('atestado', format('Atestado do contrato %s gerado: enviar ao cliente para assinatura', c.numero), 'contratos', c.id);
  end loop;
  return format('%s avisos de vigência', n);
end $$;

create function app.rotina_faturamento() returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare c record; v_ini date; v_fim date; v_id uuid; n integer := 0;
begin
  for c in select ct.*, cs.paginas_a_faturar from contratos ct join contratos_saldo cs on cs.id = ct.id
            where ct.status in ('Ativo', 'Em renovação') and ct.tipo_cobranca in ('Medição', 'Misto') and cs.paginas_a_faturar > 0 and not ct.arquivado loop
    if exists (select 1 from medicoes where contrato_id = c.id and status = 'Rascunho' and not arquivado) then continue; end if;
    v_ini := null;
    if c.gatilho_tipo = 'Medição mensal' and extract(day from current_date) >= coalesce(c.gatilho_parametro, 1) then
      v_ini := (date_trunc('month', current_date) - interval '1 month')::date;
      v_fim := (date_trunc('month', current_date) - interval '1 day')::date;
      if exists (select 1 from medicoes where contrato_id = c.id and status <> 'Cancelada' and periodo_fim >= v_ini and periodo_inicio <= v_fim) then v_ini := null; end if;
    elsif c.gatilho_tipo = 'A cada N páginas' and c.paginas_a_faturar >= coalesce(c.gatilho_parametro, 1) then
      v_ini := coalesce((select max(periodo_fim) + 1 from medicoes where contrato_id = c.id and status <> 'Cancelada'), c.inicio);
      v_fim := current_date;
    elsif c.gatilho_tipo = 'Por entrega aceita' and exists (select 1 from lotes_a_medir lm join lotes l on l.id = lm.id
                                                             where lm.contrato_id = c.id and lm.disponivel > 0 and l.etapa_atual in ('Entrega', 'Devolvido')) then
      v_ini := coalesce((select max(periodo_fim) + 1 from medicoes where contrato_id = c.id and status <> 'Cancelada'), c.inicio);
      v_fim := current_date;
    end if;
    if v_ini is null or v_ini > v_fim then continue; end if;
    v_id := app.montar_medicao(c.id, v_ini, v_fim, 'Automática');
    if not exists (select 1 from itens_medicao where medicao_id = v_id) then
      delete from medicoes where id = v_id;
    else
      n := n + 1;
      perform app.gerar_aviso('medicao_gerada', format('Medição %s criada em rascunho para o contrato %s', (select codigo from medicoes where id = v_id), c.numero),
        'medicoes', v_id);
    end if;
  end loop;
  return format('%s medições criadas', n);
end $$;

create function app.rotina_operacao() returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare r record; v_dias integer; v_pag integer;
begin
  -- manutenção preventiva por data ou por páginas (o que vier primeiro)
  v_dias := app.config_num('avisos.preventiva_antecedencia_dias', 7);
  v_pag := app.config_num('avisos.preventiva_antecedencia_paginas', 5000);
  for r in select m.id, m.codigo, i.proxima_preventiva, i.paginas_ate_preventiva from maquinas m join maquinas_indicadores i on i.id = m.id
            where m.status = 'Ativa' and not m.arquivado
              and (i.proxima_preventiva <= current_date + v_dias or i.paginas_ate_preventiva <= v_pag) loop
    perform app.gerar_aviso('preventiva', format('Máquina %s: preventiva próxima (%s%s)', r.codigo,
      coalesce('data ' || to_char(r.proxima_preventiva, 'DD/MM/YYYY'), ''), coalesce(', faltam ' || r.paginas_ate_preventiva || ' páginas', '')),
      'maquinas', r.id, r.id || ':' || coalesce((select ultima_preventiva_data from maquinas where id = r.id)::text, 'inicial'), 'Alta');
  end loop;
  -- máquina ativa sem apontamento há X dias
  v_dias := app.config_num('avisos.maquina_ociosa_dias', 3);
  for r in select m.id, m.codigo, i.ultimo_apontamento from maquinas m join maquinas_indicadores i on i.id = m.id
            where m.status = 'Ativa' and not m.arquivado and m.contrato_id is not null
              and coalesce(i.ultimo_apontamento, m.criado_em::date) < current_date - v_dias loop
    perform app.gerar_aviso('maquina_ociosa', format('Máquina %s sem apontamento desde %s', r.codigo, coalesce(to_char(r.ultimo_apontamento, 'DD/MM/YYYY'), 'o cadastro')),
      'maquinas', r.id, r.id || ':' || coalesce(r.ultimo_apontamento::text, ''));
  end loop;
  -- lote parado na mesma etapa
  v_dias := app.config_num('avisos.lote_parado_dias', 5);
  for r in select id, codigo, etapa_atual, etapa_desde from lotes
            where status = 'Em andamento' and not arquivado and etapa_atual <> 'Devolvido' and etapa_desde < now() - make_interval(days => v_dias) loop
    perform app.gerar_aviso('lote_parado', format('Lote %s parado em %s há %s dias', r.codigo, r.etapa_atual, (current_date - r.etapa_desde::date)),
      'lotes', r.id, r.id || ':' || r.etapa_atual || ':' || r.etapa_desde::date);
  end loop;
  return 'ok';
end $$;

create function app.rotina_licitacoes() returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare r record; v_lim integer[]; t integer; v_hit integer;
begin
  select array_agg(x::int order by x::int) into v_lim from jsonb_array_elements_text(coalesce(app.config('avisos.certidoes_dias'), '[30,15,5]')) x;
  for r in select * from certidoes where not arquivado and validade >= current_date - 1 loop
    v_hit := null;
    foreach t in array v_lim loop if r.validade - current_date <= t then v_hit := t; exit; end if; end loop;
    if v_hit is not null then
      perform app.gerar_aviso('certidao_vencendo', format('Certidão %s vence em %s', r.tipo, to_char(r.validade, 'DD/MM/YYYY')),
        'certidoes', r.id, r.id || ':' || v_hit, case when v_hit <= 5 then 'Crítica' else 'Alta' end);
    end if;
  end loop;
  for r in select l.id, l.codigo, l.data_abertura, c.tipo from licitacoes l join certidoes c on not c.arquivado and c.validade < l.data_abertura::date
            where l.status in ('Participar', 'Em preparação', 'Proposta enviada') and l.data_abertura > now()
              and not exists (select 1 from certidoes c2 where c2.tipo = c.tipo and not c2.arquivado and c2.validade >= l.data_abertura::date) loop
    perform app.gerar_aviso('certidao_licitacao', format('Certidão %s vence antes da abertura da licitação %s', r.tipo, r.codigo), 'licitacoes', r.id, r.id || ':' || r.tipo, 'Crítica');
  end loop;
  for r in select * from licitacoes where status in ('Participar', 'Em preparação', 'Proposta enviada', 'Em sessão') and not arquivado loop
    if r.data_abertura between now() and now() + interval '1 day' then
      perform app.gerar_aviso('sessao_licitacao', format('Sessão da licitação %s em %s', r.codigo, to_char(r.data_abertura at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI')),
        'licitacoes', r.id, r.id || ':1d', 'Crítica');
    end if;
    if r.limite_esclarecimento between now() and now() + interval '2 days' then
      perform app.gerar_aviso('prazo_licitacao', format('Prazo de esclarecimento da licitação %s termina em %s', r.codigo, to_char(r.limite_esclarecimento at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI')),
        'licitacoes', r.id, r.id || ':esclarecimento');
    end if;
    if r.limite_impugnacao between now() and now() + interval '2 days' then
      perform app.gerar_aviso('prazo_licitacao', format('Prazo de impugnação da licitação %s termina em %s', r.codigo, to_char(r.limite_impugnacao at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI')),
        'licitacoes', r.id, r.id || ':impugnacao');
    end if;
    if r.prazo_recurso between now() and now() + interval '2 days' then
      perform app.gerar_aviso('prazo_licitacao', format('Prazo de recurso da licitação %s termina em %s', r.codigo, to_char(r.prazo_recurso at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI')),
        'licitacoes', r.id, r.id || ':recurso');
    end if;
  end loop;
  return 'ok';
end $$;

-- alertas da sessão de licitação a 2 h e a 15 min (rodada a cada 15 minutos)
create function app.rotina_sessoes() returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare r record;
begin
  for r in select * from licitacoes where status in ('Participar', 'Em preparação', 'Proposta enviada') and data_abertura between now() and now() + interval '2 hours' loop
    perform app.gerar_aviso('sessao_licitacao', format('Sessão da licitação %s começa às %s', r.codigo, to_char(r.data_abertura at time zone 'America/Sao_Paulo', 'HH24:MI')),
      'licitacoes', r.id, r.id || case when r.data_abertura <= now() + interval '15 minutes' then ':15m' else ':2h' end, 'Crítica');
  end loop;
  return 'ok';
end $$;

create function app.rotina_financeiro() returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare r record; g record; v_min record;
begin
  for r in select p.*, f.razao_social from contas_pagar p join fornecedores f on f.id = p.fornecedor_id
            where p.status = 'Aberta' and not p.arquivado and p.vencimento <= current_date loop
    perform app.gerar_aviso(case when r.vencimento = current_date then 'pagar_hoje' else 'pagar_atraso' end,
      format('Conta a pagar %s — %s: %s em %s', r.razao_social, r.descricao, to_char(r.valor - r.pago, 'FM999G999G990D00'), to_char(r.vencimento, 'DD/MM/YYYY')),
      'contas_pagar', r.id, r.id || ':' || case when r.vencimento = current_date then 'hoje' else 'atraso' end,
      case when r.vencimento < current_date then 'Alta' else 'Média' end);
  end loop;
  for r in select cr.*, c.razao_social from contas_receber cr join clientes c on c.id = cr.cliente_id
            where cr.status in ('Aberta', 'Paga parcial') and not cr.arquivado and cr.vencimento < current_date loop
    perform app.gerar_aviso('receber_atraso', format('%s em atraso desde %s: %s', r.razao_social, to_char(r.vencimento, 'DD/MM/YYYY'), r.descricao),
      'contas_receber', r.id, r.id::text, 'Alta');
  end loop;
  -- régua de cobrança
  for g in select * from regua_cobranca where ativo and not arquivado loop
    for r in select cr.*, c.razao_social from contas_receber cr join clientes c on c.id = cr.cliente_id
              where cr.status in ('Aberta', 'Paga parcial') and not cr.arquivado and cr.vencimento + g.dias_relativos = current_date
                and cr.ultima_cobranca is distinct from current_date loop
      update contas_receber set ultima_cobranca = current_date where id = r.id;
      perform app.registrar_evento('contas_receber', r.id::text, 'cobranca', format('Régua (%s dias, %s): %s', g.dias_relativos, g.canal,
        replace(replace(g.modelo_mensagem, '{{cliente}}', r.razao_social), '{{vencimento}}', to_char(r.vencimento, 'DD/MM/YYYY'))));
      if g.canal = 'Aviso interno' then
        perform app.gerar_aviso('regua_cobranca', format('Cobrar %s (%s dias do vencimento): %s', r.razao_social, g.dias_relativos, r.descricao),
          'contas_receber', r.id, r.id || ':' || g.dias_relativos);
      end if;
    end loop;
  end loop;
  -- fluxo de caixa: saldo negativo previsto nos próximos 90 dias
  select * into v_min from app.fluxo_caixa(90) where saldo < 0 order by dia limit 1;
  if v_min.dia is not null then
    perform app.gerar_aviso('caixa_negativo', format('Saldo de caixa previsto negativo em %s (%s)', to_char(v_min.dia, 'DD/MM/YYYY'), to_char(v_min.saldo, 'FM999G999G990D00')),
      null, null, 'caixa:' || v_min.dia, 'Crítica');
  end if;
  return 'ok';
end $$;

-- executa uma rotina registrando início, fim e erro (chamada pelo agendador do servidor)
create function app.executar_rotina(p_nome text) returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id bigint; v_res text;
begin
  if p_nome not in ('contratos', 'faturamento', 'operacao', 'licitacoes', 'sessoes', 'financeiro') then perform app.erro('Rotina desconhecida'); end if;
  insert into app.execucoes_rotina (rotina) values (p_nome) returning id into v_id;
  begin
    execute format('select app.rotina_%s()', p_nome) into v_res;
    update app.execucoes_rotina set fim = clock_timestamp(), resultado = v_res where id = v_id;
  exception when others then
    update app.execucoes_rotina set fim = clock_timestamp(), erro = sqlerrm where id = v_id;
    v_res := 'erro: ' || sqlerrm;
  end;
  return v_res;
end $$;
grant execute on function app.executar_rotina(text) to dg_app;
grant usage on schema app to dg_app;
