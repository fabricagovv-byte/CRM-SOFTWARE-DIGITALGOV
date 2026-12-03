// Matriz perfil × módulo × ação e limites de aprovação (Módulo 16), editáveis pelo ADM.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock } from 'lucide-react';
import { Fragment, useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { fmtMoeda } from '../../lib/formato';
import { Botao, Cartao, cx, Entrada, ErroCaixa, Esqueleto, Selecao, useToast } from '../../components/ui';

interface Linha {
  id: string; perfil: 'ADM' | 'GERENTE' | 'SUPORTE'; modulo: string; nome: string; grupo: string; somente_adm: boolean;
  ver: boolean; criar: boolean; editar: boolean; arquivar: boolean; aprovar: boolean; escopo: 'todos' | 'equipe' | 'proprios';
}
const ACOES = ['ver', 'criar', 'editar', 'arquivar', 'aprovar'] as const;
const PERFIS_EDITAVEIS = ['GERENTE', 'SUPORTE'] as const;
const ESCOPOS = { todos: 'Todos', equipe: 'Da equipe', proprios: 'Só os seus' };

export function Permissoes() {
  const qc = useQueryClient();
  const toast = useToast();
  const r = useQuery({ queryKey: ['permissoes'], queryFn: () => api.get<Linha[]>('/api/permissoes') });
  if (r.error) return <ErroCaixa erro={r.error} />;
  if (r.isLoading || !r.data) return <Esqueleto linhas={10} colunas={6} />;

  const modulos = [...new Map(r.data.map((l) => [l.modulo, l])).values()];
  const linha = (perfil: string, modulo: string) => r.data!.find((l) => l.perfil === perfil && l.modulo === modulo)!;

  async function salvar(l: Linha, mudanca: Partial<Linha>) {
    const novo = { ...l, ...mudanca };
    if (mudanca.ver === false) Object.assign(novo, { criar: false, editar: false, arquivar: false, aprovar: false });
    if (ACOES.slice(1).some((a) => mudanca[a])) novo.ver = true;
    qc.setQueryData<Linha[]>(['permissoes'], (d) => d?.map((x) => (x.id === l.id ? novo : x)));
    try {
      const salvo = await api.put<Linha>(`/api/permissoes/${l.id}`, { ver: novo.ver, criar: novo.criar, editar: novo.editar, arquivar: novo.arquivar, aprovar: novo.aprovar, escopo: novo.escopo });
      qc.setQueryData<Linha[]>(['permissoes'], (d) => d?.map((x) => (x.id === l.id ? { ...x, ...salvo } : x)));
      qc.invalidateQueries({ queryKey: ['me'] });
      toast(`Permissão de ${l.perfil === 'GERENTE' ? 'Gerente' : 'Suporte'} em “${l.nome}” atualizada`);
    } catch (e) {
      toast((e as Error).message, 'erro');
      r.refetch();
    }
  }

  let grupoAnterior = '';
  return (
    <Cartao corpo={false} titulo="Permissões por perfil"
      acoes={<span className="text-xs texto-sec">Alterações valem na hora e ficam na auditoria. O ADM tem acesso total.</span>}>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-borda bg-slate-50 text-xs uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-900/60">
              <th rowSpan={2} className="px-4 py-2 text-left">Módulo</th>
              <th rowSpan={2} className="border-l border-borda px-3 py-2 dark:border-slate-800">ADM</th>
              {PERFIS_EDITAVEIS.map((p) => <th key={p} colSpan={6} className="border-l border-borda px-3 py-2 dark:border-slate-800">{p === 'GERENTE' ? 'Gerente' : 'Suporte'}</th>)}
            </tr>
            <tr className="border-b border-borda bg-slate-50 text-[11px] text-slate-500 dark:border-slate-800 dark:bg-slate-900/60">
              {PERFIS_EDITAVEIS.map((p) => (
                <Fragment key={p}>
                  {ACOES.map((a, i) => <th key={a} className={cx('px-2 py-1.5 font-medium capitalize', i === 0 && 'border-l border-borda dark:border-slate-800')}>{a}</th>)}
                  <th className="px-2 py-1.5 font-medium">Escopo</th>
                </Fragment>
              ))}
            </tr>
          </thead>
          <tbody>
            {modulos.map((m) => {
              const cabecalho = m.grupo !== grupoAnterior; grupoAnterior = m.grupo;
              return (
                <Fragment key={m.modulo}>
                  {cabecalho && <tr><td colSpan={14} className="bg-slate-50/60 px-4 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:bg-slate-900/30">{m.grupo}</td></tr>}
                  <tr className="border-b border-borda last:border-0 dark:border-slate-800">
                    <td className="whitespace-nowrap px-4 py-2 font-medium">{m.nome}</td>
                    <td className="border-l border-borda px-3 py-2 text-center text-xs text-emerald-700 dark:border-slate-800 dark:text-emerald-400">Total</td>
                    {PERFIS_EDITAVEIS.map((p) => {
                      const l = linha(p, m.modulo);
                      if (m.somente_adm) return (
                        <td key={p} colSpan={6} className="border-l border-borda px-3 py-2 text-center text-xs texto-sec dark:border-slate-800">
                          <Lock className="mr-1 inline h-3 w-3" />Exclusivo do ADM
                        </td>
                      );
                      return (
                        <Fragment key={p}>
                          {ACOES.map((a, i) => (
                            <td key={a} className={cx('px-2 py-2 text-center', i === 0 && 'border-l border-borda dark:border-slate-800')}>
                              <input type="checkbox" className="h-4 w-4 accent-[#1E40AF]" checked={l[a]} aria-label={`${p} ${a} ${m.nome}`}
                                onChange={(e) => salvar(l, { [a]: e.target.checked })} />
                            </td>
                          ))}
                          <td className="px-2 py-1.5">
                            <Selecao className="h-8 w-[124px] py-0 pr-7 text-xs" value={l.escopo} disabled={!l.ver} aria-label={`Escopo ${p} ${m.nome}`}
                              onChange={(e) => salvar(l, { escopo: e.target.value as Linha['escopo'] })}>
                              {Object.entries(ESCOPOS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                            </Selecao>
                          </td>
                        </Fragment>
                      );
                    })}
                  </tr>
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="border-t border-borda px-4 py-3 text-xs texto-sec dark:border-slate-800">
        Independentemente da matriz, o perfil Suporte nunca vê valores em R$ e os módulos de caixa, bancos, DRE e contas a pagar ficam restritos ao ADM.
        As regras são aplicadas no banco de dados (não só na tela).
      </p>
    </Cartao>
  );
}

interface Limite { id: string; perfil: 'ADM' | 'GERENTE' | 'SUPORTE'; tipo: string; valor_limite: number | null; descricao: string; unidade: 'percentual' | 'reais' }

function CampoLimite({ l, aoSalvar }: { l: Limite; aoSalvar: (v: number | null) => Promise<void> }) {
  const [semLimite, setSemLimite] = useState(l.valor_limite === null);
  const [v, setV] = useState(l.valor_limite?.toString() ?? '');
  const [salvando, setSalvando] = useState(false);
  useEffect(() => { setSemLimite(l.valor_limite === null); setV(l.valor_limite?.toString() ?? ''); }, [l.valor_limite]);
  const alterado = semLimite !== (l.valor_limite === null) || (!semLimite && Number(v) !== l.valor_limite);
  const invalido = !semLimite && (v === '' || Number(v) < 0 || (l.unidade === 'percentual' && Number(v) > 100));
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="relative w-36">
        {l.unidade === 'reais' && <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm texto-sec">R$</span>}
        <Entrada type="number" min={0} step={l.unidade === 'reais' ? 100 : 1} disabled={semLimite} value={semLimite ? '' : v}
          onChange={(e) => setV(e.target.value)} className={cx(l.unidade === 'reais' && 'pl-9', 'pr-8 text-right')} erro={invalido} />
        {l.unidade === 'percentual' && <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm texto-sec">%</span>}
      </div>
      <label className="flex items-center gap-1 text-xs"><input type="checkbox" className="accent-[#1E40AF]" checked={semLimite} onChange={(e) => setSemLimite(e.target.checked)} /> sem limite</label>
      {alterado && <Botao tamanho="sm" disabled={invalido} carregando={salvando}
        onClick={async () => { setSalvando(true); await aoSalvar(semLimite ? null : Number(v)); setSalvando(false); }}>Salvar</Botao>}
    </div>
  );
}

export function Limites() {
  const qc = useQueryClient();
  const toast = useToast();
  const r = useQuery({ queryKey: ['limites'], queryFn: () => api.get<Limite[]>('/api/limites') });
  if (r.error) return <ErroCaixa erro={r.error} />;
  if (r.isLoading || !r.data) return <Esqueleto linhas={4} colunas={4} />;
  const tipos = [...new Map(r.data.map((l) => [l.tipo, l])).values()];
  const salvar = (l: Limite) => async (v: number | null) => {
    try { await api.put(`/api/limites/${l.id}`, { valor_limite: v }); toast('Limite atualizado'); qc.invalidateQueries({ queryKey: ['limites'] }); }
    catch (e) { toast((e as Error).message, 'erro'); }
  };
  return (
    <Cartao corpo={false} titulo="Limites de aprovação" acoes={<span className="text-xs texto-sec">Acima do limite, a aprovação sobe para o ADM. Zero = não aprova.</span>}>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="border-b border-borda bg-slate-50 text-left text-xs uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-900/60">
            <th className="px-4 py-2">O que é aprovado</th><th className="px-4 py-2">ADM</th><th className="px-4 py-2">Gerente</th><th className="px-4 py-2">Suporte</th>
          </tr></thead>
          <tbody>
            {tipos.map((t) => (
              <tr key={t.tipo} className="border-b border-borda last:border-0 dark:border-slate-800">
                <td className="px-4 py-3 font-medium">{t.descricao}<span className="block text-xs font-normal texto-sec">{t.unidade === 'reais' ? 'em R$' : 'em %'}</span></td>
                <td className="px-4 py-3 text-xs text-emerald-700 dark:text-emerald-400">Sem limite</td>
                {(['GERENTE', 'SUPORTE'] as const).map((p) => {
                  const l = r.data!.find((x) => x.tipo === t.tipo && x.perfil === p)!;
                  return <td key={p} className="px-4 py-3"><CampoLimite l={l} aoSalvar={salvar(l)} /></td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="border-t border-borda px-4 py-3 text-xs texto-sec dark:border-slate-800">
        Exemplo: com limite de medição de {fmtMoeda(r.data.find((x) => x.perfil === 'GERENTE' && x.tipo === 'medicao')?.valor_limite ?? 0)} para o Gerente,
        medições acima desse valor exigem aprovação do ADM (aplicado a partir da etapa de Medições).
      </p>
    </Cartao>
  );
}
