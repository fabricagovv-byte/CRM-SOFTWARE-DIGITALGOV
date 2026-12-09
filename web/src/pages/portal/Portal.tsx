// Módulo 17: Portal do cliente (fiscal do contrato). Sessão própria (cookie do portal), separada do CRM interno.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileText, LogOut, MessageSquarePlus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { api, ErroApi } from '../../lib/api';
import { fmtData, fmtDataHora, fmtMoeda, fmtNumero, fmtPct } from '../../lib/formato';
import { Barras, Progresso } from '../../components/Graficos';
import { VisualizarHtml } from '../../components/Documento';
import { Abas, AreaTexto, Botao, Campo, Cartao, Entrada, ErroCaixa, Esqueleto, Etiqueta, Modal, Selecao, useToast, Vazio } from '../../components/ui';
import { TabelaSimples } from '../operacao/Operacao';
import { mascaraCnpjCpf } from '../../components/Cadastro';

interface DadosPortal {
  usuario: { nome: string; email: string };
  cliente: { razao_social: string; nome_fantasia: string | null; cnpj: string };
  contratos: { id: string; codigo: string; numero: string; objeto: string; status: string; inicio: string; fim: string; paginas_totais: number; paginas_consumidas: number; saldo_paginas: number; pct_consumido: number; previsao_termino: string | null }[];
  medicoes: { id: string; codigo: string; contrato: string; periodo_inicio: string; periodo_fim: string; paginas: number; valor_liquido: number; status: string; aceito_por: string | null; motivo_contestacao: string | null }[];
  notas: { numero: string; data_emissao: string; vencimento: string | null; valor_liquido: number; status: string; descricao: string }[];
  faturas: { descricao: string; vencimento: string; valor: number; recebido: number; status: string }[];
  solicitacoes: { id: string; assunto: string; mensagem: string; status: string; resposta: string | null; criado_em: string }[];
  producao: { mes: string; paginas: number }[];
}

function Moldura({ children, direita }: { children: React.ReactNode; direita?: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-gradient-to-br from-sky-50 via-white to-emerald-50 dark:from-slate-950 dark:via-slate-950 dark:to-slate-900">
      <div aria-hidden className="h-1.5 bg-gradient-to-r from-emerald-500 via-cyan-500 to-blue-600" />
      <header className="border-b border-borda bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4">
          <img src="/marca.svg" alt="" className="h-8 w-8" />
          <span className="leading-tight"><b className="block text-[15px]">DigitalGov</b><span className="block text-[11px] texto-sec">Portal do cliente</span></span>
          <div className="ml-auto">{direita}</div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
    </div>
  );
}

export function PortalLogin() {
  const nav = useNavigate();
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);
  async function entrar(e: FormEvent) {
    e.preventDefault(); setErro(''); setEnviando(true);
    try { await api.post('/api/portal/login', { email, senha }); nav('/portal/painel', { replace: true }); }
    catch (x) { setErro((x as Error).message); } finally { setEnviando(false); }
  }
  return (
    <Moldura>
      <form onSubmit={entrar} className="cartao mx-auto mt-10 max-w-sm space-y-4 p-6">
        <div><h1 className="text-lg font-semibold">Acesso do fiscal do contrato</h1>
          <p className="text-sm texto-sec">Acompanhe saldo, medições, notas e envie solicitações. O acesso é criado pela DigitalGov.</p></div>
        <Campo rotulo="E-mail"><Entrada type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required /></Campo>
        <Campo rotulo="Senha"><Entrada type="password" autoComplete="current-password" value={senha} onChange={(e) => setSenha(e.target.value)} required /></Campo>
        {erro && <p className="text-sm text-red-600" role="alert">{erro}</p>}
        <Botao type="submit" className="w-full justify-center" carregando={enviando}>Entrar</Botao>
      </form>
    </Moldura>
  );
}

export function PortalPainel() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const r = useQuery({ queryKey: ['portal'], retry: false, queryFn: () => api.get<DadosPortal>('/api/portal/dados') });
  const [aba, setAba] = useState('contratos');
  const [responder, setResponder] = useState<{ id: string; codigo: string; aceitar: boolean } | null>(null);
  const [comentario, setComentario] = useState('');
  const [boletim, setBoletim] = useState<{ titulo: string; html: string } | null>(null);
  const [nova, setNova] = useState(false);
  const [sol, setSol] = useState({ contrato_id: '', assunto: '', mensagem: '' });

  if (r.error instanceof ErroApi && r.error.status === 401) return <Navigate to="/portal" replace />;
  const sair = async () => { await api.post('/api/portal/sair').catch(() => {}); qc.removeQueries({ queryKey: ['portal'] }); nav('/portal'); };
  const d = r.data;
  const aguardando = d?.medicoes.filter((m) => m.status === 'Enviada ao fiscal') ?? [];

  return (
    <Moldura direita={d && (
      <div className="flex items-center gap-3 text-sm">
        <span className="hidden text-right leading-tight sm:block"><b className="block font-medium">{d.usuario.nome}</b><span className="text-xs texto-sec">{d.cliente.nome_fantasia || d.cliente.razao_social}</span></span>
        <Botao variante="secundario" tamanho="sm" icone={<LogOut className="h-4 w-4" />} onClick={sair}>Sair</Botao>
      </div>
    )}>
      {r.error ? <ErroCaixa erro={r.error} /> : !d ? <Esqueleto linhas={6} colunas={3} /> : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div><h1 className="text-xl font-semibold">{d.cliente.razao_social}</h1><p className="text-sm texto-sec">CNPJ {mascaraCnpjCpf(d.cliente.cnpj ?? '')}</p></div>
            <Botao icone={<MessageSquarePlus className="h-4 w-4" />} onClick={() => setNova(true)}>Nova solicitação</Botao>
          </div>
          {aguardando.length > 0 && (
            <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900 dark:border-blue-900 dark:bg-blue-950 dark:text-blue-100">
              {aguardando.length} medição(ões) aguardando o seu aceite. <button className="font-medium underline" onClick={() => setAba('medicoes')}>Ver medições</button>
            </div>
          )}
          <Abas ativa={aba} onChange={setAba} abas={[
            { id: 'contratos', rotulo: `Contratos (${d.contratos.length})` }, { id: 'medicoes', rotulo: `Medições (${d.medicoes.length})` },
            { id: 'notas', rotulo: 'Notas e faturas' }, { id: 'solicitacoes', rotulo: `Solicitações (${d.solicitacoes.length})` },
          ]} />
          {aba === 'contratos' && (
            <div className="space-y-4">
              {!d.contratos.length && <div className="cartao"><Vazio titulo="Nenhum contrato ativo" /></div>}
              <div className="grid gap-4 md:grid-cols-2">
                {d.contratos.map((c) => (
                  <Cartao key={c.id} titulo={<span>{c.numero} <span className="text-xs font-normal texto-sec">· {c.codigo}</span></span>} acoes={<Etiqueta>{c.status}</Etiqueta>}>
                    <p className="mb-3 line-clamp-2 text-sm texto-sec">{c.objeto}</p>
                    <Progresso pct={c.pct_consumido} rotulo={`${fmtPct(c.pct_consumido)} consumido`} />
                    <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
                      <div><dt className="text-xs texto-sec">Páginas contratadas</dt><dd className="num font-medium">{fmtNumero(c.paginas_totais)}</dd></div>
                      <div><dt className="text-xs texto-sec">Saldo</dt><dd className="num font-medium">{fmtNumero(c.saldo_paginas)}</dd></div>
                      <div><dt className="text-xs texto-sec">Vigência</dt><dd>{fmtData(c.inicio)} a {fmtData(c.fim)}</dd></div>
                      <div><dt className="text-xs texto-sec">Previsão de término do saldo</dt><dd>{c.previsao_termino ? fmtData(c.previsao_termino) : '—'}</dd></div>
                    </dl>
                  </Cartao>
                ))}
              </div>
              {d.producao.length > 0 && (
                <Cartao titulo="Páginas digitalizadas por mês">
                  <Barras unidade="página(s)" dados={d.producao.map((p) => ({ rotulo: new Date(`${p.mes}-15T12:00:00`).toLocaleDateString('pt-BR', { month: 'short' }).replace('.', ''), detalhe: p.mes, valor: Number(p.paginas) }))} />
                </Cartao>
              )}
            </div>
          )}
          {aba === 'medicoes' && (
            <Cartao corpo={false}>
              {!d.medicoes.length ? <Vazio titulo="Nenhuma medição enviada" /> : (
                <TabelaSimples cabecalho={['Medição', 'Contrato', 'Período', 'Páginas', 'Valor', 'Situação', '']} direita={[3, 4]}
                  linhas={d.medicoes.map((m) => [m.codigo, m.contrato, `${fmtData(m.periodo_inicio)} a ${fmtData(m.periodo_fim)}`, fmtNumero(m.paginas), fmtMoeda(m.valor_liquido),
                    <span key="s"><Etiqueta>{m.status}</Etiqueta>{m.motivo_contestacao && <span className="block text-xs texto-sec">{m.motivo_contestacao}</span>}{m.aceito_por && <span className="block text-xs texto-sec">Aceita por {m.aceito_por}</span>}</span>,
                    <span key="a" className="flex flex-wrap justify-end gap-1.5">
                      <Botao tamanho="sm" variante="secundario" icone={<FileText className="h-4 w-4" />} onClick={async () => {
                        try { setBoletim(await api.get(`/api/portal/medicoes/${m.id}/boletim`)); } catch (e) { toast((e as Error).message, 'erro'); }
                      }}>Boletim</Botao>
                      {m.status === 'Enviada ao fiscal' && <>
                        <Botao tamanho="sm" onClick={() => { setComentario(''); setResponder({ id: m.id, codigo: m.codigo, aceitar: true }); }}>Aceitar</Botao>
                        <Botao tamanho="sm" variante="perigo" onClick={() => { setComentario(''); setResponder({ id: m.id, codigo: m.codigo, aceitar: false }); }}>Contestar</Botao>
                      </>}
                    </span>])} />
              )}
            </Cartao>
          )}
          {aba === 'notas' && (
            <div className="grid gap-4 lg:grid-cols-2">
              <Cartao titulo="Notas fiscais autorizadas" corpo={false}>
                {!d.notas.length ? <Vazio titulo="Nenhuma nota" /> : <TabelaSimples cabecalho={['Número', 'Emissão', 'Vencimento', 'Valor']} direita={[3]}
                  linhas={d.notas.map((x) => [x.numero, fmtData(x.data_emissao), x.vencimento ? fmtData(x.vencimento) : '—', fmtMoeda(x.valor_liquido)])} />}
              </Cartao>
              <Cartao titulo="Faturas" corpo={false}>
                {!d.faturas.length ? <Vazio titulo="Nenhuma fatura" /> : <TabelaSimples cabecalho={['Descrição', 'Vencimento', 'Valor', 'Situação']} direita={[2]}
                  linhas={d.faturas.map((x) => [x.descricao, fmtData(x.vencimento), fmtMoeda(x.valor), <Etiqueta key="s" cor={x.status === 'Vencida' ? 'vermelho' : x.status === 'Paga' ? 'verde' : undefined}>{x.status}</Etiqueta>])} />}
              </Cartao>
            </div>
          )}
          {aba === 'solicitacoes' && (
            <Cartao corpo={false}>
              {!d.solicitacoes.length ? <Vazio titulo="Nenhuma solicitação" texto="Use “Nova solicitação” para pedir coletas, relatórios ou tirar dúvidas." /> : (
                <ul className="divide-y divide-borda dark:divide-slate-800">
                  {d.solicitacoes.map((s) => (
                    <li key={s.id} className="px-4 py-3 text-sm">
                      <div className="flex justify-between gap-2"><b className="font-medium">{s.assunto}</b><Etiqueta>{s.status}</Etiqueta></div>
                      <p className="mt-1 whitespace-pre-line texto-sec">{s.mensagem}</p>
                      {s.resposta && <p className="mt-2 rounded-md bg-slate-50 p-2 dark:bg-slate-800"><b className="font-medium">Resposta: </b>{s.resposta}</p>}
                      <p className="mt-1 text-xs texto-sec">{fmtDataHora(s.criado_em)}</p>
                    </li>
                  ))}
                </ul>
              )}
            </Cartao>
          )}
        </div>
      )}

      <Modal aberto={!!responder} aoFechar={() => setResponder(null)} titulo={responder?.aceitar ? `Aceitar a medição ${responder?.codigo}` : `Contestar a medição ${responder?.codigo}`}
        rodape={<><Botao variante="secundario" onClick={() => setResponder(null)}>Cancelar</Botao>
          <Botao variante={responder?.aceitar ? 'primario' : 'perigo'} disabled={!responder?.aceitar && comentario.trim().length < 3} onClick={async () => {
            try { await api.post(`/api/portal/medicoes/${responder!.id}/responder`, { aceitar: responder!.aceitar, comentario: comentario || undefined }); toast(responder!.aceitar ? 'Medição aceita' : 'Contestação enviada'); setResponder(null); r.refetch(); }
            catch (e) { toast((e as Error).message, 'erro'); }
          }}>{responder?.aceitar ? 'Confirmar aceite' : 'Enviar contestação'}</Botao></>}>
        <Campo rotulo={responder?.aceitar ? 'Comentário (opcional)' : 'Motivo da contestação'}><AreaTexto value={comentario} onChange={(e) => setComentario(e.target.value)} rows={4} /></Campo>
      </Modal>

      <Modal aberto={nova} aoFechar={() => setNova(false)} titulo="Nova solicitação"
        rodape={<><Botao variante="secundario" onClick={() => setNova(false)}>Cancelar</Botao><Botao disabled={sol.assunto.trim().length < 3 || sol.mensagem.trim().length < 3} onClick={async () => {
          try { await api.post('/api/portal/solicitacoes', { ...sol, contrato_id: sol.contrato_id || null }); toast('Solicitação enviada'); setNova(false); setSol({ contrato_id: '', assunto: '', mensagem: '' }); setAba('solicitacoes'); r.refetch(); }
          catch (e) { toast((e as Error).message, 'erro'); }
        }}>Enviar</Botao></>}>
        <div className="space-y-3">
          <Campo rotulo="Contrato (opcional)"><Selecao value={sol.contrato_id} onChange={(e) => setSol({ ...sol, contrato_id: e.target.value })}>
            <option value="">Nenhum em particular</option>{d?.contratos.map((c) => <option key={c.id} value={c.id}>{c.numero}</option>)}</Selecao></Campo>
          <Campo rotulo="Assunto"><Entrada value={sol.assunto} onChange={(e) => setSol({ ...sol, assunto: e.target.value })} maxLength={200} /></Campo>
          <Campo rotulo="Mensagem"><AreaTexto value={sol.mensagem} onChange={(e) => setSol({ ...sol, mensagem: e.target.value })} rows={5} /></Campo>
        </div>
      </Modal>
      <VisualizarHtml aberto={!!boletim} aoFechar={() => setBoletim(null)} titulo={boletim?.titulo ?? ''} html={boletim?.html ?? ''} />
    </Moldura>
  );
}
