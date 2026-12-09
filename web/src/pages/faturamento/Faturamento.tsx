// Módulos 8, 9 e 10: Medições (montagem, conferências, aprovação, fiscal), Notas fiscais e Renovações.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Info, Plus, Receipt, XCircle } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { fmtData, fmtMoeda, fmtNumero } from '../../lib/formato';
import { DetalheCadastro, PaginaCadastro, useRegistro, type Registro } from '../../components/Cadastro';
import { BotaoDocumento } from '../../components/Documento';
import { SelecaoRef } from '../../components/SelecaoRef';
import { Botao, Campo, Cartao, cx, Entrada, Modal, Selecao, useConfirmar, useToast } from '../../components/ui';

const iso = (d: Date) => d.toISOString().slice(0, 10);

// ================================================================ MEDIÇÕES
function ModalMontar({ aberto, aoFechar, contratoInicial }: { aberto: boolean; aoFechar: () => void; contratoInicial?: string | null }) {
  const nav = useNavigate();
  const toast = useToast();
  const hoje = new Date();
  const [contrato, setContrato] = useState<string | null>(contratoInicial ?? null);
  const [inicio, setInicio] = useState(iso(new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1)));
  const [fim, setFim] = useState(iso(new Date(hoje.getFullYear(), hoje.getMonth(), 0)));
  const [enviando, setEnviando] = useState(false);
  async function montar() {
    setEnviando(true);
    try {
      const r = await api.post<{ id: string }>('/api/medicoes/montar', { contrato_id: contrato, periodo_inicio: inicio, periodo_fim: fim });
      toast('Medição montada com as páginas aprovadas no período'); nav(`/medicoes/${r.id}`);
    } catch (e) { toast((e as Error).message, 'erro'); } finally { setEnviando(false); }
  }
  return (
    <Modal aberto={aberto} aoFechar={aoFechar} titulo="Montar medição"
      rodape={<><Botao variante="secundario" onClick={aoFechar}>Cancelar</Botao><Botao carregando={enviando} disabled={!contrato} onClick={montar}>Montar</Botao></>}>
      <div className="space-y-4">
        <p className="text-sm texto-sec">O sistema reúne as páginas produzidas em cada projeto (cidade) ainda não medidas, e calcula os valores com o preço atual do contrato.</p>
        <Campo rotulo="Contrato" obrigatorio><SelecaoRef recurso="contratos" valor={contrato} onChange={setContrato} /></Campo>
        <div className="grid grid-cols-2 gap-3">
          <Campo rotulo="Período: início"><Entrada type="date" value={inicio} onChange={(e) => setInicio(e.target.value)} /></Campo>
          <Campo rotulo="Período: fim"><Entrada type="date" value={fim} onChange={(e) => setFim(e.target.value)} /></Campo>
        </div>
      </div>
    </Modal>
  );
}

export function PaginaMedicoes() {
  const [params, setParams] = useSearchParams();
  const { pode } = useAuth();
  const [montar, setMontar] = useState(!!params.get('montar'));
  return (
    <>
      <PaginaCadastro recurso="medicoes" caminho={[{ rotulo: 'Contratos' }, { rotulo: 'Medições' }]} semNovo
        acoes={pode('medicoes', 'criar') && <Botao icone={<Plus className="h-4 w-4" />} onClick={() => setMontar(true)}>Montar medição</Botao>} />
      <ModalMontar aberto={montar} contratoInicial={params.get('montar')}
        aoFechar={() => { setMontar(false); if (params.get('montar')) { const n = new URLSearchParams(params); n.delete('montar'); setParams(n, { replace: true }); } }} />
    </>
  );
}

const TRANS_MEDICAO: Record<string, { status: string; rotulo: string; motivo?: boolean; perigo?: boolean; principal?: boolean; permissao?: 'aprovar' }[]> = {
  Rascunho: [{ status: 'Enviada para aprovação', rotulo: 'Enviar para aprovação', principal: true }, { status: 'Cancelada', rotulo: 'Cancelar', motivo: true, perigo: true }],
  'Enviada para aprovação': [{ status: 'Aprovada', rotulo: 'Aprovar', principal: true, permissao: 'aprovar' }, { status: 'Rascunho', rotulo: 'Devolver para rascunho', motivo: true }, { status: 'Cancelada', rotulo: 'Cancelar', motivo: true, perigo: true }],
  Aprovada: [{ status: 'Enviada ao fiscal', rotulo: 'Enviar ao fiscal', principal: true }, { status: 'Liberada para nota', rotulo: 'Liberar para nota' }, { status: 'Cancelada', rotulo: 'Cancelar', motivo: true, perigo: true }],
  'Enviada ao fiscal': [{ status: 'Aceita pelo fiscal', rotulo: 'Registrar aceite do fiscal', principal: true }, { status: 'Contestada', rotulo: 'Registrar contestação', motivo: true }, { status: 'Cancelada', rotulo: 'Cancelar', motivo: true, perigo: true }],
  'Aceita pelo fiscal': [{ status: 'Liberada para nota', rotulo: 'Liberar para nota', principal: true }, { status: 'Cancelada', rotulo: 'Cancelar', motivo: true, perigo: true }],
  Contestada: [{ status: 'Rascunho', rotulo: 'Voltar para rascunho e corrigir', principal: true }, { status: 'Cancelada', rotulo: 'Cancelar', motivo: true, perigo: true }],
  'Liberada para nota': [{ status: 'Cancelada', rotulo: 'Cancelar', motivo: true, perigo: true }],
};

function Conferencias({ id }: { id: string }) {
  const r = useQuery({ queryKey: ['conferencias', id], queryFn: () => api.get<{ nivel: 'erro' | 'alerta' | 'info'; texto: string }[]>(`/api/medicoes/${id}/conferencias`) });
  if (!r.data?.length) return null;
  return (
    <div className="mb-4 space-y-2">
      {r.data.map((a, i) => (
        <div key={i} className={cx('flex items-start gap-2 rounded-lg border px-4 py-2.5 text-sm',
          a.nivel === 'erro' ? 'border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200'
            : a.nivel === 'alerta' ? 'border-orange-200 bg-orange-50 text-orange-800 dark:border-orange-900 dark:bg-orange-950 dark:text-orange-200'
            : 'border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-900 dark:bg-blue-950 dark:text-blue-200')}>
          {a.nivel === 'erro' ? <XCircle className="mt-0.5 h-4 w-4 shrink-0" /> : a.nivel === 'alerta' ? <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> : <Info className="mt-0.5 h-4 w-4 shrink-0" />}
          {a.texto}
        </div>
      ))}
    </div>
  );
}

function IncluirProjeto({ id }: { id: string }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [aberto, setAberto] = useState(false);
  const [projeto, setProjeto] = useState('');
  const [qtd, setQtd] = useState('');
  const r = useQuery({ queryKey: ['projetos-disp', id], enabled: aberto, queryFn: () => api.get<{ id: string; codigo: string; nome: string; cidade: string; uf: string; disponivel: number }[]>(`/api/medicoes/${id}/projetos-disponiveis`) });
  async function incluir() {
    try {
      await api.post(`/api/medicoes/${id}/incluir-projeto`, { projeto_id: projeto, quantidade: Number(qtd) });
      toast('Projeto incluído'); setAberto(false); setProjeto(''); setQtd('');
      qc.invalidateQueries({ queryKey: ['lista'] }); qc.invalidateQueries({ queryKey: ['registro', 'medicoes', id] }); qc.invalidateQueries({ queryKey: ['conferencias', id] });
    } catch (e) { toast((e as Error).message, 'erro'); }
  }
  return (
    <>
      <Botao variante="secundario" onClick={() => setAberto(true)}>Incluir projeto</Botao>
      <Modal aberto={aberto} aoFechar={() => setAberto(false)} titulo="Incluir páginas de um projeto"
        rodape={<><Botao variante="secundario" onClick={() => setAberto(false)}>Cancelar</Botao><Botao disabled={!projeto || !Number(qtd)} onClick={incluir}>Incluir</Botao></>}>
        {r.data && !r.data.length ? <p className="text-sm texto-sec">Não há páginas produzidas pendentes de medição neste contrato.</p> : (
          <div className="space-y-3">
            <Campo rotulo="Projeto (cidade)">
              <Selecao value={projeto} onChange={(e) => { setProjeto(e.target.value); setQtd(String(r.data?.find((l) => l.id === e.target.value)?.disponivel ?? '')); }}>
                <option value="">Selecione…</option>
                {r.data?.map((l) => <option key={l.id} value={l.id}>{l.cidade}/{l.uf} · {l.nome} — {fmtNumero(l.disponivel)} páginas a medir</option>)}
              </Selecao>
            </Campo>
            <Campo rotulo="Quantidade de páginas"><Entrada inputMode="numeric" value={qtd} onChange={(e) => setQtd(e.target.value.replace(/\D/g, ''))} /></Campo>
          </div>
        )}
      </Modal>
    </>
  );
}

export function DetalheMedicao() {
  const { id } = useParams() as { id: string };
  // itens e conferências só fazem sentido enquanto a medição está em montagem
  const emRascunho = useRegistro('medicoes', id).data?.status === 'Rascunho';
  const { pode, veValores } = useAuth();
  const nav = useNavigate();
  const toast = useToast();
  const confirmar = useConfirmar();
  async function mudar(t: (typeof TRANS_MEDICAO)[string][number], recarregar: () => void) {
    const { ok, motivo } = await confirmar({ titulo: `${t.rotulo}?`, confirmar: t.rotulo, perigo: t.perigo, pedirMotivo: t.motivo });
    if (!ok) return;
    try { await api.post(`/api/medicoes/${id}/status`, { status: t.status, motivo }); toast(`Medição: ${t.status}`); recarregar(); } catch (e) { toast((e as Error).message, 'erro'); }
  }
  async function gerarNota() {
    try { const r = await api.post<{ id: string }>(`/api/medicoes/${id}/nota`); toast('Nota em rascunho criada'); nav(`/notas/${r.id}`); } catch (e) { toast((e as Error).message, 'erro'); }
  }
  return (
    <DetalheCadastro recurso="medicoes" tabela="medicoes" abaInicial="itens_medicao"
      titulo={(r) => `Medição ${r.codigo}`}
      codigo={(r) => `${r.contrato_id__rotulo ?? ''} · ${fmtData(r.periodo_inicio)} a ${fmtData(r.periodo_fim)}`}
      semEditar={(r) => r.status !== 'Rascunho'}
      numeros={(r) => [
        { rotulo: 'Páginas', valor: fmtNumero(r.paginas) },
        ...(veValores ? [
          { rotulo: 'Valor bruto', valor: fmtMoeda(r.valor_bruto) },
          { rotulo: 'Glosas', valor: fmtMoeda(r.glosas) },
          { rotulo: 'Valor líquido', valor: fmtMoeda(r.valor_liquido) },
        ] : []),
      ]}
      acoes={(r, recarregar) => <>
        {pode('medicoes', 'editar') && (TRANS_MEDICAO[String(r.status)] ?? []).filter((t) => !t.permissao || pode('medicoes', t.permissao)).map((t) => (
          <Botao key={t.status} variante={t.principal ? 'primario' : t.perigo ? 'fantasma' : 'secundario'} onClick={() => mudar(t, recarregar)}>{t.rotulo}</Botao>
        ))}
        {r.status === 'Liberada para nota' && pode('notas', 'criar') && <Botao icone={<Receipt className="h-4 w-4" />} onClick={gerarNota}>Gerar nota fiscal</Botao>}
        <BotaoDocumento chave="boletim_medicao" id={id} rotulo="Boletim" variante="fantasma" />
      </>}
      cabecalhoExtra={(r: Registro) => <>
        {r.motivo_contestacao && r.status === 'Contestada' ? <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"><b>Contestação do fiscal:</b> {String(r.motivo_contestacao)}</div> : null}
        {r.status === 'Rascunho' && <Conferencias id={id} />}
      </>}
      filhos={[{ recurso: 'itens_medicao', rotulo: 'Itens', props: emRascunho ? { extras: <IncluirProjeto id={id} /> } : { semNovo: true } }]} />
  );
}

// ================================================================ NOTAS FISCAIS
export function PaginaNotas() {
  return <PaginaCadastro recurso="notas" caminho={[{ rotulo: 'Financeiro' }, { rotulo: 'Notas fiscais' }]} />;
}

function ModalEmitida({ aberto, aoFechar, aoConfirmar }: { aberto: boolean; aoFechar: () => void; aoConfirmar: (numero: string, data: string) => void }) {
  const [numero, setNumero] = useState('');
  const [data, setData] = useState(iso(new Date()));
  return (
    <Modal aberto={aberto} aoFechar={aoFechar} titulo="Registrar nota emitida fora do sistema"
      rodape={<><Botao variante="secundario" onClick={aoFechar}>Cancelar</Botao><Botao disabled={!numero.trim()} onClick={() => aoConfirmar(numero.trim(), data)}>Registrar como autorizada</Botao></>}>
      <p className="mb-3 text-sm texto-sec">Use quando a NFS-e foi emitida direto no site da prefeitura. Ao autorizar, o sistema cria a conta a receber e marca a medição como faturada.</p>
      <div className="grid grid-cols-2 gap-3">
        <Campo rotulo="Número da nota" obrigatorio><Entrada value={numero} onChange={(e) => setNumero(e.target.value)} /></Campo>
        <Campo rotulo="Data de emissão"><Entrada type="date" value={data} onChange={(e) => setData(e.target.value)} /></Campo>
      </div>
    </Modal>
  );
}

export function DetalheNota() {
  const { id } = useParams() as { id: string };
  const { pode, sessao } = useAuth();
  const toast = useToast();
  const confirmar = useConfirmar();
  const [emitida, setEmitida] = useState<null | (() => void)>(null);
  async function status(s: string, recarregar: () => void, extra: Record<string, unknown> = {}, pedir = false) {
    if (pedir) {
      const { ok, motivo } = await confirmar({ titulo: `${s === 'Rejeitada' ? 'Registrar rejeição' : s === 'Cancelada' ? 'Cancelar a nota' : s}?`, pedirMotivo: true, perigo: true, confirmar: 'Confirmar' });
      if (!ok) return;
      extra.motivo = motivo;
    }
    try { await api.post(`/api/notas/${id}/status`, { status: s, ...extra }); toast(`Nota: ${s}`); recarregar(); } catch (e) { toast((e as Error).message, 'erro'); }
  }
  return (
    <DetalheCadastro recurso="notas" tabela="notas_fiscais"
      titulo={(r) => r.numero ? `NFS-e nº ${r.numero}` : 'Nota fiscal (rascunho)'}
      codigo={(r) => `${r.cliente_id__rotulo ?? ''}${r.contrato_id__rotulo ? ` · ${String(r.contrato_id__rotulo).split(' — ')[0]}` : ''}`}
      semEditar={(r) => r.status !== 'Rascunho'}
      numeros={(r) => [
        { rotulo: 'Valor bruto', valor: fmtMoeda(r.valor_bruto) },
        { rotulo: 'Retenções', valor: fmtMoeda(r.valor_retencoes) },
        { rotulo: 'Valor líquido', valor: fmtMoeda(r.valor_liquido) },
        { rotulo: 'Vencimento', valor: fmtData(r.vencimento) },
      ]}
      acoes={(r, recarregar) => pode('notas', 'editar') && <>
        {r.status === 'Rascunho' && <>
          <Botao onClick={() => status('Enviada à prefeitura', recarregar)}>Emitir NFS-e</Botao>
          <Botao variante="secundario" onClick={() => setEmitida(() => recarregar)}>Registrar nota emitida fora</Botao>
          <Botao variante="fantasma" onClick={() => status('Cancelada', recarregar, {}, true)}>Cancelar</Botao>
        </>}
        {r.status === 'Enviada à prefeitura' && <>
          <Botao onClick={() => setEmitida(() => recarregar)}>Registrar autorização</Botao>
          <Botao variante="secundario" onClick={() => status('Rejeitada', recarregar, {}, true)}>Registrar rejeição</Botao>
        </>}
        {r.status === 'Rejeitada' && <Botao variante="secundario" onClick={() => status('Rascunho', recarregar)}>Corrigir (voltar a rascunho)</Botao>}
        {r.status === 'Autorizada' && sessao?.usuario.perfil === 'ADM' && <Botao variante="fantasma" onClick={() => status('Cancelada', recarregar, {}, true)}>Cancelar nota</Botao>}
        <ModalEmitida aberto={!!emitida} aoFechar={() => setEmitida(null)}
          aoConfirmar={(numero, data) => { const rec = emitida!; setEmitida(null); status('Autorizada', rec, { numero, data_emissao: data }); }} />
      </>}
      cabecalhoExtra={(r) => r.motivo_rejeicao && r.status === 'Rejeitada' ? <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"><b>Rejeitada:</b> {String(r.motivo_rejeicao)}</div> : null} />
  );
}

// ================================================================ RENOVAÇÕES
export function PaginaRenovacoes() {
  return <PaginaCadastro recurso="renovacoes" caminho={[{ rotulo: 'Contratos' }, { rotulo: 'Renovações' }]} />;
}

interface Sugestao { inicio?: string; fim?: string; paginas_sugeridas?: number; valor_pagina?: number; media_mensal?: number; total_consumido?: number }

export function DetalheRenovacao() {
  const { id } = useParams() as { id: string };
  const { pode, veValores } = useAuth();
  const nav = useNavigate();
  const toast = useToast();
  const confirmar = useConfirmar();
  async function aprovar(forma: 'aditivo' | 'contrato', recarregar: () => void) {
    const { ok } = await confirmar({ titulo: forma === 'aditivo' ? 'Aprovar por termo aditivo?' : 'Aprovar com novo contrato?',
      texto: forma === 'aditivo' ? 'Cria o aditivo de prazo/quantidade com a sugestão e reativa o contrato.' : 'Abre o cadastro de novo contrato com os dados da proposta de renovação.' });
    if (!ok) return;
    try {
      const r = await api.post<{ prefill?: string; contrato_id?: string }>(`/api/renovacoes/${id}/aprovar`, { forma });
      if (r.prefill) nav(r.prefill); else { toast('Renovação aprovada: aditivo criado'); recarregar(); if (r.contrato_id) nav(`/contratos/${r.contrato_id}?aba=aditivos`); }
    } catch (e) { toast((e as Error).message, 'erro'); }
  }
  async function status(s: string, recarregar: () => void) {
    const { ok, motivo } = await confirmar({ titulo: `Marcar como "${s}"?`, pedirMotivo: s === 'Recusada', perigo: s === 'Recusada' });
    if (!ok) return;
    try { await api.post(`/api/renovacoes/${id}/status`, { status: s, motivo }); toast(`Renovação: ${s}`); recarregar(); } catch (e) { toast((e as Error).message, 'erro'); }
  }
  return (
    <DetalheCadastro recurso="renovacoes" tabela="renovacoes" abaInicial="sugestao"
      titulo={(r) => `Renovação — ${String(r.contrato_id__rotulo ?? '')}`}
      codigo={(r) => `Motivo: ${r.motivo}`}
      acoes={(r, recarregar) => ['Pendente', 'Proposta enviada'].includes(String(r.status)) && <>
        {pode('renovacoes', 'aprovar') && <><Botao onClick={() => aprovar('aditivo', recarregar)}>Aprovar por aditivo</Botao>
          <Botao variante="secundario" onClick={() => aprovar('contrato', recarregar)}>Novo contrato</Botao></>}
        {pode('renovacoes', 'editar') && <>
          {r.status === 'Pendente' && <Botao variante="secundario" onClick={() => status('Proposta enviada', recarregar)}>Proposta enviada</Botao>}
          <Botao variante="secundario" onClick={() => status('Nova licitação', recarregar)}>Haverá nova licitação</Botao>
          <Botao variante="fantasma" onClick={() => status('Recusada', recarregar)}>Recusada</Botao>
        </>}
        {r.proposta_id ? <Botao variante="fantasma" onClick={() => nav(`/propostas/${r.proposta_id}`)}>Ver proposta</Botao> : null}
      </>}
      abas={[{ id: 'sugestao', rotulo: 'Sugestão do sistema', conteudo: (r) => {
        const s = (r.sugestao ?? {}) as Sugestao;
        return (
          <Cartao titulo="Calculada a partir do consumo real (12 meses + margem) e do índice de reajuste acumulado">
            <dl className="grid gap-4 sm:grid-cols-3">
              <div><dt className="text-xs texto-sec">Nova vigência</dt><dd className="font-medium">{fmtData(s.inicio)} a {fmtData(s.fim)}</dd></div>
              <div><dt className="text-xs texto-sec">Páginas sugeridas</dt><dd className="num font-medium">{fmtNumero(s.paginas_sugeridas)}</dd></div>
              <div><dt className="text-xs texto-sec">Consumo médio mensal</dt><dd className="num font-medium">{fmtNumero(s.media_mensal)} <span className="text-xs font-normal texto-sec">(total consumido: {fmtNumero(s.total_consumido)})</span></dd></div>
              {veValores && <>
                <div><dt className="text-xs texto-sec">Valor por página (reajustado)</dt><dd className="num font-medium">{fmtMoeda(s.valor_pagina)}</dd></div>
                <div><dt className="text-xs texto-sec">Valor total estimado</dt><dd className="num font-medium">{fmtMoeda(Number(s.paginas_sugeridas ?? 0) * Number(s.valor_pagina ?? 0))}</dd></div>
              </>}
            </dl>
          </Cartao>
        );
      } }]} />
  );
}


