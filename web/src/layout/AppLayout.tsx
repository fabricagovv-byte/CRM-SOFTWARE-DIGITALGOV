// Layout fixo (Parte 0.4): menu lateral por perfil + barra superior + área de trabalho.
import { useQuery } from '@tanstack/react-query';
import { Bell, ChevronsLeft, Sparkles, ChevronsRight, LogOut, Menu, Moon, Plus, Search, Sun, UserCircle2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth, usePreferencia, type Modulo } from '../lib/auth';
import { Icone } from '../components/Icone';
import { cx } from '../components/ui';
import { Assistente } from '../components/Assistente';
import { corDoGrupo, ProvedorCor } from '../lib/cores';

const ROTULO_PERFIL = { ADM: 'Administrador', GERENTE: 'Gerente', SUPORTE: 'Suporte' } as const;

// atalhos de criação rápida: aparecem quando o módulo está disponível e o perfil pode criar
const NOVOS: { modulo: string; rotulo: string; rota: string }[] = [
  { modulo: 'clientes', rotulo: 'Cliente', rota: '/clientes/novo' },
  { modulo: 'contratos', rotulo: 'Contrato', rota: '/contratos/novo' },
  { modulo: 'producao', rotulo: 'Registrar produção', rota: '/producao/registrar' },
  { modulo: 'tarefas', rotulo: 'Tarefa', rota: '/tarefas/nova' },
  { modulo: 'usuarios', rotulo: 'Usuário', rota: '/usuarios?novo=1' },
];

export function useTema(): [boolean, () => void] {
  const [escuro, setEscuro] = useState(() => document.documentElement.classList.contains('dark'));
  const [, salvar] = usePreferencia<string>('tema', 'claro');
  const alternar = () => {
    const novo = !escuro;
    setEscuro(novo);
    document.documentElement.classList.toggle('dark', novo);
    localStorage.setItem('dg-tema', novo ? 'escuro' : 'claro');
    salvar(novo ? 'escuro' : 'claro');
  };
  return [escuro, alternar];
}

function Marca({ compacto }: { compacto?: boolean }) {
  const { sessao } = useAuth();
  return (
    <Link to="/" className="flex items-center gap-2.5 px-1">
      <img src="/marca.svg" alt="" className="h-8 w-8 shrink-0" />
      {!compacto && (
        <span className="leading-tight">
          <span className="block text-[15px] font-bold tracking-tight">{sessao?.empresa['empresa.nome_fantasia'] || 'DigitalGov'}</span>
          <span className="block text-[11px] texto-sec">CRM interno</span>
        </span>
      )}
    </Link>
  );
}

function MenuLateral({ compacto, aoNavegar }: { compacto: boolean; aoNavegar?: () => void }) {
  const { sessao } = useAuth();
  const grupos = useMemo(() => {
    const g = new Map<string, Modulo[]>();
    for (const m of sessao?.modulos ?? []) g.set(m.grupo, [...(g.get(m.grupo) ?? []), m]);
    return [...g.entries()];
  }, [sessao]);
  return (
    <nav className="flex-1 space-y-4 overflow-y-auto px-3 pb-4" aria-label="Menu principal">
      {grupos.map(([grupo, mods]) => (
        <div key={grupo}>
          {!compacto && <p className={cx('mb-1 flex items-center gap-1.5 px-2 text-[11px] font-bold uppercase tracking-wider', corDoGrupo(grupo).texto)}>
            <span aria-hidden className={cx('h-1.5 w-1.5 rounded-full bg-gradient-to-r', corDoGrupo(grupo).gradiente)} />{grupo}</p>}
          <ul className="space-y-0.5">
            {mods.map((m) => (
              <li key={m.codigo}>
                <NavLink to={m.rota} end={m.rota === '/'} onClick={aoNavegar} title={compacto ? m.nome : undefined}
                  className={({ isActive }) => cx(
                    'flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm transition-colors',
                    compacto && 'justify-center',
                    isActive ? cx('font-semibold shadow-sm', corDoGrupo(grupo).ativo)
                      : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800',
                    !m.disponivel && 'opacity-55',
                  )}>
                  <span className={cx('flex h-7 w-7 shrink-0 items-center justify-center rounded-lg', corDoGrupo(grupo).icone)}>
                    <Icone nome={m.icone} className="h-4 w-4" />
                  </span>
                  {!compacto && <span className="flex-1 truncate">{m.nome}</span>}
                  {!compacto && !m.disponivel && (
                    <span className="rounded bg-slate-100 px-1.5 text-[10px] font-medium text-slate-500 dark:bg-slate-800" title="Será liberado nesta etapa de construção">
                      etapa {m.etapa}
                    </span>
                  )}
                </NavLink>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

interface ResultadoBusca { tipo: string; titulo: string; subtitulo: string; rota: string }

function BuscaGlobal() {
  const [q, setQ] = useState('');
  const [aberta, setAberta] = useState(false);
  const [deb, setDeb] = useState('');
  const nav = useNavigate();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { const t = setTimeout(() => setDeb(q.trim()), 250); return () => clearTimeout(t); }, [q]);
  useEffect(() => {
    const h = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setAberta(false); };
    const k = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); ref.current?.querySelector('input')?.focus(); }
    };
    document.addEventListener('mousedown', h); document.addEventListener('keydown', k);
    return () => { document.removeEventListener('mousedown', h); document.removeEventListener('keydown', k); };
  }, []);
  const r = useQuery({
    queryKey: ['busca', deb], enabled: deb.length >= 2,
    queryFn: () => api.get<ResultadoBusca[]>(`/api/busca?q=${encodeURIComponent(deb)}`),
  });
  const ir = (rota: string) => { setAberta(false); setQ(''); nav(rota); };
  return (
    <div ref={ref} className="relative w-full max-w-md">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
      <input value={q} onChange={(e) => { setQ(e.target.value); setAberta(true); }} onFocus={() => setAberta(true)}
        placeholder="Buscar clientes, contratos, projetos, notas, licitações…  (Ctrl+K)"
        className="campo h-9 pl-9" aria-label="Busca global"
        onKeyDown={(e) => { if (e.key === 'Enter' && r.data?.[0]) ir(r.data[0].rota); if (e.key === 'Escape') setAberta(false); }} />
      {aberta && deb.length >= 2 && (
        <div className="absolute left-0 right-0 top-11 z-40 overflow-hidden rounded-lg border border-borda bg-white shadow-lg dark:border-slate-700 dark:bg-slate-900">
          {r.isLoading ? <p className="p-3 text-sm texto-sec">Buscando…</p>
            : !r.data?.length ? <p className="p-3 text-sm texto-sec">Nada encontrado para “{deb}”.</p>
            : r.data.map((x, i) => (
              <button key={i} onClick={() => ir(x.rota)} className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800">
                <span className="w-16 shrink-0 text-[11px] font-medium uppercase text-slate-400">{x.tipo}</span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{x.titulo}</span>
                  <span className="block truncate text-xs texto-sec">{x.subtitulo}</span>
                </span>
              </button>
            ))}
        </div>
      )}
    </div>
  );
}

function Suspenso({ botao, children, alinhar = 'right' }: { botao: (abrir: () => void, aberto: boolean) => React.ReactNode; children: (fechar: () => void) => React.ReactNode; alinhar?: 'left' | 'right' }) {
  const [aberto, setAberto] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const h = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setAberto(false); };
    document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h);
  }, []);
  return (
    <div ref={ref} className="relative">
      {botao(() => setAberto((a) => !a), aberto)}
      {aberto && (
        <div className={cx('absolute top-11 z-40 min-w-[220px] overflow-hidden rounded-lg border border-borda bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-900', alinhar === 'right' ? 'right-0' : 'left-0')}>
          {children(() => setAberto(false))}
        </div>
      )}
    </div>
  );
}

const itemMenu = 'flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-800';

export function AppLayout() {
  const { sessao, sair, pode } = useAuth();
  const [compacto, setCompacto] = usePreferencia<boolean>('menu_compacto', false);
  const [gaveta, setGaveta] = useState(false);
  const [escuro, alternarTema] = useTema();
  const nav = useNavigate();
  const loc = useLocation();
  useEffect(() => setGaveta(false), [loc.pathname]);
  const [assistente, setAssistente] = useState(false);
  const contagem = useQuery({
    queryKey: ['avisos-contagem'], enabled: !!sessao && pode('avisos'), refetchInterval: 60_000,
    queryFn: () => api.get<{ nao_lidos: number; criticos: number }>('/api/avisos/contagem'),
  });
  if (!sessao) return null;
  const u = sessao.usuario;
  const novos = NOVOS.filter((n) => pode(n.modulo, 'criar') && sessao.modulos.find((m) => m.codigo === n.modulo)?.disponivel);
  const avisosDisponivel = sessao.modulos.find((m) => m.codigo === 'avisos')?.disponivel;
  const moduloAtual = [...sessao.modulos].filter((m) => m.rota === '/' ? loc.pathname === '/' : loc.pathname.startsWith(m.rota))
    .sort((a, b) => b.rota.length - a.rota.length)[0];
  const corAtual = corDoGrupo(moduloAtual?.grupo);

  return (
    <div className="flex h-screen overflow-hidden">
      {/* menu lateral (desktop) */}
      <aside className={cx('hidden shrink-0 flex-col border-r border-borda bg-white transition-[width] dark:border-slate-800 dark:bg-slate-900 lg:flex', compacto ? 'w-[68px]' : 'w-[240px]')}>
        <div className={cx('flex h-14 items-center', compacto ? 'justify-center' : 'px-4')}><Marca compacto={compacto} /></div>
        <MenuLateral compacto={compacto} />
        <button onClick={() => setCompacto(!compacto)} className="m-3 flex items-center justify-center gap-2 rounded-lg py-1.5 text-xs texto-sec hover:bg-slate-100 dark:hover:bg-slate-800"
          aria-label={compacto ? 'Expandir menu' : 'Recolher menu'}>
          {compacto ? <ChevronsRight className="h-4 w-4" /> : <><ChevronsLeft className="h-4 w-4" /> Recolher</>}
        </button>
      </aside>

      {/* gaveta (celular/tablet) */}
      {gaveta && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setGaveta(false)} />
          <aside className="relative flex h-full w-[260px] flex-col bg-white dark:bg-slate-900">
            <div className="flex h-14 items-center justify-between px-4">
              <Marca />
              <button onClick={() => setGaveta(false)} aria-label="Fechar menu"><X className="h-5 w-5" /></button>
            </div>
            <MenuLateral compacto={false} aoNavegar={() => setGaveta(false)} />
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <div aria-hidden className={cx('h-1 shrink-0 bg-gradient-to-r transition-all', corAtual.gradiente)} />
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-borda bg-white px-3 dark:border-slate-800 dark:bg-slate-900 sm:px-5">
          <button className="rounded p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 lg:hidden" onClick={() => setGaveta(true)} aria-label="Abrir menu">
            <Menu className="h-5 w-5" />
          </button>
          <BuscaGlobal />
          <div className="ml-auto flex items-center gap-1.5">
            {novos.length > 0 && (
              <Suspenso botao={(abrir) => (
                <button onClick={abrir} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600 px-3 text-sm font-medium text-white shadow-sm shadow-indigo-500/30 hover:brightness-110">
                  <Plus className="h-4 w-4" /><span className="hidden sm:inline">Novo</span>
                </button>
              )}>
                {(fechar) => novos.map((n) => (
                  <button key={n.rota} className={itemMenu} onClick={() => { fechar(); nav(n.rota); }}>{n.rotulo}</button>
                ))}
              </Suspenso>
            )}
            <button disabled={!avisosDisponivel} title={avisosDisponivel ? (contagem.data ? `${contagem.data.nao_lidos} aviso(s) não lido(s)${contagem.data.criticos ? `, ${contagem.data.criticos} crítico(s)` : ''}` : 'Avisos') : 'Central de avisos indisponível'}
              onClick={() => nav('/avisos')}
              className="relative rounded-lg p-2 text-slate-600 hover:bg-slate-100 disabled:opacity-50 dark:text-slate-300 dark:hover:bg-slate-800" aria-label="Avisos">
              <Bell className="h-5 w-5" />
              {!!contagem.data?.nao_lidos && (
                <span className={cx('absolute -right-0.5 -top-0.5 min-w-[18px] rounded-full px-1 text-center text-[10px] font-bold leading-[18px] text-white',
                  contagem.data.criticos ? 'bg-gradient-to-r from-rose-500 to-red-600' : 'bg-gradient-to-r from-blue-600 to-violet-600')}>{contagem.data.nao_lidos > 99 ? '99+' : contagem.data.nao_lidos}</span>
              )}
            </button>
            <button onClick={() => setAssistente((a) => !a)} title="Assistente: pergunte sobre os dados"
              className="rounded-lg p-2 text-fuchsia-600 hover:bg-fuchsia-50 dark:text-fuchsia-300 dark:hover:bg-fuchsia-950" aria-label="Assistente">
              <Sparkles className="h-5 w-5" />
            </button>
            <Suspenso botao={(abrir) => (
              <button onClick={abrir} className="flex items-center gap-2 rounded-lg px-2 py-1 hover:bg-slate-100 dark:hover:bg-slate-800">
                <UserCircle2 className="h-7 w-7 text-slate-400" />
                <span className="hidden text-left leading-tight md:block">
                  <span className="block max-w-[160px] truncate text-sm font-medium">{u.nome}</span>
                  <span className="block text-[11px] texto-sec">{ROTULO_PERFIL[u.perfil]}</span>
                </span>
              </button>
            )}>
              {(fechar) => (
                <>
                  <div className="border-b border-borda px-3 py-2 text-xs texto-sec dark:border-slate-700">{u.email}</div>
                  <button className={itemMenu} onClick={() => { fechar(); nav('/meu-perfil'); }}><UserCircle2 className="h-4 w-4" />Meu perfil e segurança</button>
                  <button className={itemMenu} onClick={() => { alternarTema(); }}>
                    {escuro ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}{escuro ? 'Modo claro' : 'Modo escuro'}
                  </button>
                  <button className={cx(itemMenu, 'text-red-600')} onClick={async () => { fechar(); await sair(); nav('/login'); }}>
                    <LogOut className="h-4 w-4" />Sair
                  </button>
                </>
              )}
            </Suspenso>
          </div>
        </header>
        <main className="flex-1 overflow-y-auto">
          <div className="mx-auto max-w-[1440px] px-3 py-5 sm:px-6">
            <ProvedorCor value={corAtual}><Outlet /></ProvedorCor>
          </div>
        </main>
        <Assistente aberto={assistente} aoFechar={() => setAssistente(false)} />
      </div>
    </div>
  );
}
