// Módulo 11: Financeiro — contas a receber/pagar, bancos e conciliação, fluxo de caixa e DRE.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeftRight, Check, Plus, Trash2, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { fmtData, fmtMoeda } from '../../lib/formato';
import { DetalheCadastro, lerNumero, PaginaCadastro, type Registro } from '../../components/Cadastro';
import { Linhas } from '../../components/Graficos';
import { SelecaoRef } from '../../components/SelecaoRef';
import {
  Abas, Botao, CabecalhoPagina, Campo, Cartao, cx, Entrada, ErroCaixa, Esqueleto, Indicador, Modal, Selecao, useConfirmar, useToast, Vazio,
} from '../../components/ui';
import { TabelaSimples } from '../operacao/Operacao';

const hoje = () => new Date().toISOString().slice(0, 10);

function useAbaUrl(padrao: string): [string, (a: string) => void] {
  const [p, setP] = useSearchParams();
  return [p.get('aba') ?? padrao, (a) => setP(new URLSearchParams({ aba: a }), { replace: true })];
}

// ---------------------------------------------------------------- baixa (recebimento / pagamento)
function ModalBaixa({ aberto, aoFechar, titulo, sugerido, aoConfirmar }: {
  aberto: boolean; aoFechar: () => void; titulo: string; sugerido: number;
  aoConfirmar: (d: { conta_bancaria_id: string; data: string; valor: number; juros: number; multa: number; desconto: number }) => Promise<void>;
}) {
  const [conta, setConta] = useState<string | null>(null);
  const [data, setData] = useState(hoje());
  const [v, setV] = useState({ valor: String(sugerido).replace('.', ','), juros: '', multa: '', desconto: '' });
  const [enviando, setEnviando] = useState(false);
  const n = (s: string) => lerNumero(s) ?? 0;
  return (
    <Modal aberto={aberto} aoFechar={aoFechar} titulo={titulo}
      rodape={<><Botao variante="secundario" onClick={aoFechar}>Cancelar</Botao>
        <Botao carregando={enviando} disabled={!conta || !(n(v.valor) > 0)} onClick={async () => {
          setEnviando(true);
          try { await aoConfirmar({ conta_bancaria_id: conta!, data, valor: n(v.valor), juros: n(v.juros), multa: n(v.multa), desconto: n(v.desconto) }); aoFechar(); } finally { setEnviando(false); }
        }}>Confirmar</Botao></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Campo rotulo="Conta bancária" obrigatorio className="sm:col-span-2"><SelecaoRef recurso="contas_bancarias" valor={conta} onChange={setConta} /></Campo>
        <Campo rotulo="Data"><Entrada type="date" value={data} onChange={(e) => setData(e.target.value)} /></Campo>
        <Campo rotulo="Valor (R$)" obrigatorio ajuda="Pode ser parcial"><Entrada inputMode="decimal" className="num text-right" value={v.valor} onChange={(e) => setV({ ...v, valor: e.target.value })} /></Campo>
        <Campo rotulo="Juros (R$)"><Entrada inputMode="decimal" className="num text-right" value={v.juros} onChange={(e) => setV({ ...v, juros: e.target.value })} /></Campo>
        <Campo rotulo="Multa (R$)"><Entrada inputMode="decimal" className="num text-right" value={v.multa} onChange={(e) => setV({ ...v, multa: e.target.value })} /></Campo>
        <Campo rotulo="Desconto (R$)"><Entrada inputMode="decimal" className="num text-right" value={v.desconto} onChange={(e) => setV({ ...v, desconto: e.target.value })} /></Campo>
      </div>
    </Modal>
  );
}

// ================================================================ CONTAS A RECEBER
export function PaginaReceber() {
  const [aba, setAba] = useAbaUrl('contas');
  const { pode } = useAuth();
  return (
    <>
      <CabecalhoPagina titulo="Contas a receber" caminho={[{ rotulo: 'Financeiro' }, { rotulo: 'Contas a receber' }]} />
      <div className="mb-4"><Abas ativa={aba} onChange={setAba} abas={[{ id: 'contas', rotulo: 'Contas' }, { id: 'regua', rotulo: 'Régua de cobrança', desabilitada: !pode('receber', 'editar') }]} /></div>
      {aba === 'regua' ? (
        <>
          <p className="mb-3 text-sm texto-sec">Lembretes automáticos por e-mail antes e depois do vencimento (dias negativos = antes). O envio usa o SMTP das Configurações.</p>
          <PaginaCadastro key="regua" recurso="regua" titulo="" />
        </>
      ) : <PaginaCadastro key="receber" recurso="receber" titulo="" />}
    </>
  );
}

function ModalRenegociar({ aberto, aoFechar, id, aoFeito }: { aberto: boolean; aoFechar: () => void; id: string; aoFeito: () => void }) {
  const toast = useToast();
  const [parcelas, setParcelas] = useState('3');
  const [venc, setVenc] = useState(new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10));
  const [motivo, setMotivo] = useState('');
  return (
    <Modal aberto={aberto} aoFechar={aoFechar} titulo="Renegociar em parcelas"
      rodape={<><Botao variante="secundario" onClick={aoFechar}>Cancelar</Botao><Botao disabled={motivo.trim().length < 3} onClick={async () => {
        try { await api.post(`/api/receber/${id}/renegociar`, { parcelas: Number(parcelas), primeiro_vencimento: venc, motivo }); toast('Renegociada: parcelas criadas'); aoFechar(); aoFeito(); }
        catch (e) { toast((e as Error).message, 'erro'); }
      }}>Renegociar</Botao></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Campo rotulo="Parcelas"><Entrada inputMode="numeric" value={parcelas} onChange={(e) => setParcelas(e.target.value.replace(/\D/g, ''))} /></Campo>
        <Campo rotulo="Primeiro vencimento"><Entrada type="date" value={venc} onChange={(e) => setVenc(e.target.value)} /></Campo>
        <Campo rotulo="Motivo" obrigatorio className="sm:col-span-2"><Entrada value={motivo} onChange={(e) => setMotivo(e.target.value)} /></Campo>
      </div>
    </Modal>
  );
}

export function DetalheReceber() {
  const { id } = useParams() as { id: string };
  const { pode } = useAuth();
  const toast = useToast();
  const [baixa, setBaixa] = useState<null | (() => void)>(null);
  const [reneg, setReneg] = useState<null | (() => void)>(null);
  const [saldo, setSaldo] = useState(0);
  const nav = useNavigate();
  return (
    <DetalheCadastro recurso="receber" tabela="contas_receber"
      titulo={(r) => String(r.descricao)}
      codigo={(r) => String(r.cliente_id__rotulo ?? '')}
      status={(r) => <StatusConta r={r} />}
      numeros={(r) => [
        { rotulo: 'Valor líquido', valor: fmtMoeda(r.valor_liquido) },
        { rotulo: 'Recebido', valor: fmtMoeda(r.recebido) },
        { rotulo: 'Em aberto', valor: fmtMoeda(Number(r.valor_liquido) - Number(r.recebido)) },
        { rotulo: 'Vencimento', valor: fmtData(r.vencimento) },
      ]}
      acoes={(r, recarregar) => pode('receber', 'editar') && ['Aberta', 'Paga parcial'].includes(String(r.status)) && <>
        <Botao onClick={() => { setSaldo(Math.round((Number(r.valor_liquido) - Number(r.recebido)) * 100) / 100); setBaixa(() => recarregar); }}>Registrar recebimento</Botao>
        <Botao variante="secundario" onClick={() => setReneg(() => () => { recarregar(); nav('/receber'); })}>Renegociar</Botao>
        {baixa && <ModalBaixa aberto titulo="Registrar recebimento" sugerido={saldo} aoFechar={() => setBaixa(null)}
          aoConfirmar={async (d) => { try { await api.post(`/api/receber/${id}/baixa`, d); toast('Recebimento registrado'); baixa(); } catch (e) { toast((e as Error).message, 'erro'); throw e; } }} />}
        {reneg && <ModalRenegociar aberto id={id} aoFechar={() => setReneg(null)} aoFeito={reneg} />}
      </>} />
  );
}

function StatusConta({ r }: { r: Registro }) {
  const atrasada = ['Aberta', 'Paga parcial'].includes(String(r.status)) && String(r.vencimento) < hoje();
  return <span className={cx('inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset',
    atrasada ? 'bg-red-50 text-red-700 ring-red-600/20' : r.status === 'Paga' ? 'bg-emerald-50 text-emerald-700 ring-emerald-600/20' : 'bg-blue-50 text-blue-700 ring-blue-600/20')}>
    {atrasada ? 'Atrasada' : String(r.status)}</span>;
}

// ================================================================ CONTAS A PAGAR
export function PaginaPagar() {
  const [aba, setAba] = useAbaUrl('contas');
  return (
    <>
      <CabecalhoPagina titulo="Contas a pagar" caminho={[{ rotulo: 'Financeiro' }, { rotulo: 'Contas a pagar' }]} />
      <div className="mb-4"><Abas ativa={aba} onChange={setAba} abas={[
        { id: 'contas', rotulo: 'Contas' }, { id: 'fornecedores', rotulo: 'Fornecedores' }, { id: 'categorias', rotulo: 'Categorias' }, { id: 'centros_custo', rotulo: 'Centros de custo' },
      ]} /></div>
      <PaginaCadastro key={aba} recurso={aba === 'contas' ? 'pagar' : aba} titulo="" />
    </>
  );
}

function ModalRateio({ aberto, aoFechar, id, aoFeito }: { aberto: boolean; aoFechar: () => void; id: string; aoFeito: () => void }) {
  const toast = useToast();
  const [itens, setItens] = useState<{ centro: string | null; pct: string }[]>([{ centro: null, pct: '100' }]);
  const soma = itens.reduce((s, i) => s + (lerNumero(i.pct) ?? 0), 0);
  return (
    <Modal aberto={aberto} aoFechar={aoFechar} titulo="Rateio por centro de custo"
      rodape={<><span className={cx('mr-auto self-center text-sm num', soma > 100 ? 'text-red-600' : 'texto-sec')}>Total: {soma}%</span>
        <Botao variante="secundario" onClick={aoFechar}>Cancelar</Botao>
        <Botao disabled={soma > 100 || itens.some((i) => !i.centro)} onClick={async () => {
          try { await api.put(`/api/pagar/${id}/rateios`, itens.map((i) => ({ centro_custo_id: i.centro, percentual: lerNumero(i.pct) }))); toast('Rateio salvo'); aoFechar(); aoFeito(); }
          catch (e) { toast((e as Error).message, 'erro'); }
        }}>Salvar rateio</Botao></>}>
      <div className="space-y-2">
        {itens.map((it, i) => (
          <div key={i} className="flex gap-2">
            <div className="flex-1"><SelecaoRef recurso="centros_custo" valor={it.centro} onChange={(v) => setItens(itens.map((x, j) => (j === i ? { ...x, centro: v } : x)))} /></div>
            <Entrada className="w-24 num text-right" value={it.pct} onChange={(e) => setItens(itens.map((x, j) => (j === i ? { ...x, pct: e.target.value } : x)))} aria-label="Percentual" />
            <Botao variante="fantasma" onClick={() => setItens(itens.filter((_, j) => j !== i))} aria-label="Remover"><Trash2 className="h-4 w-4" /></Botao>
          </div>
        ))}
        <Botao variante="secundario" tamanho="sm" icone={<Plus className="h-4 w-4" />} onClick={() => setItens([...itens, { centro: null, pct: '' }])}>Adicionar centro</Botao>
      </div>
    </Modal>
  );
}

export function DetalhePagar() {
  const { id } = useParams() as { id: string };
  const { pode } = useAuth();
  const toast = useToast();
  const confirmar = useConfirmar();
  const [baixa, setBaixa] = useState<null | (() => void)>(null);
  const [rateio, setRateio] = useState<null | (() => void)>(null);
  const [saldo, setSaldo] = useState(0);
  return (
    <DetalheCadastro recurso="pagar" tabela="contas_pagar"
      titulo={(r) => String(r.descricao)}
      codigo={(r) => String(r.fornecedor_id__rotulo ?? '')}
      status={(r) => <><StatusConta r={r} />{!r.aprovado_em && r.status === 'Aberta' && <span className="ml-1 rounded-full bg-yellow-50 px-2 py-0.5 text-xs font-medium text-yellow-800 ring-1 ring-inset ring-yellow-600/30">Aguardando aprovação</span>}</>}
      numeros={(r) => [
        { rotulo: 'Valor', valor: fmtMoeda(r.valor) },
        { rotulo: 'Pago', valor: fmtMoeda(r.pago) },
        { rotulo: 'Vencimento', valor: fmtData(r.vencimento) },
        { rotulo: 'Rateio', valor: <span className="text-sm">{Array.isArray(r.rateios) && r.rateios.length ? (r.rateios as { centro: string; percentual: number }[]).map((x) => `${x.centro} ${x.percentual}%`).join(' · ') : 'Sem rateio'}</span> },
      ]}
      acoes={(r, recarregar) => r.status === 'Aberta' && <>
        {!r.aprovado_em && pode('pagar', 'aprovar') && <Botao icone={<Check className="h-4 w-4" />} onClick={async () => {
          try { await api.post(`/api/pagar/${id}/aprovar`); toast('Conta aprovada'); recarregar(); } catch (e) { toast((e as Error).message, 'erro'); }
        }}>Aprovar</Botao>}
        {!!r.aprovado_em && pode('pagar', 'editar') && <Botao onClick={() => { setSaldo(Math.round((Number(r.valor) - Number(r.pago)) * 100) / 100); setBaixa(() => recarregar); }}>Registrar pagamento</Botao>}
        {pode('pagar', 'editar') && <Botao variante="secundario" onClick={() => setRateio(() => recarregar)}>Rateio</Botao>}
        {pode('pagar', 'editar') && Number(r.pago) === 0 && <Botao variante="fantasma" onClick={async () => {
          const { ok, motivo } = await confirmar({ titulo: 'Cancelar esta conta?', pedirMotivo: true, perigo: true, confirmar: 'Cancelar conta' });
          if (!ok) return;
          try { await api.post(`/api/pagar/${id}/cancelar`, { motivo }); toast('Conta cancelada'); recarregar(); } catch (e) { toast((e as Error).message, 'erro'); }
        }}>Cancelar</Botao>}
        {baixa && <ModalBaixa aberto titulo="Registrar pagamento" sugerido={saldo} aoFechar={() => setBaixa(null)}
          aoConfirmar={async (d) => { try { await api.post(`/api/pagar/${id}/baixa`, d); toast('Pagamento registrado'); baixa(); } catch (e) { toast((e as Error).message, 'erro'); throw e; } }} />}
        {rateio && <ModalRateio aberto id={id} aoFechar={() => setRateio(null)} aoFeito={rateio} />}
      </>} />
  );
}

// ================================================================ BANCOS
interface LinhaExtrato { id: string; data: string; valor: number; descricao: string; sugestoes: { tipo: 'movimento' | 'receber' | 'pagar'; id: string; descricao: string; valor: number; data: string }[] }

function Conciliacao() {
  const toast = useToast();
  const qc = useQueryClient();
  const [conta, setConta] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const r = useQuery({ queryKey: ['conciliacao', conta], enabled: !!conta, queryFn: () => api.get<LinhaExtrato[]>(`/api/bancos/${conta}/conciliacao`) });
  async function enviar(f: File) {
    const fd = new FormData(); fd.append('arquivo', f);
    try { const x = await api.post<{ lidos: number; novos: number; repetidos: number }>(`/api/bancos/${conta}/extrato`, fd); toast(`${x.lidos} lançamentos lidos: ${x.novos} novos, ${x.repetidos} já importados`); r.refetch(); }
    catch (e) { toast((e as Error).message, 'erro'); }
  }
  async function conciliar(linha: string, tipo: string, alvo?: string) {
    try { await api.post('/api/bancos/conciliar', { linha_id: linha, tipo, alvo_id: alvo }); r.refetch(); qc.invalidateQueries({ queryKey: ['lista'] }); }
    catch (e) { toast((e as Error).message, 'erro'); }
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <Campo rotulo="Conta bancária" className="w-80"><SelecaoRef recurso="contas_bancarias" valor={conta} onChange={setConta} /></Campo>
        <Botao variante="secundario" icone={<Upload className="h-4 w-4" />} disabled={!conta} onClick={() => input.current?.click()}>Importar extrato (OFX ou CSV)</Botao>
        <input ref={input} type="file" accept=".ofx,.csv,.txt" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) enviar(f); e.target.value = ''; }} />
      </div>
      {!conta ? <p className="text-sm texto-sec">Escolha a conta para ver os lançamentos do extrato ainda não conciliados.</p>
        : r.error ? <ErroCaixa erro={r.error} /> : !r.data ? <Esqueleto linhas={4} colunas={4} />
        : !r.data.length ? <div className="cartao"><Vazio titulo="Tudo conciliado" texto="Importe um novo extrato para continuar." /></div>
        : (
          <ul className="space-y-2">
            {r.data.map((l) => (
              <li key={l.id} className="cartao p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div><b className="num">{fmtData(l.data)}</b> · {l.descricao}</div>
                  <b className={cx('num', Number(l.valor) < 0 ? 'text-red-600' : 'text-emerald-700')}>{fmtMoeda(l.valor)}</b>
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {l.sugestoes.map((s) => (
                    <Botao key={s.tipo + s.id} tamanho="sm" icone={<Check className="h-3.5 w-3.5" />} onClick={() => conciliar(l.id, s.tipo, s.id)}>
                      {s.tipo === 'movimento' ? 'Lançamento' : s.tipo === 'receber' ? 'Recebimento' : 'Pagamento'}: {s.descricao} ({fmtData(s.data)})
                    </Botao>
                  ))}
                  <Botao tamanho="sm" variante="secundario" onClick={() => conciliar(l.id, 'novo')}>{Number(l.valor) < 0 ? 'Lançar como tarifa' : 'Lançar como ajuste'}</Botao>
                  <Botao tamanho="sm" variante="fantasma" onClick={() => conciliar(l.id, 'ignorar')}>Ignorar</Botao>
                </div>
              </li>
            ))}
          </ul>
        )}
    </div>
  );
}

function ModalTransferencia({ aberto, aoFechar }: { aberto: boolean; aoFechar: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [de, setDe] = useState<string | null>(null);
  const [para, setPara] = useState<string | null>(null);
  const [valor, setValor] = useState('');
  const [data, setData] = useState(hoje());
  return (
    <Modal aberto={aberto} aoFechar={aoFechar} titulo="Transferência entre contas"
      rodape={<><Botao variante="secundario" onClick={aoFechar}>Cancelar</Botao><Botao disabled={!de || !para || !(lerNumero(valor)! > 0)} onClick={async () => {
        try { await api.post('/api/bancos/transferencia', { de, para, data, valor: lerNumero(valor) }); toast('Transferência registrada'); qc.invalidateQueries({ queryKey: ['lista'] }); aoFechar(); }
        catch (e) { toast((e as Error).message, 'erro'); }
      }}>Transferir</Botao></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Campo rotulo="De"><SelecaoRef recurso="contas_bancarias" valor={de} onChange={setDe} /></Campo>
        <Campo rotulo="Para"><SelecaoRef recurso="contas_bancarias" valor={para} onChange={setPara} /></Campo>
        <Campo rotulo="Valor (R$)"><Entrada inputMode="decimal" className="num text-right" value={valor} onChange={(e) => setValor(e.target.value)} /></Campo>
        <Campo rotulo="Data"><Entrada type="date" value={data} onChange={(e) => setData(e.target.value)} /></Campo>
      </div>
    </Modal>
  );
}

export function PaginaBancos() {
  const [aba, setAba] = useAbaUrl('contas');
  const { pode } = useAuth();
  const [transf, setTransf] = useState(false);
  return (
    <>
      <CabecalhoPagina titulo="Bancos" caminho={[{ rotulo: 'Financeiro' }, { rotulo: 'Bancos' }]}
        acoes={pode('bancos', 'criar') && <Botao variante="secundario" icone={<ArrowLeftRight className="h-4 w-4" />} onClick={() => setTransf(true)}>Transferência</Botao>} />
      <div className="mb-4"><Abas ativa={aba} onChange={setAba} abas={[{ id: 'contas', rotulo: 'Contas' }, { id: 'movimentos', rotulo: 'Movimentos' }, { id: 'conciliacao', rotulo: 'Conciliação' }]} /></div>
      {aba === 'conciliacao' ? <Conciliacao /> : <PaginaCadastro key={aba} recurso={aba === 'contas' ? 'contas_bancarias' : 'movimentos'} titulo="" />}
      <ModalTransferencia aberto={transf} aoFechar={() => setTransf(false)} />
    </>
  );
}

// ================================================================ FLUXO DE CAIXA
export function PaginaCaixa() {
  const [dias, setDias] = useState(90);
  const nav = useNavigate();
  const f = useQuery({ queryKey: ['fluxo', dias], queryFn: () => api.get<{ dias: { dia: string; entradas: number; saidas: number; saldo: number }[]; contas: { id: string; banco: string; descricao: string | null; saldo: number }[] }>(`/api/financeiro/fluxo?dias=${dias}`) });
  const ind = useQuery({ queryKey: ['indicadores-fin'], queryFn: () => api.get<Record<string, number>>('/api/financeiro/indicadores') });
  const i = ind.data ?? {};
  const negativo = f.data?.dias.find((d) => Number(d.saldo) < 0);
  return (
    <>
      <CabecalhoPagina titulo="Fluxo de caixa" caminho={[{ rotulo: 'Financeiro' }, { rotulo: 'Fluxo de caixa' }]}
        acoes={<Selecao className="w-auto" value={dias} onChange={(e) => setDias(Number(e.target.value))}>{[30, 60, 90, 180, 365].map((d) => <option key={d} value={d}>Próximos {d} dias</option>)}</Selecao>} />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Indicador rotulo="Saldo em bancos" valor={fmtMoeda(i.saldo_bancos)} aoClicar={() => nav('/bancos')} />
        <Indicador rotulo="A receber (30 dias)" valor={fmtMoeda(i.a_receber_30d)} detalhe={`Vencido: ${fmtMoeda(i.vencido)}`} tom={Number(i.vencido) > 0 ? 'alerta' : undefined} aoClicar={() => nav('/receber')} />
        <Indicador rotulo="A pagar (30 dias)" valor={fmtMoeda(i.a_pagar_30d)} detalhe={i.aguardando_aprovacao ? `${i.aguardando_aprovacao} aguardando aprovação` : undefined} aoClicar={() => nav('/pagar')} />
        <Indicador rotulo="Prazo médio de recebimento" valor={i.prazo_medio_recebimento != null ? `${i.prazo_medio_recebimento} dias` : '—'} />
      </div>
      {negativo && <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">O saldo projetado fica negativo em <b>{fmtData(negativo.dia.slice(0, 10))}</b> ({fmtMoeda(negativo.saldo)}).</div>}
      {f.error ? <ErroCaixa erro={f.error} /> : !f.data ? <Esqueleto linhas={6} colunas={3} /> : (
        <div className="grid gap-4 lg:grid-cols-3">
          <Cartao titulo="Saldo projetado (contas a receber e a pagar em aberto)" className="lg:col-span-2">
            <Linhas rotulos={f.data.dias.map((d) => fmtData(d.dia.slice(0, 10)).slice(0, 5))} formatar={(v) => fmtMoeda(v).replace(',00', '')}
              series={[{ nome: 'Saldo projetado', valores: f.data.dias.map((d) => Number(d.saldo)) }]} />
          </Cartao>
          <Cartao titulo="Saldo por conta" corpo={false}>
            <TabelaSimples cabecalho={['Conta', 'Saldo']} linhas={f.data.contas.map((c) => [c.descricao || c.banco, fmtMoeda(c.saldo)])} />
          </Cartao>
          <Cartao titulo="Próximos dias com movimento" corpo={false} className="lg:col-span-3">
            <TabelaSimples cabecalho={['Dia', 'Entradas', 'Saídas', 'Saldo']}
              linhas={f.data.dias.filter((d) => Number(d.entradas) || Number(d.saidas)).slice(0, 30).map((d) => [fmtData(d.dia.slice(0, 10)), fmtMoeda(d.entradas), fmtMoeda(d.saidas),
                <span key="s" className={cx(Number(d.saldo) < 0 && 'text-red-600')}>{fmtMoeda(d.saldo)}</span>])} />
          </Cartao>
        </div>
      )}
    </>
  );
}

// ================================================================ DRE e margem
const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

export function PaginaDre() {
  const [ano, setAno] = useState(new Date().getFullYear());
  const { pode } = useAuth();
  const nav = useNavigate();
  const r = useQuery({ queryKey: ['dre', ano], queryFn: () => api.get<{ grupo: string; categoria: string; mes: string; valor: number }[]>(`/api/financeiro/dre?ano=${ano}`) });
  const m = useQuery({ queryKey: ['margem'], enabled: pode('contratos', 'aprovar'), queryFn: () => api.get<{ id: string; codigo: string; numero: string; cliente: string; receita: number; impostos: number; custos: number; margem: number; margem_pct: number | null; margem_minima: number }[]>('/api/financeiro/margem') });
  const linhas = r.data ?? [];
  const grupos = [...new Set(linhas.map((l) => l.grupo))].sort((a, b) => ordem(a) - ordem(b));
  const somaMes = (f: (l: (typeof linhas)[number]) => boolean, mes: number) => linhas.filter((l) => f(l) && Number(l.mes) === mes + 1).reduce((s, l) => s + Number(l.valor), 0);
  const celulas = (f: (l: (typeof linhas)[number]) => boolean) => [...MESES.map((_, i) => somaMes(f, i)), linhas.filter(f).reduce((s, l) => s + Number(l.valor), 0)];
  const fmt = (v: number) => (v ? fmtMoeda(v).replace('R$', '').trim() : '—');
  return (
    <>
      <CabecalhoPagina titulo="DRE" caminho={[{ rotulo: 'Financeiro' }, { rotulo: 'DRE' }]}
        acoes={<Selecao className="w-auto" value={ano} onChange={(e) => setAno(Number(e.target.value))}>{[0, 1, 2].map((k) => new Date().getFullYear() - k).map((a) => <option key={a}>{a}</option>)}</Selecao>} />
      <Cartao titulo={`Demonstração de resultado — ${ano} (regime de competência, R$)`} corpo={false}>
        {r.error ? <div className="p-4"><ErroCaixa erro={r.error} /></div> : !r.data ? <Esqueleto linhas={8} colunas={6} /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead><tr className="border-b border-borda bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-900/60">
                <th className="sticky left-0 bg-inherit px-3 py-2 text-left font-medium">Conta</th>
                {MESES.map((x) => <th key={x} className="px-2 py-2 text-right font-medium">{x}</th>)}<th className="px-3 py-2 text-right font-medium">Ano</th>
              </tr></thead>
              <tbody>
                {grupos.map((g) => (
                  <GrupoDre key={g} grupo={g} categorias={[...new Set(linhas.filter((l) => l.grupo === g).map((l) => l.categoria))]} celulas={celulas} fmt={fmt} />
                ))}
                <tr className="border-t-2 border-slate-300 font-semibold dark:border-slate-600">
                  <td className="sticky left-0 bg-white px-3 py-2 dark:bg-slate-900">Resultado</td>
                  {celulas(() => true).map((v, i) => <td key={i} className={cx('num px-2 py-2 text-right', v < 0 && 'text-red-600')}>{fmt(v)}</td>)}
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </Cartao>
      {m.data && (
        <Cartao titulo="Margem por contrato" corpo={false} className="mt-4">
          <TabelaSimples cabecalho={['Contrato', 'Cliente', 'Receita', 'Impostos', 'Custos', 'Margem', 'Margem %']} direita={[2, 3, 4, 5, 6]}
            aoClicar={(i) => nav(`/contratos/${m.data![i].id}`)}
            linhas={m.data.map((c) => [`${c.codigo} · ${c.numero}`, c.cliente, fmtMoeda(c.receita), fmtMoeda(c.impostos), fmtMoeda(c.custos), fmtMoeda(c.margem),
              <span key="p" className={cx(c.margem_pct != null && c.margem_pct < c.margem_minima && 'font-medium text-red-600')}>{c.margem_pct == null ? '—' : `${c.margem_pct}%`}</span>])} />
        </Cartao>
      )}
    </>
  );
}
function ordem(g: string) { return g === 'Receita bruta' ? 0 : g === 'Impostos sobre receita' ? 1 : g === 'Resultado financeiro' ? 9 : 5; }

function GrupoDre({ grupo, categorias, celulas, fmt }: { grupo: string; categorias: string[]; celulas: (f: (l: { grupo: string; categoria: string }) => boolean) => number[]; fmt: (v: number) => string }) {
  const [aberto, setAberto] = useState(grupo !== 'Receita bruta' && categorias.length > 1);
  return (
    <>
      <tr className="cursor-pointer border-b border-borda bg-slate-50/50 font-medium hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900/30" onClick={() => setAberto(!aberto)}>
        <td className="sticky left-0 bg-inherit px-3 py-2">{aberto ? '▾' : '▸'} {grupo}</td>
        {celulas((l) => l.grupo === grupo).map((v, i) => <td key={i} className="num px-2 py-2 text-right">{fmt(v)}</td>)}
      </tr>
      {aberto && categorias.map((c) => (
        <tr key={c} className="border-b border-borda dark:border-slate-800">
          <td className="sticky left-0 bg-white py-1.5 pl-7 pr-3 texto-sec dark:bg-slate-900">{c}</td>
          {celulas((l) => l.grupo === grupo && l.categoria === c).map((v, i) => <td key={i} className="num px-2 py-1.5 text-right texto-sec">{fmt(v)}</td>)}
        </tr>
      ))}
    </>
  );
}
