// Projetos: cada contrato tem projetos (cidade / local de trabalho), com equipe, máquinas, custos do local,
// produção e um painel por link secreto para o gestor e o CEO acompanharem.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, ExternalLink, LayoutGrid, List, MapPin, Plus, RefreshCw, ScanLine, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, qs } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { fmtData, fmtMoeda, fmtNumero } from '../../lib/formato';
import { DetalheCadastro, PaginaCadastro, PainelCadastro, type Registro } from '../../components/Cadastro';
import { Barras } from '../../components/Graficos';
import { EnviarImagem } from '../../components/Imagem';
import { Kanban } from '../../components/Kanban';
import {
  Botao, CabecalhoPagina, Caixa, Campo, Cartao, cx, Entrada, ErroCaixa, Esqueleto, Etiqueta, Indicador, Interruptor, useConfirmar, useToast, Vazio,
} from '../../components/ui';
import { TabelaSimples } from '../operacao/Operacao';

const STATUS = ['Planejado', 'Em andamento', 'Pausado', 'Concluído'] as const;

interface CartaoProjeto {
  id: string; codigo: string; nome: string; cidade: string; uf: string; status: string; meta_diaria: number | null; contrato: string; cliente: string;
  paginas_hoje: number; media_diaria: number | null; paginas_produzidas: number; pessoas: number; maquinas: number; painel_ativo: boolean; responsavel: string | null;
}

// ================================================================ lista / quadro
export function PaginaProjetos() {
  const [params, setParams] = useSearchParams();
  const modo = params.get('modo') ?? 'quadro';
  const { pode } = useAuth();
  const [novo, setNovo] = useState(false);
  const nav = useNavigate();
  const mudarModo = (m: string) => { const p = new URLSearchParams(params); p.set('modo', m); setParams(p, { replace: true }); };
  const alternar = (
    <div className="inline-flex rounded-lg border border-borda p-0.5 dark:border-slate-700">
      {[['quadro', 'Quadro', LayoutGrid], ['lista', 'Lista', List]].map(([m, t, I]) => {
        const Icone = I as typeof List;
        return (
          <button key={m as string} type="button" onClick={() => mudarModo(m as string)}
            className={cx('flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm', modo === m ? 'bg-indigo-600 text-white' : 'texto-sec')}>
            <Icone className="h-4 w-4" />{t as string}
          </button>
        );
      })}
    </div>
  );
  if (modo === 'lista') {
    return <PaginaCadastro recurso="projetos" caminho={[{ rotulo: 'Contratos' }, { rotulo: 'Projetos' }]} acoes={alternar} />;
  }
  return (
    <>
      <CabecalhoPagina titulo="Projetos" caminho={[{ rotulo: 'Contratos' }, { rotulo: 'Projetos' }]}
        acoes={<>{alternar}{pode('projetos', 'criar') && <Botao icone={<Plus className="h-4 w-4" />} onClick={() => setNovo(true)}>Novo projeto</Botao>}</>} />
      <QuadroProjetos />
      <PainelCadastro recurso="projetos" aberto={novo} aoFechar={() => setNovo(false)} aoSalvar={(x) => { setNovo(false); if (x.id) nav(`/projetos/${x.id}`); }} />
    </>
  );
}

function QuadroProjetos() {
  const [q, setQ] = useState('');
  const r = useQuery({ queryKey: ['projetos-quadro', q], queryFn: () => api.get<CartaoProjeto[]>(`/api/projetos/quadro${qs({ q: q || null })}`) });
  const qc = useQueryClient();
  const toast = useToast();
  const nav = useNavigate();
  const { pode } = useAuth();
  async function mover(c: CartaoProjeto, status: string) {
    if (c.status === status) return;
    try {
      await api.post(`/api/projetos/${c.id}/status`, { status });
      toast(`${c.nome}: ${status}`);
    } catch (e) { toast((e as Error).message, 'erro'); }
    qc.invalidateQueries({ queryKey: ['projetos-quadro'] });
  }
  return (
    <div className="space-y-3">
      <Entrada placeholder="Buscar projeto, cidade ou contrato…" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-sm" />
      {r.error ? <ErroCaixa erro={r.error} /> : !r.data ? <Esqueleto linhas={4} colunas={4} /> : !r.data.length && !q ? (
        <Vazio titulo="Nenhum projeto ainda" texto="Abra um contrato e cadastre os projetos (cidades / locais de trabalho) dele." />
      ) : (
        <Kanban<CartaoProjeto> largura="w-72"
          colunas={STATUS.map((s) => {
            const cs = r.data!.filter((c) => c.status === s);
            return { id: s, titulo: s, resumo: `${cs.length} · ${fmtNumero(cs.reduce((t, c) => t + Number(c.paginas_hoje), 0))} pág. hoje`, cartoes: cs, destino: true };
          })}
          aoMover={pode('projetos', 'editar') ? (c, col) => mover(c, col) : undefined}
          aoClicar={(c) => nav(`/projetos/${c.id}`)}
          cartao={(c) => {
            const pct = c.meta_diaria ? Math.min(100, (Number(c.paginas_hoje) / c.meta_diaria) * 100) : null;
            return (
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5 text-sm font-semibold"><MapPin className="h-3.5 w-3.5 text-indigo-500" />{c.cidade}/{c.uf}</div>
                <div className="text-sm leading-snug">{c.nome}</div>
                <div className="truncate text-xs texto-sec">{c.cliente} · {c.contrato}</div>
                {c.status === 'Em andamento' && (
                  <div>
                    <div className="flex justify-between text-xs"><span className="texto-sec">Hoje</span><b className="num">{fmtNumero(c.paginas_hoje)}{c.meta_diaria ? ` / ${fmtNumero(c.meta_diaria)}` : ''}</b></div>
                    {pct !== null && <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div className={cx('h-full', pct >= 100 ? 'bg-emerald-500' : pct >= 60 ? 'bg-indigo-500' : 'bg-orange-500')} style={{ width: `${pct}%` }} />
                    </div>}
                  </div>
                )}
                <div className="flex gap-3 text-xs texto-sec">
                  <span className="flex items-center gap-1"><Users className="h-3 w-3" />{c.pessoas}</span>
                  <span className="flex items-center gap-1"><ScanLine className="h-3 w-3" />{c.maquinas}</span>
                  {c.painel_ativo && <span className="text-emerald-600">Painel no ar</span>}
                </div>
              </div>
            );
          }} />
      )}
    </div>
  );
}

// ================================================================ detalhe
interface Resumo { paginas_produzidas: number; paginas_hoje: number; paginas_mes: number; media_diaria: number | null; ultima_producao: string | null; paginas_medidas: number; paginas_a_medir: number; pessoas: number; maquinas: number; custo_mes: number }

export function DetalheProjeto() {
  const { id } = useParams() as { id: string };
  const { pode } = useAuth();
  const nav = useNavigate();
  const toast = useToast();
  async function status(s: string, recarregar: () => void) {
    try { await api.post(`/api/projetos/${id}/status`, { status: s }); toast(`Projeto ${s.toLowerCase()}`); recarregar(); } catch (e) { toast((e as Error).message, 'erro'); }
  }
  const proximos: Record<string, [string, string][]> = {
    Planejado: [['Em andamento', 'Iniciar']], 'Em andamento': [['Pausado', 'Pausar'], ['Concluído', 'Concluir']],
    Pausado: [['Em andamento', 'Retomar'], ['Concluído', 'Concluir']], Concluído: [['Em andamento', 'Reabrir']],
  };
  return (
    <DetalheCadastro recurso="projetos" tabela="projetos" abaInicial="producao"
      titulo={(r) => <span className="flex items-center gap-2">{r.logo ? <img src={String(r.logo)} alt="" className="h-8 max-w-24 object-contain" /> : <MapPin className="h-6 w-6 text-indigo-500" />}{String(r.nome)}</span>}
      codigo={(r) => `${r.codigo} · ${r.cidade}/${r.uf} · ${r.contrato_numero} · ${r.cliente_nome}`}
      status={(r) => <Etiqueta>{String(r.status)}</Etiqueta>}
      ocultarDados={['logo', 'painel_ativo', 'painel_config', 'campos_extras']}
      numeros={(r) => {
        const s = (r.resumo ?? {}) as Resumo;
        const cs = (r.contrato_saldo ?? {}) as { saldo_paginas?: number };
        return [
          { rotulo: 'Hoje', valor: <>{fmtNumero(s.paginas_hoje)}{r.meta_diaria ? <span className="text-xs font-normal texto-sec"> / {fmtNumero(Number(r.meta_diaria))}</span> : null}</> },
          { rotulo: 'No mês', valor: fmtNumero(s.paginas_mes) },
          { rotulo: 'A medir', valor: fmtNumero(s.paginas_a_medir) },
          { rotulo: 'Média por dia', valor: fmtNumero(s.media_diaria) },
          { rotulo: 'Total produzido', valor: <>{fmtNumero(s.paginas_produzidas)}{r.paginas_previstas ? <span className="text-xs font-normal texto-sec"> / {fmtNumero(Number(r.paginas_previstas))}</span> : null}</> },
          ...(pode('projetos', 'editar') ? [{ rotulo: 'Custo do local no mês', valor: fmtMoeda(s.custo_mes) }] : []),
          { rotulo: 'Saldo do contrato', valor: fmtNumero(cs.saldo_paginas) },
        ];
      }}
      acoes={(r, recarregar) => <>
        {pode('producao', 'criar') && ['Planejado', 'Em andamento'].includes(String(r.status)) &&
          <Botao icone={<ScanLine className="h-4 w-4" />} onClick={() => nav(`/producao/lancar?projeto=${id}`)}>Lançar produção</Botao>}
        {pode('projetos', 'editar') && (proximos[String(r.status)] ?? []).map(([s, t]) => (
          <Botao key={s} variante="secundario" onClick={() => status(s, recarregar)}>{t}</Botao>
        ))}
        <Botao variante="fantasma" onClick={() => nav(`/contratos/${r.contrato_id}`)}>Ver contrato</Botao>
      </>}
      abas={[
        { id: 'producao', rotulo: 'Produção', conteudo: () => <ProducaoProjeto id={id} /> },
        { id: 'painel', rotulo: 'Painel do gestor', mostrar: pode('projetos', 'editar'), conteudo: (r) => <ConfigPainel registro={r} /> },
      ]}
      filhos={[
        { recurso: 'projeto_equipe', rotulo: 'Equipe' },
        ...(pode('projetos', 'editar') ? [{ recurso: 'projeto_custos', rotulo: 'Custos do local' }] : []),
        { recurso: 'maquinas', rotulo: 'Máquinas', props: { semNovo: true } },
        { recurso: 'apontamentos', rotulo: 'Lançamentos', props: { semNovo: true } },
      ]} />
  );
}

interface ProducaoProj {
  por_dia: { dia: string; paginas: number; meta: number | null }[];
  maquinas: { codigo: string; modelo: string; paginas: number; pph: number | null }[];
  pessoas: { nome: string; funcao: string | null; paginas: number; dias: number }[];
}

function ProducaoProjeto({ id }: { id: string }) {
  const r = useQuery({ queryKey: ['projeto-producao', id], queryFn: () => api.get<ProducaoProj>(`/api/projetos/${id}/producao`) });
  if (r.error) return <ErroCaixa erro={r.error} />;
  if (!r.data) return <Esqueleto linhas={6} colunas={3} />;
  return (
    <div className="space-y-4">
      <Cartao titulo="Páginas por dia (últimos 30 dias)">
        <Barras unidade="páginas" dados={r.data.por_dia.map((d) => ({ rotulo: d.dia.slice(8, 10), detalhe: fmtData(d.dia.slice(0, 10)), valor: Number(d.paginas), meta: d.meta ?? undefined }))} />
      </Cartao>
      <div className="grid gap-4 lg:grid-cols-2">
        <Cartao titulo="Por máquina" corpo={false}>
          <TabelaSimples cabecalho={['Máquina', 'Páginas', 'Pág./h']} linhas={r.data.maquinas.map((m) => [<span key="m">{m.codigo} <span className="texto-sec">{m.modelo}</span></span>, fmtNumero(m.paginas), fmtNumero(m.pph)])} />
        </Cartao>
        <Cartao titulo="Por pessoa" corpo={false}>
          <TabelaSimples cabecalho={['Pessoa', 'Páginas', 'Dias', 'Média/dia']}
            linhas={r.data.pessoas.map((p) => [<span key="n">{p.nome}{p.funcao && <span className="block text-xs texto-sec">{p.funcao}</span>}</span>, fmtNumero(p.paginas), fmtNumero(p.dias), fmtNumero(p.dias ? Math.round(p.paginas / p.dias) : null)])} />
        </Cartao>
      </div>
    </div>
  );
}

// ================================================================ configuração do painel público
const BLOCOS: [string, string][] = [
  ['hoje', 'Produção de hoje'], ['semana', 'Produção da semana'], ['mes', 'Produção do mês'], ['total', 'Total produzido'],
  ['meta', 'Meta diária'], ['grafico', 'Gráfico dos últimos 30 dias'], ['maquinas', 'Produção por máquina'],
  ['pessoas', 'Pessoas escolhidas (com produção)'], ['saldo', '% do contrato consumido e previsão de término'],
];
interface CfgPainel { titulo?: string; subtitulo?: string; blocos?: Record<string, boolean>; pessoas?: string[] }

function ConfigPainel({ registro: r }: { registro: Registro }) {
  const id = String(r.id);
  const cfg0 = (r.painel_config ?? {}) as CfgPainel;
  const [ativo, setAtivo] = useState(Boolean(r.painel_ativo));
  const [titulo, setTitulo] = useState(cfg0.titulo ?? '');
  const [subtitulo, setSubtitulo] = useState(cfg0.subtitulo ?? '');
  const [blocos, setBlocos] = useState<Record<string, boolean>>({ hoje: true, semana: true, mes: true, total: true, meta: true, grafico: true, maquinas: true, pessoas: true, saldo: false, ...cfg0.blocos });
  const [pessoas, setPessoas] = useState<string[]>(cfg0.pessoas ?? []);
  const [logo, setLogo] = useState<string | null>((r.logo as string) ?? null);
  const [token, setToken] = useState(String(r.painel_token ?? ''));
  const [salvando, setSalvando] = useState(false);
  const [versao, setVersao] = useState(0);
  const toast = useToast();
  const confirmar = useConfirmar();
  const qc = useQueryClient();
  const equipe = useQuery({
    queryKey: ['equipe-painel', id],
    queryFn: () => api.get<{ linhas: { _id: string; nome: string; funcao: string | null; login: string }[] }>(`/api/r/projeto_equipe${qs({ pai: id, tamanho: 200 })}`),
  });
  useEffect(() => { setToken(String(r.painel_token ?? '')); }, [r.painel_token]);
  const link = `${location.origin}/p/${token}`;

  async function salvar(ligar = ativo) {
    setSalvando(true);
    try {
      await api.post(`/api/projetos/${id}/painel`, { ativo: ligar, titulo, subtitulo, blocos, pessoas, logo });
      setAtivo(ligar);
      setVersao((v) => v + 1);
      toast(ligar ? 'Painel salvo e no ar' : 'Painel salvo (fora do ar)');
      qc.invalidateQueries({ queryKey: ['registro', 'projetos', id] });
    } catch (e) { toast((e as Error).message, 'erro'); } finally { setSalvando(false); }
  }
  async function novoLink() {
    if (!(await confirmar({ titulo: 'Gerar novo link?', texto: 'O link atual para de funcionar. Envie o novo link para o gestor e o CEO.' })).ok) return;
    try { const x = await api.post<{ painel_token: string }>(`/api/projetos/${id}/painel/novo-link`, {}); setToken(x.painel_token); toast('Novo link gerado'); }
    catch (e) { toast((e as Error).message, 'erro'); }
  }
  const linhas = equipe.data?.linhas ?? [];

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
      <div className="space-y-4">
        <Cartao titulo="Link secreto">
          <p className="mb-3 text-sm texto-sec">Quem tiver o link vê o painel deste projeto, sem senha e sem poder mudar nada. Envie só para o gestor e o CEO.</p>
          <div className="flex flex-wrap items-center gap-2">
            <Entrada readOnly value={ativo ? link : 'Painel fora do ar'} className="min-w-0 flex-1 font-mono text-xs" onFocus={(e) => e.target.select()} />
            <Botao variante="secundario" disabled={!ativo} icone={<Copy className="h-4 w-4" />}
              onClick={() => navigator.clipboard.writeText(link).then(() => toast('Link copiado'), () => toast('Copie o link manualmente', 'erro'))}>Copiar</Botao>
            <Botao variante="secundario" disabled={!ativo} icone={<ExternalLink className="h-4 w-4" />} onClick={() => window.open(link, '_blank', 'noopener')}>Abrir</Botao>
            <Botao variante="fantasma" icone={<RefreshCw className="h-4 w-4" />} onClick={novoLink}>Novo link</Botao>
          </div>
          <div className="mt-3"><Interruptor ligado={ativo} onChange={(v) => salvar(v)} rotulo={ativo ? 'Painel no ar' : 'Painel fora do ar'} disabled={salvando} /></div>
        </Cartao>
        <Cartao titulo="Aparência">
          <div className="grid gap-3 sm:grid-cols-2">
            <Campo rotulo="Título" ajuda={`Em branco: ${r.nome}`}><Entrada value={titulo} maxLength={120} onChange={(e) => setTitulo(e.target.value)} /></Campo>
            <Campo rotulo="Subtítulo" ajuda={`Em branco: ${r.cidade}/${r.uf}`}><Entrada value={subtitulo} maxLength={160} onChange={(e) => setSubtitulo(e.target.value)} /></Campo>
          </div>
          <div className="mt-3">
            <Campo rotulo="Logo do projeto (ou do cliente)" ajuda="PNG, JPG, SVG ou WebP até 1 MB. A logo da empresa (Configurações) também aparece."><EnviarImagem valor={logo} onChange={setLogo} rotulo="Enviar logo" /></Campo>
          </div>
        </Cartao>
        <Cartao titulo="O que aparece">
          <div className="grid gap-2 sm:grid-cols-2">
            {BLOCOS.map(([k, t]) => <Caixa key={k} rotulo={t} checked={!!blocos[k]} onChange={(e) => setBlocos({ ...blocos, [k]: e.target.checked })} />)}
          </div>
        </Cartao>
        <Cartao titulo="Pessoas no painel">
          {!linhas.length ? <p className="text-sm texto-sec">Cadastre a equipe na aba Equipe.</p> : (
            <div className="grid gap-2 sm:grid-cols-2">
              {linhas.map((p) => (
                <Caixa key={p._id} checked={pessoas.includes(p._id)}
                  onChange={(e) => setPessoas(e.target.checked ? [...pessoas, p._id] : pessoas.filter((x) => x !== p._id))}
                  rotulo={<span>{p.nome}<span className="block text-xs texto-sec">{p.funcao ?? 'Sem função'} · {p.login}</span></span>} />
              ))}
            </div>
          )}
          <p className="mt-2 text-xs texto-sec">Só aparecem nome, função e produção de quem você marcar.</p>
        </Cartao>
        <div className="flex justify-end"><Botao carregando={salvando} onClick={() => salvar()}>Salvar painel</Botao></div>
      </div>
      <Cartao titulo="Prévia">
        {ativo && token ? (
          <div className="h-[36rem] overflow-hidden rounded-lg border border-borda dark:border-slate-800">
            <iframe key={versao} title="Prévia do painel" src={`/p/${token}?previa=1`} className="origin-top-left border-0" style={{ width: '250%', height: '250%', transform: 'scale(0.4)' }} />
          </div>
        )
          : <p className="text-sm texto-sec">Coloque o painel no ar para ver a prévia.</p>}
      </Cartao>
    </div>
  );
}

// resumo de projetos do contrato (usado no detalhe do contrato)
export function ProjetosDoContrato({ contratoId }: { contratoId: string }) {
  const r = useQuery({ queryKey: ['projetos-quadro', 'ct', contratoId], queryFn: () => api.get<CartaoProjeto[]>(`/api/projetos/quadro${qs({ contrato_id: contratoId })}`) });
  const nav = useNavigate();
  if (!r.data) return null;
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {r.data.map((p) => (
        <Indicador key={p.id} rotulo={`${p.cidade}/${p.uf} · ${p.status}`} valor={fmtNumero(p.paginas_produzidas)} detalhe={`${p.nome} · hoje ${fmtNumero(p.paginas_hoje)}`} aoClicar={() => nav(`/projetos/${p.id}`)} />
      ))}
    </div>
  );
}
