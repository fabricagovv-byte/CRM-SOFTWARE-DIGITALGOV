// Agendador das rotinas automáticas (A.7). Roda dentro do servidor; desligue com AGENDADOR=off
// (testes, ou quando houver mais de uma instância: só uma deve agendar).
// As regras ficam no banco (app.rotina_*); aqui só se decide QUANDO rodar e se faz o que precisa de rede (radar, e-mail).
import type { FastifyBaseLogger } from 'fastify';
import { semContexto } from './db.js';
import { enviarEmail } from './lib/email.js';
import { executarRadar } from './lib/radar.js';
import { executarRelatorio, relatorioExcel, esc } from './routes/relatorios.js';

type Tarefa = { nome: string; intervaloMin: number; executar: () => Promise<string> };

const rotina = (nome: string) => () => semContexto(async (c) => (await c.query(`select app.executar_rotina($1) r`, [nome])).rows[0].r as string);

async function registrar(nome: string, inicio: Date, resultado: string | null, erro: string | null) {
  await semContexto((c) => c.query(`select app.registrar_execucao($1, $2, $3, $4)`, [nome, inicio, resultado, erro])).catch(() => {});
}

async function radar() {
  const r = await semContexto((c) => executarRadar(c));
  return r.map((x) => `${x.fonte}: ${x.erro ?? `${x.novas} novas`}`).join('; ') || 'nenhuma fonte ativa';
}

async function relatoriosAgendados() {
  const devidos = await semContexto(async (c) => (await c.query(`select id, relatorio, frequencia, filtros, destinatarios from app.agendamentos_devidos()`)).rows);
  const res: string[] = [];
  for (const a of devidos) {
    try {
      const msg = await semContexto(async (c) => {
        await c.query(`select app.contexto_agendamento($1)`, [a.id]);
        const u = (await c.query(`select id, nome, app.perfil() perfil from usuarios where id = app.usuario_id()`)).rows[0];
        const fim = new Date().toISOString().slice(0, 10);
        const dias = a.frequencia === 'Diário' ? 1 : a.frequencia === 'Semanal' ? 7 : 30;
        const inicio = new Date(Date.now() - (dias - 1) * 86400_000).toISOString().slice(0, 10);
        const dados = await executarRelatorio(c, u, a.relatorio,
          { inicio, fim, cliente: null, contrato: null, operador: null, maquina: null, ...(a.filtros ?? {}) });
        const envio = await enviarEmail(c, String(a.destinatarios).split(/[,;\s]+/), `Relatório agendado: ${dados.relatorio.nome}`,
          `<p>Relatório <b>${esc(dados.relatorio.nome)}</b> de ${inicio.split('-').reverse().join('/')} a ${fim.split('-').reverse().join('/')}.</p>`,
          [{ filename: `${a.relatorio}.xlsx`, content: await relatorioExcel(dados) }]);
        await c.query(`select app.agendamento_executado($1, $2)`, [a.id, envio.enviado ? null : envio.motivo]);
        return envio.enviado ? 'enviado' : envio.motivo;
      });
      res.push(`${a.relatorio}: ${msg}`);
    } catch (e) {
      await semContexto((c) => c.query(`select app.agendamento_executado($1, $2)`, [a.id, (e as Error).message])).catch(() => {});
      res.push(`${a.relatorio}: erro ${(e as Error).message}`);
    }
  }
  return res.join('; ') || 'nenhum devido';
}

async function cobrancas() {
  const pend = await semContexto(async (c) => (await c.query(`select * from app.cobrancas_email_pendentes()`)).rows);
  let ok = 0;
  for (const p of pend) {
    let erro: string | null = null;
    try {
      if (!p.para) erro = 'cliente sem contato financeiro com e-mail';
      else {
        const r = await semContexto((c) => enviarEmail(c, String(p.para).split(','), p.assunto,
          `<p>${esc(p.mensagem).replace(/\n/g, '<br>')}</p>`));
        if (!r.enviado) erro = r.motivo ?? 'não enviado';
      }
    } catch (e) { erro = (e as Error).message; }
    await semContexto((c) => c.query(`select app.cobranca_enviada($1, $2, $3, $4)`, [p.conta_receber_id, p.dias_relativos, p.para, erro]));
    if (!erro) ok++;
  }
  return `${ok} de ${pend.length} cobranças enviadas`;
}

export const TAREFAS: Tarefa[] = [
  { nome: 'sessoes', intervaloMin: 15, executar: rotina('sessoes') },
  { nome: 'radar', intervaloMin: 240, executar: radar },
  { nome: 'contratos', intervaloMin: 24 * 60, executar: rotina('contratos') },
  { nome: 'faturamento', intervaloMin: 24 * 60, executar: rotina('faturamento') },
  { nome: 'operacao', intervaloMin: 24 * 60, executar: rotina('operacao') },
  { nome: 'licitacoes', intervaloMin: 6 * 60, executar: rotina('licitacoes') },
  { nome: 'financeiro', intervaloMin: 24 * 60, executar: rotina('financeiro') },
  { nome: 'cobrancas', intervaloMin: 24 * 60, executar: cobrancas },
  { nome: 'relatorios', intervaloMin: 60, executar: relatoriosAgendados },
];

export function iniciarAgendador(log: FastifyBaseLogger) {
  if (process.env.AGENDADOR === 'off') return () => {};
  const ultimo = new Map<string, number>();
  const rodando = new Set<string>();
  let parado = false;

  const ciclo = async () => {
    // última execução de cada rotina (sobrevive a reinícios do servidor)
    if (!ultimo.size) {
      const r = await semContexto((c) => c.query(`select * from app.ultimas_execucoes()`)).catch(() => ({ rows: [] }));
      for (const x of r.rows as { rotina: string; inicio: Date }[]) ultimo.set(x.rotina, new Date(x.inicio).getTime());
    }
    for (const t of TAREFAS) {
      if (parado || rodando.has(t.nome)) continue;
      // rotinas diárias rodam a partir das 6h (horário de Brasília) e uma vez por dia
      const agora = new Date();
      const hBr = (agora.getUTCHours() + 21) % 24;
      const ult = ultimo.get(t.nome) ?? 0;
      const diaria = t.intervaloMin >= 24 * 60;
      const devida = diaria
        ? hBr >= 6 && new Date(ult - 3 * 3600_000).toISOString().slice(0, 10) !== new Date(agora.getTime() - 3 * 3600_000).toISOString().slice(0, 10)
        : agora.getTime() - ult >= t.intervaloMin * 60_000;
      if (!devida) continue;
      rodando.add(t.nome);
      ultimo.set(t.nome, agora.getTime());
      const inicio = new Date();
      t.executar()
        .then(async (r) => {
          // as rotinas do banco já registram a própria execução
          if (['radar', 'cobrancas', 'relatorios'].includes(t.nome)) await registrar(t.nome, inicio, r, null);
          log.info({ rotina: t.nome, resultado: r }, 'rotina executada');
        })
        .catch(async (e) => {
          await registrar(t.nome, inicio, null, (e as Error).message);
          log.error({ rotina: t.nome, err: e }, 'falha na rotina');
        })
        .finally(() => rodando.delete(t.nome));
    }
  };
  const timer = setInterval(() => { ciclo().catch((e) => log.error(e)); }, 60_000);
  setTimeout(() => { ciclo().catch((e) => log.error(e)); }, 10_000);
  return () => { parado = true; clearInterval(timer); };
}
