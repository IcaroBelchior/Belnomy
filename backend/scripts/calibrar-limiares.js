// Ajuda a escolher os cortes de semelhança (LIMIAR_FORTE, LIMIAR_MODERADA, LIMIAR_COBERTURA) com o seu modelo de embeddings.
// Para cada achado dos casos do gabarito, compara a melhor semelhança com as características do diagnóstico esperado
// e com as de diagnósticos sorteados que não têm nada a ver com o caso (o "fundo"). Um bom corte deixa passar
// muitos pares do esperado e quase nenhum do fundo.
// Uso (na pasta backend):  node scripts/calibrar-limiares.js            (casos de desenvolvimento e variações)
//                          node scripts/calibrar-limiares.js --sorteados=40
const fs = require('fs');
const path = require('path');
const pool = require('../src/db');
const { extrair } = require('../src/ia/analise');
const { embeddings } = require('../src/ia/ollama');

const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const [chave, ...resto] = a.replace(/^--/, '').split('=');
  return [chave, resto.join('=')];
}));
const SORTEADOS = Number(args.sorteados || 30);
const doArquivo = JSON.parse(fs.readFileSync(path.join(__dirname, 'casos-gabarito.json'), 'utf8'));
const casos = doArquivo.filter((c) => (c.conjunto || 'desenvolvimento') !== 'teste').map((c) => {
  const base = c.base ? doArquivo.find((x) => x.id === c.base) : null;
  return base ? { prioritario: base.prioritario, secundarios: base.secundarios || [], ...c } : { secundarios: [], ...c };
});

// Sorteio com semente fixa, para duas rodadas usarem os mesmos diagnósticos de fundo.
function sortear(lista, n, semente) {
  const copia = [...lista];
  let s = semente;
  for (let i = copia.length - 1; i > 0; i--) {
    s = (s * 1103515245 + 12345) % 2147483648;
    const j = s % (i + 1);
    [copia[i], copia[j]] = [copia[j], copia[i]];
  }
  return copia.slice(0, n);
}

// Melhor semelhança do vetor com as características (ou fatores de risco) de cada diagnóstico da lista.
async function melhorPorDiagnostico(vetor, ids) {
  const { rows } = await pool.query(
    `SELECT diagnostico_id, max(1 - (embedding <=> $1::vector)) AS sim FROM (
       SELECT diagnostico_id, embedding FROM nanda_caracteristicas_definidoras WHERE diagnostico_id = ANY($2) AND embedding IS NOT NULL
       UNION ALL SELECT diagnostico_id, embedding FROM nanda_fatores_risco WHERE diagnostico_id = ANY($2) AND embedding IS NOT NULL) x
     GROUP BY diagnostico_id`, [vetor, ids]);
  return rows.map((r) => Number(r.sim));
}

const percentil = (xs, p) => {
  if (!xs.length) return NaN;
  const o = [...xs].sort((a, b) => a - b);
  return o[Math.min(o.length - 1, Math.floor((p / 100) * o.length))];
};
const fmt = (x) => (Number.isNaN(x) ? '—' : x.toFixed(3));

async function main() {
  const todos = (await pool.query('SELECT id, codigo FROM diagnosticos')).rows;
  const amostras = { achado: { esperado: [], fundo: [] }, termo: { esperado: [], fundo: [] } };
  for (const caso of casos) {
    process.stdout.write(`Caso ${caso.id}... `);
    const esperados = todos.filter((d) => [caso.prioritario, ...caso.secundarios].includes(d.codigo)).map((d) => d.id);
    const fundo = sortear(todos.filter((d) => !esperados.includes(d.id)), SORTEADOS, Number(String(caso.id).replace(/\D/g, '')) || 7).map((d) => d.id);
    const ext = await extrair(caso.texto);
    const vetores = await embeddings([...ext.achados, ...ext.termos]);
    for (let i = 0; i < ext.achados.length; i++) {
      for (const [tipo, vetor] of [['achado', vetores[i]], ['termo', vetores[ext.achados.length + i]]]) {
        const esp = await melhorPorDiagnostico(vetor, esperados);
        if (esp.length) amostras[tipo].esperado.push(Math.max(...esp));
        amostras[tipo].fundo.push(...(await melhorPorDiagnostico(vetor, fundo)));
      }
    }
    console.log(`${ext.achados.length} achados`);
  }
  const linhas = [];
  for (const [tipo, a] of Object.entries(amostras)) {
    const rotulo = tipo === 'achado' ? 'Achado como está no caso' : 'Achado reescrito com o termo NANDA';
    linhas.push(`\n${rotulo} (${a.esperado.length} achados):`);
    linhas.push(`  com o diagnóstico esperado: mediana ${fmt(percentil(a.esperado, 50))}, p75 ${fmt(percentil(a.esperado, 75))}, p90 ${fmt(percentil(a.esperado, 90))}`);
    linhas.push(`  com diagnósticos sorteados (fundo): mediana ${fmt(percentil(a.fundo, 50))}, p90 ${fmt(percentil(a.fundo, 90))}, p95 ${fmt(percentil(a.fundo, 95))}, p99 ${fmt(percentil(a.fundo, 99))}`);
    linhas.push('  corte | achados que acham par no esperado | pares do fundo que passam');
    for (let c = 0.6; c <= 0.901; c += 0.02) {
      const esp = a.esperado.filter((x) => x >= c).length / (a.esperado.length || 1);
      const fun = a.fundo.filter((x) => x >= c).length / (a.fundo.length || 1);
      linhas.push(`  ${c.toFixed(2)}  | ${(100 * esp).toFixed(0).padStart(3)}% | ${(100 * fun).toFixed(1).padStart(5)}%`);
    }
  }
  const f = amostras.termo.fundo.length ? amostras.termo.fundo : amostras.achado.fundo;
  linhas.push('\nSugestão de partida (confira com a avaliação dos casos antes de trocar no .env):');
  linhas.push(`  LIMIAR_MODERADA perto do p90 do fundo: ${fmt(percentil(f, 90))}`);
  linhas.push(`  LIMIAR_COBERTURA perto do p95 do fundo: ${fmt(percentil(f, 95))}`);
  linhas.push(`  LIMIAR_FORTE perto do p99 do fundo: ${fmt(percentil(f, 99))}`);
  linhas.push('Atenção: nem todo achado tem par no diagnóstico esperado (ex.: "tabagista"), então a coluna do esperado nunca chega a 100%.');
  linhas.forEach((l) => console.log(l));
  const pasta = path.join(__dirname, 'resultados');
  fs.mkdirSync(pasta, { recursive: true });
  fs.writeFileSync(path.join(pasta, 'calibracao-limiares.md'), ['# Calibração dos cortes de semelhança', '```', ...linhas, '```'].join('\n'));
  console.log('\nSalvo em scripts/resultados/calibracao-limiares.md');
}

main()
  .catch((e) => { console.error('\nErro:', e.message); process.exitCode = 1; })
  .finally(() => pool.end());
