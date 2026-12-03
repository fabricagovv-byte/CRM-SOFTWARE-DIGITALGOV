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
