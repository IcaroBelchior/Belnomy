const crypto = require('crypto');
const pool = require('../db');

const hashToken = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');

// Cria um token de uso único e invalida os anteriores do mesmo tipo.
async function criarToken(usuarioId, tipo, horasValidade, novoEmail = null) {
  const token = crypto.randomBytes(32).toString('hex');
  await pool.query(
    `UPDATE tokens_usuario SET usado_em = NOW() WHERE usuario_id = $1 AND tipo = $2 AND usado_em IS NULL`,
    [usuarioId, tipo]
  );
  await pool.query(
    `INSERT INTO tokens_usuario (usuario_id, tipo, token_hash, expira_em, novo_email)
     VALUES ($1, $2, $3, NOW() + make_interval(hours => $4::int), $5)`,
    [usuarioId, tipo, hashToken(token), horasValidade, novoEmail]
  );
  return token;
}

// Gasta o token se ainda valer. Devolve { usuarioId, novoEmail } ou null.
async function gastarToken(token, tipo) {
  if (!token || !/^[a-f0-9]{64}$/.test(String(token))) return null;
  const { rows } = await pool.query(
    `UPDATE tokens_usuario SET usado_em = NOW()
     WHERE token_hash = $1 AND tipo = $2 AND usado_em IS NULL AND expira_em > NOW()
     RETURNING usuario_id, novo_email`,
    [hashToken(token), tipo]
  );
  return rows[0] ? { usuarioId: rows[0].usuario_id, novoEmail: rows[0].novo_email } : null;
}

// Gasta o token e devolve só o id do usuário (ou null).
async function consumirToken(token, tipo) {
  const r = await gastarToken(token, tipo);
  return r ? r.usuarioId : null;
}

// Diz se o token ainda vale, sem gastá-lo.
async function tokenValido(token, tipo) {
  if (!token || !/^[a-f0-9]{64}$/.test(String(token))) return false;
  const { rows } = await pool.query(
    `SELECT 1 FROM tokens_usuario WHERE token_hash = $1 AND tipo = $2 AND usado_em IS NULL AND expira_em > NOW()`,
    [hashToken(token), tipo]
  );
  return rows.length > 0;
}

module.exports = { criarToken, consumirToken, gastarToken, tokenValido, hashToken };
