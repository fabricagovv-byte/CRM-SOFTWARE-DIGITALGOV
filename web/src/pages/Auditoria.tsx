// Auditoria (Módulo 16): quem, o quê, quando, valor antes e depois, IP. Filtros por usuário, módulo e data.
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../lib/api';
import { fmtDataHora, NOMES_ACAO } from '../lib/formato';
import { Lista } from '../components/Lista';
import { TabelaMudancas } from '../components/Detalhe';
import { CabecalhoPagina, Esqueleto, Etiqueta, Modal } from '../components/ui';

interface Evento {
  id: number; data_hora: string; usuario: string; tabela: string; registro_id: string | null; acao: string; descricao: string | null;
  valor_antes: Record<string, unknown> | null; valor_depois: Record<string, unknown> | null; ip: string | null;
}

export function Auditoria() {
  const [aberto, setAberto] = useState<number | null>(null);
  const opcoes = useQuery({ queryKey: ['auditoria-opcoes'], queryFn: () => api.get<{ tabelas: string[]; acoes: string[] }>('/api/auditoria/opcoes') });
  const usuarios = useQuery({ queryKey: ['usuarios-nomes'], queryFn: () => api.get<{ id: string; nome: string }[]>('/api/usuarios-nomes') });
  const ev = useQuery({ queryKey: ['auditoria', aberto], enabled: aberto !== null, queryFn: () => api.get<Evento>(`/api/auditoria/${aberto}`) });

  return (
    <>
      <CabecalhoPagina titulo="Auditoria" caminho={[{ rotulo: 'Administração' }, { rotulo: 'Auditoria' }]}>
        <p className="mt-1 text-sm texto-sec">Registro imutável de toda alteração e de cada acesso. Nem o administrador consegue apagar.</p>
      </CabecalhoPagina>
      <Lista id="auditoria" endpoint="/api/auditoria" aoClicarLinha={(l) => setAberto(Number(l._id))} ocultas={['registro_id']}
        vazio={{ titulo: 'Nenhum evento registrado' }}
        filtros={[
          { chave: 'usuario_id', rotulo: 'Usuário', tipo: 'selecao', opcoes: (usuarios.data ?? []).map((u) => ({ valor: u.id, rotulo: u.nome })) },
          { chave: 'tabela', rotulo: 'Tabela / módulo', tipo: 'selecao', opcoes: (opcoes.data?.tabelas ?? []).map((t) => ({ valor: t, rotulo: t })) },
          { chave: 'acao', rotulo: 'Ação', tipo: 'selecao', opcoes: (opcoes.data?.acoes ?? []).map((a) => ({ valor: a, rotulo: NOMES_ACAO[a] ?? a })) },
          { chave: 'de', rotulo: 'De', tipo: 'data' },
          { chave: 'ate', rotulo: 'Até', tipo: 'data' },
        ]}
        celula={{ acao: (v) => <Etiqueta>{NOMES_ACAO[String(v)] ?? String(v)}</Etiqueta> }} />
      <Modal aberto={aberto !== null} aoFechar={() => setAberto(null)} titulo={`Evento nº ${aberto ?? ''}`} largura="max-w-2xl">
        {ev.isLoading || !ev.data ? <Esqueleto linhas={4} colunas={2} /> : (
          <div className="space-y-3 text-sm">
            <dl className="grid grid-cols-[120px,1fr] gap-y-1.5">
              <dt className="texto-sec">Data e hora</dt><dd>{fmtDataHora(ev.data.data_hora)}</dd>
              <dt className="texto-sec">Usuário</dt><dd>{ev.data.usuario}</dd>
              <dt className="texto-sec">Ação</dt><dd><Etiqueta>{NOMES_ACAO[ev.data.acao] ?? ev.data.acao}</Etiqueta></dd>
              <dt className="texto-sec">Tabela</dt><dd>{ev.data.tabela}</dd>
              <dt className="texto-sec">Registro</dt><dd className="break-all font-mono text-xs">{ev.data.registro_id ?? '—'}</dd>
              <dt className="texto-sec">IP</dt><dd className="font-mono text-xs">{ev.data.ip ?? '—'}</dd>
              {ev.data.descricao && <><dt className="texto-sec">Descrição</dt><dd>{ev.data.descricao}</dd></>}
            </dl>
            {(ev.data.valor_antes || ev.data.valor_depois) && (
              <div className="rounded-lg border border-borda p-3 dark:border-slate-800">
                <p className="font-medium">Valores</p>
                <TabelaMudancas antes={ev.data.valor_antes} depois={ev.data.valor_depois} />
              </div>
            )}
          </div>
        )}
      </Modal>
    </>
  );
}
