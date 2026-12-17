const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const config = require('./config');

const app = express();
app.disable('x-powered-by');
if (config.producao) app.set('trust proxy', 1);
app.use(helmet());
app.use(cors({ origin: config.urlFrontend, credentials: true }));
app.use(express.json({ limit: '100kb' }));
app.use(express.urlencoded({ extended: false, limit: '20kb' }));
app.use(cookieParser());

app.get('/api/saude', (req, res) => res.json({ ok: true }));
app.use('/api/auth', require('./routes/auth'));
app.use('/api/conta', require('./routes/conta'));
app.use('/api/chats', require('./routes/chats'));
app.use('/api/revisao', require('./routes/revisao'));

app.use((req, res) => res.status(404).json({ erro: 'Rota não encontrada.' }));
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ erro: 'Corpo da requisição não é um JSON válido.' });
  console.error(err);
  res.status(500).json({ erro: 'Erro interno no servidor.' });
});

module.exports = app;
