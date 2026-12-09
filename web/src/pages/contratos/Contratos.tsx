// Módulo 5: Contratos — lista com atalhos, cadastro (manual, por PDF com IA ou a partir de licitação/proposta),
// detalhe com painel de saldo, consumo x linha ideal, aditivos, empenhos, projetos e medições.
import { useQuery } from '@tanstack/react-query';
import { Bot, FileUp, RefreshCw, Sparkles } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, qs } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { fmtData, fmtMoeda, fmtNumero } from '../../lib/formato';
import {
  DetalheCadastro, Formulario, PaginaCadastro, prepararEnvio, useEsquema, type Registro,
} from '../../components/Cadastro';
import { BotaoDocumento } from '../../components/Documento';
import { Barras, Linhas, Progresso } from '../../components/Graficos';
import {
  Botao, CabecalhoPagina, Cartao, cx, ErroCaixa, Esqueleto, Etiqueta, useConfirmar, useToast,
} from '../../components/ui';

const ATALHOS = [
  { valor: 'critico', rotulo: 'Consumo acima de 85%' }, { valor: 'vencendo', rotulo: 'Vencem em 90 dias' },
  { valor: 'renovacao', rotulo: 'Em renovação' }, { valor: 'a_faturar', rotulo: 'Com páginas a faturar' },
];

export function PaginaContratos() {
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const atalho = params.get('atalho');
  return (
    <PaginaCadastro recurso="contratos" caminho={[{ rotulo: 'Contratos' }]}
      filtrosExtras={[{ chave: 'atalho', rotulo: 'Atalho', tipo: 'selecao', opcoes: ATALHOS }]}
      antes={
        <div className="mb-3 flex flex-wrap gap-2">
          {ATALHOS.map((a) => (
            <button key={a.valor} onClick={() => { const n = new URLSearchParams(params); if (atalho === a.valor) n.delete('atalho'); else n.set('atalho', a.valor); n.delete('pagina'); setParams(n, { replace: true }); }}
              className={cx('rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                atalho === a.valor ? 'border-primaria bg-primaria text-white' : 'border-borda bg-white hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900')}>
              {a.rotulo}
            </button>
          ))}
        </div>
      }
      celula={{ pct_consumido: (v) => <div className="w-32"><Progresso pct={v as number} /></div> }}
      acoes={<Botao onClick={() => nav('/contratos/novo')}>Novo contrato</Botao>}
      semNovo />
  );
}

// ---------------------------------------------------------------- novo contrato
interface Extracao { id: string; anexo_id: string; campos: Record<string, unknown>; confianca: Record<string, number>; cliente?: { id: string; nome: string } }

export function NovoContrato() {
  const esq = useEsquema('contratos');
  const [params] = useSearchParams();
  const nav = useNavigate();
  const toast = useToast();
  const [dados, setDados] = useState<Registro>({});
  const [erros, setErros] = useState<Record<string, string>>({});
  const [notas, setNotas] = useState<Record<string, string>>({});
  const [erroGeral, setErroGeral] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [lendo, setLendo] = useState(false);
  const [extracao, setExtracao] = useState<Extracao | null>(null);
  const arquivo = useRef<File | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const ia = useQuery({ queryKey: ['ia-status'], queryFn: () => api.get<{ ativa: boolean }>('/api/ia/status') });
  const origem = { licitacao: params.get('licitacao'), proposta: params.get('proposta') };
  const pre = useQuery({
    queryKey: ['prefill', origem], enabled: !!(origem.licitacao || origem.proposta),
    queryFn: () => api.get<Registro>(`/api/contratos/prefill${qs(origem)}`),
  });

  useEffect(() => {
    if (!esq.data) return;
    const base: Registro = {};
    for (const c of esq.data.campos) if (c.padrao !== undefined) base[c.nome] = c.padrao;
    const cliente = params.get('cliente');
    setDados({ ...base, ...(cliente ? { cliente_id: cliente } : {}), ...(pre.data ?? {}) });
  }, [esq.data, pre.data]); // eslint-disable-line react-hooks/exhaustive-deps

  async function lerPdf(f: File) {
    arquivo.current = f;
    setLendo(true);
    try {
      const fd = new FormData(); fd.append('tipo_documento', 'contrato'); fd.append('arquivo', f);
      const r = await api.post<Extracao>('/api/ia/extrair', fd);
      setExtracao(r);
      const n: Registro = { ...dados };
      const nn: Record<string, string> = {};
      for (const [k, v] of Object.entries(r.campos)) {
        if (v == null || v === '' || !esq.data?.campos.some((c) => c.nome === k)) continue;
        n[k] = v;
        if ((r.confianca[k] ?? 0) < 0.7) nn[k] = `Lido pela IA com baixa confiança (${Math.round((r.confianca[k] ?? 0) * 100)}%): confira`;
      }
      if (r.cliente) n.cliente_id = r.cliente.id;
      else if (r.campos.orgao_nome) nn.cliente_id = `Órgão "${r.campos.orgao_nome}" (${r.campos.orgao_cnpj ?? 'sem CNPJ'}) não está cadastrado: cadastre em Clientes`;
      setDados(n); setNotas(nn);
      toast('Contrato lido. Revise os campos destacados antes de salvar.', 'info');
    } catch (e) { toast((e as Error).message, 'erro'); } finally { setLendo(false); }
  }

  async function salvar(status: 'Rascunho' | 'Ativo') {
    if (!esq.data) return;
    const { corpo, erros: e } = prepararEnvio(esq.data, { ...dados, status }, true);
    setErros(e);
    if (Object.keys(e).length) { setErroGeral('Corrija os campos destacados'); window.scrollTo({ top: 0 }); return; }
    setSalvando(true); setErroGeral(null);
    try {
      const r = await api.post<Registro>('/api/r/contratos', corpo);
      if (arquivo.current) {
        const fd = new FormData(); fd.append('arquivo', arquivo.current);
        await api.post(`/api/anexos/contratos/${r.id}`, fd).catch(() => {});
      }
      if (extracao) await api.post(`/api/ia/extracoes/${extracao.id}/revisado`).catch(() => {});
      toast(status === 'Ativo' ? 'Contrato cadastrado e ativo' : 'Contrato salvo como rascunho');
      nav(`/contratos/${r.id}`);
    } catch (err) { setErroGeral((err as Error).message); } finally { setSalvando(false); }
  }

  if (esq.error) return <ErroCaixa erro={esq.error} />;
  if (!esq.data || pre.isLoading) return <Esqueleto linhas={10} colunas={3} />;
  return (
    <>
      <CabecalhoPagina titulo="Novo contrato" caminho={[{ rotulo: 'Contratos', para: '/contratos' }, { rotulo: 'Novo' }]}
        acoes={<>
          <Botao variante="secundario" onClick={() => nav(-1)}>Cancelar</Botao>
          <Botao variante="secundario" carregando={salvando} onClick={() => salvar('Rascunho')}>Salvar rascunho</Botao>
          <Botao carregando={salvando} onClick={() => salvar('Ativo')}>Salvar e ativar</Botao>
        </>} />
      {(origem.licitacao || origem.proposta) && (
        <div className="mb-4 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800 dark:border-blue-900 dark:bg-blue-950 dark:text-blue-200">
          Dados trazidos {origem.licitacao ? 'da licitação' : 'da proposta'}. Complete o que faltar.
        </div>
      )}
      <Cartao className="mb-4">
        <div className="flex flex-wrap items-center gap-4">
          <div className="rounded-full bg-violet-50 p-2.5 text-violet-700 dark:bg-violet-950 dark:text-violet-300"><Sparkles className="h-5 w-5" /></div>
          <div className="min-w-0 flex-1">
            <p className="font-medium">Preencher a partir do PDF do contrato</p>
            <p className="text-sm texto-sec">
              {ia.data?.ativa ? 'A IA lê o PDF e preenche os campos; os de baixa confiança ficam destacados para você conferir. O PDF fica anexado ao contrato.'
                : 'A leitura por IA está desligada. Um ADM pode ligar em Configurações › Integrações.'}
            </p>
            {extracao && <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-400">Lido: {arquivo.current?.name}. {Object.keys(notas).length} campo(s) para revisar.</p>}
          </div>
          <Botao variante="secundario" icone={<FileUp className="h-4 w-4" />} carregando={lendo} disabled={!ia.data?.ativa} onClick={() => input.current?.click()}>
            {lendo ? 'Lendo o contrato…' : 'Enviar PDF'}
          </Botao>
          <input ref={input} type="file" accept="application/pdf,image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) lerPdf(f); e.target.value = ''; }} />
        </div>
      </Cartao>
      <div className="cartao p-5">
        {erroGeral && <div className="mb-4"><ErroCaixa erro={new Error(erroGeral)} /></div>}
        <Formulario esquema={esq.data} dados={dados} mudar={setDados} criando erros={erros} notas={notas}
          fixos={pre.data ? Object.keys(pre.data).filter((k) => k.endsWith('_id') && k !== 'cliente_id' && k !== 'responsavel_id') : []} />
      </div>
    </>
  );
}

// ---------------------------------------------------------------- detalhe
const TRANSICOES: Record<string, string[]> = {
  Rascunho: ['Ativo', 'Cancelado'], Ativo: ['Suspenso', 'Em renovação', 'Encerrado', 'Cancelado'],
  Suspenso: ['Ativo', 'Encerrado', 'Cancelado'], 'Em renovação': ['Ativo', 'Renovado', 'Encerrado', 'Cancelado'], Renovado: ['Encerrado'],
};
const ROTULO_ACAO: Record<string, string> = { Ativo: 'Ativar', Suspenso: 'Suspender', 'Em renovação': 'Marcar em renovação', Encerrado: 'Encerrar', Cancelado: 'Cancelar', Renovado: 'Marcar renovado' };

interface Saldo {
  paginas_totais: number; paginas_anteriores_crm: number; paginas_aprovadas: number; saldo_paginas: number; pct_consumido: number;
  previsao_termino: string | null; dias_para_vencer: number; paginas_a_faturar: number; valor_pagina_atual: number; inicio: string; fim: string;
}

function Consumo({ id }: { id: string }) {
  const r = useQuery({ queryKey: ['consumo', id], queryFn: () => api.get<{ saldo: Saldo; meses: { mes: string; aprovadas: number; digitalizadas: number }[] }>(`/api/contratos/${id}/consumo`) });
  if (r.error) return <ErroCaixa erro={r.error} />;
  if (!r.data) return <Esqueleto linhas={6} colunas={2} />;
  const { saldo: s, meses } = r.data;
  const totalMeses = Math.max(1, (new Date(s.fim).getFullYear() - new Date(s.inicio).getFullYear()) * 12 + new Date(s.fim).getMonth() - new Date(s.inicio).getMonth() + 1);
  let acum = Number(s.paginas_anteriores_crm);
  const real = meses.map((m) => (acum += Number(m.aprovadas)));
  const ideal = meses.map((_, i) => Math.round((Number(s.paginas_totais) * (i + 1)) / totalMeses));
  const rot = meses.map((m) => `${m.mes.slice(5)}/${m.mes.slice(2, 4)}`);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Cartao titulo="Consumo acumulado x ritmo ideal (páginas aprovadas)">
        {meses.length ? <Linhas rotulos={rot} series={[{ nome: 'Consumido', valores: real }, { nome: 'Ritmo ideal', valores: ideal, referencia: true }]} />
          : <p className="text-sm texto-sec">O contrato ainda não começou.</p>}
        <p className="mt-3 text-xs texto-sec">Ritmo ideal: consumo linear do total contratado entre {fmtData(s.inicio)} e {fmtData(s.fim)}. Previsão de término do saldo no ritmo atual: <b>{fmtData(s.previsao_termino)}</b>.</p>
      </Cartao>
      <Cartao titulo="Páginas digitalizadas por mês">
        {meses.length ? <Barras unidade="páginas" dados={meses.map((m, i) => ({ rotulo: rot[i], detalhe: m.mes, valor: Number(m.digitalizadas) }))} /> : <p className="text-sm texto-sec">Sem produção.</p>}
      </Cartao>
    </div>
  );
}

export function DetalheContrato() {
  const { id } = useParams() as { id: string };
  const { pode, veValores } = useAuth();
  const nav = useNavigate();
  const toast = useToast();
  const confirmar = useConfirmar();

  async function mudarStatus(status: string, recarregar: () => void) {
    const { ok, motivo } = await confirmar({ titulo: `${ROTULO_ACAO[status]} o contrato?`, confirmar: ROTULO_ACAO[status],
      perigo: ['Cancelado', 'Encerrado', 'Suspenso'].includes(status), pedirMotivo: ['Cancelado', 'Suspenso', 'Encerrado'].includes(status) });
    if (!ok) return;
    try { await api.post(`/api/contratos/${id}/status`, { status, motivo }); toast('Status alterado'); recarregar(); } catch (e) { toast((e as Error).message, 'erro'); }
  }
  async function renovar() {
    try { const r = await api.post<{ id: string }>(`/api/contratos/${id}/renovar`); toast('Renovação aberta'); nav(`/renovacoes/${r.id}`); } catch (e) { toast((e as Error).message, 'erro'); }
  }

  return (
    <DetalheCadastro recurso="contratos" tabela="contratos" abaInicial="consumo"
      titulo={(r) => `Contrato ${r.numero}`}
      codigo={(r) => [r.codigo, r.cliente_id__rotulo].filter(Boolean).join(' · ')}
      numeros={(r) => {
        const s = (r.saldo ?? {}) as Partial<Saldo>;
        return [
          { rotulo: 'Contratadas', valor: fmtNumero(s.paginas_totais) },
          { rotulo: 'Saldo de páginas', valor: <span className={cx(Number(s.saldo_paginas) < 0 && 'text-red-600')}>{fmtNumero(s.saldo_paginas)}</span> },
          { rotulo: 'Consumido', valor: <div className="pt-1.5"><Progresso pct={s.pct_consumido} /></div> },
          { rotulo: 'Vigência', valor: <span className={cx('text-base', Number(s.dias_para_vencer) <= 90 && 'text-orange-600')}>até {fmtData(r.fim)} <span className="text-xs font-normal texto-sec">({fmtNumero(s.dias_para_vencer)} dias)</span></span> },
          ...(veValores ? [
            { rotulo: 'Valor total', valor: fmtMoeda(r.valor_total) },
            { rotulo: 'A faturar', valor: <>{fmtNumero(s.paginas_a_faturar)} <span className="text-xs font-normal texto-sec">pág. · {fmtMoeda(Number(s.paginas_a_faturar ?? 0) * Number(s.valor_pagina_atual ?? 0))}</span></> },
          ] : []),
        ];
      }}
      acoes={(r, recarregar) => <>
        {pode('contratos', 'editar') && (TRANSICOES[String(r.status)] ?? []).filter((s) => s !== 'Em renovação').map((s) => (
          <Botao key={s} variante={s === 'Ativo' ? 'primario' : 'secundario'} onClick={() => mudarStatus(s, recarregar)}>{ROTULO_ACAO[s]}</Botao>
        ))}
        {r.status === 'Ativo' && pode('renovacoes', 'criar') && <Botao variante="secundario" icone={<RefreshCw className="h-4 w-4" />} onClick={renovar}>Iniciar renovação</Botao>}
        {pode('medicoes', 'criar') && ['Ativo', 'Em renovação'].includes(String(r.status)) && <Botao variante="secundario" onClick={() => nav(`/medicoes?montar=${id}`)}>Montar medição</Botao>}
        <BotaoDocumento chave="relatorio_contrato" id={id} rotulo="Relatório" variante="fantasma" />
        {['Encerrado', 'Renovado', 'Ativo'].includes(String(r.status)) && <BotaoDocumento chave="atestado_capacidade" id={id} rotulo="Atestado" variante="fantasma" />}
      </>}
      cabecalhoExtra={(r) => r.resumo_ia ? (
        <div className="mb-4 flex gap-2 rounded-lg border border-violet-200 bg-violet-50 px-4 py-3 text-sm text-violet-900 dark:border-violet-900 dark:bg-violet-950 dark:text-violet-200">
          <Bot className="mt-0.5 h-4 w-4 shrink-0" /><span className="whitespace-pre-wrap">{String(r.resumo_ia)}</span>
        </div>
      ) : null}
      abas={[{ id: 'consumo', rotulo: 'Consumo', conteudo: () => <Consumo id={id} /> }]}
      filhos={[
        { recurso: 'aditivos', rotulo: 'Aditivos' },
        { recurso: 'empenhos', rotulo: 'Empenhos', props: { celula: { saldo: (v) => <span className="num">{fmtMoeda(v)}</span> } } },
        { recurso: 'itens_contrato', rotulo: 'Serviços adicionais' },
        ...(pode('projetos') ? [{ recurso: 'projetos', rotulo: 'Projetos (cidades)' }] : []),
        ...(pode('medicoes') ? [{ recurso: 'medicoes', rotulo: 'Medições', props: { semNovo: true } }] : []),
      ]}
      status={(r) => <Etiqueta>{String(r.status)}</Etiqueta>} />
  );
}
