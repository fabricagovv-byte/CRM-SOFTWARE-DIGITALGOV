// Módulos 6 e 7: Máquinas, Produção (tela rápida do operador e painel de produtividade) e Lotes (quadro por etapa).
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera, CheckCircle2, Clock, Printer, QrCode, ScanLine } from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, qs } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { fmtData, fmtNumero } from '../../lib/formato';
import { DetalheCadastro, PainelCadastro, PaginaCadastro } from '../../components/Cadastro';
import { VisualizarHtml } from '../../components/Documento';
import { Barras } from '../../components/Graficos';
import { Kanban } from '../../components/Kanban';
import { SelecaoRef } from '../../components/SelecaoRef';
import {
  Abas, Botao, CabecalhoPagina, Campo, Cartao, cx, Entrada, ErroCaixa, Esqueleto, Etiqueta, Indicador, useToast,
} from '../../components/ui';

// ================================================================ MÁQUINAS
export function PaginaMaquinas() {
  return <PaginaCadastro recurso="maquinas" caminho={[{ rotulo: 'Operação' }, { rotulo: 'Máquinas' }]} />;
}

function ProducaoMaquina({ id }: { id: string }) {
  const r = useQuery({ queryKey: ['maq-prod', id], queryFn: () => api.get<{ dia: string; paginas: number }[]>(`/api/maquinas/${id}/producao`) });
  if (!r.data) return <Esqueleto linhas={4} colunas={2} />;
  return <Barras unidade="páginas" dados={r.data.map((d) => ({ rotulo: d.dia.slice(8, 10), detalhe: fmtData(d.dia.slice(0, 10)), valor: Number(d.paginas) }))} />;
}

function LeituraPorFoto({ id }: { id: string }) {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [lendo, setLendo] = useState(false);
  const [inicial, setInicial] = useState<Record<string, unknown> | null>(null);
  const [nota, setNota] = useState<string>('');
  const ia = useQuery({ queryKey: ['ia-status'], queryFn: () => api.get<{ ativa: boolean }>('/api/ia/status') });
  async function enviar(f: File) {
    setLendo(true);
    try {
      const fd = new FormData(); fd.append('arquivo', f);
      const r = await api.post<{ leitura: number | null; confianca: number; observacao: string; alerta: string | null }>(`/api/maquinas/${id}/leitura-foto`, fd);
      if (r.leitura == null) { toast(`Não foi possível ler: ${r.observacao}`, 'erro'); return; }
      setNota([`Lido pela IA: ${fmtNumero(r.leitura)} (confiança ${Math.round(r.confianca * 100)}%)`, r.alerta].filter(Boolean).join('. '));
      setInicial({ leitura: r.leitura, data: new Date().toISOString().slice(0, 10) });
    } catch (e) { toast((e as Error).message, 'erro'); } finally { setLendo(false); }
  }
  return (
    <>
      <Botao variante="secundario" icone={<Camera className="h-4 w-4" />} carregando={lendo} disabled={!ia.data?.ativa}
        title={ia.data?.ativa ? 'Tire uma foto do visor do contador' : 'Leitura por IA desligada'} onClick={() => input.current?.click()}>Leitura por foto</Botao>
      <input ref={input} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) enviar(f); e.target.value = ''; }} />
      <PainelCadastro recurso="leituras" aberto={!!inicial} aoFechar={() => setInicial(null)} inicial={{ maquina_id: id, ...inicial }} fixos={['maquina_id']}
        titulo="Confirmar leitura do contador" />
      {inicial && nota && <div className="fixed bottom-4 left-1/2 z-[60] -translate-x-1/2 rounded-lg bg-violet-700 px-4 py-2 text-sm text-white shadow-lg">{nota}</div>}
    </>
  );
}

export function DetalheMaquina() {
  const { id } = useParams() as { id: string };
  return (
    <DetalheCadastro recurso="maquinas" tabela="maquinas" abaInicial="producao"
      titulo={(r) => `${r.codigo} — ${r.marca ?? ''} ${r.modelo ?? ''}`}
      codigo={(r) => `${r.tipo ?? ''}${r.serie ? ` · série ${r.serie}` : ''}`}
      numeros={(r) => [
        { rotulo: 'Situação', valor: <span className="text-base">{String(r.situacao ?? '—')}</span> },
        { rotulo: 'Capacidade', valor: <>{fmtNumero(r.capacidade_hora)} <span className="text-xs font-normal texto-sec">pág./h</span></> },
        { rotulo: 'Contrato', valor: <span className="text-base">{String(r.contrato_id__rotulo ?? 'Sem contrato')}</span> },
        { rotulo: 'Preventiva', valor: <span className="text-base">a cada {fmtNumero(r.preventiva_dias)} dias</span> },
      ]}
      acoes={() => <LeituraPorFoto id={id} />}
      abas={[{ id: 'producao', rotulo: 'Produção (30 dias)', conteudo: () => <ProducaoMaquina id={id} /> }]}
      filhos={[
        { recurso: 'leituras', rotulo: 'Leituras do contador' },
        { recurso: 'manutencoes', rotulo: 'Manutenções' },
        { recurso: 'movimentacoes', rotulo: 'Movimentações' },
      ]} />
  );
}

// ================================================================ PRODUÇÃO: tela rápida (tablet)
interface LoteRapido {
  lote: { id: string; codigo: string; etapa_atual: string; status: string; paginas_estimadas: number; paginas_digitalizadas: number; descricao: string;
    contrato_numero: string; cliente: string; saldo_paginas: number; pct_consumido: number; contrato_status: string };
  maquinas: { id: string; codigo: string; tipo: string; modelo: string; status: string }[];
  minhas_paginas_hoje: number;
}

export function RegistrarProducao() {
  const { sessao } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [params] = useSearchParams();
  const [codigo, setCodigo] = useState(params.get('lote') ?? '');
  const [buscar, setBuscar] = useState(params.get('lote') ?? '');
  const [maquina, setMaquina] = useState<string | null>(null);
  const [paginas, setPaginas] = useState('');
  const [horas, setHoras] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [ultimo, setUltimo] = useState<{ paginas: number; lote: string; saldo: number } | null>(null);
  const r = useQuery({ queryKey: ['producao-lote', buscar], enabled: !!buscar, retry: false,
    queryFn: () => api.get<LoteRapido>(`/api/producao/lote${qs({ codigo: buscar })}`) });
  useEffect(() => { if (r.data) { const m = r.data.maquinas.filter((x) => x.status === 'Ativa'); setMaquina((atual) => atual && m.some((x) => x.id === atual) ? atual : m.length === 1 ? m[0].id : null); } }, [r.data]);

  async function registrar() {
    if (!r.data || !maquina) return;
    const n = Number(paginas);
    if (!Number.isInteger(n) || n <= 0) { toast('Informe as páginas', 'erro'); return; }
    setEnviando(true);
    try {
      const x = await api.post<{ saldo_paginas: number; contrato: string }>('/api/producao/apontar', { lote_id: r.data.lote.id, maquina_id: maquina, paginas: n, horas: horas ? Number(horas.replace(',', '.')) : null });
      setUltimo({ paginas: n, lote: r.data.lote.codigo, saldo: x.saldo_paginas });
      setPaginas(''); setHoras('');
      qc.invalidateQueries({ queryKey: ['producao-lote'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    } catch (e) { toast((e as Error).message, 'erro'); } finally { setEnviando(false); }
  }

  const meta = sessao?.usuario.meta_diaria_paginas;
  return (
    <div className="mx-auto max-w-3xl">
      <CabecalhoPagina titulo="Registrar produção" caminho={[{ rotulo: 'Produção', para: '/producao' }, { rotulo: 'Registrar' }]} />
      {r.data && (
        <div className="mb-4 grid grid-cols-2 gap-3">
          <Indicador rotulo="Minhas páginas hoje" valor={fmtNumero(r.data.minhas_paginas_hoje)} tom={meta && r.data.minhas_paginas_hoje >= meta ? 'ok' : undefined}
            detalhe={meta ? `Meta: ${fmtNumero(meta)} (${Math.round((r.data.minhas_paginas_hoje / meta) * 100)}%)` : 'Sem meta definida'} />
          {ultimo && <Indicador rotulo="Último registro" valor={`+${fmtNumero(ultimo.paginas)}`} tom="ok" icone={<CheckCircle2 className="h-4 w-4 text-emerald-600" />}
            detalhe={`Lote ${ultimo.lote} · saldo do contrato: ${fmtNumero(ultimo.saldo)} páginas`} />}
        </div>
      )}
      <div className="cartao space-y-6 p-5">
        <Campo rotulo="1. Lote (leia o QR da etiqueta ou digite o código)">
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); setBuscar(codigo.trim()); }}>
            <div className="relative flex-1">
              <QrCode className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
              <Entrada autoFocus value={codigo} onChange={(e) => setCodigo(e.target.value)} placeholder="LOT-2026-0001" className="h-14 pl-11 text-lg" />
            </div>
            <Botao tamanho="lg" type="submit">Abrir</Botao>
          </form>
        </Campo>
        {r.error && <ErroCaixa erro={r.error} />}
        {r.isFetching && <Esqueleto linhas={3} colunas={2} />}
        {r.data && (
          <>
            <div className="rounded-lg bg-slate-50 p-4 dark:bg-slate-800/60">
              <div className="flex flex-wrap items-center gap-2"><b className="text-lg">{r.data.lote.codigo}</b><Etiqueta>{r.data.lote.etapa_atual}</Etiqueta></div>
              <p className="text-sm texto-sec">{r.data.lote.cliente} · contrato {r.data.lote.contrato_numero}{r.data.lote.descricao ? ` · ${r.data.lote.descricao}` : ''}</p>
              <p className="mt-1 text-sm">Digitalizadas: <b className="num">{fmtNumero(r.data.lote.paginas_digitalizadas)}</b> de ~{fmtNumero(r.data.lote.paginas_estimadas)} ·
                Saldo do contrato: <b className={cx('num', r.data.lote.saldo_paginas < 0 && 'text-red-600')}>{fmtNumero(r.data.lote.saldo_paginas)}</b></p>
            </div>
            <Campo rotulo="2. Máquina">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {r.data.maquinas.map((m) => (
                  <button key={m.id} type="button" disabled={m.status !== 'Ativa'} onClick={() => setMaquina(m.id)}
                    className={cx('rounded-lg border-2 p-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50',
                      maquina === m.id ? 'border-primaria bg-primaria-suave dark:bg-blue-950' : 'border-borda hover:border-slate-400 dark:border-slate-700')}>
                    <b className="block">{m.codigo}</b>
                    <span className="block text-xs texto-sec">{m.status === 'Ativa' ? `${m.tipo} · ${m.modelo}` : 'Em manutenção'}</span>
                  </button>
                ))}
              </div>
            </Campo>
            <div className="grid gap-4 sm:grid-cols-2">
              <Campo rotulo="3. Páginas digitalizadas" obrigatorio>
                <Entrada inputMode="numeric" value={paginas} onChange={(e) => setPaginas(e.target.value.replace(/\D/g, ''))} className="h-14 text-right text-2xl num" placeholder="0" />
              </Campo>
              <Campo rotulo="Horas trabalhadas (opcional)">
                <Entrada inputMode="decimal" value={horas} onChange={(e) => setHoras(e.target.value.replace(/[^\d,.]/g, ''))} className="h-14 text-right text-2xl num" placeholder="0" />
              </Campo>
            </div>
            <Botao tamanho="lg" className="w-full" carregando={enviando} disabled={!maquina || !paginas} onClick={registrar} icone={<ScanLine className="h-5 w-5" />}>
              Registrar produção
            </Botao>
          </>
        )}
      </div>
    </div>
  );
}

// ================================================================ PRODUÇÃO: painel e cadastros
interface Painel {
  totais: { paginas: number; horas: number; operadores: number; pph: number | null };
  por_dia: { dia: string; paginas: number }[];
  operadores: { id: string; nome: string; paginas: number; pph: number | null; dias: number; meta: number | null; media_dia: number | null }[];
  maquinas: { id: string; codigo: string; capacidade_hora: number | null; paginas: number; pph: number | null }[];
  qualidade: { aprovadas: number; reprovadas: number; indice: number | null; retrabalho_pct: number | null };
}

function PainelProducao() {
  const hoje = new Date().toISOString().slice(0, 10);
  const [de, setDe] = useState(new Date(Date.now() - 29 * 864e5).toISOString().slice(0, 10));
  const [ate, setAte] = useState(hoje);
  const [contrato, setContrato] = useState<string | null>(null);
  const nav = useNavigate();
  const r = useQuery({ queryKey: ['painel-producao', de, ate, contrato], queryFn: () => api.get<Painel>(`/api/producao/painel${qs({ de, ate, contrato_id: contrato })}`) });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <Campo rotulo="De"><Entrada type="date" value={de} onChange={(e) => setDe(e.target.value)} /></Campo>
        <Campo rotulo="Até"><Entrada type="date" value={ate} onChange={(e) => setAte(e.target.value)} /></Campo>
        <Campo rotulo="Contrato" className="w-72"><SelecaoRef recurso="contratos" valor={contrato} onChange={setContrato} placeholder="Todos" /></Campo>
      </div>
      {r.error ? <ErroCaixa erro={r.error} /> : !r.data ? <Esqueleto linhas={6} colunas={4} /> : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Indicador rotulo="Páginas no período" valor={fmtNumero(r.data.totais.paginas)} />
            <Indicador rotulo="Páginas por hora" valor={fmtNumero(r.data.totais.pph)} detalhe={`${fmtNumero(Math.round(Number(r.data.totais.horas)))} h registradas`} />
            <Indicador rotulo="Índice de qualidade" valor={r.data.qualidade.indice == null ? '—' : `${fmtNumero(r.data.qualidade.indice)}%`}
              tom={r.data.qualidade.indice != null && r.data.qualidade.indice < 95 ? 'alerta' : 'ok'} detalhe={`Retrabalho: ${r.data.qualidade.retrabalho_pct ?? 0}%`} />
            <Indicador rotulo="Operadores ativos" valor={fmtNumero(r.data.totais.operadores)} />
          </div>
          <Cartao titulo="Páginas digitalizadas por dia">
            <Barras unidade="páginas" dados={r.data.por_dia.map((d) => ({ rotulo: d.dia.slice(8, 10), detalhe: fmtData(d.dia.slice(0, 10)), valor: Number(d.paginas) }))} />
          </Cartao>
          <div className="grid gap-4 lg:grid-cols-2">
            <Cartao titulo="Por operador" corpo={false}>
              <TabelaSimples cabecalho={['Operador', 'Páginas', 'Média/dia', 'Meta', 'Pág./h']}
                linhas={r.data.operadores.map((o) => [o.nome, fmtNumero(o.paginas),
                  <span key="m" className={cx(o.meta && Number(o.media_dia) < o.meta && 'text-orange-600')}>{fmtNumero(o.media_dia)}</span>, fmtNumero(o.meta), fmtNumero(o.pph)])} />
            </Cartao>
            <Cartao titulo="Por máquina" corpo={false}>
              <TabelaSimples cabecalho={['Máquina', 'Páginas', 'Pág./h', 'Capacidade']}
                aoClicar={(i) => nav(`/maquinas/${r.data!.maquinas[i].id}`)}
                linhas={r.data.maquinas.map((m) => [m.codigo, fmtNumero(m.paginas), fmtNumero(m.pph), fmtNumero(m.capacidade_hora)])} />
            </Cartao>
          </div>
        </>
      )}
    </div>
  );
}

export function TabelaSimples({ cabecalho, linhas, aoClicar, direita }: { cabecalho: string[]; linhas: React.ReactNode[][]; aoClicar?: (i: number) => void; direita?: number[] }) {
  if (!linhas.length) return <p className="p-4 text-sm texto-sec">Sem dados no período.</p>;
  const dir = (i: number) => (direita ? direita.includes(i) : i > 0);
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead><tr className="border-b border-borda bg-slate-50 text-xs uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-900/60">
          {cabecalho.map((c, i) => <th key={c} className={cx('px-3 py-2 font-medium', dir(i) ? 'text-right' : 'text-left')}>{c}</th>)}
        </tr></thead>
        <tbody>
          {linhas.map((l, i) => (
            <tr key={i} onClick={() => aoClicar?.(i)} className={cx('border-b border-borda last:border-0 dark:border-slate-800', aoClicar && 'cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/50')}>
              {l.map((c, j) => <td key={j} className={cx('px-3 py-2', dir(j) && 'num text-right')}>{c}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function PaginaProducao() {
  const nav = useNavigate();
  const { pode, sessao } = useAuth();
  const [params, setParams] = useSearchParams();
  const aba = params.get('aba') ?? (sessao?.usuario.perfil === 'SUPORTE' ? 'apontamentos' : 'painel');
  const ir = (a: string) => setParams(new URLSearchParams({ aba: a }), { replace: true });
  return (
    <>
      <CabecalhoPagina titulo="Produção" caminho={[{ rotulo: 'Operação' }, { rotulo: 'Produção' }]}
        acoes={pode('producao', 'criar') && <Botao icone={<ScanLine className="h-4 w-4" />} onClick={() => nav('/producao/registrar')}>Registrar produção</Botao>} />
      <div className="mb-4">
        <Abas ativa={aba} onChange={ir} abas={[
          { id: 'painel', rotulo: 'Painel' }, { id: 'apontamentos', rotulo: 'Apontamentos' }, { id: 'recebimentos', rotulo: 'Recebimentos' },
          { id: 'qualidade', rotulo: 'Qualidade' }, { id: 'ocorrencias', rotulo: 'Ocorrências' }, { id: 'metas', rotulo: 'Metas' },
        ]} />
      </div>
      {aba === 'painel' ? <PainelProducao />
        : <PaginaCadastro key={aba} recurso={aba} titulo="" />}
    </>
  );
}

// ================================================================ LOTES
const ETAPAS = ['Recebido', 'Preparação', 'Digitalização', 'Indexação', 'Qualidade', 'Entrega', 'Devolvido'];
interface CartaoLote { id: string; codigo: string; etapa_atual: string; paginas_estimadas: number; paginas_digitalizadas: number; paginas_aprovadas: number;
  dias_etapa: number; contrato: string; cliente: string; responsavel: string | null; atrasado: boolean; descricao: string | null }

async function htmlEtiquetas(lotes: { id: string; codigo: string; contrato: string; cliente: string; descricao: string | null; protocolo?: string | null }[]) {
  const itens = await Promise.all(lotes.map(async (l) => {
    const qr = await QRCode.toDataURL(l.codigo, { margin: 1, width: 180 });
    const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
    return `<div class="et"><img src="${qr}"/><div><b>${esc(l.codigo)}</b><br/>${esc(l.cliente)}<br/>Contrato ${esc(l.contrato)}${l.descricao ? `<br/><small>${esc(l.descricao)}</small>` : ''}${l.protocolo ? `<br/><small>Protocolo ${esc(l.protocolo)}</small>` : ''}</div></div>`;
  }));
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    body{font-family:Arial,sans-serif;margin:8mm} .et{display:inline-flex;gap:8px;align-items:center;width:88mm;height:34mm;border:1px dashed #999;padding:3mm;margin:1mm;box-sizing:border-box;font-size:11px;vertical-align:top;page-break-inside:avoid}
    .et img{width:28mm;height:28mm} b{font-size:14px}</style></head><body>${itens.join('')}</body></html>`;
}

export function BotaoEtiquetas({ ids, recebimento, rotulo = 'Etiquetas QR' }: { ids?: string[]; recebimento?: string; rotulo?: string }) {
  const [html, setHtml] = useState<string | null>(null);
  const toast = useToast();
  async function abrir() {
    try {
      const l = await api.get<Parameters<typeof htmlEtiquetas>[0]>(`/api/lotes/etiquetas${qs({ ids: ids?.join(','), recebimento_id: recebimento })}`);
      if (!l.length) { toast('Nenhum lote para imprimir', 'info'); return; }
      setHtml(await htmlEtiquetas(l));
    } catch (e) { toast((e as Error).message, 'erro'); }
  }
  return (
    <>
      <Botao variante="secundario" icone={<Printer className="h-4 w-4" />} onClick={abrir}>{rotulo}</Botao>
      <VisualizarHtml titulo="Etiquetas dos lotes" html={html ?? undefined} aberto={!!html} aoFechar={() => setHtml(null)} />
    </>
  );
}

export function PaginaLotes() {
  const nav = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const { pode } = useAuth();
  const [params, setParams] = useSearchParams();
  const modo = params.get('modo') ?? 'quadro';
  const [contrato, setContrato] = useState<string | null>(null);
  const [busca, setBusca] = useState('');
  const [novo, setNovo] = useState(false);
  const r = useQuery({ queryKey: ['lotes-kanban', contrato, busca], enabled: modo === 'quadro',
    queryFn: () => api.get<CartaoLote[]>(`/api/lotes/kanban${qs({ contrato_id: contrato, q: busca })}`) });

  async function mover(l: CartaoLote, etapa: string) {
    if (l.etapa_atual === etapa) return;
    qc.setQueryData<CartaoLote[]>(['lotes-kanban', contrato, busca], (xs) => xs?.map((x) => (x.id === l.id ? { ...x, etapa_atual: etapa, dias_etapa: 0, atrasado: false } : x)));
    try { await api.post(`/api/lotes/${l.id}/etapa`, { etapa }); toast(`${l.codigo} → ${etapa}`); } catch (e) { toast((e as Error).message, 'erro'); }
    r.refetch();
  }

  return (
    <>
      <CabecalhoPagina titulo="Lotes" caminho={[{ rotulo: 'Operação' }, { rotulo: 'Lotes' }]}
        acoes={<>
          <div className="inline-flex rounded-lg border border-borda p-0.5 dark:border-slate-700">
            {[['quadro', 'Quadro'], ['lista', 'Lista']].map(([k, v]) => (
              <button key={k} onClick={() => setParams(new URLSearchParams({ modo: k }), { replace: true })}
                className={cx('rounded-md px-3 py-1 text-sm', modo === k ? 'bg-primaria text-white' : 'texto-sec')}>{v}</button>
            ))}
          </div>
          {pode('lotes', 'criar') && <Botao onClick={() => setNovo(true)}>Novo lote</Botao>}
        </>} />
      {modo === 'lista' ? <PaginaCadastro recurso="lotes" titulo="" semNovo /> : (
        <>
          <div className="mb-3 flex flex-wrap gap-3">
            <Entrada className="max-w-xs" placeholder="Buscar lote ou contrato" value={busca} onChange={(e) => setBusca(e.target.value)} />
            <div className="w-72"><SelecaoRef recurso="contratos" valor={contrato} onChange={setContrato} placeholder="Todos os contratos" /></div>
          </div>
          {r.error ? <ErroCaixa erro={r.error} /> : !r.data ? <Esqueleto linhas={6} colunas={5} /> : (
            <Kanban<CartaoLote> largura="w-64"
              colunas={ETAPAS.map((e) => {
                const cs = r.data!.filter((l) => l.etapa_atual === e);
                return { id: e, titulo: e, resumo: `${fmtNumero(cs.reduce((s, l) => s + Number(l.paginas_estimadas ?? 0), 0))} pág.`, cartoes: cs };
              })}
              aoMover={pode('lotes', 'editar') || pode('producao', 'criar') ? (l, e) => mover(l, e) : undefined}
              aoClicar={(l) => nav(`/lotes/${l.id}`)}
              cartao={(l) => (
                <>
                  <div className="flex items-center justify-between gap-2"><b>{l.codigo}</b>
                    <span className={cx('inline-flex items-center gap-1 text-xs', l.atrasado ? 'font-medium text-orange-600' : 'texto-sec')}><Clock className="h-3 w-3" />{l.dias_etapa}d</span>
                  </div>
                  <p className="truncate text-xs texto-sec">{l.cliente} · {l.contrato}</p>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div className="h-full bg-primaria" style={{ width: `${Math.min(100, (Number(l.paginas_digitalizadas) / Math.max(1, Number(l.paginas_estimadas))) * 100)}%` }} />
                  </div>
                  <p className="mt-1 text-xs texto-sec num">{fmtNumero(l.paginas_digitalizadas)} / {fmtNumero(l.paginas_estimadas)} pág.{l.responsavel ? ` · ${l.responsavel}` : ''}</p>
                </>
              )} />
          )}
        </>
      )}
      <PainelCadastro recurso="lotes" aberto={novo} aoFechar={() => setNovo(false)} aoSalvar={(l) => nav(`/lotes/${l.id}`)} />
    </>
  );
}

function HistoricoEtapas({ id }: { id: string }) {
  const r = useQuery({ queryKey: ['etapas', id], queryFn: () => api.get<{ etapa: string; inicio: string; fim: string | null; responsavel: string | null }[]>(`/api/lotes/${id}/etapas`) });
  if (!r.data) return <Esqueleto linhas={4} colunas={3} />;
  return (
    <TabelaSimples cabecalho={['Etapa', 'Início', 'Fim', 'Duração', 'Responsável']} direita={[3]}
      linhas={r.data.map((e) => {
        const dias = Math.round(((e.fim ? new Date(e.fim).getTime() : Date.now()) - new Date(e.inicio).getTime()) / 864e5);
        return [<Etiqueta key="e">{e.etapa}</Etiqueta>, new Date(e.inicio).toLocaleString('pt-BR'), e.fim ? new Date(e.fim).toLocaleString('pt-BR') : 'em andamento', `${dias} dia(s)`, e.responsavel ?? '—'];
      })} />
  );
}

export function DetalheLote() {
  const { id } = useParams() as { id: string };
  const nav = useNavigate();
  const { pode } = useAuth();
  const [qualidade, setQualidade] = useState(false);
  return (
    <>
      <DetalheCadastro recurso="lotes" tabela="lotes" abaInicial="etapas"
        titulo={(r) => `Lote ${r.codigo}`}
        codigo={(r) => String(r.contrato_id__rotulo ?? '')}
        status={(r) => <><Etiqueta>{String(r.etapa_atual)}</Etiqueta> <Etiqueta>{String(r.status)}</Etiqueta></>}
        numeros={(r) => [
          { rotulo: 'Estimadas', valor: fmtNumero(r.paginas_estimadas) },
          { rotulo: 'Digitalizadas', valor: fmtNumero(r.paginas_digitalizadas) },
          { rotulo: 'Aprovadas no CQ', valor: fmtNumero(r.paginas_aprovadas) },
          { rotulo: 'Reprovadas', valor: fmtNumero(r.paginas_reprovadas) },
        ]}
        acoes={(r) => <>
          {pode('producao', 'criar') && r.status === 'Em andamento' && <Botao icone={<ScanLine className="h-4 w-4" />} onClick={() => nav(`/producao/registrar?lote=${r.codigo}`)}>Registrar produção</Botao>}
          {pode('producao', 'criar') && <Botao variante="secundario" onClick={() => setQualidade(true)}>Controle de qualidade</Botao>}
          <BotaoEtiquetas ids={[id]} rotulo="Etiqueta" />
        </>}
        abas={[{ id: 'etapas', rotulo: 'Etapas', conteudo: () => <HistoricoEtapas id={id} /> }]}
        filhos={[{ recurso: 'apontamentos', rotulo: 'Apontamentos' }, { recurso: 'qualidade', rotulo: 'Controle de qualidade' }]} />
      <PainelCadastro recurso="qualidade" aberto={qualidade} aoFechar={() => setQualidade(false)} inicial={{ lote_id: id, data: new Date().toISOString().slice(0, 10) }} fixos={['lote_id']} />
    </>
  );
}
