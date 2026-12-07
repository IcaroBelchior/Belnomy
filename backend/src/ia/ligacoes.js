const pool = require('../db');

const LIMITE_NOC = Number(process.env.LIMITE_NOC_POR_DIAGNOSTICO || 8);
const LIMITE_NIC = Number(process.env.LIMITE_NIC_POR_DIAGNOSTICO || 12);

// Diz se a ligação veio só de um caso validado (e não do livro de ligações).
const soCasoValidado = (x) => x.origem === 'caso validado';

// Texto curto da origem de uma ligação, para o aluno saber de onde ela veio.
function rotuloOrigem(x) {
  if (x.origem === 'caso validado' || x.papel === 'complementar') return 'complementar';
  if (x.origem === 'livro de ligações (adaptado)') return 'adaptado do livro';
  if (x.origem === 'raciocínio clínico') return 'raciocínio clínico';
  return 'livro';
}

// NOC e NIC de um diagnóstico; com o vetor do caso, as NIC sugeridas mais parecidas com o caso vêm primeiro.
async function ligacoesDoDiagnostico(id, vetorCaso, { ignorarOrigens = [], completo = false } = {}) {
  const sim = vetorCaso ? '1 - (x.embedding <=> $2::vector)' : 'NULL::float';
  const params = vetorCaso ? [id, vetorCaso] : [id];
  const noc = (await pool.query(
    `SELECT x.codigo, x.titulo, to_jsonb(l) ->> 'origem' AS origem, to_jsonb(l) ->> 'referencia' AS referencia, ${sim} AS sim
     FROM diagnostico_resultado l JOIN resultados x ON x.id = l.resultado_id
     WHERE l.diagnostico_id = $1 ORDER BY sim DESC NULLS LAST, x.codigo`, params)).rows;
  const nic = (await pool.query(
    `SELECT x.codigo, x.titulo, COALESCE(l.papel, 'sugerida') AS papel, to_jsonb(l) ->> 'origem' AS origem,
            to_jsonb(l) ->> 'referencia' AS referencia, ${sim} AS sim
     FROM diagnostico_intervencao l JOIN intervencoes x ON x.id = l.intervencao_id
     WHERE l.diagnostico_id = $1 ORDER BY (l.papel = 'principal') DESC NULLS LAST, sim DESC NULLS LAST, x.codigo`, params)).rows;
  const filtrar = (lista) => lista.filter((x) => !ignorarOrigens.includes(x.origem));
  const nocs = filtrar(noc);
  const nics = filtrar(nic);
  const porNoc = await nicPorNoc(id);
  nics.forEach((x) => { x.principalPara = porNoc.get(x.codigo) || []; });
  if (completo) return { noc: nocs, nic: nics };
  const principais = nics.filter((x) => x.papel === 'principal');
  const outras = nics.filter((x) => x.papel !== 'principal').slice(0, Math.max(LIMITE_NIC - principais.length, 4));
  return { noc: nocs.slice(0, LIMITE_NOC), nic: [...principais, ...outras], totalNoc: nocs.length, totalNic: nics.length };
}

// Para cada NIC, os NOC do diagnóstico em que o livro a marca como intervenção principal.
async function nicPorNoc(id) {
  try {
    const { rows } = await pool.query(
      `SELECT i.codigo AS nic, array_agg(r.codigo ORDER BY r.codigo) AS nocs
       FROM diagnostico_resultado_intervencao t
       JOIN intervencoes i ON i.id = t.intervencao_id JOIN resultados r ON r.id = t.resultado_id
       WHERE t.diagnostico_id = $1 AND t.papel = 'principal' GROUP BY i.codigo`, [id]);
    return new Map(rows.map((r) => [r.nic, r.nocs]));
  } catch (e) {
    if (e.code === '42P01') return new Map();
    throw e;
  }
}

const SEM_ACENTO = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const NEGACAO = /\b(sem|nega|negou|nao tem|nao possui|ausencia de|nenhum|nenhuma)\s+(\S+\s+){0,3}$/;

// Condições clínicas do livro (parte 3) citadas no texto do caso, pelos termos cadastrados, ignorando as negadas.
async function condicoesDoCaso(texto) {
  let rows;
  try {
    rows = (await pool.query('SELECT id, nome, termos, referencia FROM condicoes_clinicas WHERE termos IS NOT NULL')).rows;
  } catch (e) {
    if (e.code === '42P01' || e.code === '42703') return [];
    throw e;
  }
  const normal = (s) => SEM_ACENTO(s).replace(/[^a-z0-9]+/g, ' ').trim();
  const achadas = [];
  for (const c of rows) {
    let alvo = ` ${normal(texto)} `;
    for (const termo of c.termos.filter((t) => t.startsWith('!'))) alvo = alvo.split(` ${normal(termo.slice(1))} `).join(' ');
    for (const termo of c.termos.filter((t) => !t.startsWith('!'))) {
      const t = normal(termo);
      const pos = alvo.indexOf(` ${t} `);
      if (pos >= 0 && !NEGACAO.test(alvo.slice(Math.max(0, pos - 40), pos + 1))) {
        achadas.push({ id: c.id, nome: c.nome, termo, referencia: c.referencia });
        break;
      }
    }
  }
  return achadas;
}

// NOC e NIC do plano de uma condição clínica, como no livro: cada NOC com suas NIC principais e sugeridas.
async function ligacoesDaCondicao(id, vetorCaso, limite = 8) {
  const sim = vetorCaso ? '1 - (r.embedding <=> $2::vector)' : 'NULL::float';
  const { rows } = await pool.query(
    `SELECT r.codigo AS noc, r.titulo AS noc_titulo, i.codigo AS nic, i.titulo AS nic_titulo, t.papel, ${sim} AS sim
     FROM condicao_resultado_intervencao t
     JOIN resultados r ON r.id = t.resultado_id LEFT JOIN intervencoes i ON i.id = t.intervencao_id
     WHERE t.condicao_id = $1 ORDER BY sim DESC NULLS LAST, r.codigo, (t.papel = 'principal') DESC, i.codigo`,
    vetorCaso ? [id, vetorCaso] : [id]);
  const porNoc = new Map();
  for (const r of rows) {
    if (!porNoc.has(r.noc)) porNoc.set(r.noc, { codigo: r.noc, titulo: r.noc_titulo, principais: [], sugeridas: [] });
    if (r.nic) porNoc.get(r.noc)[r.papel === 'principal' ? 'principais' : 'sugeridas'].push({ codigo: r.nic, titulo: r.nic_titulo });
  }
  return [...porNoc.values()].slice(0, limite);
}

// Títulos anteriores do diagnóstico (edição 2021-2023 ou retirados que ele substituiu), para avisar o aluno.
async function titulosAnteriores(id) {
  try {
    return (await pool.query(
      'SELECT titulo_anterior, codigo_anterior, tipo, edicao FROM nanda_titulos_anteriores WHERE diagnostico_id = $1 ORDER BY codigo_anterior NULLS LAST',
      [id])).rows;
  } catch (e) {
    if (e.code === '42P01') return [];
    throw e;
  }
}

module.exports = { ligacoesDoDiagnostico, condicoesDoCaso, ligacoesDaCondicao, titulosAnteriores, rotuloOrigem, soCasoValidado };
