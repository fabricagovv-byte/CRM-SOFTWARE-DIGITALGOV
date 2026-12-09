// Módulos 12 e 13: Central de avisos, Tarefas (quadro) e Agenda.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlarmClock, CheckCheck, CheckCircle2, ExternalLink } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, qs } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtData, tempoRelativo } from '../lib/formato';
import { PainelCadastro, PaginaCadastro } from '../components/Cadastro';
import { Calendario, faixaMes, type EventoCal } from '../components/Calendario';
import { Kanban } from '../components/Kanban';
import {
  Abas, AreaTexto, Botao, CabecalhoPagina, Campo, Caixa, cx, Entrada, ErroCaixa, Esqueleto, Etiqueta, Modal, Selecao, useToast, Vazio,
} from '../components/ui';

/** Rota da tela de um registro a partir da tabela (avisos, tarefas e agenda apontam para registros). */
export function rotaDoRegistro(tabela?: string | null, id?: string | null) {
  if (!tabela || !id) return null;
  const m: Record<string, string> = {
    clientes: '/clientes/', contratos: '/contratos/', maquinas: '/maquinas/', projetos: '/projetos/', medicoes: '/medicoes/', notas_fiscais: '/notas/',
    contas_receber: '/receber/', contas_pagar: '/pagar/', renovacoes: '/renovacoes/', licitacoes: '/licitacoes/', propostas: '/propostas/',
  };
  if (m[tabela]) return m[tabela] + id;
  if (tabela === 'certidoes') return '/licitacoes?aba=certidoes';
  if (tabela === 'oportunidades') return '/funil';
  if (tabela === 'tarefas') return '/tarefas';
  return null;
}

// ================================================================ AVISOS
interface Aviso { id: string; tipo: string; tipo_descricao: string; prioridade: string; mensagem: string; tabela: string | null; registro_id: string | null; status: string;
  criado_em: string; adiado_ate: string | null; comentario_resolucao: string | null; resolvido_em: string | null; resolvido_por_nome: string | null; lido: boolean }

const COR_PRIORIDADE: Record<string, 'vermelho' | 'laranja' | 'amarelo' | 'cinza'> = { Crítica: 'vermelho', Alta: 'laranja', Média: 'amarelo', Baixa: 'cinza' };

export function PaginaAvisos() {
  const nav = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const { pode } = useAuth();
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? 'abertos';
  const prioridade = params.get('prioridade') ?? '';
  const [busca, setBusca] = useState('');
  const [resolver, setResolver] = useState<Aviso | null>(null);
  const [adiar, setAdiar] = useState<Aviso | null>(null);
  const [comentario, setComentario] = useState('');
  const [ate, setAte] = useState(new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10));
  const r = useQuery({ queryKey: ['avisos', status, prioridade, busca], queryFn: () => api.get<Aviso[]>(`/api/avisos${qs({ status, prioridade, q: busca })}`) });
  const atualizar = () => { r.refetch(); qc.invalidateQueries({ queryKey: ['avisos-contagem'] }); };
  const mudar = (k: string, v: string) => { const n = new URLSearchParams(params); if (v) n.set(k, v); else n.delete(k); setParams(n, { replace: true }); };

  async function abrir(a: Aviso) {
    if (!a.lido) await api.post(`/api/avisos/${a.id}/lido`).catch(() => {});
    const rota = rotaDoRegistro(a.tabela, a.registro_id);
    if (rota) nav(rota); else atualizar();
  }
  async function acao(url: string, corpo: object, msg: string) {
    try { await api.post(url, corpo); toast(msg); atualizar(); } catch (e) { toast((e as Error).message, 'erro'); }
  }

  return (
    <>
      <CabecalhoPagina titulo="Avisos" caminho={[{ rotulo: 'Visão geral' }, { rotulo: 'Avisos' }]}
        acoes={<Botao variante="secundario" icone={<CheckCheck className="h-4 w-4" />} onClick={async () => {
          const x = await api.post<{ lidos: number }>('/api/avisos/ler-todos'); toast(`${x.lidos} aviso(s) marcados como lidos`); atualizar();
        }}>Marcar todos como lidos</Botao>} />
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Abas ativa={status} onChange={(s) => mudar('status', s)} abas={[{ id: 'abertos', rotulo: 'Abertos' }, { id: 'adiados', rotulo: 'Adiados' }, { id: 'resolvidos', rotulo: 'Resolvidos' }]} />
        <Selecao className="w-auto" value={prioridade} onChange={(e) => mudar('prioridade', e.target.value)} aria-label="Prioridade">
          <option value="">Todas as prioridades</option>{['Crítica', 'Alta', 'Média', 'Baixa'].map((p) => <option key={p}>{p}</option>)}
        </Selecao>
        <Entrada className="max-w-xs" placeholder="Buscar na mensagem" value={busca} onChange={(e) => setBusca(e.target.value)} />
      </div>
      {r.error ? <ErroCaixa erro={r.error} /> : !r.data ? <Esqueleto linhas={6} colunas={3} /> : !r.data.length ? (
        <div className="cartao"><Vazio icone={<CheckCircle2 className="h-6 w-6" />} titulo={status === 'abertos' ? 'Nenhum aviso em aberto' : 'Nada aqui'} texto="Os avisos são gerados pelas regras do sistema (Configurações › Regras de avisos)." /></div>
      ) : (
        <ul className="cartao divide-y divide-borda dark:divide-slate-800">
          {r.data.map((a) => (
            <li key={a.id} className={cx('flex flex-wrap items-start gap-3 p-3', !a.lido && status === 'abertos' && 'bg-primaria-suave/30 dark:bg-blue-950/30')}>
              <span className={cx('mt-1.5 h-2 w-2 shrink-0 rounded-full', !a.lido && status === 'abertos' ? 'bg-primaria' : 'bg-transparent')} aria-label={a.lido ? undefined : 'Não lido'} />
              <button className="min-w-0 flex-1 text-left" onClick={() => abrir(a)}>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Etiqueta cor={COR_PRIORIDADE[a.prioridade]}>{a.prioridade}</Etiqueta>
                  <span className="texto-sec">{a.tipo_descricao}</span>
                  <span className="texto-sec">· {tempoRelativo(a.criado_em)}</span>
                  {a.adiado_ate && status === 'adiados' && <span className="texto-sec">· volta em {fmtData(a.adiado_ate)}</span>}
                </div>
                <p className={cx('mt-0.5 text-sm', !a.lido && 'font-medium')}>{a.mensagem}</p>
                {a.status === 'Resolvido' && <p className="mt-0.5 text-xs texto-sec">Resolvido por {a.resolvido_por_nome ?? 'sistema'}{a.comentario_resolucao ? `: ${a.comentario_resolucao}` : ''}</p>}
              </button>
              <div className="flex gap-1.5">
                {rotaDoRegistro(a.tabela, a.registro_id) && <Botao variante="fantasma" tamanho="sm" icone={<ExternalLink className="h-3.5 w-3.5" />} onClick={() => abrir(a)}>Abrir</Botao>}
                {a.status !== 'Resolvido' && pode('avisos', 'editar') && <>
                  <Botao variante="secundario" tamanho="sm" icone={<AlarmClock className="h-3.5 w-3.5" />} onClick={() => setAdiar(a)}>Adiar</Botao>
                  <Botao tamanho="sm" onClick={() => { setComentario(''); setResolver(a); }}>Resolver</Botao>
                </>}
              </div>
            </li>
          ))}
        </ul>
      )}
      <Modal aberto={!!resolver} aoFechar={() => setResolver(null)} titulo="Resolver aviso"
        rodape={<><Botao variante="secundario" onClick={() => setResolver(null)}>Cancelar</Botao><Botao onClick={() => { const a = resolver!; setResolver(null); acao(`/api/avisos/${a.id}/resolver`, { comentario }, 'Aviso resolvido'); }}>Resolver</Botao></>}>
        <p className="mb-3 text-sm texto-sec">{resolver?.mensagem}</p>
        <Campo rotulo="O que foi feito (opcional)"><AreaTexto value={comentario} onChange={(e) => setComentario(e.target.value)} /></Campo>
      </Modal>
      <Modal aberto={!!adiar} aoFechar={() => setAdiar(null)} titulo="Adiar aviso"
        rodape={<><Botao variante="secundario" onClick={() => setAdiar(null)}>Cancelar</Botao><Botao onClick={() => { const a = adiar!; setAdiar(null); acao(`/api/avisos/${a.id}/adiar`, { ate }, `Adiado até ${fmtData(ate)}`); }}>Adiar</Botao></>}>
        <p className="mb-3 text-sm texto-sec">O aviso some da lista e volta na data escolhida.</p>
        <Campo rotulo="Voltar a mostrar em"><Entrada type="date" value={ate} onChange={(e) => setAte(e.target.value)} /></Campo>
      </Modal>
    </>
  );
}

// ================================================================ TAREFAS E AGENDA
interface Tarefa { id: string; titulo: string; descricao: string | null; prazo: string | null; prioridade: string; status: string; tabela: string | null; registro_id: string | null;
  responsavel_id: string; responsavel: string; atrasada: boolean; origem: string | null }

function QuadroTarefas() {
  const { sessao } = useAuth();
  const toast = useToast();
  const nav = useNavigate();
  const [todas, setTodas] = useState(sessao?.usuario.perfil !== 'SUPORTE');
  const [editar, setEditar] = useState<string | undefined>(undefined);
  const r = useQuery({ queryKey: ['tarefas-quadro', todas], queryFn: () => api.get<{ status: string; cartoes: Tarefa[] }[]>(`/api/tarefas/quadro${qs({ todas: todas ? '1' : '' })}`) });
  return (
    <>
      {sessao?.usuario.perfil !== 'SUPORTE' && <div className="mb-3"><Caixa rotulo="Mostrar as tarefas de toda a equipe" checked={todas} onChange={(e) => setTodas(e.target.checked)} /></div>}
      {r.error ? <ErroCaixa erro={r.error} /> : !r.data ? <Esqueleto linhas={5} colunas={3} /> : (
        <Kanban<Tarefa> largura="w-80"
          colunas={r.data.map((c) => ({ id: c.status, titulo: c.status, cartoes: c.cartoes }))}
          aoMover={async (t, s) => { if (t.status === s) return; try { await api.post(`/api/tarefas/${t.id}/status`, { status: s }); r.refetch(); } catch (e) { toast((e as Error).message, 'erro'); } }}
          aoClicar={(t) => setEditar(t.id)}
          cartao={(t) => (
            <>
              <div className="flex items-start justify-between gap-2">
                <p className={cx('font-medium leading-snug', t.status === 'Feita' && 'line-through texto-sec')}>{t.titulo}</p>
                <Etiqueta cor={COR_PRIORIDADE[t.prioridade]}>{t.prioridade}</Etiqueta>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-2 text-xs texto-sec">
                {t.prazo && <span className={cx(t.atrasada && 'font-medium text-red-600')}>Prazo {fmtData(t.prazo)}{t.atrasada ? ' (atrasada)' : ''}</span>}
                <span>· {t.responsavel}</span>
              </div>
              {rotaDoRegistro(t.tabela, t.registro_id) && (
                <button className="mt-1 text-xs text-primaria hover:underline" onClick={(e) => { e.stopPropagation(); nav(rotaDoRegistro(t.tabela, t.registro_id)!); }}>Abrir registro ↗</button>
              )}
            </>
          )} />
      )}
      <PainelCadastro recurso="tarefas" id={editar} aberto={editar !== undefined} aoFechar={() => setEditar(undefined)} aoSalvar={() => r.refetch()} />
    </>
  );
}

function Agenda() {
  const nav = useNavigate();
  const [mes, setMes] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [editar, setEditar] = useState<string | null | undefined>(undefined);
  const { inicio, fim } = faixaMes(mes);
  const r = useQuery({ queryKey: ['agenda', inicio], queryFn: () => api.get<{ origem: string; id: string; titulo: string; tipo: string; inicio: string; tabela: string | null; registro_id: string | null }[]>(`/api/agenda/eventos${qs({ inicio, fim })}`) });
  const eventos: EventoCal[] = (r.data ?? []).map((e) => ({
    id: e.id, titulo: e.titulo, inicio: e.inicio, tipo: e.tipo,
    aoClicar: () => { if (e.origem === 'evento') setEditar(e.id); else { const rota = e.origem === 'tarefa' ? null : rotaDoRegistro(e.tabela, e.registro_id); if (rota) nav(rota); } },
  }));
  return (
    <>
      <Calendario mes={mes} mudarMes={setMes} eventos={eventos} extras={<Botao tamanho="sm" onClick={() => setEditar(null)}>Novo compromisso</Botao>} />
      <PainelCadastro recurso="agenda" id={editar} aberto={editar !== undefined} aoFechar={() => setEditar(undefined)} aoSalvar={() => r.refetch()} />
    </>
  );
}

export function PaginaTarefas({ nova }: { nova?: boolean }) {
  const [params, setParams] = useSearchParams();
  const aba = params.get('aba') ?? 'quadro';
  const qc = useQueryClient();
  const nav = useNavigate();
  const [novaAberta, setNovaAberta] = useState(!!nova);
  return (
    <>
      <CabecalhoPagina titulo="Tarefas e agenda" caminho={[{ rotulo: 'Visão geral' }, { rotulo: 'Tarefas e agenda' }]}
        acoes={<Botao onClick={() => setNovaAberta(true)}>Nova tarefa</Botao>} />
      <div className="mb-4"><Abas ativa={aba} onChange={(a) => setParams(new URLSearchParams({ aba: a }), { replace: true })}
        abas={[{ id: 'quadro', rotulo: 'Quadro' }, { id: 'agenda', rotulo: 'Agenda' }, { id: 'lista', rotulo: 'Lista' }]} /></div>
      {aba === 'agenda' ? <Agenda /> : aba === 'lista' ? <PaginaCadastro recurso="tarefas" titulo="" /> : <QuadroTarefas />}
      <PainelCadastro recurso="tarefas" aberto={novaAberta} aoFechar={() => { setNovaAberta(false); if (nova) nav('/tarefas', { replace: true }); }}
        aoSalvar={() => qc.invalidateQueries({ queryKey: ['tarefas-quadro'] })} />
    </>
  );
}
