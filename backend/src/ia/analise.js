const pool = require('../db');
const { gerarJson, embeddings, ErroIA } = require('./ollama');
const { fatorIdade, pesoCategoria, rrf } = require('./ranking');
const { montarResposta, conferirDecisao } = require('./resposta');
const { buscarExemplos, diagnosticosParaIncluir, textoExemplos } = require('./exemplos');
const { ligacoesDoDiagnostico, condicoesDoCaso, ligacoesDaCondicao, titulosAnteriores } = require('./ligacoes');

const LIMIAR = Number(process.env.LIMIAR_COBERTURA || 0.72);
const LIMIAR_HIPOTESE = 0.5;
const LIMIAR_CONDICAO = Number(process.env.LIMIAR_CONDICAO_ASSOCIADA || 0.75);
const PESO_CONDICAO = Number(process.env.PESO_CONDICAO_ASSOCIADA || 0.5);
const MAX_CANDIDATOS = Number(process.env.MAX_CANDIDATOS || 6);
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
`;

const SISTEMA_DIAGNOSTICOS = REGRAS +
  `9. Responda SOMENTE em JSON no esquema pedido, em português do Brasil e de forma objetiva, preenchendo os campos na ordem abaixo.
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
  'Você analisa textos de casos de enfermagem e responde somente em JSON com quatro campos.\n' +
  '"achados": cada sinal, sintoma, resultado de exame ou condição citada, como frase curta em português com terminologia clínica (ex.: "derrame pleural", "dispneia", "febre"). Para exames, mantenha o exame junto com o resultado (ex.: "gasometria arterial alterada com acidose metabólica"). Inclua também os achados citados como dados novos ou em perguntas hipotéticas sobre o mesmo paciente (ex.: "e se ele também estiver com tosse ineficaz?" vira o achado "tosse ineficaz"). Não inclua nome, idade, sexo ou outros dados de identificação como achados (a idade vai no campo próprio). Não invente nada que não esteja no texto e ignore o pedido de diagnóstico em si.\n' +
  '"condicoes": diagnósticos médicos, doenças de base, suspeitas médicas e situações clínicas citadas no texto (ex.: "DPOC", "asma", "insuficiência cardíaca", "diabetes tipo 1", "suspeita de infarto agudo do miocárdio", "pós-operatório"), como frases curtas; lista vazia se não houver. Podem repetir itens de "achados".\n' +
  '"idade_anos": idade do paciente em anos (pode ser fracionada, ex.: 0.01 para 3 dias de vida). Use -1 se o texto não informar a idade. Não suponha.\n' +
  '"hipoteses": até 5 nomes de diagnósticos de ENFERMAGEM da NANDA-I que poderiam se aplicar, no nome oficial em português do Brasil (ex.: "Troca de gases prejudicada"). São só hipóteses para busca e podem estar erradas.';

const limpar = (lista) => (Array.isArray(lista) ? lista.map((s) => String(s).trim()).filter(Boolean) : []);

// Extrai do texto os achados clínicos, as condições médicas, a idade e hipóteses de diagnóstico.
async function extrair(texto, signal) {
  const j = await gerarJson({
    sistema: SISTEMA_EXTRACAO, usuario: texto, signal,
    esquema: {
      type: 'object',
      properties: {
        achados: { type: 'array', items: { type: 'string' } }, condicoes: { type: 'array', items: { type: 'string' } },
        idade_anos: { type: 'number' }, hipoteses: { type: 'array', items: { type: 'string' } },
      },
      required: ['achados', 'condicoes', 'idade_anos', 'hipoteses'],
    },
  });
  const achados = j ? limpar(j.achados) : [];
  if (achados.length) {
    return {
      achados: achados.slice(0, 15), condicoes: limpar(j.condicoes).slice(0, 6),
      idadeAnos: typeof j.idade_anos === 'number' ? j.idade_anos : -1, hipoteses: limpar(j.hipoteses).slice(0, 5),
    };
  }
  return { achados: texto.split(/[,.;?]/).map((s) => s.trim()).filter((s) => s.length > 2).slice(0, 15), condicoes: [], idadeAnos: -1, hipoteses: [] };
}

// Sinal 1: quanto os achados se parecem com as características e fatores de cada diagnóstico.
async function sinalCobertura(achados, vetores, meta) {
  const soma = new Map();
  for (let i = 0; i < achados.length; i++) {
    const melhorPorDiag = new Map();
    for (const fonte of FONTES) {
      const { rows } = await pool.query(
        `SELECT ${META}, 1 - (x.embedding <=> $1::vector) AS sim
         FROM ${fonte.tabela} x JOIN diagnosticos d ON d.id = x.diagnostico_id
         WHERE x.embedding IS NOT NULL ORDER BY x.embedding <=> $1::vector LIMIT 60`,
        [vetores[i]]
      );
      for (const r of rows) {
        if (r.sim < LIMIAR) continue;
        meta.set(r.id, r);
        const pont = r.sim * fonte.peso;
        if (!melhorPorDiag.has(r.id) || pont > melhorPorDiag.get(r.id)) melhorPorDiag.set(r.id, pont);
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
async function ranquear(ext, vetAchados, vetorCaso, vetCondicoes, signal) {
  const meta = new Map();
  const evidCondicao = new Map();
  const listas = {
    cobertura: await sinalCobertura(ext.achados, vetAchados, meta),
    caso: await sinalCaso(vetorCaso, meta),
    hipoteses: await sinalHipoteses(ext.hipoteses, meta, signal),
    condicoes: await sinalCondicoes(vetCondicoes, meta, evidCondicao),
  };
  const nomes = Object.keys(listas);
  const pontos = rrf(nomes.map((n) => listas[n]), 10, nomes.map((n) => (n === 'condicoes' ? PESO_CONDICAO : 1)));
  const lista = [...pontos.entries()].map(([id, p]) => {
    const m = meta.get(id);
    const sinais = Object.fromEntries(nomes.filter((n) => listas[n].includes(id)).map((n) => [n, listas[n].indexOf(id) + 1]));
    return { ...m, nota: p * pesoCategoria(m.categoria) * fatorIdade(m, ext.idadeAnos), sinais, condicaoAssociada: evidCondicao.get(id) || null };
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

// Texto da cobertura automática, com aviso quando só sinais fisiológicos correspondem a um diagnóstico que tem grupos emocionais ou comportamentais.
function textoCobertura(contagem, totalAchados, grupos, ehRisco) {
  const base = `Cobertura automática${ehRisco ? ' pelos fatores de risco' : ''}: ${contagem.forte} achado(s) com correspondência forte e ${contagem.moderada} moderada(s), de ${totalAchados}`;
  const outros = grupos.filter((g) => g !== 'Fisiológicas');
  const total = contagem.forte + contagem.moderada;
  if (!grupos.includes('Fisiológicas') || !outros.length || !total || contagem.fisiologicas < total) return base;
  return `${base}; atenção: todas só com sinais fisiológicos, que também ocorrem em outros problemas, e nenhuma com as características dos grupos ${outros.join(', ')}`;
}

// Pacote da primeira etapa: candidatos com definição e correspondências numeradas entre achados e características.
async function montarPacoteDiagnosticos(candidatos, ext, vetAchados, vetorCaso) {
  const blocos = [];
  const dados = [];
  const evidencias = new Map();
  const forca = (sim) => (sim >= 0.8 ? 'forte' : sim >= 0.65 ? 'moderada' : 'fraca');
  for (let n = 0; n < candidatos.length; n++) {
    const d = candidatos[n];
    const def = (await pool.query('SELECT definicao FROM diagnosticos WHERE id = $1', [d.id])).rows[0];
    dados.push({ id: d.id, codigo: d.codigo, titulo: d.titulo, categoria: d.categoria, sinais: d.sinais });

    const ehRisco = d.categoria === 'Potencial para deteriorar';
    const tabelaEv = ehRisco ? 'nanda_fatores_risco' : 'nanda_caracteristicas_definidoras';
    const rotuloEv = ehRisco ? 'fator de risco' : 'característica definidora';
    const caracs = await maisProximos(tabelaEv, d.id, vetorCaso, 6);
    const fatores = ehRisco ? [] : await maisProximos('nanda_fatores_relacionados', d.id, vetorCaso, 4);
    const grupos = (await pool.query(
      `SELECT DISTINCT subcategoria FROM ${tabelaEv} WHERE diagnostico_id = $1 AND subcategoria IS NOT NULL`, [d.id])).rows.map((r) => r.subcategoria);
    const pares = [];
    const contagem = { forte: 0, moderada: 0, fisiologicas: 0 };
    for (let i = 0; i < ext.achados.length; i++) {
      const { rows } = await pool.query(
        `SELECT descricao, subcategoria, sim FROM (
           SELECT DISTINCT ON (descricao) descricao, subcategoria, 1 - (embedding <=> $2::vector) AS sim
           FROM ${tabelaEv} WHERE diagnostico_id = $1 AND embedding IS NOT NULL ORDER BY descricao, sim DESC) x
         ORDER BY sim DESC LIMIT 2`,
        [d.id, vetAchados[i]]
      );
      rows.forEach((r, k) => {
        if (k > 0 && r.sim < 0.65) return;
        if (k > 1) return;
        const f = forca(r.sim);
        if (k === 0 && f !== 'fraca') {
          contagem[f]++;
          if (r.subcategoria === 'Fisiológicas') contagem.fisiologicas++;
        }
        const idEv = `E${evidencias.size + 1}`;
        evidencias.set(idEv, { candidato: d.codigo, achado: ext.achados[i], descricao: r.descricao, rotulo: rotuloEv, forca: f });
        pares.push(`${idEv}: "${ext.achados[i]}" ~ ${rotuloEv} "${r.descricao}" (${f})`);
      });
    }
    const faixa = d.idade_min || d.idade_max ? `   Faixa etária do diagnóstico: ${d.idade_min || '—'} a ${d.idade_max || '—'}\n` : '';
    const condicao = d.condicaoAssociada ? `   Condição associada dele parecida com uma condição do caso: "${d.condicaoAssociada}"\n` : '';
    blocos.push(
      `${n + 1}) ${d.codigo} — ${d.titulo} [${d.categoria}]\n` +
      `   Definição: ${def ? def.definicao : ''}\n` + faixa + condicao +
      `   ${textoCobertura(contagem, ext.achados.length, grupos, ehRisco)}\n` +
      `   Correspondências (IDs para "evidencias"): ${pares.join('; ') || 'sem dados'}\n` +
      (caracs.length ? `   ${ehRisco ? 'Outros fatores de risco' : 'Outras características definidoras'} deste diagnóstico, só para referência (NÃO significa que o paciente as tenha): ${caracs.join('; ')}\n` : '') +
      (fatores.length ? `   Fatores relacionados mais próximos do caso (podem não corresponder): ${fatores.join('; ')}` : '')
    );
  }
  return { texto: blocos.join('\n\n'), dados, evidencias };
}

// Primeira etapa: o modelo decide prioritário, aplicáveis e descartados, marcando as evidências de cada um.
async function decidirDiagnosticos(caso, ext, pacote, signal, exemplos = '') {
  const codigosDiag = pacote.dados.map((d) => d.codigo);
  const ids = [...pacote.evidencias.keys()];
  return gerarJson({
    sistema: SISTEMA_DIAGNOSTICOS, signal,
    usuario: `CASO:\n${caso}\n\nACHADOS EXTRAÍDOS: ${ext.achados.join('; ')}\n` +
      `CONDIÇÕES MÉDICAS CITADAS: ${ext.condicoes.join('; ') || 'nenhuma'}\n` +
      `IDADE INFORMADA: ${ext.idadeAnos > 0 ? ext.idadeAnos + ' anos' : 'não informada'}\n\nDADOS DO BANCO:\n${pacote.texto}${exemplos ? `\n\n${exemplos}` : ''}`,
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
    sistema: SISTEMA_INTERVENCOES, signal,
    usuario: `CASO:\n${caso}\n\nACHADOS EXTRAÍDOS: ${ext.achados.join('; ')}\nCONDIÇÕES MÉDICAS CITADAS: ${ext.condicoes.join('; ') || 'nenhuma'}\n` +
      `DIAGNÓSTICOS ESCOLHIDOS: ${diagnosticos}\n\nLIGAÇÕES DO BANCO:\n${pacote.texto}${exemplos ? `\n\n${exemplos}` : ''}`,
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

// Analisa um caso clínico de ponta a ponta e devolve o texto da resposta e os dados usados.
async function analisarCaso(caso, { aoEtapa = () => {}, signal, usarExemplos = true, excluirExemplos = [], ignorarOrigens = [] } = {}) {
  aoEtapa('Lendo o caso');
  const ext = await extrair(caso, signal);

  aoEtapa('Buscando na NANDA‑I');
  const vetores = await embeddings([`Paciente com: ${ext.achados.join('; ')}.`, ...ext.achados, ...ext.condicoes], signal);
  const vetorCaso = vetores[0];
  const vetAchados = vetores.slice(1, 1 + ext.achados.length);
  const vetCondicoes = vetores.slice(1 + ext.achados.length);
  const exemplos = usarExemplos ? await buscarExemplos(vetorCaso, excluirExemplos) : [];
  const candidatos = await incluirDosExemplos(await ranquear(ext, vetAchados, vetorCaso, vetCondicoes, signal), exemplos, ext.idadeAnos);
  if (!candidatos.length) {
    return {
      texto: 'Não encontrei na base diagnósticos de enfermagem que correspondam aos achados descritos. Tente descrever melhor os sinais, sintomas e resultados de exames do paciente.',
      dados: { tipo: 'analise', achados: ext.achados, condicoes: ext.condicoes, idadeAnos: ext.idadeAnos, candidatos: [] },
    };
  }

  aoEtapa('Comparando os candidatos');
  const textoEx = await textoExemplos(exemplos);
  const pacote = await montarPacoteDiagnosticos(candidatos, ext, vetAchados, vetorCaso);
  const decisao = await decidirDiagnosticos(caso, ext, pacote, signal, textoEx);
  if (!decisao || !decisao.prioritario) throw new ErroIA('A IA não conseguiu concluir a análise. Tente de novo.');

  aoEtapa('Escolhendo NOC e NIC');
  const { prior, avaliacao } = conferirDecisao(decisao, pacote.dados, pacote.evidencias);
  const selecionados = [prior, ...avaliacao.filter((a) => a.decisao === 'aplicavel' && a.codigo !== prior.codigo).map((a) => pacote.dados.find((d) => d.codigo === a.codigo))];
  const condicoes = await condicoesDoCaso(caso);
  const pacoteInt = await montarPacoteIntervencoes(selecionados, condicoes, vetorCaso, ignorarOrigens);
  const escolha = await escolherIntervencoes(caso, ext, selecionados.map((d) => `${d.codigo} — ${d.titulo}`).join('; '), pacoteInt, signal, textoEx);

  aoEtapa('Montando a resposta');
  const anteriores = await titulosAnteriores(prior.id);
  const { texto, estrutura, avisos } = montarResposta(decisao, escolha, {
    candidatos: pacote.dados, evidencias: pacote.evidencias, links: pacoteInt.links, condicoes: pacoteInt.planos, anteriores,
  });
  return {
    texto,
    dados: {
      tipo: 'analise',
      achados: ext.achados,
      condicoes: ext.condicoes,
      idadeAnos: ext.idadeAnos,
      problemaCentral: estrutura.problemaCentral,
      candidatos: pacote.dados.map((d) => ({ codigo: d.codigo, titulo: d.titulo, categoria: d.categoria, sinais: d.sinais })),
      exemplos: exemplos.map((e) => ({ codigo: e.codigo_externo, titulo: e.titulo, similaridade: Number(e.sim.toFixed(3)) })),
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
