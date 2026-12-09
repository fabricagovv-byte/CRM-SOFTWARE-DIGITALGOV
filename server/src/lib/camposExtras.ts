// Campos extras (personalização dos contratos e projetos): o ADM define os campos; aqui os valores são conferidos
// e normalizados antes de gravar (só campos definidos e ativos, no tipo certo, obrigatórios preenchidos).
import type pg from 'pg';
import { ErroHttp } from '../db.js';

interface Def { chave: string; rotulo: string; tipo: string; opcoes: string[] | null; obrigatorio: boolean }

export async function definicoesExtras(c: pg.PoolClient, tabela: 'contratos' | 'projetos'): Promise<Def[]> {
  return (await c.query(`select chave, rotulo, tipo, opcoes, obrigatorio, ajuda, ordem from campos_extras
                          where tabela = $1 and ativo and not arquivado order by ordem, rotulo`, [tabela])).rows;
}

export async function validarCamposExtras(c: pg.PoolClient, tabela: 'contratos' | 'projetos', d: Record<string, unknown>, criando: boolean) {
  if (d.campos_extras === undefined && !criando) return;
  let bruto: unknown = d.campos_extras ?? {};
  if (typeof bruto === 'string') { try { bruto = JSON.parse(bruto); } catch { throw new ErroHttp(400, 'Campos extras inválidos'); } }
  if (typeof bruto !== 'object' || bruto === null || Array.isArray(bruto)) throw new ErroHttp(400, 'Campos extras inválidos');
  const entrada = bruto as Record<string, unknown>;
  const saida: Record<string, string | number | boolean> = {};
  for (const f of await definicoesExtras(c, tabela)) {
    const v = entrada[f.chave];
    const vazio = v === undefined || v === null || (typeof v === 'string' && v.trim() === '');
    if (vazio) {
      if (f.obrigatorio) throw new ErroHttp(400, `Preencha o campo "${f.rotulo}"`);
      continue;
    }
    switch (f.tipo) {
      case 'numero': case 'moeda': {
        const n = typeof v === 'number' ? v : Number(String(v).replace(/\./g, '').replace(',', '.'));
        if (!Number.isFinite(n)) throw new ErroHttp(400, `"${f.rotulo}": informe um número`);
        saida[f.chave] = f.tipo === 'moeda' ? Math.round(n * 100) / 100 : n;
        break;
      }
      case 'data': {
        const s = String(v);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) throw new ErroHttp(400, `"${f.rotulo}": data inválida`);
        saida[f.chave] = s;
        break;
      }
      case 'sim_nao': saida[f.chave] = v === true || v === 'true' || v === 'sim' || v === 'Sim'; break;
      case 'lista': {
        const s = String(v);
        if (f.opcoes?.length && !f.opcoes.includes(s)) throw new ErroHttp(400, `"${f.rotulo}": escolha uma das opções`);
        saida[f.chave] = s;
        break;
      }
      default: saida[f.chave] = String(v).slice(0, f.tipo === 'texto_longo' ? 5000 : 500);
    }
  }
  d.campos_extras = JSON.stringify(saida);
}
