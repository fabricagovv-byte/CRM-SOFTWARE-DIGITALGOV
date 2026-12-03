// Dashboard por perfil (Módulo 1). Tudo calculado no banco; os blocos de produção, contratos e
// financeiro entram conforme as etapas são liberadas.
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, KeyRound, ShieldAlert, Users } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { fmtNumero, NOMES_ACAO, tempoRelativo } from '../lib/formato';
import { Barras } from '../components/Graficos';
import { Botao, CabecalhoPagina, Cartao, ErroCaixa, Esqueleto, Etiqueta, Indicador } from '../components/ui';

interface Dados {
  perfil: string; meta_diaria_paginas: number | null; meus_acessos_hoje: number;
  usuarios?: { ativos: number; inativos: number; bloqueados: number; adm_sem_2fa: number; convidados: number };
  alteracoes_hoje?: number; falhas_login_24h?: number;
  por_perfil?: { perfil: string; n: number }[];
  atividade_recente?: { id: number; data_hora: string; usuario: string; tabela: string; acao: string; descricao: string | null }[];
  acessos_por_dia?: { dia: string; acessos: number }[];
  proximos_modulos: { nome: string; etapa: number; rota: string }[];
}

const saudacao = () => { const h = new Date().getHours(); return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'; };

export function Dashboard() {
  const { sessao } = useAuth();
  const nav = useNavigate();
  const r = useQuery({ queryKey: ['dashboard'], queryFn: () => api.get<Dados>('/api/dashboard'), refetchInterval: 60_000 });
  const u = sessao!.usuario;
  const titulo = u.perfil === 'SUPORTE' ? 'Meu dia' : u.perfil === 'GERENTE' ? 'Operação e comercial' : 'Visão geral da empresa';
  const hoje = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });

  return (
    <>
      <CabecalhoPagina titulo={titulo}>
        <p className="mt-1 text-sm texto-sec">{saudacao()}, {u.nome.split(' ')[0]} · {hoje}</p>
      </CabecalhoPagina>
      {r.error ? <ErroCaixa erro={r.error} /> : r.isLoading || !r.data ? <Esqueleto linhas={6} colunas={4} /> : (
        <div className="space-y-4">
          {r.data.usuarios && (
            <>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Indicador rotulo="Usuários ativos" valor={fmtNumero(r.data.usuarios.ativos)} icone={<Users className="h-4 w-4" />}
                  detalhe={r.data.por_perfil?.map((p) => `${p.n} ${p.perfil}`).join(' · ')} aoClicar={() => nav('/usuarios?situacao=Ativo')} />
                <Indicador rotulo="Aguardando 1º acesso" valor={fmtNumero(r.data.usuarios.convidados)} icone={<KeyRound className="h-4 w-4" />}
                  tom={r.data.usuarios.convidados ? 'alerta' : undefined} aoClicar={() => nav('/usuarios?situacao=Convidado')} />
                <Indicador rotulo="Falhas de login (24 h)" valor={fmtNumero(r.data.falhas_login_24h)} icone={<ShieldAlert className="h-4 w-4" />}
                  tom={r.data.falhas_login_24h ? 'alerta' : 'ok'} detalhe={r.data.usuarios.bloqueados ? `${r.data.usuarios.bloqueados} bloqueado(s)` : 'Nenhum bloqueado'}
                  aoClicar={() => nav('/auditoria?acao=login_falha')} />
                <Indicador rotulo="Alterações hoje" valor={fmtNumero(r.data.alteracoes_hoje)} detalhe="Registradas na auditoria"
                  aoClicar={() => nav(`/auditoria?de=${new Date().toISOString().slice(0, 10)}`)} />
              </div>
              {r.data.usuarios.adm_sem_2fa > 0 && (
                <div className="flex items-center gap-2 rounded-lg border border-orange-200 bg-orange-50 px-4 py-3 text-sm text-orange-800 dark:border-orange-900 dark:bg-orange-950 dark:text-orange-200">
                  <AlertTriangle className="h-4 w-4 shrink-0" /> {r.data.usuarios.adm_sem_2fa} administrador(es) ainda sem 2 fatores — será exigido no próximo acesso.
                </div>
              )}
              <div className="grid gap-4 lg:grid-cols-5">
                <Cartao titulo="Acessos ao sistema por dia (últimos 14 dias)" className="lg:col-span-3">
                  <Barras unidade="acesso(s)" aoClicar={(p) => nav(`/auditoria?acao=login&de=${p.detalhe}&ate=${p.detalhe}`)}
                    dados={(r.data.acessos_por_dia ?? []).map((d) => ({ rotulo: d.dia.slice(8, 10), detalhe: d.dia, valor: d.acessos }))} />
                </Cartao>
                <Cartao titulo="Atividade recente" className="lg:col-span-2" acoes={<Botao variante="fantasma" tamanho="sm" onClick={() => nav('/auditoria')}>Ver auditoria</Botao>}>
                  <ul className="space-y-2.5 text-sm">
                    {r.data.atividade_recente?.map((a) => (
                      <li key={a.id} className="flex items-start justify-between gap-3">
                        <span className="min-w-0"><Etiqueta>{NOMES_ACAO[a.acao] ?? a.acao}</Etiqueta> <b className="font-medium">{a.usuario}</b>
                          <span className="block truncate text-xs texto-sec">{a.tabela}{a.descricao ? ` · ${a.descricao}` : ''}</span></span>
                        <span className="shrink-0 text-xs texto-sec">{tempoRelativo(a.data_hora)}</span>
                      </li>
                    ))}
                  </ul>
                </Cartao>
              </div>
            </>
          )}
          {u.perfil === 'SUPORTE' && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Indicador rotulo="Minha meta diária" valor={u.meta_diaria_paginas ? `${fmtNumero(u.meta_diaria_paginas)} páginas` : 'Não definida'}
                detalhe="A produção de hoje aparece aqui quando o módulo Produção for liberado (etapa 5)." />
              <Indicador rotulo="Meus acessos hoje" valor={fmtNumero(r.data.meus_acessos_hoje)} />
            </div>
          )}
          {r.data.proximos_modulos.length > 0 && (
            <Cartao titulo="Próximos módulos do seu perfil">
              <p className="mb-3 text-sm texto-sec">O sistema está sendo entregue por etapas. Os indicadores de produção, contratos e financeiro entram neste painel conforme cada módulo é liberado.</p>
              <div className="flex flex-wrap gap-2">
                {r.data.proximos_modulos.map((m) => (
                  <span key={m.rota} className="rounded-full border border-borda px-3 py-1 text-xs dark:border-slate-700">{m.nome} <span className="texto-sec">· etapa {m.etapa}</span></span>
                ))}
              </div>
            </Cartao>
          )}
        </div>
      )}
    </>
  );
}
