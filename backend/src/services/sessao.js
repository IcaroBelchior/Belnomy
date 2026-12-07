const jwt = require('jsonwebtoken');
const config = require('../config');

const NOME_COOKIE = 'belnomy_sessao';
const DIAS_SESSAO = 7;

const opcoesCookie = () => ({ httpOnly: true, secure: config.producao, sameSite: 'lax', path: '/' });

// Grava o cookie de sessão com o id do usuário e a versão atual da sessão.
function criarSessao(res, usuario) {
  const token = jwt.sign({ sub: String(usuario.id), v: usuario.sessao_versao }, config.jwtSegredo, { expiresIn: `${DIAS_SESSAO}d` });
  res.cookie(NOME_COOKIE, token, { ...opcoesCookie(), maxAge: DIAS_SESSAO * 24 * 60 * 60 * 1000 });
}

// Apaga o cookie de sessão.
function encerrarSessao(res) {
  res.clearCookie(NOME_COOKIE, opcoesCookie());
}

// Lê e valida o cookie de sessão. Devolve { usuarioId, versao } ou null.
function lerSessao(req) {
  const token = req.cookies && req.cookies[NOME_COOKIE];
  if (!token) return null;
  try {
    const dados = jwt.verify(token, config.jwtSegredo);
    return { usuarioId: Number(dados.sub), versao: dados.v };
  } catch (e) {
    return null;
  }
}

module.exports = { criarSessao, encerrarSessao, lerSessao };
