// Documento gerado a partir dos modelos (boletim, proposta, termo, atestado, relatório do contrato):
// abre em janela com visualização fiel e botão de imprimir / salvar em PDF pelo navegador.
import { useQuery } from '@tanstack/react-query';
import { Download, FileText, Printer } from 'lucide-react';
import { useRef, useState } from 'react';
import { api } from '../lib/api';
import { Botao, ErroCaixa, Esqueleto, Modal } from './ui';

export function VisualizarHtml({ titulo, html, aberto, aoFechar, word }: { titulo: string; html?: string; aberto: boolean; aoFechar: () => void; word?: string }) {
  const ref = useRef<HTMLIFrameElement>(null);
  return (
    <Modal aberto={aberto} aoFechar={aoFechar} titulo={titulo} largura="max-w-4xl"
      rodape={<>
        <Botao variante="secundario" onClick={aoFechar}>Fechar</Botao>
        {word && <a href={word} className="inline-flex h-9 items-center gap-2 rounded-lg border border-borda bg-white px-3 text-sm font-medium text-blue-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900"><Download className="h-4 w-4" />Word</a>}
        <Botao icone={<Printer className="h-4 w-4" />} disabled={!html} onClick={() => ref.current?.contentWindow?.print()}>Imprimir / PDF</Botao>
      </>}>
      {html ? <iframe ref={ref} title={titulo} srcDoc={html} className="h-[60vh] w-full rounded border border-borda bg-white dark:border-slate-700" />
        : <Esqueleto linhas={8} colunas={1} />}
    </Modal>
  );
}

export function BotaoDocumento({ chave, id, rotulo, variante = 'secundario' }: { chave: string; id: string; rotulo: string; variante?: 'secundario' | 'fantasma' | 'primario' }) {
  const [aberto, setAberto] = useState(false);
  const r = useQuery({ queryKey: ['documento', chave, id], enabled: aberto, staleTime: 0,
    queryFn: () => api.get<{ titulo: string; html: string; versao: number }>(`/api/documentos/${chave}/${id}`) });
  return (
    <>
      <Botao variante={variante} icone={<FileText className="h-4 w-4" />} onClick={() => setAberto(true)}>{rotulo}</Botao>
      {r.error && aberto ? (
        <Modal aberto aoFechar={() => setAberto(false)} titulo={rotulo}><ErroCaixa erro={r.error} /></Modal>
      ) : (
        <VisualizarHtml titulo={r.data ? `${r.data.titulo} (modelo v${r.data.versao})` : rotulo} html={r.data?.html} aberto={aberto} aoFechar={() => setAberto(false)} word={`/api/documentos/${chave}/${id}?formato=docx`} />
      )}
    </>
  );
}
