// Exporta relatórios e documentos em PDF, Word e CSV, sempre com a logo da empresa no topo.
import type pg from 'pg';
import pdfmake from 'pdfmake';
import HTMLtoDOCX from 'html-to-docx';

export interface Marca { nome: string; cnpj: string; logo: string | null; topo: string | null; rodape: string | null }

export async function marcaEmpresa(c: pg.PoolClient): Promise<Marca> {
  const r = (await c.query(`select coalesce(nullif(app.config('empresa.nome_fantasia') #>> '{}', ''), app.config('empresa.razao_social') #>> '{}', 'DigitalGov') nome,
                                   coalesce(app.config('empresa.cnpj') #>> '{}', '') cnpj,
                                   nullif(app.config('empresa.logo') #>> '{}', '') logo,
                                   nullif(app.config('documentos.timbrado_topo') #>> '{}', '') topo,
                                   nullif(app.config('documentos.timbrado_rodape') #>> '{}', '') rodape`)).rows[0];
  return r;
}

type Col = { chave: string; rotulo: string; tipo?: 'numero' | 'moeda' | 'data' | 'pct' | 'texto'; total?: boolean };
export interface DadosRelatorio {
  relatorio: { nome: string; categoria: string };
  filtros: { inicio: string; fim: string };
  colunas: Col[];
  linhas: Record<string, unknown>[];
  totais: Record<string, number>;
}

const dt = (v: unknown) => {
  if (!v) return '';
  const s = v instanceof Date ? v.toISOString() : String(v);
  return s.slice(0, 10).split('-').reverse().join('/');
};
export function formatar(col: Col, v: unknown): string {
  if (v == null || v === '') return '';
  switch (col.tipo) {
    case 'data': return dt(v);
    case 'moeda': return Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    case 'pct': return `${Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
    case 'numero': return Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
    default: return String(v);
  }
}
const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]!));
const periodo = (d: DadosRelatorio) => `Período: ${dt(d.filtros.inicio)} a ${dt(d.filtros.fim)}`;
const geradoEm = () => `Gerado em ${new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}`;

// ---------------------------------------------------------------- CSV (Excel em português abre direto: ; e BOM)
export function relatorioCsv(d: DadosRelatorio) {
  const cel = (s: string) => (/[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const valor = (c: Col, v: unknown) => {
    if (v == null) return '';
    if (c.tipo === 'data') return dt(v);
    if (c.tipo && c.tipo !== 'texto') return String(Number(v)).replace('.', ',');
    return String(v);
  };
  const linhas = [d.colunas.map((c) => cel(c.rotulo)).join(';'), ...d.linhas.map((l) => d.colunas.map((c) => cel(valor(c, l[c.chave]))).join(';'))];
  if (Object.keys(d.totais).length) linhas.push(d.colunas.map((c, i) => (i === 0 ? 'Total' : c.chave in d.totais ? valor(c, d.totais[c.chave]) : '')).join(';'));
  return Buffer.from('﻿' + linhas.join('\r\n'), 'utf8');
}

// ---------------------------------------------------------------- PDF
pdfmake.setFonts({ Helvetica: { normal: 'Helvetica', bold: 'Helvetica-Bold', italics: 'Helvetica-Oblique', bolditalics: 'Helvetica-BoldOblique' } });
pdfmake.setUrlAccessPolicy(() => false);

function imagemPdf(dataUrl: string | null, largura: number, altura: number): Record<string, unknown> | null {
  if (!dataUrl) return null;
  const svg = /^data:image\/svg\+xml;base64,(.+)$/.exec(dataUrl);
  if (svg) return { svg: Buffer.from(svg[1], 'base64').toString('utf8'), fit: [largura, altura] };
  if (/^data:image\/(png|jpe?g);base64,/.test(dataUrl)) return { image: dataUrl, fit: [largura, altura] };
  return null; // webp/gif não são aceitos pelo gerador de PDF: sai só o nome
}

export async function relatorioPdf(d: DadosRelatorio, m: Marca) {
  const deitado = d.colunas.length > 6;
  const logo = imagemPdf(m.logo, 120, 46);
  const alinhar = (c: Col) => (c.tipo && c.tipo !== 'texto' && c.tipo !== 'data' ? 'right' : 'left');
  const corpo = [
    d.colunas.map((c) => ({ text: c.rotulo, style: 'cab', alignment: alinhar(c) })),
    ...d.linhas.map((l) => d.colunas.map((c) => ({ text: formatar(c, l[c.chave]), alignment: alinhar(c) }))),
  ];
  if (Object.keys(d.totais).length) {
    corpo.push(d.colunas.map((c, i) => ({ text: i === 0 ? 'Total' : c.chave in d.totais ? formatar(c, d.totais[c.chave]) : '', alignment: alinhar(c), bold: true } as never)));
  }
  const doc = {
    pageSize: 'A4', pageOrientation: deitado ? 'landscape' : 'portrait', pageMargins: [36, 90, 36, 48],
    defaultStyle: { font: 'Helvetica', fontSize: 8.5, color: '#1f2937' },
    header: () => ({
      margin: [36, 24, 36, 0],
      columns: [
        logo ?? { text: m.nome, bold: true, fontSize: 14, color: '#4f46e5' },
        { stack: [{ text: d.relatorio.nome, bold: true, fontSize: 13 }, { text: `${d.relatorio.categoria} · ${periodo(d)}`, color: '#6b7280', margin: [0, 2, 0, 0] }], alignment: 'right' },
      ],
    }),
    footer: (pagina: number, total: number) => ({
      margin: [36, 16, 36, 0], fontSize: 7.5, color: '#6b7280',
      columns: [{ text: `${m.nome}${m.cnpj ? ' · CNPJ ' + m.cnpj : ''} · ${geradoEm()}` }, { text: `Página ${pagina} de ${total}`, alignment: 'right' }],
    }),
    content: d.linhas.length
      ? [{ table: { headerRows: 1, widths: d.colunas.map(() => '*'), body: corpo },
           layout: { fillColor: (i: number) => (i === 0 ? '#4f46e5' : i % 2 === 0 ? '#f5f3ff' : null), hLineColor: () => '#e5e7eb', vLineWidth: () => 0, hLineWidth: () => 0.5 } }]
      : [{ text: 'Nenhum registro no período.', italics: true, color: '#6b7280' }],
    styles: { cab: { bold: true, color: '#ffffff' } },
    info: { title: d.relatorio.nome, author: m.nome },
  };
  return Buffer.from(await pdfmake.createPdf(doc as never).getBuffer());
}

// ---------------------------------------------------------------- Word
const cabecalhoHtml = (m: Marca, titulo: string, sub: string) => `
  <table style="width:100%;border:none"><tr>
    <td style="border:none;width:40%">${m.logo && !/svg/.test(m.logo) ? `<img src="${m.logo}" style="height:46px"/>` : `<b style="font-size:16pt;color:#4f46e5">${esc(m.nome)}</b>`}</td>
    <td style="border:none;text-align:right"><b style="font-size:14pt">${esc(titulo)}</b><br/><span style="color:#6b7280">${esc(sub)}</span></td>
  </tr></table>`;

export async function relatorioDocx(d: DadosRelatorio, m: Marca) {
  const linhas = d.linhas.map((l) => `<tr>${d.colunas.map((c) => `<td>${esc(formatar(c, l[c.chave]))}</td>`).join('')}</tr>`).join('');
  const total = Object.keys(d.totais).length
    ? `<tr>${d.colunas.map((c, i) => `<td><b>${i === 0 ? 'Total' : c.chave in d.totais ? esc(formatar(c, d.totais[c.chave])) : ''}</b></td>`).join('')}</tr>` : '';
  const html = `<!DOCTYPE html><html><body>${cabecalhoHtml(m, d.relatorio.nome, `${d.relatorio.categoria} · ${periodo(d)}`)}
    <p></p>
    <table style="width:100%;border-collapse:collapse;font-size:9pt">
      <thead><tr>${d.colunas.map((c) => `<th style="background:#4f46e5;color:#ffffff;text-align:left">${esc(c.rotulo)}</th>`).join('')}</tr></thead>
      <tbody>${linhas || `<tr><td colspan="${d.colunas.length}">Nenhum registro no período.</td></tr>`}${total}</tbody>
    </table>
    <p style="color:#6b7280;font-size:8pt">${esc(m.nome)} · ${esc(geradoEm())}</p></body></html>`;
  return documentoDocx(html, { titulo: d.relatorio.nome, deitado: d.colunas.length > 6, marca: m });
}

/** Converte um documento HTML (proposta, boletim…) em Word; o papel timbrado vai no cabeçalho e no rodapé. */
export async function documentoDocx(html: string, o: { titulo: string; deitado?: boolean; marca: Marca; timbrado?: { topo: string | null; rodape: string | null } }) {
  const topo = o.timbrado?.topo ?? null;
  const rodape = o.timbrado?.rodape ?? null;
  const img = (src: string | null) => (src && !/svg/.test(src) ? `<p style="text-align:center"><img src="${src}" style="width:100%"/></p>` : '');
  const r = await HTMLtoDOCX(html, topo ? img(topo) : null, {
    orientation: o.deitado ? 'landscape' : 'portrait', title: o.titulo, creator: o.marca.nome,
    header: !!topo, footer: !!rodape, font: 'Calibri', fontSize: 20, table: { row: { cantSplit: true } },
    margins: { top: topo ? 1800 : 1000, bottom: rodape ? 1500 : 1000, left: 1000, right: 1000, header: 300, footer: 300 },
  }, rodape ? img(rodape) : null);
  return Buffer.isBuffer(r) ? r : Buffer.from(await (r as Blob).arrayBuffer());
}
