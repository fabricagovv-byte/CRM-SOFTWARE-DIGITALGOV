// Componentes base no padrão visual da Parte 0 (estilo shadcn/ui, sem dependências extras).
import { clsx } from 'clsx';
import { Loader2, X, Inbox, AlertTriangle } from 'lucide-react';
import {
  createContext, useCallback, useContext, useEffect, useId, useRef, useState,
  type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes,
} from 'react';
import { createPortal } from 'react-dom';
import { corDoTexto, useCor } from '../lib/cores';

export const cx = clsx;

// ---------------------------------------------------------------- Botão
type Variante = 'primario' | 'secundario' | 'fantasma' | 'perigo' | 'sucesso';
const VARIANTES: Record<Variante, string> = {
  primario: 'bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600 text-white shadow-sm shadow-indigo-500/30 hover:brightness-110',
  secundario: 'border border-borda bg-white text-texto hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800',
  fantasma: 'text-texto hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800',
  perigo: 'bg-gradient-to-r from-rose-600 to-red-600 text-white hover:brightness-110 shadow-sm',
  sucesso: 'bg-gradient-to-r from-emerald-600 to-teal-500 text-white hover:brightness-110 shadow-sm',
};

export function Botao({
  variante = 'primario', tamanho = 'md', carregando, icone, children, className, ...p
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variante?: Variante; tamanho?: 'sm' | 'md' | 'lg'; carregando?: boolean; icone?: ReactNode;
}) {
  return (
    <button
      type="button"
      {...p}
      disabled={p.disabled || carregando}
      className={cx(
        'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60',
        tamanho === 'sm' && 'h-8 px-3 text-[13px]', tamanho === 'md' && 'h-9 px-4 text-sm', tamanho === 'lg' && 'h-12 px-6 text-base',
        VARIANTES[variante], className,
      )}
    >
      {carregando ? <Loader2 className="h-4 w-4 animate-spin" /> : icone}
      {children}
    </button>
  );
}

// ---------------------------------------------------------------- Campos
export function Campo({ rotulo, obrigatorio, erro, ajuda, children, className }: {
  rotulo?: ReactNode; obrigatorio?: boolean; erro?: string | null; ajuda?: ReactNode; children: ReactNode; className?: string;
}) {
  return (
    <div className={className}>
      {rotulo && <label className="rotulo">{rotulo}{obrigatorio && <span className="ml-0.5 text-red-600">*</span>}</label>}
      {children}
      {erro ? <p className="mt-1 text-xs text-red-600">{erro}</p> : ajuda ? <p className="mt-1 text-xs texto-sec">{ajuda}</p> : null}
    </div>
  );
}

export function Entrada({ erro, className, ...p }: InputHTMLAttributes<HTMLInputElement> & { erro?: boolean }) {
  return <input {...p} className={cx('campo', erro && 'campo-erro', className)} />;
}

export function Selecao({ erro, className, children, ...p }: SelectHTMLAttributes<HTMLSelectElement> & { erro?: boolean }) {
  return <select {...p} className={cx('campo pr-8', erro && 'campo-erro', className)}>{children}</select>;
}

export function AreaTexto({ erro, className, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement> & { erro?: boolean; ref?: React.Ref<HTMLTextAreaElement> }) {
  return <textarea {...p} className={cx('campo min-h-[90px]', erro && 'campo-erro', className)} />;
}

export function Caixa({ rotulo, className, ...p }: InputHTMLAttributes<HTMLInputElement> & { rotulo?: ReactNode }) {
  const id = useId();
  return (
    <label htmlFor={id} className={cx('inline-flex cursor-pointer items-center gap-2 text-sm', p.disabled && 'cursor-not-allowed opacity-60', className)}>
      <input id={id} type="checkbox" {...p} className="h-4 w-4 rounded border-slate-300 text-primaria accent-[#1E40AF]" />
      {rotulo}
    </label>
  );
}

export function Interruptor({ ligado, onChange, rotulo, disabled }: { ligado: boolean; onChange: (v: boolean) => void; rotulo?: ReactNode; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={ligado} disabled={disabled} onClick={() => onChange(!ligado)}
      className="inline-flex items-center gap-2 text-sm disabled:opacity-60">
      <span className={cx('relative h-5 w-9 rounded-full transition-colors', ligado ? 'bg-primaria' : 'bg-slate-300 dark:bg-slate-700')}>
        <span className={cx('absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all', ligado ? 'left-[18px]' : 'left-0.5')} />
      </span>
      {rotulo}
    </button>
  );
}

// ---------------------------------------------------------------- Cartão
export function Cartao({ titulo, acoes, children, className, corpo = true }: {
  titulo?: ReactNode; acoes?: ReactNode; children: ReactNode; className?: string; corpo?: boolean;
}) {
  const cor = useCor();
  return (
    <section className={cx('cartao', className)}>
      {(titulo || acoes) && (
        <header className="flex items-center justify-between gap-3 border-b border-borda px-4 py-3 dark:border-slate-800">
          <h2 className="flex items-center gap-2.5 text-cartao font-semibold">
            {titulo && <span aria-hidden className={cx('h-5 w-1.5 shrink-0 rounded-full bg-gradient-to-b', cor.gradiente)} />}{titulo}</h2>
          {acoes && <div className="flex items-center gap-2">{acoes}</div>}
        </header>
      )}
      {corpo ? <div className="p-4">{children}</div> : children}
    </section>
  );
}

// ---------------------------------------------------------------- Status (Parte 0.3: sempre cor + texto)
const COR: Record<string, string> = {
  verde: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-950 dark:text-emerald-300',
  azul: 'bg-blue-50 text-blue-700 ring-blue-600/20 dark:bg-blue-950 dark:text-blue-300',
  amarelo: 'bg-yellow-50 text-yellow-800 ring-yellow-600/30 dark:bg-yellow-950 dark:text-yellow-300',
  laranja: 'bg-orange-50 text-orange-700 ring-orange-600/20 dark:bg-orange-950 dark:text-orange-300',
  vermelho: 'bg-red-50 text-red-700 ring-red-600/20 dark:bg-red-950 dark:text-red-300',
  cinza: 'bg-slate-100 text-slate-600 ring-slate-500/20 dark:bg-slate-800 dark:text-slate-300',
  roxo: 'bg-violet-50 text-violet-700 ring-violet-600/20 dark:bg-violet-950 dark:text-violet-300',
};
const MAPA_STATUS: [RegExp, keyof typeof COR][] = [
  [/^(ativ|aprovad|pag|ganh|válid|valid|autorizad|conclu|feit|criar|login$|sim$|aceit|vencedor|homolog|ok)/i, 'verde'],
  [/^(em |enviad|andamento|convidad|editar|restaurar|fazendo|lid|digitaliz|prepara|indexa)/i, 'azul'],
  [/^(pendent|aten|aguard|rascunho|a vencer|novo|a fazer|ponto facultativo|vence em breve)/i, 'amarelo'],
  [/^(alert|bloquead|vence hoje|contestad)/i, 'laranja'],
  [/^(crít|crit|atrasad|reprovad|vencid|excluir|login_falha|perdid|cancelad|rejeitad|falha)/i, 'vermelho'],
  [/^(encerrad|arquivad|inativ|arquivar|logout|não|nao|descartad)/i, 'cinza'],
  [/^(adm)$/i, 'roxo'],
];
export function corDoStatus(texto: string): keyof typeof COR {
  for (const [re, cor] of MAPA_STATUS) if (re.test(texto)) return cor;
  return 'azul';
}
export function Etiqueta({ children, cor, className }: { children: ReactNode; cor?: keyof typeof COR; className?: string }) {
  const c = cor ?? corDoStatus(String(children ?? ''));
  return (
    <span className={cx('inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset', COR[c], className)}>
      {children}
    </span>
  );
}

// ---------------------------------------------------------------- Abas
export function Abas({ abas, ativa, onChange }: {
  abas: { id: string; rotulo: ReactNode; desabilitada?: boolean; contador?: number }[]; ativa: string; onChange: (id: string) => void;
}) {
  const cor = useCor();
  return (
    <div className="-mb-px flex gap-1 overflow-x-auto border-b border-borda dark:border-slate-800" role="tablist">
      {abas.map((a) => (
        <button key={a.id} role="tab" aria-selected={a.id === ativa} disabled={a.desabilitada} onClick={() => onChange(a.id)}
          className={cx('whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40',
            a.id === ativa ? cx(cor.borda, cor.texto, cor.suave, 'rounded-t-md') : 'border-transparent texto-sec hover:text-texto dark:hover:text-slate-100')}>
          {a.rotulo}
          {a.contador ? <span className="ml-1.5 rounded-full bg-slate-100 px-1.5 text-xs dark:bg-slate-800">{a.contador}</span> : null}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- Vazio, esqueleto, erro
export function Vazio({ titulo, texto, acao, icone }: { titulo: string; texto?: string; acao?: ReactNode; icone?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-14 text-center">
      <div className="mb-1 rounded-full bg-slate-100 p-3 text-slate-500 dark:bg-slate-800">{icone ?? <Inbox className="h-6 w-6" />}</div>
      <p className="font-medium">{titulo}</p>
      {texto && <p className="max-w-sm text-sm texto-sec">{texto}</p>}
      {acao && <div className="mt-2">{acao}</div>}
    </div>
  );
}

export function Esqueleto({ linhas = 5, colunas = 4 }: { linhas?: number; colunas?: number }) {
  return (
    <div className="space-y-3 p-4" aria-busy="true" aria-label="Carregando">
      {Array.from({ length: linhas }).map((_, i) => (
        <div key={i} className="flex gap-4">
          {Array.from({ length: colunas }).map((__, j) => <div key={j} className="esqueleto h-4 flex-1" />)}
        </div>
      ))}
    </div>
  );
}

export function ErroCaixa({ erro }: { erro: unknown }) {
  return (
    <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
      <span>{erro instanceof Error ? erro.message : 'Não foi possível carregar'}</span>
    </div>
  );
}

// ---------------------------------------------------------------- Painel lateral e modal
function useEsc(aberto: boolean, fechar: () => void) {
  useEffect(() => {
    if (!aberto) return;
    const h = (e: KeyboardEvent) => e.key === 'Escape' && fechar();
    document.addEventListener('keydown', h);
    return () => document.removeEventListener('keydown', h);
  }, [aberto, fechar]);
}

export function Painel({ aberto, aoFechar, titulo, subtitulo, children, rodape, largura = 'max-w-xl' }: {
  aberto: boolean; aoFechar: () => void; titulo: ReactNode; subtitulo?: ReactNode; children: ReactNode; rodape?: ReactNode; largura?: string;
}) {
  useEsc(aberto, aoFechar);
  if (!aberto) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-slate-900/40" onClick={aoFechar} />
      <aside role="dialog" aria-modal="true" className={cx('relative flex h-full w-full flex-col bg-white shadow-xl dark:bg-slate-900', largura)}>
        <header className="flex items-start justify-between gap-4 border-b border-borda px-5 py-4 dark:border-slate-800">
          <div>
            <h2 className="text-lg font-semibold">{titulo}</h2>
            {subtitulo && <p className="text-sm texto-sec">{subtitulo}</p>}
          </div>
          <button onClick={aoFechar} className="rounded p-1 texto-sec hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="Fechar"><X className="h-5 w-5" /></button>
        </header>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {rodape && <footer className="flex flex-wrap justify-end gap-2 border-t border-borda px-5 py-3 dark:border-slate-800">{rodape}</footer>}
      </aside>
    </div>,
    document.body,
  );
}

export function Modal({ aberto, aoFechar, titulo, children, rodape, largura = 'max-w-lg' }: {
  aberto: boolean; aoFechar: () => void; titulo: ReactNode; children: ReactNode; rodape?: ReactNode; largura?: string;
}) {
  useEsc(aberto, aoFechar);
  if (!aberto) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-slate-900/40" onClick={aoFechar} />
      <div role="dialog" aria-modal="true" className={cx('relative max-h-[90vh] w-full overflow-hidden rounded-lg bg-white shadow-xl dark:bg-slate-900', largura)}>
        <header className="flex items-center justify-between border-b border-borda px-5 py-3 dark:border-slate-800">
          <h2 className="text-base font-semibold">{titulo}</h2>
          <button onClick={aoFechar} className="rounded p-1 texto-sec hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="Fechar"><X className="h-5 w-5" /></button>
        </header>
        <div className="max-h-[65vh] overflow-y-auto px-5 py-4">{children}</div>
        {rodape && <footer className="flex justify-end gap-2 border-t border-borda px-5 py-3 dark:border-slate-800">{rodape}</footer>}
      </div>
    </div>,
    document.body,
  );
}

// ---------------------------------------------------------------- Confirmação (com motivo opcional)
interface PedidoConfirmacao {
  titulo: string; texto?: ReactNode; confirmar?: string; perigo?: boolean; pedirMotivo?: boolean;
}
const ConfirmCtx = createContext<(p: PedidoConfirmacao) => Promise<{ ok: boolean; motivo?: string }>>(async () => ({ ok: false }));
export const useConfirmar = () => useContext(ConfirmCtx);

export function ProvedorConfirmacao({ children }: { children: ReactNode }) {
  const [pedido, setPedido] = useState<PedidoConfirmacao | null>(null);
  const [motivo, setMotivo] = useState('');
  const resolver = useRef<(r: { ok: boolean; motivo?: string }) => void>(() => {});
  const confirmar = useCallback((p: PedidoConfirmacao) => {
    setMotivo(''); setPedido(p);
    return new Promise<{ ok: boolean; motivo?: string }>((res) => { resolver.current = res; });
  }, []);
  const fechar = (ok: boolean) => { resolver.current({ ok, motivo }); setPedido(null); };
  return (
    <ConfirmCtx.Provider value={confirmar}>
      {children}
      <Modal aberto={!!pedido} aoFechar={() => fechar(false)} titulo={pedido?.titulo}
        rodape={<>
          <Botao variante="secundario" onClick={() => fechar(false)}>Cancelar</Botao>
          <Botao variante={pedido?.perigo ? 'perigo' : 'primario'} disabled={pedido?.pedirMotivo && motivo.trim().length < 3}
            onClick={() => fechar(true)}>{pedido?.confirmar ?? 'Confirmar'}</Botao>
        </>}>
        <div className="space-y-3 text-sm">
          {pedido?.texto && <div className="texto-sec">{pedido.texto}</div>}
          {pedido?.pedirMotivo && (
            <Campo rotulo="Motivo" obrigatorio>
              <AreaTexto autoFocus value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Descreva o motivo" />
            </Campo>
          )}
        </div>
      </Modal>
    </ConfirmCtx.Provider>
  );
}

// ---------------------------------------------------------------- Toasts
interface Toast { id: number; texto: string; tipo: 'sucesso' | 'erro' | 'info' }
const ToastCtx = createContext<(texto: string, tipo?: Toast['tipo']) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ProvedorToast({ children }: { children: ReactNode }) {
  const [lista, setLista] = useState<Toast[]>([]);
  const mostrar = useCallback((texto: string, tipo: Toast['tipo'] = 'sucesso') => {
    const id = Date.now() + Math.random();
    setLista((l) => [...l, { id, texto, tipo }]);
    setTimeout(() => setLista((l) => l.filter((t) => t.id !== id)), tipo === 'erro' ? 7000 : 4000);
  }, []);
  return (
    <ToastCtx.Provider value={mostrar}>
      {children}
      {createPortal(
        <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-[min(380px,calc(100vw-2rem))] flex-col gap-2" aria-live="polite">
          {lista.map((t) => (
            <div key={t.id} className={cx('pointer-events-auto rounded-lg border px-4 py-3 text-sm shadow-lg',
              t.tipo === 'sucesso' && 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200',
              t.tipo === 'erro' && 'border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200',
              t.tipo === 'info' && 'border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-900 dark:bg-blue-950 dark:text-blue-200')}>
              {t.texto}
            </div>
          ))}
        </div>,
        document.body,
      )}
    </ToastCtx.Provider>
  );
}

// ---------------------------------------------------------------- Cabeçalho de página (título + caminho + ações)
export function CabecalhoPagina({ titulo, caminho, acoes, children }: {
  titulo: ReactNode; caminho?: { rotulo: string; para?: string }[]; acoes?: ReactNode; children?: ReactNode;
}) {
  const cor = useCor();
  return (
    <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        {caminho && caminho.length > 0 && (
          <nav aria-label="Caminho" className="mb-1 flex flex-wrap items-center gap-1 text-[13px] texto-sec">
            {caminho.map((c, i) => (
              <span key={i} className="flex items-center gap-1">
                {i > 0 && <span aria-hidden>›</span>}
                {c.para ? <a href={c.para} className="hover:text-primaria hover:underline">{c.rotulo}</a> : <span>{c.rotulo}</span>}
              </span>
            ))}
          </nav>
        )}
        <h1 className="text-titulo font-bold tracking-tight">{titulo}</h1>
        <div aria-hidden className={cx('mt-1.5 h-1 w-16 rounded-full bg-gradient-to-r', cor.gradiente)} />
        {children}
      </div>
      {acoes && <div className="flex flex-wrap items-center gap-2">{acoes}</div>}
    </div>
  );
}

// ---------------------------------------------------------------- Indicador numérico
export function Indicador({ rotulo, valor, detalhe, icone, aoClicar, tom }: {
  rotulo: string; valor: ReactNode; detalhe?: ReactNode; icone?: ReactNode; aoClicar?: () => void; tom?: 'alerta' | 'critico' | 'ok';
}) {
  const Tag = aoClicar ? 'button' : 'div';
  const cor = corDoTexto(rotulo);
  return (
    <Tag onClick={aoClicar} className={cx('cartao relative flex flex-col gap-1 overflow-hidden p-4 pt-5 text-left', aoClicar && cx('transition-all hover:-translate-y-0.5 hover:shadow-lg hover:ring-2', cor.anel))}>
      <span aria-hidden className={cx('absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r', cor.gradiente)} />
      <div className="flex items-center justify-between gap-2 text-[13px] texto-sec">
        <span className="font-medium">{rotulo}</span>
        {icone && <span className={cx('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', cor.icone)}>{icone}</span>}
      </div>
      <div className={cx('num text-2xl font-semibold',
        tom === 'critico' && 'text-red-600 dark:text-red-400', tom === 'alerta' && 'text-orange-600 dark:text-orange-400',
        tom === 'ok' && 'text-emerald-700 dark:text-emerald-400')}>{valor}</div>
      {detalhe && <div className="text-xs texto-sec">{detalhe}</div>}
    </Tag>
  );
}
