// Envio de e-mail pelo SMTP configurado em Configurações › Integrações. Sem SMTP, nada é enviado
// e quem chamou recebe { enviado: false, motivo } para mostrar ao usuário.
import nodemailer from 'nodemailer';
import type pg from 'pg';

export interface Anexo { filename: string; content: Buffer; contentType?: string }

export async function enviarEmail(c: pg.PoolClient, para: string[], assunto: string, html: string, anexos: Anexo[] = []) {
  const r = await c.query(`select chave, app.config(chave) #>> '{}' v from unnest(array['integracao.smtp_host', 'integracao.smtp_usuario',
    'integracao.smtp_senha', 'integracao.email_remetente', 'empresa.nome_fantasia']) chave`);
  const cfg = Object.fromEntries(r.rows.map((x) => [x.chave, x.v as string]));
  const host = cfg['integracao.smtp_host'];
  const destinatarios = para.map((s) => s.trim()).filter((s) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s));
  if (!host) return { enviado: false, motivo: 'E-mail (SMTP) não configurado em Configurações › Integrações' };
  if (!destinatarios.length) return { enviado: false, motivo: 'Nenhum destinatário válido' };
  const [servidor, porta] = host.split(':');
  const transporte = nodemailer.createTransport({
    host: servidor, port: Number(porta) || 587, secure: Number(porta) === 465,
    auth: cfg['integracao.smtp_usuario'] ? { user: cfg['integracao.smtp_usuario'], pass: cfg['integracao.smtp_senha'] } : undefined,
  });
  await transporte.sendMail({
    from: `"${cfg['empresa.nome_fantasia'] || 'DigitalGov'}" <${cfg['integracao.email_remetente'] || cfg['integracao.smtp_usuario']}>`,
    to: destinatarios.join(', '), subject: assunto, html, attachments: anexos,
  });
  return { enviado: true };
}
