// Assistente (A.8): conversa que consulta os dados com as permissões de quem pergunta. Só lê; não altera nada.
import { useQuery } from '@tanstack/react-query';
import { Send, Sparkles, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { Botao, cx } from './ui';

interface Msg { papel: 'usuario' | 'assistente'; texto: string; erro?: boolean }
const SUGESTOES = ['Quanto produzimos este mês?', 'Quais contratos estão com mais de 80% consumidos?', 'Quanto temos a receber em atraso?', 'Quais licitações abrem esta semana?'];

export function Assistente({ aberto, aoFechar }: { aberto: boolean; aoFechar: () => void }) {
  const status = useQuery({ queryKey: ['ia-status'], queryFn: () => api.get<{ ativa: boolean }>('/api/ia/status'), staleTime: 300_000 });
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [texto, setTexto] = useState('');
  const [pensando, setPensando] = useState(false);
  const fim = useRef<HTMLDivElement>(null);
  useEffect(() => { fim.current?.scrollIntoView({ behavior: 'smooth' }); }, [msgs, pensando]);
  useEffect(() => {
    if (!aberto) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') aoFechar(); };
    document.addEventListener('keydown', k); return () => document.removeEventListener('keydown', k);
  }, [aberto, aoFechar]);
  if (!aberto) return null;

  async function enviar(t: string) {
    const pergunta = t.trim();
    if (!pergunta || pensando) return;
    const nova: Msg[] = [...msgs.filter((m) => !m.erro), { papel: 'usuario', texto: pergunta }];
    setMsgs(nova); setTexto(''); setPensando(true);
    try {
      const r = await api.post<{ resposta: string }>('/api/assistente', { mensagens: nova.slice(-20).map(({ papel, texto: x }) => ({ papel, texto: x })) });
      setMsgs([...nova, { papel: 'assistente', texto: r.resposta }]);
    } catch (e) {
      setMsgs([...nova, { papel: 'assistente', texto: (e as Error).message, erro: true }]);
    } finally { setPensando(false); }
  }

  return (
    <aside className="fixed bottom-4 right-4 z-50 flex h-[min(620px,calc(100vh-2rem))] w-[min(420px,calc(100vw-2rem))] flex-col overflow-hidden rounded-xl border border-borda bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900" aria-label="Assistente">
      <header className="flex items-center gap-2 border-b border-borda px-4 py-3 dark:border-slate-800">
        <Sparkles className="h-4 w-4 text-primaria" /><b className="text-sm">Assistente</b>
        <span className="text-xs texto-sec">consulta os dados que você pode ver</span>
        <button onClick={aoFechar} className="ml-auto rounded p-1 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="Fechar assistente"><X className="h-4 w-4" /></button>
      </header>
      <div className="flex-1 space-y-3 overflow-y-auto p-4 text-sm">
        {status.data && !status.data.ativa && (
          <p className="rounded-lg bg-yellow-50 p-3 text-yellow-900 dark:bg-yellow-950 dark:text-yellow-100">A integração de IA não está configurada. O ADM cadastra a chave em Configurações → Integrações.</p>
        )}
        {!msgs.length && (
          <div className="space-y-2">
            <p className="texto-sec">Pergunte sobre produção, contratos, medições, financeiro ou licitações. Exemplos:</p>
            {SUGESTOES.map((s) => <button key={s} onClick={() => enviar(s)} className="block w-full rounded-lg border border-borda px-3 py-2 text-left hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800">{s}</button>)}
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={cx('max-w-[85%] whitespace-pre-wrap rounded-xl px-3 py-2', m.papel === 'usuario' ? 'ml-auto bg-primaria text-white'
            : m.erro ? 'bg-red-50 text-red-800 dark:bg-red-950 dark:text-red-200' : 'bg-slate-100 dark:bg-slate-800')}>{m.texto}</div>
        ))}
        {pensando && <div className="w-fit animate-pulse rounded-xl bg-slate-100 px-3 py-2 texto-sec dark:bg-slate-800">Consultando os dados…</div>}
        <div ref={fim} />
      </div>
      <form onSubmit={(e) => { e.preventDefault(); enviar(texto); }} className="flex gap-2 border-t border-borda p-3 dark:border-slate-800">
        <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={1} placeholder="Escreva sua pergunta…" className="campo min-h-9 flex-1 resize-none py-2"
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); enviar(texto); } }} aria-label="Pergunta" />
        <Botao type="submit" disabled={!texto.trim() || pensando} aria-label="Enviar"><Send className="h-4 w-4" /></Botao>
      </form>
    </aside>
  );
}
