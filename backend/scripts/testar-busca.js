require('dotenv').config();
const { Pool } = require('pg');

const OLLAMA_URL = process.env.OLLAMA_URL || 'http://localhost:11434';
const MODELO = process.env.EMBEDDING_MODEL || 'bge-m3';
const pool = new Pool();

async function embedding(texto) {
  const r = await fetch(`${OLLAMA_URL}/api/embed`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: MODELO, input: texto }),
  });
  if (!r.ok) throw new Error(`Ollama respondeu ${r.status}`);
  const { embeddings } = await r.json();
  return '[' + embeddings[0].join(',') + ']';
}

async function main() {
  const pergunta = process.argv.slice(2).join(' ');
  if (!pergunta) {
    console.log('Uso: node scripts/testar-busca.js "sua pergunta"');
    process.exit(1);
  }
  const vetor = await embedding(pergunta);

  for (const tabela of ['diagnosticos', 'intervencoes', 'resultados']) {
    const { rows } = await pool.query(
      `SELECT codigo, titulo, 1 - (embedding <=> $1::vector) AS similaridade
       FROM ${tabela}
       WHERE embedding IS NOT NULL
       ORDER BY embedding <=> $1::vector
       LIMIT 5`,
      [vetor]
    );
    console.log(`\n== ${tabela} ==`);
    rows.forEach((l) => console.log(`${l.similaridade.toFixed(3)}  ${l.codigo}  ${l.titulo}`));
  }
  await pool.end();
}

main().catch(async (e) => {
  console.error('Erro:', e.message);
  await pool.end();
  process.exit(1);
});
