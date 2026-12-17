const pool = require('../db');

const LIMIAR_EXEMPLO = Number(process.env.LIMIAR_EXEMPLO || 0.75);
const LIMIAR_CANDIDATO = Number(process.env.LIMIAR_CANDIDATO_EXEMPLO || 0.85);
const LIMIAR_CASO_INTEIRO = Number(process.env.LIMIAR_EXEMPLO_CASO_INTEIRO || 0.8);
const MAX_EXEMPLOS = Number(process.env.MAX_EXEMPLOS || 2);

const media = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

// Semelhança entre dois conjuntos de achados: quanto cada lado acha par no outro (média harmônica dos dois sentidos).
function semelhancaConjuntos(matriz) {
  if (!matriz.length || !matriz[0].length) return 0;
  const cobreAtual = media(matriz.map((linha) => Math.max(...linha)));
  const cobreExemplo = media(matriz[0].map((_, j) => Math.max(...matriz.map((linha) => linha[j]))));
  return cobreAtual + cobreExemplo ? (2 * cobreAtual * cobreExemplo) / (cobreAtual + cobreExemplo) : 0;
}

// Casos validados ativos que podem servir de exemplo; sem a migração 016, todos os ativos.
async function casosAtivos(vetorCaso, excluir) {
  const campos = 'id, codigo_externo, titulo, achados, prioritario, secundarios, noc, nic, raciocinio, 1 - (embedding <=> $1::vector) AS sim_caso';
  try {
    return (await pool.query(
      `SELECT ${campos} FROM casos_validados
       WHERE ativo AND embedding IS NOT NULL AND conjunto = 'exemplo' AND NOT (codigo_externo = ANY($2::text[]))`, [vetorCaso, excluir])).rows;
  } catch (e) {
    if (e.code === '42P01') return [];
    if (e.code !== '42703') throw e;
    return (await pool.query(
      `SELECT ${campos} FROM casos_validados WHERE ativo AND embedding IS NOT NULL AND NOT (codigo_externo = ANY($2::text[]))`, [vetorCaso, excluir])).rows;
  }
}

// Semelhança de cada achado do caso atual com cada achado dos casos validados, por caso.
async function paresDeAchados(vetAchados, ids) {
  try {
    const { rows } = await pool.query(
      `SELECT a.caso_id, a.id AS achado_id, q.i::int AS i, 1 - (a.embedding <=> q.v) AS sim
       FROM casos_validados_achados a JOIN unnest($1::vector[]) WITH ORDINALITY AS q(v, i) ON TRUE
       WHERE a.caso_id = ANY($2) AND a.embedding IS NOT NULL`, [vetAchados, ids]);
    const porCaso = new Map();
    for (const r of rows) {
      if (!porCaso.has(r.caso_id)) porCaso.set(r.caso_id, new Map());
      const colunas = porCaso.get(r.caso_id);
      if (!colunas.has(r.achado_id)) colunas.set(r.achado_id, new Array(vetAchados.length).fill(0));
      colunas.get(r.achado_id)[r.i - 1] = r.sim;
    }
    return porCaso;
  } catch (e) {
    if (e.code === '42P01') return new Map();
    throw e;
  }
}

// Busca os casos validados mais parecidos, comparando achado com achado (ou o caso inteiro, se o caso não tiver os achados vetorizados).
async function buscarExemplos(vetAchados, vetorCaso, excluir = []) {
  const casos = await casosAtivos(vetorCaso, excluir);
  if (!casos.length || !vetAchados.length) return [];
  const porCaso = await paresDeAchados(vetAchados, casos.map((c) => c.id));
  return casos.map((c) => {
    const colunas = porCaso.get(c.id);
    if (!colunas || !colunas.size) return { ...c, sim: Number(c.sim_caso), metodo: 'caso' };
    const lista = [...colunas.values()];
    const matriz = vetAchados.map((_, i) => lista.map((col) => col[i]));
    return { ...c, sim: semelhancaConjuntos(matriz), metodo: 'achados' };
  })
    .filter((c) => c.sim >= (c.metodo === 'achados' ? LIMIAR_EXEMPLO : LIMIAR_CASO_INTEIRO))
    .sort((a, b) => b.sim - a.sim)
    .slice(0, MAX_EXEMPLOS);
}

// Mantém só os exemplos que dividem algum diagnóstico com os candidatos da busca, ou que são quase iguais ao caso.
function exemplosCompativeis(exemplos, candidatos) {
  const codigos = new Set(candidatos.map((d) => d.codigo));
  return exemplos.filter((e) => e.sim >= LIMIAR_CANDIDATO || [e.prioritario, ...e.secundarios].some((c) => codigos.has(c)));
}

// Códigos de diagnóstico dos exemplos tão parecidos que devem entrar como candidatos.
function diagnosticosParaIncluir(exemplos) {
  return [...new Set(exemplos.filter((e) => e.sim >= LIMIAR_CANDIDATO).flatMap((e) => [e.prioritario, ...e.secundarios]))];
}

// Monta o texto dos exemplos para a IA, com os títulos vindos do banco.
async function textoExemplos(exemplos) {
  if (!exemplos.length) return '';
  const todos = exemplos.flatMap((e) => [e.prioritario, ...e.secundarios, ...e.noc, ...e.nic]);
  const titulos = async (tabela) => new Map((await pool.query(`SELECT codigo, titulo FROM ${tabela} WHERE codigo = ANY($1)`, [todos])).rows.map((r) => [r.codigo, r.titulo]));
  const diag = await titulos('diagnosticos');
  const noc = await titulos('resultados');
  const nic = await titulos('intervencoes');
  const nomear = (mapa, codigos) => codigos.map((c) => `${c} — ${mapa.get(c) || 'título não encontrado'}`).join('; ');

  const blocos = exemplos.map((e, i) => [
    `Caso parecido ${i + 1} (achados ${Math.round(e.sim * 100)}% parecidos). Achados: ${e.achados.join('; ')}`,
    `   Diagnóstico prioritário correto: ${nomear(diag, [e.prioritario])}`,
    e.secundarios.length ? `   Diagnósticos secundários: ${nomear(diag, e.secundarios)}` : '',
    e.noc.length ? `   NOC esperados: ${nomear(noc, e.noc)}` : '',
    e.nic.length ? `   NIC esperadas: ${nomear(nic, e.nic)}` : '',
    e.raciocinio ? `   Raciocínio de quem validou: ${e.raciocinio}` : '',
  ].filter(Boolean).join('\n'));

  return 'CASOS PARECIDOS JÁ CORRIGIDOS POR ENFERMEIRO(A) (use como referência de como um profissional priorizou um quadro semelhante; '
    + 'o caso atual pode ter achados diferentes, então siga o exemplo só onde os achados forem equivalentes e decida pelos dados do caso atual):\n'
    + blocos.join('\n\n');
}

module.exports = { buscarExemplos, exemplosCompativeis, diagnosticosParaIncluir, textoExemplos, semelhancaConjuntos };
