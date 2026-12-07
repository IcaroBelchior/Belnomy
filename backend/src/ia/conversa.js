const pool = require('../db');
const { gerarJson, gerarTexto, embeddings } = require('./ollama');
const { ligacoesDoDiagnostico, rotuloOrigem } = require('./ligacoes');

const LIMITE_CONTEXTO = 14000;
const LIMITE_HISTORICO = 6000;

const SISTEMA_CONVERSA = `Você é o Belnomy, um tutor de enfermagem que ajuda estudantes a entender a NANDA-I 2024-2026, a NIC e a NOC.
REGRAS:
1. Para códigos, títulos, definições, características, fatores e ligações entre diagnósticos, NOC e NIC, use SOMENTE os "DADOS DO BANCO". Nunca invente códigos nem ligações. Se algo não estiver nos dados, diga que não consta na base do Belnomy.
2. Explique de forma completa e didática, para o estudante entender o raciocínio e não ficar com dúvida: diga o que é, por que se aplica ao caso e como se liga aos outros itens. Você pode usar raciocínio clínico geral de enfermagem para ajudar a entender; quando fizer isso, deixe claro que é explicação geral e só afirme o que for consenso, sem inventar mecanismos nem dados das classificações. Não afirme que um achado do caso causou outro (por exemplo, que a dispneia causou a acidose) se isso não estiver nos dados.
3. Diagnóstico médico não é diagnóstico de enfermagem. Não prescreva medicamentos nem procedimentos médicos.
4. Responda em português do Brasil, como um professor paciente conversando com um aluno. Organize respostas longas com subtítulos curtos em negrito e listas, para facilitar a leitura. Comece pela resposta direta e depois aprofunde. Não repita a pergunta. Nunca use frases vagas como "dependendo da versão"; se não tiver certeza, diga que não consta na base.
4b. Se a pergunta parecer partir de uma premissa errada (por exemplo, perguntar por que não foi escolhido o diagnóstico que já foi o escolhido), esclareça isso em uma frase e responda o que faz sentido.
5. Ao citar um diagnóstico, NOC ou NIC, escreva "código — título". Ligações marcadas como (complementar) foram acrescentadas a partir de casos validados por enfermeiro(a); as marcadas como (adaptado) vêm do livro de ligações NANDA-NOC-NIC, de um diagnóstico da edição antiga que a NANDA-I 2024-2026 substituiu por este; se citar uma delas, diga isso. NIC com papel "fator relacionado" servem para tratar a causa, quando o caso tem esse fator.
6. Se a pergunta não tiver relação com enfermagem, diga com gentileza que o Belnomy é focado em diagnósticos, resultados e intervenções de enfermagem.`;

const EXEMPLOS_CLASSIFICACAO = `Exemplos:
- "obrigado!" -> {"tipo":"conversa","complementa":false}
- "oi, tudo bem?" -> {"tipo":"conversa","complementa":false}
- "entendi, faz sentido agora" -> {"tipo":"conversa","complementa":false}
- "Paciente de 70 anos com febre, tosse produtiva e saturação de 88%. Quais diagnósticos?" -> {"tipo":"caso","complementa":false}
- (com caso analisado) "E se o paciente também estiver com tosse ineficaz e secreção?" -> {"tipo":"caso","complementa":true}
- (com caso analisado) "Ele agora apresenta edema nos membros inferiores" -> {"tipo":"caso","complementa":true}
- (com caso analisado) "Por que esse diagnóstico e não Padrão respiratório ineficaz?" -> {"tipo":"pergunta","complementa":false}
- "O que é a NIC 3320?" -> {"tipo":"pergunta","complementa":false}
- "Qual a diferença entre Troca de gases prejudicada e Padrão respiratório ineficaz?" -> {"tipo":"pergunta","complementa":false}`;

const SO_CONVERSA = /^\s*(oi+|ol[áa]|e a[íi]|bom dia|boa tarde|boa noite|obrigad[oa]s?|muito obrigad[oa]|valeu|vlw|brigad[oa]|ok(ay)?|beleza|blz|entendi|show|top|perfeito|[óo]timo|legal|massa|certo|tchau|at[ée] mais|at[ée] logo)([\s,!.?]+(mesmo|demais|muito|tudo bem|belnomy|entendi|obrigad[oa]|valeu))*[\s!.?😊🙏👍]*$/i;

const PARECE_COMPLEMENTO = /^\s*(e se|e caso|e quando|agora (ele|ela|o paciente|a paciente)|ele (agora|também)|ela (agora|também)|o paciente (agora|também|passou|evoluiu)|a paciente (agora|também|passou|evoluiu))\b/i;

// Decide se a mensagem é um caso clínico, uma pergunta sobre o conteúdo ou só conversa (agradecimento, saudação).
async function classificar(mensagem, temAnalise, signal) {
  if (SO_CONVERSA.test(mensagem)) return { tipo: 'conversa', complementa: false };
  const j = await gerarJson({
    signal,
    sistema:
      'Classifique a mensagem de um estudante de enfermagem e responda em JSON.\n' +
      '"tipo": "caso" quando a mensagem descreve um paciente ou acrescenta sinais, sintomas, exames ou mudanças na situação clínica dele; "pergunta" para dúvidas sobre conceitos, códigos, diferenças entre diagnósticos ou pedidos de explicação sobre uma análise já feita, sem dados clínicos novos; "conversa" para agradecimentos, cumprimentos, despedidas e comentários que não pedem nenhuma informação.\n' +
      '"complementa": true quando a mensagem acrescenta dados novos ao MESMO paciente de um caso já analisado na conversa.\n\n' + EXEMPLOS_CLASSIFICACAO,
    usuario: `${temAnalise ? 'A conversa já tem um caso analisado.' : 'A conversa ainda não tem caso analisado.'}\n\nMENSAGEM:\n${mensagem}`,
    esquema: {
      type: 'object',
      properties: { tipo: { type: 'string', enum: ['caso', 'pergunta', 'conversa'] }, complementa: { type: 'boolean' } },
      required: ['tipo', 'complementa'],
    },
    opcoes: { num_predict: 40 },
  });
  if (temAnalise && PARECE_COMPLEMENTO.test(mensagem)) return { tipo: 'caso', complementa: true };
  const tipo = j && ['caso', 'conversa'].includes(j.tipo) ? j.tipo : 'pergunta';
  return { tipo, complementa: tipo === 'caso' && Boolean(j && j.complementa && temAnalise) };
}

// Texto com os dados de um diagnóstico e suas ligações; as NIC sugeridas mais parecidas com a pergunta vêm primeiro.
async function detalheDiagnostico(id, vetorPergunta = null) {
  const d = (await pool.query('SELECT codigo, titulo, categoria, definicao, idade_min, idade_max FROM diagnosticos WHERE id = $1', [id])).rows[0];
  const lista = async (tabela, limite) => (await pool.query(`SELECT descricao FROM ${tabela} WHERE diagnostico_id = $1 ORDER BY id LIMIT ${limite}`, [id])).rows.map((r) => r.descricao);
  const caracs = await lista('nanda_caracteristicas_definidoras', 12);
  const fatores = await lista('nanda_fatores_relacionados', 8);
  const riscos = await lista('nanda_fatores_risco', 10);
  const { noc, nic, totalNoc, totalNic } = await ligacoesDoDiagnostico(id, vetorPergunta);
  const marca = (x) => ({ complementar: ' (complementar)', 'adaptado do livro': ' (adaptado)' })[rotuloOrigem(x)] || '';
  return [
    `DIAGNÓSTICO ${d.codigo} — ${d.titulo} [${d.categoria}]`,
    `Definição: ${d.definicao}`,
    d.idade_min || d.idade_max ? `Faixa etária: ${d.idade_min || '—'} a ${d.idade_max || '—'}` : '',
    caracs.length ? `Características definidoras: ${caracs.join('; ')}` : '',
    fatores.length ? `Fatores relacionados: ${fatores.join('; ')}` : '',
    riscos.length ? `Fatores de risco: ${riscos.join('; ')}` : '',
    `NOC ligados${totalNoc > noc.length ? ` (${noc.length} de ${totalNoc})` : ''}: ${noc.map((x) => `${x.codigo} — ${x.titulo}${marca(x)}`).join('; ') || 'nenhum'}`,
    `NIC ligadas${totalNic > nic.length ? ` (principais e algumas das ${totalNic})` : ''}: ${nic.map((x) => `${x.codigo} — ${x.titulo} (${x.papel})${marca(x)}`).join('; ') || 'nenhuma'}`,
  ].filter(Boolean).join('\n');
}

// Texto com código, título e definição de uma NIC ou de um NOC.
async function detalheSimples(tabela, rotulo, id) {
  const x = (await pool.query(`SELECT codigo, titulo, definicao FROM ${tabela} WHERE id = $1`, [id])).rows[0];
  return `${rotulo} ${x.codigo} — ${x.titulo}\nDefinição: ${x.definicao}`;
}

// Junta os dados do banco relevantes para a pergunta: códigos citados e itens mais parecidos.
async function buscarContexto(pergunta, analiseAnterior, signal) {
  const blocos = [];
  const vistos = new Set();
  const adicionar = async (chave, gerar) => {
    if (vistos.has(chave)) return;
    vistos.add(chave);
    blocos.push(await gerar());
  };

  const [vetor] = await embeddings([pergunta], signal);
  const cinco = [...new Set(pergunta.match(/\b\d{5}\b/g) || [])];
  const quatro = [...new Set(pergunta.match(/\b\d{4}\b/g) || [])];
  if (cinco.length) {
    const { rows } = await pool.query('SELECT id FROM diagnosticos WHERE codigo = ANY($1)', [cinco]);
    for (const r of rows) await adicionar(`d${r.id}`, () => detalheDiagnostico(r.id, vetor));
  }
  if (quatro.length) {
    for (const r of (await pool.query('SELECT id FROM intervencoes WHERE codigo = ANY($1)', [quatro])).rows) await adicionar(`i${r.id}`, () => detalheSimples('intervencoes', 'NIC', r.id));
    for (const r of (await pool.query('SELECT id FROM resultados WHERE codigo = ANY($1)', [quatro])).rows) await adicionar(`r${r.id}`, () => detalheSimples('resultados', 'NOC', r.id));
  }

  const proximos = async (tabela, limite) => (await pool.query(
    `SELECT id FROM ${tabela} WHERE embedding IS NOT NULL ORDER BY embedding <=> $1::vector LIMIT ${limite}`, [vetor])).rows;
  for (const r of await proximos('diagnosticos', 3)) await adicionar(`d${r.id}`, () => detalheDiagnostico(r.id, vetor));
  for (const r of await proximos('intervencoes', 2)) await adicionar(`i${r.id}`, () => detalheSimples('intervencoes', 'NIC', r.id));
  for (const r of await proximos('resultados', 2)) await adicionar(`r${r.id}`, () => detalheSimples('resultados', 'NOC', r.id));

  let texto = '';
  if (analiseAnterior && analiseAnterior.pacote) {
    texto += `CANDIDATOS DA ANÁLISE FEITA NESTA CONVERSA:\n${analiseAnterior.pacote}\n\n`;
  }
  texto += `ITENS DA BASE RELACIONADOS À PERGUNTA:\n${blocos.join('\n\n')}`;
  return texto.slice(0, LIMITE_CONTEXTO);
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

// Responde uma pergunta em streaming, com o histórico da conversa e os dados do banco.
async function responderPergunta({ pergunta, historico, analiseAnterior, aoTexto, signal }) {
  const contexto = await buscarContexto(pergunta, analiseAnterior, signal);
  return gerarTexto({
    signal,
    aoTexto,
    opcoes: { num_predict: 2000 },
    mensagens: [
      { role: 'system', content: `${SISTEMA_CONVERSA}\n\nDADOS DO BANCO:\n${contexto}` },
      ...montarHistorico(historico),
      { role: 'user', content: pergunta },
    ],
  });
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

// Lista os códigos citados no texto que não existem na base.
async function codigosInexistentes(texto) {
  const cinco = [...new Set(texto.match(/\b\d{5}\b/g) || [])];
  const quatro = [...new Set([...texto.matchAll(/\b(?:NIC|NOC)\s*(\d{4})\b|\b(\d{4})\s*[—–-]\s*[A-ZÁÉÍÓÚÂÊÔÃÕÇ]/g)].map((m) => m[1] || m[2]))];
  const faltando = [];
  if (cinco.length) {
    const { rows } = await pool.query('SELECT codigo FROM diagnosticos WHERE codigo = ANY($1)', [cinco]);
    faltando.push(...cinco.filter((c) => !rows.some((r) => r.codigo === c)));
  }
  if (quatro.length) {
    const { rows } = await pool.query(
      'SELECT codigo FROM intervencoes WHERE codigo = ANY($1) UNION SELECT codigo FROM resultados WHERE codigo = ANY($1)', [quatro]);
    faltando.push(...quatro.filter((c) => !rows.some((r) => r.codigo === c)));
  }
  return faltando;
}

module.exports = { classificar, responderPergunta, responderConversa, gerarTitulo, codigosInexistentes };
