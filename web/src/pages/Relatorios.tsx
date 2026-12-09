// Módulos 14 e 15: Relatórios (catálogo, filtros, tela/PDF/Word/Excel/CSV/e-mail, com a logo da empresa, modelos de documento, agendados) e Importação.
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Download, FileSpreadsheet, Mail, Play, Save, Upload, XCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, qs } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtDataHora, fmtNumero } from '../lib/formato';
import { PaginaCadastro } from '../components/Cadastro';
import { formatarCelula } from '../components/Lista';
import { SelecaoRef } from '../components/SelecaoRef';
import {
  Abas, AreaTexto, Botao, CabecalhoPagina, Campo, Cartao, cx, Entrada, ErroCaixa, Esqueleto, Etiqueta, Modal, useToast, Vazio,
} from '../components/ui';
import { TabelaSimples } from './operacao/Operacao';

interface ItemCatalogo { codigo: string; nome: string; categoria: string; filtros: string[] }
interface Resultado { relatorio: { codigo: string; nome: string }; colunas: { chave: string; rotulo: string; tipo?: string; total?: boolean }[]; linhas: Record<string, unknown>[]; totais: Record<string, number>; logo?: string | null }

const REF_FILTRO: Record<string, { recurso: string; rotulo: string }> = {
  cliente: { recurso: 'clientes', rotulo: 'Cliente' }, contrato: { recurso: 'contratos', rotulo: 'Contrato' },
  operador: { recurso: 'usuarios', rotulo: 'Operador' }, maquina: { recurso: 'maquinas', rotulo: 'Máquina' },
  projeto: { recurso: 'projetos', rotulo: 'Projeto (cidade)' },
};

const FORMATOS: [string, string, string][] = [
  ['pdf', 'PDF', 'text-red-600'], ['docx', 'Word', 'text-blue-700'], ['xlsx', 'Excel', 'text-emerald-700'], ['csv', 'CSV', 'text-slate-600'],
];

function ExecutarRelatorio({ item }: { item: ItemCatalogo }) {
  const toast = useToast();
  const hoje = new Date();
  const [f, setF] = useState<Record<string, string>>({
    inicio: new Date(hoje.getFullYear(), hoje.getMonth(), 1).toISOString().slice(0, 10), fim: hoje.toISOString().slice(0, 10),
  });
  const [res, setRes] = useState<Resultado | null>(null);
  const [erro, setErro] = useState<unknown>(null);
  const [rodando, setRodando] = useState(false);
  const [email, setEmail] = useState(false);
  const [dest, setDest] = useState('');
  const filtros = Object.fromEntries(Object.entries(f).filter(([k]) => item.filtros.includes(k)));
  async function rodar() {
    setRodando(true); setErro(null);
    try { setRes(await api.get<Resultado>(`/api/relatorios/executar/${item.codigo}${qs(filtros)}`)); } catch (e) { setErro(e); } finally { setRodando(false); }
  }
  useEffect(() => { setRes(null); }, [item.codigo]);
  return (
    <div className="space-y-4">
      <Cartao titulo={item.nome}>
        <div className="flex flex-wrap items-end gap-3">
          {item.filtros.includes('inicio') && <Campo rotulo="De"><Entrada type="date" value={f.inicio} onChange={(e) => setF({ ...f, inicio: e.target.value })} /></Campo>}
          {item.filtros.includes('fim') && <Campo rotulo="Até"><Entrada type="date" value={f.fim} onChange={(e) => setF({ ...f, fim: e.target.value })} /></Campo>}
          {item.filtros.filter((k) => REF_FILTRO[k]).map((k) => (
            <Campo key={k} rotulo={REF_FILTRO[k].rotulo} className="w-60">
              <SelecaoRef recurso={REF_FILTRO[k].recurso} valor={f[k] ?? null} onChange={(v) => setF({ ...f, [k]: v ?? '' })} placeholder="Todos" />
            </Campo>
          ))}
          <Botao icone={<Play className="h-4 w-4" />} carregando={rodando} onClick={rodar}>Gerar</Botao>
          <div className="inline-flex overflow-hidden rounded-lg border border-borda dark:border-slate-700" role="group" aria-label="Baixar">
            {FORMATOS.map(([fmt, rot, cor]) => (
              <a key={fmt} href={`/api/relatorios/executar/${item.codigo}${qs({ ...filtros, formato: fmt })}`}
                className={cx('inline-flex h-9 items-center gap-1.5 border-r border-borda bg-white px-3 text-sm font-medium last:border-r-0 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800', cor)}>
                <Download className="h-3.5 w-3.5" />{rot}</a>
            ))}
          </div>
          <Botao variante="secundario" icone={<Mail className="h-4 w-4" />} onClick={() => setEmail(true)}>Enviar por e-mail</Botao>
        </div>
      </Cartao>
      {erro ? <ErroCaixa erro={erro} /> : null}
      {res && (
        <Cartao titulo={<span className="flex items-center gap-3">{res.logo && <img src={res.logo} alt="" className="h-8 max-w-32 object-contain" />}{res.relatorio.nome} · {fmtNumero(res.linhas.length)} linha(s)</span>} corpo={false}>
          {!res.linhas.length ? <Vazio titulo="Nada no período escolhido" /> : (
            <div className="max-h-[60vh] overflow-auto">
              <table className="w-full text-[13px]">
                <thead className="sticky top-0"><tr className="border-b border-borda bg-slate-50 text-xs uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-900">
                  {res.colunas.map((c) => <th key={c.chave} className={cx('whitespace-nowrap px-3 py-2 font-medium', ['moeda', 'numero', 'percentual'].includes(c.tipo ?? '') ? 'text-right' : 'text-left')}>{c.rotulo}</th>)}
                </tr></thead>
                <tbody>
                  {res.linhas.map((l, i) => (
                    <tr key={i} className="border-b border-borda dark:border-slate-800">
                      {res.colunas.map((c) => <td key={c.chave} className={cx('px-3 py-1.5', ['moeda', 'numero', 'percentual'].includes(c.tipo ?? '') && 'num text-right whitespace-nowrap')}>{formatarCelula(c.tipo ?? 'texto', l[c.chave])}</td>)}
                    </tr>
                  ))}
                  {Object.keys(res.totais).length > 0 && (
                    <tr className="sticky bottom-0 border-t-2 border-slate-300 bg-white font-semibold dark:border-slate-600 dark:bg-slate-900">
                      {res.colunas.map((c, i) => <td key={c.chave} className="num px-3 py-2 text-right">{c.chave in res.totais ? formatarCelula(c.tipo ?? 'numero', res.totais[c.chave]) : i === 0 ? 'Total' : ''}</td>)}
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </Cartao>
      )}
      <Modal aberto={email} aoFechar={() => setEmail(false)} titulo="Enviar por e-mail (planilha anexa)"
        rodape={<><Botao variante="secundario" onClick={() => setEmail(false)}>Cancelar</Botao><Botao disabled={dest.trim().length < 5} onClick={async () => {
          try {
            const r = await api.post<{ enviado: boolean; motivo?: string }>('/api/relatorios/enviar', { codigo: item.codigo, destinatarios: dest, filtros });
            toast(r.enviado ? 'Relatório enviado' : `Não enviado: ${r.motivo}`, r.enviado ? 'sucesso' : 'erro'); if (r.enviado) setEmail(false);
          } catch (e) { toast((e as Error).message, 'erro'); }
        }}>Enviar</Botao></>}>
        <Campo rotulo="Destinatários" ajuda="Separe vários e-mails por vírgula"><Entrada value={dest} onChange={(e) => setDest(e.target.value)} /></Campo>
      </Modal>
    </div>
  );
}

function Catalogo() {
  const r = useQuery({ queryKey: ['catalogo'], queryFn: () => api.get<ItemCatalogo[]>('/api/relatorios/catalogo') });
  const [sel, setSel] = useState<ItemCatalogo | null>(null);
  if (r.error) return <ErroCaixa erro={r.error} />;
  if (!r.data) return <Esqueleto linhas={6} colunas={3} />;
  const cats = [...new Set(r.data.map((x) => x.categoria))];
  return (
    <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
      <nav className="cartao h-fit p-2">
        {cats.map((c) => (
          <div key={c} className="mb-2">
            <p className="px-2 pb-1 pt-2 text-xs font-semibold uppercase tracking-wide texto-sec">{c}</p>
            {r.data!.filter((x) => x.categoria === c).map((x) => (
              <button key={x.codigo} onClick={() => setSel(x)} className={cx('block w-full rounded-md px-2 py-1.5 text-left text-sm', sel?.codigo === x.codigo ? 'bg-primaria-suave font-medium text-primaria dark:bg-blue-950 dark:text-blue-300' : 'hover:bg-slate-50 dark:hover:bg-slate-800')}>{x.nome}</button>
            ))}
          </div>
        ))}
      </nav>
      {sel ? <ExecutarRelatorio item={sel} /> : <div className="cartao"><Vazio icone={<FileSpreadsheet className="h-6 w-6" />} titulo="Escolha um relatório" texto="Os relatórios com valores em R$ não aparecem para o perfil Suporte." /></div>}
    </div>
  );
}

function EditorModelos() {
  const { sessao } = useAuth();
  const toast = useToast();
  const lista = useQuery({ queryKey: ['modelos-lista'], queryFn: () => api.get<{ linhas: { _id: string; nome: string; categoria: string; versao: number }[] }>('/api/r/modelos?tamanho=100') });
  const [id, setId] = useState<string | null>(null);
  const reg = useQuery({ queryKey: ['modelo', id], enabled: !!id, queryFn: () => api.get<{ id: string; nome: string; chave: string | null; conteudo: string; versao: number }>(`/api/r/modelos/${id}`) });
  const [texto, setTexto] = useState('');
  const [preview, setPreview] = useState<{ html: string; aviso?: string } | null>(null);
  const [salvando, setSalvando] = useState(false);
  const adm = sessao?.usuario.perfil === 'ADM';
  useEffect(() => { if (reg.data) setTexto(reg.data.conteudo ?? ''); }, [reg.data]);
  useEffect(() => {
    if (!reg.data) return;
    const t = setTimeout(() => {
      api.post<{ html: string; aviso?: string }>('/api/modelos/previsualizar', { chave: reg.data!.chave ?? '', conteudo: texto }).then(setPreview).catch(() => {});
    }, 500);
    return () => clearTimeout(t);
  }, [texto, reg.data]);
  const vars = [...new Set([...texto.matchAll(/\{\{\s*([a-z_]+)\s*\}\}/g)].map((m) => m[1]))];
  return (
    <div className="grid gap-4 lg:grid-cols-[240px_1fr]">
      <nav className="cartao h-fit p-2">
        {!lista.data ? <Esqueleto linhas={5} colunas={1} /> : lista.data.linhas.map((m) => (
          <button key={m._id} onClick={() => setId(m._id)} className={cx('block w-full rounded-md px-2 py-1.5 text-left text-sm', id === m._id ? 'bg-primaria-suave font-medium text-primaria dark:bg-blue-950' : 'hover:bg-slate-50 dark:hover:bg-slate-800')}>
            {m.nome}<span className="block text-xs texto-sec">{m.categoria} · v{m.versao}</span>
          </button>
        ))}
      </nav>
      {!id ? <div className="cartao"><Vazio titulo="Escolha um modelo" texto="Os documentos (boletim de medição, proposta, termo de recebimento, atestado, relatório do contrato) usam estes modelos. Variáveis entre {{chaves}} são preenchidas com os dados reais." /></div>
        : !reg.data ? <Esqueleto linhas={8} colunas={2} /> : (
          <div className="grid gap-4 xl:grid-cols-2">
            <Cartao titulo={`${reg.data.nome} (versão ${reg.data.versao})`}
              acoes={adm && <Botao tamanho="sm" icone={<Save className="h-4 w-4" />} carregando={salvando} disabled={texto === reg.data.conteudo} onClick={async () => {
                setSalvando(true);
                try { const x = await api.put<{ versao: number }>(`/api/modelos/${id}/conteudo`, { conteudo: texto }); toast(`Salvo como versão ${x.versao}`); reg.refetch(); lista.refetch(); }
                catch (e) { toast((e as Error).message, 'erro'); } finally { setSalvando(false); }
              }}>Salvar nova versão</Botao>}>
              <AreaTexto value={texto} onChange={(e) => setTexto(e.target.value)} readOnly={!adm} className="min-h-[55vh] font-mono text-xs" spellCheck={false} />
              <p className="mt-2 text-xs texto-sec">Variáveis usadas: {vars.length ? vars.map((v) => <code key={v} className="mr-1 rounded bg-slate-100 px-1 dark:bg-slate-800">{v}</code>) : 'nenhuma'}.
                {!adm && ' Só o ADM altera modelos.'} As versões anteriores ficam no histórico (auditoria).</p>
            </Cartao>
            <Cartao titulo="Pré-visualização com dados reais">
              {preview?.aviso && <p className="mb-2 text-xs texto-sec">{preview.aviso}</p>}
              <iframe title="Pré-visualização" srcDoc={preview?.html ?? ''} className="h-[60vh] w-full rounded border border-borda bg-white dark:border-slate-700" />
              <p className="mt-2 text-xs texto-sec">Campos sem dado aparecem destacados em amarelo.</p>
            </Cartao>
          </div>
        )}
    </div>
  );
}

export function PaginaRelatorios() {
  const [params, setParams] = useSearchParams();
  const aba = params.get('aba') ?? 'catalogo';
  return (
    <>
      <CabecalhoPagina titulo="Relatórios" caminho={[{ rotulo: 'Relatórios' }]} />
      <div className="mb-4"><Abas ativa={aba} onChange={(a) => setParams(new URLSearchParams({ aba: a }), { replace: true })}
        abas={[{ id: 'catalogo', rotulo: 'Relatórios' }, { id: 'modelos', rotulo: 'Modelos de documento' }, { id: 'agendados', rotulo: 'Agendados' }]} /></div>
      {aba === 'modelos' ? <EditorModelos /> : aba === 'agendados' ? (
        <>
          <p className="mb-3 text-sm texto-sec">O sistema envia o relatório por e-mail (planilha anexa) na frequência escolhida. Requer o SMTP configurado.</p>
          <PaginaCadastro recurso="agendamentos" titulo="" />
        </>
      ) : <Catalogo />}
    </>
  );
}

// ================================================================ IMPORTAÇÃO
interface TipoImp { codigo: string; nome: string; colunas: { chave: string; rotulo: string; obrigatorio?: boolean; exemplo?: string; ajuda?: string }[] }
interface ResultadoImp { linhas: { linha: number; status: 'OK' | 'Erro' | 'Duplicada'; motivo?: string; resumo?: string }[]; ok: number; erros: number; duplicadas: number }

export function PaginaImportacao() {
  const toast = useToast();
  const tipos = useQuery({ queryKey: ['imp-tipos'], queryFn: () => api.get<TipoImp[]>('/api/importacao/tipos') });
  const hist = useQuery({ queryKey: ['imp-hist'], queryFn: () => api.get<{ id: string; tipo: string; nome_arquivo: string; linhas_ok: number; linhas_erro: number; linhas_duplicadas: number; criado_em: string; usuario: string }[]>('/api/importacao/historico') });
  const [tipo, setTipo] = useState<TipoImp | null>(null);
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [previa, setPrevia] = useState<ResultadoImp | null>(null);
  const [final, setFinal] = useState<ResultadoImp | null>(null);
  const [processando, setProcessando] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const passo = !tipo ? 1 : !previa ? 2 : !final ? 3 : 4;

  async function enviar(f: File, importar: boolean) {
    setProcessando(true);
    try {
      const fd = new FormData(); fd.append('arquivo', f);
      const r = await api.post<ResultadoImp>(`/api/importacao/${tipo!.codigo}/${importar ? 'importar' : 'previa'}`, fd);
      if (importar) { setFinal(r); hist.refetch(); toast(`${r.ok} linha(s) importada(s)`); } else setPrevia(r);
    } catch (e) { toast((e as Error).message, 'erro'); } finally { setProcessando(false); }
  }
  const reiniciar = () => { setTipo(null); setArquivo(null); setPrevia(null); setFinal(null); };

  return (
    <>
      <CabecalhoPagina titulo="Importação de dados" caminho={[{ rotulo: 'Administração' }, { rotulo: 'Importação' }]}
        acoes={passo > 1 && <Botao variante="secundario" onClick={reiniciar}>Recomeçar</Botao>} />
      <ol className="mb-4 flex flex-wrap gap-2 text-sm">
        {['Tipo de dado', 'Planilha', 'Conferência', 'Concluído'].map((p, i) => (
          <li key={p} className={cx('rounded-full px-3 py-1', passo === i + 1 ? 'bg-primaria text-white' : passo > i + 1 ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200' : 'bg-slate-100 texto-sec dark:bg-slate-800')}>{i + 1}. {p}</li>
        ))}
      </ol>
      {passo === 1 && (
        !tipos.data ? <Esqueleto linhas={4} colunas={4} /> : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {tipos.data.map((t) => (
              <button key={t.codigo} onClick={() => setTipo(t)} className="cartao p-4 text-left transition-shadow hover:shadow-md">
                <p className="font-medium">{t.nome}</p>
                <p className="mt-1 text-xs texto-sec">{t.colunas.length} colunas · {t.colunas.filter((c) => c.obrigatorio).length} obrigatórias</p>
              </button>
            ))}
          </div>
        )
      )}
      {passo === 2 && tipo && (
        <Cartao titulo={`Importar ${tipo.nome.toLowerCase()}`}>
          <ol className="mb-4 list-decimal space-y-1 pl-5 text-sm">
            <li>Baixe o <a className="font-medium text-primaria hover:underline" href={`/api/importacao/modelo/${tipo.codigo}`}>modelo em Excel</a> e preencha a partir da linha 2 (também aceita CSV com ; ou ,).</li>
            <li>Envie o arquivo: o sistema confere linha por linha <b>sem gravar nada</b>.</li>
            <li>Confira o resultado e confirme: só as linhas OK são importadas.</li>
          </ol>
          <div className="mb-4 overflow-x-auto rounded-lg border border-borda dark:border-slate-700">
            <table className="w-full text-xs"><thead><tr className="bg-slate-50 dark:bg-slate-900">{tipo.colunas.map((c) => <th key={c.chave} className="whitespace-nowrap px-2 py-1.5 text-left font-medium" title={c.ajuda}>{c.rotulo}{c.obrigatorio && <span className="text-red-600">*</span>}</th>)}</tr></thead>
              <tbody><tr>{tipo.colunas.map((c) => <td key={c.chave} className="whitespace-nowrap px-2 py-1.5 italic texto-sec">{c.exemplo}</td>)}</tr></tbody></table>
          </div>
          <Botao icone={<Upload className="h-4 w-4" />} carregando={processando} onClick={() => input.current?.click()}>Enviar planilha</Botao>
          <input ref={input} type="file" accept=".xlsx,.csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) { setArquivo(f); enviar(f, false); } e.target.value = ''; }} />
        </Cartao>
      )}
      {passo >= 3 && (final ?? previa) && (
        <Cartao titulo={final ? 'Importação concluída' : `Conferência: ${arquivo?.name ?? ''}`}
          acoes={!final && <Botao carregando={processando} disabled={!previa!.ok} onClick={() => enviar(arquivo!, true)}>Importar {previa!.ok} linha(s) OK</Botao>}>
          <div className="mb-4 grid grid-cols-3 gap-3">
            <div className="rounded-lg bg-emerald-50 p-3 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"><p className="text-xs">OK</p><p className="num text-2xl font-semibold">{(final ?? previa)!.ok}</p></div>
            <div className="rounded-lg bg-red-50 p-3 text-red-800 dark:bg-red-950 dark:text-red-200"><p className="text-xs">Com erro</p><p className="num text-2xl font-semibold">{(final ?? previa)!.erros}</p></div>
            <div className="rounded-lg bg-yellow-50 p-3 text-yellow-900 dark:bg-yellow-950 dark:text-yellow-200"><p className="text-xs">Duplicadas (ignoradas)</p><p className="num text-2xl font-semibold">{(final ?? previa)!.duplicadas}</p></div>
          </div>
          <TabelaSimples cabecalho={['Linha', 'Situação', 'Registro', 'Motivo']} direita={[0]}
            linhas={(final ?? previa)!.linhas.map((l) => [l.linha,
              <span key="s" className="inline-flex items-center gap-1">{l.status === 'OK' ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <XCircle className={cx('h-4 w-4', l.status === 'Erro' ? 'text-red-600' : 'text-yellow-600')} />}<Etiqueta cor={l.status === 'OK' ? 'verde' : l.status === 'Erro' ? 'vermelho' : 'amarelo'}>{l.status}</Etiqueta></span>,
              l.resumo ?? '—', l.motivo ?? ''])} />
        </Cartao>
      )}
      <Cartao titulo="Importações anteriores" corpo={false} className="mt-6">
        {!hist.data ? <Esqueleto linhas={3} colunas={4} /> : (
          <TabelaSimples cabecalho={['Quando', 'Tipo', 'Arquivo', 'Por', 'OK', 'Erros', 'Duplicadas']} direita={[4, 5, 6]}
            linhas={hist.data.map((h) => [fmtDataHora(h.criado_em), h.tipo, h.nome_arquivo, h.usuario, h.linhas_ok, h.linhas_erro, h.linhas_duplicadas])} />
        )}
      </Cartao>
    </>
  );
}
