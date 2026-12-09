// Módulos 3 e 4: Funil de vendas, Simulador de preço, Propostas e Licitações (radar, quadro, calendário, sessão).
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Calculator, CalendarClock, Copy, FileText, FileUp, Gavel, Radar, Sparkles, ThumbsDown, ThumbsUp } from 'lucide-react';
import { useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, qs } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { fmtData, fmtDataHora, fmtMoeda, fmtNumero } from '../../lib/formato';
import { DetalheCadastro, lerNumero, PainelCadastro, PaginaCadastro, SubLista, type Registro } from '../../components/Cadastro';
import { Calendario, faixaMes, type EventoCal } from '../../components/Calendario';
import { GerarProposta } from './GeradorProposta';
import { Kanban } from '../../components/Kanban';
import {
  Abas, Botao, CabecalhoPagina, Campo, Cartao, cx, Entrada, ErroCaixa, Esqueleto, Etiqueta, Modal, Selecao, useConfirmar, useToast, Vazio,
} from '../../components/ui';
import { TabelaSimples } from '../operacao/Operacao';

// ================================================================ FUNIL
interface Oportunidade { id: string; titulo: string; etapa_funil: string; valor_estimado: number | null; paginas_estimadas: number | null; proximo_passo: string | null;
  data_proximo_passo: string | null; cliente: string; cliente_id: string; responsavel: string | null; atrasado: boolean }

export function PaginaFunil() {
  const { pode, veValores } = useAuth();
  const toast = useToast();
  const confirmar = useConfirmar();
  const [editar, setEditar] = useState<string | null | undefined>(undefined);
  const r = useQuery({ queryKey: ['funil'], queryFn: () => api.get<{ etapa: string; quantidade: number; valor: number | null; cartoes: Oportunidade[] }[]>('/api/funil') });
  async function mover(o: Oportunidade, etapa: string, antes?: string) {
    let motivo: string | undefined;
    if (etapa === 'Perdido') {
      const c = await confirmar({ titulo: `Marcar "${o.titulo}" como perdida?`, pedirMotivo: true, perigo: true, confirmar: 'Marcar perdida' });
      if (!c.ok) return; motivo = c.motivo;
    }
    try { await api.post(`/api/oportunidades/${o.id}/mover`, { etapa, motivo_perda: motivo, antes_de: antes }); if (etapa === 'Ganho') toast('Oportunidade ganha! Crie a proposta ou o contrato.'); r.refetch(); }
    catch (e) { toast((e as Error).message, 'erro'); }
  }
  return (
    <>
      <CabecalhoPagina titulo="Funil de vendas" caminho={[{ rotulo: 'Comercial' }, { rotulo: 'Funil' }]}
        acoes={pode('funil', 'criar') && <Botao onClick={() => setEditar(null)}>Nova oportunidade</Botao>} />
      {r.error ? <ErroCaixa erro={r.error} /> : !r.data ? <Esqueleto linhas={6} colunas={6} /> : (
        <Kanban<Oportunidade> largura="w-64"
          colunas={r.data.map((c) => ({ id: c.etapa, titulo: c.etapa, cartoes: c.cartoes, resumo: veValores && c.valor ? fmtMoeda(c.valor).replace(',00', '') : undefined }))}
          aoMover={pode('funil', 'editar') ? mover : undefined}
          aoClicar={(o) => setEditar(o.id)}
          cartao={(o) => (
            <>
              <p className="font-medium leading-snug">{o.titulo}</p>
              <p className="truncate text-xs texto-sec">{o.cliente}</p>
              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 text-xs">
                {veValores && o.valor_estimado ? <b className="num">{fmtMoeda(o.valor_estimado)}</b> : <span className="num texto-sec">{o.paginas_estimadas ? `${fmtNumero(o.paginas_estimadas)} pág.` : ''}</span>}
                {o.responsavel && <span className="texto-sec">{o.responsavel.split(' ')[0]}</span>}
              </div>
              {o.proximo_passo && (
                <p className={cx('mt-1.5 flex items-center gap-1 text-xs', o.atrasado ? 'font-medium text-red-600' : 'texto-sec')}>
                  <CalendarClock className="h-3 w-3 shrink-0" /><span className="truncate">{o.proximo_passo}{o.data_proximo_passo ? ` · ${fmtData(o.data_proximo_passo)}` : ''}</span>
                </p>
              )}
            </>
          )} />
      )}
      <PainelCadastro recurso="oportunidades" id={editar} aberto={editar !== undefined} aoFechar={() => setEditar(undefined)} aoSalvar={() => r.refetch()} />
    </>
  );
}

// ================================================================ SIMULADOR
interface Resultado {
  maquinas: number; operadores: number; dias_uteis: number; horas: Record<string, number>; composicao: { item: string; valor: number }[];
  custo_total: number; custo_pagina: number; preco_pagina: number; preco_total: number; margem_valor: number; margem_pct: number;
  parametros?: Record<string, number>; simulacao_id?: string;
}
const ROT_PARAM: Record<string, string> = {
  produtividade_hora: 'Produtividade (pág./h)', horas_dia: 'Horas por dia', custo_hora_operador: 'Custo hora operador (R$)', custo_pagina_maquina: 'Custo por página máquina (R$)',
  custo_km: 'Custo por km (R$)', impostos_pct: 'Impostos (%)', margem_pct: 'Margem (%)',
};

export function Simulador({ salvarEm, aoSalvar }: { salvarEm?: { proposta_id?: string; licitacao_id?: string }; aoSalvar?: () => void }) {
  const { sessao } = useAuth();
  const toast = useToast();
  const adm = sessao?.usuario.perfil === 'ADM';
  const [e, setE] = useState({ paginas: '100000', tipo_documento: 'A4 solto', pct_preparacao: '30', campos_indexacao: '3', paginas_por_documento: '20', local: 'DigitalGov', prazo_meses: '6', distancia_km: '0' });
  const [param, setParam] = useState<Record<string, string>>({});
  const [res, setRes] = useState<Resultado | null>(null);
  const [calc, setCalc] = useState(false);
  const base = useQuery({ queryKey: ['sim-param'], queryFn: () => api.get<Record<string, number>>('/api/simulador/parametros') });
  const corpo = (salvar?: object) => ({
    ...Object.fromEntries(Object.entries(e).map(([k, v]) => [k, ['tipo_documento', 'local'].includes(k) ? v : lerNumero(v)])),
    parametros: adm ? Object.fromEntries(Object.entries(param).filter(([, v]) => v !== '').map(([k, v]) => [k, lerNumero(v)])) : undefined,
    salvar,
  });
  async function calcular(salvar?: object) {
    setCalc(true);
    try { const r = await api.post<Resultado>('/api/simulador', corpo(salvar)); setRes(r); if (salvar) { toast('Simulação salva'); aoSalvar?.(); } }
    catch (err) { toast((err as Error).message, 'erro'); } finally { setCalc(false); }
  }
  const campo = (k: keyof typeof e, rot: string, extra?: string) => (
    <Campo rotulo={rot} ajuda={extra}><Entrada inputMode="decimal" className="num text-right" value={e[k]} onChange={(x) => setE({ ...e, [k]: x.target.value })} /></Campo>
  );
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Cartao titulo="Dados do serviço">
        <div className="grid gap-3 sm:grid-cols-2">
          {campo('paginas', 'Páginas')}
          <Campo rotulo="Tipo de documento"><Selecao value={e.tipo_documento} onChange={(x) => setE({ ...e, tipo_documento: x.target.value })}>{['A4 solto', 'Encadernado', 'Grande formato', 'Frágil'].map((o) => <option key={o}>{o}</option>)}</Selecao></Campo>
          {campo('pct_preparacao', 'Preparação necessária (%)', 'Retirar grampos, higienizar…')}
          {campo('campos_indexacao', 'Campos de indexação por documento')}
          {campo('paginas_por_documento', 'Páginas por documento (média)')}
          {campo('prazo_meses', 'Prazo (meses)')}
          <Campo rotulo="Local de execução"><Selecao value={e.local} onChange={(x) => setE({ ...e, local: x.target.value })}><option>DigitalGov</option><option>Sede do cliente</option></Selecao></Campo>
          {e.local === 'Sede do cliente' && campo('distancia_km', 'Distância até o cliente (km)')}
        </div>
        {adm && base.data && (
          <details className="mt-4 rounded-lg border border-borda p-3 text-sm dark:border-slate-700">
            <summary className="cursor-pointer font-medium">Parâmetros de custo (ADM)</summary>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {Object.entries(base.data).map(([k, v]) => (
                <Campo key={k} rotulo={ROT_PARAM[k] ?? k}><Entrada inputMode="decimal" className="num text-right" placeholder={String(v).replace('.', ',')} value={param[k] ?? ''} onChange={(x) => setParam({ ...param, [k]: x.target.value })} /></Campo>
              ))}
            </div>
            <p className="mt-2 text-xs texto-sec">Vazio = valor padrão das Configurações. Alterar aqui vale só para esta simulação.</p>
          </details>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          <Botao icone={<Calculator className="h-4 w-4" />} carregando={calc} onClick={() => calcular()}>Calcular</Botao>
          {salvarEm && res && <Botao variante="secundario" carregando={calc} onClick={() => calcular(salvarEm)}>{salvarEm.proposta_id ? 'Salvar e incluir na proposta' : 'Salvar como preço ideal'}</Botao>}
        </div>
      </Cartao>
      <Cartao titulo="Resultado">
        {!res ? <Vazio titulo="Preencha e clique em Calcular" icone={<Calculator className="h-6 w-6" />} /> : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-lg bg-primaria-suave p-3 dark:bg-blue-950"><p className="text-xs texto-sec">Preço por página</p><p className="num text-2xl font-semibold">{fmtMoeda(res.preco_pagina)}</p></div>
              <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800"><p className="text-xs texto-sec">Preço total</p><p className="num text-2xl font-semibold">{fmtMoeda(res.preco_total)}</p></div>
            </div>
            <dl className="grid grid-cols-3 gap-3 text-sm">
              <div><dt className="text-xs texto-sec">Máquinas</dt><dd className="num font-medium">{res.maquinas}</dd></div>
              <div><dt className="text-xs texto-sec">Operadores</dt><dd className="num font-medium">{res.operadores}</dd></div>
              <div><dt className="text-xs texto-sec">Dias úteis</dt><dd className="num font-medium">{res.dias_uteis}</dd></div>
              <div><dt className="text-xs texto-sec">Horas totais</dt><dd className="num font-medium">{fmtNumero(res.horas.total)}</dd></div>
              <div><dt className="text-xs texto-sec">Custo por página</dt><dd className="num font-medium">{fmtMoeda(res.custo_pagina)}</dd></div>
              <div><dt className="text-xs texto-sec">Margem</dt><dd className="num font-medium">{res.margem_pct}%</dd></div>
            </dl>
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide texto-sec">Composição do preço</p>
              <div className="flex h-3 gap-[2px] overflow-hidden rounded-full" aria-hidden>
                {res.composicao.filter((c) => c.valor > 0).map((c, i) => (
                  <div key={c.item} className={['bg-[#257de0]', 'bg-[#f47230]', 'bg-[#00b894]', 'bg-[#f2a600]', 'bg-[#ee7fac]'][i]} style={{ width: `${(c.valor / res.preco_total) * 100}%` }} />
                ))}
              </div>
              <ul className="mt-2 space-y-1 text-sm">
                {res.composicao.filter((c) => c.valor > 0).map((c, i) => (
                  <li key={c.item} className="flex items-center justify-between">
                    <span className="flex items-center gap-2"><span className={cx('h-2.5 w-2.5 rounded-sm', ['bg-[#257de0]', 'bg-[#f47230]', 'bg-[#00b894]', 'bg-[#f2a600]', 'bg-[#ee7fac]'][i])} />{c.item}</span>
                    <span className="num">{fmtMoeda(c.valor)} <span className="texto-sec">({Math.round((c.valor / res.preco_total) * 100)}%)</span></span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </Cartao>
    </div>
  );
}

export function PaginaSimulador() {
  return (
    <>
      <CabecalhoPagina titulo="Simulador de preço" caminho={[{ rotulo: 'Comercial' }, { rotulo: 'Propostas', para: '/propostas' }, { rotulo: 'Simulador' }]} />
      <Simulador />
    </>
  );
}

// ================================================================ PROPOSTAS
export function PaginaPropostas() {
  const nav = useNavigate();
  const [params] = useSearchParams();
  return <PaginaCadastro recurso="propostas" caminho={[{ rotulo: 'Comercial' }, { rotulo: 'Propostas' }]}
    inicialNovo={params.get('cliente') ? { cliente_id: params.get('cliente') } : undefined}
    acoes={<>
      <Botao variante="secundario" icone={<FileText className="h-4 w-4" />} onClick={() => nav('/propostas/modelos')}>Gerador de propostas</Botao>
      <Botao variante="secundario" icone={<Calculator className="h-4 w-4" />} onClick={() => nav('/propostas/simulador')}>Simulador</Botao>
    </>} />;
}

const TRANS_PROPOSTA: Record<string, string[]> = {
  Rascunho: ['Enviada', 'Aprovada'], 'Aguardando aprovação': ['Enviada', 'Aprovada', 'Rascunho'], Enviada: ['Aprovada', 'Recusada', 'Expirada', 'Rascunho'],
  Recusada: ['Rascunho'], Expirada: ['Rascunho'], Aprovada: [],
};
const ROT_PROP: Record<string, string> = { Enviada: 'Marcar como enviada', Aprovada: 'Aprovar', Recusada: 'Recusada pelo cliente', Expirada: 'Expirou', Rascunho: 'Voltar a rascunho' };

export function DetalheProposta() {
  const { id } = useParams() as { id: string };
  const { pode, veValores } = useAuth();
  const nav = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const [sim, setSim] = useState(false);
  async function status(s: string, recarregar: () => void) {
    try {
      const r = await api.post<{ status: string; aguardando: boolean }>(`/api/propostas/${id}/status`, { status: s });
      toast(r.aguardando ? 'O desconto passa do seu limite: a proposta foi para aprovação do ADM' : `Proposta: ${r.status}`, r.aguardando ? 'info' : 'sucesso'); recarregar();
    } catch (e) { toast((e as Error).message, 'erro'); }
  }
  return (
    <>
      <DetalheCadastro recurso="propostas" tabela="propostas" abaInicial="itens_proposta"
        titulo={(r) => `Proposta ${r.codigo}`}
        codigo={(r) => String(r.cliente_id__rotulo ?? '')}
        semEditar={(r) => !['Rascunho', 'Aguardando aprovação'].includes(String(r.status))}
        numeros={(r) => [
          ...(veValores ? [{ rotulo: 'Valor total', valor: fmtMoeda(r.valor_total) }, { rotulo: 'Desconto', valor: `${fmtNumero(r.desconto_pct ?? 0)}%` }] : []),
          { rotulo: 'Data', valor: fmtData(r.data) },
          { rotulo: 'Validade', valor: fmtData(r.validade) },
        ]}
        acoes={(r, recarregar) => <>
          {(TRANS_PROPOSTA[String(r.status)] ?? []).filter((s) => s !== 'Aprovada' || pode('propostas', 'aprovar')).filter(() => pode('propostas', 'editar')).map((s) => (
            <Botao key={s} variante={s === 'Aprovada' || s === 'Enviada' ? 'primario' : 'secundario'} onClick={() => status(s, recarregar)}>{ROT_PROP[s]}</Botao>
          ))}
          {r.status === 'Aprovada' && pode('contratos', 'criar') && <Botao onClick={() => nav(`/contratos/novo?proposta=${id}`)}>Criar contrato</Botao>}
          {r.status === 'Rascunho' && <Botao variante="secundario" icone={<Calculator className="h-4 w-4" />} onClick={() => setSim(true)}>Simulador</Botao>}
          {pode('propostas', 'criar') && <Botao variante="fantasma" icone={<Copy className="h-4 w-4" />} onClick={async () => {
            try { const x = await api.post<{ id: string }>(`/api/propostas/${id}/duplicar`); toast('Proposta duplicada'); nav(`/propostas/${x.id}`); } catch (e) { toast((e as Error).message, 'erro'); }
          }}>Duplicar</Botao>}
          <GerarProposta id={id} />
        </>}
        filhos={[{ recurso: 'itens_proposta', rotulo: 'Itens' }]} />
      <Modal aberto={sim} aoFechar={() => setSim(false)} titulo="Simulador de preço" largura="max-w-5xl">
        <Simulador salvarEm={{ proposta_id: id }} aoSalvar={() => { setSim(false); qc.invalidateQueries(); }} />
      </Modal>
    </>
  );
}

// ================================================================ LICITAÇÕES
interface ItemRadar { id: string; codigo: string; nota_aderencia: number | null; orgao_nome: string; uf: string; cidade: string; modalidade: string; objeto: string;
  valor_estimado: number | null; preco_pagina_implicito: number | null; data_abertura: string | null; dias_restantes: number | null; fonte: string | null; link: string | null }

function Nota({ n }: { n: number | null | undefined }) {
  if (n == null) return <span className="texto-sec">—</span>;
  return <span className={cx('inline-flex h-8 w-8 items-center justify-center rounded-full text-xs font-semibold num',
    n >= 70 ? 'bg-emerald-100 text-emerald-800' : n >= 40 ? 'bg-yellow-100 text-yellow-900' : 'bg-slate-100 text-slate-600')} title="Nota de aderência">{n}</span>;
}

function RadarCaixa() {
  const { pode, veValores, sessao } = useAuth();
  const toast = useToast();
  const nav = useNavigate();
  const [buscando, setBuscando] = useState(false);
  const r = useQuery({ queryKey: ['radar'], queryFn: () => api.get<ItemRadar[]>('/api/licitacoes/radar') });
  async function triar(l: ItemRadar, status: string) {
    try { await api.post(`/api/licitacoes/${l.id}/status`, { status }); toast(`${l.codigo}: ${status}`); r.refetch(); } catch (e) { toast((e as Error).message, 'erro'); }
  }
  async function buscar() {
    setBuscando(true);
    try {
      const x = await api.post<{ fonte: string; novas?: number; duplicadas?: number; erro?: string }[]>('/api/licitacoes/radar/buscar');
      toast(x.map((f) => f.erro ? `${f.fonte}: ${f.erro}` : `${f.fonte}: ${f.novas ?? 0} nova(s)`).join(' · ') || 'Nenhuma fonte ativa', x.some((f) => f.erro) ? 'erro' : 'sucesso');
      r.refetch();
    } catch (e) { toast((e as Error).message, 'erro'); } finally { setBuscando(false); }
  }
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm texto-sec">Editais encontrados pelo radar, ordenados pela nota de aderência (palavras-chave). Faça a triagem: participar, talvez ou descartar.</p>
        {sessao?.usuario.perfil !== 'SUPORTE' && <Botao variante="secundario" icone={<Radar className="h-4 w-4" />} carregando={buscando} onClick={buscar}>Buscar agora</Botao>}
      </div>
      {r.error ? <ErroCaixa erro={r.error} /> : !r.data ? <Esqueleto linhas={6} colunas={4} /> : !r.data.length ? <div className="cartao"><Vazio titulo="Caixa de entrada vazia" texto="O radar roda sozinho a cada 4 horas." /></div> : (
        <ul className="space-y-2">
          {r.data.map((l) => (
            <li key={l.id} className="cartao flex flex-wrap items-start gap-3 p-3">
              <Nota n={l.nota_aderencia} />
              <button className="min-w-0 flex-1 text-left" onClick={() => nav(`/licitacoes/${l.id}`)}>
                <p className="font-medium">{l.orgao_nome} <span className="text-xs font-normal texto-sec">· {l.cidade}/{l.uf} · {l.modalidade}{l.fonte ? ` · ${l.fonte}` : ''}</span></p>
                <p className="line-clamp-2 text-sm texto-sec">{l.objeto}</p>
                <p className="mt-1 text-xs texto-sec">
                  {l.data_abertura ? <>Abertura {fmtDataHora(l.data_abertura)} <b className={cx(l.dias_restantes != null && l.dias_restantes <= 5 && 'text-orange-600')}>({l.dias_restantes} dias)</b></> : 'Sem data de abertura'}
                  {veValores && l.valor_estimado ? ` · Estimado ${fmtMoeda(l.valor_estimado)}` : ''}
                  {veValores && l.preco_pagina_implicito ? ` · ${fmtMoeda(l.preco_pagina_implicito)}/pág.` : ''}
                </p>
              </button>
              {pode('licitacoes', 'editar') && (
                <div className="flex gap-1.5">
                  <Botao tamanho="sm" icone={<ThumbsUp className="h-3.5 w-3.5" />} onClick={() => triar(l, 'Participar')}>Participar</Botao>
                  <Botao tamanho="sm" variante="secundario" onClick={() => triar(l, 'Talvez')}>Talvez</Botao>
                  <Botao tamanho="sm" variante="fantasma" icone={<ThumbsDown className="h-3.5 w-3.5" />} onClick={() => triar(l, 'Descartada')}>Descartar</Botao>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

interface CartaoLic { id: string; codigo: string; status: string; orgao_nome: string; uf: string; objeto: string; nota_aderencia: number | null; data_abertura: string | null; valor_estimado: number | null; responsavel: string | null; checklist_pct: number | null }
const STATUS_COLUNA: Record<string, string> = { Encontradas: 'Encontrada', 'Em análise': 'Em análise', 'Vamos participar': 'Participar', 'Em preparação': 'Em preparação', Sessão: 'Em sessão', 'Habilitação/Recurso': 'Habilitação' };

function QuadroLicitacoes() {
  const { pode, veValores } = useAuth();
  const nav = useNavigate();
  const toast = useToast();
  const r = useQuery({ queryKey: ['lic-kanban'], queryFn: () => api.get<{ coluna: string; status: string[]; cartoes: CartaoLic[] }[]>('/api/licitacoes/kanban') });
  if (r.error) return <ErroCaixa erro={r.error} />;
  if (!r.data) return <Esqueleto linhas={6} colunas={6} />;
  return (
    <Kanban<CartaoLic> largura="w-64"
      colunas={r.data.map((c) => ({ id: c.coluna, titulo: c.coluna, cartoes: c.cartoes, destino: !!STATUS_COLUNA[c.coluna] }))}
      aoMover={pode('licitacoes', 'editar') ? async (l, col) => {
        const s = STATUS_COLUNA[col]; if (!s || s === l.status) return;
        try { await api.post(`/api/licitacoes/${l.id}/status`, { status: s }); r.refetch(); } catch (e) { toast((e as Error).message, 'erro'); }
      } : undefined}
      aoClicar={(l) => nav(`/licitacoes/${l.id}`)}
      cartao={(l) => (
        <>
          <div className="flex items-start justify-between gap-2"><b className="text-xs">{l.codigo}</b><Etiqueta>{l.status}</Etiqueta></div>
          <p className="mt-1 truncate font-medium">{l.orgao_nome}</p>
          <p className="line-clamp-2 text-xs texto-sec">{l.objeto}</p>
          <p className="mt-1.5 text-xs texto-sec">{l.data_abertura ? `Abertura ${fmtDataHora(l.data_abertura)}` : ''}{veValores && l.valor_estimado ? ` · ${fmtMoeda(l.valor_estimado)}` : ''}</p>
          {l.checklist_pct != null && <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800" title={`Checklist ${l.checklist_pct}%`}><div className="h-full bg-emerald-500" style={{ width: `${l.checklist_pct}%` }} /></div>}
        </>
      )} />
  );
}

function CalendarioLicitacoes() {
  const nav = useNavigate();
  const [mes, setMes] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const { inicio, fim } = faixaMes(mes);
  const r = useQuery({ queryKey: ['lic-cal', inicio], queryFn: () => api.get<{ id: string; codigo: string; orgao_nome: string; evento: string; data: string }[]>(`/api/licitacoes/calendario${qs({ inicio, fim })}`) });
  const eventos: EventoCal[] = (r.data ?? []).map((e) => ({ id: e.id, titulo: `${e.codigo} ${e.orgao_nome ?? ''}`, inicio: e.data, tipo: e.evento, aoClicar: () => nav(`/licitacoes/${e.id}`) }));
  return <Calendario mes={mes} mudarMes={setMes} eventos={eventos} />;
}

function Certidoes() {
  const r = useQuery({ queryKey: ['certidoes-sit'], queryFn: () => api.get<{ id: string; tipo: string; orgao_emissor: string; numero: string; validade: string; dias: number; situacao: string }[]>('/api/certidoes/situacao') });
  const [editar, setEditar] = useState<string | null | undefined>(undefined);
  const { pode } = useAuth();
  return (
    <>
      <div className="mb-3 flex justify-end">{pode('licitacoes', 'criar') && <Botao onClick={() => setEditar(null)}>Nova certidão</Botao>}</div>
      {!r.data ? <Esqueleto linhas={5} colunas={4} /> : (
        <div className="cartao">
          <TabelaSimples cabecalho={['Certidão', 'Órgão emissor', 'Número', 'Validade', 'Situação']} direita={[]}
            aoClicar={(i) => setEditar(r.data![i].id)}
            linhas={r.data.map((c) => [c.tipo, c.orgao_emissor ?? '—', c.numero ?? '—', `${fmtData(c.validade)} (${c.dias} dias)`, <Etiqueta key="s">{c.situacao}</Etiqueta>])} />
        </div>
      )}
      <PainelCadastro recurso="certidoes" id={editar} aberto={editar !== undefined} aoFechar={() => setEditar(undefined)} aoSalvar={() => r.refetch()} />
    </>
  );
}

function Concorrentes() {
  const r = useQuery({ queryKey: ['concorrentes-est'], queryFn: () => api.get<{ id: string; razao_social: string; cnpj: string; participacoes: number; vitorias: number; preco_medio_pagina: number | null }[]>('/api/concorrentes/estatisticas') });
  const [editar, setEditar] = useState<string | null | undefined>(undefined);
  return (
    <>
      <div className="mb-3 flex justify-end"><Botao onClick={() => setEditar(null)}>Novo concorrente</Botao></div>
      {!r.data ? <Esqueleto linhas={5} colunas={4} /> : (
        <div className="cartao">
          <TabelaSimples cabecalho={['Concorrente', 'CNPJ', 'Participações', 'Vitórias', 'Preço médio/pág.']} aoClicar={(i) => setEditar(r.data![i].id)}
            linhas={r.data.map((c) => [c.razao_social, c.cnpj ?? '—', fmtNumero(c.participacoes), fmtNumero(c.vitorias), c.preco_medio_pagina ? fmtMoeda(c.preco_medio_pagina) : '—'])} />
        </div>
      )}
      <PainelCadastro recurso="concorrentes" id={editar} aberto={editar !== undefined} aoFechar={() => setEditar(undefined)} aoSalvar={() => r.refetch()} />
    </>
  );
}

export function PaginaLicitacoes() {
  const [params, setParams] = useSearchParams();
  const aba = params.get('aba') ?? 'radar';
  const nav = useNavigate();
  const { pode } = useAuth();
  const [nova, setNova] = useState(false);
  return (
    <>
      <CabecalhoPagina titulo="Licitações" caminho={[{ rotulo: 'Comercial' }, { rotulo: 'Licitações' }]}
        acoes={pode('licitacoes', 'criar') && <Botao icone={<Gavel className="h-4 w-4" />} onClick={() => setNova(true)}>Cadastrar licitação</Botao>} />
      <div className="mb-4"><Abas ativa={aba} onChange={(a) => setParams(new URLSearchParams({ aba: a }), { replace: true })} abas={[
        { id: 'radar', rotulo: 'Radar' }, { id: 'quadro', rotulo: 'Quadro' }, { id: 'calendario', rotulo: 'Calendário' }, { id: 'lista', rotulo: 'Todas' },
        { id: 'certidoes', rotulo: 'Certidões' }, { id: 'atestados', rotulo: 'Atestados' }, { id: 'concorrentes', rotulo: 'Concorrentes' }, { id: 'config', rotulo: 'Radar: configuração' },
      ]} /></div>
      {aba === 'radar' ? <RadarCaixa /> : aba === 'quadro' ? <QuadroLicitacoes /> : aba === 'calendario' ? <CalendarioLicitacoes />
        : aba === 'certidoes' ? <Certidoes /> : aba === 'concorrentes' ? <Concorrentes />
        : aba === 'atestados' ? <PaginaCadastro key="at" recurso="atestados" titulo="" />
        : aba === 'config' ? (
          <div className="grid gap-4 xl:grid-cols-2">
            <div><h2 className="mb-2 font-semibold">Palavras-chave (peso na nota)</h2><PaginaCadastro key="pc" recurso="palavras_chave" titulo="" /></div>
            <div><h2 className="mb-2 font-semibold">Fontes</h2><PaginaCadastro key="ft" recurso="fontes" titulo="" /></div>
          </div>
        ) : <PaginaCadastro key="lic" recurso="licitacoes" titulo="" semNovo />}
      <PainelCadastro recurso="licitacoes" aberto={nova} aoFechar={() => setNova(false)} aoSalvar={(r) => nav(`/licitacoes/${r.id}`)} />
    </>
  );
}

// ---------------- detalhe da licitação
interface Analise { id: string; resumo: string; exigencias: { item: string; categoria: string; atendemos: string }[]; riscos: { risco: string; gravidade: string }[];
  criterios_nota: { nota_ia?: number; justificativa?: string; aderencia_palavras?: number; datas?: { evento: string; data: string | null }[] }; origem: string; criado_em: string; criado_por_nome: string | null }

function AbaAnalise({ id, recarregar }: { id: string; recarregar: () => void }) {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [analisando, setAnalisando] = useState(false);
  const r = useQuery({ queryKey: ['analises', id], queryFn: () => api.get<Analise[]>(`/api/licitacoes/${id}/analises`) });
  const ia = useQuery({ queryKey: ['ia-status'], queryFn: () => api.get<{ ativa: boolean }>('/api/ia/status') });
  async function analisar(f?: File) {
    setAnalisando(true);
    try {
      let corpo: FormData | undefined;
      if (f) { corpo = new FormData(); corpo.append('arquivo', f); }
      await api.post(`/api/licitacoes/${id}/analisar`, corpo);
      toast('Análise concluída'); r.refetch(); recarregar();
    } catch (e) { toast((e as Error).message, 'erro'); } finally { setAnalisando(false); }
  }
  const a = r.data?.[0];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Botao icone={<FileUp className="h-4 w-4" />} carregando={analisando} disabled={!ia.data?.ativa} onClick={() => input.current?.click()}>Enviar edital (PDF) e analisar</Botao>
        <Botao variante="secundario" icone={<Sparkles className="h-4 w-4" />} carregando={analisando} onClick={() => analisar()}>{ia.data?.ativa ? 'Analisar sem edital' : 'Analisar por palavras-chave'}</Botao>
        <input ref={input} type="file" accept="application/pdf" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) analisar(f); e.target.value = ''; }} />
        {!ia.data?.ativa && <span className="text-xs texto-sec">Leitura de edital por IA desligada (Configurações › Integrações).</span>}
      </div>
      {!r.data ? <Esqueleto linhas={4} colunas={2} /> : !a ? <Vazio titulo="Nenhuma análise ainda" /> : (
        <>
          <Cartao titulo={<span className="flex items-center gap-2">Triagem <Etiqueta cor={a.origem === 'ia' ? 'roxo' : 'cinza'}>{a.origem === 'ia' ? 'IA' : 'Regras'}</Etiqueta><span className="text-xs font-normal texto-sec">{fmtDataHora(a.criado_em)} · {a.criado_por_nome}</span></span>}>
            <p className="whitespace-pre-wrap text-sm">{a.resumo}</p>
            {a.criterios_nota?.justificativa && <p className="mt-2 text-sm"><b>Nota {a.criterios_nota.nota_ia}:</b> {a.criterios_nota.justificativa}</p>}
            {a.criterios_nota?.datas?.length ? <p className="mt-2 text-xs texto-sec">Datas: {a.criterios_nota.datas.map((d) => `${d.evento} ${d.data ? fmtData(d.data) : '—'}`).join(' · ')}</p> : null}
          </Cartao>
          <div className="grid gap-4 lg:grid-cols-2">
            <Cartao titulo="Exigências" corpo={false}>
              <TabelaSimples cabecalho={['Exigência', 'Categoria', 'Atendemos?']} direita={[]}
                linhas={a.exigencias.map((x) => [x.item, x.categoria, <Etiqueta key="a" cor={x.atendemos === 'Sim' ? 'verde' : x.atendemos === 'Não' ? 'vermelho' : 'amarelo'}>{x.atendemos}</Etiqueta>])} />
            </Cartao>
            <Cartao titulo="Riscos" corpo={false}>
              <TabelaSimples cabecalho={['Risco', 'Gravidade']} direita={[]}
                linhas={a.riscos.map((x) => [x.risco, <Etiqueta key="g" cor={x.gravidade === 'Alta' ? 'vermelho' : x.gravidade === 'Média' ? 'laranja' : 'cinza'}>{x.gravidade}</Etiqueta>])} />
            </Cartao>
          </div>
        </>
      )}
    </div>
  );
}

function AbaSessao({ id }: { id: string }) {
  const { veValores } = useAuth();
  const r = useQuery({ queryKey: ['sessao-lic', id], queryFn: () => api.get<{ preco_ideal: number | null; preco_minimo: number | null; minimo_aprovado: boolean; paginas_estimadas: number | null;
    lances: { id: string; nosso: boolean; valor: number; data_hora: string; concorrente: string | null }[]; melhor_lance: number | null; melhor_lance_pagina: number | null; preco_minimo_total: number | null; alerta_minimo: boolean }>(`/api/licitacoes/${id}/sessao`), refetchInterval: 15_000 });
  return (
    <div className="space-y-4">
      {r.data && veValores && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="cartao p-3"><p className="text-xs texto-sec">Preço ideal / página</p><p className="num text-lg font-semibold">{fmtMoeda(r.data.preco_ideal)}</p></div>
          <div className="cartao p-3"><p className="text-xs texto-sec">Preço mínimo / página {r.data.minimo_aprovado ? '(aprovado)' : '(sem aprovação)'}</p><p className="num text-lg font-semibold">{fmtMoeda(r.data.preco_minimo)}</p></div>
          <div className="cartao p-3"><p className="text-xs texto-sec">Melhor lance</p><p className="num text-lg font-semibold">{fmtMoeda(r.data.melhor_lance)}</p><p className="text-xs texto-sec num">{fmtMoeda(r.data.melhor_lance_pagina)}/pág.</p></div>
          <div className={cx('cartao p-3', r.data.alerta_minimo && 'ring-2 ring-red-400')}><p className="text-xs texto-sec">Mínimo total</p><p className="num text-lg font-semibold">{fmtMoeda(r.data.preco_minimo_total)}</p>
            {r.data.alerta_minimo && <p className="text-xs font-medium text-red-600">Lances a menos de 5% do mínimo</p>}</div>
        </div>
      )}
      <SubLista recurso="lances" pai={id} />
    </div>
  );
}

const PROXIMOS: Record<string, string[]> = {
  Encontrada: ['Em análise', 'Participar', 'Talvez', 'Descartada'], 'Em análise': ['Participar', 'Talvez', 'Descartada'], Talvez: ['Participar', 'Descartada'],
  Participar: ['Em preparação'], 'Em preparação': ['Proposta enviada'], 'Proposta enviada': ['Em sessão'], 'Em sessão': ['Habilitação', 'Vencedora', 'Perdida', 'Deserta', 'Fracassada'],
  Habilitação: ['Vencedora', 'Perdida', 'Desclassificada'], Vencedora: ['Homologada', 'Revogada'], Homologada: [],
};

function ModalResultado({ status, aberto, aoFechar, aoConfirmar }: { status: string; aberto: boolean; aoFechar: () => void; aoConfirmar: (b: Record<string, unknown>) => void }) {
  const [motivo, setMotivo] = useState(''); const [vencedor, setVencedor] = useState(''); const [valor, setValor] = useState('');
  return (
    <Modal aberto={aberto} aoFechar={aoFechar} titulo={`Registrar: ${status}`}
      rodape={<><Botao variante="secundario" onClick={aoFechar}>Cancelar</Botao><Botao disabled={motivo.trim().length < 3} onClick={() => aoConfirmar({ motivo, vencedor: vencedor || undefined, valor_vencedor: lerNumero(valor) ?? undefined })}>Confirmar</Botao></>}>
      <div className="space-y-3">
        <Campo rotulo="Motivo" obrigatorio><Entrada value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ex.: preço acima do vencedor" /></Campo>
        <Campo rotulo="Empresa vencedora"><Entrada value={vencedor} onChange={(e) => setVencedor(e.target.value)} /></Campo>
        <Campo rotulo="Valor vencedor (R$)"><Entrada inputMode="decimal" className="num text-right" value={valor} onChange={(e) => setValor(e.target.value)} /></Campo>
      </div>
    </Modal>
  );
}

export function DetalheLicitacao() {
  const { id } = useParams() as { id: string };
  const { pode, veValores } = useAuth();
  const nav = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const [resultado, setResultado] = useState<{ status: string; recarregar: () => void } | null>(null);
  async function status(s: string, recarregar: () => void, extra: Record<string, unknown> = {}) {
    if (['Perdida', 'Desclassificada'].includes(s) && !extra.motivo) { setResultado({ status: s, recarregar }); return; }
    try { await api.post(`/api/licitacoes/${id}/status`, { status: s, ...extra }); toast(s === 'Participar' ? 'Vamos participar: tarefa e agenda criadas' : `Licitação: ${s}`); recarregar(); qc.invalidateQueries({ queryKey: ['lista'] }); }
    catch (e) { toast((e as Error).message, 'erro'); }
  }
  return (
    <>
      <DetalheCadastro recurso="licitacoes" tabela="licitacoes" abaInicial="analise"
        titulo={(r) => String(r.orgao_nome ?? r._rotulo)}
        codigo={(r) => `${r.codigo} · ${r.modalidade ?? ''}${r.numero_edital ? ` nº ${r.numero_edital}` : ''}`}
        numeros={(r) => [
          { rotulo: 'Nota de aderência', valor: <Nota n={r.nota_aderencia as number} /> },
          { rotulo: 'Abertura', valor: <span className="text-base">{fmtDataHora(r.data_abertura)}</span> },
          { rotulo: 'Páginas estimadas', valor: fmtNumero(r.paginas_estimadas) },
          ...(veValores ? [{ rotulo: 'Valor estimado', valor: fmtMoeda(r.valor_estimado) }, { rotulo: 'Preço ideal/pág.', valor: fmtMoeda(r.preco_ideal) }] : []),
        ]}
        acoes={(r, recarregar) => <>
          {pode('licitacoes', 'editar') && (PROXIMOS[String(r.status)] ?? []).map((s, i) => (
            <Botao key={s} variante={i === 0 ? 'primario' : ['Descartada', 'Perdida', 'Revogada'].includes(s) ? 'fantasma' : 'secundario'} onClick={() => status(s, recarregar)}>{s === 'Participar' ? 'Vamos participar' : s}</Botao>
          ))}
          {['Vencedora', 'Homologada'].includes(String(r.status)) && pode('contratos', 'criar') && <Botao onClick={() => nav(`/contratos/novo?licitacao=${id}`)}>Criar contrato</Botao>}
          {r.link ? <a href={String(r.link)} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center rounded-lg px-3 text-sm text-primaria hover:underline">Abrir no portal ↗</a> : null}
        </>}
        cabecalhoExtra={(r: Registro) => <p className="-mt-2 mb-4 line-clamp-3 text-sm texto-sec">{String(r.objeto ?? '')}</p>}
        abas={[
          { id: 'analise', rotulo: 'Análise do edital', conteudo: () => <AbaAnalise id={id} recarregar={() => qc.invalidateQueries({ queryKey: ['registro', 'licitacoes', id] })} /> },
          { id: 'sessao', rotulo: 'Sessão e lances', conteudo: () => <AbaSessao id={id} /> },
          { id: 'simulador', rotulo: 'Preço (simulador)', mostrar: pode('propostas') && veValores, conteudo: () => <Simulador salvarEm={{ licitacao_id: id }} aoSalvar={() => qc.invalidateQueries({ queryKey: ['registro', 'licitacoes', id] })} /> },
        ]}
        filhos={[{ recurso: 'checklist', rotulo: 'Checklist de documentos' }]} />
      {resultado && <ModalResultado aberto status={resultado.status} aoFechar={() => setResultado(null)}
        aoConfirmar={(b) => { const x = resultado; setResultado(null); status(x.status, x.recarregar, b); }} />}
    </>
  );
}

