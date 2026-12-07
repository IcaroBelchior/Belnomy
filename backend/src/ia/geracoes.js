// Gerações em andamento, uma por usuário. Elas continuam no servidor mesmo se o navegador sair da conversa.
const ativas = new Map();

// Devolve a geração em andamento do usuário (ou null).
function geracaoDoUsuario(usuarioId) {
  return ativas.get(usuarioId) || null;
}

// Registra uma nova geração do usuário, que guarda os eventos para quem se conectar depois.
function criarGeracao(usuarioId, chatId) {
  const g = { usuarioId, chatId, eventos: [], ouvintes: new Set(), controle: new AbortController(), terminada: false };
  g.emitir = (evento, dados) => {
    g.eventos.push([evento, dados]);
    g.ouvintes.forEach((ouvir) => ouvir(evento, dados));
  };
  g.terminar = () => {
    g.terminada = true;
    if (ativas.get(usuarioId) === g) ativas.delete(usuarioId);
    g.ouvintes.forEach((ouvir) => ouvir(null));
    g.ouvintes.clear();
  };
  ativas.set(usuarioId, g);
  return g;
}

// Liga uma resposta HTTP à geração: reenvia o que já aconteceu e transmite o resto em Server-Sent Events.
function conectar(res, g) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  const escrever = (evento, dados) => { if (!res.writableEnded) res.write(`event: ${evento}\ndata: ${JSON.stringify(dados)}\n\n`); };
  for (const [evento, dados] of g.eventos) escrever(evento, dados);
  if (g.terminada) { res.end(); return; }
  const ouvinte = (evento, dados) => {
    if (evento === null) res.end();
    else escrever(evento, dados);
  };
  g.ouvintes.add(ouvinte);
  res.on('close', () => g.ouvintes.delete(ouvinte));
}

module.exports = { geracaoDoUsuario, criarGeracao, conectar };
