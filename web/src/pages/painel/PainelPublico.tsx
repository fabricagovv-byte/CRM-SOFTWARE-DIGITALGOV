// Painel público do projeto: aberto por link secreto (sem login), só leitura, para o gestor e o CEO.
import { useQuery } from '@tanstack/react-query';
import { MapPin } from 'lucide-react';
import { useParams } from 'react-router-dom';
import { fmtData, fmtNumero } from '../../lib/formato';
import { Barras } from '../../components/Graficos';

interface DadosPainel {
  titulo: string; subtitulo: string; cidade: string; uf: string; status: string; codigo: string;
  logo: string | null; logo_empresa: string | null; empresa: string; cliente: string | null;
  meta_diaria: number | null; paginas_previstas: number | null; blocos: Record<string, boolean>; atualizado_em: string;
  hoje: number; semana: number; mes: number; total: number; ultima: string | null;
  pct_contrato?: number | null; previsao_termino?: string | null;
  por_dia: { data: string; paginas: number }[];
  maquinas: { nome: string; hoje: number | null; mes: number | null }[];
  pessoas: { nome: string; funcao: string | null; hoje: number; mes: number }[];
}

async function buscar(token: string): Promise<DadosPainel> {
  const r = await fetch(`/api/publico/painel/${encodeURIComponent(token)}`, { credentials: 'omit' });
  if (r.status === 404) throw new Error('404');
  if (!r.ok) throw new Error('erro');
  return r.json();
}

function Numero({ rotulo, valor, detalhe, cor }: { rotulo: string; valor: string; detalhe?: string; cor: string }) {
  return (
    <div className={`rounded-2xl bg-gradient-to-br ${cor} p-5 text-white shadow-lg`}>
      <div className="text-sm font-medium text-white/85">{rotulo}</div>
      <div className="mt-1 text-4xl font-bold tabular-nums">{valor}</div>
      {detalhe && <div className="mt-1 text-sm text-white/85">{detalhe}</div>}
    </div>
  );
}

export function PainelPublico() {
  const { token = '' } = useParams();
  const r = useQuery({ queryKey: ['painel-publico', token], queryFn: () => buscar(token), refetchInterval: 60_000, retry: (n, e) => (e as Error).message !== '404' && n < 2 });
  if (r.error) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6 text-center">
        <div><h1 className="text-xl font-semibold text-slate-800">{(r.error as Error).message === '404' ? 'Painel indisponível' : 'Não foi possível carregar'}</h1>
          <p className="mt-2 text-slate-500">{(r.error as Error).message === '404' ? 'Este link foi desativado ou trocado. Peça o link novo a quem enviou.' : 'Tente de novo em instantes.'}</p></div>
      </div>
    );
  }
  if (!r.data) return <div className="flex min-h-screen items-center justify-center bg-slate-50 text-slate-500">Carregando…</div>;
  const d = r.data;
  const b = d.blocos ?? {};
  const ver = (k: string, padrao = true) => b[k] ?? padrao;
  const pctHoje = d.meta_diaria ? Math.round((Number(d.hoje) / d.meta_diaria) * 100) : null;
  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-indigo-50 to-violet-50 text-slate-800">
      <header className="bg-gradient-to-r from-indigo-700 via-violet-700 to-fuchsia-700 text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-4 px-6 py-5">
          {d.logo && <img src={d.logo} alt="" className="h-14 max-w-40 rounded-lg bg-white object-contain p-1.5" />}
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-bold leading-tight">{d.titulo}</h1>
            <p className="flex items-center gap-1.5 text-white/85"><MapPin className="h-4 w-4" />{d.subtitulo}{d.cliente ? ` · ${d.cliente}` : ''}</p>
          </div>
          {d.logo_empresa ? <img src={d.logo_empresa} alt={d.empresa} className="h-10 max-w-36 rounded-md bg-white object-contain p-1" />
            : <span className="text-sm font-semibold text-white/90">{d.empresa}</span>}
        </div>
      </header>
      <main className="mx-auto max-w-6xl space-y-6 px-6 py-6">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {ver('hoje') && <Numero rotulo="Páginas hoje" valor={fmtNumero(d.hoje)} detalhe={ver('meta') && d.meta_diaria ? `Meta ${fmtNumero(d.meta_diaria)} · ${pctHoje}%` : undefined} cor="from-emerald-500 to-teal-600" />}
          {ver('semana') && <Numero rotulo="Nesta semana" valor={fmtNumero(d.semana)} cor="from-sky-500 to-indigo-600" />}
          {ver('mes') && <Numero rotulo="Neste mês" valor={fmtNumero(d.mes)} cor="from-violet-500 to-purple-600" />}
          {ver('total') && <Numero rotulo="Total digitalizado" valor={fmtNumero(d.total)} detalhe={d.paginas_previstas ? `de ${fmtNumero(d.paginas_previstas)} previstas` : undefined} cor="from-orange-500 to-pink-600" />}
        </div>
        {ver('saldo', false) && d.pct_contrato != null && (
          <section className="rounded-2xl bg-white p-5 shadow-sm">
            <div className="flex flex-wrap justify-between gap-2 text-sm"><b>Contrato consumido</b>
              <span>{fmtNumero(d.pct_contrato)}%{d.previsao_termino ? ` · previsão de término ${fmtData(d.previsao_termino)}` : ''}</span></div>
            <div className="mt-2 h-3 overflow-hidden rounded-full bg-slate-100"><div className="h-full bg-gradient-to-r from-indigo-500 to-fuchsia-500" style={{ width: `${Math.min(100, Number(d.pct_contrato))}%` }} /></div>
          </section>
        )}
        {ver('grafico') && (
          <section className="rounded-2xl bg-white p-5 shadow-sm">
            <h2 className="mb-3 font-semibold">Páginas por dia — últimos 30 dias</h2>
            <Barras unidade="páginas" dados={d.por_dia.map((x) => ({ rotulo: x.data.slice(8, 10), detalhe: fmtData(x.data), valor: Number(x.paginas), meta: ver('meta') && d.meta_diaria ? d.meta_diaria : undefined }))} />
          </section>
        )}
        <div className="grid gap-6 lg:grid-cols-2">
          {ver('maquinas') && !!d.maquinas.length && (
            <section className="rounded-2xl bg-white p-5 shadow-sm">
              <h2 className="mb-3 font-semibold">Máquinas</h2>
              <table className="w-full text-sm"><thead><tr className="text-left text-xs uppercase text-slate-500"><th className="py-1">Máquina</th><th className="py-1 text-right">Hoje</th><th className="py-1 text-right">Mês</th></tr></thead>
                <tbody>{d.maquinas.map((m) => <tr key={m.nome} className="border-t border-slate-100"><td className="py-2">{m.nome}</td><td className="py-2 text-right tabular-nums">{fmtNumero(m.hoje ?? 0)}</td><td className="py-2 text-right tabular-nums">{fmtNumero(m.mes ?? 0)}</td></tr>)}</tbody></table>
            </section>
          )}
          {ver('pessoas') && !!d.pessoas.length && (
            <section className="rounded-2xl bg-white p-5 shadow-sm">
              <h2 className="mb-3 font-semibold">Equipe</h2>
              <table className="w-full text-sm"><thead><tr className="text-left text-xs uppercase text-slate-500"><th className="py-1">Pessoa</th><th className="py-1 text-right">Hoje</th><th className="py-1 text-right">Mês</th></tr></thead>
                <tbody>{d.pessoas.map((p, i) => <tr key={i} className="border-t border-slate-100"><td className="py-2">{p.nome}{p.funcao && <span className="block text-xs text-slate-500">{p.funcao}</span>}</td><td className="py-2 text-right tabular-nums">{fmtNumero(p.hoje)}</td><td className="py-2 text-right tabular-nums">{fmtNumero(p.mes)}</td></tr>)}</tbody></table>
            </section>
          )}
        </div>
        <footer className="pb-4 text-center text-xs text-slate-500">
          {d.ultima ? `Última produção em ${fmtData(d.ultima)} · ` : ''}Atualiza sozinho a cada minuto · {d.empresa}
        </footer>
      </main>
    </div>
  );
}
