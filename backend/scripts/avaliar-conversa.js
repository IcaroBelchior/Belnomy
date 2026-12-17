// Mede como a IA lê os pedidos no chat: classificação da mensagem, foco pedido, referências ("dele", "esse"),
// busca por nome e código, caso atualizado no "e se...", negações e códigos inventados nas respostas.
// Uso (na pasta backend):
//   node scripts/avaliar-conversa.js                    todos os cenários de perguntas-gabarito.json
//   node scripts/avaliar-conversa.js --cenario=p8       só um cenário
//   node scripts/avaliar-conversa.js --sem-respostas    não gera as respostas das perguntas (mais rápido)
// Os cenários com "caso" analisam antes o caso de mesmo id em casos-gabarito.json, como se o aluno tivesse mandado o caso primeiro.
const fs = require('fs');
const path = require('path');
const pool = require('../src/db');
const config = require('../src/config');
const { classificar, atualizarCaso, responderPergunta } = require('../src/ia/conversa');
const { analisarCaso, extrair } = require('../src/ia/analise');
const { catalogo } = require('../src/ia/catalogo');
const { normalizar } = require('../src/ia/texto');

const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const [chave, ...resto] = a.replace(/^--/, '').split('=');
  return [chave, resto.join('=')];
}));
const cenarios = JSON.parse(fs.readFileSync(path.join(__dirname, 'perguntas-gabarito.json'), 'utf8'))
  .filter((c) => !args.cenario || c.id === args.cenario);
const casos = JSON.parse(fs.readFileSync(path.join(__dirname, 'casos-gabarito.json'), 'utf8'));
const analises = new Map();

// Analisa (uma vez só) o caso que serve de conversa anterior para os cenários de continuação.
async function analiseDoCaso(id) {
  if (!analises.has(id)) {
    const caso = casos.find((c) => c.id === id);
    const r = await analisarCaso(caso.texto, { excluirExemplos: [`gabarito-${id}`] });
    analises.set(id, { caso, texto: r.texto, dados: { ...r.dados, caso: caso.texto } });
  }
  return analises.get(id);
}

const contem = (texto, trecho) => normalizar(texto).includes(normalizar(trecho));

// Roda um cenário e confere cada item esperado.
async function avaliar(c) {
  const cat = await catalogo();
  const conferencias = [];
  const conferir = (nome, ok, detalhe = '') => conferencias.push({ nome, ok: Boolean(ok), detalhe });
  const anterior = c.caso ? await analiseDoCaso(c.caso) : null;
  const historico = anterior ? [{ papel: 'usuario', conteudo: anterior.caso.texto }, { papel: 'ia', conteudo: anterior.texto, dados: anterior.dados }] : [];
  const e = c.esperado;
  const inicio = Date.now();
  const cls = await classificar(c.mensagem, Boolean(anterior));
  conferir('tipo', cls.tipo === e.tipo, `esperado ${e.tipo}, veio ${cls.tipo}`);
  if ('complementa' in e) conferir('complementa o caso', cls.complementa === e.complementa, `veio ${cls.complementa}`);
  if ('sobreAnalise' in e) conferir('sobre a análise', cls.sobreAnalise === e.sobreAnalise, `veio ${cls.sobreAnalise}`);
  if ('foco' in e) conferir('foco', cls.foco === e.foco, `esperado ${e.foco}, veio ${cls.foco}`);
  const saida = { classificacao: cls };

  if (cls.tipo === 'pergunta' && (e.contexto || e.contextoPrioritario || !('sem-respostas' in args))) {
    const r = await responderPergunta({
      pergunta: c.mensagem, historico, analiseAnterior: anterior ? anterior.dados : null,
      sobreAnalise: cls.sobreAnalise, foco: cls.foco, aoTexto: () => {},
    });
    const codigos = r.consultados.map((x) => {
      const item = cat.porId[x.tipo].get(x.id);
      return x.tipo === 'diagnostico' ? item.codigo : `${x.tipo}:${item.codigo}`;
    });
    for (const cod of e.contexto || []) conferir(`busca trouxe ${cod}`, codigos.includes(cod));
    if (e.contextoPrioritario) {
      const p = anterior.dados.estrutura.prioritario.codigo;
      conferir(`busca trouxe o prioritário da análise (${p})`, codigos.includes(p));
    }
    conferir('sem código inventado ou título trocado na resposta', !r.avisos.length, r.avisos.join('; '));
    Object.assign(saida, { resposta: r.texto, refeita: r.refeita, consultados: codigos, referencias: r.referencias, avisos: r.avisos });
  }

  if (cls.tipo === 'caso') {
    let caso = c.mensagem;
    if (anterior && cls.complementa) {
      const at = await atualizarCaso(anterior.caso.texto, c.mensagem);
      caso = at.caso;
      saida.casoAtualizado = caso;
      saida.mudancas = at.mudancas;
    }
    for (const t of e.casoContem || []) conferir(`caso atualizado contém "${t}"`, contem(caso, t));
    for (const t of e.casoNaoContem || []) conferir(`caso atualizado não contém "${t}"`, !contem(caso, t));
    if (e.negados || e.achadosNaoContem) {
      const ext = await extrair(caso);
      saida.achados = ext.achados;
      saida.negados = ext.negados;
      for (const t of e.negados || []) conferir(`"${t}" ficou entre os negados`, ext.negados.some((n) => contem(n, t)));
      for (const t of e.achadosNaoContem || []) conferir(`"${t}" não virou achado`, !ext.achados.some((a) => contem(a, t)));
    }
    if (e.poucosDados) {
      const r = await analisarCaso(caso, { foco: cls.foco });
      saida.resposta = r.texto;
      conferir('avisou que há poucos dados ou pediu mais dados', r.dados.tipo === 'pedido_dados' || r.dados.poucosDados);
    }
  }
  return { cenario: c, segundos: (Date.now() - inicio) / 1000, conferencias, ...saida };
}

async function main() {
  if (!cenarios.length) { console.log('Nenhum cenário encontrado.'); return; }
  const resultados = [];
  for (const c of cenarios) {
    process.stdout.write(`${c.id} (${c.nome})... `);
    try {
      const r = await avaliar(c);
      const falhas = r.conferencias.filter((x) => !x.ok);
      console.log(falhas.length ? `FALHOU: ${falhas.map((x) => `${x.nome}${x.detalhe ? ` (${x.detalhe})` : ''}`).join('; ')}` : 'ok');
      resultados.push(r);
    } catch (e) {
      console.log(`erro: ${e.message}`);
      resultados.push({ cenario: c, erro: e.message, conferencias: [] });
    }
  }
  const todas = resultados.flatMap((r) => r.conferencias);
  const cenariosOk = resultados.filter((r) => !r.erro && r.conferencias.every((x) => x.ok)).length;
  const resumo = [
    `Cenários sem nenhuma falha: ${cenariosOk} de ${resultados.length}`,
    `Conferências certas: ${todas.filter((x) => x.ok).length} de ${todas.length}`,
    `Respostas refeitas por código inventado: ${resultados.filter((r) => r.refeita).length}`,
  ];
  console.log(`\n${resumo.join('\n')}`);

  const md = [`# Avaliação da leitura dos pedidos (${new Date().toLocaleString('pt-BR')})`, '', `Modelo: ${config.ia.modeloChat}.`, '', '## Resumo', '', ...resumo.map((l) => `- ${l}`), ''];
  for (const r of resultados) {
    md.push(`## ${r.cenario.id}: ${r.cenario.nome}`, '', `**Mensagem:** ${r.cenario.mensagem}${r.cenario.caso ? ` (depois da análise do caso ${r.cenario.caso})` : ''}`, '');
    if (r.erro) { md.push(`**Erro:** ${r.erro}`, ''); continue; }
    md.push(`**Classificação:** ${JSON.stringify(r.classificacao)}`, '');
    md.push(...r.conferencias.map((x) => `- ${x.ok ? 'ok' : 'FALHOU'}: ${x.nome}${x.detalhe && !x.ok ? ` (${x.detalhe})` : ''}`), '');
    if (r.casoAtualizado) md.push(`**Caso atualizado:** ${r.casoAtualizado}`, '', `**Mudanças:** ${(r.mudancas || []).map((m) => `${m.tipo} ${m.descricao}`).join('; ')}`, '');
    if (r.achados) md.push(`**Achados:** ${r.achados.join('; ')}`, '', `**Negados:** ${r.negados.join('; ') || 'nenhum'}`, '');
    if (r.consultados) md.push(`**Itens consultados no banco:** ${r.consultados.join(', ')}`, '');
    if (r.resposta) md.push('**Resposta:**', '', r.resposta, '');
    md.push('---', '');
  }
  const pasta = path.join(__dirname, 'resultados');
  fs.mkdirSync(pasta, { recursive: true });
  const agora = new Date();
  const dois = (n) => String(n).padStart(2, '0');
  const nome = `conversa-${agora.getFullYear()}-${dois(agora.getMonth() + 1)}-${dois(agora.getDate())}-${dois(agora.getHours())}-${dois(agora.getMinutes())}`;
  fs.writeFileSync(path.join(pasta, `${nome}.md`), md.join('\n'));
  fs.writeFileSync(path.join(pasta, `${nome}.json`), JSON.stringify(resultados, null, 2));
  console.log(`\nRelatório salvo em scripts/resultados/${nome}.md`);
}

main()
  .catch((e) => { console.error('\nErro:', e.message); process.exitCode = 1; })
  .finally(() => pool.end());
