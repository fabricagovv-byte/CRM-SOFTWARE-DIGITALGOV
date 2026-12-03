// Abas padrão do DETALHE (Parte 0.7): Linha do tempo, Anexos e Comentários — genéricas para qualquer registro.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Eye, FileText, Trash2, UploadCloud } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtBytes, fmtDataHora, NOMES_ACAO, NOMES_CAMPO, tempoRelativo } from '../lib/formato';
import { AreaTexto, Botao, cx, ErroCaixa, Esqueleto, Etiqueta, Modal, useConfirmar, useToast, Vazio } from './ui';

interface Evento { id: number; data_hora: string; usuario: string; acao: string; descricao: string | null; valor_antes: Record<string, unknown> | null; valor_depois: Record<string, unknown> | null }

const OCULTAR = new Set(['id', 'criado_em', 'criado_por', 'atualizado_em', 'atualizado_por']);

export function valorLegivel(v: unknown): string {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'boolean') return v ? 'Sim' : 'Não';
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)) return fmtDataHora(v);
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) return v.split('-').reverse().join('/');
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

export function TabelaMudancas({ antes, depois }: { antes: Record<string, unknown> | null; depois: Record<string, unknown> | null }) {
  const chaves = [...new Set([...Object.keys(antes ?? {}), ...Object.keys(depois ?? {})])].filter((k) => !OCULTAR.has(k));
  if (!chaves.length) return null;
  return (
    <table className="mt-2 w-full text-xs">
      <thead><tr className="text-left texto-sec"><th className="py-1 pr-2 font-medium">Campo</th>{antes && <th className="py-1 pr-2 font-medium">Antes</th>}{depois && <th className="py-1 font-medium">Depois</th>}</tr></thead>
      <tbody>
        {chaves.map((k) => (
          <tr key={k} className="border-t border-borda align-top dark:border-slate-800">
            <td className="py-1 pr-2 font-medium">{NOMES_CAMPO[k] ?? k}</td>
            {antes && <td className="break-all py-1 pr-2 text-red-700 dark:text-red-300">{valorLegivel(antes[k])}</td>}
            {depois && <td className="break-all py-1 text-emerald-700 dark:text-emerald-300">{valorLegivel(depois[k])}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function LinhaDoTempo({ tabela, id }: { tabela: string; id: string }) {
  const r = useQuery({ queryKey: ['linha-do-tempo', tabela, id], queryFn: () => api.get<Evento[]>(`/api/linha-do-tempo/${tabela}/${id}`) });
  if (r.error) return <ErroCaixa erro={r.error} />;
  if (r.isLoading) return <Esqueleto linhas={4} colunas={2} />;
  if (!r.data?.length) return <Vazio titulo="Nada registrado ainda" />;
  return (
    <ol className="relative ml-2 space-y-5 border-l border-borda pl-6 dark:border-slate-800">
      {r.data.map((e) => (
        <li key={e.id} className="relative">
          <span className="absolute -left-[31px] top-1 h-3 w-3 rounded-full border-2 border-primaria bg-white dark:bg-slate-900" />
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Etiqueta>{NOMES_ACAO[e.acao] ?? e.acao}</Etiqueta>
            <span className="font-medium">{e.usuario}</span>
            <span className="texto-sec" title={fmtDataHora(e.data_hora)}>{fmtDataHora(e.data_hora)} · {tempoRelativo(e.data_hora)}</span>
          </div>
          {e.descricao && <p className="mt-1 text-sm texto-sec">{e.descricao}</p>}
          {e.acao === 'editar' && <TabelaMudancas antes={e.valor_antes} depois={e.valor_depois} />}
        </li>
      ))}
    </ol>
  );
}

interface Comentario { id: string; texto: string; criado_em: string; usuario_id: string; usuario: string }

export function Comentarios({ tabela, id }: { tabela: string; id: string }) {
  const qc = useQueryClient();
  const { sessao } = useAuth();
  const toast = useToast();
  const [texto, setTexto] = useState('');
  const chave = ['comentarios', tabela, id];
  const r = useQuery({ queryKey: chave, queryFn: () => api.get<Comentario[]>(`/api/comentarios/${tabela}/${id}`) });
  const enviar = useMutation({
    mutationFn: () => api.post(`/api/comentarios/${tabela}/${id}`, { texto }),
    onSuccess: () => { setTexto(''); qc.invalidateQueries({ queryKey: chave }); },
    onError: (e) => toast((e as Error).message, 'erro'),
  });
  const remover = useMutation({
    mutationFn: (cid: string) => api.post(`/api/comentarios/${cid}/arquivar`),
    onSuccess: () => qc.invalidateQueries({ queryKey: chave }),
    onError: (e) => toast((e as Error).message, 'erro'),
  });
  return (
    <div className="space-y-4">
      {r.isLoading ? <Esqueleto linhas={3} colunas={1} /> : !r.data?.length ? (
        <p className="text-sm texto-sec">Nenhum comentário. Use @nome para mencionar alguém.</p>
      ) : (
        <ul className="space-y-3">
          {r.data.map((c) => (
            <li key={c.id} className="rounded-lg border border-borda p-3 dark:border-slate-800">
              <div className="mb-1 flex items-center justify-between gap-2 text-xs texto-sec">
                <span><b className="text-texto dark:text-slate-200">{c.usuario}</b> · {fmtDataHora(c.criado_em)}</span>
                {(c.usuario_id === sessao?.usuario.id || sessao?.usuario.perfil === 'ADM') && (
                  <button onClick={() => remover.mutate(c.id)} aria-label="Remover comentário" className="hover:text-red-600"><Trash2 className="h-3.5 w-3.5" /></button>
                )}
              </div>
              <p className="whitespace-pre-wrap text-sm">{c.texto}</p>
            </li>
          ))}
        </ul>
      )}
      <div className="space-y-2">
        <AreaTexto value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Escreva um comentário…" />
        <div className="flex justify-end"><Botao disabled={!texto.trim()} carregando={enviar.isPending} onClick={() => enviar.mutate()}>Comentar</Botao></div>
      </div>
    </div>
  );
}

interface Anexo { id: string; nome: string; tipo: string; tamanho: number; versao: number; criado_em: string; enviado_por: string; atual: boolean }

export function Anexos({ tabela, id, podeEnviar = true }: { tabela: string; id: string; podeEnviar?: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const confirmar = useConfirmar();
  const input = useRef<HTMLInputElement>(null);
  const [arrastando, setArrastando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [visualizar, setVisualizar] = useState<Anexo | null>(null);
  const chave = ['anexos', tabela, id];
  const r = useQuery({ queryKey: chave, queryFn: () => api.get<Anexo[]>(`/api/anexos/${tabela}/${id}`) });

  async function enviar(arquivos: FileList | null) {
    if (!arquivos?.length) return;
    setEnviando(true);
    try {
      for (const f of Array.from(arquivos)) {
        const fd = new FormData(); fd.append('arquivo', f);
        await api.post(`/api/anexos/${tabela}/${id}`, fd);
      }
      toast(arquivos.length > 1 ? `${arquivos.length} arquivos anexados` : 'Arquivo anexado');
      qc.invalidateQueries({ queryKey: chave });
    } catch (e) { toast((e as Error).message, 'erro'); } finally { setEnviando(false); if (input.current) input.current.value = ''; }
  }

  async function remover(a: Anexo) {
    const { ok } = await confirmar({ titulo: 'Remover anexo?', texto: `“${a.nome}” (versão ${a.versao}) será arquivado.`, confirmar: 'Remover', perigo: true });
    if (!ok) return;
    try { await api.post(`/api/anexos/${a.id}/arquivar`); qc.invalidateQueries({ queryKey: chave }); } catch (e) { toast((e as Error).message, 'erro'); }
  }

  const podeVer = (a: Anexo) => /^(application\/pdf|image\/)/.test(a.tipo ?? '');

  return (
    <div className="space-y-4">
      {podeEnviar && (
        <div onDragOver={(e) => { e.preventDefault(); setArrastando(true); }} onDragLeave={() => setArrastando(false)}
          onDrop={(e) => { e.preventDefault(); setArrastando(false); enviar(e.dataTransfer.files); }}
          className={cx('flex flex-col items-center gap-2 rounded-lg border-2 border-dashed p-6 text-center text-sm transition-colors',
            arrastando ? 'border-primaria bg-primaria-suave/40' : 'border-borda dark:border-slate-700')}>
          <UploadCloud className="h-7 w-7 text-slate-400" />
          <p>Arraste e solte arquivos aqui ou</p>
          <Botao variante="secundario" tamanho="sm" carregando={enviando} onClick={() => input.current?.click()}>Escolher arquivos</Botao>
          <p className="text-xs texto-sec">Até 50 MB por arquivo. Enviar um arquivo com o mesmo nome cria uma nova versão.</p>
          <input ref={input} type="file" multiple className="hidden" onChange={(e) => enviar(e.target.files)} />
        </div>
      )}
      {r.isLoading ? <Esqueleto linhas={2} colunas={3} /> : !r.data?.length ? (
        <p className="text-sm texto-sec">Nenhum anexo.</p>
      ) : (
        <ul className="divide-y divide-borda rounded-lg border border-borda dark:divide-slate-800 dark:border-slate-800">
          {r.data.map((a) => (
            <li key={a.id} className={cx('flex items-center gap-3 px-3 py-2', !a.atual && 'opacity-60')}>
              <FileText className="h-5 w-5 shrink-0 text-slate-400" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{a.nome} <span className="text-xs font-normal texto-sec">v{a.versao}{a.atual ? '' : ' (anterior)'}</span></p>
                <p className="text-xs texto-sec">{fmtBytes(a.tamanho)} · {a.enviado_por} · {fmtDataHora(a.criado_em)}</p>
              </div>
              {podeVer(a) && <button onClick={() => setVisualizar(a)} className="rounded p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="Visualizar"><Eye className="h-4 w-4" /></button>}
              <a href={`/api/anexos/arquivo/${a.id}?baixar`} className="rounded p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="Baixar"><Download className="h-4 w-4" /></a>
              <button onClick={() => remover(a)} className="rounded p-1.5 hover:bg-slate-100 hover:text-red-600 dark:hover:bg-slate-800" aria-label="Remover"><Trash2 className="h-4 w-4" /></button>
            </li>
          ))}
        </ul>
      )}
      <Modal aberto={!!visualizar} aoFechar={() => setVisualizar(null)} titulo={visualizar?.nome} largura="max-w-5xl">
        {visualizar && (visualizar.tipo?.startsWith('image/')
          ? <img src={`/api/anexos/arquivo/${visualizar.id}`} alt={visualizar.nome} className="mx-auto max-h-[60vh]" />
          : <iframe title={visualizar.nome} src={`/api/anexos/arquivo/${visualizar.id}`} className="h-[60vh] w-full rounded border-0" />)}
      </Modal>
    </div>
  );
}

/** Cabeçalho de detalhe: código, nome, status, números e ações */
export function CabecalhoDetalhe({ codigo, titulo, status, numeros, acoes }: {
  codigo?: ReactNode; titulo: ReactNode; status?: ReactNode; numeros?: { rotulo: string; valor: ReactNode }[]; acoes?: ReactNode;
}) {
  return (
    <div className="cartao mb-4 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          {codigo && <p className="text-xs font-medium uppercase tracking-wide texto-sec">{codigo}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-titulo font-semibold tracking-tight">{titulo}</h1>
            {status}
          </div>
        </div>
        {acoes && <div className="flex flex-wrap items-center gap-2">{acoes}</div>}
      </div>
      {numeros && numeros.length > 0 && (
        <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-borda pt-3 sm:grid-cols-4 dark:border-slate-800">
          {numeros.map((n) => (
            <div key={n.rotulo}>
              <dt className="text-xs texto-sec">{n.rotulo}</dt>
              <dd className="num text-lg font-semibold">{n.valor}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

