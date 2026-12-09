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
import { DetalheCliente, PaginaClientes } from './pages/clientes/Clientes';
import { DetalheContrato, NovoContrato, PaginaContratos } from './pages/contratos/Contratos';
import { DetalheMaquina, LancarProducao, PaginaMaquinas, PaginaProducao } from './pages/operacao/Operacao';
import { DetalheProjeto, PaginaProjetos } from './pages/projetos/Projetos';
import { PainelPublico } from './pages/painel/PainelPublico';
import { DetalheMedicao, DetalheNota, DetalheRenovacao, PaginaMedicoes, PaginaNotas, PaginaRenovacoes } from './pages/faturamento/Faturamento';
import { PaginaFluxoCaixa } from './pages/faturamento/FluxoCaixa';
import { DetalhePagar, DetalheReceber, PaginaBancos, PaginaDre, PaginaPagar, PaginaReceber } from './pages/faturamento/Financeiro';
import { DetalheLicitacao, DetalheProposta, PaginaFunil, PaginaLicitacoes, PaginaPropostas, PaginaSimulador } from './pages/comercial/Comercial';
import { ModelosProposta } from './pages/comercial/GeradorProposta';
import { PaginaAvisos, PaginaTarefas } from './pages/Comunicacao';
import { PaginaImportacao, PaginaRelatorios } from './pages/Relatorios';
import { PortalLogin, PortalPainel } from './pages/portal/Portal';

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
  // [módulo, caminho, tela]
  const rotas: [string, string, ReactNode][] = [
    ['clientes', 'clientes', <PaginaClientes />], ['clientes', 'clientes/novo', <Navigate to="/clientes?novo=1" replace />], ['clientes', 'clientes/:id', <DetalheCliente />],
    ['contratos', 'contratos', <PaginaContratos />], ['contratos', 'contratos/novo', <NovoContrato />], ['contratos', 'contratos/:id', <DetalheContrato />],
    ['maquinas', 'maquinas', <PaginaMaquinas />], ['maquinas', 'maquinas/:id', <DetalheMaquina />],
    ['projetos', 'projetos', <PaginaProjetos />], ['projetos', 'projetos/:id', <DetalheProjeto />],
    ['producao', 'producao', <PaginaProducao />], ['producao', 'producao/lancar', <LancarProducao />],
    ['producao', 'producao/registrar', <Navigate to="/producao/lancar" replace />],
    ['medicoes', 'medicoes', <PaginaMedicoes />], ['medicoes', 'medicoes/:id', <DetalheMedicao />],
    ['notas', 'notas', <PaginaNotas />], ['notas', 'notas/:id', <DetalheNota />],
    ['receber', 'receber', <PaginaReceber />], ['receber', 'receber/:id', <DetalheReceber />],
    ['pagar', 'pagar', <PaginaPagar />], ['pagar', 'pagar/:id', <DetalhePagar />],
    ['bancos', 'bancos', <PaginaBancos />], ['caixa', 'caixa', <PaginaFluxoCaixa />], ['dre', 'dre', <PaginaDre />],
    ['renovacoes', 'renovacoes', <PaginaRenovacoes />], ['renovacoes', 'renovacoes/:id', <DetalheRenovacao />],
    ['funil', 'funil', <PaginaFunil />],
    ['propostas', 'propostas', <PaginaPropostas />], ['propostas', 'propostas/simulador', <PaginaSimulador />], ['propostas', 'propostas/modelos', <ModelosProposta />], ['propostas', 'propostas/:id', <DetalheProposta />],
    ['licitacoes', 'licitacoes', <PaginaLicitacoes />], ['licitacoes', 'licitacoes/:id', <DetalheLicitacao />],
    ['avisos', 'avisos', <PaginaAvisos />],
    ['tarefas', 'tarefas', <PaginaTarefas />], ['tarefas', 'tarefas/nova', <PaginaTarefas nova />],
    ['relatorios', 'relatorios', <PaginaRelatorios />], ['importacao', 'importacao', <PaginaImportacao />],
  ];
  const prontas = new Set(['dashboard', 'usuarios', 'configuracoes', 'auditoria', ...rotas.map((r) => r[0])]);
  return (
    <Routes>
      <Route element={<Protegido><AppLayout /></Protegido>}>
        <Route index element={<Dashboard />} />
        <Route path="usuarios" element={<Modulo codigo="usuarios"><PaginaUsuarios /></Modulo>} />
        <Route path="usuarios/permissoes" element={<Modulo codigo="usuarios"><PaginaUsuarios aba="permissoes" /></Modulo>} />
        <Route path="usuarios/limites" element={<Modulo codigo="usuarios"><PaginaUsuarios aba="limites" /></Modulo>} />
        <Route path="usuarios/funcoes" element={<Modulo codigo="usuarios"><PaginaUsuarios aba="funcoes" /></Modulo>} />
        <Route path="usuarios/:id" element={<Modulo codigo="usuarios"><DetalheUsuario /></Modulo>} />
        <Route path="configuracoes" element={<Modulo codigo="configuracoes"><Configuracoes /></Modulo>} />
        <Route path="configuracoes/:secao" element={<Modulo codigo="configuracoes"><Configuracoes /></Modulo>} />
        <Route path="auditoria" element={<Modulo codigo="auditoria"><Auditoria /></Modulo>} />
        <Route path="meu-perfil" element={<MeuPerfil />} />
        {rotas.map(([m, caminho, tela]) => <Route key={caminho} path={caminho} element={<Modulo codigo={m}>{tela}</Modulo>} />)}
        {/* módulos sem tela própria (rotas vindas do banco) */}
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
            <Routes>
              {/* portal do cliente: sessão própria, fora do CRM interno */}
              <Route path="/portal" element={<PortalLogin />} />
              <Route path="/portal/painel" element={<PortalPainel />} />
              {/* painel do projeto por link secreto (gestor e CEO, sem login) */}
              <Route path="/p/:token" element={<PainelPublico />} />
              <Route path="/*" element={
                <ProvedorAuth>
              <Routes>
                <Route path="/login" element={<Login />} />
                <Route path="/login/2fa" element={<SegundoFator />} />
                <Route path="/primeiro-acesso" element={<PrimeiroAcesso />} />
                <Route path="/acesso/:token" element={<DefinirSenha />} />
                <Route path="/*" element={<RotasModulos />} />
              </Routes>
                </ProvedorAuth>
              } />
            </Routes>
          </ProvedorConfirmacao>
        </ProvedorToast>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
