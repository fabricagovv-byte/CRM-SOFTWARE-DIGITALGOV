import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, KeyRound, ShieldCheck } from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { api, ErroApi } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { Botao, Caixa, Campo, Entrada, ErroCaixa } from '../../components/ui';

function Moldura({ titulo, subtitulo, children, largura = 'max-w-sm' }: { titulo: string; subtitulo?: ReactNode; children: ReactNode; largura?: string }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-indigo-100 via-fuchsia-50 to-cyan-100 p-4 dark:from-slate-950 dark:via-indigo-950 dark:to-slate-900">
      <div className={`w-full ${largura}`}>
        <div className="mb-6 flex items-center justify-center gap-2.5">
          <img src="/marca.svg" alt="" className="h-10 w-10" />
          <div className="leading-tight">
            <p className="text-lg font-bold tracking-tight">DigitalGov</p>
            <p className="text-xs texto-sec">CRM interno</p>
          </div>
        </div>
        <div className="cartao relative overflow-hidden p-6 shadow-xl shadow-indigo-500/10">
          <span aria-hidden className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-blue-600 via-fuchsia-500 to-amber-400" />
          <h1 className="text-lg font-semibold">{titulo}</h1>
          {subtitulo && <p className="mt-1 text-sm texto-sec">{subtitulo}</p>}
          <div className="mt-5">{children}</div>
        </div>
        <p className="mt-4 text-center text-xs texto-sec">Acesso restrito à equipe. Todos os acessos são registrados.</p>
      </div>
    </div>
  );
}

const regrasSenha = (s: string) => [
  { ok: s.length >= 8, texto: 'Ao menos 8 caracteres' },
  { ok: /[A-Za-z]/.test(s), texto: 'Letras' },
  { ok: /[0-9]/.test(s), texto: 'Números' },
];

function NovaSenha({ valor, onChange, confirmacao, onConfirmacao }: { valor: string; onChange: (v: string) => void; confirmacao: string; onConfirmacao: (v: string) => void }) {
  return (
    <>
      <Campo rotulo="Nova senha" obrigatorio>
        <Entrada type="password" autoComplete="new-password" value={valor} onChange={(e) => onChange(e.target.value)} />
      </Campo>
      <ul className="flex flex-wrap gap-x-3 text-xs">
        {regrasSenha(valor).map((r) => (
          <li key={r.texto} className={r.ok ? 'text-emerald-700 dark:text-emerald-400' : 'texto-sec'}>{r.ok ? '✓' : '•'} {r.texto}</li>
        ))}
      </ul>
      <Campo rotulo="Repita a nova senha" obrigatorio erro={confirmacao && confirmacao !== valor ? 'As senhas não conferem' : null}>
        <Entrada type="password" autoComplete="new-password" value={confirmacao} onChange={(e) => onConfirmacao(e.target.value)} />
      </Campo>
    </>
  );
}
const senhaValida = (s: string, c: string) => regrasSenha(s).every((r) => r.ok) && s === c;

export function Login() {
  const { sessao, recarregar } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  if (sessao) return <Navigate to="/" replace />;

  async function entrar(e: FormEvent) {
    e.preventDefault();
    setErro(null); setEnviando(true);
    try {
      const r = await api.post<{ status: string }>('/api/auth/login', { email, senha });
      if (r.status === 'mfa' || r.status === 'mfa_cadastro') nav('/login/2fa', { state: { cadastro: r.status === 'mfa_cadastro', de: loc.state } });
      else { await recarregar(); nav((loc.state as { de?: string })?.de ?? '/', { replace: true }); }
    } catch (e) {
      const x = e as ErroApi;
      setErro(x.message);
    } finally { setEnviando(false); }
  }

  return (
    <Moldura titulo="Entrar" subtitulo="Use o e-mail e a senha cadastrados pelo administrador.">
      <form onSubmit={entrar} className="space-y-4">
        <Campo rotulo="E-mail" obrigatorio><Entrada type="email" autoComplete="username" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} required /></Campo>
        <Campo rotulo="Senha" obrigatorio><Entrada type="password" autoComplete="current-password" value={senha} onChange={(e) => setSenha(e.target.value)} required /></Campo>
        {erro && <ErroCaixa erro={new Error(erro)} />}
        <Botao type="submit" className="w-full" carregando={enviando}>Entrar</Botao>
        <p className="text-center text-xs texto-sec">Esqueceu a senha? Peça ao administrador um link de redefinição.</p>
      </form>
    </Moldura>
  );
}

export function SegundoFator() {
  const { recarregar } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const cadastro = (loc.state as { cadastro?: boolean })?.cadastro ?? false;
  const [codigo, setCodigo] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [qr, setQr] = useState<string | null>(null);
  const ini = useQuery({
    queryKey: ['mfa-iniciar'], enabled: cadastro, retry: false, staleTime: Infinity,
    queryFn: () => api.post<{ segredo: string; otpauth: string }>('/api/auth/mfa/iniciar'),
  });
  useEffect(() => { if (ini.data) QRCode.toDataURL(ini.data.otpauth, { margin: 1, width: 200 }).then(setQr); }, [ini.data]);
  useEffect(() => { if (ini.error instanceof ErroApi && ini.error.status === 401) nav('/login', { replace: true }); }, [ini.error, nav]);

  async function confirmar(e: FormEvent) {
    e.preventDefault();
    setErro(null); setEnviando(true);
    try {
      await api.post('/api/auth/mfa', { codigo });
      await recarregar();
      nav('/', { replace: true });
    } catch (e) {
      const x = e as ErroApi;
      if (x.codigo === 'sessao') nav('/login', { replace: true });
      setErro(x.message); setCodigo('');
    } finally { setEnviando(false); }
  }

  return (
    <Moldura titulo={cadastro ? 'Ative a verificação em duas etapas' : 'Verificação em duas etapas'} largura={cadastro ? 'max-w-md' : 'max-w-sm'}
      subtitulo={cadastro
        ? 'Obrigatória para administradores. Escaneie o QR Code com um aplicativo autenticador (Google Authenticator, Microsoft Authenticator, Authy) e digite o código de 6 dígitos.'
        : 'Digite o código de 6 dígitos do seu aplicativo autenticador.'}>
      <form onSubmit={confirmar} className="space-y-4">
        {cadastro && (
          <div className="flex flex-col items-center gap-3 rounded-lg bg-slate-50 p-4 dark:bg-slate-800">
            {ini.error ? <ErroCaixa erro={ini.error} /> : qr ? <img src={qr} alt="QR Code para o aplicativo autenticador" className="rounded bg-white p-1" width={200} height={200} />
              : <div className="esqueleto h-[200px] w-[200px]" />}
            {ini.data && (
              <p className="text-center text-xs texto-sec">Sem câmera? Digite a chave no aplicativo:<br />
                <code className="select-all break-all font-mono text-[13px] text-texto dark:text-slate-100">{ini.data.segredo.match(/.{1,4}/g)?.join(' ')}</code></p>
            )}
          </div>
        )}
        <Campo rotulo="Código de 6 dígitos" obrigatorio>
          <Entrada inputMode="numeric" autoComplete="one-time-code" autoFocus maxLength={7} value={codigo}
            onChange={(e) => setCodigo(e.target.value.replace(/[^\d ]/g, ''))} className="text-center font-mono text-lg tracking-[0.4em]" />
        </Campo>
        {erro && <ErroCaixa erro={new Error(erro)} />}
        <Botao type="submit" className="w-full" carregando={enviando} disabled={codigo.replace(/\D/g, '').length !== 6} icone={<ShieldCheck className="h-4 w-4" />}>
          {cadastro ? 'Ativar e entrar' : 'Confirmar'}
        </Botao>
        <button type="button" className="w-full text-center text-xs texto-sec hover:underline" onClick={async () => { await api.post('/api/auth/logout'); nav('/login'); }}>
          Voltar para o login
        </button>
      </form>
    </Moldura>
  );
}

/** Pendências do primeiro acesso: trocar a senha inicial e aceitar o termo de confidencialidade (LGPD). */
export function PrimeiroAcesso() {
  const { sessao, recarregar, sair } = useAuth();
  const nav = useNavigate();
  const qc = useQueryClient();
  const [atual, setAtual] = useState('');
  const [nova, setNova] = useState('');
  const [conf, setConf] = useState('');
  const [aceite, setAceite] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const termo = useQuery({ queryKey: ['termo'], queryFn: () => api.get<{ texto: string; versao: string }>('/api/auth/termo'), enabled: !!sessao?.usuario.termo_pendente });
  if (!sessao) return <Navigate to="/login" replace />;
  const u = sessao.usuario;
  if (!u.deve_trocar_senha && !u.termo_pendente) return <Navigate to="/" replace />;

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setErro(null); setEnviando(true);
    try {
      if (u.deve_trocar_senha) await api.post('/api/auth/senha', { atual, nova });
      if (u.termo_pendente) await api.post('/api/auth/termo');
      await recarregar();
      qc.invalidateQueries();
      nav('/', { replace: true });
    } catch (e) { setErro((e as Error).message); } finally { setEnviando(false); }
  }

  const pronto = (!u.deve_trocar_senha || (atual && senhaValida(nova, conf))) && (!u.termo_pendente || aceite);
  return (
    <Moldura titulo={`Olá, ${u.nome.split(' ')[0]}`} subtitulo="Antes de começar, conclua estes passos." largura="max-w-lg">
      <form onSubmit={enviar} className="space-y-5">
        {u.deve_trocar_senha && (
          <fieldset className="space-y-3">
            <legend className="mb-2 flex items-center gap-2 text-sm font-semibold"><KeyRound className="h-4 w-4" /> Defina sua senha pessoal</legend>
            <Campo rotulo="Senha atual (a que você recebeu)" obrigatorio>
              <Entrada type="password" autoComplete="current-password" value={atual} onChange={(e) => setAtual(e.target.value)} />
            </Campo>
            <NovaSenha valor={nova} onChange={setNova} confirmacao={conf} onConfirmacao={setConf} />
          </fieldset>
        )}
        {u.termo_pendente && (
          <fieldset className="space-y-3">
            <legend className="mb-2 flex items-center gap-2 text-sm font-semibold"><ShieldCheck className="h-4 w-4" /> Termo de confidencialidade (versão {termo.data?.versao ?? '…'})</legend>
            <div className="max-h-48 overflow-y-auto whitespace-pre-wrap rounded-lg border border-borda bg-slate-50 p-3 text-sm dark:border-slate-700 dark:bg-slate-800">
              {termo.isLoading ? 'Carregando…' : termo.data?.texto}
            </div>
            <Caixa rotulo="Li e concordo com o termo de confidencialidade" checked={aceite} onChange={(e) => setAceite(e.target.checked)} />
          </fieldset>
        )}
        {erro && <ErroCaixa erro={new Error(erro)} />}
        <div className="flex gap-2">
          <Botao variante="secundario" onClick={async () => { await sair(); nav('/login'); }}>Sair</Botao>
          <Botao type="submit" className="flex-1" disabled={!pronto} carregando={enviando}>Continuar</Botao>
        </div>
      </form>
    </Moldura>
  );
}

/** Link de convite ou de redefinição de senha gerado pelo ADM. */
export function DefinirSenha() {
  const { token = '' } = useParams();
  const nav = useNavigate();
  const [nova, setNova] = useState('');
  const [conf, setConf] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [feito, setFeito] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const info = useQuery({ queryKey: ['token', token], retry: false, queryFn: () => api.get<{ tipo: string; nome: string; email: string }>(`/api/auth/token/${token}`) });

  async function enviar(e: FormEvent) {
    e.preventDefault(); setErro(null); setEnviando(true);
    try { await api.post(`/api/auth/token/${token}`, { senha: nova }); setFeito(true); }
    catch (e) { setErro((e as Error).message); } finally { setEnviando(false); }
  }

  if (info.error) return <Moldura titulo="Link inválido"><ErroCaixa erro={info.error} /><Botao className="mt-4 w-full" onClick={() => nav('/login')}>Ir para o login</Botao></Moldura>;
  if (feito) return (
    <Moldura titulo="Senha definida">
      <div className="flex flex-col items-center gap-3 text-center text-sm">
        <CheckCircle2 className="h-10 w-10 text-emerald-600" />
        <p>Pronto! Agora entre com o seu e-mail e a nova senha.</p>
        <Botao className="w-full" onClick={() => nav('/login')}>Ir para o login</Botao>
      </div>
    </Moldura>
  );
  return (
    <Moldura titulo={info.data?.tipo === 'convite' ? 'Bem-vindo(a) à DigitalGov' : 'Redefinir senha'}
      subtitulo={info.data ? <>{info.data.nome} · {info.data.email}<br />Crie sua senha de acesso.</> : 'Carregando…'}>
      <form onSubmit={enviar} className="space-y-3">
        <NovaSenha valor={nova} onChange={setNova} confirmacao={conf} onConfirmacao={setConf} />
        {erro && <ErroCaixa erro={new Error(erro)} />}
        <Botao type="submit" className="w-full" disabled={!senhaValida(nova, conf) || !info.data} carregando={enviando}>Salvar senha</Botao>
      </form>
    </Moldura>
  );
}

