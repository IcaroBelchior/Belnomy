// Roda os casos com gabarito pela mesma análise do chat e mede cada etapa: busca, decisão, evidências, NOC/NIC e texto.
// Uso (na pasta backend):
//   node scripts/avaliar-casos.js                         todos os casos
//   node scripts/avaliar-casos.js --caso=3                só um caso
//   node scripts/avaliar-casos.js --conjunto=teste        só os casos de um conjunto (desenvolvimento ou teste)
//   node scripts/avaliar-casos.js --sem-exemplos          sem usar os casos validados como exemplo
//   node scripts/avaliar-casos.js --sem-complementares    sem as ligações que vieram dos casos validados
//   node scripts/avaliar-casos.js --rotulo=livro-novo     nome curto que entra no nome dos arquivos
//   node scripts/avaliar-casos.js --comparar=scripts/resultados/avaliacao-....json   compara com uma rodada anterior
//   node scripts/avaliar-casos.js --so-ligacoes           sem chamar a IA: quantos NOC/NIC do gabarito a base alcança
//   node scripts/avaliar-casos.js --banco                 inclui os casos revisados no app (tabela casos_validados, origem "revisao")
// Cada caso é avaliado sem ele mesmo entre os exemplos, para a IA não copiar a resposta. Os casos do conjunto "variacao"
// reescrevem um caso de desenvolvimento ("base") com siglas, negações ou outras palavras e herdam o gabarito dele.
// As ligações complementares (origem 'caso validado') vieram destes mesmos casos; para medir só o livro, use --sem-complementares.
const fs = require('fs');
const path = require('path');
const pool = require('../src/db');
const config = require('../src/config');
const { analisarCaso } = require('../src/ia/analise');
const { condicoesDoCaso } = require('../src/ia/ligacoes');

const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const [chave, ...resto] = a.replace(/^--/, '').split('=');
  return [chave, resto.join('=')];
}));
const usarExemplos = !('sem-exemplos' in args);
const ignorarOrigens = 'sem-complementares' in args ? ['caso validado'] : [];
const doArquivo = JSON.parse(fs.readFileSync(path.join(__dirname, 'casos-gabarito.json'), 'utf8'));
const herdar = (c) => {
  const base = c.base ? doArquivo.find((x) => x.id === c.base) : null;
  if (!base) return { secundarios: [], noc: [], nic: [], ...c };
  return { prioritario: base.prioritario, secundarios: base.secundarios || [], noc: base.noc || [], nic: base.nic || [], ...c };
};
let casos = doArquivo.map(herdar)
  .filter((c) => !args.caso || String(c.id) === String(args.caso))
  .filter((c) => !args.conjunto || (c.conjunto || 'desenvolvimento') === args.conjunto);

// Casos revisados no app por enfermeiro(a), como casos de teste a mais.
async function casosDoBanco() {
  try {
    const { rows } = await pool.query(
      `SELECT codigo_externo, titulo, texto, prioritario, secundarios, noc, nic, conjunto FROM casos_validados
       WHERE ativo AND origem = 'revisao' ORDER BY id`);
    return rows.map((r) => ({
      id: r.codigo_externo, nome: r.titulo.replace(/^Caso revisado: /, '').slice(0, 60), texto: r.texto, prioritario: r.prioritario,
      secundarios: r.secundarios, noc: r.noc, nic: r.nic, conjunto: `revisado (${r.conjunto})`, codigoExemplo: r.codigo_externo,
    }));
  } catch (e) {
    if (e.code === '42703') { console.log('Para usar --banco, rode a migração 016.'); return []; }
    throw e;
  }
}

const ORIGENS = { 'livro de ligações': 'livro', 'livro de ligações (adaptado)': 'livro, adaptado' };
const rotuloOrigem = (o) => (o == null ? 'base anterior' : ORIGENS[o] || o);
const sugerido = (x) => String(x.situacao).startsWith('sugerido');
const tipoAviso = (a) => a.replace(/\s*\([^)]*\)\s*$/, '').replace(/:.*$/, '').trim();

// Busca no banco os códigos esperados e as ligações deles com os diagnósticos esperados e com os escolhidos pela IA.
async function situacaoNoBanco(caso, idsEscolhidos) {
  const diag = (await pool.query('SELECT id, codigo, titulo FROM diagnosticos WHERE codigo = ANY($1)', [[caso.prioritario, ...caso.secundarios]])).rows;
  const noc = (await pool.query('SELECT codigo, titulo FROM resultados WHERE codigo = ANY($1)', [caso.noc])).rows;
  const nic = (await pool.query('SELECT codigo, titulo FROM intervencoes WHERE codigo = ANY($1)', [caso.nic])).rows;
  const ligacoes = async (tabela, alvo, coluna, ids) => (await pool.query(
    `SELECT x.codigo, d.codigo AS diagnostico, to_jsonb(l) ->> 'origem' AS origem, to_jsonb(l) ->> 'papel' AS papel
     FROM ${tabela} l JOIN ${alvo} x ON x.id = l.${coluna} JOIN diagnosticos d ON d.id = l.diagnostico_id
     WHERE l.diagnostico_id = ANY($1)`, [ids])).rows.filter((r) => !ignorarOrigens.includes(r.origem));
  const esperados = diag.map((d) => d.id);
  return {
    diag, noc, nic,
    ligacoes: {
      noc: {
        esperados: await ligacoes('diagnostico_resultado', 'resultados', 'resultado_id', esperados),
        escolhidos: await ligacoes('diagnostico_resultado', 'resultados', 'resultado_id', idsEscolhidos),
      },
      nic: {
        esperados: await ligacoes('diagnostico_intervencao', 'intervencoes', 'intervencao_id', esperados),
        escolhidos: await ligacoes('diagnostico_intervencao', 'intervencoes', 'intervencao_id', idsEscolhidos),
      },
    },
  };
}

// Códigos que o banco acrescentou para completar o mínimo do prioritário, lidos dos avisos da análise.
function completadosPeloBanco(avisos) {
  return avisos.filter((a) => a.includes('pelo banco: ')).flatMap((a) => a.split('pelo banco: ')[1].split(/,\s*/));
}

// Diz por que cada código esperado foi ou não sugerido: escolha da IA, corte por limite, falta de ligação ou falta no banco.
function conferirCodigos(tipo, esperados, dados, banco) {
  const sugeridos = dados.estrutura[tipo].map((x) => x.codigo);
  const oferecidos = (dados.oferecidos && dados.oferecidos[tipo]) || [];
  const completados = completadosPeloBanco(dados.avisos || []);
  return esperados.map((codigo) => {
    const item = banco[tipo].find((x) => x.codigo === codigo);
    const doEscolhido = banco.ligacoes[tipo].escolhidos.filter((l) => l.codigo === codigo);
    const doEsperado = banco.ligacoes[tipo].esperados.filter((l) => l.codigo === codigo);
    let situacao;
    if (sugeridos.includes(codigo)) situacao = completados.includes(codigo) ? 'sugerido (completado pelo banco)' : 'sugerido';
    else if (!item) situacao = 'não existe no banco';
    else if (oferecidos.includes(codigo)) situacao = 'oferecido à IA, mas não escolhido';
    else if (doEscolhido.length) situacao = 'ligado aos escolhidos, mas fora do limite enviado à IA';
    else if (doEsperado.length) situacao = 'ligado só a diagnóstico esperado que não foi escolhido';
    else situacao = 'sem ligação com os diagnósticos esperados';
    const todas = [...doEscolhido, ...doEsperado.filter((l) => !doEscolhido.some((e) => e.diagnostico === l.diagnostico))];
    return {
      codigo, titulo: item ? item.titulo : '', situacao,
      ligacoes: todas.map((l) => `${l.diagnostico} (${l.papel ? `${l.papel}, ` : ''}${rotuloOrigem(l.origem)})`),
    };
  });
}

// Confere os diagnósticos: posição do esperado na busca, prioritário, secundários, aplicáveis além do gabarito e evidências.
function conferirDiagnosticos(caso, dados) {
  const est = dados.estrutura;
  const candidatos = dados.candidatos;
  const situacao = (cod) => {
    if (est.prioritario.codigo === cod) return 'prioritário';
    if (est.aplicaveis.some((a) => a.codigo === cod)) return 'aplicável';
    if (est.descartados.some((a) => a.codigo === cod)) return 'descartado';
    return 'não apareceu entre os candidatos';
  };
  const escolhidos = [est.prioritario.codigo, ...est.aplicaveis.map((a) => a.codigo)];
  const esperados = [caso.prioritario, ...caso.secundarios];
  const ev = est.prioritario.evidencias || [];
  const porForca = (f) => ev.filter((e) => e.forca === f).length;
  return {
    candidatos: candidatos.map((c) => ({ codigo: c.codigo, titulo: c.titulo, sinais: c.sinais })),
    posicaoEsperado: candidatos.findIndex((c) => c.codigo === caso.prioritario) + 1,
    situacaoEsperado: situacao(caso.prioritario),
    secundarios: caso.secundarios.map((s) => ({ codigo: s, situacao: situacao(s), entre: escolhidos.includes(s) })),
    alemDoGabarito: escolhidos.filter((c) => !esperados.includes(c)).map((c) => ({ codigo: c, titulo: (candidatos.find((d) => d.codigo === c) || {}).titulo || '' })),
    evidencias: { total: ev.length, forte: porForca('forte'), moderada: porForca('moderada'), fraca: porForca('fraca'), lista: ev },
  };
}

// Confere o texto livre da IA: números e códigos que não vêm do caso nem dos dados, motivos vazios e tamanho da justificativa.
function conferirTexto(caso, dados) {
  const est = dados.estrutura;
  const livres = [est.problemaCentral, est.justificativa, ...est.aplicaveis.map((a) => a.motivo), ...est.descartados.map((a) => a.motivo),
    ...est.noc.map((n) => n.motivo), ...est.nic.map((n) => n.motivo), ...est.avaliar].map((t) => String(t || ''));
  const decimal = (t) => t.replace(/(\d),(\d)/g, '$1.$2');
  const textoCaso = decimal(caso.texto);
  const candidatos = dados.candidatos.map((c) => c.codigo);
  const numeros = new Set();
  const codigos = new Set();
  for (const t of livres) {
    for (const [n] of decimal(t).matchAll(/\d+(?:\.\d+)?/g)) {
      if (/^\d{5}$/.test(n)) { if (!candidatos.includes(n)) codigos.add(n); continue; }
      if (/^\d{4}$/.test(n) && String(dados.pacote || '').includes(n)) continue;
      if (!new RegExp(`(^|[^\\d.])${n.replace('.', '\\.')}(?!\\d)`).test(textoCaso)) numeros.add(n);
    }
  }
  return {
    numerosForaDoCaso: [...numeros],
    codigosForaDosCandidatos: [...codigos],
    frasesJustificativa: String(est.justificativa || '').split(/(?<=[.!?])\s+/).filter((f) => f.trim()).length,
    semMotivo: [...est.noc, ...est.nic].filter((x) => !x.motivo).map((x) => x.codigo),
    itensAvaliar: est.avaliar.length,
  };
}

// Lê do pacote da análise a cobertura calculada para cada candidato (fortes e moderadas).
function coberturas(pacote) {
  const lista = [];
  let atual = null;
  for (const linha of String(pacote || '').split('\n')) {
    const cab = linha.match(/^\d+\) (\d{5}) — /);
    if (cab) atual = cab[1];
    const cob = linha.match(/Cobertura automática[^:]*: (\d+) achado\(s\) com correspondência forte e (\d+) moderada/);
    if (cob && atual) lista.push(`${atual} ${cob[1]}F/${cob[2]}M${/só com sinais fisiológicos/.test(linha) ? ' (só sinais fisiológicos)' : ''}`);
  }
  return lista;
}

// Roda a análise de um caso e junta todas as conferências.
async function avaliar(caso) {
  const inicio = Date.now();
  const base = { caso, conjunto: caso.conjunto || 'desenvolvimento' };
  let r;
  try {
    const excluir = [caso.codigoExemplo || `gabarito-${caso.id}`, ...(caso.base ? [`gabarito-${caso.base}`] : [])];
    r = await analisarCaso(caso.texto, { usarExemplos, excluirExemplos: excluir, ignorarOrigens });
  } catch (e) {
    return { ...base, erro: e.message, segundos: (Date.now() - inicio) / 1000 };
  }
  const segundos = (Date.now() - inicio) / 1000;
  const dados = r.dados;
  if (!dados.estrutura) return { ...base, erro: 'nenhum candidato encontrado', segundos, achados: dados.achados };
  const banco = await situacaoNoBanco(caso, r.ids.diagnosticos);
  const diagnosticos = conferirDiagnosticos(caso, dados);
  const alem = (tipo) => dados.estrutura[tipo].filter((x) => !caso[tipo].includes(x.codigo)).map((x) => ({ codigo: x.codigo, titulo: x.titulo }));
  return {
    ...base,
    segundos,
    achados: dados.achados,
    condicoes: dados.condicoes,
    condicoesDoLivro: dados.estrutura.condicoes,
    exemplos: dados.exemplos || [],
    problemaCentral: dados.problemaCentral || '',
    coberturas: dados.coberturas
      ? dados.coberturas.map((c) => `${c.codigo} ${c.forte}F/${c.moderada}M${c.soFisiologicas ? ' (só sinais fisiológicos)' : ''}`)
      : coberturas(dados.pacote),
    negados: dados.negados || [],
    siglas: (dados.siglas || []).map((x) => x.sigla),
    votos: dados.votos || null,
    diagnosticosEsperados: banco.diag.map((d) => ({ codigo: d.codigo, titulo: d.titulo })),
    prioritarioObtido: { codigo: dados.estrutura.prioritario.codigo, titulo: dados.estrutura.prioritario.titulo },
    prioritarioCerto: diagnosticos.situacaoEsperado === 'prioritário',
    secundarios: diagnosticos.secundarios,
    diagnosticos,
    noc: conferirCodigos('noc', caso.noc, dados, banco),
    nic: conferirCodigos('nic', caso.nic, dados, banco),
    nocAlem: alem('noc'),
    nicAlem: alem('nic'),
    conferenciaTexto: conferirTexto(caso, dados),
    avisos: dados.avisos || [],
    textoResposta: r.texto,
  };
}

// Calcula as medidas gerais de uma lista de resultados.
function resumir(resultados) {
  const ok = resultados.filter((x) => !x.erro);
  const noc = ok.flatMap((x) => x.noc);
  const nic = ok.flatMap((x) => x.nic);
  const sec = ok.flatMap((x) => x.secundarios);
  const conta = (lista, f) => lista.filter(f).length;
  const soma = (f) => ok.reduce((n, x) => n + f(x), 0);
  const agrupar = (itens) => itens.reduce((m, k) => ({ ...m, [k]: (m[k] || 0) + 1 }), {});
  return {
    casos: resultados.length,
    erros: resultados.length - ok.length,
    prioritarioCerto: conta(ok, (x) => x.prioritarioCerto),
    esperadoNosCandidatos: conta(ok, (x) => x.diagnosticos.posicaoEsperado > 0),
    secundarios: { escolhidos: conta(sec, (s) => s.entre), total: sec.length },
    aplicaveisAlemDoGabarito: soma((x) => x.diagnosticos.alemDoGabarito.length),
    prioritarioSemEvidencia: conta(ok, (x) => x.diagnosticos.evidencias.total === 0),
    noc: { sugeridos: conta(noc, sugerido), total: noc.length, completadosPeloBanco: conta(noc, (x) => x.situacao.includes('completado')), alem: soma((x) => x.nocAlem.length) },
    nic: { sugeridos: conta(nic, sugerido), total: nic.length, completadosPeloBanco: conta(nic, (x) => x.situacao.includes('completado')), alem: soma((x) => x.nicAlem.length) },
    faltas: agrupar([...noc, ...nic].filter((x) => !sugerido(x)).map((x) => x.situacao)),
    avisos: agrupar(ok.flatMap((x) => x.avisos).map(tipoAviso)),
    numerosForaDoCaso: soma((x) => x.conferenciaTexto.numerosForaDoCaso.length),
    codigosForaDosCandidatos: soma((x) => x.conferenciaTexto.codigosForaDosCandidatos.length),
    segundosMedio: ok.length ? Number((soma((x) => x.segundos) / ok.length).toFixed(1)) : 0,
  };
}

const pct = (a, b) => (b ? `${a} de ${b} (${Math.round((100 * a) / b)}%)` : '0 de 0');

// Linhas do resumo, iguais no terminal e no relatório.
function linhasResumo(s) {
  const linhas = [
    `Casos avaliados: ${s.casos}${s.erros ? ` (${s.erros} com erro)` : ''}`,
    `Diagnóstico prioritário certo: ${pct(s.prioritarioCerto, s.casos - s.erros)}`,
    `Prioritário esperado entre os candidatos da busca: ${pct(s.esperadoNosCandidatos, s.casos - s.erros)}`,
    `Secundários esperados entre os escolhidos: ${pct(s.secundarios.escolhidos, s.secundarios.total)}`,
    `Diagnósticos aplicáveis além do gabarito (para revisar): ${s.aplicaveisAlemDoGabarito}`,
    `Prioritário sem nenhuma evidência marcada: ${s.prioritarioSemEvidencia}`,
    `NOC esperados sugeridos: ${pct(s.noc.sugeridos, s.noc.total)}${s.noc.completadosPeloBanco ? `, ${s.noc.completadosPeloBanco} deles completados pelo banco` : ''}; NOC além do gabarito: ${s.noc.alem}`,
    `NIC esperadas sugeridas: ${pct(s.nic.sugeridos, s.nic.total)}${s.nic.completadosPeloBanco ? `, ${s.nic.completadosPeloBanco} delas completadas pelo banco` : ''}; NIC além do gabarito: ${s.nic.alem}`,
  ];
  const faltas = Object.entries(s.faltas);
  if (faltas.length) linhas.push(`Por que os NOC/NIC esperados ficaram de fora: ${faltas.map(([k, n]) => `${k}: ${n}`).join('; ')}`);
  const avisos = Object.entries(s.avisos);
  linhas.push(`Avisos da conferência automática: ${avisos.length ? avisos.map(([k, n]) => `${k}: ${n}`).join('; ') : 'nenhum'}`);
  linhas.push(`Números no texto da IA que não estão no caso: ${s.numerosForaDoCaso}; códigos citados fora dos candidatos: ${s.codigosForaDosCandidatos}`);
  linhas.push(`Tempo médio por caso: ${s.segundosMedio} s`);
  return linhas;
}

// Pega de um resultado (deste script ou da versão anterior dele) só o que serve para comparar duas rodadas.
function essencial(x) {
  const sug = (lista) => (lista || []).filter(sugerido).length;
  return {
    id: x.caso.id,
    prioritario: x.prioritarioObtido ? x.prioritarioObtido.codigo : '—',
    certo: Boolean(x.prioritarioCerto),
    sec: (x.secundarios || []).filter((s) => s.entre).length,
    secTotal: (x.secundarios || []).length,
    noc: sug(x.noc), nocTotal: (x.noc || []).length,
    nic: sug(x.nic), nicTotal: (x.nic || []).length,
  };
}

// Compara esta rodada com uma anterior, caso a caso e no total.
function comparar(resultados, arquivo) {
  const antes = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
  const lista = (Array.isArray(antes) ? antes : antes.resultados).map(essencial);
  const linhas = [`Comparação com ${path.basename(arquivo)}${antes.configuracao ? ` (${antes.configuracao.rotulo || 'sem rótulo'}, ${antes.configuracao.data})` : ''}`];
  const total = { a: { certo: 0, noc: 0, nic: 0, sec: 0 }, d: { certo: 0, noc: 0, nic: 0, sec: 0 }, nocT: 0, nicT: 0, secT: 0, n: 0 };
  for (const agora of resultados.map(essencial)) {
    const a = lista.find((x) => String(x.id) === String(agora.id));
    if (!a) { linhas.push(`Caso ${agora.id}: não existe na rodada anterior`); continue; }
    linhas.push(`Caso ${agora.id}: prioritário ${a.prioritario}${a.certo ? ' (certo)' : ''} → ${agora.prioritario}${agora.certo ? ' (certo)' : ''}; ` +
      `secundários ${a.sec}/${a.secTotal} → ${agora.sec}/${agora.secTotal}; NOC ${a.noc}/${a.nocTotal} → ${agora.noc}/${agora.nocTotal}; NIC ${a.nic}/${a.nicTotal} → ${agora.nic}/${agora.nicTotal}`);
    for (const k of ['certo', 'noc', 'nic', 'sec']) { total.a[k] += Number(a[k]); total.d[k] += Number(agora[k]); }
    total.nocT += agora.nocTotal; total.nicT += agora.nicTotal; total.secT += agora.secTotal; total.n += 1;
  }
  linhas.push(`Total nos ${total.n} casos em comum: prioritário certo ${total.a.certo} → ${total.d.certo}; secundários ${total.a.sec} → ${total.d.sec} de ${total.secT}; ` +
    `NOC ${total.a.noc} → ${total.d.noc} de ${total.nocT}; NIC ${total.a.nic} → ${total.d.nic} de ${total.nicT}`);
  return linhas;
}

const sinaisTexto = (s) => (s ? Object.entries(s).map(([k, v]) => `${k} ${v}º`).join(', ') : '');
const marca = (ok) => (ok ? 'SIM' : 'NÃO');

// Detalhes de um caso para o terminal.
function linhasCaso(x) {
  const L = [`\nCaso ${x.caso.id}: ${x.caso.nome}${x.conjunto !== 'desenvolvimento' ? ` [${x.conjunto}]` : ''}`];
  if (x.erro) return [...L, `  Erro: ${x.erro}`];
  const d = x.diagnosticos;
  L.push(`  Achados: ${x.achados.join(' | ')}`);
  if (x.negados && x.negados.length) L.push(`  Negados: ${x.negados.join(' | ')}`);
  if (x.siglas && x.siglas.length) L.push(`  Siglas reconhecidas: ${x.siglas.join(', ')}`);
  if (x.votos) L.push(`  Votos do prioritário: ${Object.entries(x.votos).map(([c, n]) => `${c} ${n}`).join(', ')}`);
  if (x.condicoes.length) L.push(`  Condições citadas: ${x.condicoes.join(', ')}${x.condicoesDoLivro.length ? ` (plano do livro usado: ${x.condicoesDoLivro.join(', ')})` : ''}`);
  L.push(`  Exemplos usados: ${x.exemplos.length ? x.exemplos.map((e) => `${e.titulo} (${Math.round(e.similaridade * 100)}%${e.metodo === 'caso' ? ', pelo caso inteiro' : ''})`).join(', ') : 'nenhum'}`);
  L.push(`  Candidatos: ${d.candidatos.map((c) => `${c.codigo} [${sinaisTexto(c.sinais)}]`).join(' | ')}`);
  L.push(`  Esperado ${x.caso.prioritario}: ${d.posicaoEsperado ? `posição ${d.posicaoEsperado} na busca, ${d.situacaoEsperado}` : 'NÃO apareceu na busca'}`);
  if (x.coberturas.length) L.push(`  Cobertura (F = forte, M = moderada): ${x.coberturas.join(' | ')}`);
  if (x.problemaCentral) L.push(`  Problema central (IA): ${x.problemaCentral}`);
  L.push(`  Prioritário: ${x.prioritarioObtido.codigo} ${x.prioritarioObtido.titulo} -> certo? ${marca(x.prioritarioCerto)}; evidências: ${d.evidencias.total} (${d.evidencias.forte} fortes, ${d.evidencias.moderada} moderadas, ${d.evidencias.fraca} fracas)`);
  x.secundarios.forEach((s) => L.push(`  Secundário ${s.codigo}: ${s.situacao}`));
  if (d.alemDoGabarito.length) L.push(`  Aplicáveis além do gabarito: ${d.alemDoGabarito.map((a) => `${a.codigo} ${a.titulo}`).join('; ')}`);
  for (const tipo of ['noc', 'nic']) {
    x[tipo].forEach((n) => L.push(`  ${tipo.toUpperCase()} ${n.codigo} ${n.titulo}: ${n.situacao}${n.ligacoes.length ? ` [${n.ligacoes.join('; ')}]` : ''}`));
    const alem = x[`${tipo}Alem`];
    if (alem.length) L.push(`  ${tipo.toUpperCase()} além do gabarito: ${alem.map((a) => a.codigo).join(', ')}`);
  }
  const t = x.conferenciaTexto;
  if (t.numerosForaDoCaso.length || t.codigosForaDosCandidatos.length) {
    L.push(`  Revisar no texto da IA: números fora do caso [${t.numerosForaDoCaso.join(', ')}]; códigos fora dos candidatos [${t.codigosForaDosCandidatos.join(', ')}]`);
  }
  if (x.avisos.length) L.push(`  Avisos: ${x.avisos.join('; ')}`);
  return L;
}

// Relatório em Markdown para a enfermeira ou o orientador revisarem caso a caso.
function relatorio(configuracao, resumo, porConjunto, resultados, comparacao) {
  const md = [`# Avaliação dos casos${configuracao.rotulo ? ` — ${configuracao.rotulo}` : ''} (${new Date(configuracao.data).toLocaleString('pt-BR')})`, ''];
  md.push(`Modelo de chat: ${configuracao.modeloChat}; embeddings: ${configuracao.modeloEmbedding}; contexto: ${configuracao.contexto} tokens.`);
  md.push(`Casos validados como exemplo: ${configuracao.exemplos ? 'sim' : 'não'}. Ligações complementares (vindas dos casos validados): ${configuracao.complementares ? 'sim' : 'não'}.`);
  if (Object.keys(configuracao.ajustes).length) md.push(`Ajustes do .env: ${Object.entries(configuracao.ajustes).map(([k, v]) => `${k}=${v}`).join(', ')}.`);
  md.push('', '## Resumo', '', ...linhasResumo(resumo).map((l) => `- ${l}`), '');
  for (const [nome, s] of Object.entries(porConjunto)) md.push(`### Conjunto ${nome}`, '', ...linhasResumo(s).map((l) => `- ${l}`), '');
  if (comparacao) md.push('## Comparação', '', ...comparacao.map((l) => `- ${l}`), '');
  for (const x of resultados) {
    md.push(`## Caso ${x.caso.id}: ${x.caso.nome} (conjunto ${x.conjunto})`, '', `**Caso:** ${x.caso.texto}`, '');
    if (x.erro) { md.push(`**Erro:** ${x.erro}`, '', '---', ''); continue; }
    const d = x.diagnosticos;
    const titulo = (cod) => (x.diagnosticosEsperados.find((e) => e.codigo === cod) || {}).titulo || '';
    md.push(`**Esperado:** ${x.caso.prioritario} — ${titulo(x.caso.prioritario)}${x.caso.secundarios.length ? `; secundários: ${x.caso.secundarios.map((s) => `${s} — ${titulo(s)}`).join(', ')}` : ''}`);
    md.push(`**Obtido:** ${x.prioritarioObtido.codigo} — ${x.prioritarioObtido.titulo} (${x.prioritarioCerto ? 'certo' : 'diferente do gabarito'})${x.secundarios.length ? `; secundários: ${x.secundarios.map((s) => `${s.codigo} ${s.situacao}`).join(', ')}` : ''}`, '');
    md.push(`**Busca:** ${d.posicaoEsperado ? `o esperado veio na posição ${d.posicaoEsperado} de ${d.candidatos.length}` : 'o esperado não veio entre os candidatos'}. Candidatos: ${d.candidatos.map((c) => `${c.codigo} — ${c.titulo} (${sinaisTexto(c.sinais)})`).join('; ')}.`, '');
    if (x.coberturas.length) md.push(`**Cobertura automática (F = forte, M = moderada):** ${x.coberturas.join(' | ')}`, '');
    md.push(`**Evidências do prioritário (pares achado → característica do banco):** ${d.evidencias.total} (${d.evidencias.forte} fortes, ${d.evidencias.moderada} moderadas, ${d.evidencias.fraca} fracas)`);
    md.push(...d.evidencias.lista.map((e) => `- ${e.achado} → ${e.rotulo} "${e.descricao}" (${e.forca}${e.metodo === 'palavras' ? ', pelas palavras' : ''})`), '');
    if (x.negados && x.negados.length) md.push(`**Achados negados no caso:** ${x.negados.join('; ')}`, '');
    if (x.exemplos.length) md.push(`**Exemplos usados:** ${x.exemplos.map((e) => `${e.titulo} (${Math.round(e.similaridade * 100)}%)`).join('; ')}`, '');
    if (d.alemDoGabarito.length) md.push(`**Aplicáveis além do gabarito (conferir se fazem sentido):** ${d.alemDoGabarito.map((a) => `${a.codigo} — ${a.titulo}`).join('; ')}`, '');
    for (const tipo of ['noc', 'nic']) {
      const [esperados, alemDe] = tipo === 'noc' ? ['NOC esperados', 'Sugeridos'] : ['NIC esperadas', 'Sugeridas'];
      md.push(`**${esperados}:**`);
      md.push(...x[tipo].map((n) => `- ${n.codigo} — ${n.titulo || '(não existe no banco)'}: ${n.situacao}${n.ligacoes.length ? ` — ligações: ${n.ligacoes.join('; ')}` : ''}`));
      const alem = x[`${tipo}Alem`];
      md.push(`- ${alemDe} além do gabarito: ${alem.length ? alem.map((a) => `${a.codigo} — ${a.titulo}`).join('; ') : 'nenhum'}`, '');
    }
    const t = x.conferenciaTexto;
    md.push(`**Texto da IA:** justificativa com ${t.frasesJustificativa} frase(s); ${t.itensAvaliar} item(ns) em "o que ainda convém avaliar"` +
      `${t.semMotivo.length ? `; sem motivo (completados pelo banco): ${t.semMotivo.join(', ')}` : ''}` +
      `${t.numerosForaDoCaso.length ? `; números que não estão no caso: ${t.numerosForaDoCaso.join(', ')}` : ''}` +
      `${t.codigosForaDosCandidatos.length ? `; códigos citados fora dos candidatos: ${t.codigosForaDosCandidatos.join(', ')}` : ''}.`, '');
    if (x.avisos.length) md.push(`**Avisos da conferência:** ${x.avisos.join('; ')}`, '');
    md.push('**Resposta completa do Belnomy:**', '', x.textoResposta, '', '---', '');
  }
  return md.join('\n');
}

// Sem chamar a IA: diz se cada NOC/NIC esperado está ligado aos diagnósticos esperados ou ao plano de uma condição do caso.
async function tetoDasLigacoes(caso) {
  const banco = await situacaoNoBanco(caso, []);
  const condicoes = await condicoesDoCaso(caso.texto);
  const plano = (await pool.query(
    `SELECT r.codigo AS noc, i.codigo AS nic FROM condicao_resultado_intervencao t
     JOIN resultados r ON r.id = t.resultado_id LEFT JOIN intervencoes i ON i.id = t.intervencao_id WHERE t.condicao_id = ANY($1)`,
    [condicoes.map((c) => c.id)])).rows;
  const conferir = (tipo) => caso[tipo].map((codigo) => {
    const item = banco[tipo].find((x) => x.codigo === codigo);
    const ligs = banco.ligacoes[tipo].esperados.filter((l) => l.codigo === codigo);
    const noPlano = plano.some((p) => p[tipo] === codigo);
    let situacao = 'sem ligação';
    if (!item) situacao = 'não existe no banco';
    else if (ligs.length) situacao = 'ligado ao diagnóstico esperado';
    else if (noPlano) situacao = 'só no plano da condição clínica';
    return {
      codigo, titulo: item ? item.titulo : '', situacao, noPlano,
      ligacoes: ligs.map((l) => `${l.diagnostico} (${l.papel ? `${l.papel}, ` : ''}${rotuloOrigem(l.origem)})`),
    };
  });
  return { caso, condicoes: condicoes.map((c) => c.nome), noc: conferir('noc'), nic: conferir('nic') };
}

// Modo --so-ligacoes: mostra o teto de NOC/NIC que a base permite alcançar em cada caso, sem depender do modelo.
async function relatorioDasLigacoes() {
  const resultados = [];
  for (const caso of casos) resultados.push(await tetoDasLigacoes(caso));
  const alcancavel = (x) => x.situacao === 'ligado ao diagnóstico esperado' || x.situacao === 'só no plano da condição clínica';
  const linhas = [];
  const total = { noc: [0, 0], nic: [0, 0] };
  for (const x of resultados) {
    linhas.push(`Caso ${x.caso.id}: ${x.caso.nome}${x.condicoes.length ? ` (condição do livro encontrada no texto: ${x.condicoes.join(', ')})` : ''}`);
    for (const tipo of ['noc', 'nic']) {
      for (const n of x[tipo]) {
        linhas.push(`  ${tipo.toUpperCase()} ${n.codigo} ${n.titulo}: ${n.situacao}${n.ligacoes.length ? ` [${n.ligacoes.join('; ')}]` : ''}${n.noPlano && n.ligacoes.length ? ' [também no plano da condição]' : ''}`);
        total[tipo][0] += alcancavel(n) ? 1 : 0;
        total[tipo][1] += 1;
      }
    }
  }
  const cabecalho = [
    `Teto das ligações (ligações complementares: ${ignorarOrigens.length ? 'não' : 'sim'}): se a IA escolher os diagnósticos esperados, a base permite sugerir`,
    `  NOC esperados: ${pct(...total.noc)}`,
    `  NIC esperadas: ${pct(...total.nic)}`,
  ];
  [...cabecalho, '', ...linhas].forEach((l) => console.log(l));
  const pasta = path.join(__dirname, 'resultados');
  fs.mkdirSync(pasta, { recursive: true });
  const nome = `ligacoes-${ignorarOrigens.length ? 'so-livro' : 'com-complementares'}`;
  fs.writeFileSync(path.join(pasta, `${nome}.md`), ['# Teto das ligações do gabarito', '', ...cabecalho, '', ...linhas].join('\n'));
  fs.writeFileSync(path.join(pasta, `${nome}.json`), JSON.stringify({ total, resultados }, null, 2));
  console.log(`\nSalvo em scripts/resultados/${nome}.md`);
}

async function main() {
  if ('banco' in args) casos = [...casos, ...(await casosDoBanco())];
  if (!casos.length) { console.log('Nenhum caso encontrado.'); return; }
  if ('so-ligacoes' in args) { await relatorioDasLigacoes(); return; }
  const configuracao = {
    data: new Date().toISOString(),
    rotulo: args.rotulo || '',
    modeloChat: config.ia.modeloChat,
    modeloEmbedding: config.ia.modeloEmbedding,
    contexto: config.ia.contexto,
    exemplos: usarExemplos,
    complementares: !ignorarOrigens.length,
    ajustes: Object.fromEntries(['LIMIAR_COBERTURA', 'LIMIAR_CONDICAO_ASSOCIADA', 'PESO_CONDICAO_ASSOCIADA', 'MAX_CANDIDATOS',
      'LIMITE_NOC_POR_DIAGNOSTICO', 'LIMITE_NIC_POR_DIAGNOSTICO', 'LIMIAR_EXEMPLO', 'LIMIAR_CANDIDATO_EXEMPLO', 'LIMIAR_EXEMPLO_CASO_INTEIRO',
      'MAX_EXEMPLOS', 'BUSCA_LEXICA', 'SIM_LEXICA_TOTAL', 'SIM_LEXICA_PARCIAL', 'LIMIAR_FORTE', 'LIMIAR_MODERADA', 'IA_PENSAR', 'IA_VOTOS']
      .filter((k) => process.env[k]).map((k) => [k, process.env[k]])),
    casos: casos.map((c) => c.id),
  };

  const resultados = [];
  for (const caso of casos) {
    process.stdout.write(`Caso ${caso.id} (${caso.nome})... `);
    const x = await avaliar(caso);
    console.log(x.erro ? `erro: ${x.erro}` : `${x.segundos.toFixed(1)} s`);
    resultados.push(x);
  }

  const resumo = resumir(resultados);
  const nomes = [...new Set(resultados.map((x) => x.conjunto))];
  const porConjunto = nomes.length > 1 ? Object.fromEntries(nomes.map((n) => [n, resumir(resultados.filter((x) => x.conjunto === n))])) : {};
  const comparacao = args.comparar ? comparar(resultados, args.comparar) : null;

  console.log(`\nRESUMO (exemplos: ${usarExemplos ? 'sim' : 'não'}; ligações complementares: ${ignorarOrigens.length ? 'não' : 'sim'})`);
  linhasResumo(resumo).forEach((l) => console.log(`  ${l}`));
  for (const [nome, s] of Object.entries(porConjunto)) {
    console.log(`\n  Conjunto ${nome}:`);
    linhasResumo(s).forEach((l) => console.log(`    ${l}`));
  }
  if (!ignorarOrigens.length) console.log('  Atenção: as ligações complementares vieram destes mesmos casos; para medir só o livro, rode de novo com --sem-complementares.');
  if (comparacao) { console.log(''); comparacao.forEach((l) => console.log(l)); }
  resultados.forEach((x) => linhasCaso(x).forEach((l) => console.log(l)));

  const pasta = path.join(__dirname, 'resultados');
  fs.mkdirSync(pasta, { recursive: true });
  const agora = new Date(configuracao.data);
  const dois = (n) => String(n).padStart(2, '0');
  const carimbo = `${agora.getFullYear()}-${dois(agora.getMonth() + 1)}-${dois(agora.getDate())}-${dois(agora.getHours())}-${dois(agora.getMinutes())}`;
  const nome = `avaliacao-${carimbo}${configuracao.rotulo ? `-${configuracao.rotulo.replace(/[^\p{L}\p{N}_-]+/gu, '-')}` : ''}`;
  fs.writeFileSync(path.join(pasta, `${nome}.md`), relatorio(configuracao, resumo, porConjunto, resultados, comparacao));
  fs.writeFileSync(path.join(pasta, `${nome}.json`), JSON.stringify({ configuracao, resumo, porConjunto, resultados }, null, 2));
  console.log(`\nRelatório salvo em scripts/resultados/${nome}.md (e .json, para usar com --comparar)`);
}

main()
  .catch((e) => { console.error('\nErro:', e.message); process.exitCode = 1; })
  .finally(() => pool.end());
