// Fluxo de caixa: realizado (bancos) + previsto (a receber, a pagar, medições a faturar e custos dos projetos),
// por dia, semana ou mês, com saldo acumulado e alerta de quando o caixa fica negativo.
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, qs } from '../../lib/api';
import { fmtData, fmtMoeda } from '../../lib/formato';
import { Linhas } from '../../components/Graficos';
import { SelecaoRef } from '../../components/SelecaoRef';
import { Abas, CabecalhoPagina, Caixa, Campo, Cartao, cx, Entrada, ErroCaixa, Esqueleto, Indicador, Selecao, Vazio } from '../../components/ui';

interface Periodo { periodo: string; entradas_realizadas: number; saidas_realizadas: number; entradas_previstas: number; saidas_previstas: number; saldo: number; futuro: boolean }
interface Lanc { data: string; sentido: 'entrada' | 'saida'; valor: number; situacao: 'Realizado' | 'Previsto' | 'Atrasado'; categoria: string; descricao: string; projeto: string | null }
interface Fluxo {
  inicio: string; fim: string; hoje: string; agrupar: string; saldo_atual: number; saldo_inicial: number; saldo_final: number; primeiro_negativo: string | null;
  totais: { entradas_realizadas: number; saidas_realizadas: number; entradas_previstas: number; saidas_previstas: number };
  periodos: Periodo[]; categorias: { categoria: string; sentido: string; realizado: number; previsto: number }[]; lancamentos: Lanc[];
  contas: { id: string; banco: string; descricao: string | null; saldo: number }[];
}

const hojeSp = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
const somar = (d: string, n: number) => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const rotuloPeriodo = (p: string, agrupar: string) => agrupar === 'mes' ? `${MESES[Number(p.slice(5, 7)) - 1]}/${p.slice(2, 4)}` : fmtData(p).slice(0, 5);
const curto = (v: number) => {
  const a = Math.abs(v);
  const s = a >= 1e6 ? `${(a / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi` : a >= 1e3 ? `${Math.round(a / 1e3)} mil` : String(Math.round(a));
  return (v < 0 ? '-' : '') + s;
};

const ATALHOS: [string, () => [string, string]][] = [
  ['Próximos 30 dias', () => [hojeSp(), somar(hojeSp(), 30)]],
  ['Próximos 90 dias', () => [hojeSp(), somar(hojeSp(), 90)]],
  ['Últimos 30 + próximos 90', () => [somar(hojeSp(), -30), somar(hojeSp(), 90)]],
  ['Este ano', () => [`${hojeSp().slice(0, 4)}-01-01`, `${hojeSp().slice(0, 4)}-12-31`]],
  ['Próximos 12 meses', () => [hojeSp(), somar(hojeSp(), 365)]],
];

// gráfico: entradas para cima, saídas para baixo (previsto mais claro) e linha do saldo — tudo no mesmo eixo em R$
function GraficoFluxo({ d }: { d: Fluxo }) {
  const [foco, setFoco] = useState<number | null>(null);
  const ps = d.periodos;
  if (!ps.length) return <Vazio titulo="Sem dados no período" />;
  const L = 900, A = 260, mE = 56, mT = 12, mB = 26;
  const ent = ps.map((p) => p.entradas_realizadas + p.entradas_previstas);
  const sai = ps.map((p) => p.saidas_realizadas + p.saidas_previstas);
  const max = Math.max(1, ...ent);
  const min = Math.min(-1, ...sai.map((s) => -s));
  const y = (v: number) => mT + ((max - v) / (max - min)) * (A - mT - mB);
  const w = (L - mE) / ps.length;
  const bw = Math.max(2, Math.min(28, w * 0.62));
  const x = (i: number) => mE + w * i + w / 2;
  const ticks = Array.from({ length: 5 }, (_, i) => min + ((max - min) * i) / 4);
  const passo = Math.ceil(ps.length / 14);
  const f = foco != null ? ps[foco] : null;
  return (
    <div className="relative">
      <div className="mb-2 flex flex-wrap gap-4 text-xs texto-sec">
        <span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-sm bg-emerald-500" />Entradas</span>
        <span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-sm bg-rose-500" />Saídas</span>
        <span className="flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-sm bg-slate-400 opacity-50" />Previsto (mais claro)</span>
      </div>
      <svg viewBox={`0 0 ${L} ${A}`} className="w-full" role="img" aria-label="Entradas e saídas por período" onMouseLeave={() => setFoco(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={mE} x2={L} y1={y(t)} y2={y(t)} className="stroke-slate-200 dark:stroke-slate-800" strokeWidth={1} />
            <text x={mE - 6} y={y(t) + 4} textAnchor="end" className="fill-slate-500 text-[10px]">{curto(t)}</text>
          </g>
        ))}
        <line x1={mE} x2={L} y1={y(0)} y2={y(0)} className="stroke-slate-400" strokeWidth={1} />
        {ps.map((p, i) => {
          const er = p.entradas_realizadas, ep = p.entradas_previstas, sr = p.saidas_realizadas, sp = p.saidas_previstas;
          return (
            <g key={p.periodo}>
              <rect x={x(i) - w / 2} y={mT} width={w} height={A - mT - mB} fill="transparent" onMouseEnter={() => setFoco(i)} />
              {er > 0 && <rect x={x(i) - bw / 2} y={y(er)} width={bw} height={y(0) - y(er)} className="fill-emerald-500" pointerEvents="none" />}
              {ep > 0 && <rect x={x(i) - bw / 2} y={y(er + ep)} width={bw} height={y(er) - y(er + ep) - (er > 0 ? 1 : 0)} className="fill-emerald-500" opacity={0.4} pointerEvents="none" />}
              {sr > 0 && <rect x={x(i) - bw / 2} y={y(0)} width={bw} height={y(-sr) - y(0)} className="fill-rose-500" pointerEvents="none" />}
              {sp > 0 && <rect x={x(i) - bw / 2} y={y(-sr) + (sr > 0 ? 1 : 0)} width={bw} height={y(-sr - sp) - y(-sr) - (sr > 0 ? 1 : 0)} className="fill-rose-500" opacity={0.4} pointerEvents="none" />}
              {i % passo === 0 && <text x={x(i)} y={A - 8} textAnchor="middle" className="fill-slate-500 text-[10px]">{rotuloPeriodo(p.periodo, d.agrupar)}</text>}
              {foco === i && <line x1={x(i)} x2={x(i)} y1={mT} y2={A - mB} className="stroke-slate-400" strokeDasharray="3 3" pointerEvents="none" />}
            </g>
          );
        })}
      </svg>
      {f && (
        <div className="pointer-events-none absolute top-8 z-10 w-56 rounded-lg border border-borda bg-white p-3 text-xs shadow-lg dark:border-slate-700 dark:bg-slate-900"
          style={{ left: `min(calc(${((x(foco!) / L) * 100).toFixed(1)}% + 12px), calc(100% - 14rem))` }}>
          <b className="mb-1 block text-sm">{d.agrupar === 'dia' ? fmtData(f.periodo) : d.agrupar === 'semana' ? `Semana de ${fmtData(f.periodo)}` : rotuloPeriodo(f.periodo, 'mes')}</b>
          <div className="flex justify-between"><span>Entradas</span><span className="num">{fmtMoeda(f.entradas_realizadas + f.entradas_previstas)}</span></div>
          {f.entradas_previstas > 0 && <div className="flex justify-between texto-sec"><span>· previstas</span><span className="num">{fmtMoeda(f.entradas_previstas)}</span></div>}
          <div className="flex justify-between"><span>Saídas</span><span className="num">{fmtMoeda(f.saidas_realizadas + f.saidas_previstas)}</span></div>
          {f.saidas_previstas > 0 && <div className="flex justify-between texto-sec"><span>· previstas</span><span className="num">{fmtMoeda(f.saidas_previstas)}</span></div>}
          <div className="mt-1 flex justify-between border-t border-borda pt-1 font-semibold dark:border-slate-700"><span>Saldo</span><span className={cx('num', f.saldo < 0 && 'text-red-600')}>{fmtMoeda(f.saldo)}</span></div>
        </div>
      )}
    </div>
  );
}

export function PaginaFluxoCaixa() {
  const nav = useNavigate();
  const [[inicio, fim], setPeriodo] = useState<[string, string]>(ATALHOS[2][1]());
  const [agrupar, setAgrupar] = useState('semana');
  const [projetos, setProjetos] = useState(true);
  const [medicoes, setMedicoes] = useState(true);
  const [conta, setConta] = useState<string | null>(null);
  const [aba, setAba] = useState('periodos');
  const [filtroLanc, setFiltroLanc] = useState('');
  const r = useQuery({
    queryKey: ['fluxo', inicio, fim, agrupar, projetos, medicoes, conta],
    queryFn: () => api.get<Fluxo>(`/api/financeiro/fluxo${qs({ inicio, fim, agrupar, projetos: projetos ? '1' : '0', medicoes: medicoes ? '1' : '0', conta_id: conta })}`),
  });
  const d = r.data;
  const t = d?.totais;
  const lancs = (d?.lancamentos ?? []).filter((l) => !filtroLanc || l.categoria === filtroLanc);
  return (
    <>
      <CabecalhoPagina titulo="Fluxo de caixa" caminho={[{ rotulo: 'Financeiro' }, { rotulo: 'Fluxo de caixa' }]} />
      <div className="cartao mb-4 flex flex-wrap items-end gap-3 p-4">
        <Campo rotulo="Período">
          <Selecao className="w-56" value="" onChange={(e) => { const a = ATALHOS.find(([n]) => n === e.target.value); if (a) setPeriodo(a[1]()); }}>
            <option value="">Escolher atalho…</option>
            {ATALHOS.map(([n]) => <option key={n}>{n}</option>)}
          </Selecao>
        </Campo>
        <Campo rotulo="De"><Entrada type="date" value={inicio} onChange={(e) => e.target.value && setPeriodo([e.target.value, fim])} /></Campo>
        <Campo rotulo="Até"><Entrada type="date" value={fim} onChange={(e) => e.target.value && setPeriodo([inicio, e.target.value])} /></Campo>
        <Campo rotulo="Agrupar por">
          <div className="inline-flex rounded-lg border border-borda p-0.5 dark:border-slate-700">
            {[['dia', 'Dia'], ['semana', 'Semana'], ['mes', 'Mês']].map(([k, n]) => (
              <button key={k} type="button" onClick={() => setAgrupar(k)} className={cx('rounded-md px-3 py-1.5 text-sm', agrupar === k ? 'bg-indigo-600 text-white' : 'texto-sec')}>{n}</button>
            ))}
          </div>
        </Campo>
        <Campo rotulo="Conta" className="w-56"><SelecaoRef recurso="contas_bancarias" valor={conta} onChange={setConta} placeholder="Todas as contas" /></Campo>
        <div className="flex flex-col gap-1.5 pb-1">
          <Caixa rotulo="Incluir custos dos projetos (aluguel, café…)" checked={projetos} onChange={(e) => setProjetos(e.target.checked)} />
          <Caixa rotulo="Incluir medições ainda sem nota" checked={medicoes} onChange={(e) => setMedicoes(e.target.checked)} />
        </div>
      </div>
      {r.error ? <ErroCaixa erro={r.error} /> : !d || !t ? <Esqueleto linhas={6} colunas={4} /> : (
        <div className="space-y-4">
          {d.primeiro_negativo && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>O caixa fica <b>negativo</b> em {d.agrupar === 'dia' ? fmtData(d.primeiro_negativo) : `${d.agrupar === 'semana' ? 'semana de ' : ''}${d.agrupar === 'mes' ? rotuloPeriodo(d.primeiro_negativo, 'mes') : fmtData(d.primeiro_negativo)}`} ({fmtMoeda(d.periodos.find((p) => p.periodo === d.primeiro_negativo)?.saldo)}). Antecipe recebimentos ou reprograme pagamentos.</span>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Indicador rotulo="Saldo hoje (bancos)" valor={fmtMoeda(d.saldo_atual)} aoClicar={() => nav('/bancos')} />
            <Indicador rotulo={`Saldo em ${fmtData(d.inicio)}`} valor={fmtMoeda(d.saldo_inicial)} />
            <Indicador rotulo="Entradas" valor={fmtMoeda(t.entradas_realizadas + t.entradas_previstas)} detalhe={`${fmtMoeda(t.entradas_previstas)} previstas`} tom="ok" />
            <Indicador rotulo="Saídas" valor={fmtMoeda(t.saidas_realizadas + t.saidas_previstas)} detalhe={`${fmtMoeda(t.saidas_previstas)} previstas`} />
            <Indicador rotulo={`Saldo em ${fmtData(d.fim)}`} valor={fmtMoeda(d.saldo_final)} tom={d.saldo_final < 0 ? 'critico' : undefined} />
          </div>
          <div className="grid gap-4 xl:grid-cols-2">
            <Cartao titulo="Entradas e saídas"><GraficoFluxo d={d} /></Cartao>
            <Cartao titulo="Saldo acumulado">
              <Linhas rotulos={d.periodos.map((p) => rotuloPeriodo(p.periodo, d.agrupar))} formatar={(v) => `R$ ${curto(v)}`} altura={260}
                series={[{ nome: 'Saldo', valores: d.periodos.map((p) => p.saldo) }]} />
            </Cartao>
          </div>
          <div><Abas ativa={aba} onChange={setAba} abas={[{ id: 'periodos', rotulo: 'Por período' }, { id: 'categorias', rotulo: 'Por categoria' }, { id: 'lancamentos', rotulo: 'Lançamentos', contador: d.lancamentos.length }, { id: 'contas', rotulo: 'Contas' }]} /></div>
          {aba === 'periodos' && (
            <Cartao corpo={false}>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="border-b border-borda bg-slate-50 text-xs uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-900/60">
                    {['Período', 'Entradas realizadas', 'Entradas previstas', 'Saídas realizadas', 'Saídas previstas', 'Resultado', 'Saldo'].map((h, i) => <th key={h} className={cx('px-3 py-2 font-medium', i ? 'text-right' : 'text-left')}>{h}</th>)}
                  </tr></thead>
                  <tbody>
                    {d.periodos.map((p) => {
                      const res = p.entradas_realizadas + p.entradas_previstas - p.saidas_realizadas - p.saidas_previstas;
                      return (
                        <tr key={p.periodo} className={cx('border-b border-borda last:border-0 dark:border-slate-800', p.futuro && 'bg-slate-50/50 dark:bg-slate-900/30')}>
                          <td className="px-3 py-2">{d.agrupar === 'mes' ? rotuloPeriodo(p.periodo, 'mes') : fmtData(p.periodo)}{p.futuro && <span className="ml-1 text-xs texto-sec">previsão</span>}</td>
                          <td className="num px-3 py-2 text-right text-emerald-700 dark:text-emerald-400">{p.entradas_realizadas ? fmtMoeda(p.entradas_realizadas) : '—'}</td>
                          <td className="num px-3 py-2 text-right texto-sec">{p.entradas_previstas ? fmtMoeda(p.entradas_previstas) : '—'}</td>
                          <td className="num px-3 py-2 text-right text-rose-700 dark:text-rose-400">{p.saidas_realizadas ? fmtMoeda(p.saidas_realizadas) : '—'}</td>
                          <td className="num px-3 py-2 text-right texto-sec">{p.saidas_previstas ? fmtMoeda(p.saidas_previstas) : '—'}</td>
                          <td className={cx('num px-3 py-2 text-right', res < 0 && 'text-rose-700')}>{fmtMoeda(res)}</td>
                          <td className={cx('num px-3 py-2 text-right font-semibold', p.saldo < 0 && 'text-red-600')}>{fmtMoeda(p.saldo)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Cartao>
          )}
          {aba === 'categorias' && (
            <div className="grid gap-4 lg:grid-cols-2">
              {(['entrada', 'saida'] as const).map((s) => {
                const cs = d.categorias.filter((c) => c.sentido === s);
                const tot = cs.reduce((a, c) => a + c.realizado + c.previsto, 0) || 1;
                return (
                  <Cartao key={s} titulo={s === 'entrada' ? 'Entradas por categoria' : 'Saídas por categoria'}>
                    {!cs.length ? <p className="text-sm texto-sec">Nada no período.</p> : (
                      <ul className="space-y-2">
                        {cs.map((c) => (
                          <li key={c.categoria}>
                            <button type="button" className="w-full text-left" onClick={() => { setFiltroLanc(c.categoria); setAba('lancamentos'); }}>
                              <span className="flex justify-between gap-2 text-sm"><span>{c.categoria}</span><span className="num">{fmtMoeda(c.realizado + c.previsto)}</span></span>
                              <span className="mt-1 flex h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                                <span className={s === 'entrada' ? 'bg-emerald-500' : 'bg-rose-500'} style={{ width: `${(c.realizado / tot) * 100}%` }} />
                                <span className={cx(s === 'entrada' ? 'bg-emerald-500' : 'bg-rose-500', 'opacity-40')} style={{ width: `${(c.previsto / tot) * 100}%` }} />
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </Cartao>
                );
              })}
            </div>
          )}
          {aba === 'lancamentos' && (
            <Cartao corpo={false} titulo={filtroLanc ? <span>Categoria: {filtroLanc} <button className="ml-2 text-xs text-indigo-600 underline" onClick={() => setFiltroLanc('')}>ver todas</button></span> : undefined}>
              <div className="max-h-[60vh] overflow-auto">
                <table className="w-full text-sm">
                  <thead className="sticky top-0"><tr className="border-b border-borda bg-slate-50 text-xs uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-900">
                    {['Data', 'Situação', 'Categoria', 'Descrição', 'Valor'].map((h, i) => <th key={h} className={cx('px-3 py-2 font-medium', i === 4 ? 'text-right' : 'text-left')}>{h}</th>)}
                  </tr></thead>
                  <tbody>
                    {lancs.map((l, i) => (
                      <tr key={i} className="border-b border-borda last:border-0 dark:border-slate-800">
                        <td className="whitespace-nowrap px-3 py-1.5">{fmtData(l.data)}</td>
                        <td className={cx('px-3 py-1.5 text-xs', l.situacao === 'Atrasado' ? 'font-medium text-orange-600' : l.situacao === 'Previsto' ? 'texto-sec' : '')}>{l.situacao}</td>
                        <td className="px-3 py-1.5">{l.categoria}</td>
                        <td className="px-3 py-1.5">{l.descricao}{l.projeto && <span className="block text-xs texto-sec">{l.projeto}</span>}</td>
                        <td className={cx('num whitespace-nowrap px-3 py-1.5 text-right', l.sentido === 'entrada' ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400')}>
                          {l.sentido === 'entrada' ? '+' : '−'} {fmtMoeda(l.valor)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Cartao>
          )}
          {aba === 'contas' && (
            <Cartao corpo={false}>
              <table className="w-full text-sm"><tbody>
                {d.contas.map((c) => <tr key={c.id} className="border-b border-borda last:border-0 dark:border-slate-800"><td className="px-3 py-2">{c.descricao || c.banco}</td><td className={cx('num px-3 py-2 text-right', Number(c.saldo) < 0 && 'text-red-600')}>{fmtMoeda(c.saldo)}</td></tr>)}
              </tbody></table>
            </Cartao>
          )}
        </div>
      )}
    </>
  );
}
