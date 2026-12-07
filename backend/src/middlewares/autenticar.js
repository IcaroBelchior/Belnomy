const pool = require('../db');
const { lerSessao, encerrarSessao } = require('../services/sessao');

// Deixa passar só quem tem sessão válida e com a versão atual da conta.
async function autenticar(req, res, next) {
  const sessao = lerSessao(req);
  if (!sessao) return res.status(401).json({ erro: 'Faça login para continuar.' });
  const { rows } = await pool.query('SELECT sessao_versao FROM usuarios WHERE id = $1', [sessao.usuarioId]);
  if (!rows[0] || rows[0].sessao_versao !== sessao.versao) {
    encerrarSessao(res);
    return res.status(401).json({ erro: 'Sua sessão terminou. Faça login de novo.' });
  }
  req.usuarioId = sessao.usuarioId;
  return next();
}

module.exports = { autenticar };
