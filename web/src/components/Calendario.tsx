// Calendário mensal (agenda, prazos de licitação). Eventos com cor por tipo + texto (nunca só a cor).
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { type ReactNode } from 'react';
import { Botao, cx } from './ui';

export interface EventoCal { id: string; titulo: string; inicio: string; tipo: string; aoClicar?: () => void }

const COR_TIPO: Record<string, string> = {
  'Sessão de licitação': 'bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-200',
  Abertura: 'bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-200',
  Tarefa: 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200',
  Vencimento: 'bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-200',
  Manutenção: 'bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-200',
  Impugnação: 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200',
  Esclarecimento: 'bg-yellow-100 text-yellow-900 dark:bg-yellow-950 dark:text-yellow-200',
  Recurso: 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200',
};
const corTipo = (t: string) => COR_TIPO[t] ?? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200';

export const isoLocal = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Primeiro e último dia exibidos para o mês (semanas completas, começando no domingo). */
export function faixaMes(mes: Date) {
  const ini = new Date(mes.getFullYear(), mes.getMonth(), 1);
  ini.setDate(ini.getDate() - ini.getDay());
  const fim = new Date(mes.getFullYear(), mes.getMonth() + 1, 0);
  fim.setDate(fim.getDate() + (6 - fim.getDay()));
  return { inicio: isoLocal(ini), fim: isoLocal(fim), ini, fimD: fim };
}

export function Calendario({ mes, mudarMes, eventos, extras }: { mes: Date; mudarMes: (d: Date) => void; eventos: EventoCal[]; extras?: ReactNode }) {
  const { ini, fimD } = faixaMes(mes);
  const dias: Date[] = [];
  for (let d = new Date(ini); d <= fimD; d.setDate(d.getDate() + 1)) dias.push(new Date(d));
  const hoje = isoLocal(new Date());
  const porDia = new Map<string, EventoCal[]>();
  for (const e of eventos) {
    const k = isoLocal(new Date(e.inicio.length === 10 ? `${e.inicio}T12:00:00` : e.inicio));
    porDia.set(k, [...(porDia.get(k) ?? []), e]);
  }
  const tipos = [...new Set(eventos.map((e) => e.tipo))];
  return (
    <div className="cartao overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 border-b border-borda p-3 dark:border-slate-800">
        <Botao variante="secundario" tamanho="sm" onClick={() => mudarMes(new Date(mes.getFullYear(), mes.getMonth() - 1, 1))} aria-label="Mês anterior"><ChevronLeft className="h-4 w-4" /></Botao>
        <Botao variante="secundario" tamanho="sm" onClick={() => mudarMes(new Date(new Date().getFullYear(), new Date().getMonth(), 1))}>Hoje</Botao>
        <Botao variante="secundario" tamanho="sm" onClick={() => mudarMes(new Date(mes.getFullYear(), mes.getMonth() + 1, 1))} aria-label="Próximo mês"><ChevronRight className="h-4 w-4" /></Botao>
        <h2 className="ml-2 font-semibold capitalize">{mes.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}</h2>
        <div className="ml-auto flex flex-wrap gap-2">
          {tipos.map((t) => <span key={t} className={cx('rounded px-1.5 py-0.5 text-[11px]', corTipo(t))}>{t}</span>)}
          {extras}
        </div>
      </div>
      <div className="grid grid-cols-7 border-b border-borda bg-slate-50 text-center text-xs font-medium texto-sec dark:border-slate-800 dark:bg-slate-900/60">
        {['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map((d) => <div key={d} className="py-1.5">{d}</div>)}
      </div>
      <div className="grid grid-cols-7">
        {dias.map((d) => {
          const k = isoLocal(d);
          const evs = porDia.get(k) ?? [];
          return (
            <div key={k} className={cx('min-h-[96px] border-b border-r border-borda p-1 dark:border-slate-800', d.getMonth() !== mes.getMonth() && 'bg-slate-50/60 dark:bg-slate-900/40')}>
              <div className={cx('mb-1 inline-flex h-6 w-6 items-center justify-center rounded-full text-xs', k === hoje ? 'bg-primaria font-semibold text-white' : 'texto-sec')}>{d.getDate()}</div>
              <ul className="space-y-0.5">
                {evs.slice(0, 4).map((e) => (
                  <li key={e.id + e.tipo}>
                    <button onClick={e.aoClicar} title={`${e.tipo}: ${e.titulo}`} className={cx('w-full truncate rounded px-1 py-0.5 text-left text-[11px]', corTipo(e.tipo))}>
                      {e.inicio.length > 10 && !e.inicio.endsWith('T00:00:00') && new Date(e.inicio).getHours() ? `${new Date(e.inicio).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} ` : ''}{e.titulo}
                    </button>
                  </li>
                ))}
                {evs.length > 4 && <li className="px-1 text-[11px] texto-sec">+{evs.length - 4} mais</li>}
              </ul>
            </div>
          );
        })}
      </div>
    </div>
  );
}
