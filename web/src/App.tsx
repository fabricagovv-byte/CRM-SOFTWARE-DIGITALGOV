import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEffect, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ProvedorAuth, useAuth } from './lib/auth';
import { ErroApi } from './lib/api';
import { AppLayout } from './layout/AppLayout';
import { ProvedorConfirmacao, ProvedorToast } from './components/ui';
import { DefinirSenha, Login, PrimeiroAcesso, SegundoFator } from './pages/auth/Acesso';
import { Dashboard } from './pages/Dashboard';
import { DetalheUsuario, PaginaUsuarios } from './pages/usuarios/Usuarios';
import { Configuracoes } from './pages/config/Configuracoes';
import { Auditoria } from './pages/Auditoria';
import { EmBreve, MeuPerfil, NaoEncontrado } from './pages/Outras';

const qc = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      refetchOnWindowFocus: true,
      retry: (n, e) => !(e instanceof ErroApi && e.status < 500) && n < 2,
    },
  },
});

/** Exige sessão; manda para o primeiro acesso se houver pendências. */
function Protegido({ children }: { children: ReactNode }) {
  const { sessao, carregando } = useAuth();
  const loc = useLocation();
  // tema salvo no usuário (vale em qualquer computador)
  useEffect(() => {
    const t = sessao?.usuario.preferencias?.tema;
    if (t) { document.documentElement.classList.toggle('dark', t === 'escuro'); localStorage.setItem('dg-tema', String(t)); }
  }, [sessao?.usuario.preferencias?.tema]);
  if (carregando) return <div className="flex h-screen items-center justify-center texto-sec">Carregando…</div>;
  if (!sessao) return <Navigate to="/login" replace state={{ de: loc.pathname + loc.search }} />;
  if (sessao.usuario.deve_trocar_senha || sessao.usuario.termo_pendente) return <Navigate to="/primeiro-acesso" replace />;
  return <>{children}</>;
}

/** Rota de módulo: só abre se o perfil pode ver (o banco também bloqueia). */
function Modulo({ codigo, children }: { codigo: string; children: ReactNode }) {
  const { sessao, pode } = useAuth();
  if (!pode(codigo)) return <NaoEncontrado />;
  const m = sessao?.modulos.find((x) => x.codigo === codigo);
  if (m && !m.disponivel) return <EmBreve />;
  return <>{children}</>;
}

function RotasModulos() {
  const { sessao } = useAuth();
  const prontas = new Set(['dashboard', 'usuarios', 'configuracoes', 'auditoria']);
  return (
    <Routes>
      <Route element={<Protegido><AppLayout /></Protegido>}>
        <Route index element={<Dashboard />} />
        <Route path="usuarios" element={<Modulo codigo="usuarios"><PaginaUsuarios /></Modulo>} />
        <Route path="usuarios/permissoes" element={<Modulo codigo="usuarios"><PaginaUsuarios aba="permissoes" /></Modulo>} />
        <Route path="usuarios/limites" element={<Modulo codigo="usuarios"><PaginaUsuarios aba="limites" /></Modulo>} />
        <Route path="usuarios/:id" element={<Modulo codigo="usuarios"><DetalheUsuario /></Modulo>} />
        <Route path="configuracoes" element={<Modulo codigo="configuracoes"><Configuracoes /></Modulo>} />
        <Route path="configuracoes/:secao" element={<Modulo codigo="configuracoes"><Configuracoes /></Modulo>} />
        <Route path="auditoria" element={<Modulo codigo="auditoria"><Auditoria /></Modulo>} />
        <Route path="meu-perfil" element={<MeuPerfil />} />
        {/* módulos das próximas etapas (rotas vindas do banco) */}
        {sessao?.modulos.filter((m) => !prontas.has(m.codigo)).map((m) => (
          <Route key={m.codigo} path={`${m.rota.slice(1)}/*`} element={<Modulo codigo={m.codigo}><EmBreve /></Modulo>} />
        ))}
        <Route path="*" element={<NaoEncontrado />} />
      </Route>
    </Routes>
  );
}

export function App() {
  return (
    <QueryClientProvider client={qc}>
      <BrowserRouter>
        <ProvedorToast>
          <ProvedorConfirmacao>
            <ProvedorAuth>
              <Routes>
                <Route path="/login" element={<Login />} />
                <Route path="/login/2fa" element={<SegundoFator />} />
                <Route path="/primeiro-acesso" element={<PrimeiroAcesso />} />
                <Route path="/acesso/:token" element={<DefinirSenha />} />
                <Route path="/*" element={<RotasModulos />} />
              </Routes>
            </ProvedorAuth>
          </ProvedorConfirmacao>
        </ProvedorToast>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
