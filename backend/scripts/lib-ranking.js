
const DIAS = { dia: 1, semana: 7, mes: 30, ano: 365 };

function paraDias(texto) {
  if (!texto) return null;
  const m = String(texto).toLowerCase().match(/(\d+)\s*(dia|semana|mes|ano)/);
  return m ? Number(m[1]) * DIAS[m[2]] : null;
}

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

function pesoCategoria(categoria) {
  if (categoria === 'Com foco no problema') return 1.0;
  if (categoria === 'Potencial para deteriorar') return 0.6;
  return 0.4;
}

function rrf(listas, k = 10) {
  const pontos = new Map();
  for (const lista of listas) {
    lista.forEach((id, i) => pontos.set(id, (pontos.get(id) || 0) + 1 / (k + i + 1)));
  }
  return pontos;
}

module.exports = { paraDias, fatorIdade, pesoCategoria, rrf };
