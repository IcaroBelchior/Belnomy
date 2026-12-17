// Funções de texto usadas para ler os pedidos: normalização, radicais, trigramas, siglas e negação.

const semAcento = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '');

// Texto em minúsculas, sem acento e só com letras, números e espaços simples.
function normalizar(s) {
  return semAcento(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

const PARADAS = new Set(('a o as os um uma uns umas de da do das dos em no na nos nas num numa ao aos e ou com sem por para pelo pela ' +
  'pelos pelas que se seu sua seus suas sobre entre ate como mais menos muito pouco ja nao ser ter tem ha este esta esse essa isso ' +
  'aquele aquela lhe ele ela eles elas paciente apresenta apresentando relata refere').split(' '));

// Radicais que aparecem em muitas características e não identificam nenhuma sozinhos.
const GENERICOS = new Set(['alter', 'dimin', 'aumen', 'preju', 'relat', 'verba', 'prese', 'evide', 'inade', 'exces', 'nivel', 'padra', 'capac']);

// Radicais de conteúdo do texto: palavras sem acento, sem palavras vazias e cortadas em 5 letras.
function radicais(s) {
  const r = new Set();
  for (const p of normalizar(s).split(' ')) {
    if (p.length < 3 || PARADAS.has(p) || /\d/.test(p)) continue;
    r.add(p.slice(0, 5));
  }
  return r;
}

const SIM_LEXICA_TOTAL = Number(process.env.SIM_LEXICA_TOTAL || 0.85);
const SIM_LEXICA_PARCIAL = Number(process.env.SIM_LEXICA_PARCIAL || 0.75);

// Semelhança por palavras: alta quando as palavras de conteúdo da característica estão no achado (as genéricas valem meio ponto).
function similaridadeLexica(radicaisAchado, radicaisCaracteristica) {
  let total = 0;
  let casado = 0;
  let casadasConteudo = 0;
  for (const r of radicaisCaracteristica) {
    const peso = GENERICOS.has(r) ? 0.5 : 1;
    total += peso;
    if (!radicaisAchado.has(r)) continue;
    casado += peso;
    if (peso === 1) casadasConteudo++;
  }
  if (!total || !casadasConteudo) return 0;
  if (casado === total) return SIM_LEXICA_TOTAL;
  if (casadasConteudo >= 2 && casado / total >= 0.6) return SIM_LEXICA_PARCIAL;
  return 0;
}

// Conjunto de trigramas de letras do texto normalizado.
function trigramas(s) {
  const t = ` ${normalizar(s)} `;
  const r = new Set();
  for (let i = 0; i < t.length - 2; i++) r.add(t.slice(i, i + 3));
  return r;
}

// Coeficiente de Dice entre dois conjuntos de trigramas (0 a 1).
function dice(a, b) {
  if (!a.size || !b.size) return 0;
  let comum = 0;
  for (const x of a) if (b.has(x)) comum++;
  return (2 * comum) / (a.size + b.size);
}

const SIGLAS = {
  HAS: 'hipertensão arterial sistêmica', DM: 'diabetes mellitus', DM1: 'diabetes mellitus tipo 1', DM2: 'diabetes mellitus tipo 2',
  ICC: 'insuficiência cardíaca congestiva', IC: 'insuficiência cardíaca', IAM: 'infarto agudo do miocárdio', DPOC: 'doença pulmonar obstrutiva crônica',
  AVC: 'acidente vascular cerebral', AVE: 'acidente vascular encefálico', AIT: 'ataque isquêmico transitório', TCE: 'traumatismo cranioencefálico',
  IRA: 'insuficiência renal aguda', IRC: 'insuficiência renal crônica', DRC: 'doença renal crônica', ITU: 'infecção do trato urinário',
  TVP: 'trombose venosa profunda', TEP: 'tromboembolismo pulmonar', EAP: 'edema agudo de pulmão', PAC: 'pneumonia adquirida na comunidade',
  ICS: 'infecção de corrente sanguínea', ITB: 'infecção do trato biliar', HDA: 'hemorragia digestiva alta', HDB: 'hemorragia digestiva baixa',
  PA: 'pressão arterial', FC: 'frequência cardíaca', FR: 'frequência respiratória', Tax: 'temperatura axilar', TAX: 'temperatura axilar',
  SpO2: 'saturação de oxigênio', SPO2: 'saturação de oxigênio', SatO2: 'saturação de oxigênio', HGT: 'glicemia capilar',
  MMII: 'membros inferiores', MMSS: 'membros superiores', MID: 'membro inferior direito', MIE: 'membro inferior esquerdo',
  MSD: 'membro superior direito', MSE: 'membro superior esquerdo', MV: 'murmúrio vesicular', RHA: 'ruídos hidroaéreos',
  BEG: 'bom estado geral', REG: 'regular estado geral', MEG: 'mau estado geral', LOTE: 'lúcido e orientado no tempo e no espaço',
  SVD: 'sonda vesical de demora', SVA: 'sonda vesical de alívio', SNE: 'sonda nasoenteral', SNG: 'sonda nasogástrica',
  AVP: 'acesso venoso periférico', CVC: 'cateter venoso central', VNI: 'ventilação não invasiva', VM: 'ventilação mecânica',
  IOT: 'intubação orotraqueal', TOT: 'tubo orotraqueal', TQT: 'traqueostomia', CN: 'cateter nasal', O2: 'oxigênio',
  PO: 'pós-operatório', POI: 'pós-operatório imediato', RN: 'recém-nascido', UTI: 'unidade de terapia intensiva',
  ECG: 'eletrocardiograma', RX: 'radiografia', TC: 'tomografia computadorizada', EVA: 'escala visual analógica de dor',
  ATB: 'antibiótico', BH: 'balanço hídrico', PVC: 'pressão venosa central', TEC: 'tempo de enchimento capilar',
  AA: 'ar ambiente', DE: 'diagnóstico de enfermagem', PS: 'pronto-socorro', ACM: 'a critério médico',
  irpm: 'incursões respiratórias por minuto', bpm: 'batimentos por minuto', mmHg: 'milímetros de mercúrio',
};
const REGEX_SIGLAS = new RegExp(`(?<![\\p{L}\\d])(${Object.keys(SIGLAS).sort((a, b) => b.length - a.length).join('|')})(?![\\p{L}\\d])`, 'gu');

// Siglas conhecidas que aparecem no texto, com o significado.
function siglasNoTexto(texto) {
  const vistas = new Map();
  for (const [, s] of String(texto).matchAll(REGEX_SIGLAS)) if (!vistas.has(s)) vistas.set(s, SIGLAS[s]);
  return [...vistas.entries()].map(([sigla, significado]) => ({ sigla, significado }));
}

// Texto com cada sigla conhecida seguida do significado (ex.: "MMII (membros inferiores)").
function expandirSiglas(texto) {
  return String(texto).replace(REGEX_SIGLAS, (s) => `${s} (${SIGLAS[s]})`);
}

const NEGACAO = /\b(sem|nega|negou|negando|nao tem|nao possui|nao apresenta|nao ha|ausencia de|ausente|nenhum|nenhuma)\s+([^|\s]+\s+){0,3}$/;

// Texto normalizado que guarda a pontuação como "|", para a negação não passar de uma frase para outra.
const comPontuacao = (s) => semAcento(s).toLowerCase().replace(/[,;.:!?()\n]+/g, ' | ').replace(/[^a-z0-9|]+/g, ' ').replace(/\s+/g, ' ').trim();
const NEGATIVOS_IMPLICITOS = {
  afebril: 'febre', eupneico: 'dispneia', eupneica: 'dispneia', acianotico: 'cianose', acianotica: 'cianose',
  anicterico: 'icterícia', anicterica: 'icterícia', normotenso: 'hipertensão', normotensa: 'hipertensão',
  normocardico: 'taquicardia', normocardica: 'taquicardia', indolor: 'dor',
};

// Diz se todas as vezes que o termo aparece no texto ele vem negado (ex.: "nega dor torácica"), sem passar da vírgula ou do ponto.
function negadoNoTexto(texto, termo) {
  const t = normalizar(termo);
  if (!t) return false;
  const alvo = ` ${comPontuacao(texto)} `;
  let pos = alvo.indexOf(` ${t} `);
  if (pos < 0) return false;
  while (pos >= 0) {
    if (!NEGACAO.test(alvo.slice(Math.max(0, pos - 50), pos + 1))) return false;
    pos = alvo.indexOf(` ${t} `, pos + 1);
  }
  return true;
}

// Achados que o texto nega por palavras como "afebril" e "eupneico".
function negadosImplicitos(textoNormalizado) {
  const palavras = new Set(textoNormalizado.split(' '));
  return [...new Set(Object.entries(NEGATIVOS_IMPLICITOS).filter(([p]) => palavras.has(p)).map(([, achado]) => achado))];
}

module.exports = {
  normalizar, radicais, similaridadeLexica, trigramas, dice, siglasNoTexto, expandirSiglas, negadoNoTexto, negadosImplicitos, NEGACAO,
};
