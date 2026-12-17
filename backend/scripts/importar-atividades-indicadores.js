// Importa as atividades das NIC (NIC 7ª) e os indicadores dos NOC (NOC 6ª) extraídos dos livros.
// Uso (na pasta backend):  node scripts/importar-atividades-indicadores.js             grava no banco
//                          node scripts/importar-atividades-indicadores.js --simular   só mostra o que faria
// Os arquivos nic-atividades.json e noc-indicadores.json ficam em backend/dados, fora do repositório,
// por causa dos direitos autorais dos livros. Pode rodar de novo: o conteúdo é trocado pelo dos arquivos.
const fs = require('fs');
const path = require('path');
const pool = require('../src/db');

const PASTA = path.join(__dirname, '..', 'dados');
const SIMULAR = process.argv.includes('--simular');

// Lê um arquivo da pasta de dados.
function ler(nome) {
  const caminho = path.join(PASTA, nome);
  if (!fs.existsSync(caminho)) {
    throw new Error(`não encontrei ${caminho}. Os dados extraídos dos livros não vêm no repositório; coloque o arquivo nessa pasta.`);
  }
  return JSON.parse(fs.readFileSync(caminho, 'utf8'));
}

// Cria as tabelas e os índices se o banco ainda não tiver.
async function garantirTabelas(c) {
  await c.query(`CREATE TABLE IF NOT EXISTS nic_atividades (
    id SERIAL PRIMARY KEY,
    intervencao_id INTEGER REFERENCES intervencoes(id) ON DELETE CASCADE,
    descricao TEXT NOT NULL,
    ordem INTEGER)`);
  await c.query(`CREATE TABLE IF NOT EXISTS noc_indicadores (
    id SERIAL PRIMARY KEY,
    resultado_id INTEGER REFERENCES resultados(id) ON DELETE CASCADE,
    codigo VARCHAR(6) UNIQUE NOT NULL,
    descricao TEXT NOT NULL)`);
  await c.query('CREATE INDEX IF NOT EXISTS nic_atividades_intervencao_idx ON nic_atividades (intervencao_id, ordem)');
  await c.query('CREATE INDEX IF NOT EXISTS noc_indicadores_resultado_idx ON noc_indicadores (resultado_id)');
}

// Troca as atividades de cada NIC do banco pelas do livro, na ordem do livro.
async function importarAtividades(c, dados) {
  const { rows } = await c.query('SELECT id, codigo FROM intervencoes ORDER BY codigo');
  const r = { nic: 0, atividades: 0, antes: 0, semDados: [] };
  r.antes = (await c.query('SELECT count(*)::int AS n FROM nic_atividades')).rows[0].n;
  for (const nic of rows) {
    const item = dados.intervencoes[nic.codigo];
    if (!item || !item.atividades.length) {
      r.semDados.push(nic.codigo);
      continue;
    }
    await c.query('DELETE FROM nic_atividades WHERE intervencao_id = $1', [nic.id]);
    await c.query(
      `INSERT INTO nic_atividades (intervencao_id, descricao, ordem)
       SELECT $1, t.d, t.o FROM unnest($2::text[]) WITH ORDINALITY AS t(d, o)`,
      [nic.id, item.atividades]
    );
    r.nic++;
    r.atividades += item.atividades.length;
  }
  r.foraDoBanco = Object.keys(dados.intervencoes).length - r.nic;
  r.soltas = (await c.query('DELETE FROM nic_atividades WHERE intervencao_id IS NULL')).rowCount;
  return r;
}

// Grava os indicadores de cada NOC do banco: atualiza pelo código, inclui os novos e tira os que não estão no livro.
async function importarIndicadores(c, dados) {
  const { rows } = await c.query('SELECT id, codigo FROM resultados ORDER BY codigo');
  const r = { noc: 0, indicadores: 0, removidos: 0, antes: 0, semDados: [] };
  r.antes = (await c.query('SELECT count(*)::int AS n FROM noc_indicadores')).rows[0].n;
  for (const noc of rows) {
    const lista = dados.resultados[noc.codigo];
    if (!lista || !lista.length) {
      r.semDados.push(noc.codigo);
      continue;
    }
    const codigos = lista.map((i) => i.codigo);
    const descricoes = lista.map((i) => i.descricao);
    await c.query(
      `UPDATE noc_indicadores n SET resultado_id = $1, descricao = t.d
       FROM unnest($2::text[], $3::text[]) AS t(c, d) WHERE n.codigo = t.c`,
      [noc.id, codigos, descricoes]
    );
    await c.query(
      `INSERT INTO noc_indicadores (resultado_id, codigo, descricao)
       SELECT $1, t.c, t.d FROM unnest($2::text[], $3::text[]) AS t(c, d)
       WHERE NOT EXISTS (SELECT 1 FROM noc_indicadores n WHERE n.codigo = t.c)`,
      [noc.id, codigos, descricoes]
    );
    const del = await c.query('DELETE FROM noc_indicadores WHERE resultado_id = $1 AND NOT (codigo = ANY($2))', [noc.id, codigos]);
    r.noc++;
    r.indicadores += lista.length;
    r.removidos += del.rowCount;
  }
  r.foraDoBanco = Object.keys(dados.resultados).length - r.noc;
  r.soltos = (await c.query('DELETE FROM noc_indicadores WHERE resultado_id IS NULL')).rowCount;
  return r;
}

// Lê os dois arquivos e grava tudo numa transação; com --simular, desfaz no fim.
async function main() {
  const nic = ler('nic-atividades.json');
  const noc = ler('noc-indicadores.json');
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    await garantirTabelas(c);
    const a = await importarAtividades(c, nic);
    const i = await importarIndicadores(c, noc);
    await c.query(SIMULAR ? 'ROLLBACK' : 'COMMIT');

    console.log(`Fontes: ${nic.fonte}; ${noc.fonte}\n`);
    console.log(`NIC: ${a.nic} com atividades (${a.atividades} atividades). Antes havia ${a.antes} atividades no banco.`);
    if (a.semDados.length) console.log(`   NIC do banco sem atividades no arquivo: ${a.semDados.join(', ')}`);
    console.log(`   NIC do livro que não estão no banco (ignoradas): ${a.foraDoBanco}`);
    if (a.soltas) console.log(`   Atividades soltas, sem NIC, apagadas: ${a.soltas}`);
    console.log(`NOC: ${i.noc} com indicadores (${i.indicadores} indicadores). Antes havia ${i.antes}; ${i.removidos} saíram por não estarem no livro.`);
    if (i.semDados.length) console.log(`   NOC do banco sem indicadores no arquivo: ${i.semDados.join(', ')}`);
    console.log(`   NOC do livro que não estão no banco (ignorados): ${i.foraDoBanco}`);
    if (i.soltos) console.log(`   Indicadores soltos, sem NOC, apagados: ${i.soltos}`);
    console.log(SIMULAR ? '\nSimulação: nada foi gravado. Rode sem --simular para gravar.' : '\nPronto, gravado no banco.');
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

main()
  .catch((e) => { console.error('\nErro:', e.message); process.exitCode = 1; })
  .finally(() => pool.end());
