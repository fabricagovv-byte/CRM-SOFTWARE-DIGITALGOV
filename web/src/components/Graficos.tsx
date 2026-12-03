// Gráfico de barras de uma série (sem legenda: o título nomeia a série).
// Barras finas com topo arredondado, 2px de espaço, grade discreta, tooltip por barra e tabela para leitores de tela.
import { useState } from 'react';
import { fmtNumero } from '../lib/formato';

export interface Ponto { rotulo: string; detalhe?: string; valor: number; meta?: number }

export function Barras({ dados, altura = 160, unidade = '', aoClicar }: {
  dados: Ponto[]; altura?: number; unidade?: string; aoClicar?: (p: Ponto) => void;
}) {
  const [foco, setFoco] = useState<number | null>(null);
  const max = Math.max(1, ...dados.map((d) => Math.max(d.valor, d.meta ?? 0)));
  // escala "redonda" com marcas inteiras: 0, metade, topo
  const passo = Math.pow(10, Math.floor(Math.log10(max)));
  let topo = Math.max(2, Math.ceil(max / passo) * passo);
  if (topo % 2) topo += passo;
  const linhas = [0, 0.5, 1].map((f) => Math.round(topo * f));
  // meta única para todo o período: linha de referência tracejada
  const metas = [...new Set(dados.map((d) => d.meta).filter((m): m is number => !!m))];
  const meta = metas.length === 1 ? metas[0] : null;
  return (
    <div className="relative">
      <div className="flex gap-2">
        <div className="flex flex-col justify-between py-0 text-right text-[11px] texto-sec num" style={{ height: altura }}>
          {[...linhas].reverse().map((l) => <span key={l} className="-translate-y-1/2 first:translate-y-0 last:translate-y-0">{fmtNumero(l)}</span>)}
        </div>
        <div className="relative flex-1">
          <div className="absolute inset-0 flex flex-col justify-between" aria-hidden>
            {linhas.map((l) => <div key={l} className="border-t border-slate-100 dark:border-slate-800" />)}
          </div>
          <div className="relative flex items-end gap-[2px]" style={{ height: altura }} onMouseLeave={() => setFoco(null)}>
              {meta !== null && (
                <div className="pointer-events-none absolute inset-x-0 border-t-2 border-dashed border-slate-400 dark:border-slate-500" style={{ bottom: `${(meta / topo) * 100}%` }} aria-hidden>
                  <span className="absolute -top-4 right-0 bg-white/80 px-1 text-[10px] texto-sec dark:bg-slate-900/80">meta {fmtNumero(meta)}</span>
                </div>
              )}
            {dados.map((d, i) => (
              <button key={i} type="button" onMouseEnter={() => setFoco(i)} onFocus={() => setFoco(i)} onClick={() => aoClicar?.(d)}
                className="group flex h-full flex-1 items-end justify-center" aria-label={`${d.detalhe ?? d.rotulo}: ${fmtNumero(d.valor)} ${unidade}`}>
                <span className="block w-full max-w-[28px] rounded-t-[4px] bg-primaria transition-opacity group-hover:opacity-80 dark:bg-blue-400"
                  style={{ height: `${(d.valor / topo) * 100}%`, minHeight: d.valor > 0 ? 2 : 0 }} />
              </button>
            ))}
          </div>
          {foco !== null && dados[foco] && (
            <div className="pointer-events-none absolute -top-2 z-10 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-md border border-borda bg-white px-2.5 py-1.5 text-xs shadow-md dark:border-slate-700 dark:bg-slate-900"
              style={{ left: `${((foco + 0.5) / dados.length) * 100}%` }}>
              <p className="texto-sec">{dados[foco].detalhe ?? dados[foco].rotulo}</p>
              <p className="num font-semibold">{fmtNumero(dados[foco].valor)} {unidade}</p>
              {dados[foco].meta ? <p className="texto-sec">meta {fmtNumero(dados[foco].meta!)}</p> : null}
            </div>
          )}
          <div className="mt-1 flex gap-[2px] text-[11px] texto-sec">
            {dados.map((d, i) => (
              <span key={i} className="flex-1 truncate text-center">{dados.length > 16 && i % 2 ? '' : d.rotulo}</span>
            ))}
          </div>
        </div>
      </div>
      <table className="sr-only">
        <thead><tr><th>Período</th><th>Valor</th></tr></thead>
        <tbody>{dados.map((d, i) => <tr key={i}><td>{d.detalhe ?? d.rotulo}</td><td>{d.valor}</td></tr>)}</tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------- linhas (até 2 séries + linha de referência tracejada)
// Cores: paleta categórica de referência (slot 1 azul, slot 2 laranja), com passo próprio no modo escuro.
// Identidade nunca só pela cor: legenda acima e rótulo na ponta de cada linha; tooltip com cruz ao passar o mouse.
export interface Serie { nome: string; valores: (number | null)[]; referencia?: boolean }

const COR_SERIE = ['stroke-[#257de0] dark:stroke-[#338ced]', 'stroke-[#f47230] dark:stroke-[#e76624]'];
const FUNDO_SERIE = ['bg-[#257de0] dark:bg-[#338ced]', 'bg-[#f47230] dark:bg-[#e76624]'];

export function Linhas({ rotulos, series, altura = 200, formatar = fmtNumero }: {
  rotulos: string[]; series: Serie[]; altura?: number; formatar?: (v: number) => string;
}) {
  const [foco, setFoco] = useState<number | null>(null);
  const todos = series.flatMap((s) => s.valores.filter((v): v is number => v != null));
  const min = Math.min(0, ...todos);
  const max = Math.max(1, ...todos);
  const n = rotulos.length;
  const L = 1000; const A = 300;
  const x = (i: number) => (n <= 1 ? L / 2 : (i / (n - 1)) * L);
  const y = (v: number) => A - ((v - min) / (max - min || 1)) * A;
  let idx = 0;
  const caminho = (vs: (number | null)[]) => vs.map((v, i) => (v == null ? '' : `${i && vs[i - 1] != null ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`)).join(' ');
  const marcas = [max, (max + min) / 2, min];
  return (
    <div>
      <div className="mb-2 flex flex-wrap gap-4 text-xs texto-sec">
        {series.map((s) => {
          const c = s.referencia ? -1 : idx++;
          return (
            <span key={s.nome} className="inline-flex items-center gap-1.5">
              {c < 0 ? <span className="inline-block w-4 border-t-2 border-dashed border-slate-400" /> : <span className={`inline-block h-0.5 w-4 rounded ${FUNDO_SERIE[c]}`} />}
              {s.nome}
            </span>
          );
        })}
      </div>
      <div className="flex gap-2">
        <div className="flex flex-col justify-between text-right text-[11px] texto-sec num" style={{ height: altura }}>
          {marcas.map((m, i) => <span key={i} className={i === 0 ? '' : i === 2 ? '' : '-translate-y-1/2'}>{formatar(Math.round(m))}</span>)}
        </div>
        <div className="relative flex-1" onMouseLeave={() => setFoco(null)}
          onMouseMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setFoco(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left) / r.width) * (n - 1))))); }}>
          <svg viewBox={`0 0 ${L} ${A}`} preserveAspectRatio="none" style={{ height: altura }} className="w-full overflow-visible" aria-hidden>
            {[0, 0.5, 1].map((f) => <line key={f} x1={0} x2={L} y1={A * f} y2={A * f} className="stroke-slate-100 dark:stroke-slate-800" strokeWidth={1} vectorEffect="non-scaling-stroke" />)}
            {(() => { let k = 0; return series.map((s) => {
              const c = s.referencia ? -1 : k++;
              return <path key={s.nome} d={caminho(s.valores)} fill="none" strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round"
                className={c < 0 ? 'stroke-slate-400' : COR_SERIE[c]} strokeDasharray={c < 0 ? '6 4' : undefined} />;
            }); })()}
            {foco !== null && <line x1={x(foco)} x2={x(foco)} y1={0} y2={A} className="stroke-slate-300 dark:stroke-slate-600" strokeWidth={1} vectorEffect="non-scaling-stroke" />}
          </svg>
          {foco === null && series.filter((s) => !s.referencia).map((s) => {
            const i = s.valores.map((v, j) => (v == null ? -1 : j)).filter((j) => j >= 0).at(-1);
            if (i === undefined) return null;
            return (
              <span key={s.nome} className="pointer-events-none absolute -translate-y-1/2 translate-x-1 whitespace-nowrap rounded bg-white/90 px-1 text-[11px] font-medium dark:bg-slate-900/90"
                style={{ top: (y(s.valores[i]!) / A) * altura, left: `${(n <= 1 ? 0.5 : i / (n - 1)) * 100}%`, transform: i > n * 0.8 ? 'translate(-105%, -50%)' : undefined }}>
                {s.nome}: {formatar(s.valores[i]!)}
              </span>
            );
          })}
          {foco !== null && (
            <div className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 whitespace-nowrap rounded-md border border-borda bg-white px-2.5 py-1.5 text-xs shadow-md dark:border-slate-700 dark:bg-slate-900"
              style={{ left: `${(n <= 1 ? 0.5 : foco / (n - 1)) * 100}%` }}>
              <p className="texto-sec">{rotulos[foco]}</p>
              {series.map((s) => <p key={s.nome}><span className="texto-sec">{s.nome}:</span> <b className="num">{s.valores[foco] == null ? '—' : formatar(s.valores[foco]!)}</b></p>)}
            </div>
          )}
          <div className="mt-1 flex justify-between text-[11px] texto-sec">
            <span>{rotulos[0]}</span>{n > 2 && <span>{rotulos[Math.floor(n / 2)]}</span>}<span>{rotulos[n - 1]}</span>
          </div>
        </div>
      </div>
      <table className="sr-only">
        <thead><tr><th>Período</th>{series.map((s) => <th key={s.nome}>{s.nome}</th>)}</tr></thead>
        <tbody>{rotulos.map((r, i) => <tr key={r}><td>{r}</td>{series.map((s) => <td key={s.nome}>{s.valores[i] ?? ''}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

/** Barra de progresso com faixa de cor por limite (consumo do contrato, checklist…). */
export function Progresso({ pct, alerta = 70, critico = 85, rotulo }: { pct: number | null | undefined; alerta?: number; critico?: number; rotulo?: string }) {
  const v = Math.max(0, Math.min(100, Number(pct ?? 0)));
  const cor = v >= critico ? 'bg-red-500' : v >= alerta ? 'bg-orange-500' : 'bg-emerald-500';
  return (
    <div className="flex items-center gap-2" title={rotulo}>
      <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
        <div className={`h-full rounded-full ${cor}`} style={{ width: `${v}%` }} />
      </div>
      <span className="num w-12 text-right text-xs">{fmtNumero(Math.round(Number(pct ?? 0) * 10) / 10)}%</span>
    </div>
  );
}
