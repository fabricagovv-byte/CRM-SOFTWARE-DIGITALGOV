// Telas genéricas de cadastro guiadas pelo esquema do servidor (/api/esquema/:recurso):
// formulário (Parte 0.6), painel de criação/edição, lista com filtros (0.5) e detalhe com abas (0.7).
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, ArchiveRestore, Pencil, Search } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { FormCamposExtras, TABELAS_EXTRAS, VerCamposExtras } from './CamposExtras';
import { api, ErroApi } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtData, fmtDataHora, fmtMoeda, fmtNumero, fmtPct } from '../lib/formato';
import { Anexos, CabecalhoDetalhe, Comentarios, LinhaDoTempo } from './Detalhe';
import { Lista, type AcaoLote, type DefFiltro } from './Lista';
import { SelecaoRef } from './SelecaoRef';
import {
  Abas, AreaTexto, Botao, CabecalhoPagina, Caixa, Campo, cx, Entrada, ErroCaixa, Esqueleto, Etiqueta, Painel, Selecao, useConfirmar, useToast,
} from './ui';

// ---------------------------------------------------------------- tipos do esquema
export type TipoCampo = 'texto' | 'texto_longo' | 'inteiro' | 'numero' | 'moeda' | 'percentual' | 'data' | 'datahora'
  | 'booleano' | 'opcao' | 'ref' | 'email' | 'telefone' | 'cnpj_cpf' | 'cep' | 'uf' | 'json' | 'lista_ids';

export interface CampoEsq {
  nome: string; rotulo: string; tipo: TipoCampo; obrigatorio?: boolean; opcoes?: string[]; ref?: string; grupo?: string;
  monetario?: boolean; somenteLeitura?: boolean; criarApenas?: boolean; ajuda?: string; padrao?: unknown; largura?: 1 | 2 | 3;
  visivelSe?: { campo: string; valores: unknown[] }; oculto?: boolean;
}
export interface Esquema {
  nome: string; modulo: string; singular: string; plural: string; rota?: string; pai?: string;
  campos: CampoEsq[]; filtros: DefFiltro[];
}
export type Registro = Record<string, unknown> & { id?: string };

export function useEsquema(recurso: string) {
  return useQuery({ queryKey: ['esquema', recurso], queryFn: () => api.get<Esquema>(`/api/esquema/${recurso}`), staleTime: 10 * 60_000 });
}

export function useRegistro(recurso: string, id?: string | null) {
  return useQuery({ queryKey: ['registro', recurso, id], enabled: !!id && id !== 'novo', queryFn: () => api.get<Registro>(`/api/r/${recurso}/${id}`) });
}

// ---------------------------------------------------------------- números no formato brasileiro
const NUMERICOS = new Set(['inteiro', 'numero', 'moeda', 'percentual']);
export function lerNumero(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return v;
  const s = String(v).trim().replace(/^R\$\s*/, '').replace('%', '');
  const n = s.includes(',') ? Number(s.replace(/\./g, '').replace(',', '.')) : Number(s);
  return Number.isFinite(n) ? n : NaN;
}
const paraTela = (v: unknown) => (v === null || v === undefined ? '' : String(v).replace('.', ','));

export function mascaraCnpjCpf(v: string) {
  const d = v.replace(/\D/g, '').slice(0, 14);
  if (d.length <= 11) return d.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2');
  return d.replace(/^(\d{2})(\d)/, '$1.$2').replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d)/, '.$1/$2').replace(/(\d{4})(\d)/, '$1-$2');
}
const mascaraCep = (v: string) => v.replace(/\D/g, '').slice(0, 8).replace(/(\d{5})(\d)/, '$1-$2');
const mascaraTelefone = (v: string) => {
  const d = v.replace(/\D/g, '').slice(0, 11);
  return d.length > 10 ? d.replace(/(\d{2})(\d{5})(\d{0,4})/, '($1) $2-$3') : d.replace(/(\d{2})(\d{4})(\d{0,4})/, '($1) $2-$3').replace(/-$/, '');
};

const RETENCOES = ['ISS', 'IR', 'INSS', 'PIS', 'COFINS', 'CSLL'];

/** Valor de um campo formatado para leitura. */
export function valorCampo(c: CampoEsq, r: Registro): ReactNode {
  const v = r[c.nome];
  if (c.tipo === 'ref') return (r[`${c.nome}__rotulo`] as string) || (v ? '…' : '—');
  if (v === null || v === undefined || v === '') return <span className="text-slate-300 dark:text-slate-600">—</span>;
  switch (c.tipo) {
    case 'moeda': return fmtMoeda(v);
    case 'numero': case 'inteiro': return fmtNumero(v);
    case 'percentual': return fmtPct(v);
    case 'data': return fmtData(v);
    case 'datahora': return fmtDataHora(v);
    case 'booleano': return v ? 'Sim' : 'Não';
    case 'cnpj_cpf': return mascaraCnpjCpf(String(v));
    case 'opcao': return c.nome === 'status' || c.nome === 'situacao' ? <Etiqueta>{String(v)}</Etiqueta> : String(v);
    case 'json':
      if (Array.isArray(v)) return v.join(', ') || '—';
      if (typeof v === 'object') return Object.entries(v as object).filter(([, x]) => Number(x)).map(([k, x]) => `${k} ${fmtNumero(x)}%`).join(' · ') || '—';
      return String(v);
    case 'lista_ids': return Array.isArray(v) ? `${v.length} selecionado(s)` : '—';
    case 'texto_longo': return <span className="whitespace-pre-wrap">{String(v)}</span>;
    default: return String(v);
  }
}

// ---------------------------------------------------------------- um campo do formulário
export function EntradaCampo({ campo: c, valor, onChange, erro, preencher, pai, travado, nota }: {
  campo: CampoEsq; valor: unknown; onChange: (v: unknown) => void; erro?: string; travado?: boolean;
  /** observação em destaque (ex.: campo lido pela IA com baixa confiança) */
  nota?: string;
  /** preenche vários campos de uma vez (consulta de CNPJ/CEP) */
  preencher?: (d: Record<string, unknown>) => void;
  /** para refs de filhos (ex.: contatos do cliente escolhido) */
  pai?: string | null;
}) {
  const toast = useToast();
  const [consultando, setConsultando] = useState(false);
  const id = `campo-${c.nome}`;
  const disabled = travado || c.somenteLeitura;

  async function consultar(tipo: 'cnpj' | 'cep') {
    const d = String(valor ?? '').replace(/\D/g, '');
    setConsultando(true);
    try { preencher?.(await api.get(`/api/consulta/${tipo}/${d}`)); toast(tipo === 'cnpj' ? 'Dados do CNPJ preenchidos' : 'Endereço preenchido'); }
    catch (e) { toast((e as Error).message, 'erro'); } finally { setConsultando(false); }
  }

  let el: ReactNode;
  switch (c.tipo) {
    case 'texto_longo':
      el = <AreaTexto id={id} disabled={disabled} erro={!!erro} value={String(valor ?? '')} onChange={(e) => onChange(e.target.value)} />; break;
    case 'booleano':
      el = <div className="flex h-9 items-center"><Caixa id={id} disabled={disabled} checked={!!valor} onChange={(e) => onChange(e.target.checked)} rotulo={valor ? 'Sim' : 'Não'} /></div>; break;
    case 'opcao':
      el = (
        <Selecao id={id} disabled={disabled} erro={!!erro} value={String(valor ?? '')} onChange={(e) => onChange(e.target.value || null)}>
          <option value="">Selecione…</option>
          {c.opcoes?.map((o) => <option key={o} value={o}>{o}</option>)}
        </Selecao>
      ); break;
    case 'uf':
      el = <Entrada id={id} disabled={disabled} erro={!!erro} maxLength={2} value={String(valor ?? '')} onChange={(e) => onChange(e.target.value.toUpperCase())} />; break;
    case 'ref':
      el = <SelecaoRef id={id} recurso={c.ref!} valor={(valor as string) ?? null} onChange={(v) => onChange(v)} disabled={disabled} erro={!!erro} pai={pai} />; break;
    case 'data':
      el = <Entrada id={id} type="date" disabled={disabled} erro={!!erro} value={String(valor ?? '').slice(0, 10)} onChange={(e) => onChange(e.target.value || null)} />; break;
    case 'datahora': {
      const local = valor ? new Date(String(valor)).toLocaleString('sv-SE', { timeZone: 'America/Sao_Paulo' }).slice(0, 16).replace(' ', 'T') : '';
      el = <Entrada id={id} type="datetime-local" disabled={disabled} erro={!!erro} value={local}
        onChange={(e) => onChange(e.target.value ? `${e.target.value}:00-03:00` : null)} />; break;
    }
    case 'inteiro': case 'numero': case 'moeda': case 'percentual':
      el = (
        <div className="relative">
          {c.tipo === 'moeda' && <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm texto-sec">R$</span>}
          <Entrada id={id} inputMode="decimal" disabled={disabled} erro={!!erro} className={cx('num text-right', c.tipo === 'moeda' && 'pl-9', c.tipo === 'percentual' && 'pr-7')}
            value={typeof valor === 'string' ? valor : paraTela(valor)} onChange={(e) => onChange(e.target.value.replace(/[^\d,.-]/g, ''))} />
          {c.tipo === 'percentual' && <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm texto-sec">%</span>}
        </div>
      ); break;
    case 'cnpj_cpf':
      el = (
        <div className="flex gap-2">
          <Entrada id={id} disabled={disabled} erro={!!erro} value={mascaraCnpjCpf(String(valor ?? ''))} onChange={(e) => onChange(e.target.value.replace(/\D/g, ''))} />
          {preencher && String(valor ?? '').replace(/\D/g, '').length === 14 && !disabled && (
            <Botao variante="secundario" carregando={consultando} icone={<Search className="h-4 w-4" />} onClick={() => consultar('cnpj')}>Consultar</Botao>
          )}
        </div>
      ); break;
    case 'cep':
      el = (
        <Entrada id={id} disabled={disabled} erro={!!erro} value={mascaraCep(String(valor ?? ''))}
          onChange={(e) => onChange(e.target.value.replace(/\D/g, ''))}
          onBlur={() => { if (preencher && String(valor ?? '').replace(/\D/g, '').length === 8) consultar('cep'); }} />
      ); break;
    case 'telefone':
      el = <Entrada id={id} type="tel" disabled={disabled} erro={!!erro} value={mascaraTelefone(String(valor ?? ''))} onChange={(e) => onChange(e.target.value)} />; break;
    case 'email':
      el = <Entrada id={id} type="email" disabled={disabled} erro={!!erro} value={String(valor ?? '')} onChange={(e) => onChange(e.target.value)} />; break;
    case 'json':
      if (c.nome === 'retencoes') {
        const obj = (typeof valor === 'string' ? safeJson(valor) : valor ?? {}) as Record<string, unknown>;
        el = (
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            {RETENCOES.map((k) => (
              <label key={k} className="text-xs texto-sec">{k}
                <Entrada disabled={disabled} inputMode="decimal" className="num mt-0.5 text-right" value={paraTela(obj[k])}
                  onChange={(e) => onChange({ ...obj, [k]: lerNumero(e.target.value) ?? 0 })} />
              </label>
            ))}
          </div>
        );
      } else if (c.opcoes) {
        const arr = Array.isArray(valor) ? (valor as string[]) : [];
        el = (
          <div className="flex flex-wrap gap-x-4 gap-y-2 py-1">
            {c.opcoes.map((o) => <Caixa key={o} disabled={disabled} rotulo={o} checked={arr.includes(o)}
              onChange={() => onChange(arr.includes(o) ? arr.filter((x) => x !== o) : [...arr, o])} />)}
          </div>
        );
      } else {
        el = <AreaTexto disabled={disabled} className="font-mono text-xs" value={typeof valor === 'string' ? valor : JSON.stringify(valor ?? {}, null, 2)} onChange={(e) => onChange(e.target.value)} />;
      }
      break;
    case 'lista_ids': {
      const arr = Array.isArray(valor) ? (valor as string[]) : [];
      el = <ListaIds recurso={c.ref!} valor={arr} onChange={onChange} disabled={disabled} />; break;
    }
    default:
      el = <Entrada id={id} disabled={disabled} erro={!!erro} value={String(valor ?? '')} onChange={(e) => onChange(e.target.value)} />;
  }
  return (
    <Campo rotulo={<label htmlFor={id}>{c.rotulo}</label>} obrigatorio={c.obrigatorio && !disabled} erro={erro}
      ajuda={nota ? <span className="font-medium text-amber-700 dark:text-amber-400">{nota}</span> : c.ajuda}
      className={cx(nota && '[&_.campo]:ring-2 [&_.campo]:ring-amber-400', c.largura === 3 || c.tipo === 'texto_longo' || c.tipo === 'json' || c.tipo === 'lista_ids' ? 'sm:col-span-2 lg:col-span-3' : c.largura === 2 ? 'sm:col-span-2' : '')}>
      {el}
    </Campo>
  );
}

function safeJson(s: string) { try { return JSON.parse(s); } catch { return {}; } }

function ListaIds({ recurso, valor, onChange, disabled }: { recurso: string; valor: string[]; onChange: (v: unknown) => void; disabled?: boolean }) {
  const [rotulos, setRotulos] = useState<Record<string, string>>({});
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {valor.map((id) => (
          <span key={id} className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs dark:bg-slate-800">
            {rotulos[id] ?? <IdRotulo recurso={recurso} id={id} />}
            {!disabled && <button type="button" onClick={() => onChange(valor.filter((x) => x !== id))} aria-label="Remover">×</button>}
          </span>
        ))}
      </div>
      {!disabled && <SelecaoRef recurso={recurso} valor={null} placeholder="Adicionar…"
        onChange={(id, rot) => { if (id && !valor.includes(id)) { setRotulos({ ...rotulos, [id]: rot ?? '' }); onChange([...valor, id]); } }} />}
    </div>
  );
}
function IdRotulo({ recurso, id }: { recurso: string; id: string }) {
  const r = useQuery({ queryKey: ['opcao', recurso, id], queryFn: async () => (await api.get<{ rotulo: string }[]>(`/api/opcoes/${recurso}?id=${id}`))[0]?.rotulo ?? '' });
  return <>{r.data ?? '…'}</>;
}

// ---------------------------------------------------------------- formulário agrupado
export function visivel(c: CampoEsq, dados: Registro) {
  if (c.oculto) return false;
  if (!c.visivelSe) return true;
  return c.visivelSe.valores.includes(dados[c.visivelSe.campo] ?? null);
}

/** Campos que apontam para um "pai" escolhido no mesmo formulário (contatos do cliente, empenhos do contrato…). */
const PAI_DE_REF: Record<string, string> = { contatos: 'cliente_id', empenhos: 'contrato_id', projetos: 'contrato_id', medicoes: 'contrato_id', itens_contrato: 'contrato_id' };

export function Formulario({ esquema, dados, mudar, criando, erros = {}, fixos = [], campos, notas = {} }: {
  esquema: Esquema; dados: Registro; mudar: (d: Registro) => void; criando: boolean; erros?: Record<string, string>;
  notas?: Record<string, string>;
  /** campos preenchidos pela tela (não editáveis) */
  fixos?: string[];
  /** só estes campos (na ordem dada) */
  campos?: string[];
}) {
  const lista = (campos ? campos.map((n) => esquema.campos.find((c) => c.nome === n)!).filter(Boolean) : esquema.campos)
    .filter((c) => visivel(c, dados) && !(c.somenteLeitura && criando));
  const grupos = new Map<string, CampoEsq[]>();
  for (const c of lista) { const g = c.grupo ?? ''; grupos.set(g, [...(grupos.get(g) ?? []), c]); }
  const preencher = (d: Record<string, unknown>) => {
    const n = { ...dados };
    for (const [k, v] of Object.entries(d)) if (v != null && v !== '' && esquema.campos.some((c) => c.nome === k)) n[k] = v;
    mudar(n);
  };
  return (
    <div className="space-y-6">
      {[...grupos.entries()].map(([g, cs]) => (
        <fieldset key={g || '_'}>
          {g && grupos.size > 1 && <legend className="mb-3 text-xs font-semibold uppercase tracking-wide texto-sec">{g}</legend>}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {cs.map((c) => (
              <EntradaCampo key={c.nome} campo={c} valor={dados[c.nome]} erro={erros[c.nome]} nota={notas[c.nome]}
                travado={fixos.includes(c.nome) || (!!c.criarApenas && !criando)}
                pai={c.tipo === 'ref' && PAI_DE_REF[c.ref!] ? (dados[PAI_DE_REF[c.ref!]] as string) ?? null : undefined}
                preencher={c.tipo === 'cnpj_cpf' || c.tipo === 'cep' ? preencher : undefined}
                onChange={(v) => mudar({ ...dados, [c.nome]: v })} />
            ))}
          </div>
        </fieldset>
      ))}
      {esquema.campos.some((c) => c.nome === 'campos_extras') && TABELAS_EXTRAS.includes(esquema.nome) && (
        <FormCamposExtras tabela={esquema.nome} valor={dados.campos_extras} onChange={(v) => mudar({ ...dados, campos_extras: v })} />
      )}
    </div>
  );
}

/** Converte os valores da tela para o formato da API e valida obrigatórios. */
export function prepararEnvio(esquema: Esquema, dados: Registro, criando: boolean, original?: Registro) {
  const corpo: Record<string, unknown> = {};
  const erros: Record<string, string> = {};
  for (const c of esquema.campos) {
    if (c.somenteLeitura || (c.criarApenas && !criando)) continue;
    if (!(c.nome in dados)) continue;
    let v = dados[c.nome];
    if (NUMERICOS.has(c.tipo)) {
      const n = lerNumero(v);
      if (Number.isNaN(n)) { erros[c.nome] = 'Número inválido'; continue; }
      if (c.tipo === 'inteiro' && n !== null && !Number.isInteger(n)) { erros[c.nome] = 'Informe um número inteiro'; continue; }
      v = n;
    }
    if (c.tipo === 'json' && typeof v === 'string' && v.trim()) {
      try { v = JSON.parse(v); } catch { erros[c.nome] = 'Formato inválido'; continue; }
    }
    if (typeof v === 'string') v = v.trim();
    if (!criando && original && JSON.stringify(original[c.nome] ?? null) === JSON.stringify(v ?? null)) continue;
    corpo[c.nome] = v === '' ? null : v;
  }
  for (const c of esquema.campos) {
    if (!c.obrigatorio || c.somenteLeitura || c.oculto || (c.criarApenas && !criando) || !visivel(c, dados)) continue;
    const v = criando ? corpo[c.nome] ?? dados[c.nome] : dados[c.nome];
    if (v === undefined || v === null || v === '') erros[c.nome] = 'Preencha este campo';
  }
  return { corpo, erros };
}

function padroes(esquema: Esquema): Registro {
  const d: Registro = {};
  for (const c of esquema.campos) if (c.padrao !== undefined) d[c.nome] = c.padrao;
  return d;
}

// ---------------------------------------------------------------- painel de criação/edição
export function PainelCadastro({ recurso, id, aberto, aoFechar, aoSalvar, inicial, fixos, titulo, campos, largura = 'max-w-3xl' }: {
  recurso: string; id?: string | null; aberto: boolean; aoFechar: () => void; aoSalvar?: (r: Registro) => void;
  inicial?: Registro; fixos?: string[]; titulo?: string; campos?: string[]; largura?: string;
}) {
  const esq = useEsquema(recurso);
  const reg = useRegistro(recurso, aberto ? id : null);
  const qc = useQueryClient();
  const toast = useToast();
  const [dados, setDados] = useState<Registro>({});
  const [erros, setErros] = useState<Record<string, string>>({});
  const [erroGeral, setErroGeral] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const criando = !id;

  useEffect(() => {
    if (!aberto || !esq.data) return;
    setErros({}); setErroGeral(null);
    if (criando) setDados({ ...padroes(esq.data), ...inicial });
    else if (reg.data) setDados({ ...reg.data });
  }, [aberto, esq.data, reg.data, criando]); // eslint-disable-line react-hooks/exhaustive-deps

  async function salvar() {
    if (!esq.data) return;
    const { corpo, erros: e } = prepararEnvio(esq.data, dados, criando, reg.data);
    setErros(e); setErroGeral(null);
    if (Object.keys(e).length) { setErroGeral('Corrija os campos destacados'); return; }
    setSalvando(true);
    try {
      const r = criando ? await api.post<Registro>(`/api/r/${recurso}`, { ...inicial, ...corpo }) : await api.put<Registro>(`/api/r/${recurso}/${id}`, corpo);
      toast(criando ? `${esq.data.singular} cadastrado(a)` : 'Alterações salvas');
      qc.invalidateQueries({ queryKey: ['lista'] });
      qc.invalidateQueries({ queryKey: ['registro', recurso] });
      aoSalvar?.(r);
      aoFechar();
    } catch (err) {
      setErroGeral((err as Error).message);
      if (err instanceof ErroApi && err.campo) setErros({ [err.campo]: err.message });
    } finally { setSalvando(false); }
  }

  const e = esq.data;
  return (
    <Painel aberto={aberto} aoFechar={aoFechar} largura={largura}
      titulo={titulo ?? (e ? (criando ? `Novo(a) ${e.singular.toLowerCase()}` : `Editar ${e.singular.toLowerCase()}`) : '…')}
      subtitulo={!criando ? (reg.data?._rotulo as string) : 'Campos com * são obrigatórios'}
      rodape={<>
        <Botao variante="secundario" onClick={aoFechar}>Cancelar</Botao>
        <Botao carregando={salvando} onClick={salvar} disabled={!e}>{criando ? 'Salvar' : 'Salvar alterações'}</Botao>
      </>}>
      {esq.error ? <ErroCaixa erro={esq.error} /> : !e || (!criando && reg.isLoading) ? <Esqueleto linhas={6} colunas={2} /> : (
        <form onSubmit={(ev) => { ev.preventDefault(); salvar(); }} className="space-y-4">
          {erroGeral && <ErroCaixa erro={new Error(erroGeral)} />}
          <Formulario esquema={e} dados={dados} mudar={setDados} criando={criando} erros={erros} fixos={fixos} campos={campos} />
          <button type="submit" className="hidden" />
        </form>
      )}
    </Painel>
  );
}

// ---------------------------------------------------------------- leitura dos dados (aba "Dados")
export function DadosRegistro({ esquema, registro, ocultar = [] }: { esquema: Esquema; registro: Registro; ocultar?: string[] }) {
  const grupos = new Map<string, CampoEsq[]>();
  for (const c of esquema.campos) {
    if (c.oculto || ocultar.includes(c.nome) || !visivel(c, registro)) continue;
    const g = c.grupo ?? 'Dados'; grupos.set(g, [...(grupos.get(g) ?? []), c]);
  }
  return (
    <div className="space-y-6">
      {[...grupos.entries()].map(([g, cs]) => (
        <section key={g}>
          {grupos.size > 1 && <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide texto-sec">{g}</h3>}
          <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
            {cs.map((c) => (
              <div key={c.nome} className={cx(c.largura === 3 || c.tipo === 'texto_longo' || c.tipo === 'json' ? 'sm:col-span-2 lg:col-span-3' : '')}>
                <dt className="text-xs texto-sec">{c.rotulo}</dt>
                <dd className={cx('text-sm', NUMERICOS.has(c.tipo) && 'num')}>{valorCampo(c, registro)}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
      {TABELAS_EXTRAS.includes(esquema.nome) && !ocultar.includes('campos_extras_ver') && <VerCamposExtras tabela={esquema.nome} valor={registro.campos_extras} />}
    </div>
  );
}

// ---------------------------------------------------------------- página de lista de um cadastro
export function PaginaCadastro({ recurso, titulo, caminho, acoes, celula, ocultas, fixos, filtrosExtras, extras, linkLinha, aoClicarLinha, acoesLote, semNovo, inicialNovo, vazio, antes, atualizar }: {
  recurso: string; titulo?: string; caminho?: { rotulo: string; para?: string }[]; acoes?: ReactNode;
  celula?: Record<string, (v: unknown, l: Record<string, unknown>) => ReactNode>; ocultas?: string[];
  fixos?: Record<string, string>; filtrosExtras?: DefFiltro[]; extras?: ReactNode;
  linkLinha?: (l: Record<string, unknown>) => string | undefined; aoClicarLinha?: (l: Record<string, unknown>) => void;
  acoesLote?: AcaoLote[]; semNovo?: boolean; inicialNovo?: Registro; vazio?: { titulo: string; texto?: string }; antes?: ReactNode; atualizar?: number;
}) {
  const esq = useEsquema(recurso);
  const { pode } = useAuth();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const [editar, setEditar] = useState<string | null | undefined>(params.get('novo') ? null : undefined);
  useEffect(() => { if (params.get('novo')) { setEditar(null); const n = new URLSearchParams(params); n.delete('novo'); setParams(n, { replace: true }); } }, [params]); // eslint-disable-line react-hooks/exhaustive-deps
  const e = esq.data;
  if (esq.error) return <ErroCaixa erro={esq.error} />;
  if (!e) return <Esqueleto linhas={8} colunas={4} />;
  const podeCriar = pode(e.modulo, 'criar') && !semNovo;
  const abrir = (l: Record<string, unknown>) => {
    if (aoClicarLinha) return aoClicarLinha(l);
    const link = linkLinha ? linkLinha(l) : e.rota ? `${e.rota}/${l._id}` : undefined;
    if (link) nav(link); else setEditar(String(l._id));
  };
  return (
    <>
      {titulo !== '' && <CabecalhoPagina titulo={titulo ?? e.plural} caminho={caminho} acoes={acoes} />}
      {antes}
      <Lista id={recurso} endpoint={`/api/r/${recurso}`} filtros={[...e.filtros, ...(filtrosExtras ?? [])]} fixos={fixos}
        aoClicarLinha={abrir} celula={celula} ocultas={ocultas} acoesLote={acoesLote} extras={extras} atualizar={atualizar}
        vazio={vazio ?? { titulo: `Nenhum(a) ${e.singular.toLowerCase()} ainda` }}
        novo={podeCriar ? { rotulo: `Novo(a) ${e.singular.toLowerCase()}`, aoClicar: () => setEditar(null) } : undefined} />
      <PainelCadastro recurso={recurso} id={editar} aberto={editar !== undefined} aoFechar={() => setEditar(undefined)} inicial={inicialNovo}
        aoSalvar={(r) => { if (editar === null && e.rota && r.id) nav(`${e.rota}/${r.id}`); }} />
    </>
  );
}

// ---------------------------------------------------------------- lista de filhos dentro do detalhe
export function SubLista({ recurso, pai, celula, ocultas, semNovo, inicial, aoClicarLinha, extras, linkLinha }: {
  recurso: string; pai: string; celula?: Record<string, (v: unknown, l: Record<string, unknown>) => ReactNode>; ocultas?: string[];
  semNovo?: boolean; inicial?: Registro; aoClicarLinha?: (l: Record<string, unknown>) => void; extras?: ReactNode;
  linkLinha?: (l: Record<string, unknown>) => string | undefined;
}) {
  const esq = useEsquema(recurso);
  const { pode } = useAuth();
  const nav = useNavigate();
  const [editar, setEditar] = useState<string | null | undefined>(undefined);
  const e = esq.data;
  if (!e) return <Esqueleto linhas={4} colunas={3} />;
  const campoPai = e.pai!;
  return (
    <>
      <Lista id={`${recurso}:filho`} local endpoint={`/api/r/${recurso}`} fixos={{ pai }} celula={celula} ocultas={ocultas} extras={extras}
        aoClicarLinha={(l) => {
          if (aoClicarLinha) return aoClicarLinha(l);
          const link = linkLinha?.(l) ?? (e.rota ? `${e.rota}/${l._id}` : undefined);
          if (link) nav(link); else setEditar(String(l._id));
        }}
        vazio={{ titulo: `Nenhum(a) ${e.singular.toLowerCase()}` }}
        novo={pode(e.modulo, 'criar') && !semNovo ? { rotulo: `Adicionar ${e.singular.toLowerCase()}`, aoClicar: () => setEditar(null) } : undefined} />
      <PainelCadastro recurso={recurso} id={editar} aberto={editar !== undefined} aoFechar={() => setEditar(undefined)}
        inicial={{ [campoPai]: pai, ...inicial }} fixos={[campoPai]} />
    </>
  );
}

// ---------------------------------------------------------------- detalhe genérico com abas
export interface AbaDetalhe { id: string; rotulo: ReactNode; conteudo: (r: Registro) => ReactNode; mostrar?: boolean; contador?: number }

export function DetalheCadastro({ recurso, tabela, titulo, codigo, status, numeros, acoes, abas = [], filhos = [], ocultarDados, abaInicial, semEditar, cabecalhoExtra }: {
  recurso: string;
  /** tabela do banco (linha do tempo, anexos, comentários) */
  tabela: string;
  titulo?: (r: Registro) => ReactNode; codigo?: (r: Registro) => ReactNode; status?: (r: Registro) => ReactNode;
  numeros?: (r: Registro) => { rotulo: string; valor: ReactNode }[];
  acoes?: (r: Registro, recarregar: () => void) => ReactNode;
  abas?: AbaDetalhe[];
  filhos?: { recurso: string; rotulo: string; props?: Partial<Parameters<typeof SubLista>[0]> }[];
  ocultarDados?: string[]; abaInicial?: string; semEditar?: boolean | ((r: Registro) => boolean);
  cabecalhoExtra?: (r: Registro) => ReactNode;
}) {
  const { id } = useParams() as { id: string };
  const esq = useEsquema(recurso);
  const reg = useRegistro(recurso, id);
  const { pode } = useAuth();
  const toast = useToast();
  const confirmar = useConfirmar();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const aba = params.get('aba') ?? abaInicial ?? 'dados';
  const [editando, setEditando] = useState(false);
  const recarregar = () => { qc.invalidateQueries({ queryKey: ['registro', recurso, id] }); qc.invalidateQueries({ queryKey: ['linha-do-tempo'] }); };

  const todasAbas = useMemo(() => {
    const base: AbaDetalhe[] = [
      { id: 'dados', rotulo: 'Dados', conteudo: (r) => <DadosRegistro esquema={esq.data!} registro={r} ocultar={ocultarDados} /> },
      ...abas.filter((a) => a.mostrar !== false),
      ...filhos.map((f) => ({ id: f.recurso, rotulo: f.rotulo, conteudo: () => <SubLista recurso={f.recurso} pai={id} {...f.props} /> })),
      { id: 'historico', rotulo: 'Linha do tempo', conteudo: () => <LinhaDoTempo tabela={tabela} id={id} /> },
      { id: 'anexos', rotulo: 'Anexos', conteudo: () => <Anexos tabela={tabela} id={id} /> },
      { id: 'comentarios', rotulo: 'Comentários', conteudo: () => <Comentarios tabela={tabela} id={id} /> },
    ];
    return base;
  }, [abas, filhos, esq.data, id, tabela, ocultarDados]);

  if (esq.error || reg.error) return <ErroCaixa erro={esq.error ?? reg.error} />;
  if (!esq.data || !reg.data) return <Esqueleto linhas={10} colunas={3} />;
  const e = esq.data; const r = reg.data;
  const arquivado = !!r.arquivado;
  const podeEditar = pode(e.modulo, 'editar') && !arquivado && !(typeof semEditar === 'function' ? semEditar(r) : semEditar);

  async function arquivar() {
    const { ok, motivo } = await confirmar({ titulo: arquivado ? `Restaurar ${e.singular.toLowerCase()}?` : `Arquivar ${e.singular.toLowerCase()}?`,
      texto: arquivado ? 'O registro volta para as listas.' : 'O registro sai das listas, mas continua no histórico e pode ser restaurado.',
      confirmar: arquivado ? 'Restaurar' : 'Arquivar', perigo: !arquivado, pedirMotivo: !arquivado });
    if (!ok) return;
    try {
      await api.post(`/api/r/${recurso}/${id}/${arquivado ? 'restaurar' : 'arquivar'}`, { motivo });
      toast(arquivado ? 'Restaurado' : 'Arquivado'); recarregar();
    } catch (err) { toast((err as Error).message, 'erro'); }
  }

  const atual = todasAbas.find((a) => a.id === aba) ?? todasAbas[0];
  return (
    <>
      <CabecalhoPagina titulo="" caminho={[{ rotulo: e.plural, para: e.rota }, { rotulo: String(r.codigo ?? r._rotulo ?? '') }]} />
      <div className="-mt-5">
        <CabecalhoDetalhe
          codigo={codigo ? codigo(r) : (r.codigo as string)}
          titulo={titulo ? titulo(r) : String(r._rotulo ?? '')}
          status={<>{status ? status(r) : r.status ? <Etiqueta>{String(r.status)}</Etiqueta> : null}{arquivado && <Etiqueta cor="cinza">Arquivado</Etiqueta>}</>}
          numeros={numeros?.(r)}
          acoes={<>
            {acoes?.(r, recarregar)}
            {podeEditar && <Botao variante="secundario" icone={<Pencil className="h-4 w-4" />} onClick={() => setEditando(true)}>Editar</Botao>}
            {pode(e.modulo, 'arquivar') && (
              <Botao variante="fantasma" icone={arquivado ? <ArchiveRestore className="h-4 w-4" /> : <Archive className="h-4 w-4" />} onClick={arquivar}
                title={arquivado ? 'Restaurar' : 'Arquivar'}>{arquivado ? 'Restaurar' : ''}</Botao>
            )}
          </>} />
      </div>
      {cabecalhoExtra?.(r)}
      <div className="cartao">
        <div className="px-4 pt-2">
          <Abas abas={todasAbas.map((a) => ({ id: a.id, rotulo: a.rotulo, contador: a.contador }))} ativa={atual.id}
            onChange={(x) => { const n = new URLSearchParams(params); n.set('aba', x); setParams(n, { replace: true }); }} />
        </div>
        <div className="p-4">{atual.conteudo(r)}</div>
      </div>
      <PainelCadastro recurso={recurso} id={id} aberto={editando} aoFechar={() => setEditando(false)} aoSalvar={() => recarregar()} />
    </>
  );
}
