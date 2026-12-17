const express = require('express');
const { rateLimit } = require('express-rate-limit');
const pool = require('../db');
const { autenticar } = require('../middlewares/autenticar');
const { analisarCaso } = require('../ia/analise');
const { classificar, atualizarCaso, responderPergunta, responderConversa, gerarTitulo } = require('../ia/conversa');
const { textoMudancas } = require('../ia/resposta');
const { entrarNaFila } = require('../ia/fila');
const { ErroIA } = require('../ia/ollama');
const { geracaoDoUsuario, criarGeracao, conectar } = require('../ia/geracoes');

const router = express.Router();
const MAX_MENSAGEM = 8000;

const limiteMensagens = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => `usuario-${req.usuarioId}`,
  message: { erro: 'Você enviou muitas mensagens em pouco tempo. Aguarde alguns minutos.' },
});

router.use(autenticar);

const chatPublico = (c) => ({ id: c.id, titulo: c.titulo, criadoEm: c.criado_em, atualizadoEm: c.atualizado_em });

// Tira do que vai para o navegador o pacote interno usado pela IA.
function mensagemPublica(m) {
  const { pacote, oferecidos, consultados, ...dados } = m.dados || {};
  const avaliacao = typeof m.util === 'boolean' ? { util: m.util, comentario: m.comentario || '' } : null;
  return { id: m.id, papel: m.papel, conteudo: m.conteudo, dados: m.dados ? dados : null, avaliacao, criadoEm: m.criado_em };
}

// Mensagens da conversa com a avaliação que o próprio aluno deu a cada resposta (sem a migração 016, sem avaliação).
async function listarMensagens(chatId, usuarioId) {
  try {
    return (await pool.query(
      `SELECT m.id, m.papel, m.conteudo, m.dados, m.criado_em, a.util, a.comentario
       FROM mensagens m LEFT JOIN avaliacoes_respostas a ON a.mensagem_id = m.id AND a.usuario_id = $2
       WHERE m.chat_id = $1 ORDER BY m.id`, [chatId, usuarioId])).rows;
  } catch (e) {
    if (e.code !== '42P01') throw e;
    return (await pool.query('SELECT id, papel, conteudo, dados, criado_em FROM mensagens WHERE chat_id = $1 ORDER BY id', [chatId])).rows;
  }
}

// Busca o chat só se ele pertencer ao usuário logado.
async function buscarChat(id, usuarioId) {
  if (!/^\d+$/.test(String(id))) return null;
  const { rows } = await pool.query('SELECT * FROM chats WHERE id = $1 AND usuario_id = $2', [id, usuarioId]);
  return rows[0] || null;
}

// Recusa o pedido se o usuário já tiver uma resposta sendo gerada.
function recusarSeOcupado(req, res) {
  const ativa = geracaoDoUsuario(req.usuarioId);
  if (!ativa) return false;
  res.status(409).json({
    erro: 'Já tem uma resposta sendo gerada. Aguarde ela terminar ou pare a resposta antes de enviar outra mensagem.',
    codigo: 'GERANDO', chatId: ativa.chatId,
  });
  return true;
}

// GET /api/chats
router.get('/', async (req, res) => {
  const { rows } = await pool.query(
    'SELECT id, titulo, criado_em, atualizado_em FROM chats WHERE usuario_id = $1 ORDER BY atualizado_em DESC LIMIT 300', [req.usuarioId]);
  const ativa = geracaoDoUsuario(req.usuarioId);
  res.json({ chats: rows.map(chatPublico), gerandoId: ativa ? ativa.chatId : null });
});

// POST /api/chats
router.post('/', async (req, res) => {
  const { rows } = await pool.query(
    'INSERT INTO chats (usuario_id, titulo, atualizado_em) VALUES ($1, NULL, NOW()) RETURNING *', [req.usuarioId]);
  res.status(201).json({ chat: chatPublico(rows[0]) });
});

// GET /api/chats/:id
router.get('/:id', async (req, res) => {
  const chat = await buscarChat(req.params.id, req.usuarioId);
  if (!chat) return res.status(404).json({ erro: 'Conversa não encontrada.' });
  const rows = await listarMensagens(chat.id, req.usuarioId);
  const ativa = geracaoDoUsuario(req.usuarioId);
  res.json({ chat: chatPublico(chat), mensagens: rows.map(mensagemPublica), gerando: Boolean(ativa && ativa.chatId === chat.id) });
});

// PATCH /api/chats/:id  { titulo }
router.patch('/:id', async (req, res) => {
  const titulo = String((req.body || {}).titulo || '').replace(/\s+/g, ' ').trim();
  if (!titulo || titulo.length > 80) return res.status(400).json({ erro: 'O título precisa ter de 1 a 80 caracteres.' });
  const { rows } = await pool.query(
    'UPDATE chats SET titulo = $1 WHERE id = $2 AND usuario_id = $3 RETURNING *', [titulo, req.params.id, req.usuarioId]);
  if (!rows[0]) return res.status(404).json({ erro: 'Conversa não encontrada.' });
  res.json({ chat: chatPublico(rows[0]) });
});

// DELETE /api/chats/:id
router.delete('/:id', async (req, res) => {
  const chat = await buscarChat(req.params.id, req.usuarioId);
  if (!chat) return res.status(404).json({ erro: 'Conversa não encontrada.' });
  const ativa = geracaoDoUsuario(req.usuarioId);
  if (ativa && ativa.chatId === chat.id) ativa.controle.abort();
  await pool.query('DELETE FROM chats WHERE id = $1', [chat.id]);
  res.json({ mensagem: 'Conversa excluída.' });
});

// Gera a resposta da IA, salva no banco e publica cada passo na geração (para quem estiver acompanhando).
async function gerarResposta(g, chat, preparar) {
  const { signal } = g.controle;
  let liberar = null;
  let parcial = '';
  try {
    const { usuarioMsg, anteriores } = await preparar();
    const conteudo = usuarioMsg.conteudo;
    g.emitir('usuario', { mensagem: mensagemPublica(usuarioMsg) });
    liberar = await entrarNaFila(() => g.emitir('etapa', { texto: 'Aguardando a vez' }));
    if (signal.aborted) throw new Error('parado');

    const recentes = [...anteriores].reverse();
    const ultimaAnalise = recentes.find((m) => m.papel === 'ia' && m.dados && m.dados.tipo === 'analise' && (m.dados.estrutura || m.dados.pacote));
    const ultimaIa = recentes.find((m) => m.papel === 'ia');
    const pedidoDados = ultimaIa && ultimaIa.dados && ultimaIa.dados.tipo === 'pedido_dados' ? ultimaIa : null;
    g.emitir('etapa', { texto: 'Pensando' });
    const pedido = await classificar(conteudo, Boolean(ultimaAnalise), signal);

    let texto;
    let dados;
    let idsDiagnosticos = null;
    if (pedido.tipo === 'conversa') {
      texto = await responderConversa({
        mensagem: conteudo, historico: anteriores, signal,
        aoTexto: (t) => { parcial += t; g.emitir('delta', { texto: t }); },
      });
      dados = { tipo: 'conversa' };
    } else if (pedido.tipo === 'caso') {
      let caso = conteudo;
      let mudancasCaso = null;
      if (pedido.complementa && ultimaAnalise && ultimaAnalise.dados.caso) {
        g.emitir('etapa', { texto: 'Atualizando o caso' });
        ({ caso, mudancas: mudancasCaso } = await atualizarCaso(ultimaAnalise.dados.caso, conteudo, signal));
      } else if (pedidoDados && pedidoDados.dados.caso) {
        caso = `${pedidoDados.dados.caso}\n${conteudo}`;
      }
      const r = await analisarCaso(caso, { signal, foco: pedido.foco, aoEtapa: (t) => g.emitir('etapa', { texto: t }) });
      texto = r.texto;
      const anterior = ultimaAnalise && ultimaAnalise.dados.estrutura;
      if (mudancasCaso && anterior && r.dados.estrutura) texto = `${textoMudancas(anterior, r.dados.estrutura, mudancasCaso)}\n\n${texto}`;
      dados = { ...r.dados, caso, ...(mudancasCaso ? { mudancasCaso, analiseAnterior: ultimaAnalise.id } : {}) };
      idsDiagnosticos = r.ids ? r.ids.diagnosticos : null;
      g.emitir('delta', { texto });
    } else {
      g.emitir('etapa', { texto: 'Consultando a base' });
      const r = await responderPergunta({
        pergunta: conteudo, historico: anteriores, analiseAnterior: ultimaAnalise ? ultimaAnalise.dados : null,
        sobreAnalise: pedido.sobreAnalise, foco: pedido.foco, signal,
        aoTexto: (t) => { parcial += t; g.emitir('delta', { texto: t }); },
        aoReiniciar: () => { parcial = ''; g.emitir('reinicio', { texto: 'Conferindo os códigos citados' }); },
      });
      texto = r.texto;
      dados = { tipo: 'resposta', avisos: r.avisos, foco: pedido.foco, refeita: r.refeita, referencias: r.referencias, consultados: r.consultados };
    }

    const iaMsg = (await pool.query(
      `INSERT INTO mensagens (chat_id, papel, conteudo, dados, diagnosticos_referenciados)
       VALUES ($1, 'ia', $2, $3, $4) RETURNING id, papel, conteudo, dados, criado_em`,
      [chat.id, texto, dados, idsDiagnosticos])).rows[0];
    await pool.query('UPDATE chats SET atualizado_em = NOW() WHERE id = $1', [chat.id]);

    if (!chat.titulo) {
      const primeira = anteriores.find((m) => m.papel === 'usuario');
      const titulo = await gerarTitulo(primeira ? primeira.conteudo : conteudo);
      await pool.query('UPDATE chats SET titulo = $1 WHERE id = $2', [titulo, chat.id]);
      g.emitir('titulo', { titulo });
    }
    g.emitir('fim', { mensagem: mensagemPublica(iaMsg) });
  } catch (e) {
    if (signal.aborted) {
      let salva = null;
      if (parcial.trim()) {
        salva = (await pool.query(
          "INSERT INTO mensagens (chat_id, papel, conteudo, dados) VALUES ($1, 'ia', $2, $3) RETURNING id, papel, conteudo, dados, criado_em",
          [chat.id, parcial, { tipo: 'resposta', interrompida: true }]).catch(() => ({ rows: [] }))).rows[0] || null;
      }
      g.emitir('parado', { mensagem: salva ? mensagemPublica(salva) : null });
    } else {
      if (!(e instanceof ErroIA)) console.error(e);
      g.emitir('erro', { erro: e instanceof ErroIA ? e.message : 'Algo deu errado ao gerar a resposta. Tente de novo.' });
    }
  } finally {
    if (liberar) liberar();
    g.terminar();
  }
}

// POST /api/chats/:id/mensagens  { conteudo, substituir? }  (substituir = id de uma mensagem do aluno que foi editada)
router.post('/:id/mensagens', limiteMensagens, async (req, res) => {
  const chat = await buscarChat(req.params.id, req.usuarioId);
  if (!chat) return res.status(404).json({ erro: 'Conversa não encontrada.' });
  const conteudo = String((req.body || {}).conteudo || '').trim();
  if (!conteudo) return res.status(400).json({ erro: 'Escreva uma mensagem.' });
  if (conteudo.length > MAX_MENSAGEM) return res.status(400).json({ erro: `A mensagem pode ter no máximo ${MAX_MENSAGEM} caracteres.` });

  const substituir = (req.body || {}).substituir;
  let idSubstituir = null;
  if (substituir !== undefined && substituir !== null) {
    const { rows } = await pool.query("SELECT id FROM mensagens WHERE id = $1 AND chat_id = $2 AND papel = 'usuario'", [Number(substituir) || 0, chat.id]);
    if (!rows[0]) return res.status(404).json({ erro: 'A mensagem que você quer editar não existe mais.' });
    idSubstituir = rows[0].id;
  }
  if (recusarSeOcupado(req, res)) return;

  const g = criarGeracao(req.usuarioId, chat.id);
  conectar(res, g);
  await gerarResposta(g, chat, async () => {
    if (idSubstituir) await pool.query('DELETE FROM mensagens WHERE chat_id = $1 AND id >= $2', [chat.id, idSubstituir]);
    const anteriores = (await pool.query('SELECT id, papel, conteudo, dados FROM mensagens WHERE chat_id = $1 ORDER BY id', [chat.id])).rows;
    const usuarioMsg = (await pool.query(
      "INSERT INTO mensagens (chat_id, papel, conteudo) VALUES ($1, 'usuario', $2) RETURNING id, papel, conteudo, dados, criado_em",
      [chat.id, conteudo])).rows[0];
    await pool.query('UPDATE chats SET atualizado_em = NOW() WHERE id = $1', [chat.id]);
    return { usuarioMsg, anteriores };
  });
});

// POST /api/chats/:id/regenerar  — apaga a última resposta e gera outra para a última mensagem do aluno
router.post('/:id/regenerar', limiteMensagens, async (req, res) => {
  const chat = await buscarChat(req.params.id, req.usuarioId);
  if (!chat) return res.status(404).json({ erro: 'Conversa não encontrada.' });
  const { rows } = await pool.query(
    "SELECT id, papel, conteudo, dados, criado_em FROM mensagens WHERE chat_id = $1 AND papel = 'usuario' ORDER BY id DESC LIMIT 1", [chat.id]);
  const ultima = rows[0];
  if (!ultima) return res.status(400).json({ erro: 'Não há mensagem para responder de novo.' });
  if (recusarSeOcupado(req, res)) return;

  const g = criarGeracao(req.usuarioId, chat.id);
  conectar(res, g);
  await gerarResposta(g, chat, async () => {
    await pool.query('DELETE FROM mensagens WHERE chat_id = $1 AND id > $2', [chat.id, ultima.id]);
    const anteriores = (await pool.query('SELECT id, papel, conteudo, dados FROM mensagens WHERE chat_id = $1 AND id < $2 ORDER BY id', [chat.id, ultima.id])).rows;
    return { usuarioMsg: ultima, anteriores };
  });
});

// POST /api/chats/:id/mensagens/:mensagemId/avaliacao  { util: true | false | null, comentario? }
router.post('/:id/mensagens/:mensagemId/avaliacao', async (req, res) => {
  const chat = await buscarChat(req.params.id, req.usuarioId);
  if (!chat) return res.status(404).json({ erro: 'Conversa não encontrada.' });
  const { rows } = await pool.query("SELECT id FROM mensagens WHERE id = $1 AND chat_id = $2 AND papel = 'ia'", [Number(req.params.mensagemId) || 0, chat.id]);
  if (!rows[0]) return res.status(404).json({ erro: 'Resposta não encontrada.' });
  const { util, comentario } = req.body || {};
  if (util !== null && typeof util !== 'boolean') return res.status(400).json({ erro: 'Avaliação inválida.' });
  const texto = String(comentario || '').trim().slice(0, 1000) || null;
  try {
    if (util === null) {
      await pool.query('DELETE FROM avaliacoes_respostas WHERE mensagem_id = $1 AND usuario_id = $2', [rows[0].id, req.usuarioId]);
      return res.json({ avaliacao: null });
    }
    await pool.query(
      `INSERT INTO avaliacoes_respostas (mensagem_id, usuario_id, util, comentario) VALUES ($1, $2, $3, $4)
       ON CONFLICT (mensagem_id, usuario_id) DO UPDATE SET util = EXCLUDED.util, comentario = EXCLUDED.comentario, atualizado_em = NOW()`,
      [rows[0].id, req.usuarioId, util, texto]);
    return res.json({ avaliacao: { util, comentario: texto || '' } });
  } catch (e) {
    if (e.code === '42P01') return res.status(503).json({ erro: 'A avaliação das respostas ainda não está ativada no servidor (falta a migração 016).' });
    throw e;
  }
});

// GET /api/chats/:id/acompanhar  — reconecta a uma resposta que ainda está sendo gerada
router.get('/:id/acompanhar', async (req, res) => {
  const chat = await buscarChat(req.params.id, req.usuarioId);
  if (!chat) return res.status(404).json({ erro: 'Conversa não encontrada.' });
  const ativa = geracaoDoUsuario(req.usuarioId);
  if (!ativa || ativa.chatId !== chat.id) return res.status(404).json({ erro: 'Não há resposta sendo gerada nesta conversa.' });
  conectar(res, ativa);
});

// POST /api/chats/:id/parar  — interrompe a resposta em andamento (o trecho já escrito fica salvo)
router.post('/:id/parar', async (req, res) => {
  const ativa = geracaoDoUsuario(req.usuarioId);
  if (!ativa || String(ativa.chatId) !== String(req.params.id)) return res.json({ mensagem: 'Nada para parar.' });
  ativa.controle.abort();
  res.json({ mensagem: 'Resposta interrompida.' });
});

module.exports = router;
