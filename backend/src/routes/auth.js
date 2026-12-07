const express = require('express');
const bcrypt = require('bcryptjs');
const { rateLimit } = require('express-rate-limit');
const pool = require('../db');
const config = require('../config');
const { validarCadastro, validarSenha, normalizarEmail } = require('../utils/validacao');
const { criarToken, consumirToken, gastarToken, tokenValido } = require('../services/tokens');
const email = require('../services/email');
const { criarSessao, encerrarSessao } = require('../services/sessao');
const { registrarDispositivo } = require('../services/dispositivos');
const { autenticar } = require('../middlewares/autenticar');
const { paginaSimples, paginaRedefinicao } = require('../templates/pagina-simples');

const router = express.Router();
const CUSTO_BCRYPT = 12;
const HASH_FALSO = bcrypt.hashSync('senha-falsa-so-para-igualar-o-tempo', CUSTO_BCRYPT);

const limitador = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { erro: 'Muitas tentativas. Aguarde alguns minutos e tente de novo.' },
});

const linkConfirmacao = (token) => `${config.urlApi}/api/auth/confirmar?token=${token}`;
const linkRedefinicao = (token) => `${config.urlApi}/api/auth/redefinir-senha?token=${token}`;
const usuarioPublico = (u) => ({ id: u.id, nome: u.nome, email: u.email, emailVerificado: u.email_verificado, criadoEm: u.criado_em });
const logarFalha = (oque) => (e) => console.error(`Falha ao enviar e-mail (${oque}):`, e.message);
const horarioBrasilia = () =>
  new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long', timeStyle: 'short', timeZone: 'America/Sao_Paulo' }).format(new Date()) + ' (horário de Brasília)';

const LINK_INVALIDO = 'Este link já foi usado ou expirou. Peça um novo na tela de entrada.';

// Gera um token de confirmação e envia o e-mail de boas-vindas.
async function enviarLinkConfirmacao(usuario) {
  const token = await criarToken(usuario.id, 'verificacao_email', 24);
  await email.enviarConfirmacao(usuario, linkConfirmacao(token));
}

// Avisa por e-mail sobre o acesso de um aparelho novo, com um link para trocar a senha.
async function avisarNovoAcesso(usuario, dispositivo) {
  const token = await criarToken(usuario.id, 'redefinicao_senha', 24);
  await email.enviarAvisoNovoAcesso(usuario, {
    quando: horarioBrasilia(), dispositivo: dispositivo.descricao, ip: dispositivo.ip, link: linkRedefinicao(token),
  });
}

// POST /api/auth/cadastro  { nome, email, senha }
router.post('/cadastro', limitador, async (req, res) => {
  const { erros, dados } = validarCadastro(req.body || {});
  if (Object.keys(erros).length) return res.status(400).json({ erro: 'Confira os dados informados.', campos: erros });

  const existe = await pool.query('SELECT id FROM usuarios WHERE lower(email) = $1', [dados.email]);
  if (existe.rows.length) return res.status(409).json({ erro: 'Este e-mail já está cadastrado.', campos: { email: 'Este e-mail já está cadastrado.' } });

  const senhaHash = await bcrypt.hash(dados.senha, CUSTO_BCRYPT);
  const { rows } = await pool.query(
    `INSERT INTO usuarios (nome, email, senha_hash) VALUES ($1, $2, $3) RETURNING id, nome, email, email_verificado, criado_em`,
    [dados.nome, dados.email, senhaHash]
  );
  try {
    await enviarLinkConfirmacao(rows[0]);
    return res.status(201).json({ mensagem: 'Conta criada. Enviamos um link de confirmação para o seu e-mail.' });
  } catch (e) {
    logarFalha('confirmação')(e);
    return res.status(201).json({ mensagem: 'Conta criada, mas não conseguimos enviar o e-mail agora. Use "reenviar confirmação" em instantes.', emailEnviado: false });
  }
});

// GET /api/auth/confirmar?token=...
router.get('/confirmar', async (req, res) => {
  const usuarioId = await consumirToken(req.query.token, 'verificacao_email');
  if (usuarioId) {
    await pool.query('UPDATE usuarios SET email_verificado = TRUE, atualizado_em = NOW() WHERE id = $1', [usuarioId]);
  }
  res.status(usuarioId ? 200 : 400).send(paginaSimples(usuarioId
    ? { titulo: 'E-mail confirmado', texto: 'Sua conta está ativa. Você já pode entrar no Belnomy.', rotuloBotao: 'Entrar no Belnomy', urlBotao: config.urlFrontend }
    : { titulo: 'Link inválido ou expirado', texto: LINK_INVALIDO, rotuloBotao: 'Ir para o Belnomy', urlBotao: config.urlFrontend }));
});

// GET /api/auth/confirmar-troca-email?token=...
router.get('/confirmar-troca-email', async (req, res) => {
  const pagina = (status, titulo, texto) => res.status(status).send(paginaSimples({ titulo, texto, rotuloBotao: 'Ir para o Belnomy', urlBotao: config.urlFrontend }));
  const dados = await gastarToken(req.query.token, 'troca_email');
  if (!dados || !dados.novoEmail) return pagina(400, 'Link inválido ou expirado', 'Este link já foi usado ou expirou. Peça a troca de novo nas configurações da conta.');

  const antes = (await pool.query('SELECT nome, email FROM usuarios WHERE id = $1', [dados.usuarioId])).rows[0];
  if (!antes) return pagina(400, 'Link inválido ou expirado', 'A conta deste link não existe mais.');
  try {
    await pool.query('UPDATE usuarios SET email = $1, email_verificado = TRUE, atualizado_em = NOW() WHERE id = $2', [dados.novoEmail, dados.usuarioId]);
  } catch (e) {
    if (e.code === '23505') return pagina(409, 'E-mail já em uso', 'Outra conta passou a usar este e-mail depois do seu pedido. Escolha outro endereço nas configurações da conta.');
    throw e;
  }
  await pool.query('UPDATE tokens_usuario SET usado_em = NOW() WHERE usuario_id = $1 AND usado_em IS NULL', [dados.usuarioId]);
  email.enviarAvisoEmailAlterado(antes, antes.email, dados.novoEmail).catch(logarFalha('aviso de e-mail alterado'));
  pagina(200, 'E-mail alterado', `Pronto. Agora você entra no Belnomy com ${dados.novoEmail}.`);
});

// POST /api/auth/reenviar-confirmacao  { email }
router.post('/reenviar-confirmacao', limitador, async (req, res) => {
  const em = normalizarEmail((req.body || {}).email);
  const { rows } = await pool.query('SELECT id, nome, email, email_verificado FROM usuarios WHERE lower(email) = $1', [em]);
  if (rows[0] && !rows[0].email_verificado) enviarLinkConfirmacao(rows[0]).catch(logarFalha('reenvio de confirmação'));
  res.json({ mensagem: 'Se existir uma conta não confirmada com este e-mail, enviamos um novo link.' });
});

// POST /api/auth/login  { email, senha }
router.post('/login', limitador, async (req, res) => {
  const em = normalizarEmail((req.body || {}).email);
  const senha = String((req.body || {}).senha || '');
  const { rows } = await pool.query(
    'SELECT id, nome, email, senha_hash, email_verificado, sessao_versao, criado_em FROM usuarios WHERE lower(email) = $1', [em]
  );
  const usuario = rows[0];
  const senhaOk = await bcrypt.compare(senha, usuario ? usuario.senha_hash : HASH_FALSO);
  if (!usuario || !senhaOk) return res.status(401).json({ erro: 'E-mail ou senha incorretos.' });
  if (!usuario.email_verificado) {
    return res.status(403).json({ erro: 'Confirme seu e-mail antes de entrar.', codigo: 'EMAIL_NAO_VERIFICADO' });
  }
  criarSessao(res, usuario);
  const dispositivo = await registrarDispositivo(req, res, usuario.id);
  if (dispositivo.novo) avisarNovoAcesso(usuario, dispositivo).catch(logarFalha('aviso de novo acesso'));
  res.json({ usuario: usuarioPublico(usuario) });
});

// POST /api/auth/logout
router.post('/logout', (req, res) => {
  encerrarSessao(res);
  res.json({ mensagem: 'Você saiu da sua conta.' });
});

// GET /api/auth/eu
router.get('/eu', autenticar, async (req, res) => {
  const { rows } = await pool.query('SELECT id, nome, email, email_verificado, criado_em FROM usuarios WHERE id = $1', [req.usuarioId]);
  res.json({ usuario: usuarioPublico(rows[0]) });
});

// POST /api/auth/esqueci-senha  { email }
router.post('/esqueci-senha', limitador, async (req, res) => {
  const em = normalizarEmail((req.body || {}).email);
  const { rows } = await pool.query('SELECT id, nome, email FROM usuarios WHERE lower(email) = $1', [em]);
  if (rows[0]) {
    criarToken(rows[0].id, 'redefinicao_senha', 1)
      .then((token) => email.enviarRedefinicaoSenha(rows[0], linkRedefinicao(token)))
      .catch(logarFalha('redefinição de senha'));
  }
  res.json({ mensagem: 'Se existir uma conta com este e-mail, enviamos um link para redefinir a senha.' });
});

// GET /api/auth/redefinir-senha?token=...
router.get('/redefinir-senha', async (req, res) => {
  if (!(await tokenValido(req.query.token, 'redefinicao_senha'))) {
    return res.status(400).send(paginaSimples({ titulo: 'Link inválido ou expirado', texto: LINK_INVALIDO, rotuloBotao: 'Ir para o Belnomy', urlBotao: config.urlFrontend }));
  }
  res.send(paginaRedefinicao({ token: req.query.token }));
});

// POST /api/auth/redefinir-senha  { token, novaSenha, confirmarSenha? }  (JSON ou formulário HTML)
router.post('/redefinir-senha', limitador, express.urlencoded({ extended: false, limit: '20kb' }), async (req, res) => {
  const ehFormulario = !req.is('application/json');
  const { token, novaSenha, confirmarSenha } = req.body || {};

  const falha = (status, mensagem, mostrarFormulario) => {
    if (!ehFormulario) return res.status(status).json({ erro: mensagem });
    if (mostrarFormulario) return res.status(status).send(paginaRedefinicao({ token, erro: mensagem }));
    return res.status(status).send(paginaSimples({ titulo: 'Link inválido ou expirado', texto: mensagem, rotuloBotao: 'Ir para o Belnomy', urlBotao: config.urlFrontend }));
  };

  const erroSenha = validarSenha(novaSenha);
  if (erroSenha) return falha(400, erroSenha, true);
  if (confirmarSenha !== undefined && confirmarSenha !== novaSenha) return falha(400, 'As duas senhas não são iguais.', true);

  const usuarioId = await consumirToken(token, 'redefinicao_senha');
  if (!usuarioId) return falha(400, LINK_INVALIDO, false);

  const senhaHash = await bcrypt.hash(String(novaSenha), CUSTO_BCRYPT);
  const { rows } = await pool.query(
    `UPDATE usuarios SET senha_hash = $1, email_verificado = TRUE, sessao_versao = sessao_versao + 1, atualizado_em = NOW()
     WHERE id = $2 RETURNING nome, email`,
    [senhaHash, usuarioId]
  );
  email.enviarAvisoSenhaAlterada(rows[0], config.urlFrontend).catch(logarFalha('aviso de senha alterada'));

  if (!ehFormulario) return res.json({ mensagem: 'Senha alterada. Você já pode entrar com a nova senha.' });
  res.send(paginaSimples({ titulo: 'Senha alterada', texto: 'Sua nova senha já está valendo. As sessões abertas em outros dispositivos foram encerradas.', rotuloBotao: 'Entrar no Belnomy', urlBotao: config.urlFrontend }));
});

module.exports = router;
