// Ciclo de aprendizado: análises revisadas por enfermeiro(a) viram casos validados, usados como exemplo e como teste.
const pool = require('../db');
const { embeddings } = require('./ollama');

// Grava os achados de um caso validado com o vetor de cada um, para comparar casos achado a achado.
async function salvarAchados(cliente, casoId, achados, vetores) {
  await cliente.query('DELETE FROM casos_validados_achados WHERE caso_id = $1', [casoId]);
  for (let i = 0; i < achados.length; i++) {
    await cliente.query('INSERT INTO casos_validados_achados (caso_id, achado, embedding) VALUES ($1, $2, $3)', [casoId, achados[i], vetores[i]]);
  }
}

// Vetores do caso inteiro (pelos achados) e de cada achado, numa chamada só.
async function vetoresDoCaso(achados) {
  const vetores = await embeddings([`Paciente com: ${achados.join('; ')}.`, ...achados]);
  return { vetorCaso: vetores[0], vetAchados: vetores.slice(1) };
}

// Lista os códigos que não existem no banco.
async function codigosInvalidos({ prioritario, secundarios, noc, nic }) {
  const faltam = async (tabela, codigos, rotulo) => {
    if (!codigos.length) return [];
    const { rows } = await pool.query(`SELECT codigo FROM ${tabela} WHERE codigo = ANY($1)`, [codigos]);
    return codigos.filter((c) => !rows.some((r) => r.codigo === c)).map((c) => `${rotulo} ${c}`);
  };
  return [
    ...(await faltam('diagnosticos', [prioritario, ...secundarios], 'diagnóstico')),
    ...(await faltam('resultados', noc, 'NOC')),
    ...(await faltam('intervencoes', nic, 'NIC')),
  ];
}

// Busca a análise de uma mensagem da IA e o texto do caso que ela analisou.
async function analiseDaMensagem(mensagemId) {
  const { rows } = await pool.query("SELECT id, chat_id, dados, criado_em FROM mensagens WHERE id = $1 AND papel = 'ia'", [mensagemId]);
  const m = rows[0];
  if (!m || !m.dados || m.dados.tipo !== 'analise' || !m.dados.estrutura) return null;
  let caso = m.dados.caso;
  if (!caso) {
    const ant = await pool.query("SELECT conteudo FROM mensagens WHERE chat_id = $1 AND id < $2 AND papel = 'usuario' ORDER BY id DESC LIMIT 1", [m.chat_id, m.id]);
    caso = ant.rows[0] ? ant.rows[0].conteudo : '';
  }
  return { ...m, caso };
}

const titulosDe = async (tabela, codigos) => (codigos.length
  ? new Map((await pool.query(`SELECT codigo, titulo FROM ${tabela} WHERE codigo = ANY($1)`, [codigos])).rows.map((r) => [r.codigo, r.titulo]))
  : new Map());

// Grava (ou atualiza) a revisão de uma análise como caso validado: conjunto "exemplo" ensina a IA, "teste" só mede.
async function salvarCasoRevisado({ mensagemId, revisorId, prioritario, secundarios = [], noc = [], nic = [], raciocinio = '', conjunto = 'exemplo' }) {
  const m = await analiseDaMensagem(mensagemId);
  if (!m) return { erro: 'Essa mensagem não é uma análise de caso.' };
  const limpar = (lista) => [...new Set((lista || []).map((c) => String(c).trim()).filter(Boolean))];
  const dados = { prioritario: String(prioritario || '').trim(), secundarios: limpar(secundarios).filter((c) => c !== prioritario), noc: limpar(noc), nic: limpar(nic) };
  if (!/^\d{5}$/.test(dados.prioritario)) return { erro: 'Informe o código do diagnóstico prioritário (5 dígitos).' };
  const invalidos = await codigosInvalidos(dados);
  if (invalidos.length) return { erro: `Estes códigos não existem na base: ${invalidos.join(', ')}.` };

  const achados = (m.dados.achados || []).filter(Boolean);
  const { vetorCaso, vetAchados } = achados.length ? await vetoresDoCaso(achados) : { vetorCaso: null, vetAchados: [] };
  const titulo = `Caso revisado: ${String(m.caso).replace(/\s+/g, ' ').slice(0, 110)}`;
  const iaAcertou = m.dados.estrutura.prioritario.codigo === dados.prioritario;
  const cliente = await pool.connect();
  try {
    await cliente.query('BEGIN');
    const { rows } = await cliente.query(
      `INSERT INTO casos_validados (codigo_externo, titulo, texto, achados, prioritario, secundarios, noc, nic, raciocinio, validado_por,
         ativo, embedding, origem, mensagem_id, revisor_id, ia_acertou, conjunto, atualizado_em)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'Revisão no Belnomy', TRUE, $10, 'revisao', $11, $12, $13, $14, NOW())
       ON CONFLICT (codigo_externo) DO UPDATE SET titulo = EXCLUDED.titulo, texto = EXCLUDED.texto, achados = EXCLUDED.achados,
         prioritario = EXCLUDED.prioritario, secundarios = EXCLUDED.secundarios, noc = EXCLUDED.noc, nic = EXCLUDED.nic,
         raciocinio = EXCLUDED.raciocinio, ativo = TRUE, embedding = EXCLUDED.embedding, revisor_id = EXCLUDED.revisor_id,
         ia_acertou = EXCLUDED.ia_acertou, conjunto = EXCLUDED.conjunto, atualizado_em = NOW()
       RETURNING id`,
      [`revisao-${m.id}`, titulo, m.caso, achados, dados.prioritario, dados.secundarios, dados.noc, dados.nic, String(raciocinio || '').trim() || null,
        vetorCaso, m.id, revisorId, iaAcertou, conjunto === 'teste' ? 'teste' : 'exemplo']);
    await salvarAchados(cliente, rows[0].id, achados, vetAchados);
    await cliente.query('COMMIT');
    return { id: rows[0].id, iaAcertou };
  } catch (e) {
    await cliente.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    cliente.release();
  }
}

// Tira uma revisão do uso (o caso deixa de ser exemplo e teste, mas fica guardado).
async function desativarCasoRevisado(mensagemId) {
  const { rowCount } = await pool.query("UPDATE casos_validados SET ativo = FALSE, atualizado_em = NOW() WHERE codigo_externo = $1", [`revisao-${mensagemId}`]);
  return rowCount > 0;
}

module.exports = { salvarAchados, vetoresDoCaso, codigosInvalidos, analiseDaMensagem, titulosDe, salvarCasoRevisado, desativarCasoRevisado };
