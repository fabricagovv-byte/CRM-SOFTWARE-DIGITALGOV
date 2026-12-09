// Quadro em colunas com arrastar e soltar (funil, projetos, licitações, tarefas).
// No celular, cada cartão também tem um seletor "Mover para" (arrastar não funciona bem no toque).
import { useState, type ReactNode } from 'react';
import { cx } from './ui';
import { PALETA } from '../lib/cores';

export interface ColunaKanban<T> { id: string; titulo: ReactNode; resumo?: ReactNode; cartoes: T[]; destino?: boolean }

export function Kanban<T extends { id: string }>({ colunas, cartao, aoMover, aoClicar, largura = 'w-72' }: {
  colunas: ColunaKanban<T>[];
  cartao: (c: T) => ReactNode;
  aoMover?: (cartao: T, coluna: string, antesDe?: string) => void;
  aoClicar?: (c: T) => void;
  largura?: string;
}) {
  const [arrastando, setArrastando] = useState<T | null>(null);
  const [sobre, setSobre] = useState<string | null>(null);
  return (
    <div className="flex gap-3 overflow-x-auto pb-3">
      {colunas.map((col, ic) => (
        <section key={col.id} aria-label={typeof col.titulo === 'string' ? col.titulo : col.id}
          onDragOver={(e) => { if (arrastando && col.destino !== false) { e.preventDefault(); setSobre(col.id); } }}
          onDragLeave={() => setSobre((s) => (s === col.id ? null : s))}
          onDrop={(e) => {
            e.preventDefault(); setSobre(null);
            const antes = (e.target as HTMLElement).closest('[data-cartao]')?.getAttribute('data-cartao') ?? undefined;
            if (arrastando && aoMover) aoMover(arrastando, col.id, antes && antes !== arrastando.id ? antes : undefined);
            setArrastando(null);
          }}
          className={cx('relative flex max-h-[calc(100vh-240px)] shrink-0 flex-col overflow-hidden rounded-lg dark:bg-slate-900/60', PALETA[ic % PALETA.length].suave, largura,
            sobre === col.id && 'ring-2 ring-primaria/50')}>
          <span aria-hidden className={cx('absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r', PALETA[ic % PALETA.length].gradiente)} />
          <header className="flex items-baseline justify-between gap-2 px-3 pb-2 pt-4">
            <h3 className={cx('text-sm font-bold', PALETA[ic % PALETA.length].texto)}>{col.titulo} <span className="ml-1 font-normal texto-sec">{col.cartoes.length}</span></h3>
            {col.resumo && <span className="text-xs texto-sec num">{col.resumo}</span>}
          </header>
          <ul className="flex-1 space-y-2 overflow-y-auto px-2 pb-2">
            {col.cartoes.map((c) => (
              <li key={c.id} data-cartao={c.id} draggable={!!aoMover}
                onDragStart={() => setArrastando(c)} onDragEnd={() => { setArrastando(null); setSobre(null); }}
                onClick={() => aoClicar?.(c)}
                className={cx('cartao cursor-pointer p-3 text-sm transition-shadow hover:shadow-md', arrastando?.id === c.id && 'opacity-50')}>
                {cartao(c)}
                {aoMover && (
                  <select aria-label="Mover para" className="mt-2 w-full rounded border border-borda bg-transparent px-1 py-0.5 text-xs md:hidden dark:border-slate-700"
                    value={col.id} onClick={(e) => e.stopPropagation()} onChange={(e) => aoMover(c, e.target.value)}>
                    {colunas.filter((x) => x.destino !== false || x.id === col.id).map((x) => <option key={x.id} value={x.id}>{typeof x.titulo === 'string' ? x.titulo : x.id}</option>)}
                  </select>
                )}
              </li>
            ))}
            {!col.cartoes.length && <li className="rounded-lg border border-dashed border-slate-300 p-4 text-center text-xs texto-sec dark:border-slate-700">Vazio</li>}
          </ul>
        </section>
      ))}
    </div>
  );
}
