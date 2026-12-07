// Fluxo completo com um caso clínico (versão 2):
//   1. o modelo extrai achados, idade e hipóteses de diagnóstico
//   2. três buscas independentes no banco:
//        (a) cobertura: achados x características/fatores
//        (b) caso inteiro x diagnóstico (vetor do diagnóstico)
//        (c) hipóteses do modelo x títulos de diagnósticos do banco
//   3. fusão por posição (RRF) + ajuste por idade e categoria do diagnóstico
//   4. NOC/NIC ligados aos candidatos -> pacote -> modelo explica -> conferência de códigos
// Uso:  node scripts/testar-caso.js "texto do caso"
// Opções: --sem-ia  --estruturado  --modelo=qwen3.5:4b  --decisao=qwen3.5:9b  --temp=0  --ctx=8192  --limiar=0.72  --top=6  --think
require('dotenv').config();
const { Pool } = require('pg');
const { fatorIdade, pesoCategoria, rrf } = require('./lib-ranking');
const { montarResposta } = require('./lib-resposta');

const OLLAMA_URL = process.env.OLLAMA_URL || 'http://localhost:11434';
const MODELO_EMB = process.env.EMBEDDING_MODEL || 'bge-m3';

const opc = { modelo: process.env.CHAT_MODEL || 'qwen3.5:4b', ctx: 8192, think: false, semIa: false, estruturado: false, limiar: 0.72, top: 6, temp: 0, modeloDecisao: null };
const partes = [];
for (const a of process.argv.slice(2)) {
  if (a.startsWith('--modelo=')) opc.modelo = a.slice(9);
  else if (a.startsWith('--ctx=')) opc.ctx = Number(a.slice(6));
  else if (a.startsWith('--temp=')) opc.temp = Number(a.slice(7));
  else if (a.startsWith('--decisao=')) opc.modeloDecisao = a.slice(10);
  else if (a.startsWith('--limiar=')) opc.limiar = Number(a.slice(9));
  else if (a.startsWith('--top=')) opc.top = Number(a.slice(6));
  else if (a === '--think') opc.think = true;
  else if (a === '--sem-ia') opc.semIa = true;
  else if (a === '--estruturado') opc.estruturado = true;
  else partes.push(a);
}
const caso = partes.join(' ').trim();
const pool = new Pool();

const FONTES = [
  { tabela: 'nanda_caracteristicas_definidoras', rotulo: 'característica definidora', peso: 1.0 },
  { tabela: 'nanda_fatores_relacionados', rotulo: 'fator relacionado', peso: 0.6 },
  { tabela: 'nanda_fatores_risco', rotulo: 'fator de risco', peso: 0.4 },
];
const META = 'd.id, d.codigo, d.titulo, d.categoria, d.idade_min, d.idade_max';
const LIMIAR_HIPOTESE = 0.5;

const SISTEMA = `Você é um tutor de enfermagem para estudantes, baseado na NANDA-I 2024-2026, na NIC e na NOC.
REGRAS:
1. Use SOMENTE os dados fornecidos em "DADOS DO BANCO". Nunca invente códigos, títulos, definições ou ligações entre diagnósticos, NOC e NIC. Se algo não estiver nos dados, diga que não consta na base.
2. Diagnóstico médico (ex.: derrame pleural, pneumonia) NÃO é diagnóstico de enfermagem. Só proponha como diagnóstico de enfermagem os que constam nos dados.
3. Não prescreva medicamentos nem procedimentos médicos. Intervenções de enfermagem são apenas as NIC listadas nos dados.
4. Compare TODOS os candidatos antes de escolher o prioritário. Priorize por necessidade vital (via aérea, respiração, circulação) e apresente como sugestão. Alguns candidatos podem não se aplicar ao caso (por exemplo, restritos a outra faixa etária ou sem relação com os achados): descarte-os e diga por quê.
5. Baseie a justificativa nos achados do caso e nas definições, características e fatores dos dados. Evite explicar causas fisiopatológicas; se for indispensável, marque como "raciocínio clínico geral" e seja prudente. Não cite valores numéricos de referência que não estejam nos dados.
6. Cada candidato numerado nos dados aparece em UMA única seção: prioritário, outros diagnósticos aplicáveis ou descartados (com o motivo em uma linha). Nunca omita um candidato e nunca o coloque em duas seções. A correspondência de uma característica com um achado pode ser fraca ou enganosa (palavras parecidas com sentido diferente): avalie o sentido clínico. As características listadas "só para referência" NÃO significam que o paciente as apresente. Na comparação de cada achado, "forte" é correspondência quase literal; "moderada" ou "fraca" exige avaliar se o sentido clínico é o mesmo (por exemplo, um resultado de exame descrito de forma específica no caso pode equivaler a uma característica descrita de forma genérica).
7. Seja objetivo, em português do Brasil, neste formato exato:
**Diagnóstico prioritário:** código e título, com a justificativa ligando os achados do caso às características encontradas.
**Outros diagnósticos aplicáveis:** só os que se aplicam ao caso, com código, título e o motivo.
**Candidatos descartados:** código, título e o motivo, para cada candidato dos dados que não aparece acima.
**NOC sugeridos:** código e título, só dos ligados aos diagnósticos acima.
**NIC sugeridas:** código e título (indique principal ou sugerida), só das ligadas aos diagnósticos acima.
**O que ainda convém avaliar:** pontos que confirmariam ou descartariam os diagnósticos.
Termine com: "Apoio ao estudo; a decisão final é do enfermeiro."`;

const REGRAS = SISTEMA.split('7. Seja objetivo')[0];
const SISTEMA_JSON = REGRAS +
  `7. Responda SOMENTE em JSON no esquema pedido, em português do Brasil e de forma objetiva.
- "prioritario": código do diagnóstico prioritário; "justificativa": até 4 frases ligando os achados do caso às características e definições dos dados.
- "avaliacao": uma entrada para CADA um dos outros candidatos, com "decisao" ("aplicavel" ou "descartado") e "motivo" em uma frase.
- "noc" e "nic": códigos dos dados ligados ao prioritário ou aos aplicáveis (no máximo 4 NOC e 5 NIC), do mais importante para o menos.
- "avaliar": até 4 DADOS ou exames a verificar no paciente para confirmar ou descartar os diagnósticos, escritos como itens curtos de checagem (ex.: "saturação de oxigênio", "frequência respiratória", "uso de musculatura acessória"). Nunca escreva conclusões nem afirmações sobre o caso nesse campo, e não cite valores numéricos de referência.`;

async function ollamaChat(corpo) {
  const chamar = (c) =>
    fetch(`${OLLAMA_URL}/api/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(c) });
  let r = await chamar(corpo);
  if (!r.ok) {
    const txt = await r.text();
    if (corpo.think !== undefined && /think/i.test(txt)) {
      const { think, ...resto } = corpo; // alguns modelos não aceitam o parâmetro "think"
      r = await chamar(resto);
      if (r.ok) return r;
      throw new Error(`Ollama respondeu ${r.status}: ${await r.text()}`);
    }
    throw new Error(`Ollama respondeu ${r.status}: ${txt}`);
  }
  return r;
}

const limpar = (lista) => (Array.isArray(lista) ? lista.map((s) => String(s).trim()).filter(Boolean) : []);

async function extrair(texto) {
  const r = await ollamaChat({
    model: opc.modelo, stream: false, think: opc.think,
    format: {
      type: 'object',
      properties: {
        achados: { type: 'array', items: { type: 'string' } },
        idade_anos: { type: 'number' },
        hipoteses: { type: 'array', items: { type: 'string' } },
      },
      required: ['achados', 'idade_anos', 'hipoteses'],
    },
    options: { temperature: 0, num_ctx: opc.ctx },
    messages: [
      {
        role: 'system',
        content:
          'Você analisa textos de casos de enfermagem e responde somente em JSON com três campos.\n' +
          '"achados": cada sinal, sintoma, resultado de exame ou condição citada, como frase curta em português com terminologia clínica (ex.: "derrame pleural", "dispneia", "acidose metabólica", "febre"). Não invente nada que não esteja no texto e ignore a pergunta feita.\n' +
          '"idade_anos": idade do paciente em anos (pode ser fracionada, ex.: 0.01 para 3 dias de vida). Use -1 se o texto não informar a idade. Não suponha.\n' +
          '"hipoteses": até 5 nomes de diagnósticos de ENFERMAGEM da NANDA-I que poderiam se aplicar, no nome oficial em português do Brasil (ex.: "Troca de gases prejudicada"). São só hipóteses para busca e podem estar erradas.',
      },
      { role: 'user', content: texto },
    ],
  });
  const dados = await r.json();
  try {
    const j = JSON.parse(dados.message.content);
    const achados = limpar(j.achados);
    if (achados.length) {
      return { achados, idadeAnos: typeof j.idade_anos === 'number' ? j.idade_anos : -1, hipoteses: limpar(j.hipoteses).slice(0, 5) };
    }
  } catch (e) { /* cai no plano B */ }
  const achados = texto.split(/[,.;?]/).map((s) => s.trim()).filter((s) => s.length > 2);
  return { achados, idadeAnos: -1, hipoteses: [] };
}

async function embeddings(textos) {
  const r = await fetch(`${OLLAMA_URL}/api/embed`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: MODELO_EMB, input: textos }),
  });
  if (!r.ok) throw new Error(`Ollama (embed) respondeu ${r.status}`);
  const { embeddings: e } = await r.json();
  return e.map((v) => '[' + v.join(',') + ']');
}

async function sinalCobertura(achados, meta, evidencias) {
  const vetores = await embeddings(achados);
  const soma = new Map();
  for (let i = 0; i < achados.length; i++) {
    const melhorPorDiag = new Map();
    for (const fonte of FONTES) {
      const { rows } = await pool.query(
        `SELECT ${META}, x.descricao, 1 - (x.embedding <=> $1::vector) AS sim
         FROM ${fonte.tabela} x JOIN diagnosticos d ON d.id = x.diagnostico_id
         WHERE x.embedding IS NOT NULL ORDER BY x.embedding <=> $1::vector LIMIT 60`,
        [vetores[i]]
      );
      for (const r of rows) {
        if (r.sim < opc.limiar) continue;
        meta.set(r.id, r);
        const pont = r.sim * fonte.peso;
        const atual = melhorPorDiag.get(r.id);
        if (!atual || pont > atual.pont) melhorPorDiag.set(r.id, { pont, sim: r.sim, fonte: fonte.rotulo, descricao: r.descricao });
      }
    }
    for (const [id, v] of melhorPorDiag) {
      soma.set(id, (soma.get(id) || 0) + v.pont);
      if (!evidencias.has(id)) evidencias.set(id, []);
      evidencias.get(id).push({ achado: achados[i], ...v });
    }
  }
  return [...soma.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([id]) => id);
}

async function sinalCaso(achados, meta) {
  const [vetor] = await embeddings([`Paciente com: ${achados.join('; ')}.`]);
  const { rows } = await pool.query(
    `SELECT ${META}, 1 - (d.embedding <=> $1::vector) AS sim FROM diagnosticos d
     WHERE d.embedding IS NOT NULL ORDER BY d.embedding <=> $1::vector LIMIT 15`,
    [vetor]
  );
  rows.forEach((r) => meta.set(r.id, r));
  return rows.map((r) => r.id);
}

async function sinalHipoteses(hipoteses, meta, achadosPorHip) {
  if (!hipoteses.length) return [];
  const vetores = await embeddings(hipoteses);
  const melhor = new Map();
  for (let i = 0; i < hipoteses.length; i++) {
    const { rows } = await pool.query(
      `SELECT ${META}, 1 - (d.embedding <=> $1::vector) AS sim FROM diagnosticos d
       WHERE d.embedding IS NOT NULL ORDER BY d.embedding <=> $1::vector LIMIT 2`,
      [vetores[i]]
    );
    for (const r of rows) {
      if (r.sim < LIMIAR_HIPOTESE) continue;
      meta.set(r.id, r);
      if (!melhor.has(r.id) || r.sim > melhor.get(r.id)) {
        melhor.set(r.id, r.sim);
        achadosPorHip.set(r.id, hipoteses[i]);
      }
    }
  }
  return [...melhor.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
}

async function ranquear(ext) {
  const meta = new Map();
  const evidencias = new Map();
  const hipPorId = new Map();
  const [cobertura, casoInteiro, hipoteses] = [
    await sinalCobertura(ext.achados, meta, evidencias),
    await sinalCaso(ext.achados, meta),
    await sinalHipoteses(ext.hipoteses, meta, hipPorId),
  ];
  const fundido = rrf([cobertura, casoInteiro, hipoteses]);
  const lista = [...fundido.entries()].map(([id, pontos]) => {
    const m = meta.get(id);
    const fIdade = fatorIdade(m, ext.idadeAnos);
    const pos = (arr) => (arr.indexOf(id) >= 0 ? `#${arr.indexOf(id) + 1}` : '-');
    return {
      ...m, nota: pontos * pesoCategoria(m.categoria) * fIdade, fIdade,
      posCobertura: pos(cobertura), posCaso: pos(casoInteiro), posHipotese: pos(hipoteses),
      hipotese: hipPorId.get(id), evidencias: evidencias.get(id) || [],
    };
  }).filter((d) => d.nota > 0);
  lista.sort((a, b) => b.nota - a.nota);
  return lista.slice(0, opc.top);
}

async function maisProximos(tabela, id, vetor, limite) {
  const { rows } = await pool.query(
    `SELECT descricao FROM ${tabela} WHERE diagnostico_id = $1 AND embedding IS NOT NULL ORDER BY embedding <=> $2::vector LIMIT ${limite}`,
    [id, vetor]
  );
  return rows.map((r) => r.descricao);
}

async function montarPacote(top, ext) {
  const blocos = [];
  const dados = [];
  const codigosOk = new Set();
  const [vetorCaso] = await embeddings([`Paciente com: ${ext.achados.join('; ')}.`]);
  const vetAchados = await embeddings(ext.achados);
  const forca = (sim) => (sim >= 0.8 ? 'forte' : sim >= 0.65 ? 'moderada' : 'fraca');
  for (let n = 0; n < top.length; n++) {
    const d = top[n];
    codigosOk.add(d.codigo);
    const def = (await pool.query('SELECT definicao FROM diagnosticos WHERE id = $1', [d.id])).rows[0];
    const noc = (await pool.query(
      `SELECT r.codigo, r.titulo FROM diagnostico_resultado dr JOIN resultados r ON r.id = dr.resultado_id WHERE dr.diagnostico_id = $1 ORDER BY r.codigo`, [d.id])).rows;
    const nic = (await pool.query(
      `SELECT i.codigo, i.titulo, di.papel FROM diagnostico_intervencao di JOIN intervencoes i ON i.id = di.intervencao_id
       WHERE di.diagnostico_id = $1 ORDER BY (di.papel = 'principal') DESC, i.codigo`, [d.id])).rows;
    noc.forEach((x) => codigosOk.add(x.codigo));
    nic.forEach((x) => codigosOk.add(x.codigo));
    dados.push({ codigo: d.codigo, titulo: d.titulo, noc, nic });
    const ehRisco = d.categoria === 'Potencial para deteriorar';
    const caracs = await maisProximos(ehRisco ? 'nanda_fatores_risco' : 'nanda_caracteristicas_definidoras', d.id, vetorCaso, 6);
    const fatores = ehRisco ? [] : await maisProximos('nanda_fatores_relacionados', d.id, vetorCaso, 4);
    const tabelaEv = ehRisco ? 'nanda_fatores_risco' : 'nanda_caracteristicas_definidoras';
    const rotuloEv = ehRisco ? 'fator de risco' : 'característica definidora';
    const pares = [];
    for (let i = 0; i < ext.achados.length; i++) {
      const { rows } = await pool.query(
        `SELECT descricao, 1 - (embedding <=> $2::vector) AS sim FROM ${tabelaEv}
         WHERE diagnostico_id = $1 AND embedding IS NOT NULL ORDER BY embedding <=> $2::vector LIMIT 1`,
        [d.id, vetAchados[i]]
      );
      if (rows[0]) pares.push(`"${ext.achados[i]}" ~ ${rotuloEv} "${rows[0].descricao}" (${forca(rows[0].sim)})`);
    }
    const faixa = d.idade_min || d.idade_max ? `   Faixa etária do diagnóstico: ${d.idade_min || '—'} a ${d.idade_max || '—'}\n` : '';
    blocos.push(
      `${n + 1}) ${d.codigo} — ${d.titulo} [${d.categoria}]\n` +
      `   Definição: ${def ? def.definicao : ''}\n` + faixa +
      `   Cada achado comparado com a ${rotuloEv} mais parecida deste diagnóstico: ${pares.join('; ') || 'sem dados'}\n` +
      (caracs.length ? `   ${ehRisco ? 'Outros fatores de risco' : 'Outras características definidoras'} deste diagnóstico, só para referência (NÃO significa que o paciente as tenha): ${caracs.join('; ')}\n` : '') +
      (fatores.length ? `   Fatores relacionados mais próximos do caso (podem não corresponder): ${fatores.join('; ')}\n` : '') +
      `   NOC ligados: ${noc.map((x) => `${x.codigo} — ${x.titulo}`).join('; ') || 'nenhum'}\n` +
      `   NIC ligadas: ${nic.map((x) => `${x.codigo} — ${x.titulo} (${x.papel})`).join('; ') || 'nenhuma'}`
    );
  }
  return { texto: blocos.join('\n\n'), codigosOk, dados };
}

async function responder(ext, pacote) {
  const r = await ollamaChat({
    model: opc.modelo, stream: true, think: opc.think,
    options: { temperature: opc.temp, seed: 42, num_ctx: opc.ctx },
    messages: [
      { role: 'system', content: SISTEMA },
      { role: 'user', content: `CASO:\n${caso}\n\nACHADOS EXTRAÍDOS: ${ext.achados.join('; ')}\nIDADE INFORMADA: ${ext.idadeAnos > 0 ? ext.idadeAnos + ' anos' : 'não informada'}\n\nDADOS DO BANCO:\n${pacote.texto}` },
    ],
  });
  const decoder = new TextDecoder();
  let resto = '';
  let resposta = '';
  for await (const pedaco of r.body) {
    resto += decoder.decode(pedaco, { stream: true });
    const linhas = resto.split('\n');
    resto = linhas.pop();
    for (const linha of linhas) {
      if (!linha.trim()) continue;
      try {
        const j = JSON.parse(linha);
        const t = j.message && j.message.content ? j.message.content : '';
        if (t) { process.stdout.write(t); resposta += t; }
      } catch (e) { /* linha incompleta */ }
    }
  }
  process.stdout.write('\n');
  return resposta;
}

async function responderEstruturado(ext, pacote) {
  const codigosDiag = pacote.dados.map((d) => d.codigo);
  const todosNoc = [...new Set(pacote.dados.flatMap((d) => d.noc.map((x) => x.codigo)))];
  const todosNic = [...new Set(pacote.dados.flatMap((d) => d.nic.map((x) => x.codigo)))];
  const comEnum = (lista) => (lista.length ? { type: 'string', enum: lista } : { type: 'string' });
  const esquema = {
    type: 'object',
    properties: {
      prioritario: comEnum(codigosDiag),
      justificativa: { type: 'string' },
      avaliacao: {
        type: 'array',
        items: {
          type: 'object',
          properties: { codigo: comEnum(codigosDiag), decisao: { type: 'string', enum: ['aplicavel', 'descartado'] }, motivo: { type: 'string' } },
          required: ['codigo', 'decisao', 'motivo'],
        },
      },
      noc: { type: 'array', items: comEnum(todosNoc) },
      nic: { type: 'array', items: comEnum(todosNic) },
      avaliar: { type: 'array', items: { type: 'string' } },
    },
    required: ['prioritario', 'justificativa', 'avaliacao', 'noc', 'nic', 'avaliar'],
  };
  const r = await ollamaChat({
    model: opc.modeloDecisao || opc.modelo, stream: false, think: opc.think, format: esquema,
    options: { temperature: opc.temp, seed: 42, num_ctx: opc.ctx },
    messages: [
      { role: 'system', content: SISTEMA_JSON },
      { role: 'user', content: `CASO:\n${caso}\n\nACHADOS EXTRAÍDOS: ${ext.achados.join('; ')}\nIDADE INFORMADA: ${ext.idadeAnos > 0 ? ext.idadeAnos + ' anos' : 'não informada'}\n\nDADOS DO BANCO:\n${pacote.texto}` },
    ],
  });
  const dados = await r.json();
  let decisao;
  try { decisao = JSON.parse(dados.message.content); }
  catch (e) { console.log('O modelo não devolveu JSON válido:\n' + dados.message.content); return null; }
  const { texto, avisos } = montarResposta(decisao, pacote.dados);
  console.log(texto);
  if (avisos.length) console.log('\nCorreções automáticas feitas pelo sistema:\n - ' + avisos.join('\n - '));
  return texto;
}

function conferirCodigos(resposta, codigosOk) {
  const citados = new Set([...(resposta.match(/\b\d{5}\b/g) || []), ...(resposta.match(/\b\d{4}\b/g) || [])]);
  const suspeitos = [...citados].filter((c) => !codigosOk.has(c) && c !== '2024' && c !== '2026');
  if (suspeitos.length) console.log(`\nATENÇÃO: códigos citados que NÃO estão nos dados (possível invenção): ${suspeitos.join(', ')}`);
  else console.log('\nConferência: todos os códigos citados existem nos dados fornecidos.');
}

async function main() {
  if (!caso) { console.log('Uso: node scripts/testar-caso.js [--sem-ia] [--modelo=...] "texto do caso"'); process.exit(1); }
  const t0 = Date.now();
  console.log(`Modelo: ${opc.modelo}${opc.modeloDecisao ? ` (decisão: ${opc.modeloDecisao})` : ''} | temp: ${opc.temp} | contexto: ${opc.ctx} | limiar: ${opc.limiar} | candidatos: ${opc.top}${opc.semIa ? ' | SEM IA' : ''}`);

  const ext = await extrair(caso);
  console.log(`\nExtração (${((Date.now() - t0) / 1000).toFixed(1)} s):`);
  console.log(` Achados: ${ext.achados.join(' | ')}`);
  console.log(` Idade: ${ext.idadeAnos > 0 ? ext.idadeAnos + ' anos' : 'não informada'}`);
  console.log(` Hipóteses do modelo: ${ext.hipoteses.join(' | ') || '(nenhuma)'}`);

  const top = await ranquear(ext);
  if (!top.length) { console.log(`\nNenhum candidato. Tente --limiar=0.45.`); await pool.end(); return; }

  console.log('\nRanking (cobertura = achados x características | caso = caso inteiro x diagnóstico | hipótese = modelo x título):');
  top.forEach((d, i) => {
    console.log(`${i + 1}. ${d.codigo} ${d.titulo}  [nota ${d.nota.toFixed(3)} | cobertura ${d.posCobertura} | caso ${d.posCaso} | hipótese ${d.posHipotese}${d.fIdade < 1 ? ` | idade x${d.fIdade}` : ''}]`);
    if (d.hipotese) console.log(`     hipótese que levou a ele: "${d.hipotese}"`);
    d.evidencias.forEach((v) => console.log(`     "${v.achado}" ~ ${v.fonte}: "${v.descricao}" (${v.sim.toFixed(2)})`));
  });

  const pacote = await montarPacote(top, ext);
  if (opc.semIa) { console.log('\n--- PACOTE QUE IRIA PARA A IA ---\n' + pacote.texto); await pool.end(); return; }

  console.log('\n--- RESPOSTA DA IA ---\n');
  const t1 = Date.now();
  const resposta = opc.estruturado ? await responderEstruturado(ext, pacote) : await responder(ext, pacote);
  if (!resposta) { await pool.end(); return; }
  console.log(`\n(resposta em ${((Date.now() - t1) / 1000).toFixed(1)} s; total ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  conferirCodigos(resposta, pacote.codigosOk);
  await pool.end();
}

main().catch(async (e) => { console.error('\nErro:', e.message); await pool.end(); process.exit(1); });