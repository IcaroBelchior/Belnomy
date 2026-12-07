// Gera embeddings (bge-m3 via Ollama) para características definidoras, fatores relacionados, fatores de risco
// e condições associadas. Muitas frases se repetem entre diagnósticos (ex.: "Dispneia"), então o script vetoriza
// cada frase distinta UMA vez e grava o mesmo vetor em todas as linhas iguais. Pode ser interrompido e rodado de novo.
require('dotenv').config();
const { Pool } = require('pg');

const OLLAMA_URL = process.env.OLLAMA_URL || 'http://localhost:11434';
const MODELO = process.env.EMBEDDING_MODEL || 'bge-m3';
const DIMENSAO = 1024;
const TAMANHO_LOTE = 32;

const pool = new Pool();
const TABELAS = ['nanda_caracteristicas_definidoras', 'nanda_fatores_relacionados', 'nanda_fatores_risco', 'nanda_condicoes_associadas'];

async function gerarEmbeddings(textos) {
  const resposta = await fetch(`${OLLAMA_URL}/api/embed`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: MODELO, input: textos }),
  });
  if (!resposta.ok) throw new Error(`Ollama respondeu ${resposta.status}: ${await resposta.text()}`);
  const { embeddings } = await resposta.json();
  if (!embeddings || embeddings.length !== textos.length) {
    throw new Error('Quantidade de embeddings diferente da quantidade de textos.');
  }
  for (const v of embeddings) {
    if (v.length !== DIMENSAO) throw new Error(`Dimensão ${v.length}, esperado ${DIMENSAO}.`);
  }
  return embeddings;
}

async function processar(tabela) {
  let rows;
  try {
    ({ rows } = await pool.query(`SELECT DISTINCT descricao FROM ${tabela} WHERE embedding IS NULL ORDER BY descricao`));
  } catch (erro) {
    if (erro.code !== '42703') throw erro;
    console.log(`\n${tabela}: sem a coluna embedding; rode a migração 013 e depois este script de novo.`);
    return;
  }
  console.log(`\n${tabela}: ${rows.length} frases distintas sem embedding`);

  for (let i = 0; i < rows.length; i += TAMANHO_LOTE) {
    const lote = rows.slice(i, i + TAMANHO_LOTE);
    const vetores = await gerarEmbeddings(lote.map((l) => l.descricao));
    for (let j = 0; j < lote.length; j++) {
      const literal = '[' + vetores[j].join(',') + ']';
      await pool.query(
        `UPDATE ${tabela} SET embedding = $1::vector WHERE descricao = $2 AND embedding IS NULL`,
        [literal, lote[j].descricao]
      );
    }
    console.log(`  ${tabela}: ${Math.min(i + TAMANHO_LOTE, rows.length)}/${rows.length}`);
  }
}

async function main() {
  console.log(`Modelo: ${MODELO} | Ollama: ${OLLAMA_URL}`);
  for (const tabela of TABELAS) await processar(tabela);
  console.log('\nConcluído.');
  await pool.end();
}

main().catch(async (erro) => {
  console.error('\nErro:', erro.message);
  await pool.end();
  process.exit(1);
});
