// Módulo 2: Clientes (órgãos públicos e empresas), com contatos, interações, contratos, propostas e portal.
import { useQuery } from '@tanstack/react-query';
import { KeyRound } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { fmtMoeda, fmtNumero } from '../../lib/formato';
import { DetalheCadastro, PaginaCadastro, SubLista } from '../../components/Cadastro';
import { Barras } from '../../components/Graficos';
import { Lista } from '../../components/Lista';
import { Botao, Cartao, Esqueleto, Indicador, Modal, useToast } from '../../components/ui';

export function PaginaClientes() {
  return <PaginaCadastro recurso="clientes" caminho={[{ rotulo: 'Comercial' }, { rotulo: 'Clientes' }]} />;
}

function Resumo({ id }: { id: string }) {
  const { veValores } = useAuth();
  const nav = useNavigate();
  const r = useQuery({ queryKey: ['cliente-resumo', id], queryFn: () => api.get<{
    producao_mensal: { mes: string; paginas: number }[]; financeiro: { aberto: number; atrasado: number; recebido: number } | null;
  }>(`/api/clientes/${id}/resumo`) });
  if (!r.data) return <Esqueleto linhas={4} colunas={3} />;
  const f = r.data.financeiro;
  return (
    <div className="space-y-4">
      {veValores && f && (
        <div className="grid gap-3 sm:grid-cols-3">
          <Indicador rotulo="A receber" valor={fmtMoeda(f.aberto)} aoClicar={() => nav(`/receber?cliente_id=${id}`)} />
          <Indicador rotulo="Em atraso" valor={fmtMoeda(f.atrasado)} tom={Number(f.atrasado) > 0 ? 'critico' : 'ok'} aoClicar={() => nav(`/receber?cliente_id=${id}&status=Atrasada`)} />
          <Indicador rotulo="Recebido (total)" valor={fmtMoeda(f.recebido)} />
        </div>
      )}
      <Cartao titulo="Páginas digitalizadas por mês (12 meses)">
        {r.data.producao_mensal.length ? (
          <Barras unidade="páginas" dados={r.data.producao_mensal.map((m) => ({ rotulo: m.mes.slice(5) + '/' + m.mes.slice(2, 4), detalhe: m.mes, valor: Number(m.paginas) }))} />
        ) : <p className="text-sm texto-sec">Sem produção registrada para este cliente.</p>}
      </Cartao>
    </div>
  );
}

function AcessosPortal({ id }: { id: string }) {
  const toast = useToast();
  const [senha, setSenha] = useState<{ senha: string; aviso: string } | null>(null);
  return (
    <>
      <p className="mb-3 text-sm texto-sec">O fiscal ou gestor do cliente entra em <b>/portal</b> com o e-mail e a senha gerada aqui. Ele vê só os contratos, medições e faturas deste cliente.</p>
      <SubLista recurso="usuarios_portal" pai={id} aoClicarLinha={async (l) => {
        try { setSenha(await api.post(`/api/usuarios-portal/${l._id}/senha`)); } catch (e) { toast((e as Error).message, 'erro'); }
      }} />
      <p className="mt-2 flex items-center gap-1 text-xs texto-sec"><KeyRound className="h-3.5 w-3.5" /> Clique num acesso para gerar uma nova senha.</p>
      <Modal aberto={!!senha} aoFechar={() => setSenha(null)} titulo="Senha do portal" rodape={<Botao onClick={() => setSenha(null)}>Anotei</Botao>}>
        <p className="mb-2 text-sm texto-sec">{senha?.aviso}</p>
        <p className="rounded-lg bg-slate-100 p-3 text-center font-mono text-lg tracking-wider dark:bg-slate-800">{senha?.senha}</p>
      </Modal>
    </>
  );
}

export function DetalheCliente() {
  const { id } = useParams() as { id: string };
  const { pode } = useAuth();
  const nav = useNavigate();
  return (
    <DetalheCadastro recurso="clientes" tabela="clientes"
      titulo={(r) => String(r.nome_fantasia || r.razao_social)}
      codigo={(r) => `${r.codigo ?? ''} · ${r.tipo ?? ''}`}
      acoes={() => <>
        {pode('contratos', 'criar') && <Botao variante="secundario" onClick={() => nav(`/contratos/novo?cliente=${id}`)}>Novo contrato</Botao>}
        {pode('propostas', 'criar') && <Botao variante="secundario" onClick={() => nav(`/propostas?novo=1&cliente=${id}`)}>Nova proposta</Botao>}
      </>}
      abas={[
        { id: 'resumo', rotulo: 'Resumo', conteudo: () => <Resumo id={id} /> },
        { id: 'contratos', rotulo: 'Contratos', mostrar: pode('contratos'), conteudo: () => (
          <Lista id="contratos:cliente" local endpoint="/api/r/contratos" fixos={{ cliente_id: id }} aoClicarLinha={(l) => nav(`/contratos/${l._id}`)}
            vazio={{ titulo: 'Nenhum contrato com este cliente' }} />
        ) },
        { id: 'portal', rotulo: 'Portal do cliente', conteudo: () => <AcessosPortal id={id} /> },
      ]}
      filhos={[
        { recurso: 'contatos', rotulo: 'Contatos' },
        { recurso: 'interacoes', rotulo: 'Interações' },
        ...(pode('propostas') ? [{ recurso: 'propostas', rotulo: 'Propostas' }] : []),
        { recurso: 'solicitacoes', rotulo: 'Solicitações do portal' },
      ]}
      numeros={(r) => [
        { rotulo: 'CNPJ/CPF', valor: String(r.cnpj_cpf ?? '—').replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') },
        { rotulo: 'Cidade', valor: r.cidade ? `${r.cidade}/${r.uf ?? ''}` : '—' },
        ...(r.contratos_ativos != null ? [{ rotulo: 'Contratos ativos', valor: fmtNumero(r.contratos_ativos) }] : []),
      ]} />
  );
}
