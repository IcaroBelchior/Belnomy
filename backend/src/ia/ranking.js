const DIAS = { dia: 1, semana: 7, mes: 30, ano: 365 };

// Converte "28 dias" ou "10 anos" em dias (ou null).
function paraDias(texto) {
  if (!texto) return null;
  const m = String(texto).toLowerCase().match(/(\d+)\s*(dia|semana|mes|ano)/);
  return m ? Number(m[1]) * DIAS[m[2]] : null;
}

// Peso do diagnóstico pela faixa etária (0 quando a idade do paciente está fora dela).
function fatorIdade(meta, idadeAnos) {
  const min = paraDias(meta.idade_min);
  const max = paraDias(meta.idade_max);
  if (min === null && max === null) return 1;
  if (idadeAnos > 0) {
    const dias = idadeAnos * 365;
    if ((max !== null && dias > max) || (min !== null && dias < min)) return 0;
    return 1;
  }
  if (max !== null && max <= 18 * 365) return 0.3;
  return 0.7;
}

// Peso pela categoria: foco no problema > risco > promoção da saúde.
function pesoCategoria(categoria) {
  if (categoria === 'Com foco no problema') return 1.0;
  if (categoria === 'Potencial para deteriorar') return 0.6;
  return 0.4;
}

// Funde listas ordenadas de ids pela posição (Reciprocal Rank Fusion), com peso opcional por lista.
function rrf(listas, k = 10, pesos = []) {
  const pontos = new Map();
  listas.forEach((lista, n) => {
    const peso = pesos[n] === undefined ? 1 : pesos[n];
    lista.forEach((id, i) => pontos.set(id, (pontos.get(id) || 0) + peso / (k + i + 1)));
  });
  return pontos;
}

module.exports = { paraDias, fatorIdade, pesoCategoria, rrf };
