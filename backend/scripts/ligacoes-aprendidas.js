// Lista os NOC e NIC que os revisores marcaram nos casos revisados e que ainda não estão ligados ao diagnóstico do caso.
// Não muda o banco: gera um arquivo SQL com as ligações sugeridas (origem 'caso validado') para você conferir e rodar.
// Uso (na pasta backend):  node scripts/ligacoes-aprendidas.js              (todas as sugestões)
//                          node scripts/ligacoes-aprendidas.js --minimo=2   (só as que apareceram em 2 casos ou mais)
const fs = require('fs');
const path = require('path');
const pool = require('../src/db');

const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const [chave, ...resto] = a.replace(/^--/, '').split('=');
  return [chave, resto.join('=')];
}));
const MINIMO = Number(args.minimo || 1);

async function main() {
  const casos = (await pool.query(
    "SELECT codigo_externo, prioritario, secundarios, noc, nic FROM casos_validados WHERE ativo AND origem = 'revisao' ORDER BY id")).rows;
  if (!casos.length) { console.log('Ainda não há casos revisados no app.'); return; }
  const ligado = async (tabela, coluna, alvo, diag, codigo) => (await pool.query(
    `SELECT 1 FROM ${tabela} l JOIN diagnosticos d ON d.id = l.diagnostico_id JOIN ${alvo} x ON x.id = l.${coluna}
     WHERE d.codigo = ANY($1) AND x.codigo = $2 LIMIT 1`, [diag, codigo])).rows.length > 0;
  const sugestoes = new Map();
  for (const c of casos) {
    const diags = [c.prioritario, ...c.secundarios];
    for (const [tipo, lista, tabela, coluna, alvo] of [['NOC', c.noc, 'diagnostico_resultado', 'resultado_id', 'resultados'], ['NIC', c.nic, 'diagnostico_intervencao', 'intervencao_id', 'intervencoes']]) {
      for (const codigo of lista) {
        if (await ligado(tabela, coluna, alvo, diags, codigo)) continue;
        const chave = `${tipo}|${c.prioritario}|${codigo}`;
        if (!sugestoes.has(chave)) sugestoes.set(chave, { tipo, diagnostico: c.prioritario, codigo, casos: [] });
        sugestoes.get(chave).casos.push(c.codigo_externo);
      }
    }
  }
  const lista = [...sugestoes.values()].filter((s) => s.casos.length >= MINIMO).sort((a, b) => b.casos.length - a.casos.length);
  const pasta = path.join(__dirname, 'resultados');
  fs.mkdirSync(pasta, { recursive: true });
  if (!lista.length) {
    fs.writeFileSync(path.join(pasta, 'ligacoes-aprendidas.sql'), '-- Nenhuma ligação nova sugerida: tudo o que os revisores marcaram já está ligado.\n');
    console.log('Nenhuma ligação nova sugerida: tudo o que os revisores marcaram já está ligado.');
    return;
  }
  const titulos = new Map((await pool.query(
    'SELECT codigo, titulo FROM diagnosticos UNION ALL SELECT \'NOC\' || codigo, titulo FROM resultados UNION ALL SELECT \'NIC\' || codigo, titulo FROM intervencoes')).rows.map((r) => [r.codigo, r.titulo]));
  const sql = [
    '-- Ligações sugeridas pelos casos revisados no Belnomy. Confira cada uma antes de rodar.',
    '-- Elas entram como origem \'caso validado\' (e papel \'complementar\' nas NIC), como as da migração 008.',
    '-- A sugestão liga o NOC/NIC ao diagnóstico PRIORITÁRIO do caso; se for de um secundário, troque o código.',
    '',
  ];
  for (const s of lista) {
    const desc = `${s.tipo} ${s.codigo} — ${titulos.get(`${s.tipo}${s.codigo}`) || ''} para ${s.diagnostico} — ${titulos.get(s.diagnostico) || ''}`;
    console.log(`${s.casos.length} caso(s): ${desc}`);
    sql.push(`-- ${desc} (${s.casos.length} caso(s): ${s.casos.join(', ')})`);
    if (s.tipo === 'NOC') {
      sql.push(`INSERT INTO diagnostico_resultado (diagnostico_id, resultado_id, origem)
SELECT d.id, r.id, 'caso validado' FROM diagnosticos d, resultados r WHERE d.codigo = '${s.diagnostico}' AND r.codigo = '${s.codigo}'
  AND NOT EXISTS (SELECT 1 FROM diagnostico_resultado x WHERE x.diagnostico_id = d.id AND x.resultado_id = r.id);`, '');
    } else {
      sql.push(`INSERT INTO diagnostico_intervencao (diagnostico_id, intervencao_id, papel, origem)
SELECT d.id, i.id, 'complementar', 'caso validado' FROM diagnosticos d, intervencoes i WHERE d.codigo = '${s.diagnostico}' AND i.codigo = '${s.codigo}'
  AND NOT EXISTS (SELECT 1 FROM diagnostico_intervencao x WHERE x.diagnostico_id = d.id AND x.intervencao_id = i.id);`, '');
    }
  }
  fs.writeFileSync(path.join(pasta, 'ligacoes-aprendidas.sql'), sql.join('\n'));
  console.log(`\n${lista.length} sugestão(ões) salvas em scripts/resultados/ligacoes-aprendidas.sql. Confira e rode no pgAdmin as que fizerem sentido.`);
}

main()
  .catch((e) => { console.error('\nErro:', e.message); process.exitCode = 1; })
  .finally(() => pool.end());
