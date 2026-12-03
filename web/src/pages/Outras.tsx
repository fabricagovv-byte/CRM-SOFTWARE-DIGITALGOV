import { useQuery } from '@tanstack/react-query';
import { Construction, KeyRound, LogOut } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtDataHora } from '../lib/formato';
import { useTema } from '../layout/AppLayout';
import { Botao, CabecalhoPagina, Campo, Cartao, Entrada, Esqueleto, Etiqueta, Interruptor, useToast, Vazio } from '../components/ui';

/** Módulo do menu ainda não liberado: informa a etapa de construção. */
export function EmBreve() {
  const { sessao } = useAuth();
  const loc = useLocation();
  const m = sessao?.modulos.find((x) => x.rota !== '/' && loc.pathname.startsWith(x.rota));
  return (
    <>
      <CabecalhoPagina titulo={m?.nome ?? 'Módulo'} caminho={[{ rotulo: m?.grupo ?? '' }, { rotulo: m?.nome ?? '' }]} />
      <div className="cartao">
        <Vazio icone={<Construction className="h-6 w-6" />} titulo={`Este módulo será liberado na etapa ${m?.etapa ?? '—'} da construção`}
          texto="O banco de dados, as permissões do seu perfil e a auditoria já estão prontos para recebê-lo."
          acao={<Link to="/" className="text-sm text-primaria hover:underline">Voltar ao dashboard</Link>} />
      </div>
    </>
  );
}

export function NaoEncontrado() {
  return <div className="cartao"><Vazio titulo="Página não encontrada" texto="O endereço não existe ou seu perfil não tem acesso." acao={<Link to="/" className="text-sm text-primaria hover:underline">Ir para o dashboard</Link>} /></div>;
}

interface SessaoAtiva { id: string; criada_em: string; ultimo_uso: string; ip: string | null; ativa: boolean }

export function MeuPerfil() {
  const { sessao, sair } = useAuth();
  const toast = useToast();
  const [escuro, alternar] = useTema();
  const [atual, setAtual] = useState('');
  const [nova, setNova] = useState('');
  const [conf, setConf] = useState('');
  const [salvando, setSalvando] = useState(false);
  const sessoes = useQuery({ queryKey: ['minhas-sessoes'], queryFn: () => api.get<SessaoAtiva[]>('/api/auth/sessoes') });
  const u = sessao!.usuario;
  const valida = nova.length >= 8 && /[A-Za-z]/.test(nova) && /\d/.test(nova) && nova === conf;

  async function trocar(e: FormEvent) {
    e.preventDefault(); setSalvando(true);
    try { await api.post('/api/auth/senha', { atual, nova }); toast('Senha alterada'); setAtual(''); setNova(''); setConf(''); }
    catch (er) { toast((er as Error).message, 'erro'); } finally { setSalvando(false); }
  }

  return (
    <>
      <CabecalhoPagina titulo="Meu perfil e segurança" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Cartao titulo="Meus dados">
          <dl className="grid grid-cols-[140px,1fr] gap-y-2 text-sm">
            <dt className="texto-sec">Nome</dt><dd className="font-medium">{u.nome}</dd>
            <dt className="texto-sec">E-mail</dt><dd>{u.email}</dd>
            <dt className="texto-sec">Perfil</dt><dd><Etiqueta>{u.perfil}</Etiqueta></dd>
            <dt className="texto-sec">2 fatores</dt><dd>{u.dois_fatores ? <Etiqueta cor="verde">Ativado</Etiqueta> : <Etiqueta cor="cinza">Não ativado</Etiqueta>}</dd>
            <dt className="texto-sec">Aparência</dt><dd><Interruptor ligado={escuro} onChange={alternar} rotulo="Modo escuro" /></dd>
          </dl>
          <p className="mt-3 text-xs texto-sec">Nome, e-mail e perfil são alterados pelo administrador.</p>
        </Cartao>
        <Cartao titulo="Trocar senha">
          <form onSubmit={trocar} className="space-y-3">
            <Campo rotulo="Senha atual" obrigatorio><Entrada type="password" autoComplete="current-password" value={atual} onChange={(e) => setAtual(e.target.value)} /></Campo>
            <Campo rotulo="Nova senha" obrigatorio ajuda="Ao menos 8 caracteres, com letras e números"><Entrada type="password" autoComplete="new-password" value={nova} onChange={(e) => setNova(e.target.value)} /></Campo>
            <Campo rotulo="Repita a nova senha" obrigatorio erro={conf && conf !== nova ? 'As senhas não conferem' : null}><Entrada type="password" autoComplete="new-password" value={conf} onChange={(e) => setConf(e.target.value)} /></Campo>
            <Botao type="submit" icone={<KeyRound className="h-4 w-4" />} disabled={!atual || !valida} carregando={salvando}>Alterar senha</Botao>
          </form>
        </Cartao>
        <Cartao titulo="Minhas sessões" className="lg:col-span-2" corpo={false}
          acoes={<Botao variante="secundario" tamanho="sm" icone={<LogOut className="h-4 w-4" />} onClick={async () => {
            await api.post('/api/auth/sessoes/encerrar').catch(() => {}); await sair(); window.location.href = '/login';
          }}>Sair de todos os dispositivos</Botao>}>
          {sessoes.isLoading ? <Esqueleto /> : (
            <ul className="divide-y divide-borda text-sm dark:divide-slate-800">
              {sessoes.data?.slice(0, 10).map((s) => (
                <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
                  <span>Início {fmtDataHora(s.criada_em)} · último uso {fmtDataHora(s.ultimo_uso)} <span className="font-mono text-xs texto-sec">{s.ip}</span></span>
                  <Etiqueta>{s.ativa ? 'Ativa' : 'Encerrada'}</Etiqueta>
                </li>
              ))}
            </ul>
          )}
        </Cartao>
      </div>
    </>
  );
}
