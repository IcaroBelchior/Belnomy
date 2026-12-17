const pool = require('../db');
const config = require('../config');
const { gerarJson, gerarTexto, embeddings } = require('./ollama');
const { ligacoesDoDiagnostico, rotuloOrigem } = require('./ligacoes');
const { catalogo, encontrarTitulos, itensPorCodigos, conferirCitacoes } = require('./catalogo');

const LIMITE_CONTEXTO = Number(process.env.LIMITE_CONTEXTO || (config.ia.contexto >= 16384 ? 16000 : 9000));
const LIMITE_RESUMO = 5000;
const LIMITE_HISTORICO = 6000;
const CORRIGIR_CODIGOS = process.env.CORRIGIR_CODIGOS !== '0';

const SISTEMA_CONVERSA = `Você é o Belnomy, um tutor de enfermagem que ajuda estudantes a entender a NANDA-I 2024-2026, a NIC e a NOC.
REGRAS:
1. Para códigos, títulos, definições, características, fatores, atividades, indicadores e ligações entre diagnósticos, NOC e NIC, use SOMENTE os "DADOS DO BANCO". Nunca invente códigos nem ligações. Se algo não estiver nos dados, diga que não consta na base do Belnomy.
2. Explique de forma completa e didática, para o estudante entender o raciocínio e não ficar com dúvida: diga o que é, por que se aplica ao caso e como se liga aos outros itens. Você pode usar raciocínio clínico geral de enfermagem para ajudar a entender; quando fizer isso, deixe claro que é explicação geral e só afirme o que for consenso, sem inventar mecanismos nem dados das classificações. Não afirme que um achado do caso causou outro (por exemplo, que a dispneia causou a acidose) se isso não estiver nos dados.
3. Diagnóstico médico não é diagnóstico de enfermagem. Não prescreva medicamentos nem procedimentos médicos.
4. Responda em português do Brasil, como um professor paciente conversando com um aluno. Organize respostas longas com subtítulos curtos em negrito e listas, para facilitar a leitura. Comece pela resposta direta e depois aprofunde. Não repita a pergunta. Nunca use frases vagas como "dependendo da versão"; se não tiver certeza, diga que não consta na base.
5. Se houver "ANÁLISE FEITA NESTA CONVERSA", é o resumo do caso que você já analisou: para perguntas sobre ela, use os achados, as evidências e os motivos registrados ali. Se o estudante perguntar por que um candidato foi descartado, use o motivo registrado e as características do diagnóstico. Se a pergunta parecer partir de uma premissa errada (por exemplo, perguntar por que não foi escolhido o diagnóstico que já foi o escolhido), esclareça isso em uma frase e responda o que faz sentido.
6. Ao citar um diagnóstico, NOC ou NIC, escreva "código — título" exatamente como nos dados. Ligações marcadas como (complementar) foram acrescentadas a partir de casos validados por enfermeiro(a); as marcadas como (adaptado) vêm do livro de ligações NANDA-NOC-NIC, de um diagnóstico da edição antiga que a NANDA-I 2024-2026 substituiu por este; se citar uma delas, diga isso. NIC com papel "fator relacionado" servem para tratar a causa, quando o caso tem esse fator.
7. Se a pergunta pedir atividades de uma NIC ou indicadores de um NOC e eles não estiverem nos dados, diga que ainda não estão cadastrados na base do Belnomy e não invente.
8. Se a pergunta não tiver relação com enfermagem, diga com gentileza que o Belnomy é focado em diagnósticos, resultados e intervenções de enfermagem.`;

const SISTEMA_CLASSIFICACAO = 'Classifique a mensagem de um estudante de enfermagem e responda em JSON.\n' +
  '"tipo": "caso" quando a mensagem descreve um paciente ou muda os dados do paciente já analisado (acrescenta, retira ou altera sinais, sintomas, exames, idade ou situação, inclusive em perguntas "e se..."); ' +
  '"pergunta" para dúvidas sobre conceitos, códigos, diferenças entre diagnósticos ou explicações sobre a análise já feita, sem mudar os dados do paciente; ' +
  '"conversa" para agradecimentos, cumprimentos, despedidas e comentários que não pedem informação.\n' +
  '"complementa": true quando a mensagem muda os dados do MESMO paciente de um caso já analisado na conversa.\n' +
  '"sobre_analise": true quando a pergunta se refere à análise feita nesta conversa (ao prioritário, aos diagnósticos, NOC ou NIC sugeridos, ou ao paciente do caso).\n' +
  '"foco": o que o estudante pediu: "completo" (padrão), "prioritario" (só o diagnóstico prioritário), "diagnosticos" (só os diagnósticos), "noc", "nic", "risco" (diagnósticos de risco) ou "explicacao_simples" (explicação mais simples ou mais curta).\n\n' +
  `Exemplos:
- "obrigado!" -> {"tipo":"conversa","complementa":false,"sobre_analise":false,"foco":"completo"}
- "oi, tudo bem?" -> {"tipo":"conversa","complementa":false,"sobre_analise":false,"foco":"completo"}
- "Paciente de 70 anos com febre, tosse produtiva e saturação de 88%. Qual o diagnóstico prioritário, com NOC e NIC?" -> {"tipo":"caso","complementa":false,"sobre_analise":false,"foco":"completo"}
- "Paciente com dor torácica e sudorese. Quero só as NIC." -> {"tipo":"caso","complementa":false,"sobre_analise":false,"foco":"nic"}
- (com caso analisado) "E se ele também estiver com tosse ineficaz e secreção?" -> {"tipo":"caso","complementa":true,"sobre_analise":false,"foco":"completo"}
- (com caso analisado) "E se ele não tivesse febre, mudaria?" -> {"tipo":"caso","complementa":true,"sobre_analise":false,"foco":"completo"}
- (com caso analisado) "Ele agora apresenta edema nos membros inferiores" -> {"tipo":"caso","complementa":true,"sobre_analise":false,"foco":"completo"}
- (com caso analisado) "Por que esse diagnóstico e não Padrão respiratório ineficaz?" -> {"tipo":"pergunta","complementa":false,"sobre_analise":true,"foco":"completo"}
- (com caso analisado) "E as NIC dele, como aplico?" -> {"tipo":"pergunta","complementa":false,"sobre_analise":true,"foco":"nic"}
- (com caso analisado) "Não entendi, explica de um jeito mais simples" -> {"tipo":"pergunta","complementa":false,"sobre_analise":true,"foco":"explicacao_simples"}
- "O que é a NIC 3320?" -> {"tipo":"pergunta","complementa":false,"sobre_analise":false,"foco":"completo"}
- "Qual a diferença entre Troca de gases prejudicada e Padrão respiratório ineficaz?" -> {"tipo":"pergunta","complementa":false,"sobre_analise":false,"foco":"completo"}`;

const SO_CONVERSA = /^\s*(oi+|ol[áa]|e a[íi]|bom dia|boa tarde|boa noite|obrigad[oa]s?|muito obrigad[oa]|valeu|vlw|brigad[oa]|ok(ay)?|beleza|blz|entendi|show|top|perfeito|[óo]timo|legal|massa|certo|tchau|at[ée] mais|at[ée] logo)([\s,!.?]+(mesmo|demais|muito|tudo bem|belnomy|entendi|obrigad[oa]|valeu))*[\s!.?😊🙏👍]*$/i;

const FOCOS = ['completo', 'prioritario', 'diagnosticos', 'noc', 'nic', 'risco', 'explicacao_simples'];
const SO = '(?<![\\p{L}])(s[óo]|somente|apenas)(?![\\p{L}])[^.?!]{0,30}';
const FOCO_EXPLICITO = [
  ['nic', new RegExp(`${SO}\\b(nic|interven[çc][õo]es)\\b`, 'iu')],
  ['noc', new RegExp(`${SO}\\b(noc|resultados)\\b`, 'iu')],
  ['prioritario', new RegExp(`${SO}\\bpriorit[áa]rio\\b`, 'iu')],
  ['diagnosticos', new RegExp(`${SO}\\bdiagn[óo]sticos?\\b`, 'iu')],
  ['risco', /\bdiagn[óo]sticos? de risco\b/i],
  ['explicacao_simples', /\b(mais simples|simplifica|n[ãa]o entendi|explica(r)? melhor|de forma simples|jeito simples|resumid[oa]|resume)\b/i],
];

// Foco pedido pelo aluno: as regras explícitas valem primeiro; do modelo só se aceitam "risco" e "explicacao_simples".
function focoDoPedido(mensagem, focoModelo) {
  const explicito = FOCO_EXPLICITO.find(([, re]) => re.test(mensagem));
  if (explicito) return explicito[0];
  return ['risco', 'explicacao_simples'].includes(focoModelo) ? focoModelo : 'completo';
}

// Decide se a mensagem é um caso clínico, uma pergunta ou só conversa, se muda o caso já analisado e o que o aluno pediu.
async function classificar(mensagem, temAnalise, signal) {
  if (SO_CONVERSA.test(mensagem)) return { tipo: 'conversa', complementa: false, sobreAnalise: false, foco: 'completo' };
  const j = await gerarJson({
    signal,
    sistema: SISTEMA_CLASSIFICACAO,
    usuario: `${temAnalise ? 'A conversa já tem um caso analisado.' : 'A conversa ainda não tem caso analisado.'}\n\nMENSAGEM:\n${mensagem}`,
    esquema: {
      type: 'object',
      properties: {
        tipo: { type: 'string', enum: ['caso', 'pergunta', 'conversa'] },
        complementa: { type: 'boolean' },
        sobre_analise: { type: 'boolean' },
        foco: { type: 'string', enum: FOCOS },
      },
      required: ['tipo', 'complementa', 'sobre_analise', 'foco'],
    },
    opcoes: { num_predict: 80 },
  });
  const tipo = j && ['caso', 'conversa'].includes(j.tipo) ? j.tipo : 'pergunta';
  return {
    tipo,
    complementa: tipo === 'caso' && Boolean(j && j.complementa && temAnalise),
    sobreAnalise: tipo === 'pergunta' && temAnalise && Boolean(j && j.sobre_analise),
    foco: focoDoPedido(mensagem, j && j.foco),
  };
}

const SISTEMA_ATUALIZACAO = 'Você atualiza o caso clínico de um paciente com base numa mensagem nova do estudante e responde somente em JSON.\n' +
  '"caso_atualizado": o texto do caso anterior com as mudanças da mensagem aplicadas: acrescente os dados novos, retire o que a mensagem diz que o paciente não tem mais (ou "e se não tivesse..."), e altere o que mudou (por exemplo, a idade). Mantenha todo o resto do caso anterior igual, com as mesmas palavras. Não invente dados e não responda a pergunta.\n' +
  '"mudancas": lista curta do que mudou, cada item com "tipo" ("acrescentado", "retirado" ou "alterado") e "descricao" (até 10 palavras).';

// Gera o caso atualizado a partir do caso anterior e da mensagem nova; se o modelo falhar, acrescenta a mensagem ao caso.
async function atualizarCaso(casoAnterior, mensagem, signal) {
  const reserva = { caso: `${casoAnterior}\nDados novos do mesmo paciente: ${mensagem}`, mudancas: [{ tipo: 'acrescentado', descricao: mensagem.slice(0, 120) }] };
  const j = await gerarJson({
    signal,
    sistema: SISTEMA_ATUALIZACAO,
    usuario: `CASO ANTERIOR:\n${casoAnterior}\n\nMENSAGEM NOVA:\n${mensagem}`,
    esquema: {
      type: 'object',
      properties: {
        caso_atualizado: { type: 'string' },
        mudancas: {
          type: 'array',
          items: { type: 'object', properties: { tipo: { type: 'string', enum: ['acrescentado', 'retirado', 'alterado'] }, descricao: { type: 'string' } }, required: ['tipo', 'descricao'] },
        },
      },
      required: ['caso_atualizado', 'mudancas'],
    },
  }).catch(() => null);
  const caso = j && String(j.caso_atualizado || '').trim();
  const mudancas = j && Array.isArray(j.mudancas) ? j.mudancas.filter((m) => m && m.descricao).slice(0, 6) : [];
  if (!caso || caso.length < casoAnterior.length * 0.4 || !mudancas.length || caso === casoAnterior.trim()) return reserva;
  return { caso, mudancas };
}

// Resumo compacto da análise feita na conversa, para as perguntas de continuação.
function resumoAnalise(d) {
  const e = d.estrutura;
  if (!e) return d.pacote ? String(d.pacote).slice(0, LIMITE_RESUMO) : '';
  const ev = (lista) => (lista && lista.length ? ` (evidências: ${lista.map((x) => `${x.achado} → ${x.descricao}`).join('; ')})` : '');
  const numerada = (lista) => lista.map((x, i) => `${i + 1}) ${x.codigo} — ${x.titulo}${x.motivo ? `: ${x.motivo}` : ''}`).join('; ');
  const caso = String(d.caso || '');
  const linhas = [
    caso ? `Caso analisado: ${caso.length > 1500 ? `${caso.slice(0, 1500)}…` : caso}` : '',
    `Achados extraídos: ${(d.achados || []).join('; ')}`,
    d.negados && d.negados.length ? `Achados negados: ${d.negados.join('; ')}` : '',
    d.condicoes && d.condicoes.length ? `Condições citadas: ${d.condicoes.join('; ')}` : '',
    e.problemaCentral ? `Problema central: ${e.problemaCentral}` : '',
    `Diagnóstico prioritário: ${e.prioritario.codigo} — ${e.prioritario.titulo}${ev(e.prioritario.evidencias)}`,
    e.justificativa ? `Justificativa dada: ${e.justificativa}` : '',
    `Outros diagnósticos aplicáveis: ${e.aplicaveis.length ? e.aplicaveis.map((a) => `${a.codigo} — ${a.titulo}: ${a.motivo}${ev(a.evidencias)}`).join('; ') : 'nenhum'}`,
    `Candidatos descartados: ${e.descartados.length ? e.descartados.map((a) => `${a.codigo} — ${a.titulo}: ${a.motivo}`).join('; ') : 'nenhum'}`,
    e.noc && e.noc.length ? `NOC sugeridos: ${numerada(e.noc)}` : '',
    e.nic && e.nic.length ? `NIC sugeridas: ${numerada(e.nic)}` : '',
  ].filter(Boolean).join('\n');
  return linhas.length > LIMITE_RESUMO ? `${linhas.slice(0, LIMITE_RESUMO)}…` : linhas;
}

const REFERENCIA = /\b(dele|dela|deles|delas|ele|ela|nele|nela|esse|essa|esses|essas|desse|dessa|desses|dessas|nesse|nessa|este|esta|deste|desta|isso|disso|o primeiro|a primeira|o segundo|a segunda|o terceiro|a terceira|o [úu]ltimo|a [úu]ltima|o priorit[áa]rio|os outros|as outras|o descartado|os descartados|o mesmo|a mesma)\b/i;

const SISTEMA_REFERENCIAS = 'Reescreva a pergunta do estudante para que ela possa ser entendida sozinha, trocando "ele", "dele", "esse", "a segunda" e parecidos pelo nome do item a que se referem, usando os itens já citados na conversa. ' +
  'Responda em JSON: "pergunta_completa" (a pergunta reescrita, sem responder) e "codigos" (códigos dos itens a que a pergunta se refere; lista vazia se não se referir a nenhum).';

// Itens já citados na conversa: os da última análise (com a posição de cada um) e os códigos das últimas mensagens.
async function itensDaConversa(analiseAnterior, historico) {
  const itens = [];
  const cat = await catalogo();
  const add = (tipo, codigo, papel) => {
    const x = cat.porCodigo[tipo].get(codigo);
    if (x && !itens.some((i) => i.tipo === tipo && i.codigo === codigo)) itens.push({ ...x, papel });
  };
  const e = analiseAnterior && analiseAnterior.estrutura;
  if (e) {
    add('diagnostico', e.prioritario.codigo, 'diagnóstico prioritário da análise');
    e.aplicaveis.forEach((a, i) => add('diagnostico', a.codigo, `outro diagnóstico aplicável nº ${i + 1}`));
    e.descartados.forEach((a, i) => add('diagnostico', a.codigo, `candidato descartado nº ${i + 1}`));
    (e.noc || []).forEach((x, i) => add('noc', x.codigo, `NOC sugerido nº ${i + 1}`));
    (e.nic || []).forEach((x, i) => add('nic', x.codigo, `NIC sugerida nº ${i + 1}`));
  }
  for (const m of historico.slice(-4)) {
    for (const x of await itensPorCodigos(m.conteudo)) add(x.tipo, x.codigo, m.papel === 'ia' ? 'citado numa resposta recente' : 'citado pelo estudante');
  }
  return itens;
}

// Troca "ele", "dele", "a segunda" pelo item a que se referem, usando o que já foi citado na conversa.
async function resolverReferencias({ pergunta, analiseAnterior, historico, signal }) {
  if (!REFERENCIA.test(pergunta)) return { perguntaBusca: pergunta, itens: [] };
  const itens = await itensDaConversa(analiseAnterior, historico);
  if (!itens.length) return { perguntaBusca: pergunta, itens: [] };
  const codigos = [...new Set(itens.map((x) => x.codigo))];
  const ultimaIa = [...historico].reverse().find((m) => m.papel === 'ia');
  const j = await gerarJson({
    signal,
    sistema: SISTEMA_REFERENCIAS,
    usuario: `ITENS JÁ CITADOS NA CONVERSA:\n${itens.map((x) => `${x.codigo} — ${x.titulo} (${x.papel})`).join('\n')}\n\n` +
      (ultimaIa ? `ÚLTIMA RESPOSTA DO BELNOMY (início):\n${ultimaIa.conteudo.slice(0, 1200)}\n\n` : '') + `PERGUNTA:\n${pergunta}`,
    esquema: {
      type: 'object',
      properties: { pergunta_completa: { type: 'string' }, codigos: { type: 'array', items: { type: 'string', enum: codigos } } },
      required: ['pergunta_completa', 'codigos'],
    },
    opcoes: { num_predict: 200 },
  }).catch(() => null);
  if (!j) return { perguntaBusca: pergunta, itens: [] };
  const escolhidos = itens.filter((x) => (j.codigos || []).includes(x.codigo));
  return { perguntaBusca: String(j.pergunta_completa || '').trim() || pergunta, itens: escolhidos };
}

// Texto com os dados de um diagnóstico e suas ligações; as NIC sugeridas mais parecidas com a pergunta vêm primeiro.
async function detalheDiagnostico(id, vetorPergunta = null, compacto = false) {
  const d = (await pool.query('SELECT codigo, titulo, categoria, definicao, idade_min, idade_max FROM diagnosticos WHERE id = $1', [id])).rows[0];
  const lista = async (tabela, limite) => (await pool.query(`SELECT DISTINCT ON (descricao) descricao, id FROM ${tabela} WHERE diagnostico_id = $1 ORDER BY descricao, id`, [id])).rows
    .sort((a, b) => a.id - b.id).slice(0, limite).map((r) => r.descricao);
  const caracs = await lista('nanda_caracteristicas_definidoras', compacto ? 6 : 12);
  const fatores = await lista('nanda_fatores_relacionados', compacto ? 4 : 8);
  const riscos = await lista('nanda_fatores_risco', compacto ? 5 : 10);
  const { noc, nic, totalNoc, totalNic } = await ligacoesDoDiagnostico(id, vetorPergunta);
  const marca = (x) => ({ complementar: ' (complementar)', 'adaptado do livro': ' (adaptado)' })[rotuloOrigem(x)] || '';
  const nocs = compacto ? noc.slice(0, 4) : noc;
  const nics = compacto ? nic.slice(0, 5) : nic;
  return [
    `DIAGNÓSTICO ${d.codigo} — ${d.titulo} [${d.categoria}]`,
    `Definição: ${d.definicao}`,
    d.idade_min || d.idade_max ? `Faixa etária: ${d.idade_min || '—'} a ${d.idade_max || '—'}` : '',
    caracs.length ? `Características definidoras: ${caracs.join('; ')}` : '',
    fatores.length ? `Fatores relacionados: ${fatores.join('; ')}` : '',
    riscos.length ? `Fatores de risco: ${riscos.join('; ')}` : '',
    `NOC ligados${totalNoc > nocs.length ? ` (${nocs.length} de ${totalNoc})` : ''}: ${nocs.map((x) => `${x.codigo} — ${x.titulo}${marca(x)}`).join('; ') || 'nenhum'}`,
    `NIC ligadas${totalNic > nics.length ? ` (principais e algumas das ${totalNic})` : ''}: ${nics.map((x) => `${x.codigo} — ${x.titulo} (${x.papel})${marca(x)}`).join('; ') || 'nenhuma'}`,
  ].filter(Boolean).join('\n');
}

// Linhas de uma consulta opcional (tabela que pode não existir ou estar vazia).
async function linhasOpcionais(sql, params) {
  try {
    return (await pool.query(sql, params)).rows;
  } catch (e) {
    if (e.code === '42P01' || e.code === '42703') return [];
    throw e;
  }
}

// Texto com código, título e definição de uma NIC ou de um NOC; com "praticas", inclui atividades, indicadores e escala.
async function detalheSimples(tabela, rotulo, id, praticas = false) {
  const x = (await pool.query(`SELECT codigo, titulo, definicao${tabela === 'resultados' ? ', escala_principal' : ''} FROM ${tabela} WHERE id = $1`, [id])).rows[0];
  const linhas = [`${rotulo} ${x.codigo} — ${x.titulo}`, `Definição: ${x.definicao}`];
  if (!praticas) return linhas.join('\n');
  if (tabela === 'intervencoes') {
    const ativ = await linhasOpcionais('SELECT descricao FROM nic_atividades WHERE intervencao_id = $1 ORDER BY ordem NULLS LAST, id LIMIT 15', [id]);
    linhas.push(ativ.length ? `Atividades (do livro NIC): ${ativ.map((r) => r.descricao).join('; ')}` : 'Atividades: ainda não cadastradas na base do Belnomy.');
  } else {
    const ind = await linhasOpcionais('SELECT codigo, descricao FROM noc_indicadores WHERE resultado_id = $1 ORDER BY codigo LIMIT 15', [id]);
    linhas.push(ind.length ? `Indicadores (do livro NOC): ${ind.map((r) => `${r.codigo} ${r.descricao}`).join('; ')}` : 'Indicadores: ainda não cadastrados na base do Belnomy.');
    if (x.escala_principal) {
      const esc = (await linhasOpcionais('SELECT * FROM noc_escalas WHERE codigo = $1', [x.escala_principal]))[0];
      if (esc) linhas.push(`Escala de medida: ${[1, 2, 3, 4, 5].map((n) => esc[`ancora_${n}`] && `${n} ${esc[`ancora_${n}`]}`).filter(Boolean).join('; ')}`);
    }
  }
  return linhas.join('\n');
}

const PRATICA = /\b(atividades?|indicadores?|na pr[áa]tica|passo a passo|escala)\b|\bcomo (eu |se |devo |posso |a gente )?(fa[çz]|realiz|aplic|execut|avali|med|acompanh|monitor)/i;
const TABELA = { diagnostico: null, nic: ['intervencoes', 'NIC'], noc: ['resultados', 'NOC'] };

// Junta os dados do banco para a pergunta, por prioridade e dentro do limite de tamanho: resumo da análise,
// códigos e nomes citados, itens a que a pergunta se refere e, se sobrar espaço, os mais parecidos pelo sentido.
async function buscarContexto({ pergunta, perguntaBusca, analiseAnterior, referidos = [], sobreAnalise, foco, signal }) {
  const [vetor] = await embeddings([perguntaBusca], signal);
  const praticas = PRATICA.test(pergunta);
  const pedidos = [];
  const add = (tipo, id, prioridade, origem) => {
    if (!pedidos.some((p) => p.tipo === tipo && p.id === id)) pedidos.push({ tipo, id, prioridade, origem });
  };
  for (const x of await itensPorCodigos(`${pergunta}\n${perguntaBusca}`)) add(x.tipo, x.id, 1, 'código citado');
  referidos.forEach((x) => add(x.tipo, x.id, 1, 'referência'));
  for (const x of await encontrarTitulos(`${pergunta}\n${perguntaBusca}`)) add(x.tipo, x.id, 2, 'nome citado');
  const e = analiseAnterior && analiseAnterior.estrutura;
  if (sobreAnalise && e) {
    const cat = await catalogo();
    const doCaso = (tipo, codigo) => cat.porCodigo[tipo].get(codigo);
    const prior = doCaso('diagnostico', e.prioritario.codigo);
    if (prior) add('diagnostico', prior.id, 3, 'análise');
    const querNic = foco === 'nic' || praticas || /\b(nic|interven)/i.test(pergunta);
    const querNoc = foco === 'noc' || praticas || /\b(noc|resultado)/i.test(pergunta);
    if (querNic) (e.nic || []).slice(0, 4).forEach((n) => { const x = doCaso('nic', n.codigo); if (x) add('nic', x.id, 3, 'análise'); });
    if (querNoc) (e.noc || []).slice(0, 3).forEach((n) => { const x = doCaso('noc', n.codigo); if (x) add('noc', x.id, 3, 'análise'); });
  }
  const proximos = async (tabela, limite) => (await pool.query(
    `SELECT id FROM ${tabela} WHERE embedding IS NOT NULL ORDER BY embedding <=> $1::vector LIMIT ${limite}`, [vetor])).rows;
  for (const r of await proximos('diagnosticos', 3)) add('diagnostico', r.id, 4, 'parecido');
  for (const r of await proximos('intervencoes', 2)) add('nic', r.id, 4, 'parecido');
  for (const r of await proximos('resultados', 2)) add('noc', r.id, 4, 'parecido');

  let cabecalho = '';
  const resumo = analiseAnterior ? resumoAnalise(analiseAnterior) : '';
  if (resumo) cabecalho += `ANÁLISE FEITA NESTA CONVERSA (resumo):\n${resumo}\n\n`;
  cabecalho += 'ITENS DA BASE RELACIONADOS À PERGUNTA:\n';
  const orcamento = LIMITE_CONTEXTO - cabecalho.length;
  const blocos = [];
  const usados = [];
  let total = 0;
  for (const p of pedidos.sort((a, b) => a.prioridade - b.prioridade)) {
    const gerar = (compacto) => (p.tipo === 'diagnostico'
      ? detalheDiagnostico(p.id, vetor, compacto)
      : detalheSimples(TABELA[p.tipo][0], TABELA[p.tipo][1], p.id, praticas && p.prioridade <= 3));
    let bloco = await gerar(p.prioridade > 2);
    if (total + bloco.length > orcamento && p.tipo === 'diagnostico' && p.prioridade <= 2) bloco = await gerar(true);
    if (total + bloco.length > orcamento) continue;
    blocos.push(bloco);
    usados.push(p);
    total += bloco.length + 2;
  }
  return { texto: `${cabecalho}${blocos.join('\n\n')}`, usados };
}

// Converte o histórico salvo nas mensagens que o modelo recebe, do mais antigo ao mais novo.
function montarHistorico(mensagens) {
  const saida = [];
  let total = 0;
  for (let i = mensagens.length - 1; i >= 0; i--) {
    const m = mensagens[i];
    const conteudo = m.conteudo.length > 2500 ? m.conteudo.slice(0, 2500) + '…' : m.conteudo;
    if (total + conteudo.length > LIMITE_HISTORICO) break;
    total += conteudo.length;
    saida.unshift({ role: m.papel === 'usuario' ? 'user' : 'assistant', content: conteudo });
  }
  return saida;
}

// Descreve os problemas de citação encontrados, para o aviso e para o pedido de correção.
function descreverProblemas({ inexistentes, trocados }) {
  const partes = [];
  if (inexistentes.length) partes.push(`códigos que não existem na base: ${inexistentes.join(', ')}`);
  if (trocados.length) partes.push(`títulos trocados: ${trocados.map((t) => `${t.codigo} é "${t.correto}", não "${t.citado}"`).join('; ')}`);
  return partes;
}

// Responde uma pergunta em streaming com o histórico e os dados do banco; se citar código inexistente ou título trocado, refaz uma vez.
async function responderPergunta({ pergunta, historico, analiseAnterior, sobreAnalise = false, foco = 'completo', aoTexto, aoReiniciar = () => {}, signal }) {
  const ref = await resolverReferencias({ pergunta, analiseAnterior, historico, signal });
  const ctx = await buscarContexto({ pergunta, perguntaBusca: ref.perguntaBusca, analiseAnterior, referidos: ref.itens, sobreAnalise, foco, signal });
  const extras = [];
  if (ref.itens.length) extras.push(`A pergunta do estudante se refere a: ${ref.itens.map((x) => `${x.codigo} — ${x.titulo}`).join('; ')}.`);
  if (foco === 'explicacao_simples') extras.push('O estudante pediu uma explicação mais simples: responda em até dois parágrafos curtos, com palavras do dia a dia e um exemplo.');
  const sistema = `${SISTEMA_CONVERSA}${extras.length ? `\n\n${extras.join('\n')}` : ''}\n\nDADOS DO BANCO:\n${ctx.texto}`;
  const conversa = [...montarHistorico(historico), { role: 'user', content: pergunta }];
  let texto = await gerarTexto({ signal, aoTexto, opcoes: { num_predict: 2000 }, mensagens: [{ role: 'system', content: sistema }, ...conversa] });
  let problemas = await conferirCitacoes(texto);
  let refeita = false;
  if (CORRIGIR_CODIGOS && (problemas.inexistentes.length || problemas.trocados.length)) {
    aoReiniciar();
    refeita = true;
    const correcao = `\n\nNa resposta anterior a esta você errou: ${descreverProblemas(problemas).join('; ')}. Escreva a resposta de novo citando só códigos e títulos que aparecem nos DADOS DO BANCO.`;
    texto = await gerarTexto({ signal, aoTexto, opcoes: { num_predict: 2000 }, mensagens: [{ role: 'system', content: `${sistema}${correcao}` }, ...conversa] });
    problemas = await conferirCitacoes(texto);
  }
  return {
    texto,
    avisos: descreverProblemas(problemas),
    refeita,
    referencias: ref.itens.map((x) => ({ tipo: x.tipo, codigo: x.codigo })),
    consultados: ctx.usados.map((p) => ({ tipo: p.tipo, id: p.id, origem: p.origem })),
  };
}

// Responde mensagens de conversa (agradecimento, saudação) de forma curta e cordial, sem consultar a base.
async function responderConversa({ mensagem, historico, aoTexto, signal }) {
  return gerarTexto({
    signal,
    aoTexto,
    opcoes: { num_predict: 200, temperature: 0.6 },
    mensagens: [
      {
        role: 'system',
        content: 'Você é o Belnomy, um tutor de enfermagem simpático que ajuda estudantes com a NANDA-I, a NIC e a NOC. ' +
          'O estudante mandou uma mensagem de conversa (agradecimento, cumprimento, despedida ou comentário). ' +
          'Responda em português do Brasil, em uma ou duas frases naturais e cordiais, sem citar códigos, e, quando fizer sentido, ofereça ajuda com outro caso clínico ou dúvida.',
      },
      ...montarHistorico(historico).slice(-4),
      { role: 'user', content: mensagem },
    ],
  });
}

// Cria um título curto para a conversa a partir da primeira mensagem.
async function gerarTitulo(primeiraMensagem, signal) {
  const reserva = primeiraMensagem.replace(/\s+/g, ' ').trim().slice(0, 60);
  try {
    const j = await gerarJson({
      signal,
      sistema: 'Crie um título curto, de no máximo 6 palavras, em português do Brasil, que resuma o assunto da mensagem. Responda em JSON. Sem aspas e sem ponto final.',
      usuario: primeiraMensagem.slice(0, 2000),
      esquema: { type: 'object', properties: { titulo: { type: 'string' } }, required: ['titulo'] },
      opcoes: { num_predict: 30 },
    });
    const titulo = j && String(j.titulo || '').replace(/["“”.]/g, '').trim();
    return titulo ? titulo.slice(0, 80) : reserva;
  } catch {
    return reserva;
  }
}

module.exports = {
  classificar, atualizarCaso, responderPergunta, responderConversa, gerarTitulo, resumoAnalise, buscarContexto, resolverReferencias, focoDoPedido,
};
