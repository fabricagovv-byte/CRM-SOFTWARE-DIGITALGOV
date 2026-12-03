import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, type ReactNode } from 'react';
import { api, ErroApi } from './api';

export type Perfil = 'ADM' | 'GERENTE' | 'SUPORTE';

export interface Modulo {
  codigo: string; nome: string; grupo: string; rota: string; icone: string; etapa: number; disponivel: boolean;
  ver: boolean; criar: boolean; editar: boolean; arquivar: boolean; aprovar: boolean;
}

export interface Sessao {
  usuario: {
    id: string; nome: string; email: string; perfil: Perfil; deve_trocar_senha: boolean; termo_pendente: boolean;
    dois_fatores: boolean; preferencias: Record<string, unknown>; meta_diaria_paginas: number | null;
  };
  modulos: Modulo[];
  empresa: Record<string, string>;
}

interface Ctx {
  sessao: Sessao | null;
  carregando: boolean;
  recarregar: () => Promise<unknown>;
  sair: () => Promise<void>;
  pode: (modulo: string, acao?: 'ver' | 'criar' | 'editar' | 'arquivar' | 'aprovar') => boolean;
  /** SUPORTE nunca vê valores em R$ */
  veValores: boolean;
}

const AuthCtx = createContext<Ctx>(null as unknown as Ctx);
export const useAuth = () => useContext(AuthCtx);

export function ProvedorAuth({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      try { return await api.get<Sessao>('/api/auth/me'); } catch (e) {
        if (e instanceof ErroApi && e.status === 401) return null;
        throw e;
      }
    },
    staleTime: 60_000,
    retry: false,
  });

  useEffect(() => {
    const h = () => { qc.setQueryData(['me'], null); };
    window.addEventListener('dg:sessao-expirada', h);
    return () => window.removeEventListener('dg:sessao-expirada', h);
  }, [qc]);

  const sair = useCallback(async () => {
    await api.post('/api/auth/logout').catch(() => {});
    qc.clear();
    qc.setQueryData(['me'], null);
  }, [qc]);

  const sessao = q.data ?? null;
  const pode: Ctx['pode'] = (modulo, acao = 'ver') => {
    const m = sessao?.modulos.find((x) => x.codigo === modulo);
    return !!m && !!m[acao];
  };

  return (
    <AuthCtx.Provider value={{
      sessao, carregando: q.isLoading, recarregar: q.refetch, sair, pode,
      veValores: !!sessao && sessao.usuario.perfil !== 'SUPORTE',
    }}>
      {children}
    </AuthCtx.Provider>
  );
}

// preferências do usuário (tema, colunas, filtros salvos), gravadas no banco
export function usePreferencia<T>(chave: string, padrao: T): [T, (v: T | null) => void] {
  const { sessao } = useAuth();
  const qc = useQueryClient();
  const valor = (sessao?.usuario.preferencias?.[chave] as T | undefined) ?? padrao;
  const salvar = useCallback((v: T | null) => {
    qc.setQueryData<Sessao | null>(['me'], (s) => s && ({
      ...s, usuario: { ...s.usuario, preferencias: { ...s.usuario.preferencias, [chave]: v ?? undefined } },
    }));
    api.put(`/api/preferencias/${encodeURIComponent(chave)}`, { valor: v }).catch(() => {});
  }, [chave, qc]);
  return [valor, salvar];
}
