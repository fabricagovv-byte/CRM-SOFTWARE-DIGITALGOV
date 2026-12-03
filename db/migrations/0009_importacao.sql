-- 0009: apoio ao agendador e à importação (implantação).

create function app.ultimas_execucoes() returns table (rotina text, inicio timestamptz)
language sql stable security definer set search_path = public, pg_temp as $$
  select rotina, max(inicio) from app.execucoes_rotina group by 1
$$;
grant execute on function app.ultimas_execucoes() to dg_app;

-- boletim de medição para o portal do cliente (só medições do próprio cliente já enviadas ao fiscal)
create function app.portal_boletim(p_token text, p_medicao uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare u usuarios_portal := app.portal_sessao(p_token); v jsonb;
begin
  select jsonb_build_object(
    'medicao', to_jsonb(x),
    'itens', coalesce((select jsonb_agg(jsonb_build_object('descricao', i.descricao, 'quantidade', i.quantidade,
                         'valor_unitario', i.valor_unitario, 'valor_total', i.total) order by i.criado_em)
                         from itens_medicao i where i.medicao_id = x.id and not i.arquivado), '[]'),
    'modelo', (select conteudo from modelos_relatorio where chave = 'boletim_medicao' and not arquivado),
    'nome', (select nome from modelos_relatorio where chave = 'boletim_medicao' and not arquivado))
  into v
  from (select m.*, ct.numero contrato_numero, ct.objeto, cl.razao_social, cl.cnpj_cpf, e.numero empenho_numero, s.paginas_totais, s.saldo_paginas,
               (select sum(m2.paginas) from medicoes m2 where m2.contrato_id = m.contrato_id and m2.status <> 'Cancelada' and not m2.arquivado
                   and (m2.periodo_fim, m2.criado_em) <= (m.periodo_fim, m.criado_em)) acumulado,
               (select nome from contatos where id = ct.fiscal_contato_id) fiscal
          from medicoes m join contratos ct on ct.id = m.contrato_id join clientes cl on cl.id = ct.cliente_id
          left join empenhos e on e.id = m.empenho_id left join contratos_saldo s on s.id = ct.id
         where m.id = p_medicao and ct.cliente_id = u.cliente_id and not m.arquivado
           and m.status in ('Enviada ao fiscal', 'Aceita pelo fiscal', 'Contestada', 'Liberada para nota', 'Faturada', 'Paga')) x;
  if v is null then perform app.erro('Medição não encontrada'); end if;
  return v;
end $$;
grant execute on function app.portal_boletim(text, uuid) to dg_app;
