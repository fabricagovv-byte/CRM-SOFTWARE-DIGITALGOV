// Módulos 6 e 7: Máquinas e Produção (lançar por projeto + dia + máquinas, e painel de produtividade).
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera, MapPin, ScanLine } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, qs } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { fmtData, fmtNumero } from '../../lib/formato';
import { DetalheCadastro, PainelCadastro, PaginaCadastro } from '../../components/Cadastro';
import { Barras } from '../../components/Graficos';
import { SelecaoRef } from '../../components/SelecaoRef';
import {
  Abas, Botao, CabecalhoPagina, Campo, Cartao, cx, Entrada, ErroCaixa, Esqueleto, Indicador, Selecao, useToast, Vazio,
} from '../../components/ui';

// ================================================================ MÁQUINAS
export function PaginaMaquinas() {
  return <PaginaCadastro recurso="maquinas" caminho={[{ rotulo: 'Operação' }, { rotulo: 'Máquinas' }]} />;
}

function ProducaoMaquina({ id }: { id: string }) {
  const r = useQuery({ queryKey: ['maq-prod', id], queryFn: () => api.get<{ dia: string; paginas: number }[]>(`/api/maquinas/${id}/producao`) });
  if (!r.data) return <Esqueleto linhas={4} colunas={2} />;
  return <Barras unidade="páginas" dados={r.data.map((d) => ({ rotulo: d.dia.slice(8, 10), detalhe: fmtData(d.dia.slice(0, 10)), valor: Number(d.paginas) }))} />;
}

function LeituraPorFoto({ id }: { id: string }) {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [lendo, setLendo] = useState(false);
  const [inicial, setInicial] = useState<Record<string, unknown> | null>(null);
  const [nota, setNota] = useState<string>('');
  const ia = useQuery({ queryKey: ['ia-status'], queryFn: () => api.get<{ ativa: boolean }>('/api/ia/status') });
  async function enviar(f: File) {
    setLendo(true);
    try {
      const fd = new FormData(); fd.append('arquivo', f);
      const r = await api.post<{ leitura: number | null; confianca: number; observacao: string; alerta: string | null }>(`/api/maquinas/${id}/leitura-foto`, fd);
      if (r.leitura == null) { toast(`Não foi possível ler: ${r.observacao}`, 'erro'); return; }
      setNota([`Lido pela IA: ${fmtNumero(r.leitura)} (confiança ${Math.round(r.confianca * 100)}%)`, r.alerta].filter(Boolean).join('. '));
      setInicial({ leitura: r.leitura, data: new Date().toISOString().slice(0, 10) });
    } catch (e) { toast((e as Error).message, 'erro'); } finally { setLendo(false); }
  }
  return (
    <>
      <Botao variante="secundario" icone={<Camera className="h-4 w-4" />} carregando={lendo} disabled={!ia.data?.ativa}
        title={ia.data?.ativa ? 'Tire uma foto do visor do contador' : 'Leitura por IA desligada'} onClick={() => input.current?.click()}>Leitura por foto</Botao>
      <input ref={input} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) enviar(f); e.target.value = ''; }} />
      <PainelCadastro recurso="leituras" aberto={!!inicial} aoFechar={() => setInicial(null)} inicial={{ maquina_id: id, ...inicial }} fixos={['maquina_id']}
        titulo="Confirmar leitura do contador" />
      {inicial && nota && <div className="fixed bottom-4 left-1/2 z-[60] -translate-x-1/2 rounded-lg bg-violet-700 px-4 py-2 text-sm text-white shadow-lg">{nota}</div>}
    </>
  );
}

export function DetalheMaquina() {
  const { id } = useParams() as { id: string };
  return (
    <DetalheCadastro recurso="maquinas" tabela="maquinas" abaInicial="producao"
      titulo={(r) => `${r.codigo} — ${r.marca ?? ''} ${r.modelo ?? ''}`}
      codigo={(r) => `${r.tipo ?? ''}${r.serie ? ` · série ${r.serie}` : ''}`}
      numeros={(r) => [
        { rotulo: 'Situação', valor: <span className="text-base">{String(r.situacao ?? '—')}</span> },
        { rotulo: 'Capacidade', valor: <>{fmtNumero(r.capacidade_hora)} <span className="text-xs font-normal texto-sec">pág./h</span></> },
        { rotulo: 'Projeto', valor: <span className="text-base">{String(r.projeto_id__rotulo ?? 'Sem projeto')}</span> },
        { rotulo: 'Preventiva', valor: <span className="text-base">a cada {fmtNumero(r.preventiva_dias)} dias</span> },
      ]}
      acoes={() => <LeituraPorFoto id={id} />}
      abas={[{ id: 'producao', rotulo: 'Produção (30 dias)', conteudo: () => <ProducaoMaquina id={id} /> }]}
      filhos={[
        { recurso: 'leituras', rotulo: 'Leituras do contador' },
        { recurso: 'manutencoes', rotulo: 'Manutenções' },
        { recurso: 'movimentacoes', rotulo: 'Movimentações' },
      ]} />
  );
}

// ================================================================ LANÇAR PRODUÇÃO: projeto (cidade) + dia + máquinas, tudo numa tela
interface TelaLancar {
  projetos: { id: string; codigo: string; nome: string; cidade: string; uf: string; status: string; meta_diaria: number | null; contrato: string; cliente: string; paginas_hoje: number }[];
  projeto: { id: string; nome: string; cidade: string; uf: string; meta_diaria: number | null; saldo_paginas: number; pct_consumido: number; contrato: string } | null;
  data?: string;
  maquinas?: { id: string; codigo: string; tipo: string; modelo: string; status: string; capacidade_hora: number; do_projeto: boolean }[];
  pessoas?: { id: string; nome: string; funcao: string | null }[];
  lancados?: { id: string; maquina_id: string | null; operador_id: string; operador: string; turno: string; paginas: number; horas: number | null }[];
}
type Linha = { paginas: string; horas: string; operador: string };
const hojeSp = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
const diaAntes = (d: string, n = 1) => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() - n); return x.toISOString().slice(0, 10); };

export function LancarProducao() {
  const { sessao } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const hoje = hojeSp();
  const projeto = params.get('projeto');
  const dia = params.get('dia') ?? hoje;
  const [turno, setTurno] = useState<string>('');
  const [linhas, setLinhas] = useState<Record<string, Linha>>({});
  const [enviando, setEnviando] = useState(false);
  const r = useQuery({ queryKey: ['lancar', projeto, dia], queryFn: () => api.get<TelaLancar>(`/api/producao/lancar${qs({ projeto_id: projeto, data: dia })}`) });
  const mudar = (k: string, v: string | null) => { const p = new URLSearchParams(params); if (v) p.set(k, v); else p.delete(k); setParams(p, { replace: true }); };
  useEffect(() => { setLinhas({}); }, [projeto, dia]);
  // um único projeto: já entra nele
  useEffect(() => { if (!projeto && r.data?.projeto) mudar('projeto', r.data.projeto.id); }, [r.data?.projeto?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const eu = sessao?.usuario.id ?? '';
  const linha = (id: string): Linha => linhas[id] ?? { paginas: '', horas: '', operador: eu };
  const setLinha = (id: string, l: Partial<Linha>) => setLinhas((x) => ({ ...x, [id]: { ...linha(id), ...l } }));
  const preenchidas = Object.entries(linhas).filter(([, l]) => Number(l.paginas) > 0);
  const total = preenchidas.reduce((t, [, l]) => t + Number(l.paginas), 0);
  const jaLancado = (r.data?.lancados ?? []).reduce((t, l) => t + Number(l.paginas), 0);
  const meta = r.data?.projeto?.meta_diaria ?? null;
  const porMaquina = (id: string) => (r.data?.lancados ?? []).filter((l) => l.maquina_id === id).reduce((t, l) => t + Number(l.paginas), 0);

  async function lancar() {
    if (!r.data?.projeto || !preenchidas.length) return;
    setEnviando(true);
    try {
      const x = await api.post<{ total: number; saldo_paginas: number; contrato: string }>('/api/producao/lancar', {
        projeto_id: r.data.projeto.id, data: dia, turno: turno || undefined,
        linhas: preenchidas.map(([maquina_id, l]) => ({ maquina_id, paginas: Number(l.paginas), horas: l.horas ? Number(l.horas.replace(',', '.')) : null, operador_id: l.operador || null })),
      });
      toast(`${fmtNumero(x.total)} páginas lançadas · saldo do contrato ${x.contrato}: ${fmtNumero(x.saldo_paginas)}`);
      setLinhas({});
      qc.invalidateQueries({ queryKey: ['lancar'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    } catch (e) { toast((e as Error).message, 'erro'); } finally { setEnviando(false); }
  }

  return (
    <div className="mx-auto max-w-4xl pb-4">
      <CabecalhoPagina titulo="Lançar produção" caminho={[{ rotulo: 'Operação' }, { rotulo: 'Produção', para: '/producao' }, { rotulo: 'Lançar' }]} />
      {r.error ? <ErroCaixa erro={r.error} /> : !r.data ? <Esqueleto linhas={6} colunas={3} /> : (
        <div className="space-y-4">
          {/* 1. projeto (cidade) */}
          <section className="cartao p-4">
            <h2 className="mb-3 text-sm font-semibold texto-sec">1 · Projeto (cidade)</h2>
            {!r.data.projetos.length ? <Vazio titulo="Nenhum projeto em andamento" texto="Cadastre um projeto no contrato para lançar produção." /> : (
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {r.data.projetos.map((p) => (
                  <button key={p.id} type="button" onClick={() => mudar('projeto', p.id)}
                    className={cx('rounded-xl border-2 p-3 text-left transition-all',
                      projeto === p.id ? 'border-indigo-500 bg-gradient-to-br from-indigo-50 to-violet-50 shadow-sm dark:from-indigo-950 dark:to-violet-950' : 'border-borda hover:border-indigo-300 dark:border-slate-700')}>
                    <span className="flex items-center gap-1.5 font-semibold"><MapPin className="h-4 w-4 text-indigo-500" />{p.cidade}/{p.uf}</span>
                    <span className="block truncate text-sm">{p.nome}</span>
                    <span className="block truncate text-xs texto-sec">{p.cliente} · {p.contrato}</span>
                  </button>
                ))}
              </div>
            )}
          </section>

          {r.data.projeto && (
            <>
              {/* 2. dia e turno */}
              <section className="cartao flex flex-wrap items-end gap-3 p-4">
                <h2 className="w-full text-sm font-semibold texto-sec">2 · Dia</h2>
                <div className="inline-flex rounded-lg border border-borda p-0.5 dark:border-slate-700">
                  {[[hoje, 'Hoje'], [diaAntes(hoje), 'Ontem']].map(([d, t]) => (
                    <button key={t} type="button" onClick={() => mudar('dia', d === hoje ? null : d)}
                      className={cx('rounded-md px-4 py-1.5 text-sm font-medium', dia === d ? 'bg-indigo-600 text-white' : 'texto-sec')}>{t}</button>
                  ))}
                </div>
                <Entrada type="date" max={hoje} value={dia} onChange={(e) => e.target.value && mudar('dia', e.target.value)} className="w-44" aria-label="Outro dia" />
                <div className="inline-flex rounded-lg border border-borda p-0.5 dark:border-slate-700">
                  {['', 'Manhã', 'Tarde', 'Noite'].map((t) => (
                    <button key={t || 'auto'} type="button" onClick={() => setTurno(t)}
                      className={cx('rounded-md px-3 py-1.5 text-sm', turno === t ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900' : 'texto-sec')}>{t || 'Turno automático'}</button>
                  ))}
                </div>
              </section>

              {/* 3. máquinas */}
              <section className="cartao p-4">
                <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-sm font-semibold texto-sec">3 · Páginas por máquina</h2>
                  <span className="text-xs texto-sec">Já lançado em {fmtData(dia)}: <b className="num">{fmtNumero(jaLancado)}</b>{meta ? ` de ${fmtNumero(meta)} (meta)` : ''}</span>
                </div>
                {meta ? (
                  <div className="mb-4 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div className="h-full bg-gradient-to-r from-emerald-500 to-teal-500" style={{ width: `${Math.min(100, ((jaLancado + total) / meta) * 100)}%` }} />
                  </div>
                ) : null}
                {!r.data.maquinas?.length ? <Vazio titulo="Nenhuma máquina neste projeto" texto="Em Máquinas, escolha o projeto onde cada máquina está." /> : (
                  <ul className="divide-y divide-borda dark:divide-slate-800">
                    {r.data.maquinas.map((m) => {
                      const l = linha(m.id);
                      const parada = m.status !== 'Ativa';
                      return (
                        <li key={m.id} className={cx('grid items-center gap-2 py-3 sm:grid-cols-[1fr_9rem_6rem_12rem]', parada && 'opacity-50')}>
                          <div>
                            <b>{m.codigo}</b> <span className="text-sm texto-sec">{m.modelo}</span>
                            <span className="block text-xs texto-sec">{parada ? 'Em manutenção' : `${m.tipo}${porMaquina(m.id) ? ` · já lançado: ${fmtNumero(porMaquina(m.id))}` : ''}`}</span>
                          </div>
                          <Entrada inputMode="numeric" disabled={parada} aria-label={`Páginas ${m.codigo}`} placeholder="Páginas" value={l.paginas}
                            onChange={(e) => setLinha(m.id, { paginas: e.target.value.replace(/\D/g, '') })} className="h-11 text-right text-lg num" />
                          <Entrada inputMode="decimal" disabled={parada} aria-label={`Horas ${m.codigo}`} placeholder="Horas" value={l.horas}
                            onChange={(e) => setLinha(m.id, { horas: e.target.value.replace(/[^\d,.]/g, '') })} className="h-11 text-right num" />
                          <Selecao disabled={parada} aria-label={`Operador ${m.codigo}`} value={l.operador} onChange={(e) => setLinha(m.id, { operador: e.target.value })} className="h-11">
                            {r.data!.pessoas?.map((p) => <option key={p.id} value={p.id}>{p.nome}{p.funcao ? ` · ${p.funcao}` : ''}</option>)}
                          </Selecao>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              {!!r.data.lancados?.length && (
                <details className="cartao p-4 text-sm">
                  <summary className="cursor-pointer font-medium">Lançamentos de {fmtData(dia)} ({r.data.lancados.length})</summary>
                  <ul className="mt-2 space-y-1">
                    {r.data.lancados.map((l) => (
                      <li key={l.id} className="flex justify-between gap-2 texto-sec">
                        <span>{r.data!.maquinas?.find((m) => m.id === l.maquina_id)?.codigo ?? '—'} · {l.operador} · {l.turno}</span>
                        <b className="num text-slate-800 dark:text-slate-100">{fmtNumero(l.paginas)}</b>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </>
          )}
        </div>
      )}
      {r.data?.projeto && (
        <div className="sticky bottom-3 z-30 mt-4 rounded-xl border border-borda bg-white/95 shadow-lg backdrop-blur dark:border-slate-800 dark:bg-slate-950/95">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <span className="text-sm">
              <b className="block">{r.data.projeto.nome} — {r.data.projeto.cidade}/{r.data.projeto.uf}</b>
              <span className="texto-sec">{fmtData(dia)} · saldo do contrato {r.data.projeto.contrato}: <span className={cx('num', r.data.projeto.saldo_paginas < 0 && 'text-red-600')}>{fmtNumero(r.data.projeto.saldo_paginas)}</span></span>
            </span>
            <Botao tamanho="lg" carregando={enviando} disabled={!total} onClick={lancar} icone={<ScanLine className="h-5 w-5" />}>
              {total ? `Lançar ${fmtNumero(total)} páginas` : 'Informe as páginas'}
            </Botao>
          </div>
        </div>
      )}
    </div>
  );
}

// ================================================================ PRODUÇÃO: painel e cadastros
interface Painel {
  totais: { paginas: number; horas: number; operadores: number; pph: number | null };
  por_dia: { dia: string; paginas: number }[];
  operadores: { id: string; nome: string; funcao: string | null; paginas: number; pph: number | null; dias: number; meta: number | null; media_dia: number | null }[];
  maquinas: { id: string; codigo: string; capacidade_hora: number | null; paginas: number; pph: number | null }[];
  projetos: { id: string; nome: string; cidade: string; uf: string; meta_diaria: number | null; paginas: number; media_dia: number | null }[];
}

function PainelProducao() {
  const hoje = hojeSp();
  const [de, setDe] = useState(diaAntes(hoje, 29));
  const [ate, setAte] = useState(hoje);
  const [projeto, setProjeto] = useState<string | null>(null);
  const nav = useNavigate();
  const r = useQuery({ queryKey: ['painel-producao', de, ate, projeto], queryFn: () => api.get<Painel>(`/api/producao/painel${qs({ de, ate, projeto_id: projeto })}`) });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <Campo rotulo="De"><Entrada type="date" value={de} onChange={(e) => setDe(e.target.value)} /></Campo>
        <Campo rotulo="Até"><Entrada type="date" value={ate} onChange={(e) => setAte(e.target.value)} /></Campo>
        <Campo rotulo="Projeto (cidade)" className="w-72"><SelecaoRef recurso="projetos" valor={projeto} onChange={setProjeto} placeholder="Todos" /></Campo>
      </div>
      {r.error ? <ErroCaixa erro={r.error} /> : !r.data ? <Esqueleto linhas={6} colunas={4} /> : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Indicador rotulo="Páginas no período" valor={fmtNumero(r.data.totais.paginas)} />
            <Indicador rotulo="Páginas por hora" valor={fmtNumero(r.data.totais.pph)} detalhe={`${fmtNumero(Math.round(Number(r.data.totais.horas)))} h registradas`} />
            <Indicador rotulo="Projetos produzindo" valor={fmtNumero(r.data.projetos.length)} />
            <Indicador rotulo="Operadores ativos" valor={fmtNumero(r.data.totais.operadores)} />
          </div>
          <Cartao titulo="Páginas por dia">
            <Barras unidade="páginas" dados={r.data.por_dia.map((d) => ({ rotulo: d.dia.slice(8, 10), detalhe: fmtData(d.dia.slice(0, 10)), valor: Number(d.paginas) }))} />
          </Cartao>
          {!projeto && (
            <Cartao titulo="Por projeto (cidade)" corpo={false}>
              <TabelaSimples cabecalho={['Projeto', 'Cidade', 'Páginas', 'Média/dia', 'Meta/dia']}
                aoClicar={(i) => nav(`/projetos/${r.data!.projetos[i].id}`)} direita={[2, 3, 4]}
                linhas={r.data.projetos.map((p) => [p.nome, `${p.cidade}/${p.uf}`, fmtNumero(p.paginas),
                  <span key="m" className={cx(p.meta_diaria && Number(p.media_dia) < p.meta_diaria && 'text-orange-600')}>{fmtNumero(p.media_dia)}</span>, fmtNumero(p.meta_diaria)])} />
            </Cartao>
          )}
          <div className="grid gap-4 lg:grid-cols-2">
            <Cartao titulo="Por pessoa" corpo={false}>
              <TabelaSimples cabecalho={['Nome', 'Páginas', 'Média/dia', 'Meta', 'Pág./h']}
                linhas={r.data.operadores.map((o) => [<span key="n">{o.nome}{o.funcao && <span className="block text-xs texto-sec">{o.funcao}</span>}</span>, fmtNumero(o.paginas),
                  <span key="m" className={cx(o.meta && Number(o.media_dia) < o.meta && 'text-orange-600')}>{fmtNumero(o.media_dia)}</span>, fmtNumero(o.meta), fmtNumero(o.pph)])} />
            </Cartao>
            <Cartao titulo="Por máquina" corpo={false}>
              <TabelaSimples cabecalho={['Máquina', 'Páginas', 'Pág./h', 'Capacidade']}
                aoClicar={(i) => nav(`/maquinas/${r.data!.maquinas[i].id}`)}
                linhas={r.data.maquinas.map((m) => [m.codigo, fmtNumero(m.paginas), fmtNumero(m.pph), fmtNumero(m.capacidade_hora)])} />
            </Cartao>
          </div>
        </>
      )}
    </div>
  );
}

export function TabelaSimples({ cabecalho, linhas, aoClicar, direita }: { cabecalho: string[]; linhas: React.ReactNode[][]; aoClicar?: (i: number) => void; direita?: number[] }) {
  if (!linhas.length) return <p className="p-4 text-sm texto-sec">Sem dados no período.</p>;
  const dir = (i: number) => (direita ? direita.includes(i) : i > 0);
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead><tr className="border-b border-borda bg-slate-50 text-xs uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-900/60">
          {cabecalho.map((c, i) => <th key={c} className={cx('px-3 py-2 font-medium', dir(i) ? 'text-right' : 'text-left')}>{c}</th>)}
        </tr></thead>
        <tbody>
          {linhas.map((l, i) => (
            <tr key={i} onClick={() => aoClicar?.(i)} className={cx('border-b border-borda last:border-0 dark:border-slate-800', aoClicar && 'cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50')}>
              {l.map((c, j) => <td key={j} className={cx('px-3 py-2', dir(j) && 'num text-right')}>{c}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function PaginaProducao() {
  const nav = useNavigate();
  const { pode, sessao } = useAuth();
  const [params, setParams] = useSearchParams();
  const aba = params.get('aba') ?? (sessao?.usuario.perfil === 'SUPORTE' ? 'apontamentos' : 'painel');
  const ir = (a: string) => setParams(new URLSearchParams({ aba: a }), { replace: true });
  return (
    <>
      <CabecalhoPagina titulo="Produção" caminho={[{ rotulo: 'Operação' }, { rotulo: 'Produção' }]}
        acoes={pode('producao', 'criar') && <Botao icone={<ScanLine className="h-4 w-4" />} onClick={() => nav('/producao/lancar')}>Lançar produção</Botao>} />
      <div className="mb-4">
        <Abas ativa={aba} onChange={ir} abas={[
          { id: 'painel', rotulo: 'Painel' }, { id: 'apontamentos', rotulo: 'Lançamentos' }, { id: 'ocorrencias', rotulo: 'Ocorrências' }, { id: 'metas', rotulo: 'Metas' },
        ]} />
      </div>
      {aba === 'painel' ? <PainelProducao />
        : <PaginaCadastro key={aba} recurso={aba} titulo="" semNovo={aba === 'apontamentos'} />}
    </>
  );
}
