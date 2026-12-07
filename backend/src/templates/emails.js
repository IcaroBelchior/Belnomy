const { emailBase, textoBase } = require('./email-base');

const primeiroNome = (nome) => String(nome || '').trim().split(' ')[0] || 'estudante';

function montar(dados) {
  return { assunto: dados.assunto, html: emailBase(dados), texto: textoBase(dados) };
}

function emailConfirmacao({ nome, link }) {
  return montar({
    assunto: 'Confirme seu e-mail e comece a estudar no Belnomy',
    preheader: 'Falta só um passo para ativar sua conta.',
    titulo: `Boas-vindas, ${primeiroNome(nome)}!`,
    paragrafos: [
      'Que bom ter você aqui. O Belnomy ajuda estudantes de enfermagem a entender diagnósticos NANDA-I, intervenções NIC e resultados NOC conversando com uma IA que responde com base nas classificações.',
      'Para ativar sua conta, confirme seu endereço de e-mail:',
    ],
    botao: { rotulo: 'Confirmar meu e-mail', url: link },
    notaBotao: 'O link vale por 24 horas. Se o botão não funcionar, copie e cole este endereço no navegador:',
    aviso: 'Você recebeu este e-mail porque este endereço foi usado para criar uma conta no Belnomy. Se não foi você, é só ignorar: nenhuma conta será ativada.',
  });
}

function emailRedefinicaoSenha({ nome, link }) {
  return montar({
    assunto: 'Redefinição de senha do Belnomy',
    preheader: 'Use o link para criar uma nova senha.',
    titulo: 'Redefinir sua senha',
    paragrafos: [
      `Olá, ${primeiroNome(nome)}. Recebemos um pedido para redefinir a senha da sua conta no Belnomy.`,
      'Para criar uma nova senha, use o botão abaixo:',
    ],
    botao: { rotulo: 'Criar nova senha', url: link },
    notaBotao: 'O link vale por 1 hora e só pode ser usado uma vez. Se o botão não funcionar, copie e cole este endereço no navegador:',
    aviso: 'Se você não pediu a redefinição, ignore este e-mail. Sua senha atual continua valendo.',
  });
}

function emailSenhaAlterada({ nome, linkRedefinir }) {
  return montar({
    assunto: 'Sua senha do Belnomy foi alterada',
    preheader: 'Aviso de segurança da sua conta.',
    titulo: 'Sua senha foi alterada',
    paragrafos: [
      `Olá, ${primeiroNome(nome)}. A senha da sua conta no Belnomy acabou de ser alterada, e as sessões abertas em outros dispositivos foram encerradas.`,
      'Se foi você, não precisa fazer nada. Se não foi, redefina sua senha agora:',
    ],
    botao: { rotulo: 'Redefinir minha senha', url: linkRedefinir },
    aviso: 'Este é um aviso automático de segurança. Ele é enviado sempre que a senha da conta muda.',
  });
}

function emailConfirmarTrocaEmail({ nome, novoEmail, link }) {
  return montar({
    assunto: 'Confirme seu novo e-mail no Belnomy',
    preheader: 'Falta confirmar o novo endereço da sua conta.',
    titulo: 'Confirme seu novo e-mail',
    paragrafos: [
      `Olá, ${primeiroNome(nome)}. Você pediu para trocar o e-mail da sua conta no Belnomy para ${novoEmail}.`,
      'Para concluir a troca, confirme que este endereço é seu:',
    ],
    botao: { rotulo: 'Confirmar novo e-mail', url: link },
    notaBotao: 'O link vale por 24 horas e só pode ser usado uma vez. Até a confirmação, a conta continua com o e-mail antigo. Se o botão não funcionar, copie e cole este endereço no navegador:',
    aviso: 'Se você não pediu esta troca, ignore este e-mail. Nada muda na conta sem a confirmação.',
  });
}

function emailEmailAlterado({ nome, novoEmail }) {
  return montar({
    assunto: 'O e-mail da sua conta do Belnomy foi alterado',
    preheader: 'Aviso de segurança da sua conta.',
    titulo: 'Seu e-mail foi alterado',
    paragrafos: [
      `Olá, ${primeiroNome(nome)}. O e-mail da sua conta no Belnomy foi trocado para ${novoEmail}. A partir de agora, use esse endereço para entrar.`,
      'Se foi você, não precisa fazer nada.',
    ],
    aviso: 'Se você não fez esta troca, responda a este e-mail o quanto antes para recuperarmos sua conta.',
  });
}

function emailNovoAcesso({ nome, quando, dispositivo, ip, link }) {
  return montar({
    assunto: 'Novo acesso à sua conta do Belnomy',
    preheader: `Entraram na sua conta pelo ${dispositivo}.`,
    titulo: 'Novo acesso à sua conta',
    paragrafos: [`Olá, ${primeiroNome(nome)}. Sua conta no Belnomy foi acessada por um navegador ou aparelho que ainda não tinha sido usado nela.`],
    detalhes: [
      { rotulo: 'Quando', valor: quando },
      { rotulo: 'Dispositivo', valor: dispositivo },
      { rotulo: 'IP', valor: ip },
    ],
    chamada: 'Se foi você, não precisa fazer nada. Se não foi, troque sua senha agora: isso encerra todas as sessões abertas.',
    botao: { rotulo: 'Não fui eu, trocar senha', url: link },
    notaBotao: 'O link vale por 24 horas e só pode ser usado uma vez. Se o botão não funcionar, copie e cole este endereço no navegador:',
    aviso: 'Avisamos sempre que alguém entra na sua conta por um navegador ou aparelho novo.',
  });
}

function emailContaExcluida({ nome }) {
  return montar({
    assunto: 'Sua conta do Belnomy foi excluída',
    preheader: 'Confirmação de exclusão da conta.',
    titulo: 'Conta excluída',
    paragrafos: [
      `Olá, ${primeiroNome(nome)}. Confirmamos a exclusão da sua conta no Belnomy.`,
      'Seus dados de cadastro e todas as suas conversas foram apagados. Se quiser voltar, é só criar uma nova conta.',
    ],
    aviso: 'Se você não pediu a exclusão, responda a este e-mail ou entre em contato com o suporte do Belnomy.',
  });
}

module.exports = { emailConfirmacao, emailRedefinicaoSenha, emailSenhaAlterada, emailConfirmarTrocaEmail, emailEmailAlterado, emailNovoAcesso, emailContaExcluida };
