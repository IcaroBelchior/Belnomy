const nodemailer = require('nodemailer');
const config = require('../config');
const E = require('../templates/emails');

const transporte = nodemailer.createTransport({
  host: config.smtp.host,
  port: config.smtp.port,
  secure: config.smtp.port === 465,
  auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined,
});

// Envia um e-mail já montado (assunto, HTML e texto puro).
async function enviar(para, { assunto, html, texto }) {
  await transporte.sendMail({ from: config.emailRemetente, to: para, subject: assunto, html, text: texto });
}

module.exports = {
  enviarConfirmacao: (u, link) => enviar(u.email, E.emailConfirmacao({ nome: u.nome, link })),
  enviarRedefinicaoSenha: (u, link) => enviar(u.email, E.emailRedefinicaoSenha({ nome: u.nome, link })),
  enviarAvisoSenhaAlterada: (u, linkRedefinir) => enviar(u.email, E.emailSenhaAlterada({ nome: u.nome, linkRedefinir })),
  enviarConfirmacaoTrocaEmail: (u, novoEmail, link) => enviar(novoEmail, E.emailConfirmarTrocaEmail({ nome: u.nome, novoEmail, link })),
  enviarAvisoEmailAlterado: (u, emailAntigo, novoEmail) => enviar(emailAntigo, E.emailEmailAlterado({ nome: u.nome, novoEmail })),
  enviarAvisoNovoAcesso: (u, dados) => enviar(u.email, E.emailNovoAcesso({ nome: u.nome, ...dados })),
  enviarAvisoContaExcluida: (u) => enviar(u.email, E.emailContaExcluida({ nome: u.nome })),
};
