require('dotenv').config({ quiet: true });

function obrigatorio(nome) {
  const valor = process.env[nome];
  if (!valor) throw new Error(`A variável ${nome} não está definida no .env`);
  return valor;
}

const jwtSegredo = obrigatorio('JWT_SECRET');
if (jwtSegredo.length < 32 || jwtSegredo.startsWith('troque_')) {
  throw new Error('JWT_SECRET muito curto ou ainda com o valor de exemplo. Gere um novo (veja o .env.example).');
}

module.exports = {
  porta: Number(process.env.PORT || 3001),
  producao: process.env.NODE_ENV === 'production',
  jwtSegredo,
  urlApi: process.env.APP_URL || 'http://localhost:3001',
  urlFrontend: process.env.FRONTEND_URL || 'http://localhost:5173',
  smtp: {
    host: process.env.SMTP_HOST || 'localhost',
    port: Number(process.env.SMTP_PORT || 1025),
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
  },
  emailRemetente: process.env.EMAIL_FROM || 'Belnomy <nao-responda@belnomy.local>',
  ia: {
    url: process.env.OLLAMA_URL || 'http://localhost:11434',
    modeloChat: process.env.CHAT_MODEL || 'qwen3.5:4b',
    modeloEmbedding: process.env.EMBEDDING_MODEL || 'bge-m3',
    embeddingNaGpu: process.env.EMBEDDING_GPU === '1',
    contexto: Number(process.env.CHAT_CTX || 8192),
    pensar: process.env.IA_PENSAR === '1',
    votos: Math.max(1, Number(process.env.IA_VOTOS || 1)),
  },
};
