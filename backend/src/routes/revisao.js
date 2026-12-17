const express = require('express');
const pool = require('../db');
const { autenticar } = require('../middlewares/autenticar');
const { analiseDaMensagem, titulosDe, salvarCasoRevisado, desativarCasoRevisado } = require('../ia/aprendizado');

const router = express.Router();
const POR_PAGINA = 30;

// Deixa passar só quem tem o papel de revisor (e avisa se a migração 016 ainda não foi rodada).
async function exigirRevisor(req, res, next) {
  try {
    const { rows } = await pool.query('SELECT revisor FROM usuarios WHERE id = $1', [req.usuarioId]);
    if (!rows[0] || !rows[0].revisor) return res.status(403).json({ erro: 'Só revisores podem acessar a revisão das respostas.' });
    return next();
  } catch (e) {
    if (e.code === '42703') return res.status(503).json({ erro: 'A revisão ainda não está ativada no servidor (falta a migração 016).' });
    throw e;
  }
}

router.use(autenticar, exigirRevisor);

const FILTROS = {
  negativas: 'av.negativas > 0 AND cv.id IS NULL',
  pendentes: 'cv.id IS NULL',
  revisadas: 'cv.id IS NOT NULL',
};

// GET /api/revisao?filtro=negativas|pendentes|revisadas&pagina=1  — análises da IA para revisar (sem dados de quem perguntou)
router.get('/', async (req, res) => {
  const filtro = FILTROS[req.query.filtro] ? req.query.filtro : 'pendentes';
  const pagina = Math.max(1, Number(req.query.pagina) || 1);
  const { rows } = await pool.query(
    `SELECT m.id, m.criado_em, m.dados->'estrutura'->'prioritario' AS prioritario, left(COALESCE(m.dados->>'caso', ''), 220) AS caso,
            COALESCE(av.positivas, 0) AS positivas, COALESCE(av.negativas, 0) AS negativas,
            cv.id AS caso_id, cv.prioritario AS prioritario_revisado, cv.ia_acertou, cv.conjunto, cv.ativo
     FROM mensagens m
     LEFT JOIN (SELECT mensagem_id, count(*) FILTER (WHERE util)::int AS positivas, count(*) FILTER (WHERE NOT util)::int AS negativas
                FROM avaliacoes_respostas GROUP BY mensagem_id) av ON av.mensagem_id = m.id
     LEFT JOIN casos_validados cv ON cv.codigo_externo = 'revisao-' || m.id
     WHERE m.papel = 'ia' AND m.dados->>'tipo' = 'analise' AND m.dados ? 'estrutura' AND ${FILTROS[filtro]}
     ORDER BY COALESCE(av.negativas, 0) DESC, m.id DESC
     LIMIT ${POR_PAGINA + 1} OFFSET ${(pagina - 1) * POR_PAGINA}`);
  const contagem = (await pool.query(
    `SELECT count(*) FILTER (WHERE cv.id IS NULL)::int AS pendentes, count(*) FILTER (WHERE cv.id IS NOT NULL)::int AS revisadas,
            count(*) FILTER (WHERE cv.id IS NULL AND EXISTS (SELECT 1 FROM avaliacoes_respostas a WHERE a.mensagem_id = m.id AND NOT a.util))::int AS negativas,
            count(*) FILTER (WHERE cv.ia_acertou)::int AS acertos
     FROM mensagens m LEFT JOIN casos_validados cv ON cv.codigo_externo = 'revisao-' || m.id
     WHERE m.papel = 'ia' AND m.dados->>'tipo' = 'analise' AND m.dados ? 'estrutura'`)).rows[0];
  res.json({
    filtro, pagina, temMais: rows.length > POR_PAGINA, contagem,
    itens: rows.slice(0, POR_PAGINA).map((r) => ({
      id: r.id, criadoEm: r.criado_em, caso: r.caso, prioritario: r.prioritario, positivas: r.positivas, negativas: r.negativas,
      revisao: r.caso_id ? { prioritario: r.prioritario_revisado, iaAcertou: r.ia_acertou, conjunto: r.conjunto, ativa: r.ativo } : null,
    })),
  });
});

// GET /api/revisao/:mensagemId  — a análise completa, as opções de códigos e a revisão já feita
router.get('/:mensagemId', async (req, res) => {
  const m = await analiseDaMensagem(Number(req.params.mensagemId) || 0);
  if (!m) return res.status(404).json({ erro: 'Análise não encontrada.' });
  const d = m.dados;
  const e = d.estrutura;
  const oferecidos = d.oferecidos || { noc: [], nic: [] };
  const revisao = (await pool.query(
    'SELECT prioritario, secundarios, noc, nic, raciocinio, conjunto, ativo, ia_acertou FROM casos_validados WHERE codigo_externo = $1', [`revisao-${m.id}`])).rows[0] || null;
  const extras = (lista, base) => (lista || []).filter((c) => !base.includes(c));
  const codNoc = [...new Set([...e.noc.map((x) => x.codigo), ...oferecidos.noc, ...extras(revisao && revisao.noc, [])])];
  const codNic = [...new Set([...e.nic.map((x) => x.codigo), ...oferecidos.nic, ...extras(revisao && revisao.nic, [])])];
  const codDiag = [...new Set([...(d.candidatos || []).map((c) => c.codigo), ...(revisao ? [revisao.prioritario, ...revisao.secundarios] : [])])];
  const [tNoc, tNic, tDiag] = await Promise.all([titulosDe('resultados', codNoc), titulosDe('intervencoes', codNic), titulosDe('diagnosticos', codDiag)]);
  const comentarios = (await pool.query(
    'SELECT util, comentario, atualizado_em FROM avaliacoes_respostas WHERE mensagem_id = $1 ORDER BY atualizado_em DESC', [m.id]).catch(() => ({ rows: [] }))).rows;
  const resposta = (await pool.query('SELECT conteudo FROM mensagens WHERE id = $1', [m.id])).rows[0].conteudo;
  res.json({
    id: m.id, criadoEm: m.criado_em, caso: m.caso, achados: d.achados || [], negados: d.negados || [], resposta,
    ia: {
      prioritario: e.prioritario.codigo, aplicaveis: e.aplicaveis.map((a) => a.codigo),
      noc: e.noc.map((x) => x.codigo), nic: e.nic.map((x) => x.codigo),
    },
    opcoes: {
      diagnosticos: codDiag.map((c) => ({ codigo: c, titulo: tDiag.get(c) || '' })),
      noc: codNoc.map((c) => ({ codigo: c, titulo: tNoc.get(c) || '' })),
      nic: codNic.map((c) => ({ codigo: c, titulo: tNic.get(c) || '' })),
    },
    comentarios: comentarios.map((c) => ({ util: c.util, comentario: c.comentario || '', em: c.atualizado_em })),
    revisao: revisao ? { ...revisao, iaAcertou: revisao.ia_acertou } : null,
  });
});

// PUT /api/revisao/:mensagemId  { prioritario, secundarios, noc, nic, raciocinio, conjunto }
router.put('/:mensagemId', async (req, res) => {
  const c = req.body || {};
  const r = await salvarCasoRevisado({
    mensagemId: Number(req.params.mensagemId) || 0, revisorId: req.usuarioId,
    prioritario: c.prioritario, secundarios: c.secundarios, noc: c.noc, nic: c.nic,
    raciocinio: String(c.raciocinio || '').slice(0, 3000), conjunto: c.conjunto,
  });
  if (r.erro) return res.status(400).json({ erro: r.erro });
  const uso = c.conjunto === 'teste' ? 'Ele fica guardado só para medir a IA.' : 'Ele passa a servir de exemplo para a IA em casos parecidos.';
  res.json({ mensagem: `Revisão salva${r.iaAcertou ? ' (a IA tinha acertado o prioritário)' : ''}. ${uso}`, ...r });
});

// DELETE /api/revisao/:mensagemId  — tira a revisão do uso (deixa de ser exemplo e teste)
router.delete('/:mensagemId', async (req, res) => {
  const ok = await desativarCasoRevisado(Number(req.params.mensagemId) || 0);
  if (!ok) return res.status(404).json({ erro: 'Essa análise ainda não foi revisada.' });
  res.json({ mensagem: 'Revisão desativada.' });
});

module.exports = router;
