const config = require('../config');

class ErroIA extends Error {}

// Chama o /api/chat do Ollama; tenta de novo sem "think" se o modelo não aceitar o parâmetro.
async function chamarChat(corpo, signal) {
  const chamar = (c) => fetch(`${config.ia.url}/api/chat`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(c), signal,
  });
  let r;
  try {
    r = await chamar(corpo);
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new ErroIA('A IA não está respondendo. Confira se o Ollama está aberto.');
  }
  if (r.ok) return r;
  const txt = await r.text();
  if (corpo.think !== undefined && /think/i.test(txt)) {
    const { think, ...resto } = corpo;
    r = await chamar(resto);
    if (r.ok) return r;
  }
  console.error(`Ollama (chat) respondeu ${r.status}: ${txt}`);
  throw new ErroIA(`A IA respondeu com erro (${r.status}).`);
}

const opcoesPadrao = (extra = {}) => ({ temperature: 0, seed: 42, num_ctx: config.ia.contexto, ...extra });

// Pede uma resposta em JSON seguindo o esquema e devolve o objeto; com "pensar", o modelo raciocina antes de responder.
async function gerarJson({ sistema, usuario, esquema, opcoes, signal, pensar = false }) {
  const options = opcoesPadrao(opcoes);
  if (pensar && options.num_predict === undefined) options.num_predict = 8192;
  const r = await chamarChat({
    model: config.ia.modeloChat, stream: false, think: Boolean(pensar), format: esquema, options,
    messages: [{ role: 'system', content: sistema }, { role: 'user', content: usuario }],
  }, signal);
  const dados = await r.json();
  if (dados.prompt_eval_count > options.num_ctx * 0.85) {
    console.warn(`Aviso: o pedido à IA usou ${dados.prompt_eval_count} de ${options.num_ctx} tokens de contexto; perto do limite o começo das instruções é cortado. Aumente CHAT_CTX no .env.`);
  }
  try {
    return JSON.parse(dados.message.content);
  } catch {
    if (pensar) return gerarJson({ sistema, usuario, esquema, opcoes, signal, pensar: false });
    return null;
  }
}

// Gera texto em streaming, chamando aoTexto a cada pedaço, e devolve o texto completo.
async function gerarTexto({ mensagens, opcoes, signal, aoTexto }) {
  const r = await chamarChat({
    model: config.ia.modeloChat, stream: true, think: false,
    options: opcoesPadrao({ temperature: 0.3, ...opcoes }),
    messages: mensagens,
  }, signal);
  const decoder = new TextDecoder();
  let resto = '';
  let completo = '';
  for await (const pedaco of r.body) {
    resto += decoder.decode(pedaco, { stream: true });
    const linhas = resto.split('\n');
    resto = linhas.pop();
    for (const linha of linhas) {
      if (!linha.trim()) continue;
      let j;
      try { j = JSON.parse(linha); } catch { continue; }
      const t = j.message && j.message.content ? j.message.content : '';
      if (t) { completo += t; aoTexto(t); }
    }
  }
  return completo;
}

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

// Gera os vetores dos textos no processador, deixando a placa de vídeo livre para o modelo de chat.
async function embeddings(textos, signal) {
  const entrada = textos.map((t) => String(t).trim() || '-');
  for (let tentativa = 1; tentativa <= 3; tentativa++) {
    let r;
    try {
      r = await fetch(`${config.ia.url}/api/embed`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: config.ia.modeloEmbedding, input: entrada, options: config.ia.embeddingNaGpu ? undefined : { num_gpu: 0 } }), signal,
      });
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      throw new ErroIA('A IA não está respondendo. Confira se o Ollama está aberto.');
    }
    if (r.ok) {
      const { embeddings: e } = await r.json();
      return e.map((v) => '[' + v.join(',') + ']');
    }
    const detalhe = await r.text().catch(() => '');
    console.error(`Ollama (embed) respondeu ${r.status} na tentativa ${tentativa}: ${detalhe}`);
    if (r.status < 500 || tentativa === 3) throw new ErroIA(`O modelo de busca respondeu com erro (${r.status}).`);
    await esperar(1500 * tentativa);
  }
}

module.exports = { gerarJson, gerarTexto, embeddings, ErroIA };
