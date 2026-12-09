-- =====================================================================
-- 0011: contratos têm projetos (cidade/local de trabalho). A produção é lançada
-- direto por projeto + máquina + dia, sem lotes e sem controle de qualidade por lote:
-- o que é produzido desconta o saldo do contrato e entra na medição.
-- Também: funções da equipe, custos do local (aluguel, café da manhã…), campos extras
-- nos contratos, painel público do projeto por link secreto e imagens da empresa.
-- =====================================================================

-- ---------------------------------------------------------------- menu e permissões
update public.modulos set ordem = ordem + 1 where grupo = 'Contratos' and ordem >= 2;
insert into public.modulos (codigo, nome, grupo, ordem_grupo, ordem, rota, icone, etapa, disponivel, somente_adm)
values ('projetos', 'Projetos', 'Contratos', 3, 2, '/projetos', 'MapPin', 3, true, false);
update public.modulos set nome = 'Lançar produção' where codigo = 'producao';
-- lotes saem do sistema (a tabela fica só para o histórico antigo)
update public.modulos set disponivel = false where codigo = 'lotes';

insert into public.permissoes (perfil, modulo, ver, criar, editar, arquivar, aprovar, escopo) values
  ('ADM', 'projetos', true, true, true, true, true, 'todos'),
  ('GERENTE', 'projetos', true, true, true, true, true, 'todos'),
  ('SUPORTE', 'projetos', true, false, false, false, false, 'todos')
on conflict (perfil, modulo) do nothing;

insert into public.numeracao (tipo, descricao, prefixo, por_ano, digitos) values ('projeto', 'Projetos', 'PRJ', true, 3)
on conflict (tipo) do nothing;

-- ---------------------------------------------------------------- imagens da empresa (logo e papel timbrado)
alter table public.configuracoes drop constraint configuracoes_tipo_check;
alter table public.configuracoes add constraint configuracoes_tipo_check
  check (tipo in ('texto', 'texto_longo', 'numero', 'percentual', 'moeda', 'booleano', 'lista_numeros', 'email', 'url', 'segredo', 'opcao', 'imagem'));
insert into public.configuracoes (chave, grupo, rotulo, descricao, tipo, valor, sensivel, ordem, opcoes) values
  ('empresa.logo', 'Empresa', 'Logo da empresa', 'Aparece nos relatórios, documentos, propostas e painéis', 'imagem', '""', false, 0, null),
  ('documentos.timbrado_topo', 'Documentos', 'Papel timbrado — cabeçalho', 'Imagem do topo do papel timbrado (propostas e documentos)', 'imagem', '""', false, 1, null),
  ('documentos.timbrado_rodape', 'Documentos', 'Papel timbrado — rodapé', 'Imagem do rodapé do papel timbrado', 'imagem', '""', false, 2, null)
on conflict (chave) do nothing;

-- ---------------------------------------------------------------- funções da equipe
select app.tabela('funcoes', $$
  nome text not null unique check (length(trim(nome)) >= 2),
  descricao text,
  ativa boolean not null default true
$$);
create policy ver on public.funcoes for select to dg_app using (app.usuario_id() is not null);
create policy criar on public.funcoes for insert to dg_app with check (app.is_adm());
create policy editar on public.funcoes for update to dg_app using (app.is_adm()) with check (app.is_adm());
create policy excluir on public.funcoes for delete to dg_app using (app.is_adm());
insert into app.tabela_modulo values ('funcoes', 'usuarios') on conflict do nothing;
insert into public.funcoes (nome, descricao) values
  ('Diretor / CEO', 'Direção da empresa'),
  ('Gestor de projeto', 'Responde pelo projeto na cidade'),
  ('Supervisor', 'Coordena a equipe no local'),
  ('Operador de scanner', 'Digitaliza os documentos'),
  ('Preparador', 'Higieniza e prepara os documentos'),
  ('Indexador', 'Indexa e confere as imagens'),
  ('Administrativo', 'Apoio administrativo e financeiro');

alter table public.usuarios add column funcao_id uuid references public.funcoes (id);
alter table public.usuarios add column telefone text;
grant select (funcao_id, telefone) on public.usuarios to dg_app;
grant insert (funcao_id, telefone) on public.usuarios to dg_app;
grant update (funcao_id, telefone) on public.usuarios to dg_app;
create or replace view public.usuarios_nomes with (security_barrier) as
  select u.id, u.nome, u.perfil, u.ativo, u.meta_diaria_paginas, u.funcao_id, f.nome as funcao
    from public.usuarios u left join public.funcoes f on f.id = u.funcao_id where not u.arquivado;

-- ---------------------------------------------------------------- campos extras (contratos e projetos)
select app.tabela('campos_extras', $$
  tabela text not null check (tabela in ('contratos', 'projetos')),
  chave text not null check (chave ~ '^[a-z][a-z0-9_]{1,40}$'),
  rotulo text not null,
  tipo text not null default 'texto' check (tipo in ('texto', 'texto_longo', 'numero', 'moeda', 'data', 'lista', 'sim_nao')),
  opcoes text[],
  obrigatorio boolean not null default false,
  ajuda text,
  ordem integer not null default 0,
  ativo boolean not null default true,
  unique (tabela, chave)
$$);
create policy ver on public.campos_extras for select to dg_app using (app.usuario_id() is not null);
create policy criar on public.campos_extras for insert to dg_app with check (app.is_adm());
create policy editar on public.campos_extras for update to dg_app using (app.is_adm()) with check (app.is_adm());
create policy excluir on public.campos_extras for delete to dg_app using (app.is_adm());
insert into app.tabela_modulo values ('campos_extras', 'configuracoes') on conflict do nothing;

alter table public.contratos add column campos_extras jsonb not null default '{}'::jsonb;

-- ---------------------------------------------------------------- projetos
select app.tabela('projetos', $$
  codigo text unique,
  contrato_id uuid not null references public.contratos (id),
  nome text not null check (length(trim(nome)) >= 2),
  cidade text not null, uf char(2) not null,
  endereco_local text,
  status text not null default 'Planejado' check (status in ('Planejado', 'Em andamento', 'Pausado', 'Concluído')),
  inicio date, fim date,
  meta_diaria integer check (meta_diaria is null or meta_diaria >= 0),
  paginas_previstas bigint check (paginas_previstas is null or paginas_previstas >= 0),
  responsavel_id uuid references public.usuarios (id),
  observacoes text,
  logo text,
  painel_token text unique,
  painel_ativo boolean not null default false,
  painel_config jsonb not null default '{}'::jsonb,
  campos_extras jsonb not null default '{}'::jsonb,
  check (fim is null or inicio is null or fim >= inicio)
$$);
create trigger codigo before insert on public.projetos for each row execute function app.tg_codigo('projeto');
select app.rls_modulo('projetos', 'projetos');
create index on public.projetos (contrato_id);

create function app.novo_token() returns text language sql volatile as
$$ select replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '') $$;

create function app.tg_projetos() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  new.uf := upper(new.uf);
  if new.painel_token is null then new.painel_token := app.novo_token(); end if;
  if tg_op = 'INSERT' and (select status from contratos where id = new.contrato_id) in ('Encerrado', 'Cancelado', 'Renovado') then
    perform app.erro('Não dá para abrir projeto em contrato encerrado');
  end if;
  return new;
end $$;
create trigger regras before insert or update on public.projetos for each row execute function app.tg_projetos();

select app.tabela('projeto_equipe', $$
  projeto_id uuid not null references public.projetos (id) on delete cascade,
  usuario_id uuid references public.usuarios (id),
  nome text not null,
  funcao_id uuid references public.funcoes (id),
  telefone text,
  inicio date, fim date,
  mostrar_no_painel boolean not null default true
$$);
select app.rls_modulo('projeto_equipe', 'projetos');
create index on public.projeto_equipe (projeto_id);

create function app.tg_projeto_equipe() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.usuario_id is not null then
    new.nome := coalesce(nullif(trim(new.nome), ''), (select nome from usuarios where id = new.usuario_id));
    new.funcao_id := coalesce(new.funcao_id, (select funcao_id from usuarios where id = new.usuario_id));
  end if;
  if coalesce(trim(new.nome), '') = '' then perform app.erro('Informe o nome ou escolha o usuário'); end if;
  return new;
end $$;
create trigger regras before insert or update on public.projeto_equipe for each row execute function app.tg_projeto_equipe();

select app.tabela('projeto_custos', $$
  projeto_id uuid not null references public.projetos (id) on delete cascade,
  tipo text not null check (tipo in ('Aluguel do local', 'Café da manhã', 'Alimentação', 'Hospedagem', 'Transporte', 'Salários', 'Material', 'Outro')),
  descricao text,
  valor numeric(14, 2) not null check (valor >= 0),
  recorrencia text not null default 'Mensal' check (recorrencia in ('Mensal', 'Único')),
  dia_vencimento integer check (dia_vencimento between 1 and 31),
  inicio date not null default current_date, fim date,
  check (fim is null or fim >= inicio)
$$);
select app.rls_modulo('projeto_custos', 'projetos');
-- valores em R$ não aparecem para o Suporte
drop policy ver on public.projeto_custos;
create policy ver on public.projeto_custos for select to dg_app using (app.pode('projetos', 'ver') and app.perfil() <> 'SUPORTE');

-- custo mensal de um projeto num mês (recorrentes ativos no mês + únicos lançados no mês)
create function app.custo_projeto_mes(p_projeto uuid, p_mes date) returns numeric language sql stable as $$
  select coalesce(sum(valor), 0) from projeto_custos
   where projeto_id = p_projeto and not arquivado
     and ((recorrencia = 'Mensal' and inicio <= (date_trunc('month', p_mes) + interval '1 month - 1 day')::date
           and (fim is null or fim >= date_trunc('month', p_mes)::date))
       or (recorrencia = 'Único' and date_trunc('month', inicio) = date_trunc('month', p_mes)))
$$;

-- ---------------------------------------------------------------- produção sem lote
alter table public.apontamentos alter column lote_id drop not null;
alter table public.apontamentos add column projeto_id uuid references public.projetos (id);
alter table public.apontamentos add column observacao text;
create index on public.apontamentos (projeto_id, data);
alter table public.itens_medicao add column projeto_id uuid references public.projetos (id);
alter table public.maquinas add column projeto_id uuid references public.projetos (id);
alter table public.ocorrencias add column projeto_id uuid references public.projetos (id);
update public.regras_aviso set ativa = false where tipo = 'lote_parado';

-- saldo: o que foi produzido (fora o histórico importado) desconta do contrato
create or replace view public.contratos_saldo with (security_invoker = true) as
select c.id, c.codigo, c.numero, c.cliente_id, c.status, c.inicio, c.fim, c.responsavel_id, c.permite_excedente,
       c.paginas_contratadas,
       coalesce(a.paginas, 0)::bigint as paginas_aditivos,
       c.paginas_anteriores_crm,
       coalesce(l.produzidas, 0)::bigint as paginas_aprovadas,
       coalesce(l.digitalizadas, 0)::bigint as paginas_digitalizadas,
       (c.paginas_contratadas + coalesce(a.paginas, 0))::bigint as paginas_totais,
       (c.paginas_contratadas + coalesce(a.paginas, 0) - c.paginas_anteriores_crm - coalesce(l.produzidas, 0))::bigint as saldo_paginas,
       case when c.paginas_contratadas + coalesce(a.paginas, 0) > 0 then
         round((c.paginas_anteriores_crm + coalesce(l.produzidas, 0)) * 100.0 / (c.paginas_contratadas + coalesce(a.paginas, 0)), 1) end as pct_consumido,
       round(coalesce(l.ult30, 0)::numeric / greatest(app.dias_uteis(current_date - 29, current_date), 1), 1) as media_diaria,
       case when coalesce(l.ult30, 0) > 0 and c.paginas_contratadas + coalesce(a.paginas, 0) - c.paginas_anteriores_crm - coalesce(l.produzidas, 0) > 0 then
         app.somar_dias_uteis(current_date, ceil((c.paginas_contratadas + coalesce(a.paginas, 0) - c.paginas_anteriores_crm - coalesce(l.produzidas, 0))
           / (l.ult30::numeric / greatest(app.dias_uteis(current_date - 29, current_date), 1)))::int) end as previsao_termino,
       (c.fim - current_date) as dias_para_vencer,
       coalesce(m.medidas, 0)::bigint as paginas_medidas,
       greatest(coalesce(l.produzidas, 0) - coalesce(m.medidas, 0), 0)::bigint as paginas_a_faturar,
       app.rs(round(c.valor_pagina * (1 + c.indice_acumulado_pct / 100), 4)) as valor_pagina_atual,
       app.rs(c.valor_total) as valor_total,
       app.rs(c.valor_ja_faturado + coalesce(n.faturado, 0)) as valor_faturado,
       app.rs(c.valor_ja_recebido + coalesce(r.recebido, 0)) as valor_recebido,
       app.rs(coalesce(r.a_receber, 0)) as valor_a_receber
  from contratos c
  left join lateral (select sum(paginas_delta) paginas from aditivos where contrato_id = c.id and not arquivado) a on true
  left join lateral (select sum(paginas) filter (where not historico) produzidas, sum(paginas) digitalizadas,
                            sum(paginas) filter (where not historico and data > current_date - 30) ult30
                       from apontamentos where contrato_id = c.id and not arquivado) l on true
  left join lateral (select sum(i.quantidade) medidas from itens_medicao i join medicoes me on me.id = i.medicao_id
                      where me.contrato_id = c.id and i.tipo in ('paginas', 'excedente') and me.status <> 'Cancelada' and not me.arquivado) m on true
  left join lateral (select sum(valor_bruto) faturado from notas_fiscais where contrato_id = c.id and status = 'Autorizada') n on true
  left join lateral (select sum(recebido) recebido, sum(valor_liquido - recebido) filter (where status in ('Aberta', 'Paga parcial')) a_receber
                       from contas_receber where contrato_id = c.id and not arquivado) r on true;

-- produção de cada projeto e quanto ainda não foi medido
create view public.projetos_resumo with (security_invoker = true) as
select p.id, p.codigo, p.nome, p.cidade, p.uf, p.status, p.contrato_id, p.meta_diaria, p.paginas_previstas,
       coalesce(a.total, 0)::bigint as paginas_produzidas,
       coalesce(a.hoje, 0)::bigint as paginas_hoje,
       coalesce(a.mes, 0)::bigint as paginas_mes,
       round(coalesce(a.ult30, 0)::numeric / greatest(app.dias_uteis(current_date - 29, current_date), 1), 1) as media_diaria,
       a.ultima as ultima_producao,
       coalesce(m.medidas, 0)::bigint as paginas_medidas,
       greatest(coalesce(a.total, 0) - coalesce(m.medidas, 0), 0)::bigint as paginas_a_medir,
       (select count(*) from projeto_equipe e where e.projeto_id = p.id and not e.arquivado and (e.fim is null or e.fim >= current_date))::int as pessoas,
       (select count(*) from maquinas q where q.projeto_id = p.id and not q.arquivado and q.status <> 'Baixada')::int as maquinas,
       app.rs(app.custo_projeto_mes(p.id, current_date)) as custo_mes
  from projetos p
  left join lateral (select sum(paginas) total, sum(paginas) filter (where data = current_date) hoje,
                            sum(paginas) filter (where data >= date_trunc('month', current_date)) mes,
                            sum(paginas) filter (where data > current_date - 30) ult30, max(data) ultima
                       from apontamentos where projeto_id = p.id and not arquivado and not historico) a on true
  left join lateral (select sum(i.quantidade) medidas from itens_medicao i join medicoes me on me.id = i.medicao_id
                      where i.projeto_id = p.id and i.tipo in ('paginas', 'excedente') and me.status <> 'Cancelada' and not me.arquivado) m on true;
grant select on public.projetos_resumo to dg_app;

-- apontamento: o contrato vem do projeto; bloqueios de contrato, projeto, máquina e saldo
create or replace function app.tg_apontamentos() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare p projetos; c contratos; m maquinas; v_saldo bigint;
begin
  if tg_op = 'UPDATE' and not app.sistema() then
    if not (old.operador_id = app.usuario_id() and old.criado_em::date = current_date) then
      if app.perfil() not in ('ADM', 'GERENTE') then perform app.erro('Produção só pode ser editada no mesmo dia por quem lançou'); end if;
      if coalesce(trim(new.motivo_edicao), '') = '' or new.motivo_edicao is not distinct from old.motivo_edicao then
        perform app.erro('Informe o motivo da edição');
      end if;
    end if;
    if new.arquivado and not old.arquivado then return new; end if;
  end if;
  if new.projeto_id is not null then
    select * into p from projetos where id = new.projeto_id;
    new.contrato_id := p.contrato_id;
  elsif new.lote_id is not null then
    new.contrato_id := (select contrato_id from lotes where id = new.lote_id);
  end if;
  if new.contrato_id is null then perform app.erro('Escolha o projeto (cidade)'); end if;
  if new.historico then return new; end if;
  if new.projeto_id is null then perform app.erro('Escolha o projeto (cidade)'); end if;
  if new.data > current_date then perform app.erro('Não dá para lançar produção em data futura'); end if;
  select * into c from contratos where id = new.contrato_id;
  if c.status not in ('Ativo', 'Em renovação') then perform app.erro(format('O contrato %s não está ativo (%s)', c.numero, c.status)); end if;
  if p.status in ('Pausado', 'Concluído') then perform app.erro(format('O projeto %s está %s', p.nome, lower(p.status))); end if;
  if new.maquina_id is not null then
    select * into m from maquinas where id = new.maquina_id;
    if m.status = 'Em manutenção' then perform app.erro(format('A máquina %s está em manutenção', m.codigo)); end if;
    if m.status <> 'Ativa' then perform app.erro(format('A máquina %s não está ativa', m.codigo)); end if;
  end if;
  if tg_op = 'INSERT' then
    v_saldo := app.saldo_contrato(c.id);
    if v_saldo <= 0 and not c.permite_excedente then
      perform app.erro(format('Saldo do contrato %s zerado e o contrato não permite excedente', c.numero));
    end if;
  end if;
  return new;
end $$;

create or replace function app.tg_apontamentos_depois() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare r record;
begin
  for r in select distinct x.lote_id, x.maquina_id from (select new.lote_id, new.maquina_id union all select old.lote_id, old.maquina_id) x loop
    if r.lote_id is not null then perform app.recalcular_lote(r.lote_id); end if;
    if r.maquina_id is not null then
      update maquinas set paginas_apontadas = coalesce((select sum(paginas) from apontamentos where maquina_id = r.maquina_id and not arquivado), 0) where id = r.maquina_id;
    end if;
  end loop;
  if tg_op = 'INSERT' and not new.historico then
    update projetos set status = 'Em andamento', inicio = coalesce(inicio, new.data) where id = new.projeto_id and status = 'Planejado';
  end if;
  if tg_op <> 'DELETE' and not new.historico then perform app.avisar_saldo(new.contrato_id); end if;
  return null;
end $$;

-- itens da medição: a produção medida de um projeto não passa do que foi produzido
create or replace function app.tg_itens_medicao() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare me medicoes; p projetos; v_disp bigint;
begin
  select * into me from medicoes where id = coalesce(new.medicao_id, old.medicao_id);
  if me.status <> 'Rascunho' and not app.sistema() then perform app.erro('Itens só podem ser alterados com a medição em Rascunho'); end if;
  if tg_op <> 'DELETE' and new.projeto_id is not null and new.tipo in ('paginas', 'excedente') then
    select * into p from projetos where id = new.projeto_id;
    if p.contrato_id <> me.contrato_id then perform app.erro('O projeto é de outro contrato'); end if;
    select coalesce((select sum(paginas) from apontamentos where projeto_id = p.id and not arquivado and not historico), 0)
           - coalesce(sum(i.quantidade), 0) into v_disp
      from itens_medicao i join medicoes m on m.id = i.medicao_id
     where i.projeto_id = p.id and i.tipo in ('paginas', 'excedente') and m.status <> 'Cancelada' and i.id <> new.id;
    if new.quantidade > v_disp then
      perform app.erro(format('Projeto %s: só %s páginas produzidas ainda não medidas', p.nome, greatest(v_disp, 0)));
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

-- monta a medição do período: um item por projeto com a produção ainda não medida até o fim do período
create or replace function app.montar_medicao(p_contrato uuid, p_inicio date, p_fim date, p_origem text default 'Manual') returns uuid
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
  for l in select p.id, p.nome, p.cidade, p.uf,
                  coalesce((select sum(paginas) from apontamentos a where a.projeto_id = p.id and not a.arquivado and not a.historico and a.data <= p_fim), 0)
                  - coalesce((select sum(it.quantidade) from itens_medicao it join medicoes me on me.id = it.medicao_id
                               where it.projeto_id = p.id and it.tipo in ('paginas', 'excedente') and me.status <> 'Cancelada'), 0) as disponivel
             from projetos p where p.contrato_id = p_contrato and not p.arquivado order by p.codigo loop
    continue when l.disponivel <= 0;
    v_q := least(l.disponivel, greatest(v_rest, 0));
    v_ex := case when c.permite_excedente then l.disponivel - v_q else 0 end;
    if v_q > 0 then
      insert into itens_medicao (medicao_id, tipo, projeto_id, descricao, quantidade, valor_unitario)
      values (v_id, 'paginas', l.id, format('Digitalização — %s (%s/%s)', l.nome, l.cidade, l.uf), v_q, v_vp);
      v_rest := v_rest - v_q;
    end if;
    if v_ex > 0 then
      insert into itens_medicao (medicao_id, tipo, projeto_id, descricao, quantidade, valor_unitario)
      values (v_id, 'excedente', l.id, format('Páginas excedentes — %s (%s/%s)', l.nome, l.cidade, l.uf), v_ex, coalesce(c.valor_pagina_excedente, v_vp));
    end if;
  end loop;
  v_meses := greatest((extract(year from age(p_fim + 1, p_inicio)) * 12 + extract(month from age(p_fim + 1, p_inicio)))::int, 1);
  for i in select * from itens_contrato where contrato_id = p_contrato and not arquivado and lower(unidade) in ('mês', 'mes', 'mensal') loop
    insert into itens_medicao (medicao_id, tipo, descricao, unidade, quantidade, valor_unitario)
    values (v_id, 'servico', i.servico, i.unidade, v_meses, i.valor_unitario);
  end loop;
  return v_id;
end $$;

-- gatilho "Por entrega aceita" passa a ser: projeto concluído com produção ainda não medida
create or replace function app.rotina_faturamento() returns text language plpgsql security definer set search_path = public, pg_temp as $$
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
    elsif c.gatilho_tipo = 'Por entrega aceita' and exists (select 1 from projetos_resumo pr where pr.contrato_id = c.id and pr.status = 'Concluído' and pr.paginas_a_medir > 0) then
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

-- rotina de operação: preventiva, máquina ociosa e projeto em andamento sem produção
create or replace function app.rotina_operacao() returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare r record; v_dias integer; v_pag integer;
begin
  v_dias := app.config_num('avisos.preventiva_antecedencia_dias', 7);
  v_pag := app.config_num('avisos.preventiva_antecedencia_paginas', 5000);
  for r in select m.id, m.codigo, i.proxima_preventiva, i.paginas_ate_preventiva from maquinas m join maquinas_indicadores i on i.id = m.id
            where m.status = 'Ativa' and not m.arquivado
              and (i.proxima_preventiva <= current_date + v_dias or i.paginas_ate_preventiva <= v_pag) loop
    perform app.gerar_aviso('preventiva', format('Máquina %s: preventiva próxima (%s%s)', r.codigo,
      coalesce('data ' || to_char(r.proxima_preventiva, 'DD/MM/YYYY'), ''), coalesce(', faltam ' || r.paginas_ate_preventiva || ' páginas', '')),
      'maquinas', r.id, r.id || ':' || coalesce((select ultima_preventiva_data from maquinas where id = r.id)::text, 'inicial'), 'Alta');
  end loop;
  v_dias := app.config_num('avisos.maquina_ociosa_dias', 3);
  for r in select m.id, m.codigo, i.ultimo_apontamento from maquinas m join maquinas_indicadores i on i.id = m.id
            where m.status = 'Ativa' and not m.arquivado and (m.contrato_id is not null or m.projeto_id is not null)
              and coalesce(i.ultimo_apontamento, m.criado_em::date) < current_date - v_dias loop
    perform app.gerar_aviso('maquina_ociosa', format('Máquina %s sem produção desde %s', r.codigo, coalesce(to_char(r.ultimo_apontamento, 'DD/MM/YYYY'), 'o cadastro')),
      'maquinas', r.id, r.id || ':' || coalesce(r.ultimo_apontamento::text, ''));
  end loop;
  return 'ok';
end $$;

-- renovação: consumo médio dos últimos 6 meses vem da produção lançada
create or replace function app.gerar_renovacao(p_contrato uuid, p_motivo text) returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare c contratos; s contratos_saldo; v_media numeric; v_meses numeric; v_pag bigint; v_prop uuid; v_ren uuid; v_resp uuid; v_inicio date; v_fim date;
begin
  select * into c from contratos where id = p_contrato;
  if c.status not in ('Ativo', 'Em renovação') then return null; end if;
  if exists (select 1 from renovacoes where contrato_id = p_contrato and status in ('Pendente', 'Proposta enviada') and not arquivado) then return null; end if;
  select * into s from contratos_saldo where id = p_contrato;
  select sum(paginas) / 6.0 into v_media from apontamentos
   where contrato_id = p_contrato and data > current_date - 180 and not arquivado and not historico;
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

-- ---------------------------------------------------------------- painel público do projeto (link secreto, só leitura)
-- painel_config: {"titulo": "...", "subtitulo": "...", "blocos": {"hoje": true, "semana": true, "mes": true, "total": true,
--   "meta": true, "saldo": false, "grafico": true, "maquinas": true, "pessoas": true, "equipe": true}, "pessoas": [ids de projeto_equipe]}
create function app.painel_publico(p_token text) returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare p projetos; cfg jsonb; b jsonb; v_pessoas uuid[]; v_ini date := current_date - 29; out jsonb;
begin
  if p_token is null or length(p_token) < 32 then return null; end if;
  select * into p from projetos where painel_token = p_token and painel_ativo and not arquivado;
  if p.id is null then return null; end if;
  cfg := coalesce(p.painel_config, '{}');
  b := coalesce(cfg -> 'blocos', '{}');
  select coalesce(array_agg(x::uuid), '{}') into v_pessoas from jsonb_array_elements_text(coalesce(cfg -> 'pessoas', '[]')) x
   where x ~ '^[0-9a-f-]{36}$';
  out := jsonb_build_object(
    'titulo', coalesce(nullif(cfg ->> 'titulo', ''), p.nome),
    'subtitulo', coalesce(nullif(cfg ->> 'subtitulo', ''), p.cidade || '/' || p.uf),
    'cidade', p.cidade, 'uf', p.uf, 'status', p.status, 'codigo', p.codigo,
    'logo', p.logo,
    'logo_empresa', nullif(app.config('empresa.logo') #>> '{}', ''),
    'empresa', coalesce(app.config('empresa.nome_fantasia') #>> '{}', 'DigitalGov'),
    'cliente', (select coalesce(cl.nome_fantasia, cl.razao_social) from contratos ct join clientes cl on cl.id = ct.cliente_id where ct.id = p.contrato_id),
    'meta_diaria', p.meta_diaria, 'paginas_previstas', p.paginas_previstas,
    'blocos', b, 'atualizado_em', now());
  out := out || (select jsonb_build_object(
      'hoje', coalesce(sum(paginas) filter (where data = current_date), 0),
      'semana', coalesce(sum(paginas) filter (where data >= date_trunc('week', current_date)), 0),
      'mes', coalesce(sum(paginas) filter (where data >= date_trunc('month', current_date)), 0),
      'total', coalesce(sum(paginas), 0),
      'ultima', max(data))
    from apontamentos where projeto_id = p.id and not arquivado and not historico);
  if coalesce((b ->> 'saldo')::boolean, false) then
    out := out || (select jsonb_build_object('pct_contrato', pct_consumido, 'previsao_termino', previsao_termino) from contratos_saldo where id = p.contrato_id);
  end if;
  out := out || jsonb_build_object('por_dia', coalesce((
    select jsonb_agg(jsonb_build_object('data', d::date, 'paginas', coalesce(x.pag, 0)) order by d)
      from generate_series(v_ini, current_date, interval '1 day') d
      left join (select data, sum(paginas) pag from apontamentos where projeto_id = p.id and not arquivado and not historico and data >= v_ini group by data) x on x.data = d::date
     where extract(isodow from d) < 6 or x.pag is not null), '[]'));
  out := out || jsonb_build_object('maquinas', coalesce((
    select jsonb_agg(jsonb_build_object('nome', m.codigo || ' — ' || m.marca || ' ' || m.modelo, 'hoje', x.hoje, 'mes', x.mes) order by x.mes desc)
      from (select maquina_id, sum(paginas) filter (where data = current_date) hoje, sum(paginas) filter (where data >= date_trunc('month', current_date)) mes
              from apontamentos where projeto_id = p.id and not arquivado and not historico and data >= least(date_trunc('month', current_date)::date, current_date)
             group by maquina_id) x join maquinas m on m.id = x.maquina_id), '[]'));
  -- só as pessoas escolhidas aparecem (nome e função; a produção só de quem lança)
  out := out || jsonb_build_object('pessoas', coalesce((
    select jsonb_agg(jsonb_build_object('nome', e.nome, 'funcao', f.nome,
             'hoje', (select coalesce(sum(paginas), 0) from apontamentos a where a.projeto_id = p.id and a.operador_id = e.usuario_id and a.data = current_date and not a.arquivado),
             'mes', (select coalesce(sum(paginas), 0) from apontamentos a where a.projeto_id = p.id and a.operador_id = e.usuario_id and a.data >= date_trunc('month', current_date) and not a.arquivado))
             order by f.nome nulls last, e.nome)
      from projeto_equipe e left join funcoes f on f.id = e.funcao_id
     where e.projeto_id = p.id and not e.arquivado and e.id = any (v_pessoas)), '[]'));
  return out;
end $$;
grant execute on function app.painel_publico(text) to dg_app;

-- ---------------------------------------------------------------- modelos de proposta (papel timbrado ou proposta de exemplo)
-- usam os modelos de documento já existentes (categoria "Propostas"); o timbrado pode ser próprio do modelo
alter table public.modelos_relatorio add column timbrado_topo text;
alter table public.modelos_relatorio add column timbrado_rodape text;
alter table public.modelos_relatorio add column origem text not null default 'Manual'
  check (origem in ('Manual', 'Timbrado', 'Proposta de exemplo'));
-- quem faz propostas também usa os modelos de proposta
drop policy ver on public.modelos_relatorio;
create policy ver on public.modelos_relatorio for select to dg_app using (app.pode('relatorios', 'ver') or (categoria = 'Propostas' and app.pode('propostas', 'ver')));
drop policy criar on public.modelos_relatorio;
create policy criar on public.modelos_relatorio for insert to dg_app with check (app.pode('relatorios', 'criar') or (categoria = 'Propostas' and app.pode('propostas', 'criar')));
drop policy editar on public.modelos_relatorio;
create policy editar on public.modelos_relatorio for update to dg_app
  using (app.pode('relatorios', 'editar') or (categoria = 'Propostas' and app.pode('propostas', 'editar'))) with check (true);
update public.modelos_relatorio set categoria = 'Propostas' where chave = 'proposta_comercial';
