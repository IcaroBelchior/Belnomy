// Importa os casos de casos-gabarito.json para a tabela casos_validados, que a IA usa como exemplos de raciocínio.
// Uso (na pasta backend):  node scripts/importar-casos.js
// Rode de novo sempre que adicionar ou corrigir casos no arquivo.
// Casos com "conjunto": "teste" não viram exemplos: ficam guardados só para medir a IA em casos que ela nunca viu.
const fs = require('fs');
const path = require('path');
const pool = require('../src/db');
const { extrair } = require('../src/ia/analise');
const { embeddings } = require('../src/ia/ollama');

const casos = JSON.parse(fs.readFileSync(path.join(__dirname, 'casos-gabarito.json'), 'utf8'));

// Lista os códigos do caso que não existem no banco.
async function codigosInvalidos(caso) {
  const existe = async (tabela, codigos) => {
    if (!codigos.length) return [];
    const { rows } = await pool.query(`SELECT codigo FROM ${tabela} WHERE codigo = ANY($1)`, [codigos]);
    return codigos.filter((c) => !rows.some((r) => r.codigo === c));
  };
  return [
    ...(await existe('diagnosticos', [caso.prioritario, ...(caso.secundarios || [])])).map((c) => `diagnóstico ${c}`),
    ...(await existe('resultados', caso.noc || [])).map((c) => `NOC ${c}`),
    ...(await existe('intervencoes', caso.nic || [])).map((c) => `NIC ${c}`),
  ];
}

async function main() {
  const codigosNoArquivo = [];
  for (const caso of casos) {
    if (caso.conjunto === 'teste') {
      console.log(`Caso ${caso.id} (${caso.nome}): do conjunto de teste, não entra como exemplo.`);
      continue;
    }
    const codigo = `gabarito-${caso.id}`;
    codigosNoArquivo.push(codigo);
    const invalidos = await codigosInvalidos(caso);
    if (invalidos.includes(`diagnóstico ${caso.prioritario}`)) {
      console.log(`Caso ${caso.id}: IGNORADO, o diagnóstico prioritário ${caso.prioritario} não existe no banco.`);
      continue;
    }
    if (invalidos.length) console.log(`Caso ${caso.id}: aviso, estes códigos não existem no banco e serão ignorados nos exemplos: ${invalidos.join(', ')}`);

    const ext = await extrair(caso.texto);
    const [vetor] = await embeddings([`Paciente com: ${ext.achados.join('; ')}.`]);
    const validos = (lista, rotulo) => (lista || []).filter((c) => !invalidos.includes(`${rotulo} ${c}`));
    await pool.query(
      `INSERT INTO casos_validados (codigo_externo, titulo, texto, achados, prioritario, secundarios, noc, nic, raciocinio, validado_por, ativo, embedding, atualizado_em)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, TRUE, $11, NOW())
       ON CONFLICT (codigo_externo) DO UPDATE SET titulo = EXCLUDED.titulo, texto = EXCLUDED.texto, achados = EXCLUDED.achados,
         prioritario = EXCLUDED.prioritario, secundarios = EXCLUDED.secundarios, noc = EXCLUDED.noc, nic = EXCLUDED.nic,
         raciocinio = EXCLUDED.raciocinio, validado_por = EXCLUDED.validado_por, ativo = TRUE, embedding = EXCLUDED.embedding, atualizado_em = NOW()`,
      [codigo, caso.nome, caso.texto, ext.achados, caso.prioritario, validos(caso.secundarios, 'diagnóstico'),
        validos(caso.noc, 'NOC'), validos(caso.nic, 'NIC'), caso.raciocinio || null, caso.validado_por || 'Enfermeira colaboradora', vetor]
    );
    console.log(`Caso ${caso.id} (${caso.nome}): importado. Achados: ${ext.achados.join(' | ')}`);
  }
  const { rowCount } = await pool.query(
    "UPDATE casos_validados SET ativo = FALSE WHERE codigo_externo LIKE 'gabarito-%' AND NOT (codigo_externo = ANY($1)) AND ativo", [codigosNoArquivo]);
  if (rowCount) console.log(`${rowCount} caso(s) que saíram do arquivo ou passaram para o conjunto de teste foram desativados.`);
  const { rows } = await pool.query('SELECT count(*)::int AS n FROM casos_validados WHERE ativo');
  console.log(`\nPronto. ${rows[0].n} caso(s) validado(s) ativo(s) no banco.`);
}

main()
  .catch((e) => { console.error('\nErro:', e.message); process.exitCode = 1; })
  .finally(() => pool.end());
