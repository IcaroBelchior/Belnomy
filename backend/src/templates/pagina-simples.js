const T = require('./tema');
const { escapar } = require('./email-base');

const SANS = "-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

function moldura(titulo, conteudo) {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapar(titulo)} · Belnomy</title></head>
<body style="margin:0;min-height:100vh;background:${T.fundo};font-family:${SANS};display:flex;align-items:center;justify-content:center;padding:24px;box-sizing:border-box;">
<main style="width:100%;max-width:420px;text-align:center;">
  <div style="font-size:20px;font-weight:bold;color:${T.titulo};">Belnomy</div>
  <div style="font-size:13px;color:${T.textoSecundario};margin:4px 0 28px;">Diagnóstico de enfermagem com IA</div>
  <div style="background:${T.cartao};border:1px solid ${T.borda};border-radius:14px;padding:36px 28px;">
${conteudo}
  </div>
</main></body></html>`;
}

const estiloBotao = `display:block;width:100%;box-sizing:border-box;background:${T.destaque};color:${T.textoSobreDestaque};text-decoration:none;font-weight:600;font-size:15px;padding:13px 20px;border-radius:10px;border:none;cursor:pointer;font-family:${SANS};`;

// Página com título, texto e um botão (confirmações e erros dos links de e-mail).
function paginaSimples({ titulo, texto, rotuloBotao, urlBotao }) {
  return moldura(titulo, `
    <h1 style="font-size:20px;margin:0 0 12px;color:${T.titulo};font-weight:600;">${escapar(titulo)}</h1>
    <p style="color:${T.textoCorpo};line-height:1.6;margin:0 0 28px;font-size:15px;">${escapar(texto)}</p>
    <a href="${escapar(urlBotao)}" style="${estiloBotao}">${escapar(rotuloBotao)}</a>`);
}

// Página com o formulário de nova senha.
function paginaRedefinicao({ token, erro = '' }) {
  const campo = (id, rotulo) => `
    <label for="${id}" style="display:block;text-align:left;font-size:13px;color:${T.textoSecundario};margin:0 0 6px;">${rotulo}</label>
    <input id="${id}" name="${id}" type="password" required minlength="8" maxlength="72" autocomplete="new-password"
      style="display:block;width:100%;box-sizing:border-box;height:44px;border-radius:10px;background:${T.fundo};border:1px solid ${T.borda};color:${T.titulo};font-size:15px;padding:0 14px;margin:0 0 16px;font-family:${SANS};">`;
  return moldura('Criar nova senha', `
    <h1 style="font-size:20px;margin:0 0 8px;color:${T.titulo};font-weight:600;">Criar nova senha</h1>
    <p style="color:${T.textoCorpo};line-height:1.6;margin:0 0 24px;font-size:14px;">Use pelo menos 8 caracteres, com letras e números.</p>
    ${erro ? `<p role="alert" style="color:#F2A7A7;background:#3A1E2B;border-radius:8px;padding:10px 12px;font-size:14px;margin:0 0 20px;text-align:left;">${escapar(erro)}</p>` : ''}
    <form method="post" action="/api/auth/redefinir-senha">
      <input type="hidden" name="token" value="${escapar(token)}">
      ${campo('novaSenha', 'Nova senha')}
      ${campo('confirmarSenha', 'Confirme a nova senha')}
      <button type="submit" style="${estiloBotao}margin-top:8px;">Salvar nova senha</button>
    </form>`);
}

module.exports = { paginaSimples, paginaRedefinicao };
