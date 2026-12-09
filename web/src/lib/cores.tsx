// Identidade colorida: cada grupo do menu tem a sua cor, usada no menu, no cabeçalho das páginas,
// nos cartões, nas abas e nos indicadores. As classes são escritas por extenso para o Tailwind encontrá-las.
import { createContext, useContext } from 'react';

export interface Cor {
  nome: string;
  icone: string;      // quadradinho do ícone no menu
  ativo: string;      // item ativo no menu
  gradiente: string;  // faixas e selos
  texto: string;      // texto/acento
  borda: string;      // aba ativa e destaques
  suave: string;      // fundo leve
  anel: string;       // foco/hover
}

const C = {
  indigo: {
    nome: 'indigo', icone: 'bg-indigo-100 text-indigo-600 dark:bg-indigo-950 dark:text-indigo-300',
    ativo: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-200',
    gradiente: 'from-indigo-500 via-blue-500 to-sky-400', texto: 'text-indigo-600 dark:text-indigo-300',
    borda: 'border-indigo-500', suave: 'bg-indigo-50 dark:bg-indigo-950/40', anel: 'hover:ring-indigo-300',
  },
  fucsia: {
    nome: 'fucsia', icone: 'bg-fuchsia-100 text-fuchsia-600 dark:bg-fuchsia-950 dark:text-fuchsia-300',
    ativo: 'bg-fuchsia-50 text-fuchsia-700 dark:bg-fuchsia-950/70 dark:text-fuchsia-200',
    gradiente: 'from-fuchsia-500 via-purple-500 to-violet-500', texto: 'text-fuchsia-600 dark:text-fuchsia-300',
    borda: 'border-fuchsia-500', suave: 'bg-fuchsia-50 dark:bg-fuchsia-950/40', anel: 'hover:ring-fuchsia-300',
  },
  azul: {
    nome: 'azul', icone: 'bg-blue-100 text-blue-600 dark:bg-blue-950 dark:text-blue-300',
    ativo: 'bg-blue-50 text-blue-700 dark:bg-blue-950/70 dark:text-blue-200',
    gradiente: 'from-blue-600 via-blue-500 to-cyan-400', texto: 'text-blue-600 dark:text-blue-300',
    borda: 'border-blue-500', suave: 'bg-blue-50 dark:bg-blue-950/40', anel: 'hover:ring-blue-300',
  },
  verde: {
    nome: 'verde', icone: 'bg-emerald-100 text-emerald-600 dark:bg-emerald-950 dark:text-emerald-300',
    ativo: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-200',
    gradiente: 'from-emerald-500 via-teal-500 to-cyan-400', texto: 'text-emerald-600 dark:text-emerald-300',
    borda: 'border-emerald-500', suave: 'bg-emerald-50 dark:bg-emerald-950/40', anel: 'hover:ring-emerald-300',
  },
  laranja: {
    nome: 'laranja', icone: 'bg-amber-100 text-amber-600 dark:bg-amber-950 dark:text-amber-300',
    ativo: 'bg-amber-50 text-amber-800 dark:bg-amber-950/70 dark:text-amber-200',
    gradiente: 'from-amber-500 via-orange-500 to-rose-500', texto: 'text-amber-600 dark:text-amber-300',
    borda: 'border-amber-500', suave: 'bg-amber-50 dark:bg-amber-950/40', anel: 'hover:ring-amber-300',
  },
  ciano: {
    nome: 'ciano', icone: 'bg-cyan-100 text-cyan-600 dark:bg-cyan-950 dark:text-cyan-300',
    ativo: 'bg-cyan-50 text-cyan-800 dark:bg-cyan-950/70 dark:text-cyan-200',
    gradiente: 'from-cyan-500 via-sky-500 to-indigo-500', texto: 'text-cyan-600 dark:text-cyan-300',
    borda: 'border-cyan-500', suave: 'bg-cyan-50 dark:bg-cyan-950/40', anel: 'hover:ring-cyan-300',
  },
  rosa: {
    nome: 'rosa', icone: 'bg-rose-100 text-rose-600 dark:bg-rose-950 dark:text-rose-300',
    ativo: 'bg-rose-50 text-rose-700 dark:bg-rose-950/70 dark:text-rose-200',
    gradiente: 'from-rose-500 via-pink-500 to-fuchsia-500', texto: 'text-rose-600 dark:text-rose-300',
    borda: 'border-rose-500', suave: 'bg-rose-50 dark:bg-rose-950/40', anel: 'hover:ring-rose-300',
  },
} satisfies Record<string, Cor>;

export const CORES = C;
export const PALETA: Cor[] = [C.azul, C.fucsia, C.verde, C.laranja, C.ciano, C.rosa, C.indigo];

export const COR_GRUPO: Record<string, Cor> = {
  'Visão geral': C.indigo, Comercial: C.fucsia, Contratos: C.azul, Operação: C.verde,
  Financeiro: C.laranja, Relatórios: C.ciano, Administração: C.rosa,
};
export const corDoGrupo = (g?: string | null) => (g && COR_GRUPO[g]) || C.indigo;

/** Cor estável a partir de um texto (para indicadores e colunas sem grupo). */
export function corDoTexto(t: string): Cor {
  let h = 0;
  for (const ch of t) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETA[h % PALETA.length];
}

const Contexto = createContext<Cor>(C.indigo);
export const ProvedorCor = Contexto.Provider;
export const useCor = () => useContext(Contexto);
