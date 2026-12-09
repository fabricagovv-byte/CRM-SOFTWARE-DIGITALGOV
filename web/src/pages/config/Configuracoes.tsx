// Configurações (Módulo 16): dados da empresa, segurança, LGPD, avisos, simulador, integrações,
// numeração dos códigos e feriados. Somente ADM (garantido no banco).
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { PaginaCadastro } from '../../components/Cadastro';
import { EnviarImagem } from '../../components/Imagem';
import { api } from '../../lib/api';
import { fmtDataHora } from '../../lib/formato';
import { Lista } from '../../components/Lista';
import {
  AreaTexto, Botao, CabecalhoPagina, Campo, Cartao, cx, Entrada, ErroCaixa, Esqueleto, Interruptor, Painel, Selecao,
  useConfirmar, useToast,
} from '../../components/ui';

interface Config {
  chave: string; grupo: string; rotulo: string; descricao: string | null; tipo: string; opcoes: string[] | null;
  valor: unknown; sensivel: boolean; preenchido: boolean; atualizado_em: string;
}

const GRUPOS = ['Empresa', 'Documentos', 'Segurança', 'LGPD', 'Avisos', 'Simulador', 'Integrações'];
const SECOES = [...GRUPOS.map((g) => ({ id: g.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''), rotulo: g })),
  { id: 'campos', rotulo: 'Campos extras (contratos e projetos)' }, { id: 'numeracao', rotulo: 'Numeração dos códigos' }, { id: 'feriados', rotulo: 'Feriados' }];

const paraTexto = (c: Config) => {
  if (c.tipo === 'lista_numeros') return Array.isArray(c.valor) ? (c.valor as number[]).join(', ') : '';
  if (c.valor === null || c.valor === undefined) return '';
  return String(c.valor);
};

export function Configuracoes() {
  const { secao = 'empresa' } = useParams();
  const nav = useNavigate();
  const atual = SECOES.find((s) => s.id === secao) ?? SECOES[0];
  return (
    <>
      <CabecalhoPagina titulo="Configurações" caminho={[{ rotulo: 'Administração' }, { rotulo: 'Configurações' }, { rotulo: atual.rotulo }]} />
      <div className="grid gap-4 lg:grid-cols-[220px,1fr]">
        <nav className="cartao h-fit p-2">
          <Selecao className="lg:hidden" value={atual.id} onChange={(e) => nav(`/configuracoes/${e.target.value}`)}>
            {SECOES.map((s) => <option key={s.id} value={s.id}>{s.rotulo}</option>)}
          </Selecao>
          <ul className="hidden lg:block">
            {SECOES.map((s) => (
              <li key={s.id}>
                <button onClick={() => nav(`/configuracoes/${s.id}`)} className={cx('w-full rounded-md px-3 py-2 text-left text-sm',
                  s.id === atual.id ? 'bg-primaria-suave font-medium text-primaria dark:bg-blue-950 dark:text-blue-300' : 'hover:bg-slate-50 dark:hover:bg-slate-800')}>
                  {s.rotulo}
                </button>
              </li>
            ))}
          </ul>
        </nav>
        <div className="min-w-0">
          {atual.id === 'campos' ? (
            <div className="space-y-3">
              <p className="cartao p-4 text-sm texto-sec">Crie campos próprios da sua empresa para os contratos e projetos (ex.: número do processo, gestor do órgão, tipo de acervo). Eles aparecem no formulário e no detalhe, e entram na validação quando forem obrigatórios.</p>
              <PaginaCadastro recurso="campos_extras" titulo="" />
            </div>
          ) : atual.id === 'numeracao' ? <Numeracao /> : atual.id === 'feriados' ? <Feriados /> : <GrupoConfig grupo={atual.rotulo} />}
        </div>
      </div>
    </>
  );
}

function GrupoConfig({ grupo }: { grupo: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const r = useQuery({ queryKey: ['configuracoes'], queryFn: () => api.get<Config[]>('/api/configuracoes') });
  const itens = useMemo(() => (r.data ?? []).filter((c) => c.grupo === grupo), [r.data, grupo]);
  const [valores, setValores] = useState<Record<string, string | boolean>>({});
  const [salvando, setSalvando] = useState(false);
  useEffect(() => { setValores(Object.fromEntries(itens.map((c) => [c.chave, c.tipo === 'booleano' ? Boolean(c.valor) : paraTexto(c)]))); }, [itens]);
  const alterados = itens.filter((c) => valores[c.chave] !== undefined && valores[c.chave] !== (c.tipo === 'booleano' ? Boolean(c.valor) : paraTexto(c)));

  async function salvar() {
    setSalvando(true);
    try {
      for (const c of alterados) await api.put(`/api/configuracoes/${encodeURIComponent(c.chave)}`, { valor: valores[c.chave] });
      toast(`${alterados.length} configuração(ões) salva(s)`);
      qc.invalidateQueries({ queryKey: ['configuracoes'] });
      qc.invalidateQueries({ queryKey: ['me'] });
    } catch (e) { toast((e as Error).message, 'erro'); } finally { setSalvando(false); }
  }

  if (r.error) return <ErroCaixa erro={r.error} />;
  if (r.isLoading) return <Esqueleto linhas={6} colunas={2} />;
  return (
    <Cartao titulo={grupo} acoes={
      <>
        {alterados.length > 0 && <Botao variante="secundario" onClick={() => setValores(Object.fromEntries(itens.map((c) => [c.chave, c.tipo === 'booleano' ? Boolean(c.valor) : paraTexto(c)])))}>Desfazer</Botao>}
        <Botao disabled={!alterados.length} carregando={salvando} onClick={salvar}>Salvar{alterados.length ? ` (${alterados.length})` : ''}</Botao>
      </>}>
      {grupo === 'Integrações' && (
        <p className="mb-4 rounded-lg bg-slate-50 p-3 text-sm texto-sec dark:bg-slate-800">
          Credenciais ficam guardadas no banco, visíveis apenas ao ADM e mascaradas na auditoria. Cada integração é ativada na etapa do módulo correspondente
          (NFS-e e boleto/Pix na etapa 8–9, e-mail e WhatsApp com Avisos, IA/OCR com Contratos e Licitações).
        </p>
      )}
      <div className="grid gap-x-6 gap-y-5 md:grid-cols-2">
        {itens.map((c) => {
          const v = valores[c.chave];
          const largo = c.tipo === 'texto_longo' || c.tipo === 'imagem';
          return (
            <Campo key={c.chave} rotulo={c.rotulo} className={largo ? 'md:col-span-2' : undefined}
              ajuda={c.descricao ?? (c.tipo === 'lista_numeros' ? 'Números separados por vírgula' : c.sensivel ? (c.preenchido ? 'Preenchido. Digite para substituir.' : 'Não preenchido') : undefined)}>
              {c.tipo === 'imagem' ? <EnviarImagem valor={String(v ?? '') || null} onChange={(x) => setValores({ ...valores, [c.chave]: x ?? '' })} maxBytes={2_000_000} largo={c.chave.startsWith('documentos.')} alturaPrevia={c.chave.startsWith('documentos.') ? 'h-24' : 'h-16'} />
                : c.tipo === 'booleano' ? <Interruptor ligado={Boolean(v)} onChange={(x) => setValores({ ...valores, [c.chave]: x })} />
                : c.tipo === 'texto_longo' ? <AreaTexto rows={5} value={String(v ?? '')} onChange={(e) => setValores({ ...valores, [c.chave]: e.target.value })} />
                : c.tipo === 'opcao' ? (
                  <Selecao value={String(v ?? '')} onChange={(e) => setValores({ ...valores, [c.chave]: e.target.value })}>
                    {c.opcoes?.map((o) => <option key={o}>{o}</option>)}
                  </Selecao>
                ) : (
                  <div className="relative">
                    {c.tipo === 'moeda' && <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm texto-sec">R$</span>}
                    <Entrada value={String(v ?? '')} type={c.tipo === 'segredo' ? 'password' : c.tipo === 'email' ? 'email' : 'text'}
                      inputMode={['numero', 'percentual', 'moeda'].includes(c.tipo) ? 'decimal' : undefined}
                      autoComplete={c.tipo === 'segredo' ? 'new-password' : 'off'}
                      className={cx(c.tipo === 'moeda' && 'pl-9', c.tipo === 'percentual' && 'pr-8')}
                      onFocus={(e) => { if (c.tipo === 'segredo' && e.target.value === '••••••') setValores({ ...valores, [c.chave]: '' }); }}
                      onChange={(e) => setValores({ ...valores, [c.chave]: e.target.value })} />
                    {c.tipo === 'percentual' && <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm texto-sec">%</span>}
                  </div>
                )}
            </Campo>
          );
        })}
      </div>
      {itens[0] && <p className="mt-5 text-xs texto-sec">Última alteração neste grupo: {fmtDataHora(itens.map((i) => i.atualizado_em).sort().at(-1))}</p>}
    </Cartao>
  );
}

interface Num { tipo: string; descricao: string; prefixo: string; por_ano: boolean; digitos: number; exemplo: string }

function Numeracao() {
  const qc = useQueryClient();
  const toast = useToast();
  const r = useQuery({ queryKey: ['numeracao'], queryFn: () => api.get<Num[]>('/api/numeracao') });
  const [edit, setEdit] = useState<Record<string, { prefixo: string; digitos: number }>>({});
  if (r.error) return <ErroCaixa erro={r.error} />;
  if (r.isLoading || !r.data) return <Esqueleto />;
  return (
    <Cartao titulo="Numeração dos códigos" corpo={false}>
      <table className="w-full text-sm">
        <thead><tr className="border-b border-borda bg-slate-50 text-left text-xs uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-900/60">
          <th className="px-4 py-2">Cadastro</th><th className="px-4 py-2">Prefixo</th><th className="px-4 py-2">Dígitos</th><th className="px-4 py-2">Reinicia por ano</th><th className="px-4 py-2">Exemplo</th><th />
        </tr></thead>
        <tbody>
          {r.data.map((n) => {
            const e = edit[n.tipo] ?? { prefixo: n.prefixo, digitos: n.digitos };
            const mudou = e.prefixo !== n.prefixo || e.digitos !== n.digitos;
            return (
              <tr key={n.tipo} className="border-b border-borda last:border-0 dark:border-slate-800">
                <td className="px-4 py-2 font-medium">{n.descricao}</td>
                <td className="px-4 py-2"><Entrada className="h-8 w-24 uppercase" maxLength={6} value={e.prefixo} onChange={(x) => setEdit({ ...edit, [n.tipo]: { ...e, prefixo: x.target.value.toUpperCase() } })} /></td>
                <td className="px-4 py-2"><Entrada className="h-8 w-20" type="number" min={2} max={8} value={e.digitos} onChange={(x) => setEdit({ ...edit, [n.tipo]: { ...e, digitos: Number(x.target.value) } })} /></td>
                <td className="px-4 py-2">{n.por_ano ? 'Sim' : 'Não'}</td>
                <td className="px-4 py-2 font-mono text-xs">{n.exemplo}</td>
                <td className="px-4 py-2 text-right">{mudou && <Botao tamanho="sm" onClick={async () => {
                  try { await api.put(`/api/numeracao/${n.tipo}`, e); toast('Numeração atualizada'); setEdit({ ...edit, [n.tipo]: undefined! }); qc.invalidateQueries({ queryKey: ['numeracao'] }); }
                  catch (er) { toast((er as Error).message, 'erro'); }
                }}>Salvar</Botao>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="border-t border-borda px-4 py-3 text-xs texto-sec dark:border-slate-800">Os códigos já emitidos não mudam. A sequência continua de onde parou.</p>
    </Cartao>
  );
}

interface Feriado { _id: string; data: string; descricao: string; abrangencia: string; uf: string | null; cidade: string | null }

function Feriados() {
  const toast = useToast();
  const confirmar = useConfirmar();
  const [form, setForm] = useState<Partial<Feriado> | null>(null);
  const [atualizar, setAtualizar] = useState(0);
  const [salvando, setSalvando] = useState(false);
  const ano = new Date().getFullYear();

  async function salvar() {
    if (!form) return;
    setSalvando(true);
    try {
      const corpo = { data: form.data, descricao: form.descricao, abrangencia: form.abrangencia ?? 'Nacional', uf: form.uf || null, cidade: form.cidade || null };
      if (form._id) await api.put(`/api/feriados/${form._id}`, corpo); else await api.post('/api/feriados', corpo);
      toast('Feriado salvo'); setForm(null); setAtualizar((x) => x + 1);
    } catch (e) { toast((e as Error).message, 'erro'); } finally { setSalvando(false); }
  }

  return (
    <>
      <p className="mb-3 text-sm texto-sec">Usados no cálculo de dias úteis (prazos, previsão de término de saldo, régua de cobrança). Feriados nacionais e pontos facultativos contam como dia não útil.</p>
      <Lista id="feriados" endpoint="/api/feriados" atualizar={atualizar} fixos={{}}
        novo={{ rotulo: 'Novo feriado', aoClicar: () => setForm({ abrangencia: 'Nacional' }) }}
        aoClicarLinha={(l) => setForm(l as unknown as Feriado)}
        filtros={[
          { chave: 'ano', rotulo: 'Ano', tipo: 'selecao', opcoes: [ano - 1, ano, ano + 1].map((a) => ({ valor: String(a), rotulo: String(a) })) },
          { chave: 'abrangencia', rotulo: 'Abrangência', tipo: 'selecao', opcoes: ['Nacional', 'Estadual', 'Municipal', 'Ponto facultativo'].map((x) => ({ valor: x, rotulo: x })) },
        ]}
        acoesLote={[{ rotulo: 'Arquivar', perigo: true, icone: <Archive className="h-4 w-4" />, executar: async (ids) => {
          const { ok } = await confirmar({ titulo: `Arquivar ${ids.length} feriado(s)?`, perigo: true, confirmar: 'Arquivar' });
          if (!ok) return;
          for (const id of ids) await api.post(`/api/feriados/${id}/arquivar`);
          toast('Feriados arquivados');
        } }]} />
      <Painel aberto={!!form} aoFechar={() => setForm(null)} titulo={form?._id ? 'Editar feriado' : 'Novo feriado'} largura="max-w-md"
        rodape={<><Botao variante="secundario" onClick={() => setForm(null)}>Cancelar</Botao><Botao carregando={salvando} disabled={!form?.data || !form?.descricao} onClick={salvar}>Salvar</Botao></>}>
        {form && (
          <div className="space-y-4">
            <Campo rotulo="Data" obrigatorio><Entrada type="date" value={form.data ?? ''} onChange={(e) => setForm({ ...form, data: e.target.value })} /></Campo>
            <Campo rotulo="Descrição" obrigatorio><Entrada value={form.descricao ?? ''} onChange={(e) => setForm({ ...form, descricao: e.target.value })} /></Campo>
            <Campo rotulo="Abrangência" obrigatorio>
              <Selecao value={form.abrangencia ?? 'Nacional'} onChange={(e) => setForm({ ...form, abrangencia: e.target.value })}>
                {['Nacional', 'Estadual', 'Municipal', 'Ponto facultativo'].map((x) => <option key={x}>{x}</option>)}
              </Selecao>
            </Campo>
            {(form.abrangencia === 'Estadual' || form.abrangencia === 'Municipal') && (
              <div className="grid grid-cols-[90px,1fr] gap-3">
                <Campo rotulo="UF"><Entrada maxLength={2} value={form.uf ?? ''} onChange={(e) => setForm({ ...form, uf: e.target.value.toUpperCase() })} /></Campo>
                {form.abrangencia === 'Municipal' && <Campo rotulo="Cidade"><Entrada value={form.cidade ?? ''} onChange={(e) => setForm({ ...form, cidade: e.target.value })} /></Campo>}
              </div>
            )}
          </div>
        )}
      </Painel>
    </>
  );
}
