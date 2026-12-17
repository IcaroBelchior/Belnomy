// Cópia em memória dos títulos e das características do banco, para achar itens pelo nome e conferir códigos.
const pool = require('../db');
const { normalizar, radicais, trigramas, dice } = require('./texto');

const VALIDADE_MS = 10 * 60 * 1000;
const LIMIAR_TITULO = Number(process.env.LIMIAR_TITULO || 0.84);
const TABELAS_EVIDENCIA = ['nanda_caracteristicas_definidoras', 'nanda_fatores_relacionados', 'nanda_fatores_risco', 'nanda_condicoes_associadas'];
const ROTULO = { diagnostico: 'Diagnóstico', nic: 'NIC', noc: 'NOC' };

let titulos = null;
let caracs = null;

// Lê do banco códigos e títulos de diagnósticos, NIC e NOC (e os títulos antigos dos diagnósticos).
async function carregarTitulos() {
  const [diag, nic, noc] = await Promise.all([
    pool.query('SELECT id, codigo, titulo, categoria, idade_min, idade_max FROM diagnosticos'),
    pool.query('SELECT id, codigo, titulo FROM intervencoes'),
    pool.query('SELECT id, codigo, titulo FROM resultados'),
  ]);
  let anteriores = [];
  try {
    anteriores = (await pool.query('SELECT diagnostico_id, titulo_anterior FROM nanda_titulos_anteriores')).rows;
  } catch (e) {
    if (e.code !== '42P01') throw e;
  }
  const itens = [
    ...diag.rows.map((r) => ({ tipo: 'diagnostico', ...r })),
    ...nic.rows.map((r) => ({ tipo: 'nic', ...r })),
    ...noc.rows.map((r) => ({ tipo: 'noc', ...r })),
  ];
  const porCodigo = { diagnostico: new Map(), nic: new Map(), noc: new Map() };
  const porId = { diagnostico: new Map(), nic: new Map(), noc: new Map() };
  itens.forEach((x) => { porCodigo[x.tipo].set(x.codigo, x); porId[x.tipo].set(x.id, x); });
  const nomes = itens.map((item) => ({ item, nome: item.titulo, anterior: false }));
  for (const a of anteriores) {
    const d = porId.diagnostico.get(a.diagnostico_id);
    if (d && a.titulo_anterior) nomes.push({ item: d, nome: a.titulo_anterior, anterior: true });
  }
  for (const n of nomes) {
    n.norm = normalizar(n.nome);
    n.palavras = n.norm.split(' ');
    n.tri = trigramas(n.norm);
    n.prefixos = n.palavras.filter((p) => p.length >= 4).map((p) => p.slice(0, 3));
  }
  return { itens, porCodigo, porId, nomes, em: Date.now() };
}

// Catálogo de títulos, recarregado a cada 10 minutos.
async function catalogo() {
  if (!titulos || Date.now() - titulos.em > VALIDADE_MS) titulos = await carregarTitulos();
  return titulos;
}

// Características, fatores e condições associadas de todos os diagnósticos, com os radicais de cada frase.
async function caracteristicas() {
  if (caracs && Date.now() - caracs.em < VALIDADE_MS) return caracs;
  const porTabela = {};
  for (const tabela of TABELAS_EVIDENCIA) {
    let rows = [];
    try {
      const sub = tabela === 'nanda_condicoes_associadas' ? 'NULL::text' : 'subcategoria';
      rows = (await pool.query(`SELECT DISTINCT diagnostico_id, descricao, ${sub} AS subcategoria FROM ${tabela}`)).rows;
    } catch (e) {
      if (e.code !== '42P01' && e.code !== '42703') throw e;
    }
    const lista = rows.map((r) => ({ ...r, radicais: radicais(r.descricao) }));
    const porDiagnostico = new Map();
    for (const x of lista) {
      if (!porDiagnostico.has(x.diagnostico_id)) porDiagnostico.set(x.diagnostico_id, []);
      porDiagnostico.get(x.diagnostico_id).push(x);
    }
    porTabela[tabela] = { lista, porDiagnostico };
  }
  caracs = { porTabela, em: Date.now() };
  return caracs;
}

// Esquece as cópias em memória (depois de mudar o banco sem reiniciar o servidor).
function limparCatalogo() {
  titulos = null;
  caracs = null;
}

// Itens cujo título aparece no texto, mesmo sem acento ou com pequenos erros de digitação.
async function encontrarTitulos(texto, limite = 8) {
  const cat = await catalogo();
  const norm = normalizar(texto);
  if (!norm) return [];
  const palavras = norm.split(' ');
  const alvo = ` ${norm} `;
  const prefixosTexto = new Set(palavras.filter((p) => p.length >= 3).map((p) => p.slice(0, 3)));
  const pedeNic = /\b(nic|intervenc)/.test(norm);
  const pedeNoc = /\b(noc|resultado)/.test(norm);
  const janelas = new Map();
  const triJanela = (i, n) => {
    const chave = `${i},${n}`;
    if (!janelas.has(chave)) janelas.set(chave, trigramas(palavras.slice(i, i + n).join(' ')));
    return janelas.get(chave);
  };
  const achados = [];
  for (const t of cat.nomes) {
    if (t.norm.length < 4) continue;
    const umaPalavra = t.palavras.length === 1;
    if (umaPalavra && t.item.tipo === 'nic' && !pedeNic) continue;
    if (umaPalavra && t.item.tipo === 'noc' && !pedeNoc) continue;
    if (alvo.includes(` ${t.norm} `)) {
      achados.push({ ...t.item, sim: 1, nomeCitado: t.nome, anterior: t.anterior });
      continue;
    }
    if (umaPalavra && t.norm.length < 9) continue;
    const presentes = t.prefixos.filter((p) => prefixosTexto.has(p)).length;
    if (!t.prefixos.length || presentes < Math.ceil(t.prefixos.length / 2)) continue;
    let melhor = 0;
    const k = t.palavras.length;
    for (let n = Math.max(1, k - 1); n <= k + 1; n++) {
      for (let i = 0; i + n <= palavras.length; i++) {
        const s = dice(t.tri, triJanela(i, n));
        if (s > melhor) melhor = s;
      }
    }
    if (melhor >= LIMIAR_TITULO) achados.push({ ...t.item, sim: melhor, nomeCitado: t.nome, anterior: t.anterior });
  }
  const melhores = new Map();
  for (const a of achados) {
    const chave = `${a.tipo}${a.id}`;
    if (!melhores.has(chave) || a.sim > melhores.get(chave).sim) melhores.set(chave, a);
  }
  return [...melhores.values()]
    .sort((a, b) => b.sim - a.sim || b.nomeCitado.length - a.nomeCitado.length)
    .slice(0, limite);
}

// Itens do banco para os códigos citados no texto (5 dígitos = diagnóstico; 4 dígitos = NIC e/ou NOC).
async function itensPorCodigos(texto) {
  const cat = await catalogo();
  const itens = [];
  for (const c of new Set(String(texto).match(/\b\d{5}\b/g) || [])) {
    const d = cat.porCodigo.diagnostico.get(c);
    if (d) itens.push(d);
  }
  for (const m of String(texto).matchAll(/\b(?:(NIC|NOC)\s*)?(?<![-\d])(\d{4})\b(?!\s*(?:-\d|ml|mg|g\b|kg|mmhg|%|h\b|min|bpm|irpm|ui|mcg|anos?|dias?|meses))/gi)) {
    const prefixo = (m[1] || '').toLowerCase();
    for (const tipo of prefixo ? [prefixo] : ['nic', 'noc']) {
      const x = cat.porCodigo[tipo].get(m[2]);
      if (x && !itens.includes(x)) itens.push(x);
    }
  }
  return itens;
}

const LIMPAR_TITULO = /[*_`]+/g;

// Confere os códigos citados numa resposta: códigos que não existem e títulos trocados (ex.: "3320 — Controle da dor").
async function conferirCitacoes(texto) {
  const cat = await catalogo();
  const limpo = String(texto).replace(LIMPAR_TITULO, '');
  const inexistentes = new Set();
  const trocados = [];
  for (const c of new Set(limpo.match(/\b\d{5}\b/g) || [])) if (!cat.porCodigo.diagnostico.has(c)) inexistentes.add(c);
  for (const m of limpo.matchAll(/\b(?:NIC|NOC)\s*(\d{4})\b/gi)) {
    if (!cat.porCodigo.nic.has(m[1]) && !cat.porCodigo.noc.has(m[1])) inexistentes.add(m[1]);
  }
  for (const m of limpo.matchAll(/\b(\d{4,5})\s*[—–-]\s*([A-ZÁÉÍÓÚÂÊÔÃÕÇ][^\n;:()[\]\d]{2,90})/g)) {
    const codigo = m[1];
    const opcoes = codigo.length === 5 ? [cat.porCodigo.diagnostico.get(codigo)] : [cat.porCodigo.nic.get(codigo), cat.porCodigo.noc.get(codigo)];
    const reais = opcoes.filter(Boolean);
    if (!reais.length) { inexistentes.add(codigo); continue; }
    const citado = m[2].replace(/[.,]+$/, '').trim();
    const nc = normalizar(citado);
    const confere = reais.some((x) => {
      const nt = normalizar(x.titulo);
      return nc.startsWith(nt) || nt.startsWith(nc) || dice(trigramas(nc), trigramas(nt)) >= 0.55;
    });
    if (!confere && !trocados.some((t) => t.codigo === codigo)) trocados.push({ codigo, citado, correto: reais.map((x) => x.titulo).join(' / ') });
  }
  return { inexistentes: [...inexistentes], trocados };
}

module.exports = { catalogo, caracteristicas, limparCatalogo, encontrarTitulos, itensPorCodigos, conferirCitacoes, ROTULO };
