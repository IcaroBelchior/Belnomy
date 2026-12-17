// Importa os casos de casos-gabarito.json para a tabela casos_validados, que a IA usa como exemplos de raciocínio.
// Uso (na pasta backend):  node scripts/importar-casos.js
// Rode de novo sempre que adicionar ou corrigir casos no arquivo.
// Só os casos do conjunto "desenvolvimento" viram exemplos. Os do conjunto "teste" ficam guardados só para medir a IA
// em casos que ela nunca viu, e os do conjunto "variacao" são reescritas dos casos de desenvolvimento (siglas, negações).
const fs = require('fs');
const path = require('path');
const pool = require('../src/db');
const { extrair } = require('../src/ia/analise');
const { salvarAchados, vetoresDoCaso, codigosInvalidos } = require('../src/ia/aprendizado');

const casos = JSON.parse(fs.readFileSync(path.join(__dirname, 'casos-gabarito.json'), 'utf8'));

// Grava o caso com as colunas da migração 016 (origem e conjunto); sem ela, só com as colunas antigas.
async function gravar(valores) {
  const base = `codigo_externo, titulo, texto, achados, prioritario, secundarios, noc, nic, raciocinio, validado_por, ativo, embedding, atualizado_em`;
  const atualizar = `titulo = EXCLUDED.titulo, texto = EXCLUDED.texto, achados = EXCLUDED.achados, prioritario = EXCLUDED.prioritario,
    secundarios = EXCLUDED.secundarios, noc = EXCLUDED.noc, nic = EXCLUDED.nic, raciocinio = EXCLUDED.raciocinio,
    validado_por = EXCLUDED.validado_por, ativo = TRUE, embedding = EXCLUDED.embedding, atualizado_em = NOW()`;
  try {
    return (await pool.query(
      `INSERT INTO casos_validados (${base}, origem, conjunto) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, TRUE, $11, NOW(), 'gabarito', 'exemplo')
       ON CONFLICT (codigo_externo) DO UPDATE SET ${atualizar}, origem = 'gabarito', conjunto = 'exemplo' RETURNING id`, valores)).rows[0].id;
  } catch (e) {
    if (e.code !== '42703') throw e;
    return (await pool.query(
      `INSERT INTO casos_validados (${base}) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, TRUE, $11, NOW())
       ON CONFLICT (codigo_externo) DO UPDATE SET ${atualizar} RETURNING id`, valores)).rows[0].id;
  }
}

async function main() {
  const codigosNoArquivo = [];
  let semTabelaDeAchados = false;
  for (const caso of casos) {
    const conjunto = caso.conjunto || 'desenvolvimento';
    if (conjunto !== 'desenvolvimento') {
      console.log(`Caso ${caso.id} (${caso.nome}): do conjunto "${conjunto}", não entra como exemplo.`);
      continue;
    }
    const codigo = `gabarito-${caso.id}`;
    codigosNoArquivo.push(codigo);
    const dados = { prioritario: caso.prioritario, secundarios: caso.secundarios || [], noc: caso.noc || [], nic: caso.nic || [] };
    const invalidos = await codigosInvalidos(dados);
    if (invalidos.includes(`diagnóstico ${caso.prioritario}`)) {
      console.log(`Caso ${caso.id}: IGNORADO, o diagnóstico prioritário ${caso.prioritario} não existe no banco.`);
      continue;
    }
    if (invalidos.length) console.log(`Caso ${caso.id}: aviso, estes códigos não existem no banco e serão ignorados nos exemplos: ${invalidos.join(', ')}`);

    const ext = await extrair(caso.texto);
    const { vetorCaso, vetAchados } = await vetoresDoCaso(ext.achados);
    const validos = (lista, rotulo) => lista.filter((c) => !invalidos.includes(`${rotulo} ${c}`));
    const id = await gravar([codigo, caso.nome, caso.texto, ext.achados, caso.prioritario, validos(dados.secundarios, 'diagnóstico'),
      validos(dados.noc, 'NOC'), validos(dados.nic, 'NIC'), caso.raciocinio || null, caso.validado_por || 'Enfermeira colaboradora', vetorCaso]);
    try {
      await salvarAchados(pool, id, ext.achados, vetAchados);
    } catch (e) {
      if (e.code !== '42P01') throw e;
      semTabelaDeAchados = true;
    }
    console.log(`Caso ${caso.id} (${caso.nome}): importado. Achados: ${ext.achados.join(' | ')}`);
  }
  const { rowCount } = await pool.query(
    "UPDATE casos_validados SET ativo = FALSE WHERE codigo_externo LIKE 'gabarito-%' AND NOT (codigo_externo = ANY($1)) AND ativo", [codigosNoArquivo]);
  if (rowCount) console.log(`${rowCount} caso(s) que saíram do arquivo ou mudaram de conjunto foram desativados.`);
  if (semTabelaDeAchados) console.log('\nAtenção: rode a migração 016 e depois este script de novo, para os exemplos serem comparados achado a achado.');
  const { rows } = await pool.query('SELECT count(*)::int AS n FROM casos_validados WHERE ativo');
  console.log(`\nPronto. ${rows[0].n} caso(s) validado(s) ativo(s) no banco.`);
}

main()
  .catch((e) => { console.error('\nErro:', e.message); process.exitCode = 1; })
  .finally(() => pool.end());
