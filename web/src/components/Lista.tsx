// Padrão de LISTA (Parte 0.5): busca, painel de filtros, filtros salvos, colunas configuráveis,
// ordenação, paginação 25/50/100, seleção múltipla com ações em lote, exportar Excel,
// esqueleto ao carregar, estado vazio e cartões no celular.
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Bookmark, Columns3, Download, Filter, Plus, Search, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, qs } from '../lib/api';
import { usePreferencia } from '../lib/auth';
import { fmtData, fmtDataHora, fmtMoeda, fmtNumero, fmtPct } from '../lib/formato';
import { Botao, Caixa, Campo, cx, Entrada, ErroCaixa, Esqueleto, Etiqueta, Painel, Selecao, Vazio } from './ui';
import { RotuloRef, SelecaoRef } from './SelecaoRef';

export interface ColunaApi { chave: string; rotulo: string; tipo: string }
interface RespostaLista { linhas: Record<string, unknown>[]; total: number; pagina: number; tamanho: number; colunas: ColunaApi[] }

export interface DefFiltro {
  chave: string; rotulo: string; tipo: 'selecao' | 'data' | 'texto';
  opcoes?: { valor: string; rotulo: string }[];
  /** cadastro de onde vêm as opções (busca em /api/opcoes) */
  ref?: string;
}

export interface AcaoLote { rotulo: string; icone?: ReactNode; perigo?: boolean; executar: (ids: string[]) => Promise<unknown> }

interface Props {
  /** identificador da lista (preferências de colunas/filtros) */
  id: string;
  endpoint: string;
  filtros?: DefFiltro[];
  /** filtros fixos (não aparecem no painel) */
  fixos?: Record<string, string>;
  linkLinha?: (linha: Record<string, unknown>) => string | undefined;
  aoClicarLinha?: (linha: Record<string, unknown>) => void;
  acoesLote?: AcaoLote[];
  novo?: { rotulo?: string; aoClicar: () => void };
  celula?: Record<string, (valor: unknown, linha: Record<string, unknown>) => ReactNode>;
  vazio?: { titulo: string; texto?: string };
  /** colunas ocultas por padrão */
  ocultas?: string[];
  atualizar?: number;
  /** estado da busca/filtros só na tela (listas dentro de abas de detalhe) */
  local?: boolean;
  /** botões extras na barra */
  extras?: ReactNode;
}

export function formatarCelula(tipo: string, v: unknown): ReactNode {
  if (v === null || v === undefined || v === '') return <span className="text-slate-300 dark:text-slate-600">—</span>;
  switch (tipo) {
    case 'moeda': return fmtMoeda(v);
    case 'numero': return fmtNumero(v);
    case 'percentual': return fmtPct(v);
    case 'data': return fmtData(v);
    case 'datahora': return fmtDataHora(v);
    case 'booleano': return v ? 'Sim' : 'Não';
    case 'status': return <Etiqueta>{String(v)}</Etiqueta>;
    default: return String(v);
  }
}
const alinhaDireita = (tipo: string) => ['moeda', 'numero', 'percentual'].includes(tipo);

export function Lista(p: Props) {
  const nav = useNavigate();
  const [paramsUrl, setParamsUrl] = useSearchParams();
  const [paramsLocal, setParamsLocal] = useState(() => new URLSearchParams());
  const params = p.local ? paramsLocal : paramsUrl;
  const setParams = (n: URLSearchParams, o?: { replace?: boolean }) => (p.local ? setParamsLocal(new URLSearchParams(n)) : setParamsUrl(n, o));
  const [colsOcultas, setColsOcultas] = usePreferencia<string[]>(`lista:${p.id}:ocultas`, p.ocultas ?? []);
  const [salvos, setSalvos] = usePreferencia<{ nome: string; filtros: Record<string, string> }[]>(`lista:${p.id}:filtros`, []);
  const [tamanho, setTamanho] = usePreferencia<number>(`lista:${p.id}:tamanho`, 25);
  const [painelFiltros, setPainelFiltros] = useState(false);
  const [painelColunas, setPainelColunas] = useState(false);
  const [selecionados, setSelecionados] = useState<Set<string>>(new Set());
  const [executando, setExecutando] = useState<string | null>(null);

  // estado da lista vive na URL (cartões do dashboard abrem a lista já filtrada)
  const chavesFiltro = (p.filtros ?? []).map((f) => f.chave);
  const filtrosAtivos = Object.fromEntries(chavesFiltro.map((k) => [k, params.get(k) ?? '']).filter(([, v]) => v));
  const q = params.get('q') ?? '';
  const ordem = params.get('ordem') ?? '';
  const dir = params.get('dir') ?? 'asc';
  const pagina = Number(params.get('pagina') ?? 1);
  const [busca, setBusca] = useState(q);
  useEffect(() => setBusca(q), [q]);
  useEffect(() => {
    const t = setTimeout(() => { if (busca !== q) mudar({ q: busca, pagina: '' }); }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busca]);

  function mudar(novos: Record<string, string>) {
    const n = new URLSearchParams(params);
    for (const [k, v] of Object.entries(novos)) { if (v) n.set(k, v); else n.delete(k); }
    setParams(n, { replace: true });
  }

  const consulta = { ...p.fixos, ...filtrosAtivos, q, ordem, dir, pagina, tamanho };
  const r = useQuery({
    queryKey: ['lista', p.endpoint, consulta, p.atualizar],
    queryFn: () => api.get<RespostaLista>(p.endpoint + qs(consulta)),
    placeholderData: keepPreviousData,
  });
  useEffect(() => setSelecionados(new Set()), [p.endpoint, JSON.stringify(consulta)]); // eslint-disable-line react-hooks/exhaustive-deps

  const colunas = useMemo(() => (r.data?.colunas ?? []).filter((c) => !colsOcultas.includes(c.chave)), [r.data, colsOcultas]);
  const linhas = r.data?.linhas ?? [];
  const total = r.data?.total ?? 0;
  const paginas = Math.max(1, Math.ceil(total / tamanho));
  const ids = linhas.map((l) => String(l._id));
  const todosMarcados = ids.length > 0 && ids.every((i) => selecionados.has(i));

  const exportUrl = p.endpoint + qs({ ...p.fixos, ...filtrosAtivos, q, ordem, dir, formato: 'xlsx', colunas: colunas.map((c) => c.chave).join(',') });

  const clicar = (l: Record<string, unknown>) => {
    if (p.aoClicarLinha) return p.aoClicarLinha(l);
    const link = p.linkLinha?.(l);
    if (link) nav(link);
  };
  const ordenar = (k: string) => mudar({ ordem: k, dir: ordem === k && dir === 'asc' ? 'desc' : 'asc', pagina: '' });
  const qtdFiltros = Object.keys(filtrosAtivos).length;

  return (
    <div className="cartao overflow-hidden">
      {/* barra */}
      <div className="flex flex-wrap items-center gap-2 border-b border-borda p-3 dark:border-slate-800">
        <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Entrada value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar nesta lista" className="h-9 pl-9" aria-label="Buscar" />
        </div>
        {p.filtros && p.filtros.length > 0 && (
          <Botao variante="secundario" tamanho="md" icone={<Filter className="h-4 w-4" />} onClick={() => setPainelFiltros(true)}>
            Filtros{qtdFiltros ? <span className="rounded-full bg-primaria px-1.5 text-xs text-white">{qtdFiltros}</span> : null}
          </Botao>
        )}
        {salvos.length > 0 && (
          <Selecao className="h-9 w-auto max-w-[180px]" value="" aria-label="Filtros salvos"
            onChange={(e) => { const s = salvos.find((x) => x.nome === e.target.value); if (s) setParams(new URLSearchParams(s.filtros), { replace: true }); }}>
            <option value="">Filtros salvos…</option>
            {salvos.map((s) => <option key={s.nome} value={s.nome}>{s.nome}</option>)}
          </Selecao>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {p.extras}
          {selecionados.size > 0 && p.acoesLote?.map((a) => (
            <Botao key={a.rotulo} variante={a.perigo ? 'perigo' : 'secundario'} icone={a.icone} carregando={executando === a.rotulo}
              onClick={async () => {
                setExecutando(a.rotulo);
                try { await a.executar([...selecionados]); setSelecionados(new Set()); r.refetch(); } finally { setExecutando(null); }
              }}>
              {a.rotulo} ({selecionados.size})
            </Botao>
          ))}
          <Botao variante="secundario" icone={<Columns3 className="h-4 w-4" />} onClick={() => setPainelColunas(true)} title="Escolher colunas">
            <span className="hidden sm:inline">Colunas</span>
          </Botao>
          <a href={exportUrl} className="inline-flex h-9 items-center gap-2 rounded-lg border border-borda bg-white px-3 text-sm font-medium hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800">
            <Download className="h-4 w-4" /><span className="hidden sm:inline">Exportar Excel</span>
          </a>
          {p.novo && <Botao icone={<Plus className="h-4 w-4" />} onClick={p.novo.aoClicar}>{p.novo.rotulo ?? 'Novo'}</Botao>}
        </div>
      </div>

      {/* filtros ativos */}
      {qtdFiltros > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-b border-borda px-3 py-2 text-xs dark:border-slate-800">
          {Object.entries(filtrosAtivos).map(([k, val]) => { const v = String(val);
            const f = p.filtros?.find((x) => x.chave === k);
            const rot = f?.ref ? <RotuloRef recurso={f.ref} id={v} /> : f?.opcoes?.find((o) => o.valor === v)?.rotulo ?? (f?.tipo === 'data' ? fmtData(v) : v);
            return (
              <span key={k} className="inline-flex items-center gap-1 rounded-full bg-primaria-suave px-2 py-0.5 text-primaria dark:bg-blue-950 dark:text-blue-300">
                {f?.rotulo}: {rot}
                <button onClick={() => mudar({ [k]: '', pagina: '' })} aria-label={`Remover filtro ${f?.rotulo}`}><X className="h-3 w-3" /></button>
              </span>
            );
          })}
          <button className="texto-sec hover:underline" onClick={() => mudar(Object.fromEntries(chavesFiltro.map((k) => [k, ''])))}>Limpar filtros</button>
        </div>
      )}

      {r.error ? <div className="p-4"><ErroCaixa erro={r.error} /></div>
        : r.isLoading ? <Esqueleto linhas={8} colunas={5} />
        : linhas.length === 0 ? (
          <Vazio titulo={q || qtdFiltros ? 'Nenhum resultado para esta busca' : (p.vazio?.titulo ?? 'Nenhum registro ainda')}
            texto={q || qtdFiltros ? 'Ajuste a busca ou os filtros.' : p.vazio?.texto}
            acao={!q && !qtdFiltros && p.novo ? <Botao icone={<Plus className="h-4 w-4" />} onClick={p.novo.aoClicar}>Cadastrar o primeiro</Botao> : undefined} />
        ) : (
          <>
            {/* tabela (tablet/desktop) */}
            <div className={cx('hidden overflow-x-auto md:block', r.isFetching && 'opacity-70')}>
              <table className="w-full text-[13.5px]">
                <thead>
                  <tr className="border-b border-borda bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-900/60">
                    {p.acoesLote && (
                      <th className="w-10 px-3 py-2.5">
                        <Caixa aria-label="Selecionar todos" checked={todosMarcados}
                          onChange={() => setSelecionados(todosMarcados ? new Set() : new Set(ids))} />
                      </th>
                    )}
                    {colunas.map((c) => (
                      <th key={c.chave} className={cx('whitespace-nowrap px-3 py-2.5', alinhaDireita(c.tipo) && 'text-right')}>
                        <button onClick={() => ordenar(c.chave)} className="inline-flex items-center gap-1 uppercase hover:text-texto dark:hover:text-slate-200">
                          {c.rotulo}
                          {ordem === c.chave && (dir === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />)}
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {linhas.map((l) => {
                    const id = String(l._id);
                    return (
                      <tr key={id} onClick={() => clicar(l)}
                        className={cx('cursor-pointer border-b border-borda last:border-0 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50',
                          selecionados.has(id) && 'bg-primaria-suave/40 dark:bg-blue-950/40')}>
                        {p.acoesLote && (
                          <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                            <Caixa aria-label="Selecionar" checked={selecionados.has(id)} onChange={() => {
                              const n = new Set(selecionados); if (n.has(id)) n.delete(id); else n.add(id); setSelecionados(n);
                            }} />
                          </td>
                        )}
                        {colunas.map((c) => (
                          <td key={c.chave} className={cx('px-3 py-2.5', alinhaDireita(c.tipo) && 'text-right', c.tipo !== 'texto' && 'whitespace-nowrap')}>
                            {p.celula?.[c.chave] ? p.celula[c.chave](l[c.chave], l) : formatarCelula(c.tipo, l[c.chave])}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {/* cartões (celular) */}
            <ul className="divide-y divide-borda md:hidden dark:divide-slate-800">
              {linhas.map((l) => (
                <li key={String(l._id)} onClick={() => clicar(l)} className="cursor-pointer space-y-1 px-4 py-3 active:bg-slate-50">
                  {colunas.slice(0, 5).map((c, i) => (
                    <div key={c.chave} className={cx('flex justify-between gap-3 text-sm', i === 0 && 'font-medium')}>
                      {i > 0 && <span className="texto-sec">{c.rotulo}</span>}
                      <span className={cx(i > 0 && 'text-right')}>{p.celula?.[c.chave] ? p.celula[c.chave](l[c.chave], l) : formatarCelula(c.tipo, l[c.chave])}</span>
                    </div>
                  ))}
                </li>
              ))}
            </ul>
          </>
        )}

      {/* paginação */}
      {total > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-borda px-3 py-2 text-[13px] texto-sec dark:border-slate-800">
          <span className="num">{total.toLocaleString('pt-BR')} registro(s){selecionados.size ? ` · ${selecionados.size} selecionado(s)` : ''}</span>
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-1">Por página
              <Selecao className="h-8 w-auto py-0" value={tamanho} onChange={(e) => { setTamanho(Number(e.target.value)); mudar({ pagina: '' }); }}>
                {[25, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}
              </Selecao>
            </label>
            <Botao variante="secundario" tamanho="sm" disabled={pagina <= 1} onClick={() => mudar({ pagina: String(pagina - 1) })}>Anterior</Botao>
            <span className="num">{pagina} / {paginas}</span>
            <Botao variante="secundario" tamanho="sm" disabled={pagina >= paginas} onClick={() => mudar({ pagina: String(pagina + 1) })}>Próxima</Botao>
          </div>
        </div>
      )}

      <PainelFiltros aberto={painelFiltros} aoFechar={() => setPainelFiltros(false)} filtros={p.filtros ?? []}
        valores={filtrosAtivos} aplicar={(v) => { mudar({ ...Object.fromEntries(chavesFiltro.map((k) => [k, ''])), ...v, pagina: '' }); setPainelFiltros(false); }}
        salvos={salvos} salvar={(nome, f) => setSalvos([...salvos.filter((s) => s.nome !== nome), { nome, filtros: f }])}
        removerSalvo={(nome) => setSalvos(salvos.filter((s) => s.nome !== nome))} />

      <Painel aberto={painelColunas} aoFechar={() => setPainelColunas(false)} titulo="Colunas visíveis" largura="max-w-sm"
        rodape={<Botao onClick={() => setPainelColunas(false)}>Pronto</Botao>}>
        <div className="space-y-2">
          {(r.data?.colunas ?? []).map((c) => (
            <Caixa key={c.chave} rotulo={c.rotulo} checked={!colsOcultas.includes(c.chave)}
              disabled={!colsOcultas.includes(c.chave) && colunas.length === 1}
              onChange={() => setColsOcultas(colsOcultas.includes(c.chave) ? colsOcultas.filter((x) => x !== c.chave) : [...colsOcultas, c.chave])} />
          ))}
          <p className="pt-2 text-xs texto-sec">A escolha fica salva no seu usuário. A exportação para Excel usa as colunas visíveis.</p>
        </div>
      </Painel>
    </div>
  );
}

function PainelFiltros({ aberto, aoFechar, filtros, valores, aplicar, salvos, salvar, removerSalvo }: {
  aberto: boolean; aoFechar: () => void; filtros: DefFiltro[]; valores: Record<string, string>;
  aplicar: (v: Record<string, string>) => void;
  salvos: { nome: string; filtros: Record<string, string> }[];
  salvar: (nome: string, f: Record<string, string>) => void; removerSalvo: (nome: string) => void;
}) {
  const [v, setV] = useState<Record<string, string>>(valores);
  const [nome, setNome] = useState('');
  useEffect(() => { if (aberto) setV(valores); }, [aberto]); // eslint-disable-line react-hooks/exhaustive-deps
  const limpos = Object.fromEntries(Object.entries(v).filter(([, x]) => x));
  return (
    <Painel aberto={aberto} aoFechar={aoFechar} titulo="Filtros" largura="max-w-sm"
      rodape={<>
        <Botao variante="secundario" onClick={() => setV({})}>Limpar</Botao>
        <Botao onClick={() => aplicar(limpos)}>Aplicar filtros</Botao>
      </>}>
      <div className="space-y-4">
        {filtros.map((f) => (
          <Campo key={f.chave} rotulo={f.rotulo}>
            {f.ref ? (
              <SelecaoRef recurso={f.ref} valor={v[f.chave] ?? ''} onChange={(x) => setV({ ...v, [f.chave]: x ?? '' })} />
            ) : f.tipo === 'selecao' ? (
              <Selecao value={v[f.chave] ?? ''} onChange={(e) => setV({ ...v, [f.chave]: e.target.value })}>
                <option value="">Todos</option>
                {f.opcoes?.map((o) => <option key={o.valor} value={o.valor}>{o.rotulo}</option>)}
              </Selecao>
            ) : (
              <Entrada type={f.tipo === 'data' ? 'date' : 'text'} value={v[f.chave] ?? ''} onChange={(e) => setV({ ...v, [f.chave]: e.target.value })} />
            )}
          </Campo>
        ))}
        <div className="border-t border-borda pt-4 dark:border-slate-800">
          <p className="rotulo flex items-center gap-1.5"><Bookmark className="h-4 w-4" /> Salvar estes filtros</p>
          <div className="flex gap-2">
            <Entrada value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Nome (ex.: Bloqueados)" />
            <Botao variante="secundario" disabled={!nome.trim() || !Object.keys(limpos).length} onClick={() => { salvar(nome.trim(), limpos); setNome(''); }}>Salvar</Botao>
          </div>
          {salvos.length > 0 && (
            <ul className="mt-3 space-y-1">
              {salvos.map((s) => (
                <li key={s.nome} className="flex items-center justify-between rounded px-2 py-1 text-sm hover:bg-slate-50 dark:hover:bg-slate-800">
                  <button className="text-left hover:text-primaria" onClick={() => aplicar(s.filtros)}>{s.nome}</button>
                  <button onClick={() => removerSalvo(s.nome)} aria-label={`Remover ${s.nome}`} className="texto-sec hover:text-red-600"><Trash2 className="h-4 w-4" /></button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Painel>
  );
}
