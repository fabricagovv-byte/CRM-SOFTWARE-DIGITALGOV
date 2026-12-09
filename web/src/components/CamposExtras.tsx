// Campos extras definidos pelo ADM (Configurações › Campos extras) nos formulários e detalhes de contratos e projetos.
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { fmtData, fmtMoeda, fmtNumero } from '../lib/formato';
import { AreaTexto, Campo, Entrada, Interruptor, Selecao } from './ui';

export interface DefExtra { chave: string; rotulo: string; tipo: string; opcoes: string[] | null; obrigatorio: boolean; ajuda: string | null }
type Valores = Record<string, unknown>;

export const TABELAS_EXTRAS = ['contratos', 'projetos'];
export const useCamposExtras = (tabela: string) => useQuery({
  queryKey: ['campos-extras', tabela], enabled: TABELAS_EXTRAS.includes(tabela), staleTime: 60_000,
  queryFn: () => api.get<DefExtra[]>(`/api/campos-extras/${tabela}`),
});

const comoObjeto = (v: unknown): Valores => {
  if (typeof v === 'string') { try { return JSON.parse(v) as Valores; } catch { return {}; } }
  return v && typeof v === 'object' ? (v as Valores) : {};
};

export function FormCamposExtras({ tabela, valor, onChange }: { tabela: string; valor: unknown; onChange: (v: Valores) => void }) {
  const defs = useCamposExtras(tabela).data ?? [];
  if (!defs.length) return null;
  const v = comoObjeto(valor);
  const set = (k: string, x: unknown) => onChange({ ...v, [k]: x });
  return (
    <fieldset>
      <legend className="mb-3 text-xs font-semibold uppercase tracking-wide texto-sec">Campos personalizados</legend>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {defs.map((d) => {
          const x = v[d.chave];
          const largo = d.tipo === 'texto_longo';
          return (
            <Campo key={d.chave} rotulo={d.rotulo} obrigatorio={d.obrigatorio} ajuda={d.ajuda ?? undefined} className={largo ? 'sm:col-span-2 lg:col-span-3' : undefined}>
              {d.tipo === 'sim_nao' ? <Interruptor ligado={x === true} onChange={(b) => set(d.chave, b)} rotulo={x === true ? 'Sim' : 'Não'} />
                : d.tipo === 'texto_longo' ? <AreaTexto rows={3} value={String(x ?? '')} onChange={(e) => set(d.chave, e.target.value)} />
                : d.tipo === 'lista' ? (
                  <Selecao value={String(x ?? '')} onChange={(e) => set(d.chave, e.target.value || null)}>
                    <option value="">Selecione…</option>
                    {(d.opcoes ?? []).map((o) => <option key={o}>{o}</option>)}
                  </Selecao>
                ) : (
                  <Entrada type={d.tipo === 'data' ? 'date' : 'text'} inputMode={d.tipo === 'numero' || d.tipo === 'moeda' ? 'decimal' : undefined}
                    placeholder={d.tipo === 'moeda' ? 'R$ 0,00' : undefined} value={String(x ?? '')} onChange={(e) => set(d.chave, e.target.value)} />
                )}
            </Campo>
          );
        })}
      </div>
    </fieldset>
  );
}

export function VerCamposExtras({ tabela, valor }: { tabela: string; valor: unknown }) {
  const defs = useCamposExtras(tabela).data ?? [];
  if (!defs.length) return null;
  const v = comoObjeto(valor);
  const mostrar = (d: DefExtra) => {
    const x = v[d.chave];
    if (x === undefined || x === null || x === '') return '—';
    if (d.tipo === 'moeda') return fmtMoeda(x);
    if (d.tipo === 'numero') return fmtNumero(x);
    if (d.tipo === 'data') return fmtData(x);
    if (d.tipo === 'sim_nao') return x === true ? 'Sim' : 'Não';
    return String(x);
  };
  return (
    <section>
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide texto-sec">Campos personalizados</h3>
      <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
        {defs.map((d) => (
          <div key={d.chave} className={d.tipo === 'texto_longo' ? 'sm:col-span-2 lg:col-span-3' : undefined}>
            <dt className="text-xs texto-sec">{d.rotulo}</dt>
            <dd className="whitespace-pre-wrap text-sm">{mostrar(d)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
