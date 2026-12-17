const pool = require('../db');
const config = require('../config');
const { gerarJson, embeddings, ErroIA } = require('./ollama');
const { fatorIdade, pesoCategoria, rrf } = require('./ranking');
const { montarResposta, conferirDecisao } = require('./resposta');
const { buscarExemplos, exemplosCompativeis, diagnosticosParaIncluir, textoExemplos } = require('./exemplos');
const { ligacoesDoDiagnostico, condicoesDoCaso, ligacoesDaCondicao, titulosAnteriores } = require('./ligacoes');
const { catalogo, caracteristicas } = require('./catalogo');
const { normalizar, radicais, similaridadeLexica, siglasNoTexto, expandirSiglas, negadoNoTexto, negadosImplicitos } = require('./texto');

const LIMIAR = Number(process.env.LIMIAR_COBERTURA || 0.72);
const LIMIAR_HIPOTESE = 0.5;
const LIMIAR_CONDICAO = Number(process.env.LIMIAR_CONDICAO_ASSOCIADA || 0.75);
const PESO_CONDICAO = Number(process.env.PESO_CONDICAO_ASSOCIADA || 0.5);
const MAX_CANDIDATOS = Number(process.env.MAX_CANDIDATOS || 6);
const FORTE = Number(process.env.LIMIAR_FORTE || 0.8);
const MODERADA = Number(process.env.LIMIAR_MODERADA || 0.65);
const LIMIAR_NEGADO = 0.8;
const BUSCA_LEXICA = process.env.BUSCA_LEXICA !== '0';
const POUCOS_ACHADOS = 2;
const META = 'd.id, d.codigo, d.titulo, d.categoria, d.idade_min, d.idade_max';
const FONTES = [
  { tabela: 'nanda_caracteristicas_definidoras', rotulo: 'característica definidora', peso: 1.0 },
  { tabela: 'nanda_fatores_relacionados', rotulo: 'fator relacionado', peso: 0.6 },
  { tabela: 'nanda_fatores_risco', rotulo: 'fator de risco', peso: 0.4 },
];

const REGRAS = `Você é um tutor de enfermagem para estudantes, baseado na NANDA-I 2024-2026, na NIC e na NOC.
REGRAS:
1. Use SOMENTE os dados fornecidos em "DADOS DO BANCO". Nunca invente códigos, títulos, definições ou ligações. Se algo não estiver nos dados, diga que não consta na base.
2. Diagnóstico médico (ex.: derrame pleural, pneumonia) NÃO é diagnóstico de enfermagem. Só proponha como diagnóstico de enfermagem os que constam nos dados.
3. Não prescreva medicamentos nem procedimentos médicos.
4. Para escolher o prioritário (é uma sugestão), compare TODOS os candidatos:
   a) Primeiro identifique o problema central do caso: o problema que reúne a queixa principal e a maior parte dos achados.
   b) O prioritário é o candidato cuja definição descreve esse problema central e cujas características definidoras correspondem, com o mesmo sentido clínico, ao maior número de achados. A "Cobertura automática" de cada candidato é uma contagem por semelhança de texto: use-a como pista e confira o sentido de cada correspondência.
   c) Achados gerais, comuns a muitos diagnósticos (frequência cardíaca, frequência respiratória ou pressão arterial alteradas, sudorese, náusea, agitação, dispneia isolada), pesam menos do que os achados característicos do problema central.
   d) Um sintoma que outro candidato também explica, junto com mais achados, não torna um diagnóstico prioritário, mesmo que seja respiratório.
   e) A necessidade vital (via aérea, respiração, circulação) só desempata candidatos que explicam o problema central igualmente bem.
   f) Diagnósticos de resposta emocional (ex.: ansiedade, medo) exigem que o caso relate o componente emocional (preocupação, apreensão, medo, nervosismo); sinais físicos sozinhos não bastam, porque também ocorrem na dor, na febre e em outros problemas.
   g) Diagnóstico de risco não é o prioritário quando algum diagnóstico com foco no problema se aplica ao caso. Diagnóstico de risco pode ser aplicável quando o caso tem os fatores de risco ou as condições associadas dele.
   Alguns candidatos podem não se aplicar (por exemplo, restritos a outra faixa etária ou sem relação com os achados): descarte-os e diga por quê.
5. Cada candidato tem uma lista de correspondências numeradas (E1, E2, ...) entre um achado do caso e uma característica definidora (ou fator de risco) dele. Marque em "evidencias" só as correspondências DESSE candidato em que o achado e a característica têm o mesmo sentido clínico. Termos parecidos com sentido oposto ou diferente (ex.: hipotermia e hipertermia, bradicardia e taquicardia, hipoglicemia e hiperglicemia) não são correspondência. As características listadas "só para referência" NÃO significam que o paciente as apresente.
6. Só marque um candidato como "aplicavel" se ele tiver pelo menos uma evidência marcada. Sem evidência, ele é "descartado".
7. Na justificativa e nos motivos, cite só achados que estão em "ACHADOS EXTRAÍDOS" ou no texto do caso. Não acrescente sinais, sintomas ou exames que o caso não traz, não cite números de cobertura e não invente mecanismos fisiopatológicos. Não afirme que um achado causou outro e não descarte um diagnóstico dizendo que ele é "consequência" de outro: compare os candidatos pelas características definidoras que cada um tem no caso.
8. Cada candidato numerado aparece em UMA única seção: prioritário, outros diagnósticos aplicáveis ou descartados.
9. Os "ACHADOS NEGADOS" são sinais que o paciente NÃO tem: nunca são evidência. Se uma característica importante de um candidato foi negada no caso, isso pesa contra ele; diga isso no motivo.
`;

const SISTEMA_DIAGNOSTICOS = REGRAS +
  `10. Responda SOMENTE em JSON no esquema pedido, em português do Brasil e de forma objetiva, preenchendo os campos na ordem abaixo.
- "problema_central": uma frase curta (até 20 palavras) com o problema central do caso, descrito pelos achados, sem códigos.
- "avaliacao": uma entrada para CADA candidato numerado, inclusive o que você vai escolher como prioritário, na ordem em que aparecem, com "decisao" ("aplicavel" ou "descartado"), "evidencias" (IDs das correspondências dele com o mesmo sentido clínico, pode ficar vazio) e "motivo" em uma ou duas frases.
- "prioritario": código do candidato aplicável que melhor explica o problema central; "justificativa": um parágrafo didático (até 5 frases) dizendo por que ele explica o problema central melhor do que os outros candidatos.
- Se houver "CASOS PARECIDOS JÁ CORRIGIDOS", use-os como referência de raciocínio profissional, mas a decisão é sobre o caso atual.
- "avaliar": até 4 DADOS ou exames a verificar no paciente para confirmar ou descartar os diagnósticos, como itens curtos de checagem (ex.: "saturação de oxigênio"). Nunca escreva conclusões nesse campo e não cite valores numéricos de referência.`;

const SISTEMA_INTERVENCOES = `Você é um tutor de enfermagem para estudantes, baseado na NOC e na NIC. Os diagnósticos do caso já foram escolhidos.
Monte o plano escolhendo NOC (resultados) e NIC (intervenções) SOMENTE entre os códigos listados em "LIGAÇÕES DO BANCO".
REGRAS:
1. "noc": até 6 itens, do mais importante para o menos, começando pelos do diagnóstico prioritário; "motivo": até 15 palavras dizendo o que esse resultado acompanha neste caso.
2. "nic": até 8 itens, do mais importante para o menos, começando pelas NIC principais do prioritário que se aplicam ao caso; "motivo": até 15 palavras dizendo para que serve neste caso.
3. NIC "para fatores relacionados" só entram se o caso tiver esse fator; NIC e NOC "complementares" e os do plano de uma condição clínica só entram se o caso tiver essa condição.
4. Prefira itens que combinam com os achados do caso e evite repetir resultados quase iguais.
5. Intervenções de enfermagem são apenas as NIC listadas; não prescreva medicamentos, doses nem procedimentos médicos.
6. Responda SOMENTE em JSON no esquema pedido, em português do Brasil.`;


const SISTEMA_EXTRACAO =
  'Você analisa textos de casos de enfermagem e responde somente em JSON com cinco campos.\n' +
  '"achados": cada sinal, sintoma, resultado de exame ou condição que o paciente APRESENTA, um por item, com dois textos: "achado", a frase curta como está no caso (ex.: "SpO2 88% em ar ambiente", "roncos difusos"), e "termo", o mesmo achado com a terminologia das características definidoras da NANDA-I (ex.: "hipoxemia", "ruídos respiratórios adventícios", "dispneia"); se não souber, repita o achado. Para exames, mantenha o exame junto com o resultado (ex.: "gasometria arterial com acidose metabólica"). Inclua também os achados citados como dados novos sobre o mesmo paciente. Não inclua nome, idade, sexo ou outros dados de identificação (a idade vai no campo próprio). Não invente nada que não esteja no texto e ignore o pedido de diagnóstico em si.\n' +
  '"negados": sinais e sintomas que o texto diz que o paciente NÃO tem (ex.: "nega dor torácica" vira "dor torácica"; "afebril" vira "febre"; "sem edema" vira "edema"). Eles NÃO entram em "achados". Lista vazia se não houver.\n' +
  '"condicoes": diagnósticos médicos, doenças de base, suspeitas médicas e situações clínicas citadas no texto (ex.: "DPOC", "asma", "insuficiência cardíaca", "diabetes tipo 1", "suspeita de infarto agudo do miocárdio", "pós-operatório"), como frases curtas; lista vazia se não houver. Podem repetir itens de "achados".\n' +
  '"idade_anos": idade do paciente em anos (pode ser fracionada, ex.: 0.01 para 3 dias de vida). Use -1 se o texto não informar a idade. Não suponha.\n' +
  '"hipoteses": até 5 nomes de diagnósticos de ENFERMAGEM da NANDA-I que poderiam se aplicar, no nome oficial em português do Brasil (ex.: "Troca de gases prejudicada"). São só hipóteses para busca e podem estar erradas.';

const limpar = (lista) => (Array.isArray(lista) ? lista.map((s) => String(s).trim()).filter(Boolean) : []);
const PEDIDO = /\b(qual|quais|diagn[óo]stico|priorit[áa]rio|nic|noc|interven[çc]|resultado)/i;
const IDENTIFICACAO = /^(sr|sra|dona|seu|paciente)\b\.?|\banos\b|\bmasculino\b|\bfeminino\b|\bsexo\b/i;

// Separa o texto em frases quando o modelo não responde: achados, negados e idade por regras simples.
function extracaoReserva(texto) {
  const achados = [];
  const negados = [];
  for (const parte of texto.split(/[,.;?!\n]/).map((s) => s.trim()).filter((s) => s.length > 2)) {
    if (PEDIDO.test(parte) || IDENTIFICACAO.test(parte)) continue;
    const n = normalizar(parte);
    if (/^(sem|nega|negou|ausencia de)\b/.test(n)) negados.push(parte.replace(/^(sem|nega|negou|ausência de|ausencia de)\s+/i, ''));
    else achados.push(parte);
  }
  const idade = texto.match(/(\d+(?:[.,]\d+)?)\s*anos/);
  return { achados: achados.slice(0, 15), termos: achados.slice(0, 15), negados, condicoes: [], idadeAnos: idade ? Number(idade[1].replace(',', '.')) : -1, hipoteses: [] };
}

// Extrai do texto os achados (com o termo NANDA de cada um), os negados, as condições médicas, a idade e hipóteses de diagnóstico.
async function extrair(texto, signal) {
  const siglas = siglasNoTexto(texto);
  const glossario = siglas.length ? `\n\nSIGLAS NO TEXTO: ${siglas.map((s) => `${s.sigla} = ${s.significado}`).join('; ')}` : '';
  const j = await gerarJson({
    sistema: SISTEMA_EXTRACAO, usuario: `${texto}${glossario}`, signal,
    esquema: {
      type: 'object',
      properties: {
        achados: { type: 'array', items: { type: 'object', properties: { achado: { type: 'string' }, termo: { type: 'string' } }, required: ['achado', 'termo'] } },
        negados: { type: 'array', items: { type: 'string' } },
        condicoes: { type: 'array', items: { type: 'string' } },
        idade_anos: { type: 'number' },
        hipoteses: { type: 'array', items: { type: 'string' } },
      },
      required: ['achados', 'negados', 'condicoes', 'idade_anos', 'hipoteses'],
    },
  });
  if (!j) return { ...extracaoReserva(texto), siglas };

  const textoNorm = normalizar(texto);
  const negados = [...limpar(j.negados)];
  for (const n of negadosImplicitos(textoNorm)) if (!negados.some((x) => normalizar(x) === normalizar(n))) negados.push(n);
  const negadosNorm = negados.map(normalizar).filter((n) => n.length > 3);
  const vistos = new Set();
  const achados = [];
  const termos = [];
  for (const a of Array.isArray(j.achados) ? j.achados : []) {
    const achado = String(typeof a === 'string' ? a : (a && a.achado) || '').trim();
    if (!achado) continue;
    const n = normalizar(achado);
    if (vistos.has(n)) continue;
    vistos.add(n);
    if (negadosNorm.includes(n) || negadoNoTexto(texto, achado)) {
      if (!negadosNorm.includes(n)) negados.push(achado);
      continue;
    }
    achados.push(achado);
    termos.push(String((a && a.termo) || achado).trim() || achado);
  }
  return {
    achados: achados.slice(0, 15), termos: termos.slice(0, 15), negados: negados.slice(0, 8),
    condicoes: limpar(j.condicoes).slice(0, 6), idadeAnos: typeof j.idade_anos === 'number' ? j.idade_anos : -1,
    hipoteses: limpar(j.hipoteses).slice(0, 5), siglas,
  };
}

// Junta as formas de busca de cada achado: o vetor do achado, o do termo NANDA e os radicais (com as siglas expandidas).
function montarConsultas(ext, vetAchados, vetTermos) {
  return ext.achados.map((achado, i) => ({
    achado,
    termo: ext.termos[i],
    vetores: [vetAchados[i], vetTermos[i]].filter(Boolean),
    radicais: radicais(expandirSiglas(`${achado} ${ext.termos[i] || ''}`)),
  }));
}

// Sinal 1: quanto os achados se parecem com as características e fatores de cada diagnóstico, pelo sentido e pelas palavras.
async function sinalCobertura(consultas, meta) {
  const soma = new Map();
  const cat = BUSCA_LEXICA ? await caracteristicas() : null;
  const { porId } = await catalogo();
  for (const c of consultas) {
    const melhorPorDiag = new Map();
    const registrar = (d, pont) => {
      meta.set(d.id, d);
      if (!melhorPorDiag.has(d.id) || pont > melhorPorDiag.get(d.id)) melhorPorDiag.set(d.id, pont);
    };
    for (const fonte of FONTES) {
      for (const vetor of c.vetores) {
        const { rows } = await pool.query(
          `SELECT ${META}, 1 - (x.embedding <=> $1::vector) AS sim
           FROM ${fonte.tabela} x JOIN diagnosticos d ON d.id = x.diagnostico_id
           WHERE x.embedding IS NOT NULL ORDER BY x.embedding <=> $1::vector LIMIT 60`,
          [vetor]
        );
        for (const r of rows) if (r.sim >= LIMIAR) registrar(r, r.sim * fonte.peso);
      }
      if (!cat) continue;
      for (const x of cat.porTabela[fonte.tabela].lista) {
        const sim = similaridadeLexica(c.radicais, x.radicais);
        const d = sim >= LIMIAR ? porId.diagnostico.get(x.diagnostico_id) : null;
        if (d) registrar(d, sim * fonte.peso);
      }
    }
    for (const [id, pont] of melhorPorDiag) soma.set(id, (soma.get(id) || 0) + pont);
  }
  return [...soma.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([id]) => id);
}

// Sinal 2: o caso inteiro comparado com o vetor de cada diagnóstico.
async function sinalCaso(vetorCaso, meta) {
  const { rows } = await pool.query(
    `SELECT ${META}, 1 - (d.embedding <=> $1::vector) AS sim FROM diagnosticos d
     WHERE d.embedding IS NOT NULL ORDER BY d.embedding <=> $1::vector LIMIT 15`,
    [vetorCaso]
  );
  rows.forEach((r) => meta.set(r.id, r));
  return rows.map((r) => r.id);
}

// Sinal 3: hipóteses do modelo confirmadas contra os títulos do banco.
async function sinalHipoteses(hipoteses, meta, signal) {
  if (!hipoteses.length) return [];
  const vetores = await embeddings(hipoteses, signal);
  const melhor = new Map();
  for (const vetor of vetores) {
    const { rows } = await pool.query(
      `SELECT ${META}, 1 - (d.embedding <=> $1::vector) AS sim FROM diagnosticos d
       WHERE d.embedding IS NOT NULL ORDER BY d.embedding <=> $1::vector LIMIT 2`,
      [vetor]
    );
    for (const r of rows) {
      if (r.sim < LIMIAR_HIPOTESE) continue;
      meta.set(r.id, r);
      if (!melhor.has(r.id) || r.sim > melhor.get(r.id)) melhor.set(r.id, r.sim);
    }
  }
  return [...melhor.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
}

// Sinal 4: condições médicas do caso comparadas com as condições associadas de cada diagnóstico (ex.: infarto e doenças cardiovasculares).
async function sinalCondicoes(vetores, meta, evidCondicao) {
  if (!vetores.length) return [];
  const melhor = new Map();
  try {
    for (const vetor of vetores) {
      const { rows } = await pool.query(
        `SELECT ${META}, x.descricao, 1 - (x.embedding <=> $1::vector) AS sim
         FROM nanda_condicoes_associadas x JOIN diagnosticos d ON d.id = x.diagnostico_id
         WHERE x.embedding IS NOT NULL ORDER BY x.embedding <=> $1::vector LIMIT 40`,
        [vetor]
      );
      for (const r of rows) {
        if (r.sim < LIMIAR_CONDICAO) continue;
        meta.set(r.id, r);
        if (!melhor.has(r.id) || r.sim > melhor.get(r.id)) {
          melhor.set(r.id, r.sim);
          evidCondicao.set(r.id, r.descricao);
        }
      }
    }
  } catch (e) {
    if (e.code === '42703') return [];
    throw e;
  }
  return [...melhor.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
}

// Junta os quatro sinais e devolve os candidatos mais fortes, com a posição de cada um em cada sinal.
async function ranquear(ext, consultas, vetorCaso, vetCondicoes, signal, foco) {
  const meta = new Map();
  const evidCondicao = new Map();
  const listas = {
    cobertura: await sinalCobertura(consultas, meta),
    caso: await sinalCaso(vetorCaso, meta),
    hipoteses: await sinalHipoteses(ext.hipoteses, meta, signal),
    condicoes: await sinalCondicoes(vetCondicoes, meta, evidCondicao),
  };
  const nomes = Object.keys(listas);
  const pontos = rrf(nomes.map((n) => listas[n]), 10, nomes.map((n) => (n === 'condicoes' ? PESO_CONDICAO : 1)));
  const peso = (categoria) => (foco === 'risco' && categoria === 'Potencial para deteriorar' ? 1 : pesoCategoria(categoria));
  const lista = [...pontos.entries()].map(([id, p]) => {
    const m = meta.get(id);
    const sinais = Object.fromEntries(nomes.filter((n) => listas[n].includes(id)).map((n) => [n, listas[n].indexOf(id) + 1]));
    return { ...m, nota: p * peso(m.categoria) * fatorIdade(m, ext.idadeAnos), sinais, condicaoAssociada: evidCondicao.get(id) || null };
  }).filter((d) => d.nota > 0);
  lista.sort((a, b) => b.nota - a.nota);
  return lista.slice(0, MAX_CANDIDATOS);
}

// Frases distintas de uma tabela do diagnóstico mais parecidas com o vetor dado.
async function maisProximos(tabela, id, vetor, limite) {
  const { rows } = await pool.query(
    `SELECT descricao FROM (
       SELECT DISTINCT ON (descricao) descricao, embedding <=> $2::vector AS distancia
       FROM ${tabela} WHERE diagnostico_id = $1 AND embedding IS NOT NULL ORDER BY descricao, distancia) x
     ORDER BY distancia LIMIT ${limite}`,
    [id, vetor]
  );
  return rows.map((r) => r.descricao);
}

// As duas características do diagnóstico que melhor correspondem a um achado, pelo sentido (vetores) ou pelas palavras.
async function correspondencias(id, tabela, consulta) {
  const porDescricao = new Map();
  const guardar = (descricao, subcategoria, sim, metodo) => {
    const atual = porDescricao.get(descricao);
    if (!atual || sim > atual.sim) porDescricao.set(descricao, { descricao, subcategoria, sim, metodo });
  };
  for (const vetor of consulta.vetores) {
    const { rows } = await pool.query(
      `SELECT descricao, subcategoria, sim FROM (
         SELECT DISTINCT ON (descricao) descricao, subcategoria, 1 - (embedding <=> $2::vector) AS sim
         FROM ${tabela} WHERE diagnostico_id = $1 AND embedding IS NOT NULL ORDER BY descricao, sim DESC) x
       ORDER BY sim DESC LIMIT 2`,
      [id, vetor]
    );
    rows.forEach((r) => guardar(r.descricao, r.subcategoria, Number(r.sim), 'sentido'));
  }
  if (BUSCA_LEXICA) {
    const cat = await caracteristicas();
    for (const x of cat.porTabela[tabela].porDiagnostico.get(id) || []) {
      const sim = similaridadeLexica(consulta.radicais, x.radicais);
      if (sim > 0) guardar(x.descricao, x.subcategoria, sim, 'palavras');
    }
  }
  return [...porDescricao.values()].sort((a, b) => b.sim - a.sim).slice(0, 2);
}

// Características do diagnóstico que correspondem a achados negados no caso.
async function caracteristicasNegadas(id, tabela, negados, vetNegados) {
  const lista = [];
  const cat = BUSCA_LEXICA ? await caracteristicas() : null;
  for (let i = 0; i < negados.length; i++) {
    const { rows } = await pool.query(
      `SELECT descricao, 1 - (embedding <=> $2::vector) AS sim FROM ${tabela}
       WHERE diagnostico_id = $1 AND embedding IS NOT NULL ORDER BY embedding <=> $2::vector LIMIT 1`, [id, vetNegados[i]]);
    if (rows[0] && rows[0].sim >= LIMIAR_NEGADO) lista.push(rows[0].descricao);
    if (!cat) continue;
    const rad = radicais(expandirSiglas(negados[i]));
    for (const x of cat.porTabela[tabela].porDiagnostico.get(id) || []) if (similaridadeLexica(rad, x.radicais) >= LIMIAR_NEGADO) lista.push(x.descricao);
  }
  return [...new Set(lista)];
}

// Texto da cobertura automática, com aviso quando só sinais fisiológicos correspondem a um diagnóstico que tem grupos emocionais ou comportamentais.
function textoCobertura(contagem, totalAchados, grupos, ehRisco) {
  const base = `Cobertura automática${ehRisco ? ' pelos fatores de risco' : ''}: ${contagem.forte} achado(s) com correspondência forte e ${contagem.moderada} moderada(s), de ${totalAchados}`;
  const outros = grupos.filter((g) => g !== 'Fisiológicas');
  const total = contagem.forte + contagem.moderada;
  if (!grupos.includes('Fisiológicas') || !outros.length || !total || contagem.fisiologicas < total) return base;
  return `${base}; atenção: todas só com sinais fisiológicos, que também ocorrem em outros problemas, e nenhuma com as características dos grupos ${outros.join(', ')}`;
}

// Pacote da primeira etapa: candidatos com definição e correspondências numeradas entre achados e características.
async function montarPacoteDiagnosticos(candidatos, ext, consultas, vetorCaso, vetNegados) {
  const blocos = [];
  const dados = [];
  const coberturas = [];
  const evidencias = new Map();
  const forca = (sim) => (sim >= FORTE ? 'forte' : sim >= MODERADA ? 'moderada' : 'fraca');
  for (let n = 0; n < candidatos.length; n++) {
    const d = candidatos[n];
    const def = (await pool.query('SELECT definicao FROM diagnosticos WHERE id = $1', [d.id])).rows[0];
    dados.push({ id: d.id, codigo: d.codigo, titulo: d.titulo, categoria: d.categoria, sinais: d.sinais });

    const ehRisco = d.categoria === 'Potencial para deteriorar';
    const tabelaEv = ehRisco ? 'nanda_fatores_risco' : 'nanda_caracteristicas_definidoras';
    const rotuloEv = ehRisco ? 'fator de risco' : 'característica definidora';
    const caracs = await maisProximos(tabelaEv, d.id, vetorCaso, 6);
    const fatores = ehRisco ? [] : await maisProximos('nanda_fatores_relacionados', d.id, vetorCaso, 4);
    const negadas = ext.negados.length ? await caracteristicasNegadas(d.id, tabelaEv, ext.negados, vetNegados) : [];
    const grupos = (await pool.query(
      `SELECT DISTINCT subcategoria FROM ${tabelaEv} WHERE diagnostico_id = $1 AND subcategoria IS NOT NULL`, [d.id])).rows.map((r) => r.subcategoria);
    const pares = [];
    const contagem = { forte: 0, moderada: 0, fisiologicas: 0 };
    for (let i = 0; i < consultas.length; i++) {
      const rows = await correspondencias(d.id, tabelaEv, consultas[i]);
      rows.forEach((r, k) => {
        if (k > 0 && r.sim < MODERADA) return;
        const f = forca(r.sim);
        if (k === 0 && f !== 'fraca') {
          contagem[f]++;
          if (r.subcategoria === 'Fisiológicas') contagem.fisiologicas++;
        }
        const idEv = `E${evidencias.size + 1}`;
        const termo = consultas[i].termo && normalizar(consultas[i].termo) !== normalizar(ext.achados[i]) ? ` [${consultas[i].termo}]` : '';
        evidencias.set(idEv, { candidato: d.codigo, achado: ext.achados[i], descricao: r.descricao, rotulo: rotuloEv, forca: f, metodo: r.metodo });
        pares.push(`${idEv}: "${ext.achados[i]}"${termo} ~ ${rotuloEv} "${r.descricao}" (${f})`);
      });
    }
    coberturas.push({
      codigo: d.codigo, forte: contagem.forte, moderada: contagem.moderada,
      soFisiologicas: textoCobertura(contagem, 1, grupos, ehRisco).includes('só com sinais fisiológicos'),
    });
    const faixa = d.idade_min || d.idade_max ? `   Faixa etária do diagnóstico: ${d.idade_min || '—'} a ${d.idade_max || '—'}\n` : '';
    const condicao = d.condicaoAssociada ? `   Condição associada dele parecida com uma condição do caso: "${d.condicaoAssociada}"\n` : '';
    blocos.push(
      `${n + 1}) ${d.codigo} — ${d.titulo} [${d.categoria}]\n` +
      `   Definição: ${def ? def.definicao : ''}\n` + faixa + condicao +
      `   ${textoCobertura(contagem, ext.achados.length, grupos, ehRisco)}\n` +
      `   Correspondências (IDs para "evidencias"): ${pares.join('; ') || 'sem dados'}\n` +
      (negadas.length ? `   ${ehRisco ? 'Fatores de risco' : 'Características'} deste diagnóstico que o caso NEGA (não contam como evidência): ${negadas.join('; ')}\n` : '') +
      (caracs.length ? `   ${ehRisco ? 'Outros fatores de risco' : 'Outras características definidoras'} deste diagnóstico, só para referência (NÃO significa que o paciente as tenha): ${caracs.join('; ')}\n` : '') +
      (fatores.length ? `   Fatores relacionados mais próximos do caso (podem não corresponder): ${fatores.join('; ')}` : '')
    );
  }
  return { texto: blocos.join('\n\n'), dados, evidencias, coberturas };
}

// Linhas comuns às duas etapas: achados, negados, condições e idade.
function cabecalhoDoCaso(caso, ext) {
  return `CASO:\n${caso}\n\nACHADOS EXTRAÍDOS: ${ext.achados.join('; ')}\n` +
    (ext.negados.length ? `ACHADOS NEGADOS (o paciente NÃO apresenta): ${ext.negados.join('; ')}\n` : '') +
    `CONDIÇÕES MÉDICAS CITADAS: ${ext.condicoes.join('; ') || 'nenhuma'}\n` +
    `IDADE INFORMADA: ${ext.idadeAnos > 0 ? ext.idadeAnos + ' anos' : 'não informada'}\n` +
    (ext.siglas && ext.siglas.length ? `SIGLAS: ${ext.siglas.map((s) => `${s.sigla} = ${s.significado}`).join('; ')}\n` : '');
}

// Primeira etapa: o modelo decide prioritário, aplicáveis e descartados, marcando as evidências de cada um.
async function decidirDiagnosticos(caso, ext, pacote, signal, exemplos = '', { foco = 'completo', opcoes } = {}) {
  const codigosDiag = pacote.dados.map((d) => d.codigo);
  const ids = [...pacote.evidencias.keys()];
  const pedido = foco === 'risco' ? 'PEDIDO DO ALUNO: diagnósticos de risco; avalie com atenção os candidatos de risco.\n' : '';
  return gerarJson({
    sistema: SISTEMA_DIAGNOSTICOS, signal, opcoes, pensar: config.ia.pensar,
    usuario: `${cabecalhoDoCaso(caso, ext)}${pedido}\nDADOS DO BANCO:\n${pacote.texto}${exemplos ? `\n\n${exemplos}` : ''}`,
    esquema: {
      type: 'object',
      properties: {
        problema_central: { type: 'string' },
        avaliacao: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              codigo: { type: 'string', enum: codigosDiag }, decisao: { type: 'string', enum: ['aplicavel', 'descartado'] },
              evidencias: { type: 'array', items: ids.length ? { type: 'string', enum: ids } : { type: 'string' } }, motivo: { type: 'string' },
            },
            required: ['codigo', 'decisao', 'evidencias', 'motivo'],
          },
        },
        prioritario: { type: 'string', enum: codigosDiag },
        justificativa: { type: 'string' },
        avaliar: { type: 'array', items: { type: 'string' } },
      },
      required: ['problema_central', 'avaliacao', 'prioritario', 'justificativa', 'avaliar'],
    },
  });
}

// Com IA_VOTOS maior que 1, decide várias vezes com sementes diferentes e fica com o prioritário da maioria.
async function decidirComVotos(caso, ext, pacote, signal, exemplos, foco) {
  const n = config.ia.votos;
  if (n <= 1) return decidirDiagnosticos(caso, ext, pacote, signal, exemplos, { foco });
  const decisoes = [];
  for (let i = 0; i < n; i++) {
    const opcoes = i === 0 ? undefined : { temperature: 0.6, seed: 42 + i };
    decisoes.push(await decidirDiagnosticos(caso, ext, pacote, signal, exemplos, { foco, opcoes }));
  }
  const validas = decisoes.filter((d) => d && d.prioritario);
  if (!validas.length) return null;
  const votos = {};
  validas.forEach((d) => { votos[d.prioritario] = (votos[d.prioritario] || 0) + 1; });
  const vencedor = Object.keys(votos).reduce((a, b) => (votos[b] > votos[a] ? b : a), validas[0].prioritario);
  return { ...validas.find((d) => d.prioritario === vencedor), votos };
}

const lista = (itens) => itens.map((x) => `${x.codigo} — ${x.titulo}`).join('; ');

// Pacote da segunda etapa: NOC e NIC dos diagnósticos escolhidos e dos planos das condições clínicas do caso.
async function montarPacoteIntervencoes(selecionados, condicoes, vetorCaso, ignorarOrigens) {
  const links = new Map();
  const blocos = [];
  for (const [n, d] of selecionados.entries()) {
    const l = await ligacoesDoDiagnostico(d.id, vetorCaso, { ignorarOrigens });
    links.set(d.codigo, l);
    const principais = l.nic.filter((x) => x.papel === 'principal');
    const sugeridas = l.nic.filter((x) => x.papel === 'sugerida');
    const fatores = l.nic.filter((x) => x.papel === 'fator relacionado');
    const complementares = l.nic.filter((x) => x.papel === 'complementar' || x.origem === 'caso validado');
    const nocsLivro = l.noc.filter((x) => x.origem !== 'caso validado');
    const nocsCompl = l.noc.filter((x) => x.origem === 'caso validado');
    const comNoc = (x) => `${x.codigo} — ${x.titulo}${x.principalPara && x.principalPara.length ? ` (principal para o NOC ${x.principalPara.join(', ')})` : ''}`;
    blocos.push([
      `${n === 0 ? 'DIAGNÓSTICO PRIORITÁRIO' : 'OUTRO DIAGNÓSTICO APLICÁVEL'} ${d.codigo} — ${d.titulo}`,
      `   NOC ligados: ${lista(nocsLivro) || 'nenhum'}`,
      nocsCompl.length ? `   NOC complementares (só se o caso tiver a condição clínica correspondente): ${lista(nocsCompl)}` : '',
      `   NIC principais: ${principais.map(comNoc).join('; ') || 'nenhuma'}`,
      sugeridas.length ? `   NIC sugeridas mais próximas do caso: ${sugeridas.map(comNoc).join('; ')}` : '',
      fatores.length ? `   NIC para fatores relacionados (só se o caso tiver o fator): ${lista(fatores)}` : '',
      complementares.length ? `   NIC complementares (só se o caso tiver a condição clínica correspondente): ${lista(complementares)}` : '',
    ].filter(Boolean).join('\n'));
  }
  const planos = [];
  for (const c of condicoes) {
    const nocs = await ligacoesDaCondicao(c.id, vetorCaso);
    if (!nocs.length) continue;
    planos.push({ nome: c.nome, referencia: c.referencia, nocs });
    blocos.push([
      `CONDIÇÃO CLÍNICA DO CASO: ${c.nome} (plano de cuidado do livro de ligações; use só o que combina com os achados)`,
      ...nocs.map((n) => `   NOC ${n.codigo} — ${n.titulo}: principais ${lista(n.principais) || '—'}${n.sugeridas.length ? `; sugeridas ${lista(n.sugeridas.slice(0, 6))}` : ''}`),
    ].join('\n'));
  }
  const codNoc = new Set();
  const codNic = new Set();
  for (const l of links.values()) {
    l.noc.forEach((x) => codNoc.add(x.codigo));
    l.nic.forEach((x) => codNic.add(x.codigo));
  }
  for (const p of planos) {
    for (const n of p.nocs) {
      codNoc.add(n.codigo);
      [...n.principais, ...n.sugeridas.slice(0, 6)].forEach((x) => codNic.add(x.codigo));
    }
  }
  return { texto: blocos.join('\n\n'), links, planos, codNoc: [...codNoc], codNic: [...codNic] };
}

// Segunda etapa: o modelo escolhe NOC e NIC só entre as ligações dos diagnósticos escolhidos.
async function escolherIntervencoes(caso, ext, diagnosticos, pacote, signal, exemplos = '') {
  if (!pacote.codNoc.length && !pacote.codNic.length) return null;
  const item = (cods) => ({
    type: 'array',
    items: { type: 'object', properties: { codigo: cods.length ? { type: 'string', enum: cods } : { type: 'string' }, motivo: { type: 'string' } }, required: ['codigo', 'motivo'] },
  });
  return gerarJson({
    sistema: SISTEMA_INTERVENCOES, signal, pensar: config.ia.pensar,
    usuario: `${cabecalhoDoCaso(caso, ext)}DIAGNÓSTICOS ESCOLHIDOS: ${diagnosticos}\n\nLIGAÇÕES DO BANCO:\n${pacote.texto}${exemplos ? `\n\n${exemplos}` : ''}`,
    esquema: { type: 'object', properties: { noc: item(pacote.codNoc), nic: item(pacote.codNic) }, required: ['noc', 'nic'] },
  });
}

// Inclui entre os candidatos os diagnósticos de casos validados muito parecidos que a busca não trouxe.
async function incluirDosExemplos(candidatos, exemplos, idadeAnos) {
  const faltando = diagnosticosParaIncluir(exemplos).filter((c) => !candidatos.some((d) => d.codigo === c));
  if (!faltando.length) return candidatos;
  const { rows } = await pool.query(`SELECT ${META} FROM diagnosticos d WHERE d.codigo = ANY($1)`, [faltando]);
  return [...candidatos, ...rows.filter((d) => fatorIdade(d, idadeAnos) > 0).map((d) => ({ ...d, sinais: { exemplo: 1 } }))];
}

const PEDIR_DADOS = 'Para sugerir diagnósticos de enfermagem com segurança, preciso dos dados clínicos do paciente. Descreva o que ele apresenta, por exemplo:\n' +
  '- sinais e sintomas (o que o paciente relata e o que você observa);\n- sinais vitais e resultados de exames;\n- doenças de base, idade e situação (internado, pós-operatório, em casa).\n\n' +
  'Se a ideia for só entender um diagnóstico, uma NIC ou um NOC, pergunte pelo nome ou pelo código.';

// Vetoriza achados, termos, condições e negados numa chamada só e devolve cada grupo separado.
async function vetorizar(ext, signal) {
  const termosExtras = ext.termos.map((t, i) => (t && normalizar(t) !== normalizar(ext.achados[i]) ? t : null));
  const textos = [`Paciente com: ${ext.achados.join('; ')}.`, ...ext.achados, ...ext.condicoes, ...ext.negados, ...termosExtras.filter(Boolean)];
  const vetores = await embeddings(textos, signal);
  let k = 1;
  const tomar = (n) => { const parte = vetores.slice(k, k + n); k += n; return parte; };
  const vetAchados = tomar(ext.achados.length);
  const vetCondicoes = tomar(ext.condicoes.length);
  const vetNegados = tomar(ext.negados.length);
  const vetTermos = termosExtras.map((t) => (t ? vetores[k++] : null));
  return { vetorCaso: vetores[0], vetAchados, vetCondicoes, vetNegados, vetTermos };
}

// Analisa um caso clínico de ponta a ponta e devolve o texto da resposta e os dados usados.
async function analisarCaso(caso, { aoEtapa = () => {}, signal, usarExemplos = true, excluirExemplos = [], ignorarOrigens = [], foco = 'completo' } = {}) {
  aoEtapa('Lendo o caso');
  const ext = await extrair(caso, signal);
  const basicos = { achados: ext.achados, termos: ext.termos, negados: ext.negados, condicoes: ext.condicoes, idadeAnos: ext.idadeAnos, siglas: ext.siglas };
  if (!ext.achados.length) return { texto: PEDIR_DADOS, dados: { tipo: 'pedido_dados', ...basicos } };

  aoEtapa('Buscando na NANDA‑I');
  const { vetorCaso, vetAchados, vetCondicoes, vetNegados, vetTermos } = await vetorizar(ext, signal);
  const consultas = montarConsultas(ext, vetAchados, vetTermos);
  const ranqueados = await ranquear(ext, consultas, vetorCaso, vetCondicoes, signal, foco);
  const parecidos = usarExemplos ? await buscarExemplos(vetAchados, vetorCaso, excluirExemplos) : [];
  const exemplos = exemplosCompativeis(parecidos, ranqueados);
  const candidatos = await incluirDosExemplos(ranqueados, exemplos, ext.idadeAnos);
  if (!candidatos.length) {
    return {
      texto: 'Não encontrei na base diagnósticos de enfermagem que correspondam aos achados descritos. Tente descrever melhor os sinais, sintomas e resultados de exames do paciente.',
      dados: { tipo: 'analise', ...basicos, candidatos: [] },
    };
  }

  aoEtapa('Comparando os candidatos');
  const textoEx = await textoExemplos(exemplos);
  const pacote = await montarPacoteDiagnosticos(candidatos, ext, consultas, vetorCaso, vetNegados);
  const decisao = await decidirComVotos(caso, ext, pacote, signal, textoEx, foco);
  if (!decisao || !decisao.prioritario) throw new ErroIA('A IA não conseguiu concluir a análise. Tente de novo.');

  aoEtapa('Escolhendo NOC e NIC');
  const { prior, avaliacao } = conferirDecisao(decisao, pacote.dados, pacote.evidencias);
  const selecionados = [prior, ...avaliacao.filter((a) => a.decisao === 'aplicavel' && a.codigo !== prior.codigo).map((a) => pacote.dados.find((d) => d.codigo === a.codigo))];
  const condicoes = await condicoesDoCaso(caso);
  const pacoteInt = await montarPacoteIntervencoes(selecionados, condicoes, vetorCaso, ignorarOrigens);
  const escolha = await escolherIntervencoes(caso, ext, selecionados.map((d) => `${d.codigo} — ${d.titulo}`).join('; '), pacoteInt, signal, textoEx);

  aoEtapa('Montando a resposta');
  const anteriores = await titulosAnteriores(prior.id);
  const poucosDados = ext.achados.length <= POUCOS_ACHADOS;
  const { texto, estrutura, avisos } = montarResposta(decisao, escolha, {
    candidatos: pacote.dados, evidencias: pacote.evidencias, links: pacoteInt.links, condicoes: pacoteInt.planos, anteriores,
    foco, poucosDados, negados: ext.negados,
  });
  return {
    texto,
    dados: {
      tipo: 'analise',
      ...basicos,
      foco,
      poucosDados,
      problemaCentral: estrutura.problemaCentral,
      candidatos: pacote.dados.map((d) => ({ codigo: d.codigo, titulo: d.titulo, categoria: d.categoria, sinais: d.sinais })),
      coberturas: pacote.coberturas,
      exemplos: exemplos.map((e) => ({ codigo: e.codigo_externo, titulo: e.titulo, similaridade: Number(Number(e.sim).toFixed(3)), metodo: e.metodo })),
      votos: decisao.votos || null,
      estrutura,
      avisos,
      oferecidos: { noc: pacoteInt.codNoc, nic: pacoteInt.codNic },
      pacote: `${pacote.texto}\n\n${pacoteInt.texto}`,
    },
    ids: {
      diagnosticos: pacote.dados.filter((d) => [estrutura.prioritario, ...estrutura.aplicaveis].some((x) => x.codigo === d.codigo)).map((d) => d.id),
    },
  };
}

module.exports = { analisarCaso, extrair };
