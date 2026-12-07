// Fila simples: só uma geração de IA por vez, para não dividir a placa de vídeo entre pedidos.
let atual = Promise.resolve();
let esperando = 0;

// Entra na fila e devolve a função que libera a vez; avisa se precisou esperar.
async function entrarNaFila(aoEsperar) {
  let liberar;
  const minhaVez = new Promise((r) => { liberar = r; });
  const anterior = atual;
  atual = anterior.then(() => minhaVez);
  if (esperando > 0 && aoEsperar) aoEsperar();
  esperando++;
  await anterior;
  return () => { esperando--; liberar(); };
}

module.exports = { entrarNaFila };
