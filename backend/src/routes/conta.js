const express = require('express');
const bcrypt = require('bcryptjs');
const { rateLimit } = require('express-rate-limit');
const pool = require('../db');
const config = require('../config');
const { validarNome, validarSenha, normalizarEmail, EMAIL_RE } = require('../utils/validacao');
const { criarToken } = require('../services/tokens');
const { autenticar } = require('../middlewares/autenticar');
const { criarSessao, encerrarSessao } = require('../services/sessao');
const { listarDispositivos } = require('../services/dispositivos');
const email = require('../services/email');

const router = express.Router();
const CUSTO_BCRYPT = 12;
const limitador = rateLimit({
  windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false,
  message: { erro: 'Muitas tentativas. Aguarde alguns minutos e tente de novo.' },
});
const logarFalha = (oque) => (e) => console.error(`Falha ao enviar e-mail (${oque}):`, e.message);
const usuarioPublico = (u) => ({ id: u.id, nome: u.nome, email: u.email, emailVerificado: u.email_verificado, criadoEm: u.criado_em });

router.use(autenticar);

// Busca o usuário só se a senha informada estiver certa.
async function conferirSenha(usuarioId, senha) {
  const { rows } = await pool.query('SELECT id, nome, email, senha_hash, sessao_versao FROM usuarios WHERE id = $1', [usuarioId]);
  const ok = rows[0] ? await bcrypt.compare(String(senha || ''), rows[0].senha_hash) : false;
  return ok ? rows[0] : null;
}

// PATCH /api/conta/perfil  { nome }
router.patch('/perfil', async (req, res) => {
  const { erro, nome } = validarNome((req.body || {}).nome);
  if (erro) return res.status(400).json({ erro, campos: { nome: erro } });
  const { rows } = await pool.query(
    'UPDATE usuarios SET nome = $1, atualizado_em = NOW() WHERE id = $2 RETURNING id, nome, email, email_verificado, criado_em',
    [nome, req.usuarioId]
  );
  res.json({ mensagem: 'Nome atualizado.', usuario: usuarioPublico(rows[0]) });
});

// POST /api/conta/senha  { senhaAtual, novaSenha }  (os outros aparelhos saem; este continua logado)
router.post('/senha', limitador, async (req, res) => {
  const { senhaAtual, novaSenha } = req.body || {};
  const usuario = await conferirSenha(req.usuarioId, senhaAtual);
  if (!usuario) return res.status(400).json({ erro: 'A senha atual está incorreta.', campos: { senhaAtual: 'A senha atual está incorreta.' } });
  const erroSenha = validarSenha(novaSenha);
  if (erroSenha) return res.status(400).json({ erro: erroSenha, campos: { novaSenha: erroSenha } });
  if (await bcrypt.compare(String(novaSenha), usuario.senha_hash)) {
    return res.status(400).json({ erro: 'A nova senha precisa ser diferente da atual.', campos: { novaSenha: 'A nova senha precisa ser diferente da atual.' } });
  }
  const senhaHash = await bcrypt.hash(String(novaSenha), CUSTO_BCRYPT);
  const { rows } = await pool.query(
    'UPDATE usuarios SET senha_hash = $1, sessao_versao = sessao_versao + 1, atualizado_em = NOW() WHERE id = $2 RETURNING id, nome, email, sessao_versao',
    [senhaHash, req.usuarioId]
  );
  criarSessao(res, rows[0]);
  email.enviarAvisoSenhaAlterada(rows[0], config.urlFrontend).catch(logarFalha('aviso de senha alterada'));
  res.json({ mensagem: 'Senha alterada. As sessões em outros dispositivos foram encerradas.' });
});

// POST /api/conta/email  { senha, novoEmail }  (a troca só acontece quando a pessoa clica no link enviado ao e-mail novo)
router.post('/email', limitador, async (req, res) => {
  const { senha, novoEmail } = req.body || {};
  const usuario = await conferirSenha(req.usuarioId, senha);
  if (!usuario) return res.status(400).json({ erro: 'A senha está incorreta.', campos: { senha: 'A senha está incorreta.' } });
  const em = normalizarEmail(novoEmail);
  if (!EMAIL_RE.test(em) || em.length > 255) return res.status(400).json({ erro: 'Informe um e-mail válido.', campos: { novoEmail: 'Informe um e-mail válido.' } });
  if (em === normalizarEmail(usuario.email)) return res.status(400).json({ erro: 'Este já é o e-mail da sua conta.', campos: { novoEmail: 'Este já é o e-mail da sua conta.' } });
  const { rows } = await pool.query('SELECT 1 FROM usuarios WHERE lower(email) = $1', [em]);
  if (rows[0]) return res.status(409).json({ erro: 'Este e-mail já está em uso por outra conta.', campos: { novoEmail: 'Este e-mail já está em uso por outra conta.' } });

  const token = await criarToken(req.usuarioId, 'troca_email', 24, em);
  try {
    await email.enviarConfirmacaoTrocaEmail(usuario, em, `${config.urlApi}/api/auth/confirmar-troca-email?token=${token}`);
  } catch (e) {
    logarFalha('confirmação de troca de e-mail')(e);
    return res.status(502).json({ erro: 'Não conseguimos enviar o e-mail de confirmação agora. Tente de novo em instantes.' });
  }
  res.json({ mensagem: `Enviamos um link para ${em}. A troca só vale depois que você clicar nele.` });
});

// POST /api/conta/sair-de-todos
router.post('/sair-de-todos', async (req, res) => {
  await pool.query('UPDATE usuarios SET sessao_versao = sessao_versao + 1 WHERE id = $1', [req.usuarioId]);
  encerrarSessao(res);
  res.json({ mensagem: 'Você saiu de todos os dispositivos.' });
});

// GET /api/conta/dispositivos
router.get('/dispositivos', async (req, res) => {
  res.json({ dispositivos: await listarDispositivos(req, req.usuarioId) });
});

// GET /api/conta/exportar  (todos os dados da conta em JSON, para a LGPD)
router.get('/exportar', async (req, res) => {
  const usuario = (await pool.query('SELECT id, nome, email, email_verificado, criado_em FROM usuarios WHERE id = $1', [req.usuarioId])).rows[0];
  const chats = (await pool.query('SELECT id, titulo, criado_em, atualizado_em FROM chats WHERE usuario_id = $1 ORDER BY criado_em', [req.usuarioId])).rows;
  const mensagens = (await pool.query(
    `SELECT m.chat_id, m.papel, m.conteudo, m.criado_em FROM mensagens m JOIN chats c ON c.id = m.chat_id
     WHERE c.usuario_id = $1 ORDER BY m.criado_em`, [req.usuarioId])).rows;
  const conversas = chats.map((c) => ({ ...c, mensagens: mensagens.filter((m) => m.chat_id === c.id).map(({ chat_id, ...m }) => m) }));
  res.setHeader('Content-Disposition', 'attachment; filename="belnomy-meus-dados.json"');
  const dispositivos = (await listarDispositivos(req, req.usuarioId)).map(({ atual, ...d }) => d);
  res.json({ exportadoEm: new Date().toISOString(), usuario: usuarioPublico(usuario), dispositivos, conversas });
});

// DELETE /api/conta  { senha }
router.delete('/', limitador, async (req, res) => {
  const usuario = await conferirSenha(req.usuarioId, (req.body || {}).senha);
  if (!usuario) return res.status(400).json({ erro: 'Senha incorreta. A conta não foi excluída.', campos: { senha: 'Senha incorreta.' } });
  await pool.query('DELETE FROM usuarios WHERE id = $1', [req.usuarioId]);
  encerrarSessao(res);
  email.enviarAvisoContaExcluida(usuario).catch(logarFalha('aviso de conta excluída'));
  res.json({ mensagem: 'Sua conta e suas conversas foram excluídas.' });
});

module.exports = router;
