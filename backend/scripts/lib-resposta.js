// Monta a resposta final a partir da DECISÃO do modelo (JSON), de forma determinística:
// títulos, papéis e ligações vêm do banco; o modelo só escolhe e justifica.
// Garante: cada candidato aparece uma vez, NOC/NIC só se estiverem ligados aos diagnósticos escolhidos.

function montarResposta(decisao, dados) {
  const avisos = [];
  const porCodigo = new Map(dados.map((d) => [d.codigo, d]));
  const prior = porCodigo.get(decisao.prioritario);
  if (!prior) throw new Error('Diagnóstico prioritário inválido na decisão do modelo.');

  const vistos = new Set([prior.codigo]);
  const avaliacao = [];
  for (const a of decisao.avaliacao || []) {
    if (!porCodigo.has(a.codigo) || vistos.has(a.codigo)) {
      avisos.push(`avaliação duplicada ou inválida ignorada (${a.codigo})`);
      continue;
    }
    vistos.add(a.codigo);
    avaliacao.push({ codigo: a.codigo, decisao: a.decisao, motivo: a.motivo });
  }
  for (const d of dados) {
    if (!vistos.has(d.codigo)) {
      avaliacao.push({ codigo: d.codigo, decisao: 'descartado', motivo: 'o modelo não avaliou este candidato' });
      avisos.push(`candidato sem avaliação do modelo (${d.codigo})`);
    }
  }
  const aplicaveis = avaliacao.filter((a) => a.decisao === 'aplicavel');
  const descartados = avaliacao.filter((a) => a.decisao !== 'aplicavel');
  const selecionados = [prior, ...aplicaveis.map((a) => porCodigo.get(a.codigo))];

  const nocs = [];
  for (const cod of decisao.noc || []) {
    if (nocs.some((n) => n.codigo === cod)) continue;
    const ligados = selecionados.filter((d) => d.noc.some((x) => x.codigo === cod));
    if (!ligados.length) { avisos.push(`NOC ${cod} removido (não ligado aos diagnósticos escolhidos)`); continue; }
    nocs.push({ codigo: cod, titulo: ligados[0].noc.find((x) => x.codigo === cod).titulo, ligados: ligados.map((d) => d.codigo) });
  }

  const nics = [];
  for (const cod of decisao.nic || []) {
    if (nics.some((n) => n.codigo === cod)) continue;
    const ligacoes = selecionados
      .map((d) => ({ d, x: d.nic.find((y) => y.codigo === cod) }))
      .filter((l) => l.x);
    if (!ligacoes.length) { avisos.push(`NIC ${cod} removida (não ligada aos diagnósticos escolhidos)`); continue; }
    nics.push({ codigo: cod, titulo: ligacoes[0].x.titulo, papeis: ligacoes.map((l) => `${l.x.papel} em ${l.d.codigo}`) });
  }

  if (!nocs.length) {
    prior.noc.slice(0, 3).forEach((x) => nocs.push({ codigo: x.codigo, titulo: x.titulo, ligados: [prior.codigo] }));
    avisos.push('nenhum NOC válido escolhido pelo modelo; usadas as ligações do diagnóstico prioritário');
  }
  if (!nics.length) {
    prior.nic.slice(0, 4).forEach((x) => nics.push({ codigo: x.codigo, titulo: x.titulo, papeis: [`${x.papel} em ${prior.codigo}`] }));
    avisos.push('nenhuma NIC válida escolhida pelo modelo; usadas as ligações do diagnóstico prioritário');
  }

  const L = [];
  L.push(`**Diagnóstico prioritário:** ${prior.codigo} — ${prior.titulo}`);
  L.push(decisao.justificativa || '');
  L.push('');
  L.push('**Outros diagnósticos aplicáveis:**');
  L.push(...(aplicaveis.length ? aplicaveis.map((a) => `- ${a.codigo} — ${porCodigo.get(a.codigo).titulo}: ${a.motivo}`) : ['- nenhum']));
  L.push('');
  L.push('**Candidatos descartados:**');
  L.push(...(descartados.length ? descartados.map((a) => `- ${a.codigo} — ${porCodigo.get(a.codigo).titulo}: ${a.motivo}`) : ['- nenhum']));
  L.push('');
  L.push('**NOC sugeridos:**');
  L.push(...nocs.map((n) => `- ${n.codigo} — ${n.titulo} (ligado a ${n.ligados.join(', ')})`));
  L.push('');
  L.push('**NIC sugeridas:**');
  L.push(...nics.map((n) => `- ${n.codigo} — ${n.titulo} (${n.papeis.join('; ')})`));
  L.push('');
  L.push('**O que ainda convém avaliar:**');
  L.push(...((decisao.avaliar || []).length ? decisao.avaliar.map((x) => `- ${x}`) : ['- sem sugestões']));
  L.push('');
  L.push('Apoio ao estudo; a decisão final é do enfermeiro.');
  return { texto: L.join('\n'), avisos };
}

module.exports = { montarResposta };
