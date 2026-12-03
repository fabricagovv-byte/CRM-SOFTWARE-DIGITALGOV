// Seleção com busca para campos que apontam para outro cadastro (cliente, contrato, máquina…).
// As opções vêm de /api/opcoes/:recurso, já filtradas pelo que o perfil pode ver.
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, Loader2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api, qs } from '../lib/api';
import { cx } from './ui';

export interface Opcao { id: string; rotulo: string }

export function useRotulo(recurso: string, id?: string | null) {
  return useQuery({
    queryKey: ['opcao', recurso, id],
    enabled: !!id,
    staleTime: 5 * 60_000,
    queryFn: async () => (await api.get<Opcao[]>(`/api/opcoes/${recurso}${qs({ id })}`))[0]?.rotulo ?? '',
  });
}

export function RotuloRef({ recurso, id }: { recurso: string; id: string }) {
  const r = useRotulo(recurso, id);
  return <>{r.data || '…'}</>;
}

export function SelecaoRef({ recurso, valor, onChange, pai, rotuloInicial, placeholder = 'Buscar…', disabled, erro, id }: {
  recurso: string; valor: string | null | undefined; onChange: (id: string | null, rotulo?: string) => void;
  pai?: string | null; rotuloInicial?: string | null; placeholder?: string; disabled?: boolean; erro?: boolean; id?: string;
}) {
  const [aberto, setAberto] = useState(false);
  const [busca, setBusca] = useState('');
  const [deb, setDeb] = useState('');
  const [ativo, setAtivo] = useState(0);
  const caixa = useRef<HTMLDivElement>(null);
  const rotulo = useRotulo(recurso, valor && !rotuloInicial ? valor : null);
  const texto = valor ? (rotuloInicial || rotulo.data || '') : '';

  useEffect(() => { const t = setTimeout(() => setDeb(busca), 250); return () => clearTimeout(t); }, [busca]);
  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => { if (!caixa.current?.contains(e.target as Node)) setAberto(false); };
    document.addEventListener('mousedown', fora);
    return () => document.removeEventListener('mousedown', fora);
  }, [aberto]);

  const ops = useQuery({
    queryKey: ['opcoes', recurso, deb, pai],
    enabled: aberto,
    queryFn: () => api.get<Opcao[]>(`/api/opcoes/${recurso}${qs({ q: deb, pai })}`),
  });
  const lista = ops.data ?? [];
  const escolher = (o: Opcao | null) => { onChange(o?.id ?? null, o?.rotulo); setAberto(false); setBusca(''); };

  return (
    <div ref={caixa} className="relative">
      <div className={cx('campo flex items-center gap-1 pr-1', erro && 'campo-erro', disabled && 'opacity-60')}>
        <input id={id} disabled={disabled} className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-slate-400"
          value={aberto ? busca : texto} placeholder={valor ? texto : placeholder} role="combobox" aria-expanded={aberto}
          onFocus={() => { setAberto(true); setAtivo(0); }}
          onChange={(e) => { setBusca(e.target.value); setAberto(true); setAtivo(0); }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setAtivo((a) => Math.min(a + 1, lista.length - 1)); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setAtivo((a) => Math.max(a - 1, 0)); }
            else if (e.key === 'Enter' && aberto && lista[ativo]) { e.preventDefault(); escolher(lista[ativo]); }
            else if (e.key === 'Escape') setAberto(false);
          }} />
        {valor && !disabled && (
          <button type="button" onClick={() => escolher(null)} className="rounded p-0.5 text-slate-400 hover:text-slate-700" aria-label="Limpar"><X className="h-4 w-4" /></button>
        )}
        <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
      </div>
      {aberto && !disabled && (
        <ul role="listbox" className="absolute z-[70] mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-borda bg-white py-1 text-sm shadow-lg dark:border-slate-700 dark:bg-slate-900">
          {ops.isLoading ? <li className="flex items-center gap-2 px-3 py-2 texto-sec"><Loader2 className="h-4 w-4 animate-spin" /> Buscando…</li>
            : !lista.length ? <li className="px-3 py-2 texto-sec">Nada encontrado</li>
            : lista.map((o, i) => (
              <li key={o.id} role="option" aria-selected={o.id === valor}
                onMouseDown={(e) => { e.preventDefault(); escolher(o); }} onMouseEnter={() => setAtivo(i)}
                className={cx('cursor-pointer px-3 py-1.5', i === ativo && 'bg-slate-100 dark:bg-slate-800', o.id === valor && 'font-medium text-primaria')}>
                {o.rotulo}
              </li>
            ))}
        </ul>
      )}
    </div>
  );
}
