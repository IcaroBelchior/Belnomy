const pool = require('../db');

const LIMIAR_EXEMPLO = Number(process.env.LIMIAR_EXEMPLO || 0.65);
const LIMIAR_CANDIDATO = Number(process.env.LIMIAR_CANDIDATO_EXEMPLO || 0.75);
const MAX_EXEMPLOS = 2;

// Busca os casos validados mais parecidos com o caso atual, comparando o vetor dos achados.
async function buscarExemplos(vetorCaso, excluir = []) {
  try {
    const { rows } = await pool.query(
      `SELECT codigo_externo, titulo, achados, prioritario, secundarios, noc, nic, raciocinio, 1 - (embedding <=> $1::vector) AS sim
       FROM casos_validados
       WHERE ativo AND embedding IS NOT NULL AND NOT (codigo_externo = ANY($2::text[]))
       ORDER BY embedding <=> $1::vector LIMIT ${MAX_EXEMPLOS}`,
      [vetorCaso, excluir]
    );
    return rows.filter((r) => r.sim >= LIMIAR_EXEMPLO);
  } catch (e) {
    if (e.code === '42P01') return [];
    throw e;
  }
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
    `Caso parecido ${i + 1} (semelhança ${Math.round(e.sim * 100)}%). Achados: ${e.achados.join('; ')}`,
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

module.exports = { buscarExemplos, diagnosticosParaIncluir, textoExemplos };
