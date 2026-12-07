export class ErroApi extends Error {
  constructor(mensagem, status, dados = {}) {
    super(mensagem);
    this.status = status;
    this.dados = dados;
    this.campos = dados.campos || {};
    this.codigo = dados.codigo;
  }
}

// Chama o backend com o cookie de sessão e devolve o JSON, ou lança ErroApi com a mensagem do servidor.
export async function api(caminho, { metodo = 'GET', corpo } = {}) {
  let resposta;
  try {
    resposta = await fetch(`/api${caminho}`, {
      method: metodo,
      credentials: 'include',
      headers: corpo ? { 'Content-Type': 'application/json' } : undefined,
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
  } catch {
    throw new ErroApi('Não foi possível conectar ao Belnomy. Confira sua internet e tente de novo.', 0);
  }
  const dados = await resposta.json().catch(() => ({}));
  if (!resposta.ok) {
    throw new ErroApi(dados.erro || 'Algo deu errado no servidor. Tente de novo em instantes.', resposta.status, dados);
  }
  return dados;
}

// Faz uma requisição que responde em streaming, chamando aoEvento(nome, dados) a cada evento recebido.
export async function transmitir(caminho, corpo, aoEvento, signal, metodo = 'POST') {
  let resposta;
  try {
    resposta = await fetch(`/api${caminho}`, {
      method: metodo,
      credentials: 'include',
      headers: metodo === 'POST' ? { 'Content-Type': 'application/json' } : undefined,
      body: metodo === 'POST' ? JSON.stringify(corpo || {}) : undefined,
      signal,
    });
  } catch (e) {
    if (e.name === 'AbortError') return;
    throw new ErroApi('Não foi possível conectar ao Belnomy. Confira sua internet e tente de novo.', 0);
  }
  if (!resposta.ok) {
    const dados = await resposta.json().catch(() => ({}));
    throw new ErroApi(dados.erro || 'Não foi possível enviar a mensagem.', resposta.status, dados);
  }
  const leitor = resposta.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const { done, value } = await leitor.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let fimBloco;
      while ((fimBloco = buffer.indexOf('\n\n')) >= 0) {
        const bloco = buffer.slice(0, fimBloco);
        buffer = buffer.slice(fimBloco + 2);
        const evento = bloco.match(/^event: (.*)$/m);
        const dados = bloco.match(/^data: (.*)$/m);
        if (evento && dados) aoEvento(evento[1], JSON.parse(dados[1]));
      }
    }
  } catch (e) {
    if (e.name !== 'AbortError') throw e;
  }
}

// Baixa um arquivo do backend com o nome indicado.
export async function baixarArquivo(caminho, nomeArquivo) {
  const resposta = await fetch(`/api${caminho}`, { credentials: 'include' });
  if (!resposta.ok) throw new ErroApi('Não foi possível baixar o arquivo.', resposta.status);
  const url = URL.createObjectURL(await resposta.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = nomeArquivo;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
