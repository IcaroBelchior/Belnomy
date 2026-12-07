const app = require('./app');
const config = require('./config');

app.listen(config.porta, () => {
  console.log(`Belnomy API rodando em ${config.urlApi}`);
});
