const crypto = require('crypto');
const pool = require('../db');
const config = require('../config');
const { hashToken } = require('./tokens');

const NOME_COOKIE = 'belnomy_dispositivo';
const UM_ANO = 365 * 24 * 60 * 60 * 1000;
const LIMITE_POR_CONTA = 20;

// Resume o user-agent em algo legível, como "Chrome no Windows".
function descreverDispositivo(userAgent) {
  const ua = String(userAgent || '');
  const navegador =
    /Edg\//.test(ua) ? 'Edge' :
    /OPR\/|Opera/.test(ua) ? 'Opera' :
    /SamsungBrowser/.test(ua) ? 'Samsung Internet' :
    /Firefox\//.test(ua) ? 'Firefox' :
    /Chrome\//.test(ua) ? 'Chrome' :
    /Safari\//.test(ua) ? 'Safari' : null;
  const sistema =
    /Android/.test(ua) ? 'Android' :
    /iPhone|iPad/.test(ua) ? 'iPhone/iPad' :
    /Windows/.test(ua) ? 'Windows' :
    /Mac OS X/.test(ua) ? 'Mac' :
    /Linux/.test(ua) ? 'Linux' : null;
  if (navegador && sistema) return `${navegador} no ${sistema}`;
  return navegador || sistema || 'Dispositivo desconhecido';
}

// Devolve o IP de quem fez a requisição.
function ipDaRequisicao(req) {
  return String(req.ip || '').replace(/^::ffff:/, '') || 'desconhecido';
}

function lerIdDispositivo(req) {
  const id = req.cookies && req.cookies[NOME_COOKIE];
  return /^[a-f0-9]{64}$/.test(String(id || '')) ? id : null;
}

// Grava o aparelho do login e diz se ele é novo na conta (o primeiro aparelho não conta).
async function registrarDispositivo(req, res, usuarioId) {
  const id = lerIdDispositivo(req) || crypto.randomBytes(32).toString('hex');
  res.cookie(NOME_COOKIE, id, { httpOnly: true, secure: config.producao, sameSite: 'lax', path: '/', maxAge: UM_ANO });

  const descricao = descreverDispositivo(req.get('user-agent'));
  const { rows: [{ total }] } = await pool.query('SELECT count(*)::int AS total FROM dispositivos_usuario WHERE usuario_id = $1', [usuarioId]);
  const { rows } = await pool.query(
    `INSERT INTO dispositivos_usuario (usuario_id, token_hash, descricao) VALUES ($1, $2, $3)
     ON CONFLICT (usuario_id, token_hash) DO UPDATE SET ultimo_acesso = NOW(), descricao = EXCLUDED.descricao
     RETURNING (xmax = 0) AS inserido`,
    [usuarioId, hashToken(id), descricao]
  );
  await pool.query(
    `DELETE FROM dispositivos_usuario WHERE id IN (
       SELECT id FROM dispositivos_usuario WHERE usuario_id = $1 ORDER BY ultimo_acesso DESC OFFSET $2)`,
    [usuarioId, LIMITE_POR_CONTA]
  );
  return { novo: rows[0].inserido && total > 0, descricao, ip: ipDaRequisicao(req) };
}

// Lista os aparelhos da conta, marcando o que está fazendo a requisição.
async function listarDispositivos(req, usuarioId) {
  const atual = lerIdDispositivo(req);
  const hashAtual = atual ? hashToken(atual) : null;
  const { rows } = await pool.query(
    'SELECT token_hash, descricao, criado_em, ultimo_acesso FROM dispositivos_usuario WHERE usuario_id = $1 ORDER BY ultimo_acesso DESC',
    [usuarioId]
  );
  return rows.map((d) => ({ descricao: d.descricao, primeiroAcesso: d.criado_em, ultimoAcesso: d.ultimo_acesso, atual: d.token_hash === hashAtual }));
}

module.exports = { registrarDispositivo, listarDispositivos, descreverDispositivo };
