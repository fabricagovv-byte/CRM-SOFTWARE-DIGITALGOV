// Dashboard por perfil (Módulo 1). Tudo calculado no banco e filtrado por RLS: cada perfil recebe só os blocos que pode ver.
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Banknote, CalendarClock, FileText, Gauge, KeyRound, MapPin, ShieldAlert, TrendingDown, TrendingUp, Users, Wallet } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, qs } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtData, fmtDataHora, fmtMoeda, fmtNumero, NOMES_ACAO, tempoRelativo } from '../lib/formato';
import { Barras, Linhas, Progresso } from '../components/Graficos';
import { SelecaoRef } from '../components/SelecaoRef';
import { Botao, CabecalhoPagina, Campo, Cartao, cx, Entrada, ErroCaixa, Esqueleto, Etiqueta, Indicador, Vazio } from '../components/ui';
import { rotaDoRegistro } from './Comunicacao';

interface Aviso { id: string; tipo: string; prioridade: string; mensagem: string; tabela: string | null; registro_id: string | null; criado_em: string }
interface Dados {
  perfil: string; meta_diaria_paginas: number | null; meus_acessos_hoje: number;
  usuarios?: { ativos: number; inativos: number; bloqueados: number; adm_sem_2fa: number; convidados: number };
  alteracoes_hoje?: number; falhas_login_24h?: number;
  por_perfil?: { perfil: string; n: number }[];
  atividade_recente?: { id: number; data_hora: string; usuario: string; tabela: string; acao: string; descricao: string | null }[];
  acessos_por_dia?: { dia: string; acessos: number }[];
  producao: { hoje: number; meta_dia: number; por_dia: { dia: string; paginas: number; meta: number }[] };
  meus_projetos?: { id: string; nome: string; cidade: string; uf: string; meta_diaria: number | null; paginas_hoje: number; contrato: string; minhas_hoje: number }[];
  minhas_tarefas?: { id: string; titulo: string; prazo: string | null; prioridade: string; status: string; atrasada: boolean }[];
  meus_avisos?: Aviso[];
  producao_maquina?: { maquina: string; paginas: number }[];
  producao_operador?: { operador: string; paginas: number; meta_dia: number | null }[];
  saldos_contratos?: { id: string; codigo: string; numero: string; cliente: string; pct_consumido: number; saldo_paginas: number; paginas_totais: number; previsao_termino: string | null; dias_para_vencer: number | null }[];
  producao_projetos?: { id: string; nome: string; cidade: string; uf: string; meta_diaria: number | null; paginas_hoje: number; media_diaria: number | null; paginas: number }[];
  medicoes_aprovar?: { id: string; codigo: string; contrato: string; periodo_fim: string; valor_bruto: number; status: string }[];
  licitacoes_semana?: { id: string; codigo: string; orgao_nome: string; objeto: string; data_abertura: string; status: string }[];
  avisos_criticos?: Aviso[];
  paginas_mes?: number; variacao_mes_pct?: number | null;
  faturamento_12m?: { mes: string; valor: number }[]; faturado_mes?: number;
  a_faturar?: { valor: number; paginas: number };
  a_receber?: { a_receber: number; em_atraso: number } | null;
  receita_despesa?: { mes: string; receita: number; despesa: number }[];
  top_margem?: { codigo: string; numero: string; margem: number; margem_pct: number }[];
  faturas_vencidas?: { id: string; cliente: string; descricao: string; vencimento: string; saldo: number }[];
  saldo_caixa?: number; margem_media?: number | null;
}

const saudacao = () => { const h = new Date().getHours(); return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'; };
const MES = (m: string) => new Date(`${m}-15T12:00:00`).toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '');
const n = (v: unknown) => Number(v ?? 0);

/** Barras horizontais com rótulo e valor em texto (ranking). */
function Ranking({ itens }: { itens: { rotulo: string; valor: number; detalhe?: string }[] }) {
  if (!itens.length) return <Vazio titulo="Sem produção no período" />;
  const max = Math.max(...itens.map((i) => i.valor), 1);
  return (
    <ul className="space-y-2">
      {itens.map((i) => (
        <li key={i.rotulo}>
          <div className="mb-0.5 flex justify-between gap-2 text-sm"><span className="truncate">{i.rotulo}</span><span className="num shrink-0 font-medium">{fmtNumero(i.valor)}{i.detalhe && <span className="ml-1 text-xs font-normal texto-sec">{i.detalhe}</span>}</span></div>
          <div className="h-2 rounded bg-slate-100 dark:bg-slate-800"><div className="h-2 rounded-r bg-[#257de0] dark:bg-[#338ced]" style={{ width: `${(i.valor / max) * 100}%` }} /></div>
        </li>
      ))}
    </ul>
  );
}

function ListaAvisos({ avisos }: { avisos: Aviso[] }) {
  if (!avisos.length) return <Vazio titulo="Nenhum aviso pendente" />;
  return (
    <ul className="divide-y divide-borda text-sm dark:divide-slate-800">
      {avisos.map((a) => {
        const rota = rotaDoRegistro(a.tabela, a.registro_id);
        return (
          <li key={a.id} className="flex items-start gap-2 py-2">
            <Etiqueta cor={a.prioridade === 'Crítica' ? 'vermelho' : a.prioridade === 'Alta' ? 'laranja' : 'cinza'}>{a.prioridade}</Etiqueta>
            <span className="min-w-0 flex-1">{rota ? <Link to={rota} className="hover:underline">{a.mensagem}</Link> : a.mensagem}
              <span className="block text-xs texto-sec">{tempoRelativo(a.criado_em)}</span></span>
          </li>
        );
      })}
    </ul>
  );
}

function BlocoProducao({ d }: { d: Dados }) {
  const nav = useNavigate();
  const p = d.producao;
  return (
    <Cartao titulo="Produção diária (páginas)" acoes={<Botao variante="fantasma" tamanho="sm" onClick={() => nav('/producao')}>Abrir produção</Botao>}>
      <Barras unidade="página(s)" dados={p.por_dia.map((x) => ({ rotulo: x.dia.slice(8, 10), detalhe: fmtData(x.dia), valor: n(x.paginas), meta: n(x.meta) || undefined }))} />
      {p.meta_dia > 0 && <p className="mt-2 text-xs texto-sec">Linha tracejada: meta diária de {fmtNumero(p.meta_dia)} páginas.</p>}
    </Cartao>
  );
}

function PainelSuporte({ d }: { d: Dados }) {
  const nav = useNavigate();
  const pct = d.producao.meta_dia ? Math.round((d.producao.hoje * 100) / d.producao.meta_dia) : null;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Indicador rotulo="Minha produção hoje" valor={`${fmtNumero(d.producao.hoje)} pág.`} icone={<Gauge className="h-4 w-4" />}
          detalhe={d.producao.meta_dia ? `Meta ${fmtNumero(d.producao.meta_dia)} · ${pct}%` : 'Meta não definida'}
          tom={pct === null ? undefined : pct >= 100 ? 'ok' : pct < 50 && new Date().getHours() >= 14 ? 'alerta' : undefined} />
        <Indicador rotulo="Meus projetos" valor={fmtNumero(d.meus_projetos?.length)} icone={<MapPin className="h-4 w-4" />} aoClicar={() => nav('/producao/lancar')} />
        <Indicador rotulo="Tarefas abertas" valor={fmtNumero(d.minhas_tarefas?.length)} icone={<CalendarClock className="h-4 w-4" />}
          detalhe={`${d.minhas_tarefas?.filter((t) => t.atrasada).length ?? 0} atrasada(s)`} tom={d.minhas_tarefas?.some((t) => t.atrasada) ? 'alerta' : undefined} aoClicar={() => nav('/tarefas')} />
        <button onClick={() => nav('/producao/lancar')} className="rounded-xl bg-primaria px-4 py-4 text-base font-semibold text-white hover:bg-primaria-hover">Lançar produção</button>
      </div>
      <BlocoProducao d={d} />
      <div className="grid gap-4 lg:grid-cols-3">
        <Cartao titulo="Meus projetos hoje" corpo={false}>
          {!d.meus_projetos?.length ? <Vazio titulo="Você não está em nenhuma equipe de projeto" /> : (
            <ul className="divide-y divide-borda dark:divide-slate-800">
              {d.meus_projetos.map((p) => (
                <li key={p.id}><Link to={`/producao/lancar?projeto=${p.id}`} className="block px-4 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800">
                  <div className="flex justify-between gap-2 text-sm"><b className="font-medium">{p.cidade}/{p.uf}</b><span className="num">{fmtNumero(p.paginas_hoje)}{p.meta_diaria ? ` / ${fmtNumero(p.meta_diaria)}` : ''}</span></div>
                  <p className="text-xs texto-sec">{p.nome} · {p.contrato} · eu: {fmtNumero(p.minhas_hoje)} pág.</p>
                </Link></li>
              ))}
            </ul>
          )}
        </Cartao>
        <Cartao titulo="Minhas tarefas" corpo={false}>
          {!d.minhas_tarefas?.length ? <Vazio titulo="Nenhuma tarefa aberta" /> : (
            <ul className="divide-y divide-borda dark:divide-slate-800">
              {d.minhas_tarefas.map((t) => (
                <li key={t.id} className="px-4 py-2.5 text-sm"><Link to="/tarefas" className="hover:underline">{t.titulo}</Link>
                  <p className={cx('text-xs', t.atrasada ? 'font-medium text-red-600' : 'texto-sec')}>{t.prazo ? `Prazo ${fmtData(t.prazo)}` : 'Sem prazo'}{t.atrasada && ' · atrasada'} · {t.prioridade}</p></li>
              ))}
            </ul>
          )}
        </Cartao>
        <Cartao titulo="Avisos"><ListaAvisos avisos={d.meus_avisos ?? []} /></Cartao>
      </div>
    </div>
  );
}

function PainelGestao({ d }: { d: Dados }) {
  const nav = useNavigate();
  const fin = d.faturamento_12m !== undefined;
  const var_ = d.variacao_mes_pct;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
        <Indicador rotulo="Produção hoje" valor={`${fmtNumero(d.producao.hoje)} pág.`} icone={<Gauge className="h-4 w-4" />}
          detalhe={d.producao.meta_dia ? `Meta ${fmtNumero(d.producao.meta_dia)}` : 'Sem meta ativa'} aoClicar={() => nav('/producao')} />
        <Indicador rotulo="Páginas no mês" valor={fmtNumero(d.paginas_mes)} icone={var_ != null && var_ < 0 ? <TrendingDown className="h-4 w-4" /> : <TrendingUp className="h-4 w-4" />}
          detalhe={var_ == null ? 'Sem base no mês anterior' : `${var_ > 0 ? '+' : ''}${fmtNumero(var_)}% vs. mesmo período do mês anterior`}
          tom={var_ != null && var_ < -10 ? 'alerta' : undefined} />
        <Indicador rotulo="A faturar" valor={fmtMoeda(d.a_faturar?.valor)} icone={<FileText className="h-4 w-4" />}
          detalhe={`${fmtNumero(d.a_faturar?.paginas)} páginas produzidas sem nota`} aoClicar={() => nav('/medicoes')} />
        {fin && <Indicador rotulo="Faturado no mês" valor={fmtMoeda(d.faturado_mes)} icone={<Banknote className="h-4 w-4" />} aoClicar={() => nav('/notas')} />}
        {d.a_receber && <Indicador rotulo="A receber" valor={fmtMoeda(d.a_receber.a_receber)} icone={<Wallet className="h-4 w-4" />}
          detalhe={n(d.a_receber.em_atraso) ? `${fmtMoeda(d.a_receber.em_atraso)} em atraso` : 'Nada em atraso'} tom={n(d.a_receber.em_atraso) ? 'critico' : 'ok'} aoClicar={() => nav('/receber')} />}
        {d.saldo_caixa !== undefined && <Indicador rotulo="Saldo em caixa" valor={fmtMoeda(d.saldo_caixa)} detalhe={d.margem_media != null ? `Margem média ${fmtNumero(d.margem_media)}%` : undefined}
          tom={d.saldo_caixa < 0 ? 'critico' : undefined} aoClicar={() => nav('/caixa')} />}
      </div>

      {(d.avisos_criticos?.length ?? 0) > 0 && (
        <Cartao titulo={<span className="inline-flex items-center gap-2"><AlertTriangle className="h-4 w-4 text-red-600" />Avisos críticos e altos</span>}
          acoes={<Botao variante="fantasma" tamanho="sm" onClick={() => nav('/avisos')}>Central de avisos</Botao>}>
          <ListaAvisos avisos={d.avisos_criticos!} />
        </Cartao>
      )}

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="xl:col-span-2"><BlocoProducao d={d} /></div>
        <Cartao titulo="Produção por projeto hoje" acoes={<Botao variante="fantasma" tamanho="sm" onClick={() => nav('/projetos')}>Projetos</Botao>}>
          {!d.producao_projetos?.length ? <Vazio titulo="Nenhum projeto em andamento" /> : (
            <ul className="space-y-2">
              {d.producao_projetos.map((p) => {
                const pct = p.meta_diaria ? Math.min(100, (Number(p.paginas_hoje) / p.meta_diaria) * 100) : null;
                return (
                  <li key={p.id}><button onClick={() => nav(`/projetos/${p.id}`)} className="w-full rounded-md px-2 py-1.5 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-800">
                    <span className="flex justify-between gap-2"><span className="truncate"><b className="font-medium">{p.cidade}/{p.uf}</b> <span className="texto-sec">{p.nome}</span></span>
                      <span className="num shrink-0">{fmtNumero(p.paginas_hoje)}{p.meta_diaria ? <span className="text-xs texto-sec"> / {fmtNumero(p.meta_diaria)}</span> : null}</span></span>
                    {pct !== null && <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"><span className={cx('block h-full', pct >= 100 ? 'bg-emerald-500' : pct >= 60 ? 'bg-indigo-500' : 'bg-orange-500')} style={{ width: `${pct}%` }} /></span>}
                  </button></li>
                );
              })}
            </ul>
          )}
        </Cartao>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Cartao titulo="Produção por máquina (período)"><Ranking itens={(d.producao_maquina ?? []).map((x) => ({ rotulo: x.maquina, valor: n(x.paginas) }))} /></Cartao>
        <Cartao titulo="Produção por operador (período)"><Ranking itens={(d.producao_operador ?? []).map((x) => ({ rotulo: x.operador, valor: n(x.paginas), detalhe: x.meta_dia ? `meta ${fmtNumero(x.meta_dia)}/dia` : undefined }))} /></Cartao>
      </div>

      <Cartao titulo="Saldo dos contratos ativos (mais consumidos primeiro)" corpo={false} acoes={<Botao variante="fantasma" tamanho="sm" onClick={() => nav('/contratos')}>Todos os contratos</Botao>}>
        {!d.saldos_contratos?.length ? <Vazio titulo="Nenhum contrato ativo" /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-borda text-left text-xs uppercase tracking-wide texto-sec dark:border-slate-800">
                <th className="px-4 py-2 font-medium">Contrato</th><th className="px-4 py-2 font-medium">Cliente</th><th className="w-56 px-4 py-2 font-medium">Consumo</th>
                <th className="px-4 py-2 text-right font-medium">Saldo (pág.)</th><th className="px-4 py-2 font-medium">Previsão de término</th><th className="px-4 py-2 text-right font-medium">Vence em</th>
              </tr></thead>
              <tbody>
                {d.saldos_contratos.map((s) => (
                  <tr key={s.id} onClick={() => nav(`/contratos/${s.id}`)} className="cursor-pointer border-b border-borda hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/60">
                    <td className="px-4 py-2 font-medium">{s.codigo}<span className="block text-xs font-normal texto-sec">{s.numero}</span></td>
                    <td className="px-4 py-2">{s.cliente}</td>
                    <td className="px-4 py-2"><Progresso pct={s.pct_consumido} /></td>
                    <td className="num px-4 py-2 text-right">{fmtNumero(s.saldo_paginas)}</td>
                    <td className="px-4 py-2">{s.previsao_termino ? fmtData(s.previsao_termino) : '—'}</td>
                    <td className={cx('num px-4 py-2 text-right', s.dias_para_vencer != null && s.dias_para_vencer <= 60 && 'font-medium text-orange-700 dark:text-orange-300')}>{s.dias_para_vencer == null ? '—' : `${s.dias_para_vencer} dias`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Cartao>

      <div className="grid gap-4 lg:grid-cols-2">
        <Cartao titulo="Medições aguardando aprovação" corpo={false}>
          {!d.medicoes_aprovar?.length ? <Vazio titulo="Nada aguardando" /> : (
            <ul className="divide-y divide-borda dark:divide-slate-800">
              {d.medicoes_aprovar.map((m) => (
                <li key={m.id}><Link to={`/medicoes/${m.id}`} className="flex items-center justify-between gap-2 px-4 py-2.5 text-sm hover:bg-slate-50 dark:hover:bg-slate-800">
                  <span><b className="font-medium">{m.codigo}</b> <span className="texto-sec">· {m.contrato} · até {fmtData(m.periodo_fim)}</span></span>
                  <span className="flex items-center gap-2">{fin && <span className="num">{fmtMoeda(m.valor_bruto)}</span>}<Etiqueta>{m.status}</Etiqueta></span>
                </Link></li>
              ))}
            </ul>
          )}
        </Cartao>
        <Cartao titulo="Licitações nos próximos 7 dias" corpo={false}>
          {!d.licitacoes_semana?.length ? <Vazio titulo="Nenhuma sessão nesta semana" /> : (
            <ul className="divide-y divide-borda dark:divide-slate-800">
              {d.licitacoes_semana.map((l) => (
                <li key={l.id}><Link to={`/licitacoes/${l.id}`} className="block px-4 py-2.5 text-sm hover:bg-slate-50 dark:hover:bg-slate-800">
                  <div className="flex justify-between gap-2"><b className="truncate font-medium">{l.orgao_nome}</b><span className="shrink-0 text-xs font-medium">{fmtDataHora(l.data_abertura)}</span></div>
                  <p className="truncate text-xs texto-sec">{l.codigo} · {l.status} · {l.objeto}</p>
                </Link></li>
              ))}
            </ul>
          )}
        </Cartao>
      </div>

      {(fin || (d.receita_despesa?.length ?? 0) > 0) && (
        <div className="grid gap-4 lg:grid-cols-2">
          {fin && (
            <Cartao titulo="Faturamento (notas autorizadas, 12 meses)">
              <Barras dados={d.faturamento_12m!.map((x) => ({ rotulo: MES(x.mes), detalhe: fmtMoeda(x.valor), valor: n(x.valor) }))} />
            </Cartao>
          )}
          {(d.receita_despesa?.length ?? 0) > 0 && (
            <Cartao titulo="Receita recebida × despesas (6 meses)">
              <Linhas rotulos={d.receita_despesa!.map((x) => MES(x.mes))} formatar={(v) => fmtMoeda(v)}
                series={[{ nome: 'Receita', valores: d.receita_despesa!.map((x) => n(x.receita)) }, { nome: 'Despesa', valores: d.receita_despesa!.map((x) => n(x.despesa)) }]} />
            </Cartao>
          )}
        </div>
      )}

      {((d.top_margem?.length ?? 0) > 0 || (d.faturas_vencidas?.length ?? 0) > 0) && (
        <div className="grid gap-4 lg:grid-cols-2">
          {(d.top_margem?.length ?? 0) > 0 && (
            <Cartao titulo="Contratos com maior margem" acoes={<Botao variante="fantasma" tamanho="sm" onClick={() => nav('/dre')}>Ver DRE</Botao>}>
              <ul className="space-y-1.5 text-sm">
                {d.top_margem!.map((m) => <li key={m.codigo} className="flex justify-between"><span>{m.codigo} <span className="texto-sec">· {m.numero}</span></span><span className="num">{fmtMoeda(m.margem)} <b className="font-semibold">({fmtNumero(m.margem_pct)}%)</b></span></li>)}
              </ul>
            </Cartao>
          )}
          {(d.faturas_vencidas?.length ?? 0) > 0 && (
            <Cartao titulo="Faturas vencidas" corpo={false}>
              <ul className="divide-y divide-borda dark:divide-slate-800">
                {d.faturas_vencidas!.map((x) => (
                  <li key={x.id}><Link to={`/receber/${x.id}`} className="flex justify-between gap-2 px-4 py-2.5 text-sm hover:bg-slate-50 dark:hover:bg-slate-800">
                    <span className="min-w-0"><b className="font-medium">{x.cliente}</b><span className="block truncate text-xs texto-sec">{x.descricao} · venceu {fmtData(x.vencimento)}</span></span>
                    <span className="num shrink-0 font-medium text-red-700 dark:text-red-300">{fmtMoeda(x.saldo)}</span>
                  </Link></li>
                ))}
              </ul>
            </Cartao>
          )}
        </div>
      )}
    </div>
  );
}

function PainelAdmUsuarios({ d }: { d: Dados }) {
  const nav = useNavigate();
  if (!d.usuarios) return null;
  return (
    <details className="cartao">
      <summary className="cursor-pointer select-none px-4 py-3 text-sm font-semibold">Usuários, acessos e segurança</summary>
      <div className="space-y-4 border-t border-borda p-4 dark:border-slate-800">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Indicador rotulo="Usuários ativos" valor={fmtNumero(d.usuarios.ativos)} icone={<Users className="h-4 w-4" />}
            detalhe={d.por_perfil?.map((p) => `${p.n} ${p.perfil}`).join(' · ')} aoClicar={() => nav('/usuarios?situacao=Ativo')} />
          <Indicador rotulo="Aguardando 1º acesso" valor={fmtNumero(d.usuarios.convidados)} icone={<KeyRound className="h-4 w-4" />}
            tom={d.usuarios.convidados ? 'alerta' : undefined} aoClicar={() => nav('/usuarios?situacao=Convidado')} />
          <Indicador rotulo="Falhas de login (24 h)" valor={fmtNumero(d.falhas_login_24h)} icone={<ShieldAlert className="h-4 w-4" />}
            tom={d.falhas_login_24h ? 'alerta' : 'ok'} detalhe={d.usuarios.bloqueados ? `${d.usuarios.bloqueados} bloqueado(s)` : 'Nenhum bloqueado'}
            aoClicar={() => nav('/auditoria?acao=login_falha')} />
          <Indicador rotulo="Alterações hoje" valor={fmtNumero(d.alteracoes_hoje)} detalhe="Registradas na auditoria"
            aoClicar={() => nav(`/auditoria?de=${new Date().toISOString().slice(0, 10)}`)} />
        </div>
        {d.usuarios.adm_sem_2fa > 0 && (
          <div className="flex items-center gap-2 rounded-lg border border-orange-200 bg-orange-50 px-4 py-3 text-sm text-orange-800 dark:border-orange-900 dark:bg-orange-950 dark:text-orange-200">
            <AlertTriangle className="h-4 w-4 shrink-0" /> {d.usuarios.adm_sem_2fa} administrador(es) ainda sem 2 fatores: será exigido no próximo acesso.
          </div>
        )}
        <div className="grid gap-4 lg:grid-cols-5">
          <div className="lg:col-span-3">
            <p className="mb-2 text-sm font-medium">Acessos por dia (14 dias)</p>
            <Barras unidade="acesso(s)" aoClicar={(p) => nav(`/auditoria?acao=login&de=${p.detalhe}&ate=${p.detalhe}`)}
              dados={(d.acessos_por_dia ?? []).map((x) => ({ rotulo: x.dia.slice(8, 10), detalhe: x.dia, valor: x.acessos }))} />
          </div>
          <div className="lg:col-span-2">
            <p className="mb-2 text-sm font-medium">Atividade recente</p>
            <ul className="space-y-2.5 text-sm">
              {d.atividade_recente?.map((a) => (
                <li key={a.id} className="flex items-start justify-between gap-3">
                  <span className="min-w-0"><Etiqueta>{NOMES_ACAO[a.acao] ?? a.acao}</Etiqueta> <b className="font-medium">{a.usuario}</b>
                    <span className="block truncate text-xs texto-sec">{a.tabela}{a.descricao ? ` · ${a.descricao}` : ''}</span></span>
                  <span className="shrink-0 text-xs texto-sec">{tempoRelativo(a.data_hora)}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </details>
  );
}

export function Dashboard() {
  const { sessao } = useAuth();
  const u = sessao!.usuario;
  const hojeIso = new Date().toISOString().slice(0, 10);
  const padrao = { inicio: hojeIso.slice(0, 8) + '01', fim: hojeIso, cliente: '', contrato: '' };
  const [f, setF] = useState(padrao);
  const filtro = qs(f);
  const r = useQuery({ queryKey: ['dashboard', filtro], queryFn: () => api.get<Dados>(`/api/dashboard${filtro}`), refetchInterval: 60_000 });
  const titulo = u.perfil === 'SUPORTE' ? 'Meu dia' : u.perfil === 'GERENTE' ? 'Operação e comercial' : 'Visão geral da empresa';
  const hoje = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });
  const suporte = u.perfil === 'SUPORTE';
  const alterado = JSON.stringify(f) !== JSON.stringify(padrao);

  return (
    <>
      <CabecalhoPagina titulo={titulo}>
        <p className="mt-1 text-sm texto-sec">{saudacao()}, {u.nome.split(' ')[0]} · {hoje}</p>
      </CabecalhoPagina>
      {!suporte && (
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <Campo rotulo="De"><Entrada type="date" value={f.inicio} onChange={(e) => setF({ ...f, inicio: e.target.value })} /></Campo>
          <Campo rotulo="Até"><Entrada type="date" value={f.fim} onChange={(e) => setF({ ...f, fim: e.target.value })} /></Campo>
          <div className="w-60"><Campo rotulo="Cliente"><SelecaoRef recurso="clientes" valor={f.cliente || null} onChange={(v) => setF({ ...f, cliente: v ?? '', contrato: '' })} placeholder="Todos" /></Campo></div>
          <div className="w-60"><Campo rotulo="Contrato"><SelecaoRef recurso="contratos" valor={f.contrato || null} onChange={(v) => setF({ ...f, contrato: v ?? '' })} placeholder="Todos" /></Campo></div>
          {alterado && <Botao variante="fantasma" onClick={() => setF(padrao)}>Limpar filtros</Botao>}
        </div>
      )}
      {r.error ? <ErroCaixa erro={r.error} /> : !r.data ? <Esqueleto linhas={6} colunas={4} /> : (
        <div className="space-y-4">
          {suporte ? <PainelSuporte d={r.data} /> : <PainelGestao d={r.data} />}
          <PainelAdmUsuarios d={r.data} />
        </div>
      )}
    </>
  );
}
