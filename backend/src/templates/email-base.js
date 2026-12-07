const T = require('./tema');

const escapar = (t) =>
  String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const SANS = "-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

const paragrafo = (p) => `<p style="margin:0 0 16px 0;font-size:15px;line-height:1.65;color:${T.textoCorpo};">${escapar(p)}</p>`;

// Monta o HTML de um e-mail no tema dos protótipos.
function emailBase({ assunto, preheader, titulo, paragrafos = [], detalhes = [], chamada = '', botao = null, notaBotao = '', aviso = '' }) {
  const ps = paragrafos.map(paragrafo).join('\n        ');
  const blocoDetalhes = detalhes.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${T.fundo}" style="background:${T.fundo};border-radius:10px;margin:4px 0 20px 0;">
          ${detalhes.map((d) => `<tr><td style="padding:10px 16px 0 16px;font-size:12px;color:${T.textoSecundario};">${escapar(d.rotulo)}</td></tr>
          <tr><td style="padding:2px 16px 10px 16px;font-size:15px;color:${T.titulo};">${escapar(d.valor)}</td></tr>`).join('\n          ')}
        </table>`
    : '';
  const blocoChamada = chamada ? paragrafo(chamada) : '';
  const blocoBotao = botao
    ? `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin-top:12px;"><tr>
          <td align="center" bgcolor="${T.destaque}" style="border-radius:10px;background:${T.destaque};">
            <a href="${escapar(botao.url)}" style="display:block;padding:14px 24px;font-size:15px;font-weight:600;color:${T.textoSobreDestaque};text-decoration:none;border-radius:10px;">${escapar(botao.rotulo)}</a>
          </td>
        </tr></table>
        <p style="margin:28px 0 8px 0;font-size:13px;line-height:1.6;color:${T.textoSecundario};">${escapar(notaBotao || 'Se o botão não funcionar, copie e cole este endereço no navegador:')}</p>
        <p style="margin:0;font-size:13px;line-height:1.6;word-break:break-all;"><a href="${escapar(botao.url)}" style="color:${T.link};">${escapar(botao.url)}</a></p>`
    : '';
  const blocoAviso = aviso
    ? `<div style="border-top:1px solid ${T.borda};margin:30px 0 20px 0;line-height:0;font-size:0;">&nbsp;</div>
        <p style="margin:0;font-size:13px;line-height:1.6;color:${T.textoSecundario};">${escapar(aviso)}</p>`
    : '';

  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark light">
<meta name="supported-color-schemes" content="dark light">
<title>${escapar(assunto)}</title>
</head>
<body style="margin:0;padding:0;background:${T.fundo};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapar(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${T.fundo}" style="background:${T.fundo};">
  <tr><td align="center" style="padding:48px 16px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;">
      <tr><td align="center" style="padding:0 0 28px 0;font-family:${SANS};">
        <div style="font-size:22px;font-weight:bold;color:${T.titulo};letter-spacing:0.3px;">Belnomy</div>
        <div style="font-size:13px;color:${T.textoSecundario};margin-top:4px;">Diagnóstico de enfermagem com IA</div>
      </td></tr>
      <tr><td bgcolor="${T.cartao}" style="background:${T.cartao};border:1px solid ${T.borda};border-radius:14px;padding:40px 36px;font-family:${SANS};">
        <h1 style="margin:0 0 16px 0;font-size:22px;line-height:1.3;font-weight:600;color:${T.titulo};">${escapar(titulo)}</h1>
        ${ps}
        ${blocoDetalhes}
        ${blocoChamada}
        ${blocoBotao}
        ${blocoAviso}
      </td></tr>
      <tr><td align="center" style="padding:24px 8px 0 8px;font-family:${SANS};font-size:12px;color:${T.textoSecundario};">Belnomy · Apoio ao estudo de enfermagem</td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>`;
}

// Monta a versão em texto puro do mesmo e-mail.
function textoBase({ titulo, paragrafos = [], detalhes = [], chamada = '', botao = null, aviso = '' }) {
  return [titulo, '', ...paragrafos.flatMap((p) => [p, '']), ...detalhes.map((d) => `${d.rotulo}: ${d.valor}`), '', chamada, '', botao ? `${botao.rotulo}: ${botao.url}\n` : '', aviso, '', 'Belnomy · Apoio ao estudo de enfermagem']
    .filter((l, i, arr) => !(l === '' && arr[i - 1] === ''))
    .join('\n').trim();
}

module.exports = { emailBase, textoBase, escapar };
