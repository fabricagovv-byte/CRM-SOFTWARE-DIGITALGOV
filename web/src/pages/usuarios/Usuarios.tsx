import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Ban, CheckCircle2, Copy, KeyRound, LogOut, Pencil, RotateCcw, ShieldOff, Trash2, Unlock, UserPlus } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../../lib/api';
import { useAuth, type Perfil } from '../../lib/auth';
import { fmtDataHora, fmtNumero, NOMES_ACAO, tempoRelativo } from '../../lib/formato';
import { Lista } from '../../components/Lista';
import { PaginaCadastro } from '../../components/Cadastro';
import { RotuloRef, SelecaoRef } from '../../components/SelecaoRef';
import { Anexos, CabecalhoDetalhe, Comentarios, LinhaDoTempo } from '../../components/Detalhe';
import {
  Abas, Botao, CabecalhoPagina, Campo, Cartao, Entrada, ErroCaixa, Esqueleto, Etiqueta, Modal, Painel,
  useConfirmar, useToast,
} from '../../components/ui';
import { Limites, Permissoes } from './Permissoes';

export const PERFIS: { valor: Perfil; rotulo: string; descricao: string }[] = [
  { valor: 'ADM', rotulo: 'ADM', descricao: 'Dono/diretoria: acesso total, configurações, usuários e auditoria. Exige 2 fatores.' },
  { valor: 'GERENTE', rotulo: 'Gerente', descricao: 'Opera e vende. Não vê caixa geral, DRE, contas bancárias nem folha.' },
  { valor: 'SUPORTE', rotulo: 'Suporte', descricao: 'Atendimento e operadores. Não vê valores em R$.' },
];

interface Usuario {
  id: string; nome: string; email: string; perfil: Perfil; meta_diaria_paginas: number | null; ativo: boolean; funcao_id: string | null; telefone: string | null;
  dois_fatores: boolean; ultimo_acesso: string | null; tentativas_falhas: number; bloqueado_ate: string | null;
  deve_trocar_senha: boolean; senha_alterada_em: string | null; termo_versao_aceita: string | null; termo_aceito_em: string | null;
  criado_em: string; atualizado_em: string; arquivado: boolean; criado_por_nome: string | null;
  resumo: { acessos_30d: number; falhas_30d: number; alteracoes_30d: number };
  atividade_recente: { id: number; data_hora: string; tabela: string; acao: string; descricao: string | null }[];
}

export function situacao(u: Pick<Usuario, 'arquivado' | 'ativo' | 'bloqueado_ate' | 'ultimo_acesso'>) {
  if (u.arquivado) return 'Arquivado';
  if (!u.ativo) return 'Inativo';
  if (u.bloqueado_ate && new Date(u.bloqueado_ate) > new Date()) return 'Bloqueado';
  if (!u.ultimo_acesso) return 'Convidado';
  return 'Ativo';
}

function LinkGerado({ link, aoFechar, titulo }: { link: string | null; aoFechar: () => void; titulo: string }) {
  const toast = useToast();
  const url = link ? `${window.location.origin}${link}` : '';
  return (
    <Modal aberto={!!link} aoFechar={aoFechar} titulo={titulo} rodape={<Botao onClick={aoFechar}>Fechar</Botao>}>
      <div className="space-y-3 text-sm">
        <p>Envie este link para a pessoa. Ele vale por tempo limitado e só pode ser usado uma vez.</p>
        <div className="flex gap-2">
          <Entrada readOnly value={url} onFocus={(e) => e.target.select()} />
          <Botao variante="secundario" icone={<Copy className="h-4 w-4" />} onClick={async () => { await navigator.clipboard.writeText(url); toast('Link copiado'); }}>Copiar</Botao>
        </div>
        <p className="text-xs texto-sec">Quando o envio por e-mail estiver configurado (Configurações › Integrações), o convite também poderá seguir automaticamente.</p>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------ Formulário (painel lateral)
interface DadosForm { nome: string; email: string; perfil: Perfil | ''; meta_diaria_paginas: string; funcao_id: string; telefone: string }
const VAZIO: DadosForm = { nome: '', email: '', perfil: '', meta_diaria_paginas: '', funcao_id: '', telefone: '' };

export function FormUsuario({ aberto, usuario, aoFechar, aoSalvar }: {
  aberto: boolean; usuario?: Usuario | null; aoFechar: () => void; aoSalvar: (id: string, link?: string, novo?: boolean) => void;
}) {
  const toast = useToast();
  const confirmar = useConfirmar();
  const [d, setD] = useState<DadosForm>(VAZIO);
  const [inicial, setInicial] = useState<DadosForm>(VAZIO);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [salvando, setSalvando] = useState<false | 'salvar' | 'novo'>(false);
  useEffect(() => {
    if (!aberto) return;
    const v = usuario ? { nome: usuario.nome, email: usuario.email, perfil: usuario.perfil, meta_diaria_paginas: usuario.meta_diaria_paginas?.toString() ?? '', funcao_id: usuario.funcao_id ?? '', telefone: usuario.telefone ?? '' } : VAZIO;
    setD(v); setInicial(v); setErros({});
  }, [aberto, usuario]);
  const sujo = JSON.stringify(d) !== JSON.stringify(inicial);
  useEffect(() => {
    if (!aberto || !sujo) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [aberto, sujo]);

  // validação em tempo real
  const validar = (x: DadosForm) => {
    const e: Record<string, string> = {};
    if (x.nome.trim().length < 3) e.nome = 'Informe o nome completo';
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x.email.trim())) e.email = 'E-mail inválido';
    if (!x.perfil) e.perfil = 'Escolha o perfil';
    if (x.meta_diaria_paginas && !(Number(x.meta_diaria_paginas) >= 0)) e.meta_diaria_paginas = 'Informe um número maior ou igual a zero';
    return e;
  };
  const mudar = (k: keyof DadosForm, v: string) => {
    const n = { ...d, [k]: v }; setD(n);
    if (Object.keys(erros).length) setErros(validar(n));
  };

  async function fechar() {
    if (sujo) {
      const { ok } = await confirmar({ titulo: 'Descartar alterações?', texto: 'Há alterações não salvas neste formulário.', confirmar: 'Descartar', perigo: true });
      if (!ok) return;
    }
    aoFechar();
  }

  async function salvar(e: FormEvent | null, eNovo = false) {
    e?.preventDefault();
    const er = validar(d); setErros(er);
    if (Object.keys(er).length) return;
    setSalvando(eNovo ? 'novo' : 'salvar');
    try {
      const corpo = { nome: d.nome, email: d.email, perfil: d.perfil, meta_diaria_paginas: d.meta_diaria_paginas === '' ? null : Number(d.meta_diaria_paginas), funcao_id: d.funcao_id || null, telefone: d.telefone || null };
      if (usuario) {
        await api.put(`/api/usuarios/${usuario.id}`, corpo);
        toast('Usuário atualizado');
        aoSalvar(usuario.id);
      } else {
        const r = await api.post<{ id: string; link: string }>('/api/usuarios', corpo);
        toast('Usuário cadastrado');
        if (eNovo) { setD(VAZIO); setInicial(VAZIO); aoSalvar(r.id, r.link, true); }
        else aoSalvar(r.id, r.link);
      }
    } catch (e) { toast((e as Error).message, 'erro'); } finally { setSalvando(false); }
  }

  return (
    <Painel aberto={aberto} aoFechar={fechar} titulo={usuario ? 'Editar usuário' : 'Novo usuário'}
      subtitulo={usuario ? usuario.email : 'A pessoa recebe um link para criar a própria senha.'}
      rodape={<>
        <Botao variante="secundario" onClick={fechar}>Cancelar</Botao>
        {!usuario && <Botao variante="secundario" carregando={salvando === 'novo'} onClick={() => salvar(null, true)}>Salvar e novo</Botao>}
        <Botao type="submit" form="form-usuario" carregando={salvando === 'salvar'}>Salvar</Botao>
      </>}>
      <form id="form-usuario" onSubmit={(e) => salvar(e)} className="space-y-6">
        <section className="space-y-4">
          <h3 className="text-sm font-semibold uppercase tracking-wide texto-sec">Identificação</h3>
          <Campo rotulo="Nome completo" obrigatorio erro={erros.nome}>
            <Entrada autoFocus value={d.nome} onChange={(e) => mudar('nome', e.target.value)} erro={!!erros.nome} />
          </Campo>
          <Campo rotulo="E-mail" obrigatorio erro={erros.email}>
            <Entrada type="email" value={d.email} onChange={(e) => mudar('email', e.target.value)} erro={!!erros.email} />
          </Campo>
          <div className="grid gap-4 sm:grid-cols-2">
            <Campo rotulo="Função na empresa" ajuda="Ex.: Operador de scanner, Supervisor. Cadastre em Usuários › Funções.">
              <SelecaoRef recurso="funcoes" valor={d.funcao_id || null} onChange={(v) => mudar('funcao_id', v ?? '')} placeholder="Escolha a função" />
            </Campo>
            <Campo rotulo="Telefone / WhatsApp">
              <Entrada type="tel" value={d.telefone} maxLength={30} onChange={(e) => mudar('telefone', e.target.value)} />
            </Campo>
          </div>
        </section>
        <section className="space-y-4">
          <h3 className="text-sm font-semibold uppercase tracking-wide texto-sec">Acesso</h3>
          <Campo rotulo="Perfil" obrigatorio erro={erros.perfil}>
            <div className="space-y-2">
              {PERFIS.map((p) => (
                <label key={p.valor} className={`flex cursor-pointer gap-3 rounded-lg border p-3 text-sm ${d.perfil === p.valor ? 'border-primaria bg-primaria-suave/40 dark:bg-blue-950/40' : 'border-borda dark:border-slate-700'}`}>
                  <input type="radio" name="perfil" value={p.valor} checked={d.perfil === p.valor} onChange={() => mudar('perfil', p.valor)} className="mt-0.5 accent-[#1E40AF]" />
                  <span><b>{p.rotulo}</b><span className="block text-xs texto-sec">{p.descricao}</span></span>
                </label>
              ))}
            </div>
          </Campo>
          <Campo rotulo="Meta diária de páginas" erro={erros.meta_diaria_paginas} ajuda="Para operadores de digitalização. Usada no dashboard e no painel de produtividade.">
            <Entrada type="number" min={0} step={100} value={d.meta_diaria_paginas} onChange={(e) => mudar('meta_diaria_paginas', e.target.value)} />
          </Campo>
        </section>
      </form>
    </Painel>
  );
}

// ------------------------------------------------------------------ Página com abas: Usuários | Permissões | Limites
export function PaginaUsuarios({ aba = 'usuarios' }: { aba?: 'usuarios' | 'funcoes' | 'permissoes' | 'limites' }) {
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const toast = useToast();
  const confirmar = useConfirmar();
  const [form, setForm] = useState(params.get('novo') === '1');
  const [link, setLink] = useState<{ link: string; id: string; abrir: boolean } | null>(null);
  const [atualizar, setAtualizar] = useState(0);
  useEffect(() => { if (params.get('novo') === '1') { setForm(true); params.delete('novo'); setParams(params, { replace: true }); } }, [params, setParams]);

  const lote = (acao: string, rotulo: string) => async (ids: string[]) => {
    const { ok } = await confirmar({ titulo: `${rotulo} ${ids.length} usuário(s)?`, perigo: acao !== 'ativar', confirmar: rotulo });
    if (!ok) return;
    try { await api.post('/api/usuarios-lote', { ids, acao }); toast(`${ids.length} usuário(s) atualizados`); }
    catch (e) { toast((e as Error).message, 'erro'); }
  };

  return (
    <>
      <CabecalhoPagina titulo="Usuários e acessos" caminho={[{ rotulo: 'Administração' }, { rotulo: 'Usuários' }]} />
      <div className="mb-4">
        <Abas ativa={aba} onChange={(a) => nav(a === 'usuarios' ? '/usuarios' : `/usuarios/${a}`)} abas={[
          { id: 'usuarios', rotulo: 'Usuários' }, { id: 'funcoes', rotulo: 'Funções' }, { id: 'permissoes', rotulo: 'Permissões por perfil' }, { id: 'limites', rotulo: 'Limites de aprovação' },
        ]} />
      </div>
      {aba === 'funcoes' ? <PaginaCadastro recurso="funcoes" titulo="" /> : aba === 'permissoes' ? <Permissoes /> : aba === 'limites' ? <Limites /> : (
        <Lista id="usuarios" endpoint="/api/usuarios" atualizar={atualizar}
          novo={{ rotulo: 'Novo usuário', aoClicar: () => setForm(true) }}
          linkLinha={(l) => `/usuarios/${l._id}`}
          vazio={{ titulo: 'Nenhum usuário cadastrado' }}
          ocultas={['criado_em']}
          filtros={[
            { chave: 'perfil', rotulo: 'Perfil', tipo: 'selecao', opcoes: PERFIS.map((p) => ({ valor: p.valor, rotulo: p.rotulo })) },
            { chave: 'funcao_id', rotulo: 'Função', tipo: 'selecao', ref: 'funcoes' },
            { chave: 'situacao', rotulo: 'Situação', tipo: 'selecao', opcoes: ['Ativo', 'Convidado', 'Bloqueado', 'Inativo', 'Arquivado'].map((x) => ({ valor: x, rotulo: x })) },
            { chave: 'dois_fatores', rotulo: '2 fatores', tipo: 'selecao', opcoes: [{ valor: 'sim', rotulo: 'Ativado' }, { valor: 'nao', rotulo: 'Desativado' }] },
            { chave: 'arquivados', rotulo: 'Incluir arquivados', tipo: 'selecao', opcoes: [{ valor: 'sim', rotulo: 'Sim' }] },
          ]}
          celula={{
            perfil: (v) => <Etiqueta cor={v === 'ADM' ? 'roxo' : v === 'GERENTE' ? 'azul' : 'cinza'}>{PERFIS.find((p) => p.valor === v)?.rotulo ?? String(v)}</Etiqueta>,
            dois_fatores: (v) => v ? <Etiqueta cor="verde">Ativado</Etiqueta> : <Etiqueta cor="cinza">Não</Etiqueta>,
            ultimo_acesso: (v) => v ? <span title={fmtDataHora(v)}>{tempoRelativo(v)}</span> : <span className="texto-sec">nunca</span>,
          }}
          acoesLote={[
            { rotulo: 'Ativar', executar: lote('ativar', 'Ativar') },
            { rotulo: 'Desativar', executar: lote('desativar', 'Desativar') },
            { rotulo: 'Arquivar', perigo: true, executar: lote('arquivar', 'Arquivar') },
          ]} />
      )}
      <FormUsuario aberto={form} aoFechar={() => setForm(false)}
        aoSalvar={(id, l, novo) => {
          setAtualizar((x) => x + 1);
          if (!novo) setForm(false);
          // mostra o link do convite e, ao fechar, abre o detalhe do usuário criado
          if (l) setLink({ link: l, id, abrir: !novo }); else if (!novo) nav(`/usuarios/${id}`);
        }} />
      <LinkGerado link={link?.link ?? null} titulo="Convite de acesso"
        aoFechar={() => { const x = link; setLink(null); if (x?.abrir) nav(`/usuarios/${x.id}`); }} />
    </>
  );
}

// ------------------------------------------------------------------ Detalhe
interface Sessao { id: string; criada_em: string; ultimo_uso: string; expira_em: string; ip: string | null; user_agent: string | null; ativa: boolean }

function navegador(ua: string | null) {
  if (!ua) return '—';
  const nav = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Outro';
  const so = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  return `${nav}${so ? ` · ${so}` : ''}`;
}

export function DetalheUsuario() {
  const { id = '' } = useParams();
  const { sessao } = useAuth();
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const confirmar = useConfirmar();
  const [aba, setAba] = useState('resumo');
  const [editar, setEditar] = useState(false);
  const [link, setLink] = useState<{ link: string; titulo: string } | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const r = useQuery({ queryKey: ['usuario', id], queryFn: () => api.get<Usuario>(`/api/usuarios/${id}`) });
  const sessoes = useQuery({ queryKey: ['usuario-sessoes', id], enabled: aba === 'sessoes', queryFn: () => api.get<Sessao[]>(`/api/usuarios/${id}/sessoes`) });
  if (!/^[0-9a-f-]{36}$/i.test(id)) return <Navigate to="/usuarios" replace />;
  if (r.error) return <ErroCaixa erro={r.error} />;
  if (r.isLoading || !r.data) return <Esqueleto linhas={6} colunas={3} />;
  const u = r.data;
  const proprio = u.id === sessao?.usuario.id;
  const sit = situacao(u);
  const recarregar = () => { qc.invalidateQueries({ queryKey: ['usuario', id] }); qc.invalidateQueries({ queryKey: ['linha-do-tempo', 'usuarios', id] }); qc.invalidateQueries({ queryKey: ['lista'] }); };

  async function acao(nome: string, opcoes: { titulo: string; texto?: string; perigo?: boolean; sucesso: string; linkTitulo?: string }) {
    const { ok } = await confirmar({ titulo: opcoes.titulo, texto: opcoes.texto, perigo: opcoes.perigo });
    if (!ok) return;
    setOcupado(nome);
    try {
      const res = await api.post<{ link?: string }>(`/api/usuarios/${id}/${nome}`);
      toast(opcoes.sucesso);
      if (res.link && opcoes.linkTitulo) setLink({ link: res.link, titulo: opcoes.linkTitulo });
      recarregar();
    } catch (e) { toast((e as Error).message, 'erro'); } finally { setOcupado(null); }
  }

  async function excluir() {
    const { ok } = await confirmar({ titulo: 'Excluir definitivamente?', texto: 'Esta ação não pode ser desfeita. O histórico na auditoria é mantido.', perigo: true, confirmar: 'Excluir', pedirMotivo: true });
    if (!ok) return;
    try { await api.del(`/api/usuarios/${id}`); toast('Usuário excluído'); nav('/usuarios'); } catch (e) { toast((e as Error).message, 'erro'); }
  }

  return (
    <>
      <nav className="mb-2 text-[13px] texto-sec"><a href="/usuarios" className="hover:underline">Usuários</a> › {u.nome}</nav>
      <CabecalhoDetalhe codigo={PERFIS.find((p) => p.valor === u.perfil)?.rotulo} titulo={u.nome}
        status={<><Etiqueta>{sit}</Etiqueta>{u.dois_fatores ? <Etiqueta cor="verde">2 fatores</Etiqueta> : u.perfil === 'ADM' ? <Etiqueta cor="amarelo">2 fatores pendente</Etiqueta> : null}</>}
        numeros={[
          { rotulo: 'Último acesso', valor: u.ultimo_acesso ? tempoRelativo(u.ultimo_acesso) : 'nunca' },
          { rotulo: 'Acessos (30 dias)', valor: fmtNumero(u.resumo.acessos_30d) },
          { rotulo: 'Falhas de login (30 dias)', valor: fmtNumero(u.resumo.falhas_30d) },
          { rotulo: 'Alterações feitas (30 dias)', valor: fmtNumero(u.resumo.alteracoes_30d) },
        ]}
        acoes={u.arquivado ? (
          <>
            <Botao variante="secundario" icone={<RotateCcw className="h-4 w-4" />} carregando={ocupado === 'restaurar'}
              onClick={() => acao('restaurar', { titulo: 'Restaurar usuário?', sucesso: 'Usuário restaurado' })}>Restaurar</Botao>
            {sessao?.usuario.perfil === 'ADM' && <Botao variante="perigo" icone={<Trash2 className="h-4 w-4" />} onClick={excluir}>Excluir definitivamente</Botao>}
          </>
        ) : (
          <>
            <Botao variante="secundario" icone={<Pencil className="h-4 w-4" />} onClick={() => setEditar(true)}>Editar</Botao>
            {!u.ultimo_acesso ? (
              <Botao variante="secundario" icone={<UserPlus className="h-4 w-4" />} carregando={ocupado === 'convite'}
                onClick={() => acao('convite', { titulo: 'Gerar novo convite?', texto: 'O link anterior deixa de valer.', sucesso: 'Convite gerado', linkTitulo: 'Convite de acesso' })}>Gerar convite</Botao>
            ) : (
              <Botao variante="secundario" icone={<KeyRound className="h-4 w-4" />} carregando={ocupado === 'redefinir-senha'}
                onClick={() => acao('redefinir-senha', { titulo: 'Gerar link de redefinição de senha?', texto: 'O link vale por 24 horas. Ao usar, as sessões abertas são encerradas.', sucesso: 'Link gerado', linkTitulo: 'Redefinição de senha' })}>Redefinir senha</Botao>
            )}
            {sit === 'Bloqueado' && (
              <Botao variante="secundario" icone={<Unlock className="h-4 w-4" />} carregando={ocupado === 'desbloquear'}
                onClick={() => acao('desbloquear', { titulo: 'Desbloquear acesso?', sucesso: 'Acesso desbloqueado' })}>Desbloquear</Botao>
            )}
            {u.dois_fatores && !proprio && (
              <Botao variante="secundario" icone={<ShieldOff className="h-4 w-4" />} carregando={ocupado === 'resetar-2fa'}
                onClick={() => acao('resetar-2fa', { titulo: 'Redefinir 2 fatores?', texto: 'Use quando a pessoa perdeu o celular. As sessões são encerradas e, se for ADM, ela cadastra de novo no próximo acesso.', perigo: true, sucesso: '2 fatores redefinido' })}>Redefinir 2 fatores</Botao>
            )}
            {!proprio && (u.ativo ? (
              <Botao variante="secundario" icone={<Ban className="h-4 w-4" />} carregando={ocupado === 'desativar'}
                onClick={() => acao('desativar', { titulo: 'Desativar usuário?', texto: 'A pessoa perde o acesso imediatamente.', perigo: true, sucesso: 'Usuário desativado' })}>Desativar</Botao>
            ) : (
              <Botao variante="secundario" icone={<CheckCircle2 className="h-4 w-4" />} carregando={ocupado === 'ativar'}
                onClick={() => acao('ativar', { titulo: 'Reativar usuário?', sucesso: 'Usuário reativado' })}>Reativar</Botao>
            ))}
            {!proprio && (
              <Botao variante="secundario" icone={<Archive className="h-4 w-4" />} carregando={ocupado === 'arquivar'}
                onClick={() => acao('arquivar', { titulo: 'Arquivar usuário?', texto: 'O usuário some das listas e perde o acesso. Pode ser restaurado.', perigo: true, sucesso: 'Usuário arquivado' })}>Arquivar</Botao>
            )}
          </>
        )} />

      <div className="mb-4">
        <Abas ativa={aba} onChange={setAba} abas={[
          { id: 'resumo', rotulo: 'Resumo' }, { id: 'dados', rotulo: 'Dados' }, { id: 'sessoes', rotulo: 'Sessões' },
          { id: 'linha', rotulo: 'Linha do tempo' }, { id: 'anexos', rotulo: 'Anexos' }, { id: 'comentarios', rotulo: 'Comentários' },
        ]} />
      </div>

      {aba === 'resumo' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Cartao titulo="Segurança">
            <dl className="grid grid-cols-[auto,1fr] gap-x-6 gap-y-2 text-sm">
              <dt className="texto-sec">Situação</dt><dd><Etiqueta>{sit}</Etiqueta></dd>
              <dt className="texto-sec">2 fatores</dt><dd>{u.dois_fatores ? 'Ativado' : u.perfil === 'ADM' ? 'Será exigido no próximo acesso' : 'Não ativado'}</dd>
              <dt className="texto-sec">Senha</dt><dd>{u.deve_trocar_senha ? 'Ainda é a inicial (troca obrigatória)' : u.senha_alterada_em ? `Alterada em ${fmtDataHora(u.senha_alterada_em)}` : '—'}</dd>
              <dt className="texto-sec">Termo LGPD</dt><dd>{u.termo_aceito_em ? `Versão ${u.termo_versao_aceita}, aceito em ${fmtDataHora(u.termo_aceito_em)}` : 'Não aceito'}</dd>
              {u.bloqueado_ate && <><dt className="texto-sec">Bloqueado até</dt><dd>{fmtDataHora(u.bloqueado_ate)}</dd></>}
            </dl>
          </Cartao>
          <Cartao titulo="Atividade recente">
            {u.atividade_recente.length === 0 ? <p className="text-sm texto-sec">Nenhuma atividade.</p> : (
              <ul className="space-y-2 text-sm">
                {u.atividade_recente.map((a) => (
                  <li key={a.id} className="flex items-start justify-between gap-3">
                    <span><Etiqueta>{NOMES_ACAO[a.acao] ?? a.acao}</Etiqueta> <span className="texto-sec">{a.tabela}</span>{a.descricao ? ` — ${a.descricao}` : ''}</span>
                    <span className="shrink-0 text-xs texto-sec">{tempoRelativo(a.data_hora)}</span>
                  </li>
                ))}
              </ul>
            )}
            <Botao variante="fantasma" tamanho="sm" className="mt-3" onClick={() => nav(`/auditoria?usuario_id=${u.id}`)}>Ver tudo na auditoria</Botao>
          </Cartao>
        </div>
      )}
      {aba === 'dados' && (
        <Cartao titulo="Dados cadastrais" acoes={!u.arquivado && <Botao variante="secundario" tamanho="sm" icone={<Pencil className="h-4 w-4" />} onClick={() => setEditar(true)}>Editar</Botao>}>
          <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
            {[
              ['Nome', u.nome], ['E-mail', u.email], ['Perfil', PERFIS.find((p) => p.valor === u.perfil)?.rotulo],
              ['Função', u.funcao_id ? <RotuloRef recurso="funcoes" id={u.funcao_id} /> : '—'], ['Telefone', u.telefone || '—'],
              ['Meta diária de páginas', u.meta_diaria_paginas != null ? fmtNumero(u.meta_diaria_paginas) : '—'],
              ['Cadastrado em', fmtDataHora(u.criado_em)], ['Cadastrado por', u.criado_por_nome ?? 'Sistema'],
              ['Última alteração', fmtDataHora(u.atualizado_em)],
            ].map(([k, v]) => <div key={String(k)}><dt className="texto-sec">{k}</dt><dd className="font-medium">{v}</dd></div>)}
          </dl>
        </Cartao>
      )}
      {aba === 'sessoes' && (
        <Cartao titulo="Sessões" corpo={false} acoes={
          <Botao variante="secundario" tamanho="sm" icone={<LogOut className="h-4 w-4" />} carregando={ocupado === 'encerrar-sessoes'}
            onClick={() => acao('encerrar-sessoes', { titulo: 'Encerrar todas as sessões?', texto: 'A pessoa precisará entrar de novo em todos os dispositivos.', perigo: true, sucesso: 'Sessões encerradas' }).then(() => sessoes.refetch())}>
            Encerrar todas
          </Botao>}>
          {sessoes.isLoading ? <Esqueleto /> : !sessoes.data?.length ? <p className="p-4 text-sm texto-sec">Nenhuma sessão registrada.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="border-b border-borda text-left text-xs uppercase text-slate-500 dark:border-slate-800">
                  <th className="px-4 py-2">Início</th><th className="px-4 py-2">Último uso</th><th className="px-4 py-2">Dispositivo</th><th className="px-4 py-2">IP</th><th className="px-4 py-2">Situação</th>
                </tr></thead>
                <tbody>
                  {sessoes.data.map((s) => (
                    <tr key={s.id} className="border-b border-borda last:border-0 dark:border-slate-800">
                      <td className="px-4 py-2">{fmtDataHora(s.criada_em)}</td><td className="px-4 py-2">{fmtDataHora(s.ultimo_uso)}</td>
                      <td className="px-4 py-2">{navegador(s.user_agent)}</td><td className="px-4 py-2 font-mono text-xs">{s.ip ?? '—'}</td>
                      <td className="px-4 py-2"><Etiqueta>{s.ativa ? 'Ativa' : 'Encerrada'}</Etiqueta></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Cartao>
      )}
      {aba === 'linha' && <Cartao titulo="Linha do tempo"><LinhaDoTempo tabela="usuarios" id={u.id} /></Cartao>}
      {aba === 'anexos' && <Cartao titulo="Anexos"><Anexos tabela="usuarios" id={u.id} /></Cartao>}
      {aba === 'comentarios' && <Cartao titulo="Comentários"><Comentarios tabela="usuarios" id={u.id} /></Cartao>}

      <FormUsuario aberto={editar} usuario={u} aoFechar={() => setEditar(false)} aoSalvar={() => { setEditar(false); recarregar(); }} />
      <LinkGerado link={link?.link ?? null} titulo={link?.titulo ?? ''} aoFechar={() => setLink(null)} />
    </>
  );
}

