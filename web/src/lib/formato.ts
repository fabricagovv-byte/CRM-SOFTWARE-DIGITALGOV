// Formatos brasileiros (Parte 0.5/0.6): dd/mm/aaaa, R$ 1.234,56
const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const numero = new Intl.NumberFormat('pt-BR');

export const fmtMoeda = (v: unknown) => (v == null || v === '' ? '—' : moeda.format(Number(v)));
export const fmtNumero = (v: unknown) => (v == null || v === '' ? '—' : numero.format(Number(v)));
export const fmtPct = (v: unknown) => (v == null ? '—' : `${numero.format(Number(v))}%`);

export function fmtData(v: unknown) {
  if (!v) return '—';
  const s = String(v);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  const d = new Date(s);
  return isNaN(+d) ? s : d.toLocaleDateString('pt-BR');
}

export function fmtDataHora(v: unknown) {
  if (!v) return '—';
  const d = new Date(String(v));
  return isNaN(+d) ? String(v) : d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

export function tempoRelativo(v: unknown) {
  if (!v) return 'nunca';
  const seg = (Date.now() - new Date(String(v)).getTime()) / 1000;
  if (seg < 60) return 'agora';
  if (seg < 3600) return `há ${Math.floor(seg / 60)} min`;
  if (seg < 86400) return `há ${Math.floor(seg / 3600)} h`;
  if (seg < 86400 * 30) return `há ${Math.floor(seg / 86400)} dia(s)`;
  return fmtData(v);
}

export function fmtBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 ** 2).toFixed(1).replace('.', ',')} MB`;
}

export const NOMES_ACAO: Record<string, string> = {
  criar: 'Criou', editar: 'Editou', arquivar: 'Arquivou', restaurar: 'Restaurou', excluir: 'Excluiu',
  login: 'Entrou', logout: 'Saiu', login_falha: 'Falha de login', exportar: 'Exportou',
  convite: 'Convite gerado', redefinicao: 'Redefinição de senha', senha_alterada: 'Alterou a senha',
  senha_definida: 'Definiu a senha', '2fa_ativado': 'Ativou 2 fatores', '2fa_resetado': '2 fatores redefinido',
  termo_aceito: 'Aceitou o termo', sessoes_encerradas: 'Sessões encerradas',
};

export const NOMES_CAMPO: Record<string, string> = {
  nome: 'Nome', email: 'E-mail', perfil: 'Perfil', meta_diaria_paginas: 'Meta diária', ativo: 'Ativo',
  dois_fatores: '2 fatores', arquivado: 'Arquivado', bloqueado_ate: 'Bloqueado até', deve_trocar_senha: 'Deve trocar a senha',
  senha_alterada_em: 'Senha alterada em', termo_versao_aceita: 'Versão do termo', termo_aceito_em: 'Termo aceito em',
  ver: 'Ver', criar: 'Criar', editar: 'Editar', aprovar: 'Aprovar', escopo: 'Escopo', valor: 'Valor',
  valor_limite: 'Limite', descricao: 'Descrição', data: 'Data', abrangencia: 'Abrangência', prefixo: 'Prefixo', digitos: 'Dígitos',
  disponivel: 'Disponível', criado_em: 'Criado em', criado_por: 'Criado por', id: 'ID', texto: 'Texto',
};
