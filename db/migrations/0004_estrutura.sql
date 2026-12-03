-- =====================================================================
-- 0004: estrutura completa do dicionário de dados (A.6)
-- Cada tabela nasce com colunas padrão, carimbo, auditoria, RLS por módulo.
-- =====================================================================

-- tabela -> módulo (usado por RLS, arquivamento e pelo motor de cadastros)
create table app.tabela_modulo (tabela text primary key, modulo text not null references public.modulos (codigo));

create function app.tabela(p_nome text, p_defs text) returns void language plpgsql as $$
begin
  execute format('create table public.%I (id uuid primary key default gen_random_uuid(), %s,
    criado_em timestamptz not null default now(), criado_por uuid references public.usuarios (id),
    atualizado_em timestamptz not null default now(), atualizado_por uuid references public.usuarios (id),
    arquivado boolean not null default false)', p_nome, p_defs);
  perform app.padronizar(format('public.%I', p_nome)::regclass);
  execute format('grant select, insert, update, delete on public.%I to dg_app', p_nome);
end $$;

-- políticas padrão: ver/criar/editar pela matriz de permissões; exclusão definitiva só ADM
create function app.rls_modulo(p_tab text, p_mod text) returns void language plpgsql as $$
begin
  insert into app.tabela_modulo values (p_tab, p_mod) on conflict (tabela) do update set modulo = excluded.modulo;
  execute format('create policy ver on public.%I for select to dg_app using (app.pode(%L, ''ver''))', p_tab, p_mod);
  execute format('create policy criar on public.%I for insert to dg_app with check (app.pode(%L, ''criar''))', p_tab, p_mod);
  execute format('create policy editar on public.%I for update to dg_app using (app.pode(%L, ''editar'') or app.pode(%L, ''arquivar'')) with check (true)', p_tab, p_mod, p_mod);
  execute format('create policy excluir on public.%I for delete to dg_app using (app.is_adm())', p_tab);
end $$;

-- arquivar exige a permissão "arquivar" do módulo
create or replace function app.tg_carimbo() returns trigger language plpgsql as $$
declare v_mod text;
begin
  if tg_op = 'INSERT' then
    new.criado_em := now();
    new.criado_por := coalesce(new.criado_por, app.usuario_id());
  else
    new.criado_em := old.criado_em;
    new.criado_por := old.criado_por;
    if new.arquivado is distinct from old.arquivado and app.usuario_id() is not null then
      select modulo into v_mod from app.tabela_modulo where tabela = tg_table_name;
      if v_mod is not null and not app.pode(v_mod, 'arquivar') then
        raise exception 'Seu perfil não pode arquivar neste módulo' using errcode = '42501';
      end if;
    end if;
  end if;
  new.atualizado_em := now();
  new.atualizado_por := app.usuario_id();
  new.arquivado := coalesce(new.arquivado, false);
  return new;
end $$;

-- código sequencial automático (TG_ARGV[0] = tipo da numeração)
create function app.tg_codigo() returns trigger language plpgsql as $$
begin
  if new.codigo is null or new.codigo = '' then new.codigo := app.proximo_codigo(tg_argv[0]); end if;
  return new;
end $$;

create function app.so_digitos(t text) returns text language sql immutable as $$ select regexp_replace(coalesce(t, ''), '\D', '', 'g') $$;

-- =============================================================== COMERCIAL
select app.tabela('clientes', $$
  codigo text unique,
  tipo_pessoa text not null default 'PJ' check (tipo_pessoa in ('PJ', 'PF')),
  cnpj_cpf text not null,
  razao_social text not null check (length(trim(razao_social)) >= 2),
  nome_fantasia text,
  inscricao_estadual text,
  inscricao_municipal text,
  tipo text not null check (tipo in ('Órgão público', 'Empresa privada')),
  esfera text check (esfera in ('Municipal', 'Estadual', 'Federal')),
  poder text check (poder in ('Executivo', 'Legislativo', 'Judiciário', 'Autarquia')),
  porte text,
  cep text, logradouro text, numero text, complemento text, bairro text,
  cidade text not null, uf char(2) not null,
  telefone text, email text,
  responsavel_id uuid references public.usuarios (id),
  origem text check (origem in ('Licitação', 'Indicação', 'Prospecção', 'Site')),
  observacoes text,
  status text not null default 'Prospect' check (status in ('Prospect', 'Ativo', 'Inativo')),
  historico_importado boolean not null default false
$$);
create unique index clientes_cnpj on public.clientes (app.so_digitos(cnpj_cpf)) where not arquivado;
create trigger codigo before insert on public.clientes for each row execute function app.tg_codigo('cliente');
select app.rls_modulo('clientes', 'clientes');

select app.tabela('contatos', $$
  cliente_id uuid not null references public.clientes (id) on delete cascade,
  nome text not null, cargo text, setor text, email text, telefone text, whatsapp text,
  papel text not null default 'Outro' check (papel in ('Gestor do contrato', 'Fiscal', 'Financeiro', 'Outro')),
  principal boolean not null default false
$$);
create index on public.contatos (cliente_id);
select app.rls_modulo('contatos', 'clientes');

select app.tabela('interacoes', $$
  cliente_id uuid not null references public.clientes (id) on delete cascade,
  contato_id uuid references public.contatos (id),
  tipo text not null check (tipo in ('Ligação', 'E-mail', 'Reunião', 'Visita', 'WhatsApp')),
  data_hora timestamptz not null default now(),
  resumo text not null,
  proximo_passo text,
  data_proximo_passo date,
  usuario_id uuid not null default app.usuario_id() references public.usuarios (id)
$$);
create index on public.interacoes (cliente_id, data_hora desc);
select app.rls_modulo('interacoes', 'clientes');
-- Suporte registra interação (A.4: "ver + registrar interação")
drop policy criar on public.interacoes;
create policy criar on public.interacoes for insert to dg_app with check (app.pode('clientes', 'ver'));

select app.tabela('oportunidades', $$
  cliente_id uuid not null references public.clientes (id),
  titulo text not null,
  etapa_funil text not null default 'Prospecção' check (etapa_funil in ('Prospecção', 'Qualificação', 'Proposta/Licitação', 'Negociação', 'Ganho', 'Perdido')),
  valor_estimado numeric(14, 2) check (valor_estimado >= 0),
  paginas_estimadas bigint check (paginas_estimadas >= 0),
  responsavel_id uuid references public.usuarios (id),
  proximo_passo text, data_proximo_passo date,
  motivo_perda text check (motivo_perda in ('Preço', 'Prazo', 'Documentação', 'Concorrente', 'Desistência', 'Outro')),
  ordem integer not null default 0
$$);
select app.rls_modulo('oportunidades', 'funil');

-- =============================================================== LICITAÇÕES
select app.tabela('fontes_licitacao', $$
  nome text not null, tipo text not null check (tipo in ('api', 'rss', 'pagina')), url text not null,
  ativa boolean not null default true, ultima_busca timestamptz, ultimo_resultado text
$$);
select app.rls_modulo('fontes_licitacao', 'licitacoes');

select app.tabela('palavras_chave', $$
  termo text not null, peso integer not null default 10 check (peso between -100 and 100),
  negativa boolean not null default false, grupo text
$$);
select app.rls_modulo('palavras_chave', 'licitacoes');

select app.tabela('concorrentes', $$ cnpj text, razao_social text not null, observacoes text $$);
select app.rls_modulo('concorrentes', 'licitacoes');

select app.tabela('licitacoes', $$
  codigo text unique,
  fonte_id uuid references public.fontes_licitacao (id),
  id_externo text,
  orgao_cliente_id uuid references public.clientes (id),
  orgao_nome text,
  numero_edital text, numero_processo text,
  modalidade text not null default 'Pregão eletrônico',
  criterio text, portal text, link text, uasg text,
  objeto text not null,
  valor_estimado numeric(14, 2), paginas_estimadas bigint,
  preco_pagina_implicito numeric(12, 4) generated always as (case when paginas_estimadas > 0 then valor_estimado / paginas_estimadas end) stored,
  prazo_execucao text, local_execucao text,
  uf char(2), cidade text,
  data_publicacao date, limite_esclarecimento timestamptz, limite_impugnacao timestamptz,
  data_abertura timestamptz, visita_tecnica timestamptz, prazo_recurso timestamptz,
  exigencias jsonb not null default '{}'::jsonb,
  nota_aderencia integer check (nota_aderencia between 0 and 100),
  status text not null default 'Encontrada' check (status in ('Encontrada', 'Em análise', 'Participar', 'Talvez', 'Descartada', 'Em preparação',
    'Proposta enviada', 'Em sessão', 'Habilitação', 'Vencedora', 'Perdida', 'Desclassificada', 'Deserta', 'Fracassada', 'Revogada', 'Homologada', 'Contrato criado')),
  responsavel_id uuid references public.usuarios (id),
  preco_ideal numeric(12, 4), preco_minimo numeric(12, 4),
  preco_minimo_aprovado_por uuid references public.usuarios (id), preco_minimo_aprovado_em timestamptz,
  resultado text, vencedor text, valor_vencedor numeric(14, 2), motivo_perda text
$$);
create unique index licitacoes_externo on public.licitacoes (fonte_id, id_externo) where id_externo is not null;
create trigger codigo before insert on public.licitacoes for each row execute function app.tg_codigo('licitacao');
select app.rls_modulo('licitacoes', 'licitacoes');

select app.tabela('analises_edital', $$
  licitacao_id uuid not null references public.licitacoes (id) on delete cascade,
  resumo text, exigencias jsonb, riscos jsonb, criterios_nota jsonb, origem text default 'regras'
$$);
select app.rls_modulo('analises_edital', 'licitacoes');

select app.tabela('checklist_licitacao', $$
  licitacao_id uuid not null references public.licitacoes (id) on delete cascade,
  item text not null, prazo date, responsavel_id uuid references public.usuarios (id),
  status text not null default 'Pendente' check (status in ('Pendente', 'Em andamento', 'Concluído', 'Não se aplica')),
  anexo_id uuid references public.anexos (id), ordem integer not null default 0
$$);
select app.rls_modulo('checklist_licitacao', 'licitacoes');

select app.tabela('lances', $$
  licitacao_id uuid not null references public.licitacoes (id) on delete cascade,
  nosso boolean not null default true, concorrente_id uuid references public.concorrentes (id),
  valor numeric(14, 2) not null check (valor > 0), data_hora timestamptz not null default now()
$$);
select app.rls_modulo('lances', 'licitacoes');

select app.tabela('atas_registro_preco', $$
  licitacao_id uuid references public.licitacoes (id), numero text, vigencia_fim date,
  quantidade_registrada bigint, saldo bigint, adesoes jsonb not null default '[]'::jsonb
$$);
select app.rls_modulo('atas_registro_preco', 'licitacoes');

select app.tabela('certidoes', $$
  tipo text not null, orgao_emissor text, numero text, emissao date, validade date not null, anexo_id uuid references public.anexos (id)
$$);
select app.rls_modulo('certidoes', 'licitacoes');

-- =============================================================== PROPOSTAS
select app.tabela('modelos_relatorio', $$
  nome text not null, categoria text not null, conteudo text not null default '',
  variaveis jsonb not null default '[]'::jsonb, versao integer not null default 1, chave text unique
$$);
select app.rls_modulo('modelos_relatorio', 'relatorios');

select app.tabela('propostas', $$
  codigo text unique,
  cliente_id uuid not null references public.clientes (id),
  contato_id uuid references public.contatos (id),
  oportunidade_id uuid references public.oportunidades (id),
  licitacao_id uuid references public.licitacoes (id),
  data date not null default current_date,
  validade date not null,
  valor_total numeric(14, 2) not null default 0,
  status text not null default 'Rascunho' check (status in ('Rascunho', 'Aguardando aprovação', 'Enviada', 'Aprovada', 'Recusada', 'Expirada')),
  modelo_id uuid references public.modelos_relatorio (id),
  condicoes_pagamento text, prazo_execucao text, observacoes text,
  desconto_aprovado_por uuid references public.usuarios (id),
  renovacao_contrato_id uuid,
  responsavel_id uuid references public.usuarios (id) default app.usuario_id()
$$);
create trigger codigo before insert on public.propostas for each row execute function app.tg_codigo('proposta');
select app.rls_modulo('propostas', 'propostas');

select app.tabela('itens_proposta', $$
  proposta_id uuid not null references public.propostas (id) on delete cascade,
  servico text not null, unidade text not null default 'página',
  quantidade numeric(14, 2) not null check (quantidade > 0),
  valor_unitario numeric(14, 4) not null check (valor_unitario >= 0),
  desconto numeric(5, 2) not null default 0 check (desconto between 0 and 100),
  total numeric(14, 2) generated always as (round(quantidade * valor_unitario * (1 - desconto / 100), 2)) stored
$$);
select app.rls_modulo('itens_proposta', 'propostas');

select app.tabela('simulacoes', $$
  entrada jsonb not null, resultado jsonb not null,
  proposta_id uuid references public.propostas (id), licitacao_id uuid references public.licitacoes (id)
$$);
select app.rls_modulo('simulacoes', 'propostas');

-- =============================================================== FINANCEIRO (cadastros usados por contratos)
select app.tabela('centros_custo', $$ nome text not null, contrato_id uuid $$);
select app.rls_modulo('centros_custo', 'pagar');
drop policy ver on public.centros_custo;
create policy ver on public.centros_custo for select to dg_app using (app.pode('pagar', 'ver') or app.pode('contratos', 'ver'));
drop policy criar on public.centros_custo;
create policy criar on public.centros_custo for insert to dg_app with check (app.pode('pagar', 'criar') or app.pode('contratos', 'criar'));

-- =============================================================== CONTRATOS
select app.tabela('contratos', $$
  codigo text unique,
  numero text not null,
  numero_processo text,
  licitacao_id uuid references public.licitacoes (id),
  proposta_id uuid references public.propostas (id),
  modalidade text not null check (modalidade in ('Pregão eletrônico', 'Pregão presencial', 'Dispensa', 'Inexigibilidade', 'Ata de registro de preços', 'Privado')),
  cliente_id uuid not null references public.clientes (id),
  objeto text not null,
  data_assinatura date not null, inicio date not null, fim date not null,
  prorrogavel boolean not null default true, limite_prorrogacao date,
  paginas_contratadas bigint not null check (paginas_contratadas > 0),
  valor_pagina numeric(12, 4) not null check (valor_pagina >= 0),
  valor_total numeric(14, 2) not null check (valor_total >= 0),
  permite_excedente boolean not null default false,
  valor_pagina_excedente numeric(12, 4),
  limite_excedente_pct numeric(5, 2) default 25,
  tipo_cobranca text not null default 'Medição' check (tipo_cobranca in ('Medição', 'Mensal fixo', 'Misto')),
  gatilho_tipo text not null default 'Medição mensal' check (gatilho_tipo in ('Medição mensal', 'A cada N páginas', 'Por entrega aceita', 'Parcela fixa')),
  gatilho_parametro numeric(14, 2),
  dia_vencimento integer check (dia_vencimento between 1 and 31),
  prazo_pagamento_dias integer not null default 30,
  exige_aceite_fiscal boolean not null default true,
  indice_reajuste text not null default 'IPCA' check (indice_reajuste in ('IPCA', 'IGP-M', 'INPC', 'Nenhum')),
  data_base_reajuste date, indice_acumulado_pct numeric(7, 4) not null default 0,
  codigo_servico_municipal text,
  aliquota_iss numeric(5, 2) not null default 5,
  retencoes jsonb not null default '{}'::jsonb,
  gestor_contato_id uuid references public.contatos (id),
  fiscal_contato_id uuid references public.contatos (id),
  responsavel_id uuid references public.usuarios (id),
  multas text, garantia_pct numeric(5, 2), garantia_validade date,
  local_execucao text check (local_execucao in ('Sede do cliente', 'DigitalGov')),
  meta_diaria bigint,
  paginas_anteriores_crm bigint not null default 0 check (paginas_anteriores_crm >= 0),
  data_corte date,
  valor_ja_faturado numeric(14, 2) not null default 0,
  valor_ja_recebido numeric(14, 2) not null default 0,
  status text not null default 'Rascunho' check (status in ('Rascunho', 'Ativo', 'Suspenso', 'Em renovação', 'Renovado', 'Encerrado', 'Cancelado')),
  motivo_status text,
  contrato_anterior_id uuid references public.contratos (id),
  centro_custo_id uuid references public.centros_custo (id),
  resumo_ia text,
  historico_importado boolean not null default false,
  check (fim >= inicio)
$$);
create trigger codigo before insert on public.contratos for each row execute function app.tg_codigo('contrato');
select app.rls_modulo('contratos', 'contratos');
alter table public.centros_custo add foreign key (contrato_id) references public.contratos (id);
alter table public.propostas add foreign key (renovacao_contrato_id) references public.contratos (id);

select app.tabela('itens_contrato', $$
  contrato_id uuid not null references public.contratos (id) on delete cascade,
  servico text not null, unidade text not null default 'unidade',
  quantidade numeric(14, 2) not null check (quantidade >= 0), valor_unitario numeric(14, 4) not null check (valor_unitario >= 0)
$$);
select app.rls_modulo('itens_contrato', 'contratos');

select app.tabela('aditivos', $$
  contrato_id uuid not null references public.contratos (id) on delete cascade,
  numero text not null,
  tipo text not null check (tipo in ('Prazo', 'Quantidade', 'Valor', 'Reajuste', 'Supressão')),
  data date not null, nova_data_fim date, paginas_delta bigint not null default 0,
  novo_valor_pagina numeric(12, 4), valor numeric(14, 2), justificativa text, anexo_id uuid references public.anexos (id)
$$);
select app.rls_modulo('aditivos', 'contratos');

select app.tabela('empenhos', $$
  contrato_id uuid not null references public.contratos (id) on delete cascade,
  numero text not null, data date not null, valor numeric(14, 2) not null check (valor > 0),
  dotacao text, tipo text not null default 'Estimativo' check (tipo in ('Ordinário', 'Estimativo', 'Global')),
  valor_utilizado numeric(14, 2) not null default 0, anexo_id uuid references public.anexos (id)
$$);
select app.rls_modulo('empenhos', 'contratos');

select app.tabela('renovacoes', $$
  contrato_id uuid not null references public.contratos (id),
  motivo text not null check (motivo in ('Saldo esgotado', 'Vigência')),
  data_gatilho date not null default current_date,
  proposta_id uuid references public.propostas (id),
  status text not null default 'Pendente' check (status in ('Pendente', 'Proposta enviada', 'Aprovada', 'Recusada', 'Nova licitação')),
  responsavel_id uuid references public.usuarios (id),
  sugestao jsonb not null default '{}'::jsonb,
  resultado_contrato_id uuid references public.contratos (id)
$$);
select app.rls_modulo('renovacoes', 'renovacoes');

select app.tabela('extracoes_documento', $$
  anexo_id uuid references public.anexos (id), tipo_documento text not null,
  campos_extraidos jsonb not null default '{}'::jsonb, confianca jsonb not null default '{}'::jsonb,
  revisado_por uuid references public.usuarios (id), erro text
$$);
select app.rls_modulo('extracoes_documento', 'contratos');

select app.tabela('atestados', $$
  cliente_id uuid references public.clientes (id), contrato_id uuid references public.contratos (id),
  objeto text not null, paginas_atestadas bigint, periodo_inicio date, periodo_fim date,
  status text not null default 'Emitido' check (status in ('Gerado', 'Enviado para assinatura', 'Emitido')),
  anexo_id uuid references public.anexos (id)
$$);
select app.rls_modulo('atestados', 'licitacoes');

-- =============================================================== OPERAÇÃO
select app.tabela('fornecedores', $$
  cnpj_cpf text, razao_social text not null, contato text, telefone text, email text, pix text,
  banco text, agencia text, conta text, categoria_padrao_id uuid
$$);
select app.rls_modulo('fornecedores', 'pagar');
drop policy ver on public.fornecedores;
create policy ver on public.fornecedores for select to dg_app using (app.pode('pagar', 'ver') or app.pode('maquinas', 'ver'));

select app.tabela('maquinas', $$
  codigo text unique,
  tipo text not null check (tipo in ('Mesa', 'Produção', 'Planetário', 'A3', 'A0', 'Microfilme')),
  marca text not null, modelo text not null, serie text not null,
  capacidade_hora integer not null check (capacidade_hora > 0),
  data_aquisicao date, valor_aquisicao numeric(14, 2), fornecedor_id uuid references public.fornecedores (id), nota_aquisicao text,
  garantia_ate date,
  situacao text not null default 'Própria' check (situacao in ('Própria', 'Alugada', 'Comodato')),
  valor_aluguel numeric(14, 2), vida_util_meses integer default 60,
  contador_inicial bigint not null default 0, contador_atual bigint not null default 0,
  paginas_apontadas bigint not null default 0,
  preventiva_dias integer, preventiva_paginas bigint,
  ultima_preventiva_data date, ultima_preventiva_contador bigint,
  contrato_id uuid references public.contratos (id),
  unidade text,
  status text not null default 'Ativa' check (status in ('Ativa', 'Em manutenção', 'Inativa', 'Baixada'))
$$);
create trigger codigo before insert on public.maquinas for each row execute function app.tg_codigo('maquina');
select app.rls_modulo('maquinas', 'maquinas');

select app.tabela('leituras_contador', $$
  maquina_id uuid not null references public.maquinas (id) on delete cascade,
  data date not null default current_date, leitura bigint not null check (leitura >= 0),
  origem text not null default 'manual' check (origem in ('manual', 'foto')), foto_id uuid references public.anexos (id),
  usuario_id uuid not null default app.usuario_id() references public.usuarios (id), alerta text
$$);
select app.rls_modulo('leituras_contador', 'maquinas');

select app.tabela('manutencoes', $$
  maquina_id uuid not null references public.maquinas (id) on delete cascade,
  tipo text not null check (tipo in ('Preventiva', 'Corretiva')),
  problema text not null, abertura timestamptz not null default now(), conclusao timestamptz,
  tecnico text, pecas text, custo numeric(14, 2) not null default 0, horas_parada numeric(8, 2),
  status text not null default 'Aberta' check (status in ('Aberta', 'Em andamento', 'Concluída'))
$$);
select app.rls_modulo('manutencoes', 'maquinas');

select app.tabela('movimentacoes_maquina', $$
  maquina_id uuid not null references public.maquinas (id) on delete cascade,
  de text, para text not null, para_contrato_id uuid references public.contratos (id),
  data date not null default current_date, usuario_id uuid not null default app.usuario_id() references public.usuarios (id)
$$);
select app.rls_modulo('movimentacoes_maquina', 'maquinas');

select app.tabela('recebimentos', $$
  contrato_id uuid not null references public.contratos (id),
  protocolo text unique, data date not null default current_date,
  caixas integer not null check (caixas > 0), descricao text,
  recebido_de text, recebido_por uuid references public.usuarios (id) default app.usuario_id(),
  paginas_estimadas_caixa integer, agrupar_por integer not null default 1 check (agrupar_por > 0),
  termo_anexo_id uuid references public.anexos (id)
$$);
create function app.tg_protocolo() returns trigger language plpgsql as $$
begin
  if new.protocolo is null then new.protocolo := app.proximo_codigo('recebimento'); end if;
  return new;
end $$;
create trigger protocolo before insert on public.recebimentos for each row execute function app.tg_protocolo();
select app.rls_modulo('recebimentos', 'producao');

select app.tabela('lotes', $$
  codigo text unique,
  recebimento_id uuid references public.recebimentos (id),
  contrato_id uuid not null references public.contratos (id),
  etapa_atual text not null default 'Recebido' check (etapa_atual in ('Recebido', 'Preparação', 'Digitalização', 'Indexação', 'Qualidade', 'Entrega', 'Devolvido')),
  etapa_desde timestamptz not null default now(),
  paginas_estimadas bigint, paginas_digitalizadas bigint not null default 0,
  paginas_aprovadas bigint not null default 0, paginas_reprovadas bigint not null default 0,
  responsavel_id uuid references public.usuarios (id),
  descricao text,
  status text not null default 'Em andamento' check (status in ('Em andamento', 'Concluído', 'Cancelado'))
$$);
create trigger codigo before insert on public.lotes for each row execute function app.tg_codigo('lote');
select app.rls_modulo('lotes', 'lotes');

select app.tabela('etapas_lote', $$
  lote_id uuid not null references public.lotes (id) on delete cascade,
  etapa text not null, inicio timestamptz not null default now(), fim timestamptz,
  responsavel_id uuid references public.usuarios (id) default app.usuario_id()
$$);
select app.rls_modulo('etapas_lote', 'lotes');

select app.tabela('apontamentos', $$
  lote_id uuid not null references public.lotes (id),
  contrato_id uuid references public.contratos (id),
  maquina_id uuid references public.maquinas (id),
  operador_id uuid not null default app.usuario_id() references public.usuarios (id),
  data date not null default current_date,
  turno text not null default 'Manhã' check (turno in ('Manhã', 'Tarde', 'Noite')),
  paginas integer not null check (paginas > 0), imagens integer, horas numeric(5, 2) check (horas >= 0),
  historico boolean not null default false,
  motivo_edicao text
$$);
create index on public.apontamentos (contrato_id, data);
create index on public.apontamentos (maquina_id, data);
create index on public.apontamentos (operador_id, data);
select app.rls_modulo('apontamentos', 'producao');

select app.tabela('controle_qualidade', $$
  lote_id uuid not null references public.lotes (id),
  data date not null default current_date,
  amostra integer, aprovadas integer not null check (aprovadas >= 0), reprovadas integer not null default 0 check (reprovadas >= 0),
  motivos jsonb not null default '[]'::jsonb, observacao text,
  usuario_id uuid not null default app.usuario_id() references public.usuarios (id)
$$);
select app.rls_modulo('controle_qualidade', 'producao');

select app.tabela('metas', $$
  alvo text not null check (alvo in ('contrato', 'maquina', 'operador')), alvo_id uuid not null,
  periodo text not null default 'dia' check (periodo in ('dia', 'semana', 'mês')), quantidade bigint not null check (quantidade > 0)
$$);
select app.rls_modulo('metas', 'producao');

select app.tabela('ocorrencias', $$
  tipo text not null, data timestamptz not null default now(), descricao text not null,
  lote_id uuid references public.lotes (id), maquina_id uuid references public.maquinas (id),
  tempo_perdido_min integer, usuario_id uuid default app.usuario_id() references public.usuarios (id)
$$);
select app.rls_modulo('ocorrencias', 'producao');

-- =============================================================== FATURAMENTO
select app.tabela('medicoes', $$
  codigo text unique,
  contrato_id uuid not null references public.contratos (id),
  empenho_id uuid references public.empenhos (id),
  periodo_inicio date not null, periodo_fim date not null,
  valor_bruto numeric(14, 2) not null default 0, glosas numeric(14, 2) not null default 0,
  motivo_glosa text,
  retencoes numeric(14, 2) not null default 0, valor_liquido numeric(14, 2) not null default 0,
  paginas numeric(14, 0) not null default 0,
  status text not null default 'Rascunho' check (status in ('Rascunho', 'Enviada para aprovação', 'Aprovada', 'Enviada ao fiscal', 'Aceita pelo fiscal',
    'Contestada', 'Liberada para nota', 'Faturada', 'Paga', 'Cancelada')),
  origem text not null default 'Manual' check (origem in ('Manual', 'Automática')),
  aprovado_por uuid references public.usuarios (id), aprovado_em timestamptz,
  enviado_fiscal_em timestamptz, aceito_fiscal_em timestamptz, aceito_por text,
  motivo_contestacao text, motivo_cancelamento text,
  check (periodo_fim >= periodo_inicio)
$$);
create trigger codigo before insert on public.medicoes for each row execute function app.tg_codigo('medicao');
select app.rls_modulo('medicoes', 'medicoes');

select app.tabela('itens_medicao', $$
  medicao_id uuid not null references public.medicoes (id) on delete cascade,
  tipo text not null check (tipo in ('paginas', 'excedente', 'servico')),
  lote_id uuid references public.lotes (id),
  descricao text not null, unidade text not null default 'página',
  quantidade numeric(14, 2) not null check (quantidade > 0),
  valor_unitario numeric(14, 4) not null check (valor_unitario >= 0),
  total numeric(14, 2) generated always as (round(quantidade * valor_unitario, 2)) stored
$$);
select app.rls_modulo('itens_medicao', 'medicoes');

select app.tabela('notas_fiscais', $$
  medicao_id uuid references public.medicoes (id),
  contrato_id uuid references public.contratos (id),
  cliente_id uuid not null references public.clientes (id),
  numero text, serie text, data_emissao date, vencimento date,
  codigo_servico text, descricao text not null,
  valor_bruto numeric(14, 2) not null check (valor_bruto > 0), deducoes numeric(14, 2) not null default 0,
  retencoes jsonb not null default '{}'::jsonb, valor_retencoes numeric(14, 2) not null default 0,
  iss_retido boolean not null default false,
  valor_liquido numeric(14, 2) not null,
  status text not null default 'Rascunho' check (status in ('Rascunho', 'Enviada à prefeitura', 'Autorizada', 'Rejeitada', 'Cancelada', 'Substituída')),
  pdf_id uuid references public.anexos (id), xml_id uuid references public.anexos (id),
  motivo_rejeicao text, motivo_cancelamento text, empenho_id uuid references public.empenhos (id)
$$);
select app.rls_modulo('notas_fiscais', 'notas');
-- cancelar nota é exclusivo do ADM (regra 9 do módulo)
drop policy editar on public.notas_fiscais;
create policy editar on public.notas_fiscais for update to dg_app using (app.pode('notas', 'editar')) with check (status <> 'Cancelada' or app.is_adm());

-- =============================================================== FINANCEIRO
select app.tabela('categorias_financeiras', $$
  nome text not null, tipo text not null check (tipo in ('receita', 'despesa')),
  grupo_dre text not null check (grupo_dre in ('Receita bruta', 'Impostos sobre receita', 'Custos diretos', 'Despesas administrativas', 'Despesas comerciais', 'Resultado financeiro'))
$$);
select app.rls_modulo('categorias_financeiras', 'pagar');
drop policy ver on public.categorias_financeiras;
create policy ver on public.categorias_financeiras for select to dg_app using (app.pode('pagar', 'ver') or app.pode('receber', 'ver'));
alter table public.fornecedores add foreign key (categoria_padrao_id) references public.categorias_financeiras (id);

select app.tabela('contas_bancarias', $$
  banco text not null, agencia text, conta text, descricao text,
  saldo_inicial numeric(14, 2) not null default 0, data_saldo_inicial date not null default current_date
$$);
select app.rls_modulo('contas_bancarias', 'bancos');

select app.tabela('contas_receber', $$
  cliente_id uuid not null references public.clientes (id),
  contrato_id uuid references public.contratos (id),
  nota_id uuid references public.notas_fiscais (id),
  categoria_id uuid references public.categorias_financeiras (id),
  descricao text not null, emissao date not null default current_date, vencimento date not null,
  valor numeric(14, 2) not null check (valor > 0), retencoes numeric(14, 2) not null default 0,
  valor_liquido numeric(14, 2) not null, recebido numeric(14, 2) not null default 0,
  status text not null default 'Aberta' check (status in ('Aberta', 'Paga parcial', 'Paga', 'Cancelada', 'Renegociada')),
  boleto_pix jsonb not null default '{}'::jsonb,
  renegociada_de_id uuid references public.contas_receber (id),
  ultima_cobranca date
$$);
select app.rls_modulo('contas_receber', 'receber');

select app.tabela('contas_pagar', $$
  fornecedor_id uuid not null references public.fornecedores (id),
  categoria_id uuid not null references public.categorias_financeiras (id),
  centro_custo_id uuid references public.centros_custo (id),
  descricao text not null, documento text, emissao date not null default current_date, vencimento date not null,
  valor numeric(14, 2) not null check (valor > 0), pago numeric(14, 2) not null default 0,
  forma_pagamento text check (forma_pagamento in ('Boleto', 'Pix', 'Transferência', 'Cartão', 'Dinheiro')),
  recorrencia text not null default 'Única' check (recorrencia in ('Única', 'Mensal')),
  parcelas integer, parcela_numero integer, recorrencia_origem_id uuid references public.contas_pagar (id),
  status text not null default 'Aberta' check (status in ('Aberta', 'Paga', 'Cancelada')),
  agendada_para date,
  aprovado_por uuid references public.usuarios (id), aprovado_em timestamptz,
  anexo_id uuid references public.anexos (id)
$$);
select app.rls_modulo('contas_pagar', 'pagar');

select app.tabela('rateios', $$
  conta_pagar_id uuid not null references public.contas_pagar (id) on delete cascade,
  centro_custo_id uuid not null references public.centros_custo (id),
  percentual numeric(5, 2) not null check (percentual > 0 and percentual <= 100)
$$);
select app.rls_modulo('rateios', 'pagar');

select app.tabela('movimentos_bancarios', $$
  conta_bancaria_id uuid not null references public.contas_bancarias (id),
  data date not null, valor numeric(14, 2) not null,
  tipo text not null check (tipo in ('Recebimento', 'Pagamento', 'Transferência', 'Juros recebidos', 'Juros pagos', 'Tarifa', 'Ajuste')),
  descricao text,
  conta_receber_id uuid references public.contas_receber (id),
  conta_pagar_id uuid references public.contas_pagar (id),
  juros numeric(14, 2) not null default 0, multa numeric(14, 2) not null default 0, desconto numeric(14, 2) not null default 0,
  conciliado boolean not null default false, transferencia_id uuid
$$);
select app.rls_modulo('movimentos_bancarios', 'bancos');
-- quem dá baixa em conta a receber/pagar grava o movimento (o caixa geral continua só do ADM)
drop policy criar on public.movimentos_bancarios;
create policy criar on public.movimentos_bancarios for insert to dg_app
  with check (app.pode('bancos', 'criar') or app.pode('receber', 'editar') or app.pode('pagar', 'editar'));

select app.tabela('extrato_linhas', $$
  conta_bancaria_id uuid not null references public.contas_bancarias (id),
  data date not null, valor numeric(14, 2) not null, descricao text, identificador text,
  movimento_id uuid references public.movimentos_bancarios (id), importacao_id uuid
$$);
create unique index extrato_ident on public.extrato_linhas (conta_bancaria_id, identificador) where identificador is not null;
select app.rls_modulo('extrato_linhas', 'bancos');

select app.tabela('regua_cobranca', $$
  dias_relativos integer not null, canal text not null check (canal in ('E-mail', 'WhatsApp', 'Aviso interno')),
  modelo_mensagem text not null, ativo boolean not null default true
$$);
select app.rls_modulo('regua_cobranca', 'receber');

-- =============================================================== COMUNICAÇÃO
select app.tabela('regras_aviso', $$
  tipo text not null unique, descricao text not null, condicao jsonb not null default '{}'::jsonb,
  prioridade text not null default 'Média' check (prioridade in ('Baixa', 'Média', 'Alta', 'Crítica')),
  destinatarios jsonb not null default '{"perfis": ["ADM", "GERENTE"]}'::jsonb,
  canais jsonb not null default '["sistema"]'::jsonb, ativa boolean not null default true
$$);
select app.rls_modulo('regras_aviso', 'configuracoes');
drop policy ver on public.regras_aviso;
create policy ver on public.regras_aviso for select to dg_app using (app.usuario_id() is not null);

select app.tabela('avisos', $$
  regra_id uuid references public.regras_aviso (id), tipo text not null,
  prioridade text not null default 'Média' check (prioridade in ('Baixa', 'Média', 'Alta', 'Crítica')),
  mensagem text not null, tabela text, registro_id uuid, chave text,
  destinatario_perfis text[] not null default array['ADM'], destinatario_usuario_id uuid references public.usuarios (id),
  status text not null default 'Novo' check (status in ('Novo', 'Lido', 'Resolvido')),
  lido_por uuid[] not null default '{}', resolvido_por uuid references public.usuarios (id), resolvido_em timestamptz,
  comentario_resolucao text, adiado_ate date
$$);
create unique index avisos_abertos on public.avisos (tipo, coalesce(chave, registro_id::text, '')) where status <> 'Resolvido' and not arquivado;
alter table public.avisos enable row level security;
insert into app.tabela_modulo values ('avisos', 'avisos');
create policy ver on public.avisos for select to dg_app using (
  app.is_adm() or destinatario_usuario_id = app.usuario_id()
  or (destinatario_usuario_id is null and app.perfil()::text = any (destinatario_perfis)));
create policy editar on public.avisos for update to dg_app using (
  app.is_adm() or destinatario_usuario_id = app.usuario_id()
  or (destinatario_usuario_id is null and app.perfil()::text = any (destinatario_perfis))) with check (true);
create policy excluir on public.avisos for delete to dg_app using (app.is_adm());

select app.tabela('tarefas', $$
  titulo text not null, descricao text, tabela text, registro_id uuid,
  responsavel_id uuid not null references public.usuarios (id),
  prazo date not null,
  prioridade text not null default 'Média' check (prioridade in ('Baixa', 'Média', 'Alta', 'Crítica')),
  status text not null default 'A fazer' check (status in ('A fazer', 'Fazendo', 'Feita')),
  checklist jsonb not null default '[]'::jsonb, origem text, concluida_em timestamptz
$$);
create index on public.tarefas (responsavel_id, status, prazo);
insert into app.tabela_modulo values ('tarefas', 'tarefas');
-- ADM vê todas; Gerente as da equipe (todas, exceto as de ADM); Suporte as suas
create function app.ve_responsavel(p_resp uuid) returns boolean language sql stable security definer
set search_path = public, pg_temp as $$
  select app.is_adm() or p_resp = app.usuario_id()
      or (app.perfil() = 'GERENTE' and (select perfil from usuarios where id = p_resp) <> 'ADM')
$$;
create policy ver on public.tarefas for select to dg_app using (app.pode('tarefas', 'ver') and (app.ve_responsavel(responsavel_id) or criado_por = app.usuario_id()));
create policy criar on public.tarefas for insert to dg_app with check (app.pode('tarefas', 'criar') and app.ve_responsavel(responsavel_id));
create policy editar on public.tarefas for update to dg_app using (app.ve_responsavel(responsavel_id) or criado_por = app.usuario_id()) with check (true);
create policy excluir on public.tarefas for delete to dg_app using (app.is_adm());

select app.tabela('eventos_agenda', $$
  titulo text not null, tipo text not null default 'Reunião' check (tipo in ('Visita', 'Reunião', 'Entrega', 'Sessão de licitação', 'Manutenção', 'Outro')),
  inicio timestamptz not null, fim timestamptz, tabela text, registro_id uuid,
  participantes uuid[] not null default '{}', lembrete_min integer default 60, local text
$$);
insert into app.tabela_modulo values ('eventos_agenda', 'tarefas');
create policy ver on public.eventos_agenda for select to dg_app using (app.pode('tarefas', 'ver') and (app.perfil() <> 'SUPORTE' or app.usuario_id() = any (participantes) or criado_por = app.usuario_id()));
create policy criar on public.eventos_agenda for insert to dg_app with check (app.pode('tarefas', 'criar'));
create policy editar on public.eventos_agenda for update to dg_app using (app.perfil() <> 'SUPORTE' or criado_por = app.usuario_id()) with check (true);
create policy excluir on public.eventos_agenda for delete to dg_app using (app.is_adm());

-- =============================================================== RELATÓRIOS / IMPORTAÇÃO / PORTAL
select app.tabela('relatorios_gerados', $$ modelo_id uuid references public.modelos_relatorio (id), relatorio text, filtros jsonb not null default '{}'::jsonb, arquivo_id uuid references public.anexos (id), gerado_por uuid default app.usuario_id() $$);
select app.rls_modulo('relatorios_gerados', 'relatorios');
drop policy criar on public.relatorios_gerados;
create policy criar on public.relatorios_gerados for insert to dg_app with check (app.pode('relatorios', 'ver'));

select app.tabela('agendamentos_relatorio', $$
  relatorio text not null, filtros jsonb not null default '{}'::jsonb,
  frequencia text not null check (frequencia in ('Diário', 'Semanal', 'Mensal')), destinatarios text not null,
  proxima_execucao date, ultima_execucao timestamptz, ativo boolean not null default true
$$);
select app.rls_modulo('agendamentos_relatorio', 'relatorios');
drop policy criar on public.agendamentos_relatorio;
create policy criar on public.agendamentos_relatorio for insert to dg_app with check (app.perfil() in ('ADM', 'GERENTE'));

select app.tabela('importacoes', $$
  tipo text not null, nome_arquivo text, linhas_ok integer not null default 0, linhas_erro integer not null default 0,
  linhas_duplicadas integer not null default 0, relatorio jsonb not null default '[]'::jsonb,
  usuario_id uuid default app.usuario_id(), status text not null default 'Concluída'
$$);
select app.rls_modulo('importacoes', 'importacao');

select app.tabela('usuarios_portal', $$
  cliente_id uuid not null references public.clientes (id), nome text not null, email citext not null unique,
  ativo boolean not null default true, senha_hash text, ultimo_acesso timestamptz
$$);
select app.rls_modulo('usuarios_portal', 'clientes');
revoke select, insert, update on public.usuarios_portal from dg_app;
grant select (id, cliente_id, nome, email, ativo, ultimo_acesso, criado_em, criado_por, atualizado_em, atualizado_por, arquivado) on public.usuarios_portal to dg_app;
grant insert (cliente_id, nome, email, ativo) on public.usuarios_portal to dg_app;
grant update (nome, email, ativo, arquivado) on public.usuarios_portal to dg_app;

select app.tabela('solicitacoes_portal', $$
  cliente_id uuid not null references public.clientes (id), usuario_portal_id uuid references public.usuarios_portal (id),
  contrato_id uuid references public.contratos (id), assunto text not null, mensagem text not null,
  status text not null default 'Aberta' check (status in ('Aberta', 'Em atendimento', 'Concluída')), resposta text
$$);
select app.rls_modulo('solicitacoes_portal', 'clientes');

create table auth.sessoes_portal (
  id uuid primary key default gen_random_uuid(),
  usuario_portal_id uuid not null references public.usuarios_portal (id) on delete cascade,
  token_hash bytea not null unique, criada_em timestamptz not null default now(), expira_em timestamptz not null,
  revogada_em timestamptz, ip inet
);
