-- Dados de exemplo (A.11): 1 ADM, 1 GERENTE, 1 SUPORTE (operador).
-- A senha inicial vem de SEED_SENHA_INICIAL (.env) e a troca é obrigatória no primeiro acesso.
-- O ADM cadastra o segundo fator (2FA) no primeiro acesso.
do $$
declare v_senha text := nullif(current_setting('app.seed_senha', true), '');
begin
  if v_senha is null then raise exception 'Defina SEED_SENHA_INICIAL no .env'; end if;
  insert into public.usuarios (nome, email, perfil, meta_diaria_paginas, senha_hash, deve_trocar_senha) values
    ('Diretoria DigitalGov',  'adm@digitalgov.local',      'ADM',     null, crypt(v_senha, gen_salt('bf', 10)), true),
    ('Gerente de Operações',  'gerente@digitalgov.local',  'GERENTE', null, crypt(v_senha, gen_salt('bf', 10)), true),
    ('Operador de Digitalização', 'operador@digitalgov.local', 'SUPORTE', 6000, crypt(v_senha, gen_salt('bf', 10)), true)
  on conflict (email) do nothing;
end $$;
