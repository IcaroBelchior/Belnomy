// Gera os embeddings (bge-m3 via Ollama) e grava nas colunas "embedding".
// Pode ser interrompido e rodado de novo: só processa linhas com embedding NULL.
require('dotenv').config();
const { Pool } = require('pg');

const OLLAMA_URL = process.env.OLLAMA_URL || 'http://localhost:11434';
const MODELO = process.env.EMBEDDING_MODEL || 'bge-m3';
const DIMENSAO = 1024;
const TAMANHO_LOTE = 16;
const LIMITE_TEXTO = 3000; // caracteres por texto

const pool = new Pool(); // lê PGHOST, PGPORT, PGUSER, PGPASSWORD, PGDATABASE do .env

const lista = (valor) => (valor ? valor : '');

// Cada entrada: tabela e a consulta que devolve id + o texto a ser vetorizado
const ALVOS = [
  {
    tabela: 'diagnosticos',
    sql: `
      SELECT d.id,
        'Diagnóstico de enfermagem ' || d.codigo || ': ' || d.titulo || '. Definição: ' || d.definicao
        || COALESCE('. Características definidoras: ' || (SELECT string_agg(descricao, '; ') FROM (SELECT descricao FROM nanda_caracteristicas_definidoras WHERE diagnostico_id = d.id ORDER BY id LIMIT 15) x), '')
        || COALESCE('. Fatores relacionados: ' || (SELECT string_agg(descricao, '; ') FROM (SELECT descricao FROM nanda_fatores_relacionados WHERE diagnostico_id = d.id ORDER BY id LIMIT 15) x), '')
        || COALESCE('. Fatores de risco: ' || (SELECT string_agg(descricao, '; ') FROM (SELECT descricao FROM nanda_fatores_risco WHERE diagnostico_id = d.id ORDER BY id LIMIT 15) x), '')
        AS texto
      FROM diagnosticos d
      WHERE d.embedding IS NULL
      ORDER BY d.id`,
  },
  {
    tabela: 'intervencoes',
    sql: `
      SELECT i.id,
        'Intervenção de enfermagem (NIC) ' || i.codigo || ': ' || i.titulo || '. Definição: ' || i.definicao
        || COALESCE('. Atividades: ' || (SELECT string_agg(descricao, '; ') FROM (SELECT descricao FROM nic_atividades WHERE intervencao_id = i.id ORDER BY ordem LIMIT 10) x), '')
        AS texto
      FROM intervencoes i
      WHERE i.embedding IS NULL
      ORDER BY i.id`,
  },
  {
    tabela: 'resultados',
    sql: `
      SELECT r.id,
        'Resultado de enfermagem (NOC) ' || r.codigo || ': ' || r.titulo || '. Definição: ' || r.definicao
        || COALESCE('. Indicadores: ' || (SELECT string_agg(descricao, '; ') FROM (SELECT descricao FROM noc_indicadores WHERE resultado_id = r.id ORDER BY codigo LIMIT 10) x), '')
        AS texto
      FROM resultados r
      WHERE r.embedding IS NULL
      ORDER BY r.id`,
  },
];

async function gerarEmbeddings(textos) {
  const resposta = await fetch(`${OLLAMA_URL}/api/embed`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: MODELO, input: textos, options: process.env.EMBEDDING_GPU === '1' ? undefined : { num_gpu: 0 } }),
  });
  if (!resposta.ok) {
    throw new Error(`Ollama respondeu ${resposta.status}: ${await resposta.text()}`);
  }
  const { embeddings } = await resposta.json();
  if (!embeddings || embeddings.length !== textos.length) {
    throw new Error('Quantidade de embeddings diferente da quantidade de textos.');
  }
  for (const vetor of embeddings) {
    if (vetor.length !== DIMENSAO) {
      throw new Error(`Dimensão ${vetor.length}, esperado ${DIMENSAO}. Confira o modelo e o schema.`);
    }
  }
  return embeddings;
}

async function processar(alvo) {
  const { rows } = await pool.query(alvo.sql);
  console.log(`\n${alvo.tabela}: ${rows.length} linhas sem embedding`);

  for (let i = 0; i < rows.length; i += TAMANHO_LOTE) {
    const lote = rows.slice(i, i + TAMANHO_LOTE);
    const textos = lote.map((l) => lista(l.texto).slice(0, LIMITE_TEXTO));
    const vetores = await gerarEmbeddings(textos);

    for (let j = 0; j < lote.length; j++) {
      const literal = '[' + vetores[j].join(',') + ']';
      await pool.query(`UPDATE ${alvo.tabela} SET embedding = $1::vector WHERE id = $2`, [literal, lote[j].id]);
    }
    console.log(`  ${alvo.tabela}: ${Math.min(i + TAMANHO_LOTE, rows.length)}/${rows.length}`);
  }
}

async function main() {
  console.log(`Modelo: ${MODELO} | Ollama: ${OLLAMA_URL}`);
  for (const alvo of ALVOS) {
    await processar(alvo);
  }
  console.log('\nConcluído.');
  await pool.end();
}

main().catch(async (erro) => {
  console.error('\nErro:', erro.message);
  await pool.end();
  process.exit(1);
});
