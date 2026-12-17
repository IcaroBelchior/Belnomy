const { rotuloOrigem } = require('./ligacoes');

const MIN_NOC_PRIORITARIO = 2;
const MIN_NIC_PRIORITARIO = 2;
const ORDEM = {
  completo: ['aviso', 'problema', 'prioritario', 'aplicaveis', 'descartados', 'negados', 'condicao', 'noc', 'nic', 'avaliar'],
  prioritario: ['aviso', 'problema', 'prioritario', 'avaliar'],
  diagnosticos: ['aviso', 'problema', 'prioritario', 'aplicaveis', 'descartados', 'negados', 'avaliar'],
  noc: ['aviso', 'prioritarioCurto', 'condicao', 'noc', 'avaliar'],
  nic: ['aviso', 'prioritarioCurto', 'condicao', 'nic', 'avaliar'],
  risco: ['aviso', 'problema', 'risco', 'prioritario', 'aplicaveis', 'descartados', 'negados', 'condicao', 'noc', 'nic', 'avaliar'],
};

// Confere a decisão dos diagnósticos: cada candidato numa seção só, evidências só do próprio candidato e aplicável só com achado correspondente.
function conferirDecisao(decisao, candidatos, evidencias) {
  const avisos = [];
  const porCodigo = new Map(candidatos.map((d) => [d.codigo, d]));
  const prior = porCodigo.get(decisao.prioritario);
  if (!prior) throw new Error('Diagnóstico prioritário inválido na decisão do modelo.');
  const vistos = new Set();
  const avaliacao = [];
  for (const a of decisao.avaliacao || []) {
    if (!porCodigo.has(a.codigo) || vistos.has(a.codigo)) {
      avisos.push(`avaliação duplicada ou inválida ignorada (${a.codigo})`);
      continue;
    }
    vistos.add(a.codigo);
    const ids = [...new Set(a.evidencias || [])];
    const validas = ids.filter((id) => evidencias.has(id) && evidencias.get(id).candidato === a.codigo);
    if (validas.length < ids.length) avisos.push(`evidências de outro candidato ignoradas em ${a.codigo}`);
    let decisaoFinal = a.decisao;
    let motivo = String(a.motivo || '').trim();
    if (a.codigo === prior.codigo) {
      if (a.decisao !== 'aplicavel') avisos.push(`o modelo escolheu como prioritário um candidato que tinha descartado (${a.codigo})`);
      decisaoFinal = 'aplicavel';
      if (!validas.length) avisos.push(`prioritário sem evidência marcada (${a.codigo})`);
    } else if (a.decisao === 'aplicavel' && !validas.length) {
      decisaoFinal = 'descartado';
      motivo = `${motivo} Nenhum achado do caso foi confirmado como correspondente às características dele.`.trim();
      avisos.push(`aplicável sem evidência passou a descartado (${a.codigo})`);
    }
    avaliacao.push({ codigo: a.codigo, decisao: decisaoFinal, motivo, evidencias: validas });
  }
  for (const d of candidatos) {
    if (!vistos.has(d.codigo)) {
      avaliacao.push({
        codigo: d.codigo, decisao: d.codigo === prior.codigo ? 'aplicavel' : 'descartado', evidencias: [],
        motivo: 'a IA não detalhou o motivo; confira as características definidoras dele com os achados do caso',
      });
      avisos.push(`candidato sem avaliação do modelo (${d.codigo})`);
    }
  }
  return { prior, avaliacao, avisos };
}

// Escreve "achado → característica" a partir do ID de evidência, sem texto do modelo.
function textoEvidencia(id, evidencias) {
  const e = evidencias.get(id);
  return `${e.achado} → ${e.rotulo} "${e.descricao}"`;
}

// Completa a lista escolhida com itens do diagnóstico prioritário até o mínimo, na ordem em que o banco os traz.
function completar(escolhidos, doPrioritario, minimo, avisos, tipo) {
  const ja = new Set(escolhidos.map((x) => x.codigo));
  let contagem = escolhidos.filter((x) => doPrioritario.some((y) => y.codigo === x.codigo)).length;
  const extras = [];
  for (const x of doPrioritario) {
    if (contagem >= minimo) break;
    if (ja.has(x.codigo)) continue;
    extras.push({ codigo: x.codigo, motivo: '' });
    contagem += 1;
  }
  if (extras.length) avisos.push(`${tipo} do prioritário completados pelo banco: ${extras.map((x) => x.codigo).join(', ')}`);
  return [...escolhidos, ...extras];
}

// Linhas sobre a edição anterior: título antigo ou diagnósticos retirados que o atual substitui.
function linhasEdicao(anteriores) {
  const linhas = [];
  const titulo = anteriores.filter((a) => a.tipo === 'título anterior');
  const substitui = anteriores.filter((a) => a.tipo !== 'título anterior');
  if (titulo.length) linhas.push(`_Na NANDA-I 2021-2023 este diagnóstico se chamava ${titulo.map((a) => `"${a.titulo_anterior}"`).join(' ou ')}._`);
  if (substitui.length) linhas.push(`_Substitui ${substitui.map((a) => `${a.titulo_anterior}${a.codigo_anterior ? ` (${a.codigo_anterior})` : ''}`).join(', ')}, retirado(s) na NANDA-I 2024-2026._`);
  return linhas;
}

// Monta a resposta final a partir das decisões do modelo, com títulos, ligações e evidências vindos do banco.
function montarResposta(decisao, escolha, ctx) {
  const { prior, avaliacao, avisos } = conferirDecisao(decisao, ctx.candidatos, ctx.evidencias);
  const titulo = (cod) => ctx.candidatos.find((d) => d.codigo === cod).titulo;
  const aplicaveis = avaliacao.filter((a) => a.decisao === 'aplicavel' && a.codigo !== prior.codigo);
  const descartados = avaliacao.filter((a) => a.decisao !== 'aplicavel');
  const avPrior = avaliacao.find((a) => a.codigo === prior.codigo);
  const selecionados = [prior.codigo, ...aplicaveis.map((a) => a.codigo)].filter((c) => ctx.links.has(c));

  const ligacoes = (cod, tipo) => selecionados.map((d) => ({ d, x: ctx.links.get(d)[tipo].find((y) => y.codigo === cod) })).filter((l) => l.x);
  const daCondicao = (cod, tipo) => ctx.condicoes.flatMap((c) => {
    if (tipo === 'noc') return c.nocs.some((n) => n.codigo === cod) ? [`plano para ${c.nome}`] : [];
    if (c.nocs.some((n) => n.principais.some((y) => y.codigo === cod))) return [`principal no plano para ${c.nome}`];
    return c.nocs.some((n) => n.sugeridas.some((y) => y.codigo === cod)) ? [`sugerida no plano para ${c.nome}`] : [];
  });
  const tituloDe = (cod, tipo) => {
    const l = ligacoes(cod, tipo)[0];
    if (l) return l.x.titulo;
    for (const c of ctx.condicoes) {
      for (const n of c.nocs) {
        if (tipo === 'noc' && n.codigo === cod) return n.titulo;
        const x = [...n.principais, ...n.sugeridas].find((y) => y.codigo === cod);
        if (tipo === 'nic' && x) return x.titulo;
      }
    }
    return null;
  };

  const linksPrior = ctx.links.get(prior.codigo) || { noc: [], nic: [] };
  let nocEsc = (escolha && escolha.noc) || [];
  let nicEsc = (escolha && escolha.nic) || [];
  if (!escolha) avisos.push('a escolha de NOC e NIC falhou; usadas as ligações do diagnóstico prioritário');
  const livroPrimeiro = (lista) => [...lista].sort((a, b) => (rotuloOrigem(a) === 'complementar') - (rotuloOrigem(b) === 'complementar'));
  nocEsc = completar(nocEsc, livroPrimeiro(linksPrior.noc), escolha ? MIN_NOC_PRIORITARIO : 3, avisos, 'NOC');
  const principaisPrior = linksPrior.nic.filter((x) => x.papel === 'principal');
  if (principaisPrior.length && !nicEsc.some((x) => principaisPrior.some((p) => p.codigo === x.codigo))) {
    nicEsc = [{ codigo: principaisPrior[0].codigo, motivo: '' }, ...nicEsc];
    avisos.push(`NIC principal do prioritário incluída pelo banco: ${principaisPrior[0].codigo}`);
  }
  nicEsc = completar(nicEsc, livroPrimeiro(linksPrior.nic), escolha ? MIN_NIC_PRIORITARIO : 4, avisos, 'NIC');

  const nocs = [];
  for (const { codigo, motivo } of nocEsc) {
    if (nocs.some((n) => n.codigo === codigo)) continue;
    const ligs = ligacoes(codigo, 'noc');
    const conds = daCondicao(codigo, 'noc');
    if (!ligs.length && !conds.length) { avisos.push(`NOC ${codigo} removido (não ligado aos diagnósticos escolhidos)`); continue; }
    nocs.push({ codigo, titulo: tituloDe(codigo, 'noc'), motivo: String(motivo || '').trim(), ligados: ligs.map((l) => l.d), origens: ligs.map((l) => rotuloOrigem(l.x)), condicoes: conds });
  }
  const nics = [];
  for (const { codigo, motivo } of nicEsc) {
    if (nics.some((n) => n.codigo === codigo)) continue;
    const ligs = ligacoes(codigo, 'nic');
    const conds = daCondicao(codigo, 'nic');
    if (!ligs.length && !conds.length) { avisos.push(`NIC ${codigo} removida (não ligada aos diagnósticos escolhidos)`); continue; }
    nics.push({
      codigo, titulo: tituloDe(codigo, 'nic'), motivo: String(motivo || '').trim(), condicoes: conds,
      papeis: ligs.map((l) => `${l.x.papel}${rotuloOrigem(l.x) === 'adaptado do livro' ? ' (adaptado)' : ''} em ${l.d}`),
      paraNoc: [...new Set(ligs.flatMap((l) => l.x.principalPara || []))],
    });
  }

  const descreverNoc = (n) => {
    const partes = [];
    if (n.ligados.length) partes.push(`${n.origens.every((o) => o === 'complementar') ? 'ligação complementar com' : 'ligado a'} ${n.ligados.join(', ')}`);
    partes.push(...n.condicoes);
    return `- ${n.codigo} — ${n.titulo} (${partes.join('; ')})${n.motivo ? `: ${n.motivo}` : ''}`;
  };
  const descreverNic = (n) => {
    const partes = [...n.papeis, ...n.condicoes];
    const noc = n.paraNoc.filter((c) => nocs.some((x) => x.codigo === c));
    if (noc.length) partes.push(`principal para o NOC ${noc.join(', ')}`);
    return `- ${n.codigo} — ${n.titulo} (${partes.join('; ')})${n.motivo ? `: ${n.motivo}` : ''}`;
  };

  const avaliar = (decisao.avaliar || []).map((x) => String(x).trim()).filter(Boolean);
  const problemaCentral = String(decisao.problema_central || '').trim();
  const justificativa = String(decisao.justificativa || '').trim();
  const negados = ctx.negados || [];
  const ehRisco = (cod) => (ctx.candidatos.find((d) => d.codigo === cod) || {}).categoria === 'Potencial para deteriorar';
  const riscos = [prior.codigo, ...aplicaveis.map((a) => a.codigo)].filter(ehRisco);
  const secoes = {
    aviso: ctx.poucosDados ? [`**Atenção:** o caso traz poucos dados. A análise abaixo é preliminar; colete os dados de "O que ainda convém avaliar" para confirmar.`, ''] : [],
    problema: problemaCentral ? [`**Problema central do caso:** ${problemaCentral}`, ''] : [],
    prioritario: [
      `**Diagnóstico prioritário:** ${prior.codigo} — ${prior.titulo}`, ...linhasEdicao(ctx.anteriores || []), '',
      ...(avPrior.evidencias.length ? ['**Achados do caso que sustentam o diagnóstico**', ...avPrior.evidencias.map((id) => `- ${textoEvidencia(id, ctx.evidencias)}`), ''] : []),
      justificativa, '',
    ],
    prioritarioCurto: [`**Diagnóstico prioritário:** ${prior.codigo} — ${prior.titulo}`, ''],
    risco: [
      '**Diagnósticos de risco**',
      ...(riscos.length ? riscos.map((c) => `- ${c} — ${titulo(c)}`) : ['- Nenhum diagnóstico de risco se aplicou entre os candidatos; veja os descartados abaixo.']), '',
    ],
    aplicaveis: [
      '**Outros diagnósticos aplicáveis**',
      ...(aplicaveis.length
        ? aplicaveis.map((a) => `- ${a.codigo} — ${titulo(a.codigo)}: ${a.motivo}${a.evidencias.length ? ` (${a.evidencias.map((id) => textoEvidencia(id, ctx.evidencias)).join('; ')})` : ''}`)
        : ['- Nenhum']), '',
    ],
    descartados: ['**Candidatos descartados**', ...(descartados.length ? descartados.map((a) => `- ${a.codigo} — ${titulo(a.codigo)}: ${a.motivo}`) : ['- Nenhum']), ''],
    negados: negados.length ? [`**Achados negados no caso:** ${negados.join('; ')} (não foram usados como evidência)`, ''] : [],
    condicao: ctx.condicoes.length ? [`**Condição clínica considerada:** ${ctx.condicoes.map((c) => c.nome).join(', ')} (planos de cuidado do livro de ligações NANDA-NOC-NIC)`, ''] : [],
    noc: ['**NOC sugeridos**', ...nocs.map(descreverNoc), ''],
    nic: ['**NIC sugeridas**', ...nics.map(descreverNic), ''],
    avaliar: ['**O que ainda convém avaliar**', ...(avaliar.length ? avaliar.map((x) => `- ${x}`) : ['- Sem sugestões'])],
  };
  const foco = ORDEM[ctx.foco] ? ctx.foco : 'completo';
  const L = ORDEM[foco].flatMap((nome) => secoes[nome]);
  if (foco !== 'completo' && foco !== 'risco') L.push('', '_Mostrei só a parte que você pediu. Se quiser a análise completa, com diagnósticos, NOC e NIC, é só pedir._');

  const comEvidencias = (a) => ({ codigo: a.codigo, titulo: titulo(a.codigo), motivo: a.motivo, evidencias: a.evidencias.map((id) => ({ id, ...ctx.evidencias.get(id) })) });
  const estrutura = {
    problemaCentral,
    prioritario: { codigo: prior.codigo, titulo: prior.titulo, evidencias: avPrior.evidencias.map((id) => ({ id, ...ctx.evidencias.get(id) })) },
    justificativa,
    aplicaveis: aplicaveis.map(comEvidencias),
    descartados: descartados.map((a) => ({ codigo: a.codigo, titulo: titulo(a.codigo), motivo: a.motivo })),
    condicoes: ctx.condicoes.map((c) => c.nome),
    noc: nocs,
    nic: nics,
    avaliar,
  };
  return { texto: L.join('\n').trim(), estrutura, avisos };
}

const TIPO_MUDANCA = { acrescentado: 'acrescentado', retirado: 'retirado', removido: 'retirado', alterado: 'alterado' };

// Resumo do que mudou entre duas análises do mesmo paciente: dados do caso, prioritário, diagnósticos, NOC e NIC.
function textoMudancas(anterior, nova, mudancasCaso = []) {
  const L = ['**O que mudou em relação à análise anterior**'];
  for (const m of mudancasCaso) L.push(`- No caso, ${TIPO_MUDANCA[m.tipo] || 'alterado'}: ${m.descricao}`);
  const pa = anterior.prioritario;
  const pn = nova.prioritario;
  L.push(pa.codigo === pn.codigo
    ? `- O diagnóstico prioritário continua ${pn.codigo} — ${pn.titulo}.`
    : `- O diagnóstico prioritário mudou de ${pa.codigo} — ${pa.titulo} para ${pn.codigo} — ${pn.titulo}.`);
  const diag = (e) => new Map([e.prioritario, ...e.aplicaveis].map((x) => [x.codigo, x.titulo]));
  const comparar = (antes, depois, rotulo) => {
    const entraram = [...depois.keys()].filter((c) => !antes.has(c));
    const sairam = [...antes.keys()].filter((c) => !depois.has(c));
    if (entraram.length) L.push(`- ${rotulo} que passaram a entrar: ${entraram.map((c) => `${c} — ${depois.get(c)}`).join('; ')}.`);
    if (sairam.length) L.push(`- ${rotulo} que saíram: ${sairam.map((c) => `${c} — ${antes.get(c)}`).join('; ')}.`);
    return entraram.length + sairam.length;
  };
  const porCodigo = (lista) => new Map((lista || []).map((x) => [x.codigo, x.titulo]));
  const total = comparar(diag(anterior), diag(nova), 'Diagnósticos')
    + comparar(porCodigo(anterior.noc), porCodigo(nova.noc), 'NOC')
    + comparar(porCodigo(anterior.nic), porCodigo(nova.nic), 'NIC');
  if (!total && pa.codigo === pn.codigo) L.push('- Os diagnósticos, NOC e NIC sugeridos continuam os mesmos.');
  return L.join('\n');
}

module.exports = { montarResposta, conferirDecisao, textoMudancas };
