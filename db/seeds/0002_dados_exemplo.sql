-- Dados de exemplo (A.11). Fictícios: nomes, CNPJs e números NÃO correspondem a órgãos ou empresas reais.
-- Roda uma vez (só se ainda não houver clientes). Tudo passa pelas regras do banco (gatilhos, códigos, saldos, avisos).
do $$
declare
  v_adm uuid; v_ger uuid; v_op uuid;
  cl1 uuid; cl2 uuid; cl3 uuid; cl4 uuid;
  k1g uuid; k1f uuid; k2g uuid; k2f uuid; k3g uuid; k3f uuid; k4g uuid;
  ct1 uuid; ct2 uuid; ct3 uuid; ct4 uuid;
  e1 uuid; e2 uuid;
  maq uuid[] := '{}'; v_id uuid; v_lote uuid; v_rec uuid;
  d date; i integer; j integer; v_pag integer; v_resto integer; r record; ct record;
  v_med uuid; v_nota uuid; v_banco uuid; f uuid[] := '{}'; cat record;
  l1 uuid; l2 uuid; l3 uuid; l4 uuid; l5 uuid;
  v_conc1 uuid; v_conc2 uuid;
  pj1 uuid; pj2 uuid; pj3 uuid; pj4 uuid; pj5 uuid;
begin
  if exists (select 1 from public.clientes) then
    raise notice 'Dados de exemplo já existem: nada a fazer';
    return;
  end if;
  perform setseed(0.42);
  select id into v_adm from usuarios where email = 'adm@digitalgov.local';
  select id into v_ger from usuarios where email = 'gerente@digitalgov.local';
  select id into v_op  from usuarios where email = 'operador@digitalgov.local';
  if v_adm is null then raise exception 'Rode antes o seed de usuários (0001)'; end if;

  -- dados da empresa (fictícios, para os documentos)
  update configuracoes set valor = '"DIGITALGOV SOLUÇÕES EM DOCUMENTOS LTDA"' where chave = 'empresa.razao_social';
  update configuracoes set valor = '"00.000.000/0001-00"' where chave = 'empresa.cnpj';
  update configuracoes set valor = '"Rua Exemplo, 100 — Centro — Belo Horizonte/MG"' where chave = 'empresa.endereco';

  -- ================================================================ CLIENTES E CONTATOS
  insert into clientes (tipo_pessoa, cnpj_cpf, razao_social, nome_fantasia, tipo, esfera, poder, cep, logradouro, numero, bairro, cidade, uf, telefone, email, responsavel_id, origem, status)
  values ('PJ', '11222333000101', 'Prefeitura Municipal de Vale Verde', 'Prefeitura de Vale Verde', 'Órgão público', 'Municipal', 'Executivo',
          '35400000', 'Praça da Matriz', '1', 'Centro', 'Vale Verde', 'MG', '(31) 3555-0100', 'gabinete@valeverde.exemplo.gov.br', v_ger, 'Licitação', 'Ativo')
  returning id into cl1;
  insert into clientes (tipo_pessoa, cnpj_cpf, razao_social, nome_fantasia, tipo, esfera, poder, cep, logradouro, numero, bairro, cidade, uf, telefone, responsavel_id, origem, status)
  values ('PJ', '22333444000102', 'Câmara Municipal de Serra Azul', 'Câmara de Serra Azul', 'Órgão público', 'Municipal', 'Legislativo',
          '35500000', 'Avenida Central', '250', 'Centro', 'Serra Azul', 'MG', '(31) 3666-0200', v_ger, 'Licitação', 'Ativo')
  returning id into cl2;
  insert into clientes (tipo_pessoa, cnpj_cpf, razao_social, nome_fantasia, tipo, esfera, poder, cep, logradouro, numero, bairro, cidade, uf, responsavel_id, origem, status)
  values ('PJ', '33444555000103', 'Secretaria de Estado de Gestão Documental', 'SEGED', 'Órgão público', 'Estadual', 'Executivo',
          '30100000', 'Rodovia Administrativa', 's/n', 'Serra', 'Belo Horizonte', 'MG', v_adm, 'Licitação', 'Ativo')
  returning id into cl3;
  insert into clientes (tipo_pessoa, cnpj_cpf, razao_social, nome_fantasia, tipo, cep, logradouro, numero, bairro, cidade, uf, responsavel_id, origem, status)
  values ('PJ', '44555666000104', 'Hospital Bom Pastor Ltda', 'Hospital Bom Pastor', 'Empresa privada',
          '30200000', 'Rua das Acácias', '900', 'Funcionários', 'Belo Horizonte', 'MG', v_ger, 'Indicação', 'Ativo')
  returning id into cl4;

  insert into contatos (cliente_id, nome, cargo, email, telefone, papel, principal) values
    (cl1, 'Ana Ribeiro', 'Secretária de Administração', 'ana.ribeiro@valeverde.exemplo.gov.br', '(31) 99999-0101', 'Gestor do contrato', true) returning id into k1g;
  insert into contatos (cliente_id, nome, cargo, email, papel) values (cl1, 'Carlos Mendes', 'Fiscal do contrato', 'carlos.mendes@valeverde.exemplo.gov.br', 'Fiscal') returning id into k1f;
  insert into contatos (cliente_id, nome, cargo, email, papel) values (cl1, 'Setor Financeiro', 'Tesouraria', 'financeiro@valeverde.exemplo.gov.br', 'Financeiro');
  insert into contatos (cliente_id, nome, cargo, email, papel, principal) values (cl2, 'Beatriz Lopes', 'Diretora-Geral', 'beatriz@serraazul.exemplo.leg.br', 'Gestor do contrato', true) returning id into k2g;
  insert into contatos (cliente_id, nome, cargo, email, papel) values (cl2, 'Diego Souza', 'Fiscal', 'diego@serraazul.exemplo.leg.br', 'Fiscal') returning id into k2f;
  insert into contatos (cliente_id, nome, cargo, email, papel, principal) values (cl3, 'Elisa Martins', 'Superintendente', 'elisa.martins@seged.exemplo.gov.br', 'Gestor do contrato', true) returning id into k3g;
  insert into contatos (cliente_id, nome, cargo, email, papel) values (cl3, 'Fábio Tavares', 'Fiscal', 'fabio.tavares@seged.exemplo.gov.br', 'Fiscal') returning id into k3f;
  insert into contatos (cliente_id, nome, cargo, email, papel, principal) values (cl4, 'Gabriela Nunes', 'Gerente de Arquivo', 'gabriela@bompastor.exemplo.com.br', 'Gestor do contrato', true) returning id into k4g;

  -- ================================================================ CONTRATOS
  -- 1) importado com histórico anterior ao sistema
  insert into contratos (numero, numero_processo, modalidade, cliente_id, objeto, data_assinatura, inicio, fim, paginas_contratadas, valor_pagina, valor_total,
                         prazo_pagamento_dias, indice_reajuste, aliquota_iss, gestor_contato_id, fiscal_contato_id, responsavel_id, local_execucao, meta_diaria,
                         paginas_anteriores_crm, data_corte, valor_ja_faturado, valor_ja_recebido, historico_importado, status, exige_aceite_fiscal, retencoes)
  values ('018/2025', 'PA 233/2024', 'Pregão eletrônico', cl1, 'Digitalização, indexação e guarda digital do acervo do Arquivo Municipal',
          current_date - 300, current_date - 290, current_date + 150, 1200000, 0.19, 228000, 30, 'IPCA', 3, k1g, k1f, v_ger, 'DigitalGov', 4000,
          420000, current_date - 62, 79800, 72000, true, 'Ativo', false, '{"iss": 3}')
  returning id into ct1;
  -- 2) quase no fim do saldo (≈ 92% consumido)
  insert into contratos (numero, modalidade, cliente_id, objeto, data_assinatura, inicio, fim, paginas_contratadas, valor_pagina, valor_total,
                         gestor_contato_id, fiscal_contato_id, responsavel_id, local_execucao, meta_diaria, paginas_anteriores_crm, data_corte,
                         historico_importado, status, exige_aceite_fiscal)
  values ('007/2025', 'Dispensa', cl2, 'Digitalização das atas e processos legislativos 1950–2020',
          current_date - 200, current_date - 190, current_date + 160, 300000, 0.22, 66000, k2g, k2f, v_ger, 'Sede do cliente', 1200,
          267000, current_date - 62, true, 'Ativo', true)
  returning id into ct2;
  -- 3) vigência terminando: entra em renovação
  insert into contratos (numero, modalidade, cliente_id, objeto, data_assinatura, inicio, fim, paginas_contratadas, valor_pagina, valor_total,
                         gestor_contato_id, fiscal_contato_id, responsavel_id, local_execucao, meta_diaria, paginas_anteriores_crm, data_corte,
                         historico_importado, status, prorrogavel, limite_prorrogacao)
  values ('112/2024', 'Ata de registro de preços', cl3, 'Digitalização de prontuários funcionais e processos administrativos',
          current_date - 340, current_date - 330, current_date + 40, 500000, 0.17, 85000, k3g, k3f, v_adm, 'DigitalGov', 2000,
          280000, current_date - 62, true, 'Ativo', true, current_date + 1500)
  returning id into ct3;
  -- 4) privado, produção aprovada pronta para faturar
  insert into contratos (numero, modalidade, cliente_id, objeto, data_assinatura, inicio, fim, paginas_contratadas, valor_pagina, valor_total,
                         gestor_contato_id, responsavel_id, local_execucao, meta_diaria, status, exige_aceite_fiscal, tipo_cobranca, prazo_pagamento_dias)
  values ('HBP-2025-01', 'Privado', cl4, 'Digitalização de prontuários médicos inativos', current_date - 70, current_date - 65, current_date + 300,
          400000, 0.24, 96000, k4g, v_ger, 'DigitalGov', 1500, 'Ativo', false, 'Medição', 15)
  returning id into ct4;

  insert into empenhos (contrato_id, numero, data, valor, dotacao, tipo) values
    (ct1, '2025NE000318', current_date - 280, 120000, '04.122.0002.2.015 — 3.3.90.39', 'Estimativo') returning id into e1;
  insert into empenhos (contrato_id, numero, data, valor, dotacao, tipo) values
    (ct2, '2025NE000071', current_date - 185, 30000, '01.031.0001.2.001 — 3.3.90.39', 'Global') returning id into e2;
  insert into aditivos (contrato_id, numero, tipo, data, paginas_delta, valor, justificativa)
  values (ct1, '1º Termo Aditivo', 'Quantidade', current_date - 90, 150000, 28500, 'Acréscimo de 12,5% para o acervo da Secretaria de Obras');

  -- ================================================================ MÁQUINAS
  for r in select * from (values
      ('Produção', 'Kodak', 'S2085f', 'KS2085-0001', 5500, 'Própria', 68000),
      ('Produção', 'Kodak', 'S2085f', 'KS2085-0002', 5500, 'Própria', 68000),
      ('Produção', 'Fujitsu', 'fi-7700', 'FJ7700-1001', 4800, 'Alugada', null),
      ('Mesa', 'Epson', 'DS-870', 'EPDS870-2210', 3000, 'Própria', 9800),
      ('Planetário', 'Zeutschel', 'OS 12002', 'ZOS12-0042', 900, 'Própria', 210000),
      ('A0', 'Contex', 'IQ Quattro', 'CTXIQ-5501', 400, 'Comodato', null)) x(tipo, marca, modelo, serie, cap, sit, valor) loop
    insert into maquinas (tipo, marca, modelo, serie, capacidade_hora, situacao, valor_aquisicao, valor_aluguel, data_aquisicao,
                          contador_inicial, contador_atual, preventiva_dias, preventiva_paginas)
    values (r.tipo, r.marca, r.modelo, r.serie, r.cap, r.sit, r.valor, case when r.sit = 'Alugada' then 1800 end, current_date - 600,
            100000 + (random() * 900000)::int, 0, 90, 500000)
    returning id into v_id;
    update maquinas set contador_atual = contador_inicial, ultima_preventiva_data = current_date - 20 - (random() * 50)::int,
                        ultima_preventiva_contador = contador_inicial where id = v_id;
    maq := maq || v_id;
  end loop;

  -- ================================================================ FUNÇÕES DA EQUIPE
  update usuarios set funcao_id = (select id from funcoes where nome = 'Diretor / CEO') where id = v_adm;
  update usuarios set funcao_id = (select id from funcoes where nome = 'Gestor de projeto'), telefone = '(31) 98888-0002' where id = v_ger;
  update usuarios set funcao_id = (select id from funcoes where nome = 'Operador de scanner'), telefone = '(31) 98888-0003' where id = v_op;

  -- ================================================================ PROJETOS (cidade/local de trabalho)
  insert into projetos (contrato_id, nome, cidade, uf, endereco_local, status, inicio, meta_diaria, paginas_previstas, responsavel_id, observacoes)
  values (ct1, 'Arquivo Municipal', 'Vale Verde', 'MG', 'Rua do Arquivo, 45 — Centro', 'Em andamento', current_date - 62, 2600, 500000, v_ger,
          'Equipe trabalhando dentro do arquivo, das 7h às 16h') returning id into pj1;
  insert into projetos (contrato_id, nome, cidade, uf, endereco_local, status, inicio, meta_diaria, paginas_previstas, responsavel_id)
  values (ct1, 'Secretaria de Obras', 'Vale Verde', 'MG', 'Av. das Indústrias, 300', 'Em andamento', current_date - 62, 1400, 280000, v_ger) returning id into pj2;
  insert into projetos (contrato_id, nome, cidade, uf, endereco_local, status, inicio, meta_diaria, responsavel_id)
  values (ct2, 'Câmara Municipal', 'Serra Azul', 'MG', 'Avenida Central, 250', 'Em andamento', current_date - 62, 400, v_ger) returning id into pj3;
  insert into projetos (contrato_id, nome, cidade, uf, endereco_local, status, inicio, meta_diaria, responsavel_id)
  values (ct3, 'Arquivo Central SEGED', 'Belo Horizonte', 'MG', 'Galpão DigitalGov', 'Em andamento', current_date - 62, 2000, v_adm) returning id into pj4;
  insert into projetos (contrato_id, nome, cidade, uf, endereco_local, status, inicio, meta_diaria, responsavel_id)
  values (ct4, 'Prontuários inativos', 'Belo Horizonte', 'MG', 'Rua das Acácias, 900 — subsolo', 'Em andamento', current_date - 62, 1500, v_ger) returning id into pj5;
  insert into projetos (contrato_id, nome, cidade, uf, status, inicio, meta_diaria, paginas_previstas, responsavel_id, observacoes)
  values (ct1, 'Arquivo da Saúde', 'Vale Verde', 'MG', 'Planejado', current_date + 20, 1200, 150000, v_ger, 'Começa depois da Secretaria de Obras');

  update maquinas set projeto_id = pj1, contrato_id = ct1, unidade = 'Vale Verde' where id in (maq[1], maq[6]);
  update maquinas set projeto_id = pj2, contrato_id = ct1, unidade = 'Vale Verde' where id = maq[2];
  update maquinas set projeto_id = pj3, contrato_id = ct2, unidade = 'Serra Azul' where id = maq[4];
  update maquinas set projeto_id = pj4, contrato_id = ct3, unidade = 'Belo Horizonte' where id = maq[3];
  update maquinas set projeto_id = pj5, contrato_id = ct4, unidade = 'Belo Horizonte' where id = maq[5];

  -- equipe com funções (com e sem login no sistema)
  insert into projeto_equipe (projeto_id, usuario_id, nome, inicio) values (pj1, v_ger, '', current_date - 62), (pj1, v_op, '', current_date - 62),
    (pj2, v_ger, '', current_date - 62), (pj5, v_op, '', current_date - 62), (pj4, v_adm, '', current_date - 62);
  insert into projeto_equipe (projeto_id, nome, funcao_id, telefone, inicio)
  select x.p, x.nome, (select id from funcoes where nome = x.f), x.tel, current_date - 62 from (values
    (pj1, 'Joana Prado', 'Supervisor', '(31) 97777-1001'), (pj1, 'Rafael Lima', 'Preparador', null), (pj1, 'Lúcia Campos', 'Indexador', null),
    (pj2, 'Marcos Teixeira', 'Operador de scanner', '(31) 97777-1002'), (pj2, 'Paula Reis', 'Preparador', null),
    (pj3, 'Sérgio Alves', 'Operador de scanner', '(31) 97777-1003'), (pj4, 'Tânia Rocha', 'Supervisor', null), (pj4, 'Vítor Ramos', 'Operador de scanner', null),
    (pj5, 'Clara Duarte', 'Preparador', null)) x(p, nome, f, tel);

  -- custos do local
  insert into projeto_custos (projeto_id, tipo, descricao, valor, recorrencia, dia_vencimento, inicio) values
    (pj1, 'Aluguel do local', 'Sala de apoio ao lado do arquivo', 1800, 'Mensal', 10, current_date - 62),
    (pj1, 'Café da manhã', 'Café da manhã da equipe (5 pessoas)', 650, 'Mensal', 5, current_date - 62),
    (pj1, 'Hospedagem', 'Pousada para a equipe de fora', 2400, 'Mensal', 1, current_date - 62),
    (pj1, 'Transporte', 'Frete das máquinas até Vale Verde', 900, 'Único', null, current_date - 62),
    (pj2, 'Café da manhã', 'Café da manhã da equipe', 320, 'Mensal', 5, current_date - 62),
    (pj3, 'Alimentação', 'Vale-refeição do operador', 550, 'Mensal', 5, current_date - 62),
    (pj3, 'Hospedagem', 'Quarto mensal', 1100, 'Mensal', 1, current_date - 62);

  -- painel público do primeiro projeto (link secreto)
  update projetos set painel_ativo = true, painel_config = jsonb_build_object(
    'titulo', 'Digitalização do Arquivo Municipal', 'subtitulo', 'Vale Verde/MG — acompanhamento diário',
    'blocos', '{"hoje": true, "semana": true, "mes": true, "total": true, "meta": true, "saldo": true, "grafico": true, "maquinas": true, "pessoas": true}'::jsonb,
    'pessoas', (select jsonb_agg(id) from projeto_equipe where projeto_id = pj1 and (usuario_id is not null or nome = 'Joana Prado')))
   where id = pj1;

  -- ================================================================ PRODUÇÃO (60 dias): projeto + máquina + dia
  for d in select g::date from generate_series(current_date - 60, current_date, interval '1 day') g where extract(isodow from g) < 6 loop
    for r in select * from (values (pj1, maq[1], 2500), (pj2, maq[2], 1300), (pj3, maq[4], 330), (pj4, maq[3], 1900), (pj5, maq[5], 1450)) x(p, m, media) loop
      v_pag := (r.media * (0.8 + random() * 0.4))::int;
      insert into apontamentos (projeto_id, maquina_id, operador_id, data, turno, paginas, imagens, horas)
      values (r.p, r.m, case when r.p in (pj1, pj5) and random() < 0.6 then v_op else v_ger end, d,
              case when random() < 0.5 then 'Manhã' else 'Tarde' end, v_pag, (v_pag * 1.05)::int, round((v_pag / 900.0)::numeric, 1));
    end loop;
  end loop;

  -- leituras do contador (a cada 15 dias) e manutenções
  for i in 1 .. array_length(maq, 1) loop
    for j in reverse 4 .. 0 loop
      insert into leituras_contador (maquina_id, data, leitura, origem, usuario_id)
      select maq[i], current_date - j * 15,
             m.contador_inicial + coalesce((select sum(paginas) from apontamentos a where a.maquina_id = maq[i] and a.data <= current_date - j * 15), 0)
               + (4 - j) * 37, 'manual', v_op
        from maquinas m where m.id = maq[i];
    end loop;
  end loop;
  insert into manutencoes (maquina_id, tipo, problema, abertura, conclusao, tecnico, pecas, custo, horas_parada, status)
  values (maq[2], 'Preventiva', 'Limpeza e troca de roletes', now() - interval '40 days', now() - interval '40 days' + interval '5 hours', 'Assistência técnica autorizada', 'Kit de roletes', 680, 5, 'Concluída');
  insert into manutencoes (maquina_id, tipo, problema, abertura, tecnico, custo, status)
  values (maq[6], 'Corretiva', 'Sensor de alimentação com falha intermitente', now() - interval '2 days', 'Assistência técnica autorizada', 0, 'Em andamento');

  -- ocorrências e metas
  insert into metas (alvo, alvo_id, periodo, quantidade) values ('contrato', ct1, 'dia', 4000), ('operador', v_op, 'dia', 6000), ('maquina', maq[1], 'dia', 3000);
  insert into ocorrencias (projeto_id, tipo, descricao, usuario_id)
  values (pj1, 'Documento danificado', 'Caixa com folhas úmidas: separadas para secagem antes da digitalização', v_op);

  -- ================================================================ MEDIÇÕES, NOTAS E FINANCEIRO
  -- faturada: mês passado do contrato 1
  v_med := app.montar_medicao(ct1, (date_trunc('month', current_date) - interval '1 month')::date, (date_trunc('month', current_date) - interval '1 day')::date, 'Manual');
  update medicoes set empenho_id = e1 where id = v_med;
  update medicoes set status = 'Enviada para aprovação' where id = v_med;
  update medicoes set status = 'Aprovada', aprovado_por = v_adm, aprovado_em = now() - interval '6 days' where id = v_med;
  update medicoes set status = 'Liberada para nota' where id = v_med;
  insert into notas_fiscais (medicao_id, cliente_id, numero, serie, data_emissao, codigo_servico, descricao, valor_bruto, valor_retencoes, iss_retido, valor_liquido, status)
  select v_med, cl1, '2025/000412', '1', current_date - 5, '1.03', 'Serviços de digitalização — medição ' || codigo || ' (' || to_char(periodo_inicio, 'MM/YYYY') || ')',
         valor_bruto, retencoes, true, 0, 'Autorizada'
    from medicoes where id = v_med;

  -- aguardando aceite do fiscal: contrato 2
  v_med := app.montar_medicao(ct2, current_date - 60, (date_trunc('month', current_date) - interval '1 day')::date, 'Manual');
  update medicoes set empenho_id = e2 where id = v_med;
  update medicoes set status = 'Enviada para aprovação' where id = v_med;
  update medicoes set status = 'Aprovada', aprovado_por = v_ger, aprovado_em = now() - interval '2 days' where id = v_med;
  update medicoes set status = 'Enviada ao fiscal', enviado_fiscal_em = now() - interval '1 day' where id = v_med;

  -- rascunhos: o gatilho de faturamento (rotina diária, no fim deste script) monta as medições do mês com a produção aprovada

  -- nota antiga do contrato 3 (em atraso)
  insert into notas_fiscais (contrato_id, cliente_id, numero, serie, data_emissao, vencimento, codigo_servico, descricao, valor_bruto, valor_retencoes, valor_liquido, status)
  values (ct3, cl3, '2025/000377', '1', current_date - 48, current_date - 18, '1.03', 'Serviços de digitalização — parcela de setembro', 23800, 1190, 0, 'Autorizada');

  -- contas bancárias e recebimentos anteriores
  insert into contas_bancarias (banco, agencia, conta, descricao, saldo_inicial, data_saldo_inicial)
  values ('Banco Exemplo', '0001', '12345-6', 'Conta movimento', 85000, current_date - 60) returning id into v_banco;
  insert into contas_bancarias (banco, agencia, conta, descricao, saldo_inicial, data_saldo_inicial)
  values ('Banco Exemplo', '0001', '98765-4', 'Aplicação', 40000, current_date - 60);
  insert into contas_receber (cliente_id, contrato_id, descricao, emissao, vencimento, valor, retencoes, valor_liquido, recebido, categoria_id)
  select cl4, ct4, 'Adiantamento de implantação', current_date - 50, current_date - 35, 12000, 0, 12000, 0, id
    from categorias_financeiras where nome = 'Serviços de digitalização';

  -- fornecedores e 10 contas a pagar
  insert into fornecedores (cnpj_cpf, razao_social, email) values ('55666777000105', 'Imobiliária Exemplo Ltda', 'contas@imobiliaria.exemplo.com.br') returning id into v_id; f := f || v_id;
  insert into fornecedores (cnpj_cpf, razao_social) values ('66777888000106', 'Locadora de Scanners Exemplo Ltda') returning id into v_id; f := f || v_id;
  insert into fornecedores (cnpj_cpf, razao_social) values ('77888999000107', 'Assistência Técnica Exemplo ME') returning id into v_id; f := f || v_id;
  insert into fornecedores (cnpj_cpf, razao_social) values ('88999000000108', 'Escritório Contábil Exemplo') returning id into v_id; f := f || v_id;
  for r in select * from (values
      (1, 'Aluguel e condomínio', 'Aluguel do galpão — mês corrente', 0, 6500.00, 'Boleto', 'Mensal'),
      (2, 'Aluguel de máquinas', 'Locação do scanner FJ7700-1001', 3, 1800.00, 'Boleto', 'Mensal'),
      (3, 'Manutenção de máquinas', 'Peças — kit de roletes', -40, 680.00, 'Pix', 'Única'),
      (4, 'Contabilidade e jurídico', 'Honorários contábeis', 5, 1450.00, 'Boleto', 'Mensal'),
      (1, 'Aluguel e condomínio', 'Condomínio do galpão', -3, 920.00, 'Boleto', 'Única'),
      (3, 'Manutenção de máquinas', 'Visita técnica corretiva', 12, 450.00, 'Pix', 'Única'),
      (4, 'Software e internet', 'Link dedicado e nuvem', 8, 780.00, 'Boleto', 'Única'),
      (2, 'Materiais e insumos', 'Caixas-arquivo e insumos de higienização', 0, 1320.00, 'Transferência', 'Única'),
      (4, 'Impostos sobre faturamento', 'DAS — competência anterior', 15, 5400.00, 'Boleto', 'Única'),
      (3, 'Deslocamento e diárias', 'Diárias — equipe na Câmara de Serra Azul', -10, 960.00, 'Pix', 'Única')) x(forn, cat, descr, dias, valor, forma, rec) loop
    insert into contas_pagar (fornecedor_id, categoria_id, descricao, emissao, vencimento, valor, forma_pagamento, recorrencia, aprovado_por, aprovado_em)
    select f[r.forn], c.id, r.descr, current_date - 20, current_date + r.dias, r.valor, r.forma, r.rec, v_adm, now()
      from categorias_financeiras c where c.nome = r.cat;
  end loop;
  -- as vencidas há mais tempo já foram pagas
  insert into movimentos_bancarios (conta_bancaria_id, data, tipo, descricao, valor, conta_pagar_id, conciliado)
  select v_banco, vencimento, 'Pagamento', 'Pagamento — ' || descricao, -valor, id, true from contas_pagar where vencimento < current_date - 5;
  insert into movimentos_bancarios (conta_bancaria_id, data, tipo, descricao, valor, conta_receber_id, conciliado)
  select v_banco, vencimento, 'Recebimento', 'Recebimento — ' || descricao, valor_liquido, id, true from contas_receber where descricao = 'Adiantamento de implantação';

  -- ================================================================ COMERCIAL
  insert into oportunidades (cliente_id, titulo, etapa_funil, valor_estimado, paginas_estimadas, responsavel_id, proximo_passo, data_proximo_passo, ordem) values
    (cl4, 'Digitalização do arquivo administrativo', 'Qualificação', 42000, 180000, v_ger, 'Visita para medir o acervo', current_date + 4, 2),
    (cl2, 'Gestão eletrônica de documentos (GED)', 'Prospecção', 30000, null, v_adm, 'Apresentar a solução de GED', current_date + 10, 2),
    (cl1, 'Ampliação para a Secretaria de Saúde', 'Negociação', 95000, 500000, v_ger, 'Enviar proposta revisada', current_date - 1, 2);
  insert into interacoes (cliente_id, contato_id, tipo, data_hora, resumo, usuario_id)
  values (cl1, k1g, 'Reunião', now() - interval '3 days', 'Alinhamento do cronograma de entrega das caixas da Secretaria de Obras', v_ger),
         (cl4, k4g, 'Ligação', now() - interval '1 day', 'Interesse em digitalizar também o arquivo administrativo', v_ger);

  -- ================================================================ LICITAÇÕES, CERTIDÕES, ATESTADOS
  insert into palavras_chave (termo, peso) select 'arquivo', 10 where not exists (select 1 from palavras_chave where termo = 'arquivo');
  insert into concorrentes (cnpj, razao_social) values ('99000111000109', 'Concorrente Digital Exemplo Ltda') returning id into v_conc1;
  insert into concorrentes (cnpj, razao_social) values ('10111222000110', 'Imagem & Arquivo Exemplo S.A.') returning id into v_conc2;

  -- nova na caixa de entrada
  insert into licitacoes (orgao_nome, uf, cidade, modalidade, criterio, portal, objeto, valor_estimado, paginas_estimadas, data_publicacao, data_abertura, nota_aderencia, status, fonte_id, id_externo)
  values ('Prefeitura Municipal de Rio Claro do Norte', 'MG', 'Rio Claro do Norte', 'Pregão eletrônico', 'Menor preço global', 'PNCP',
          'Contratação de empresa especializada em digitalização e indexação de documentos do arquivo público municipal', 168000, 800000,
          current_date - 1, (current_date + 18 + time '09:00') at time zone 'America/Sao_Paulo', 85, 'Encontrada', (select id from fontes_licitacao where nome ilike '%PNCP%' limit 1), 'exemplo:0001')
  returning id into l1;
  -- em preparação com checklist
  insert into licitacoes (orgao_nome, orgao_cliente_id, uf, cidade, numero_edital, modalidade, criterio, portal, objeto, valor_estimado, paginas_estimadas,
                          data_publicacao, limite_esclarecimento, limite_impugnacao, data_abertura, nota_aderencia, status, responsavel_id)
  values ('Câmara Municipal de Serra Azul', cl2, 'MG', 'Serra Azul', '014/2025', 'Pregão eletrônico', 'Menor preço por item', 'Compras públicas',
          'Digitalização de processos legislativos e implantação de GED', 120000, 450000, current_date - 6, current_date + 3, current_date + 4,
          (current_date + 9 + time '10:00') at time zone 'America/Sao_Paulo', 78, 'Em preparação', v_ger)
  returning id into l2;
  -- sessão amanhã
  insert into licitacoes (orgao_nome, uf, cidade, numero_edital, modalidade, criterio, portal, objeto, valor_estimado, paginas_estimadas, data_abertura,
                          nota_aderencia, status, responsavel_id, preco_ideal, preco_minimo)
  values ('Autarquia Estadual de Previdência (exemplo)', 'MG', 'Belo Horizonte', '090/2025', 'Pregão eletrônico', 'Menor preço global', 'Compras públicas',
          'Digitalização de 1,2 milhão de páginas de processos previdenciários', 228000, 1200000, (current_date + 1 + time '09:00') at time zone 'America/Sao_Paulo',
          90, 'Participar', v_adm, 0.18, 0.16)
  returning id into l3;
  -- ganha
  insert into licitacoes (orgao_nome, uf, cidade, numero_edital, modalidade, portal, objeto, valor_estimado, paginas_estimadas, data_abertura, nota_aderencia,
                          status, responsavel_id, vencedor, valor_vencedor, resultado)
  values ('Consórcio Intermunicipal de Saúde (exemplo)', 'MG', 'Vale Verde', '031/2025', 'Pregão eletrônico', 'Compras públicas',
          'Digitalização de prontuários do consórcio', 90000, 500000, current_date - 20, 82, 'Homologada', v_ger, 'DIGITALGOV', 84500, 'Vencemos com 6% abaixo do estimado')
  returning id into l4;
  -- perdida
  insert into licitacoes (orgao_nome, uf, cidade, numero_edital, modalidade, portal, objeto, valor_estimado, paginas_estimadas, data_abertura, nota_aderencia,
                          status, responsavel_id, vencedor, valor_vencedor, motivo_perda)
  values ('Prefeitura Municipal de Pedra Branca (exemplo)', 'MG', 'Pedra Branca', '055/2025', 'Pregão eletrônico', 'Compras públicas',
          'Digitalização do arquivo de obras', 60000, 300000, current_date - 35, 70, 'Perdida', v_ger, 'Concorrente Digital Exemplo Ltda', 41000,
          'Preço: vencedor ofertou R$ 0,137 por página')
  returning id into l5;
  insert into lances (licitacao_id, nosso, valor, data_hora) values (l5, true, 52000, now() - interval '35 days'), (l5, true, 46500, now() - interval '35 days' + interval '6 minutes');
  insert into lances (licitacao_id, nosso, concorrente_id, valor, data_hora) values
    (l5, false, v_conc1, 49000, now() - interval '35 days' + interval '3 minutes'), (l5, false, v_conc1, 41000, now() - interval '35 days' + interval '9 minutes'),
    (l4, false, v_conc2, 87000, now() - interval '20 days');
  insert into lances (licitacao_id, nosso, valor, data_hora) values (l4, true, 84500, now() - interval '20 days' + interval '4 minutes');
  insert into analises_edital (licitacao_id, resumo, exigencias, riscos, criterios_nota, origem)
  values (l2, 'Digitalização de cerca de 450 mil páginas de processos legislativos com implantação de GED. Execução na sede da Câmara em até 8 meses.',
          '[{"item": "Atestado de 200 mil páginas digitalizadas", "categoria": "Técnica", "atendemos": "Sim"},
            {"item": "Balanço patrimonial do último exercício", "categoria": "Econômica", "atendemos": "Sim"},
            {"item": "Visita técnica obrigatória", "categoria": "Técnica", "atendemos": "Verificar"}]',
          '[{"risco": "Execução na sede do cliente exige deslocamento diário", "gravidade": "Média"}]',
          '{"nota_ia": 78, "justificativa": "Objeto aderente; exige GED além da digitalização"}', 'regras');
  -- certidões (1 vencendo em breve)
  insert into certidoes (tipo, orgao_emissor, numero, emissao, validade) values
    ('CND Federal (Receita/PGFN)', 'Receita Federal', 'EX-0001-2025', current_date - 100, current_date + 80),
    ('CND Estadual', 'Secretaria da Fazenda', 'EX-0002-2025', current_date - 30, current_date + 60),
    ('CND Municipal', 'Prefeitura de Belo Horizonte', 'EX-0003-2025', current_date - 80, current_date + 6),
    ('CRF — FGTS', 'Caixa', 'EX-0004-2025', current_date - 10, current_date + 20),
    ('CNDT — Trabalhista', 'TST', 'EX-0005-2025', current_date - 20, current_date + 160),
    ('Certidão de falência', 'TJMG', 'EX-0006-2025', current_date - 15, current_date + 75);
  -- atestados
  insert into atestados (cliente_id, contrato_id, objeto, paginas_atestadas, periodo_inicio, periodo_fim, status) values
    (cl1, null, 'Digitalização de 350 mil páginas do acervo histórico (contrato anterior)', 350000, current_date - 900, current_date - 560, 'Emitido'),
    (cl2, null, 'Digitalização e indexação de atas legislativas', 120000, current_date - 700, current_date - 520, 'Emitido'),
    (cl3, null, 'Digitalização de prontuários funcionais', 210000, current_date - 800, current_date - 400, 'Emitido');

  -- ================================================================ RENOVAÇÃO, TAREFAS, AGENDA, PORTAL
  perform app.gerar_renovacao(ct3, 'Vigência');
  insert into tarefas (titulo, descricao, tabela, registro_id, responsavel_id, prazo, prioridade, origem) values
    ('Conferir boletim de medição de Serra Azul', 'Fiscal pediu a produção por dia e por máquina', 'contratos', ct2, v_ger, current_date + 1, 'Alta', 'manual'),
    ('Separar caixas da remessa 2 de Vale Verde', null, 'contratos', ct1, v_op, current_date, 'Média', 'manual'),
    ('Renovar certidão municipal', 'Vence em 6 dias', 'certidoes', null, v_adm, current_date + 3, 'Crítica', 'manual');
  insert into eventos_agenda (titulo, tipo, inicio, fim, participantes, local) values
    ('Visita técnica — Hospital Bom Pastor', 'Visita', (current_date + 2 + time '14:00') at time zone 'America/Sao_Paulo', (current_date + 2 + time '16:00') at time zone 'America/Sao_Paulo', array[v_ger], 'Rua das Acácias, 900'),
    ('Visita ao projeto — Arquivo Municipal de Vale Verde', 'Entrega', (current_date + 5 + time '10:00') at time zone 'America/Sao_Paulo', null, array[v_ger, v_op], 'Arquivo Municipal');
  insert into usuarios_portal (cliente_id, nome, email) values (cl2, 'Diego Souza (fiscal)', 'fiscal@serraazul.exemplo.leg.br');
  insert into solicitacoes_portal (cliente_id, contrato_id, assunto, mensagem)
  values (cl2, ct2, 'Retirada de nova remessa', 'Temos mais 6 caixas de processos de 2019 prontas para envio. Podem agendar a retirada?');

  -- ================================================================ ROTINAS (geram os avisos iniciais)
  perform app.executar_rotina('contratos');
  perform app.executar_rotina('faturamento');
  perform app.executar_rotina('operacao');
  perform app.executar_rotina('licitacoes');
  perform app.executar_rotina('financeiro');
end $$;
