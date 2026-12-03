-- =====================================================================
-- DigitalGov CRM — 0001: base, acesso, permissões, configuração, auditoria
-- Segurança aplicada no banco: a aplicação conecta como dg_app (sem
-- BYPASSRLS). Cada requisição chama auth.contexto(token), que valida a
-- sessão e grava usuário/perfil em variáveis locais da transação; as
-- políticas RLS leem essas variáveis.
-- =====================================================================

create extension if not exists pgcrypto;
create extension if not exists citext;
create extension if not exists unaccent;

create schema if not exists app;
create schema if not exists auth;
revoke all on schema auth from public;
grant usage on schema app to dg_app;
grant usage on schema public to dg_app;

create type public.perfil_usuario as enum ('ADM', 'GERENTE', 'SUPORTE');

-- ---------------------------------------------------------------------
-- Contexto da requisição
-- ---------------------------------------------------------------------
create function app.usuario_id() returns uuid language sql stable as
$$ select nullif(current_setting('app.usuario_id', true), '')::uuid $$;

create function app.perfil() returns public.perfil_usuario language sql stable as
$$ select nullif(current_setting('app.perfil', true), '')::public.perfil_usuario $$;

create function app.is_adm() returns boolean language sql stable as
$$ select coalesce(app.perfil() = 'ADM', false) $$;

create function app.ip() returns inet language sql stable as
$$ select nullif(current_setting('app.ip', true), '')::inet $$;

-- texto normalizado para busca (sem acento, minúsculo)
create function app.norm(t text) returns text language sql immutable parallel safe as
$$ select lower(public.unaccent('public.unaccent'::regdictionary, coalesce(t, ''))) $$;

-- ---------------------------------------------------------------------
-- Gatilhos padrão: carimbo (criado/atualizado) e auditoria
-- ---------------------------------------------------------------------
create function app.tg_carimbo() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    new.criado_em := now();
    new.criado_por := coalesce(new.criado_por, app.usuario_id());
  else
    new.criado_em := old.criado_em;
    new.criado_por := old.criado_por;
  end if;
  new.atualizado_em := now();
  new.atualizado_por := app.usuario_id();
  new.arquivado := coalesce(new.arquivado, false);
  return new;
end $$;

create table public.log_auditoria (
  id            bigint generated always as identity primary key,
  usuario_id    uuid,
  tabela        text not null,
  registro_id   text,
  acao          text not null,
  valor_antes   jsonb,
  valor_depois  jsonb,
  descricao     text,
  ip            inet,
  data_hora     timestamptz not null default now()
);
create index log_auditoria_registro on public.log_auditoria (tabela, registro_id, data_hora desc);
create index log_auditoria_data on public.log_auditoria (data_hora desc);
create index log_auditoria_usuario on public.log_auditoria (usuario_id, data_hora desc);

-- campos que nunca vão para a auditoria
create function app.limpar_sensiveis(j jsonb) returns jsonb language sql immutable as
$$ select j - array['senha_hash', 'totp_secret', 'token_hash', 'valor_secreto'] $$;

create function app.tg_auditoria() returns trigger language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  antes jsonb; depois jsonb; v_acao text; v_id text;
begin
  if tg_op in ('UPDATE', 'DELETE') then antes := app.limpar_sensiveis(to_jsonb(old)); end if;
  if tg_op in ('UPDATE', 'INSERT') then depois := app.limpar_sensiveis(to_jsonb(new)); end if;
  v_id := coalesce(depois ->> 'id', antes ->> 'id');
  if tg_op = 'INSERT' then
    v_acao := 'criar';
  elsif tg_op = 'DELETE' then
    v_acao := 'excluir';
  else
    -- só as chaves que mudaram
    select jsonb_object_agg(key, value) into depois
      from jsonb_each(app.limpar_sensiveis(to_jsonb(new)))
     where key not in ('atualizado_em', 'atualizado_por', 'ultimo_acesso', 'totp_ultimo_passo', 'tentativas_falhas') and antes -> key is distinct from value;
    if depois is null then return null; end if;
    select jsonb_object_agg(key, antes -> key) into antes from jsonb_object_keys(depois) key;
    v_acao := case
      when depois ? 'arquivado' and (depois ->> 'arquivado')::boolean then 'arquivar'
      when depois ? 'arquivado' then 'restaurar'
      else 'editar' end;
  end if;
  insert into public.log_auditoria (usuario_id, tabela, registro_id, acao, valor_antes, valor_depois, ip)
  values (app.usuario_id(), tg_table_name, v_id, v_acao, antes, depois, app.ip());
  return null;
end $$;

-- log imutável, inclusive para o dono do esquema
create function app.tg_log_imutavel() returns trigger language plpgsql as $$
begin
  raise exception 'O log de auditoria não pode ser alterado nem apagado';
end $$;
create trigger log_imutavel before update or delete or truncate on public.log_auditoria
  for each statement execute function app.tg_log_imutavel();

-- registra eventos que não são alteração de tabela (login, exportação…)
create function app.registrar_evento(p_tabela text, p_registro text, p_acao text, p_descricao text default null,
                                     p_dados jsonb default null, p_usuario uuid default null)
returns void language sql security definer set search_path = public, pg_temp as $$
  insert into public.log_auditoria (usuario_id, tabela, registro_id, acao, descricao, valor_depois, ip)
  values (coalesce(p_usuario, app.usuario_id()), p_tabela, p_registro, p_acao, p_descricao, p_dados, app.ip());
$$;

-- aplica carimbo + auditoria + RLS em uma tabela com as colunas padrão
create function app.padronizar(t regclass) returns void language plpgsql as $$
begin
  execute format('create trigger carimbo before insert or update on %s for each row execute function app.tg_carimbo()', t);
  execute format('create trigger auditoria after insert or update or delete on %s for each row execute function app.tg_auditoria()', t);
  execute format('alter table %s enable row level security', t);
end $$;

-- ---------------------------------------------------------------------
-- Usuários
-- ---------------------------------------------------------------------
create table public.usuarios (
  id                  uuid primary key default gen_random_uuid(),
  nome                text not null check (length(trim(nome)) >= 3),
  email               citext not null unique check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  perfil              public.perfil_usuario not null,
  meta_diaria_paginas integer check (meta_diaria_paginas is null or meta_diaria_paginas >= 0),
  ativo               boolean not null default true,
  dois_fatores        boolean not null default false,
  ultimo_acesso       timestamptz,
  -- segurança (colunas sem acesso direto para dg_app quando sensíveis)
  senha_hash          text,
  totp_secret         text,
  totp_ultimo_passo   bigint,
  tentativas_falhas   integer not null default 0,
  bloqueado_ate       timestamptz,
  deve_trocar_senha   boolean not null default true,
  senha_alterada_em   timestamptz,
  termo_versao_aceita text,
  termo_aceito_em     timestamptz,
  criado_em           timestamptz not null default now(),
  criado_por          uuid references public.usuarios (id),
  atualizado_em       timestamptz not null default now(),
  atualizado_por      uuid references public.usuarios (id),
  arquivado           boolean not null default false
);
select app.padronizar('public.usuarios');

-- garante que sempre exista ao menos um ADM ativo
create function app.tg_usuarios_regras() returns trigger language plpgsql security definer
set search_path = public, pg_temp as $$
begin
  if tg_op = 'UPDATE' and old.perfil = 'ADM' and old.ativo and not old.arquivado
     and (new.perfil <> 'ADM' or not new.ativo or new.arquivado) then
    if not exists (select 1 from usuarios where perfil = 'ADM' and ativo and not arquivado and id <> old.id) then
      raise exception 'É preciso manter ao menos um ADM ativo';
    end if;
  end if;
  if tg_op = 'UPDATE' and app.usuario_id() = old.id
     and (new.perfil <> old.perfil or not new.ativo or new.arquivado) then
    raise exception 'Você não pode alterar o próprio perfil nem desativar o próprio acesso';
  end if;
  if new.arquivado then new.ativo := false; end if;
  return new;
end $$;
create trigger usuarios_regras before update on public.usuarios
  for each row execute function app.tg_usuarios_regras();

create policy usuarios_adm on public.usuarios for all to dg_app
  using (app.is_adm()) with check (app.is_adm());
create policy usuarios_proprio on public.usuarios for select to dg_app
  using (id = app.usuario_id());

grant select (id, nome, email, perfil, meta_diaria_paginas, ativo, dois_fatores, ultimo_acesso,
              tentativas_falhas, bloqueado_ate, deve_trocar_senha, senha_alterada_em,
              termo_versao_aceita, termo_aceito_em,
              criado_em, criado_por, atualizado_em, atualizado_por, arquivado)
  on public.usuarios to dg_app;
grant insert (nome, email, perfil, meta_diaria_paginas, ativo) on public.usuarios to dg_app;
grant update (nome, email, perfil, meta_diaria_paginas, ativo, arquivado, tentativas_falhas, bloqueado_ate)
  on public.usuarios to dg_app;
grant delete on public.usuarios to dg_app;

-- nomes dos usuários para listas de responsável (sem dados sensíveis)
create view public.usuarios_nomes with (security_barrier) as
  select id, nome, perfil, ativo from public.usuarios where not arquivado;
grant select on public.usuarios_nomes to dg_app;

-- ---------------------------------------------------------------------
-- Sessões e tokens (esquema auth: dg_app não acessa diretamente)
-- ---------------------------------------------------------------------
create table auth.sessoes (
  id                  uuid primary key default gen_random_uuid(),
  usuario_id          uuid not null references public.usuarios (id) on delete cascade,
  token_hash          bytea not null unique,
  criada_em           timestamptz not null default now(),
  expira_em           timestamptz not null,
  ultimo_uso          timestamptz not null default now(),
  ip                  inet,
  user_agent          text,
  mfa_ok              boolean not null default false,
  mfa_secret_pendente text,
  revogada_em         timestamptz
);
create index sessoes_usuario on auth.sessoes (usuario_id);

create table auth.tokens (
  id          uuid primary key default gen_random_uuid(),
  usuario_id  uuid not null references public.usuarios (id) on delete cascade,
  tipo        text not null check (tipo in ('convite', 'redefinicao')),
  token_hash  bytea not null unique,
  criado_em   timestamptz not null default now(),
  criado_por  uuid,
  expira_em   timestamptz not null,
  usado_em    timestamptz
);

-- ---------------------------------------------------------------------
-- Módulos (menu) e permissões
-- ---------------------------------------------------------------------
create table public.modulos (
  codigo        text primary key,
  nome          text not null,
  grupo         text not null,
  ordem_grupo   integer not null,
  ordem         integer not null,
  rota          text not null,
  icone         text not null,
  etapa         integer not null,
  disponivel    boolean not null default false,
  somente_adm   boolean not null default false,
  acoes         text[] not null default array['ver', 'criar', 'editar', 'arquivar', 'aprovar'],
  criado_em     timestamptz not null default now(),
  criado_por    uuid,
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid,
  arquivado     boolean not null default false
);
select app.padronizar('public.modulos');
create policy modulos_ler on public.modulos for select to dg_app using (app.usuario_id() is not null);
create policy modulos_adm on public.modulos for update to dg_app using (app.is_adm()) with check (app.is_adm());
grant select on public.modulos to dg_app;
grant update (disponivel) on public.modulos to dg_app;

create table public.permissoes (
  id            uuid primary key default gen_random_uuid(),
  perfil        public.perfil_usuario not null,
  modulo        text not null references public.modulos (codigo),
  ver           boolean not null default false,
  criar         boolean not null default false,
  editar        boolean not null default false,
  arquivar      boolean not null default false,
  aprovar       boolean not null default false,
  escopo        text not null default 'todos' check (escopo in ('todos', 'equipe', 'proprios')),
  criado_em     timestamptz not null default now(),
  criado_por    uuid,
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid,
  arquivado     boolean not null default false,
  unique (perfil, modulo)
);
select app.padronizar('public.permissoes');

-- módulos exclusivos do ADM não podem ser liberados a outros perfis
create function app.tg_permissoes_regras() returns trigger language plpgsql security definer
set search_path = public, pg_temp as $$
begin
  if new.perfil = 'ADM' then
    new.ver := true; new.criar := true; new.editar := true; new.arquivar := true; new.aprovar := true;
    new.escopo := 'todos';
  elsif (select somente_adm from modulos where codigo = new.modulo) then
    new.ver := false; new.criar := false; new.editar := false; new.arquivar := false; new.aprovar := false;
  end if;
  if not new.ver then
    new.criar := false; new.editar := false; new.arquivar := false; new.aprovar := false;
  end if;
  return new;
end $$;
create trigger permissoes_regras before insert or update on public.permissoes
  for each row execute function app.tg_permissoes_regras();

create policy permissoes_ler on public.permissoes for select to dg_app using (app.usuario_id() is not null);
create policy permissoes_adm on public.permissoes for update to dg_app using (app.is_adm()) with check (app.is_adm());
grant select on public.permissoes to dg_app;
grant update (ver, criar, editar, arquivar, aprovar, escopo) on public.permissoes to dg_app;

-- usada pelas políticas RLS dos módulos
create function app.pode(p_modulo text, p_acao text default 'ver') returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when app.perfil() is null then false
    when app.perfil() = 'ADM' then true
    else coalesce((
      select case p_acao
               when 'ver' then p.ver when 'criar' then p.criar when 'editar' then p.editar
               when 'arquivar' then p.arquivar when 'aprovar' then p.aprovar else false end
        from permissoes p
       where p.perfil = app.perfil() and p.modulo = p_modulo and not p.arquivado), false)
  end
$$;

create table public.limites_aprovacao (
  id            uuid primary key default gen_random_uuid(),
  perfil        public.perfil_usuario not null,
  tipo          text not null check (tipo in ('desconto', 'preco_minimo', 'medicao', 'conta_pagar')),
  valor_limite  numeric(14, 2) check (valor_limite is null or valor_limite >= 0),
  criado_em     timestamptz not null default now(),
  criado_por    uuid,
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid,
  arquivado     boolean not null default false,
  unique (perfil, tipo)
);
comment on column public.limites_aprovacao.valor_limite is 'null = sem limite; 0 = não aprova';
select app.padronizar('public.limites_aprovacao');
create policy limites_ler on public.limites_aprovacao for select to dg_app using (app.usuario_id() is not null);
create policy limites_adm on public.limites_aprovacao for update to dg_app using (app.is_adm()) with check (app.is_adm());
grant select on public.limites_aprovacao to dg_app;
grant update (valor_limite) on public.limites_aprovacao to dg_app;

create table public.tipos_limite (
  tipo      text primary key,
  descricao text not null,
  unidade   text not null check (unidade in ('percentual', 'reais')),
  ordem     integer not null
);
grant select on public.tipos_limite to dg_app;

-- o perfil atual pode aprovar este valor?
create function app.pode_aprovar_valor(p_tipo text, p_valor numeric) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select case when app.perfil() = 'ADM' then true
    else coalesce((select l.valor_limite is null or p_valor <= l.valor_limite
                     from limites_aprovacao l where l.perfil = app.perfil() and l.tipo = p_tipo), false) end
$$;

-- ---------------------------------------------------------------------
-- Configurações
-- ---------------------------------------------------------------------
create table public.configuracoes (
  chave         text primary key,
  grupo         text not null,
  rotulo        text not null,
  descricao     text,
  tipo          text not null check (tipo in ('texto', 'texto_longo', 'numero', 'percentual', 'moeda', 'booleano', 'lista_numeros', 'email', 'url', 'segredo', 'opcao')),
  opcoes        text[],
  valor         jsonb,
  sensivel      boolean not null default false,
  ordem         integer not null default 0,
  id            uuid not null default gen_random_uuid() unique,
  criado_em     timestamptz not null default now(),
  criado_por    uuid,
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid,
  arquivado     boolean not null default false
);
select app.padronizar('public.configuracoes');
create policy config_ler on public.configuracoes for select to dg_app
  using (app.usuario_id() is not null and (not sensivel or app.is_adm()));
create policy config_adm on public.configuracoes for update to dg_app using (app.is_adm()) with check (app.is_adm());
grant select on public.configuracoes to dg_app;
grant update (valor) on public.configuracoes to dg_app;

-- segredos não aparecem na auditoria em texto
create or replace function app.limpar_sensiveis(j jsonb) returns jsonb language sql immutable as $$
  select case when (j ->> 'sensivel')::boolean and j ? 'valor'
              then (j - array['senha_hash', 'totp_secret', 'token_hash']) || jsonb_build_object('valor', '••••••')
              else j - array['senha_hash', 'totp_secret', 'token_hash'] end
$$;

create function app.config(p_chave text) returns jsonb language sql stable security definer
set search_path = public, pg_temp as $$ select valor from configuracoes where chave = p_chave $$;

create function app.config_num(p_chave text, p_padrao numeric) returns numeric language sql stable as
$$ select coalesce((app.config(p_chave) #>> '{}')::numeric, p_padrao) $$;

-- ---------------------------------------------------------------------
-- Feriados e dias úteis
-- ---------------------------------------------------------------------
create table public.feriados (
  id            uuid primary key default gen_random_uuid(),
  data          date not null,
  descricao     text not null,
  abrangencia   text not null default 'Nacional' check (abrangencia in ('Nacional', 'Estadual', 'Municipal', 'Ponto facultativo')),
  uf            char(2),
  cidade        text,
  criado_em     timestamptz not null default now(),
  criado_por    uuid,
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid,
  arquivado     boolean not null default false,
  unique (data, descricao)
);
select app.padronizar('public.feriados');
create policy feriados_ler on public.feriados for select to dg_app using (app.usuario_id() is not null);
create policy feriados_adm_ins on public.feriados for insert to dg_app with check (app.is_adm());
create policy feriados_adm_upd on public.feriados for update to dg_app using (app.is_adm()) with check (app.is_adm());
create policy feriados_adm_del on public.feriados for delete to dg_app using (app.is_adm());
grant select, insert, update, delete on public.feriados to dg_app;

create function app.dia_util(d date) returns boolean language sql stable security definer
set search_path = public, pg_temp as $$
  select extract(isodow from d) < 6
     and not exists (select 1 from feriados f where f.data = d and not f.arquivado
                       and f.abrangencia in ('Nacional', 'Ponto facultativo'))
$$;

-- dias úteis no intervalo [inicio, fim]
create function app.dias_uteis(p_inicio date, p_fim date) returns integer language sql stable as $$
  select count(*)::integer from generate_series(p_inicio, p_fim, interval '1 day') g(d) where app.dia_util(g.d::date)
$$;

-- data + n dias úteis
create function app.somar_dias_uteis(p_data date, p_n integer) returns date language plpgsql stable as $$
declare d date := p_data; i integer := 0;
begin
  if p_n <= 0 then return p_data; end if;
  while i < p_n loop
    d := d + 1;
    if app.dia_util(d) then i := i + 1; end if;
  end loop;
  return d;
end $$;

-- ---------------------------------------------------------------------
-- Códigos sequenciais por ano (CLI-0001, CT-2026-001 …)
-- ---------------------------------------------------------------------
create table public.numeracao (
  tipo          text primary key,
  descricao     text not null,
  prefixo       text not null,
  por_ano       boolean not null default true,
  digitos       integer not null check (digitos between 2 and 8),
  id            uuid not null default gen_random_uuid() unique,
  criado_em     timestamptz not null default now(),
  criado_por    uuid,
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid,
  arquivado     boolean not null default false
);
select app.padronizar('public.numeracao');
create policy numeracao_ler on public.numeracao for select to dg_app using (app.usuario_id() is not null);
create policy numeracao_adm on public.numeracao for update to dg_app using (app.is_adm()) with check (app.is_adm());
grant select on public.numeracao to dg_app;
grant update (prefixo, digitos) on public.numeracao to dg_app;

create table app.contadores (
  tipo   text not null,
  ano    integer not null,
  ultimo integer not null default 0,
  primary key (tipo, ano)
);

create function app.proximo_codigo(p_tipo text) returns text language plpgsql security definer
set search_path = public, pg_temp as $$
declare n numeracao; v_ano integer; v integer;
begin
  select * into n from numeracao where tipo = p_tipo;
  if not found then raise exception 'Numeração não configurada: %', p_tipo; end if;
  v_ano := case when n.por_ano then extract(year from now())::integer else 0 end;
  insert into app.contadores as c (tipo, ano, ultimo) values (p_tipo, v_ano, 1)
    on conflict (tipo, ano) do update set ultimo = c.ultimo + 1
    returning ultimo into v;
  return n.prefixo || '-' || case when n.por_ano then v_ano || '-' else '' end || lpad(v::text, n.digitos, '0');
end $$;
grant execute on function app.proximo_codigo(text) to dg_app;

-- ---------------------------------------------------------------------
-- Comentários e anexos (genéricos para qualquer registro)
-- ---------------------------------------------------------------------
-- o registro (tabela, id) é visível para o usuário atual? (executa sob RLS do chamador)
create function app.registro_visivel(p_tabela text, p_id uuid) returns boolean
language plpgsql stable as $$
declare ok boolean;
begin
  if p_tabela !~ '^[a-z_]+$' or not exists (
       select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relname = p_tabela and c.relrowsecurity) then
    return false;
  end if;
  execute format('select exists(select 1 from public.%I where id = $1)', p_tabela) into ok using p_id;
  return ok;
end $$;

create table public.comentarios (
  id            uuid primary key default gen_random_uuid(),
  tabela        text not null,
  registro_id   uuid not null,
  usuario_id    uuid not null default app.usuario_id() references public.usuarios (id),
  texto         text not null check (length(trim(texto)) > 0),
  mencoes       jsonb not null default '[]'::jsonb,
  criado_em     timestamptz not null default now(),
  criado_por    uuid,
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid,
  arquivado     boolean not null default false
);
create index comentarios_registro on public.comentarios (tabela, registro_id);
select app.padronizar('public.comentarios');
create policy comentarios_ler on public.comentarios for select to dg_app
  using (app.registro_visivel(tabela, registro_id));
create policy comentarios_criar on public.comentarios for insert to dg_app
  with check (usuario_id = app.usuario_id() and app.registro_visivel(tabela, registro_id));
create policy comentarios_editar on public.comentarios for update to dg_app
  using (usuario_id = app.usuario_id() or app.is_adm()) with check (usuario_id = app.usuario_id() or app.is_adm());
grant select, insert on public.comentarios to dg_app;
grant update (texto, arquivado) on public.comentarios to dg_app;

create table public.anexos (
  id            uuid primary key default gen_random_uuid(),
  tabela        text not null,
  registro_id   uuid not null,
  nome          text not null,
  tipo          text,
  tamanho       bigint not null check (tamanho >= 0),
  url           text not null,
  versao        integer not null default 1,
  sha256        text,
  texto_extraido text,
  criado_em     timestamptz not null default now(),
  criado_por    uuid,
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid,
  arquivado     boolean not null default false
);
create index anexos_registro on public.anexos (tabela, registro_id);
select app.padronizar('public.anexos');
create policy anexos_ler on public.anexos for select to dg_app
  using (app.registro_visivel(tabela, registro_id));
create policy anexos_criar on public.anexos for insert to dg_app
  with check (app.registro_visivel(tabela, registro_id));
create policy anexos_arquivar on public.anexos for update to dg_app
  using (criado_por = app.usuario_id() or app.is_adm()) with check (true);
create policy anexos_excluir on public.anexos for delete to dg_app using (app.is_adm());
grant select, insert, delete on public.anexos to dg_app;
grant update (arquivado) on public.anexos to dg_app;

-- próxima versão de um arquivo com o mesmo nome no mesmo registro
create function app.tg_anexo_versao() returns trigger language plpgsql security definer
set search_path = public, pg_temp as $$
begin
  select coalesce(max(versao), 0) + 1 into new.versao
    from anexos where tabela = new.tabela and registro_id = new.registro_id and nome = new.nome;
  return new;
end $$;
create trigger anexo_versao before insert on public.anexos for each row execute function app.tg_anexo_versao();

-- ---------------------------------------------------------------------
-- Auditoria: leitura
-- ---------------------------------------------------------------------
alter table public.log_auditoria enable row level security;
create policy log_adm on public.log_auditoria for select to dg_app using (app.is_adm());
grant select on public.log_auditoria to dg_app;

-- linha do tempo de um registro: a interna só responde ao ADM ou quando chamada por
-- app.linha_do_tempo, que antes confere (sob RLS do chamador) se o registro é visível
create function app.linha_do_tempo_interna(p_tabela text, p_id uuid)
returns table (id bigint, data_hora timestamptz, usuario text, acao text, descricao text,
               valor_antes jsonb, valor_depois jsonb)
language sql stable security definer set search_path = public, pg_temp as $$
  select l.id, l.data_hora, coalesce(u.nome, 'Sistema'), l.acao, l.descricao, l.valor_antes, l.valor_depois
    from log_auditoria l left join usuarios u on u.id = l.usuario_id
   where l.tabela = p_tabela and l.registro_id = p_id::text
     and (app.is_adm() or current_setting('app.tl_ok', true) = p_tabela || ':' || p_id)
   order by l.data_hora desc, l.id desc
   limit 500
$$;
create function app.linha_do_tempo(p_tabela text, p_id uuid)
returns table (id bigint, data_hora timestamptz, usuario text, acao text, descricao text,
               valor_antes jsonb, valor_depois jsonb)
language plpgsql volatile as $$
begin
  if not app.registro_visivel(p_tabela, p_id) then return; end if;
  perform set_config('app.tl_ok', p_tabela || ':' || p_id, true);
  return query select * from app.linha_do_tempo_interna(p_tabela, p_id);
  perform set_config('app.tl_ok', '', true);
end $$;

-- ---------------------------------------------------------------------
-- Funções de autenticação (SECURITY DEFINER; únicas portas para auth.*)
-- ---------------------------------------------------------------------
create function auth.hash_token(p text) returns bytea language sql immutable as
$$ select digest(p, 'sha256') $$;

create function auth.validar_politica_senha(p text) returns void language plpgsql as $$
begin
  if p is null or length(p) < 8 or p !~ '[A-Za-z]' or p !~ '[0-9]' then
    raise exception 'A senha precisa ter ao menos 8 caracteres, com letras e números'
      using errcode = '22023';
  end if;
end $$;

-- ADM sempre exige 2 fatores
create function auth.exige_mfa(u public.usuarios) returns boolean language sql stable as
$$ select u.perfil = 'ADM' or u.dois_fatores $$;

create function auth.login(p_email text, p_senha text, p_ip inet, p_ua text)
returns table (status text, token text, nome text, perfil public.perfil_usuario, bloqueado_ate timestamptz)
language plpgsql security definer set search_path = public, auth, pg_temp as $$
#variable_conflict use_column
declare
  u usuarios;
  v_token text;
  v_max integer := app.config_num('seguranca.tentativas_max', 5);
  v_bloq integer := app.config_num('seguranca.bloqueio_minutos', 15);
  v_horas integer := app.config_num('seguranca.sessao_horas', 10);
  v_ok boolean;
begin
  perform set_config('app.ip', coalesce(p_ip::text, ''), true);
  select * into u from usuarios where email = p_email::citext and not arquivado;
  if not found then
    perform crypt(coalesce(p_senha, ''), gen_salt('bf', 10)); -- tempo constante
    perform app.registrar_evento('usuarios', null, 'login_falha', 'E-mail não cadastrado', jsonb_build_object('email', p_email));
    return query select 'invalido', null::text, null::text, null::public.perfil_usuario, null::timestamptz; return;
  end if;
  if u.bloqueado_ate is not null and u.bloqueado_ate > now() then
    return query select 'bloqueado', null::text, null::text, null::public.perfil_usuario, u.bloqueado_ate; return;
  end if;
  v_ok := u.senha_hash is not null and crypt(coalesce(p_senha, ''), u.senha_hash) = u.senha_hash;
  if not v_ok then
    update usuarios set tentativas_falhas = tentativas_falhas + 1,
           bloqueado_ate = case when tentativas_falhas + 1 >= v_max then now() + make_interval(mins => v_bloq) end
     where id = u.id returning * into u;
    perform app.registrar_evento('usuarios', u.id::text, 'login_falha',
      case when u.bloqueado_ate is not null then 'Senha incorreta — acesso bloqueado' else 'Senha incorreta' end, null, u.id);
    if u.bloqueado_ate is not null then
      return query select 'bloqueado', null::text, null::text, null::public.perfil_usuario, u.bloqueado_ate; return;
    end if;
    return query select 'invalido', null::text, null::text, null::public.perfil_usuario, null::timestamptz; return;
  end if;
  if not u.ativo then
    return query select 'inativo', null::text, null::text, null::public.perfil_usuario, null::timestamptz; return;
  end if;
  update usuarios set tentativas_falhas = 0, bloqueado_ate = null where id = u.id and (tentativas_falhas > 0 or bloqueado_ate is not null);
  v_token := encode(gen_random_bytes(32), 'hex');
  insert into auth.sessoes (usuario_id, token_hash, expira_em, ip, user_agent, mfa_ok)
  values (u.id, auth.hash_token(v_token), now() + make_interval(hours => v_horas), p_ip, left(p_ua, 300), not auth.exige_mfa(u));
  if auth.exige_mfa(u) then
    return query select case when u.totp_secret is null then 'mfa_cadastro' else 'mfa' end,
                        v_token, u.nome, u.perfil, null::timestamptz;
    return;
  end if;
  update usuarios set ultimo_acesso = now() where id = u.id;
  perform app.registrar_evento('usuarios', u.id::text, 'login', 'Acesso ao sistema', null, u.id);
  return query select 'ok', v_token, u.nome, u.perfil, null::timestamptz;
end $$;

-- dados para a etapa de 2 fatores (sessão aberta mas ainda sem MFA)
create function auth.mfa_dados(p_token text)
returns table (usuario_id uuid, email text, nome text, totp_secret text, totp_ultimo_passo bigint, secret_pendente text)
language sql security definer set search_path = public, auth, pg_temp as $$
  select u.id, u.email::text, u.nome, u.totp_secret, u.totp_ultimo_passo, s.mfa_secret_pendente
    from auth.sessoes s join usuarios u on u.id = s.usuario_id
   where s.token_hash = auth.hash_token(p_token) and s.revogada_em is null and s.expira_em > now()
     and not s.mfa_ok and u.ativo and not u.arquivado
     and s.criada_em > now() - interval '15 minutes'
$$;

create function auth.mfa_guardar_pendente(p_token text, p_secret text) returns boolean
language sql security definer set search_path = public, auth, pg_temp as $$
  update auth.sessoes set mfa_secret_pendente = p_secret
   where token_hash = auth.hash_token(p_token) and not mfa_ok and revogada_em is null and expira_em > now()
  returning true
$$;

-- confirma o código (verificado pelo servidor) e libera a sessão
create function auth.mfa_confirmar(p_token text, p_passo bigint, p_cadastro boolean) returns boolean
language plpgsql security definer set search_path = public, auth, pg_temp as $$
#variable_conflict use_column
declare s auth.sessoes; u usuarios;
begin
  select * into s from auth.sessoes where token_hash = auth.hash_token(p_token)
     and not mfa_ok and revogada_em is null and expira_em > now();
  if not found then return false; end if;
  select * into u from usuarios where id = s.usuario_id;
  if u.totp_ultimo_passo is not null and p_passo <= u.totp_ultimo_passo then return false; end if; -- código já usado
  perform set_config('app.usuario_id', u.id::text, true);
  perform set_config('app.ip', coalesce(s.ip::text, ''), true);
  if p_cadastro then
    if s.mfa_secret_pendente is null then return false; end if;
    update usuarios set totp_secret = s.mfa_secret_pendente, dois_fatores = true where id = u.id;
    perform app.registrar_evento('usuarios', u.id::text, '2fa_ativado', 'Autenticação em dois fatores ativada');
  end if;
  update usuarios set totp_ultimo_passo = p_passo, ultimo_acesso = now() where id = u.id;
  update auth.sessoes set mfa_ok = true, mfa_secret_pendente = null where id = s.id;
  perform app.registrar_evento('usuarios', u.id::text, 'login', 'Acesso ao sistema (2 fatores)');
  return true;
end $$;

-- valida a sessão e define o contexto da transação (chamada no início de toda requisição)
create function auth.contexto(p_token text, p_ip inet)
returns table (id uuid, nome text, email text, perfil public.perfil_usuario, deve_trocar_senha boolean,
               termo_pendente boolean, dois_fatores boolean, preferencias jsonb, meta_diaria_paginas integer)
language plpgsql security definer set search_path = public, auth, pg_temp as $$
#variable_conflict use_column
declare s auth.sessoes; u usuarios; v_inat integer := app.config_num('seguranca.inatividade_minutos', 60);
begin
  select * into s from auth.sessoes where token_hash = auth.hash_token(p_token);
  if not found or s.revogada_em is not null or s.expira_em <= now() or not s.mfa_ok
     or s.ultimo_uso < now() - make_interval(mins => v_inat) then
    raise exception 'Sessão expirada' using errcode = '28000';
  end if;
  select * into u from usuarios where usuarios.id = s.usuario_id;
  if not u.ativo or u.arquivado then
    update auth.sessoes set revogada_em = now() where auth.sessoes.id = s.id;
    raise exception 'Usuário inativo' using errcode = '28000';
  end if;
  if s.ultimo_uso < now() - interval '1 minute' then
    update auth.sessoes set ultimo_uso = now() where auth.sessoes.id = s.id;
  end if;
  perform set_config('app.usuario_id', u.id::text, true);
  perform set_config('app.perfil', u.perfil::text, true);
  perform set_config('app.ip', coalesce(p_ip::text, ''), true);
  return query select u.id, u.nome, u.email::text, u.perfil, u.deve_trocar_senha,
    coalesce(u.termo_versao_aceita, '') <> coalesce(app.config('lgpd.termo_versao') #>> '{}', ''),
    u.dois_fatores,
    coalesce((select jsonb_object_agg(p.chave, p.valor) from preferencias_usuario p where p.usuario_id = u.id), '{}'::jsonb),
    u.meta_diaria_paginas;
end $$;

create function auth.logout(p_token text) returns void language plpgsql security definer
set search_path = public, auth, pg_temp as $$
declare s auth.sessoes;
begin
  update auth.sessoes set revogada_em = now() where token_hash = auth.hash_token(p_token) and revogada_em is null
  returning * into s;
  if found then
    perform app.registrar_evento('usuarios', s.usuario_id::text, 'logout', 'Saída do sistema', null, s.usuario_id);
  end if;
end $$;

-- troca a própria senha (usa o contexto da requisição)
create function app.trocar_minha_senha(p_atual text, p_nova text) returns void language plpgsql security definer
set search_path = public, auth, pg_temp as $$
declare u usuarios;
begin
  select * into u from usuarios where id = app.usuario_id();
  if not found then raise exception 'Sessão inválida' using errcode = '28000'; end if;
  if u.senha_hash is null or crypt(coalesce(p_atual, ''), u.senha_hash) <> u.senha_hash then
    raise exception 'Senha atual incorreta' using errcode = '22023';
  end if;
  perform auth.validar_politica_senha(p_nova);
  if crypt(p_nova, u.senha_hash) = u.senha_hash then
    raise exception 'A nova senha precisa ser diferente da atual' using errcode = '22023';
  end if;
  update usuarios set senha_hash = crypt(p_nova, gen_salt('bf', 10)), deve_trocar_senha = false, senha_alterada_em = now()
   where id = u.id;
  perform app.registrar_evento('usuarios', u.id::text, 'senha_alterada', 'Senha alterada pelo próprio usuário');
end $$;

create function app.aceitar_termo() returns void language plpgsql security definer
set search_path = public, pg_temp as $$
declare v text := app.config('lgpd.termo_versao') #>> '{}';
begin
  update usuarios set termo_versao_aceita = v, termo_aceito_em = now() where id = app.usuario_id();
  perform app.registrar_evento('usuarios', app.usuario_id()::text, 'termo_aceito', 'Termo de confidencialidade aceito (versão ' || v || ')');
end $$;

-- preferências de tela (tema, colunas, filtros salvos): fora da auditoria
create table public.preferencias_usuario (
  usuario_id    uuid not null references public.usuarios (id) on delete cascade default app.usuario_id(),
  chave         text not null,
  valor         jsonb not null,
  atualizado_em timestamptz not null default now(),
  primary key (usuario_id, chave)
);
alter table public.preferencias_usuario enable row level security;
create policy preferencias_proprias on public.preferencias_usuario for all to dg_app
  using (usuario_id = app.usuario_id()) with check (usuario_id = app.usuario_id());
grant select, insert, update, delete on public.preferencias_usuario to dg_app;

-- ADM: gera link de convite ou de redefinição de senha
create function app.gerar_token_usuario(p_usuario uuid, p_tipo text) returns text language plpgsql security definer
set search_path = public, auth, pg_temp as $$
declare v text; v_horas integer;
begin
  if not app.is_adm() then raise exception 'Apenas o ADM pode fazer isto' using errcode = '42501'; end if;
  if p_tipo not in ('convite', 'redefinicao') then raise exception 'Tipo inválido'; end if;
  v_horas := case p_tipo when 'convite' then 72 else 24 end;
  update auth.tokens set usado_em = now() where usuario_id = p_usuario and usado_em is null;
  v := encode(gen_random_bytes(24), 'hex');
  insert into auth.tokens (usuario_id, tipo, token_hash, criado_por, expira_em)
  values (p_usuario, p_tipo, auth.hash_token(v), app.usuario_id(), now() + make_interval(hours => v_horas));
  perform app.registrar_evento('usuarios', p_usuario::text, p_tipo,
    case p_tipo when 'convite' then 'Convite de acesso gerado' else 'Link de redefinição de senha gerado' end);
  return v;
end $$;

create function auth.consultar_token(p_token text) returns table (tipo text, nome text, email text)
language sql security definer set search_path = public, auth, pg_temp as $$
  select t.tipo, u.nome, u.email::text from auth.tokens t join usuarios u on u.id = t.usuario_id
   where t.token_hash = auth.hash_token(p_token) and t.usado_em is null and t.expira_em > now()
     and u.ativo and not u.arquivado
$$;

create function auth.usar_token(p_token text, p_nova text, p_ip inet) returns boolean language plpgsql security definer
set search_path = public, auth, pg_temp as $$
#variable_conflict use_column
declare t auth.tokens;
begin
  select * into t from auth.tokens where token_hash = auth.hash_token(p_token) and usado_em is null and expira_em > now();
  if not found then return false; end if;
  perform auth.validar_politica_senha(p_nova);
  perform set_config('app.usuario_id', t.usuario_id::text, true);
  perform set_config('app.ip', coalesce(p_ip::text, ''), true);
  update auth.tokens set usado_em = now() where id = t.id;
  update usuarios set senha_hash = crypt(p_nova, gen_salt('bf', 10)), deve_trocar_senha = false,
         senha_alterada_em = now(), tentativas_falhas = 0, bloqueado_ate = null
   where id = t.usuario_id;
  update auth.sessoes set revogada_em = now() where usuario_id = t.usuario_id and revogada_em is null;
  perform app.registrar_evento('usuarios', t.usuario_id::text, 'senha_definida',
    case t.tipo when 'convite' then 'Senha definida pelo convite' else 'Senha redefinida pelo link' end);
  return true;
end $$;

-- ADM: desliga o 2 fatores de um usuário (ele cadastra de novo no próximo acesso, se for ADM)
create function app.resetar_2fa(p_usuario uuid) returns void language plpgsql security definer
set search_path = public, auth, pg_temp as $$
begin
  if not app.is_adm() then raise exception 'Apenas o ADM pode fazer isto' using errcode = '42501'; end if;
  update usuarios set totp_secret = null, totp_ultimo_passo = null, dois_fatores = false where id = p_usuario;
  update auth.sessoes set revogada_em = now() where usuario_id = p_usuario and revogada_em is null;
  perform app.registrar_evento('usuarios', p_usuario::text, '2fa_resetado', 'Dois fatores redefinidos pelo ADM');
end $$;

-- o próprio usuário liga o 2 fatores (o ADM já é obrigado)
create function app.solicitar_2fa() returns void language plpgsql security definer
set search_path = public, auth, pg_temp as $$
begin
  update usuarios set dois_fatores = true where id = app.usuario_id() and totp_secret is not null;
end $$;

-- sessões de um usuário (ADM vê todas; o usuário vê as suas)
create function app.sessoes_usuario(p_usuario uuid)
returns table (id uuid, criada_em timestamptz, ultimo_uso timestamptz, expira_em timestamptz, ip inet,
               user_agent text, ativa boolean)
language sql stable security definer set search_path = public, auth, pg_temp as $$
  select s.id, s.criada_em, s.ultimo_uso, s.expira_em, s.ip, s.user_agent,
         s.revogada_em is null and s.expira_em > now() and s.mfa_ok
           and s.ultimo_uso > now() - make_interval(mins => app.config_num('seguranca.inatividade_minutos', 60)::int)
    from auth.sessoes s
   where s.usuario_id = p_usuario and (app.is_adm() or p_usuario = app.usuario_id())
   order by s.criada_em desc limit 50
$$;

create function app.encerrar_sessoes(p_usuario uuid) returns integer language plpgsql security definer
set search_path = public, auth, pg_temp as $$
declare n integer;
begin
  if not (app.is_adm() or p_usuario = app.usuario_id()) then raise exception 'Sem permissão' using errcode = '42501'; end if;
  update auth.sessoes set revogada_em = now() where usuario_id = p_usuario and revogada_em is null;
  get diagnostics n = row_count;
  perform app.registrar_evento('usuarios', p_usuario::text, 'sessoes_encerradas', n || ' sessão(ões) encerrada(s)');
  return n;
end $$;

-- ADM: desbloqueia após tentativas
create function app.desbloquear_usuario(p_usuario uuid) returns void language plpgsql security definer
set search_path = public, pg_temp as $$
begin
  if not app.is_adm() then raise exception 'Apenas o ADM pode fazer isto' using errcode = '42501'; end if;
  update usuarios set tentativas_falhas = 0, bloqueado_ate = null where id = p_usuario;
end $$;

-- ---------------------------------------------------------------------
-- Permissões de execução
-- ---------------------------------------------------------------------
revoke execute on all functions in schema app from public;
revoke execute on all functions in schema auth from public;
grant execute on all functions in schema app to dg_app;
grant usage on schema auth to dg_app;
grant execute on function auth.login(text, text, inet, text), auth.mfa_dados(text), auth.mfa_guardar_pendente(text, text),
  auth.mfa_confirmar(text, bigint, boolean), auth.contexto(text, inet), auth.logout(text),
  auth.consultar_token(text), auth.usar_token(text, text, inet) to dg_app;
alter default privileges in schema app grant execute on functions to dg_app;
