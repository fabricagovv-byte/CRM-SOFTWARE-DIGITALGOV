// Gerador de propostas: modelos com papel timbrado (imagem de cabeçalho e rodapé) ou criados pela IA a partir de uma
// proposta de exemplo; gera a proposta pronta para imprimir / salvar em PDF ou baixar em Word.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FilePlus2, FileText, Printer, Sparkles, Upload, Wand2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, qs } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { fmtDataHora } from '../../lib/formato';
import { EnviarImagem } from '../../components/Imagem';
import {
  AreaTexto, Botao, CabecalhoPagina, Campo, Cartao, cx, Entrada, ErroCaixa, Esqueleto, Etiqueta, Modal, Selecao, useToast, Vazio,
} from '../../components/ui';

interface Modelo { id: string; nome: string; origem: string; versao: number; conteudo: string; timbrado_topo: string | null; timbrado_rodape: string | null; padrao: boolean; atualizado_em: string }
interface Modelos { variaveis: { chave: string; rotulo: string }[]; modelos: Modelo[] }

const useModelos = () => useQuery({ queryKey: ['modelos-proposta'], queryFn: () => api.get<Modelos>('/api/propostas/modelos') });

/** Coloca o papel timbrado em volta do documento: cabeçalho no topo e rodapé fixo no pé de cada página impressa. */
export function comTimbrado(html: string, topo: string | null, rodape: string | null) {
  const estilo = `<style>
    @page { size: A4; margin: 0 }
    body { margin: 0; font-family: Arial, Helvetica, sans-serif; color: #1e293b }
    .tb-topo img, .tb-rodape img { display: block; width: 100% }
    .tb-corpo { padding: 12mm 18mm ${rodape ? '32mm' : '14mm'} }
    .tb-rodape { position: fixed; bottom: 0; left: 0; right: 0 }
    table { border-collapse: collapse; width: 100% } td, th { border: 1px solid #cbd5e1; padding: 6px 8px; font-size: 13px }
    th { background: #f1f5f9; text-align: left }
    @media screen { .tb-rodape { position: static } }
  </style>`;
  const corpo = /<body[^>]*>([\s\S]*)<\/body>/i.exec(html)?.[1] ?? html;
  const cabeca = /<head[^>]*>([\s\S]*)<\/head>/i.exec(html)?.[1] ?? '';
  return `<!DOCTYPE html><html><head><meta charset="utf-8">${cabeca}${estilo}</head><body>
    ${topo ? `<div class="tb-topo"><img src="${topo}" alt=""></div>` : ''}
    <div class="tb-corpo">${corpo}</div>
    ${rodape ? `<div class="tb-rodape"><img src="${rodape}" alt=""></div>` : ''}
  </body></html>`;
}

// ================================================================ botão "Gerar proposta" no detalhe da proposta
export function GerarProposta({ id }: { id: string }) {
  const [aberto, setAberto] = useState(false);
  const m = useQuery({ queryKey: ['modelos-proposta'], enabled: aberto, queryFn: () => api.get<Modelos>('/api/propostas/modelos') });
  const [modelo, setModelo] = useState('');
  const ref = useRef<HTMLIFrameElement>(null);
  const nav = useNavigate();
  useEffect(() => { if (!modelo && m.data?.modelos.length) setModelo(m.data.modelos[0].id); }, [m.data, modelo]);
  const doc = useQuery({
    queryKey: ['proposta-gerada', id, modelo], enabled: aberto && !!modelo, staleTime: 0,
    queryFn: () => api.get<{ titulo: string; html: string; timbrado_topo: string | null; timbrado_rodape: string | null }>(`/api/propostas/${id}/gerar${qs({ modelo_id: modelo })}`),
  });
  const html = doc.data ? comTimbrado(doc.data.html, doc.data.timbrado_topo, doc.data.timbrado_rodape) : undefined;
  return (
    <>
      <Botao variante="secundario" icone={<FileText className="h-4 w-4" />} onClick={() => setAberto(true)}>Gerar proposta</Botao>
      <Modal aberto={aberto} aoFechar={() => setAberto(false)} titulo={doc.data?.titulo ?? 'Gerar proposta'} largura="max-w-5xl"
        rodape={<>
          <Botao variante="fantasma" onClick={() => nav('/propostas/modelos')}>Modelos</Botao>
          <span className="flex-1" />
          <a href={`/api/propostas/${id}/gerar${qs({ modelo_id: modelo, formato: 'docx' })}`}
            className={cx('inline-flex h-9 items-center gap-2 rounded-lg border border-borda bg-white px-3 text-sm font-medium text-blue-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900', !modelo && 'pointer-events-none opacity-50')}>
            <Download className="h-4 w-4" />Word</a>
          <Botao icone={<Printer className="h-4 w-4" />} disabled={!html} onClick={() => ref.current?.contentWindow?.print()}>Imprimir / PDF</Botao>
        </>}>
        <div className="space-y-3">
          <Campo rotulo="Modelo">
            <Selecao value={modelo} onChange={(e) => setModelo(e.target.value)}>
              {m.data?.modelos.map((x) => <option key={x.id} value={x.id}>{x.nome}{x.timbrado_topo ? ' · papel timbrado' : ''}{x.padrao ? ' · padrão' : ''}</option>)}
            </Selecao>
          </Campo>
          {doc.error ? <ErroCaixa erro={doc.error} /> : html
            ? <iframe ref={ref} title="Proposta" srcDoc={html} className="h-[62vh] w-full rounded border border-borda bg-white dark:border-slate-700" />
            : <Esqueleto linhas={8} colunas={1} />}
        </div>
      </Modal>
    </>
  );
}

// ================================================================ página de modelos de proposta
export function ModelosProposta() {
  const r = useModelos();
  const { pode } = useAuth();
  const [params, setParams] = useSearchParams();
  const sel = params.get('modelo');
  const [novo, setNovo] = useState<'timbrado' | 'exemplo' | null>(null);
  const escolher = (id: string | null) => { const p = new URLSearchParams(params); if (id) p.set('modelo', id); else p.delete('modelo'); setParams(p, { replace: true }); };
  const modelo = r.data?.modelos.find((m) => m.id === sel) ?? null;
  return (
    <>
      <CabecalhoPagina titulo="Gerador de propostas" caminho={[{ rotulo: 'Comercial' }, { rotulo: 'Propostas', para: '/propostas' }, { rotulo: 'Modelos' }]}
        acoes={pode('propostas', 'criar') && <>
          <Botao variante="secundario" icone={<Upload className="h-4 w-4" />} onClick={() => setNovo('timbrado')}>Usar meu papel timbrado</Botao>
          <Botao icone={<Sparkles className="h-4 w-4" />} onClick={() => setNovo('exemplo')}>Criar a partir de uma proposta</Botao>
        </>} />
      {r.error ? <ErroCaixa erro={r.error} /> : !r.data ? <Esqueleto linhas={5} colunas={3} /> : (
        <div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
          <div className="space-y-2">
            {r.data.modelos.map((m) => (
              <button key={m.id} type="button" onClick={() => escolher(m.id)}
                className={cx('w-full rounded-xl border-2 p-3 text-left transition-all', sel === m.id ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950' : 'border-borda bg-white hover:border-indigo-300 dark:border-slate-700 dark:bg-slate-900')}>
                {m.timbrado_topo && <img src={m.timbrado_topo} alt="" className="mb-2 h-8 w-full rounded object-cover object-top" />}
                <b className="block text-sm">{m.nome}</b>
                <span className="mt-1 flex flex-wrap gap-1"><Etiqueta cor={m.origem === 'Proposta de exemplo' ? 'roxo' : m.origem === 'Timbrado' ? 'azul' : 'cinza'}>{m.origem}</Etiqueta>{m.padrao && <Etiqueta cor="verde">Padrão</Etiqueta>}</span>
                <span className="mt-1 block text-xs texto-sec">v{m.versao} · {fmtDataHora(m.atualizado_em)}</span>
              </button>
            ))}
          </div>
          {modelo ? <EditorModelo key={modelo.id} modelo={modelo} variaveis={r.data.variaveis} />
            : <div className="cartao"><Vazio icone={<Wand2 className="h-6 w-6" />} titulo="Escolha um modelo ou crie um novo"
                texto="Envie o seu papel timbrado (cabeçalho e rodapé em imagem) ou uma proposta de exemplo em PDF/imagem: a IA monta o modelo com os campos do sistema. Depois, em cada proposta, clique em “Gerar proposta”." /></div>}
        </div>
      )}
      <NovoModelo tipo={novo} aoFechar={() => setNovo(null)} aoCriar={(id) => { setNovo(null); escolher(id); }} />
    </>
  );
}

function NovoModelo({ tipo, aoFechar, aoCriar }: { tipo: 'timbrado' | 'exemplo' | null; aoFechar: () => void; aoCriar: (id: string) => void }) {
  const [nome, setNome] = useState('');
  const [topo, setTopo] = useState<string | null>(null);
  const [rodape, setRodape] = useState<string | null>(null);
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [enviando, setEnviando] = useState(false);
  const toast = useToast();
  const qc = useQueryClient();
  useEffect(() => { if (tipo) { setNome(''); setTopo(null); setRodape(null); setArquivo(null); } }, [tipo]);
  async function criar() {
    setEnviando(true);
    try {
      let id: string;
      if (tipo === 'exemplo') {
        const fd = new FormData(); fd.append('nome', nome); fd.append('arquivo', arquivo!);
        id = (await api.post<{ id: string }>('/api/propostas/modelos/exemplo', fd)).id;
        toast('Modelo criado pela IA. Confira o texto antes de usar.');
      } else {
        id = (await api.post<{ id: string }>('/api/propostas/modelos', { nome, timbrado_topo: topo, timbrado_rodape: rodape })).id;
        toast('Modelo com papel timbrado criado');
      }
      qc.invalidateQueries({ queryKey: ['modelos-proposta'] });
      aoCriar(id);
    } catch (e) { toast((e as Error).message, 'erro'); } finally { setEnviando(false); }
  }
  const pronto = nome.trim().length >= 2 && (tipo === 'exemplo' ? !!arquivo : !!(topo || rodape));
  return (
    <Modal aberto={!!tipo} aoFechar={aoFechar} titulo={tipo === 'exemplo' ? 'Criar modelo a partir de uma proposta' : 'Modelo com meu papel timbrado'} largura="max-w-2xl"
      rodape={<><Botao variante="secundario" onClick={aoFechar}>Cancelar</Botao><Botao disabled={!pronto} carregando={enviando} onClick={criar} icone={tipo === 'exemplo' ? <Sparkles className="h-4 w-4" /> : <FilePlus2 className="h-4 w-4" />}>{tipo === 'exemplo' ? 'Ler e criar modelo' : 'Criar modelo'}</Botao></>}>
      <div className="space-y-4">
        <Campo rotulo="Nome do modelo" obrigatorio><Entrada value={nome} maxLength={120} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Proposta prefeituras 2027" /></Campo>
        {tipo === 'exemplo' ? (
          <Campo rotulo="Proposta de exemplo" ajuda="PDF, PNG ou JPG até 15 MB. A IA mantém a estrutura e os textos fixos e troca os dados pelos campos do sistema (cliente, itens, valores…).">
            <input type="file" accept="application/pdf,image/png,image/jpeg" onChange={(e) => setArquivo(e.target.files?.[0] ?? null)}
              className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-indigo-600 file:px-3 file:py-2 file:text-white" />
          </Campo>
        ) : (
          <>
            <p className="text-sm texto-sec">Envie as imagens do seu papel timbrado. O texto da proposta usa o modelo padrão e pode ser editado depois.</p>
            <Campo rotulo="Cabeçalho (topo da folha)"><EnviarImagem valor={topo} onChange={setTopo} maxBytes={2_000_000} largo alturaPrevia="h-24" rotulo="Enviar cabeçalho" /></Campo>
            <Campo rotulo="Rodapé (pé da folha)"><EnviarImagem valor={rodape} onChange={setRodape} maxBytes={2_000_000} largo alturaPrevia="h-16" rotulo="Enviar rodapé" /></Campo>
          </>
        )}
      </div>
    </Modal>
  );
}

function EditorModelo({ modelo, variaveis }: { modelo: Modelo; variaveis: Modelos['variaveis'] }) {
  const [nome, setNome] = useState(modelo.nome);
  const [conteudo, setConteudo] = useState(modelo.conteudo);
  const [topo, setTopo] = useState(modelo.timbrado_topo);
  const [rodape, setRodape] = useState(modelo.timbrado_rodape);
  const [salvando, setSalvando] = useState(false);
  const toast = useToast();
  const qc = useQueryClient();
  const { pode } = useAuth();
  const area = useRef<HTMLTextAreaElement>(null);
  const alterado = nome !== modelo.nome || conteudo !== modelo.conteudo || topo !== modelo.timbrado_topo || rodape !== modelo.timbrado_rodape;
  const exemplo = Object.fromEntries(variaveis.map((v) => [v.chave, v.chave === 'logo_html' ? '' : v.chave === 'itens_tabela'
    ? '<table><tr><th>Serviço</th><th>Qtd.</th><th>Valor</th></tr><tr><td>Digitalização de documentos</td><td>100.000</td><td>R$ 45.000,00</td></tr></table>'
    : `<mark>${v.rotulo}</mark>`]));
  const previa = comTimbrado(conteudo.replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/gi, (_m, k: string) => exemplo[k] ?? `{{${k}}}`), topo, rodape);
  function inserir(k: string) {
    const t = area.current;
    const tag = `{{${k}}}`;
    if (!t) { setConteudo(conteudo + tag); return; }
    const a = t.selectionStart, b = t.selectionEnd;
    setConteudo(conteudo.slice(0, a) + tag + conteudo.slice(b));
    requestAnimationFrame(() => { t.focus(); t.selectionStart = t.selectionEnd = a + tag.length; });
  }
  async function salvar() {
    setSalvando(true);
    try {
      await api.put(`/api/propostas/modelos/${modelo.id}`, {
        nome, ...(conteudo !== modelo.conteudo ? { conteudo } : {}),
        ...(topo !== modelo.timbrado_topo ? { timbrado_topo: topo ?? '' } : {}), ...(rodape !== modelo.timbrado_rodape ? { timbrado_rodape: rodape ?? '' } : {}),
      });
      toast('Modelo salvo');
      qc.invalidateQueries({ queryKey: ['modelos-proposta'] });
    } catch (e) { toast((e as Error).message, 'erro'); } finally { setSalvando(false); }
  }
  const editar = pode('propostas', 'editar');
  return (
    <div className="space-y-4">
      <Cartao titulo="Modelo" acoes={editar && <Botao disabled={!alterado} carregando={salvando} onClick={salvar}>Salvar</Botao>}>
        <div className="space-y-4">
          <Campo rotulo="Nome"><Entrada value={nome} disabled={!editar} onChange={(e) => setNome(e.target.value)} /></Campo>
          <div className="grid gap-4 md:grid-cols-2">
            <Campo rotulo="Papel timbrado — cabeçalho"><EnviarImagem valor={topo} onChange={setTopo} maxBytes={2_000_000} largo alturaPrevia="h-20" rotulo="Trocar" /></Campo>
            <Campo rotulo="Papel timbrado — rodapé"><EnviarImagem valor={rodape} onChange={setRodape} maxBytes={2_000_000} largo alturaPrevia="h-20" rotulo="Trocar" /></Campo>
          </div>
        </div>
      </Cartao>
      <div className="grid gap-4 xl:grid-cols-2">
        <Cartao titulo="Texto (HTML)">
          <div className="mb-2 flex flex-wrap gap-1">
            {variaveis.map((v) => (
              <button key={v.chave} type="button" disabled={!editar} onClick={() => inserir(v.chave)} title={`{{${v.chave}}}`}
                className="rounded-full bg-indigo-50 px-2 py-0.5 text-xs text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950 dark:text-indigo-300">{v.rotulo}</button>
            ))}
          </div>
          <AreaTexto ref={area} rows={22} value={conteudo} disabled={!editar} onChange={(e) => setConteudo(e.target.value)} className="font-mono text-xs" />
        </Cartao>
        <Cartao titulo="Prévia (campos em destaque)">
          <iframe title="Prévia do modelo" srcDoc={previa} sandbox="" className="h-[36rem] w-full rounded border border-borda bg-white dark:border-slate-700" />
        </Cartao>
      </div>
    </div>
  );
}
