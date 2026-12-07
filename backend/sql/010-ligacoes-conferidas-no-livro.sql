-- Migração 010: ligações NOC/NIC conferidas no livro de ligações (Johnson et al., 2012) e correções de integridade
-- Rode no pgAdmin (Query Tool, banco belnomy). Pode rodar mais de uma vez: o que já estiver certo fica como está.
-- Não muda títulos nem definições, então não precisa gerar embeddings de novo.
-- Origem das ligações novas: 'livro de ligações' (está na tabela do diagnóstico no livro), 'livro e caso validado'
-- (está no livro e a enfermeira validou num caso) e 'raciocínio clínico' (o diagnóstico não tem tabela no livro).
-- As ligações antigas do livro continuam com a origem vazia.

ALTER TABLE diagnostico_resultado ADD COLUMN IF NOT EXISTS origem VARCHAR(40);
ALTER TABLE diagnostico_intervencao ADD COLUMN IF NOT EXISTS origem VARCHAR(40);

-- NIC ligada sem papel aparece como "null em 00241" na resposta; sem papel definido, fica como sugerida
UPDATE diagnostico_intervencao SET papel = 'sugerida' WHERE papel IS NULL;

-- 00241 ficou sem NIC principal; 5330 Controle do humor estava cadastrada sem nenhuma ligação
INSERT INTO diagnostico_intervencao (diagnostico_id, intervencao_id, papel, origem)
SELECT d.id, i.id, 'principal', 'raciocínio clínico'
FROM diagnosticos d, intervencoes i
WHERE d.codigo = '00241' AND i.codigo = '5330'
  AND NOT EXISTS (SELECT 1 FROM diagnostico_intervencao x WHERE x.diagnostico_id = d.id AND x.intervencao_id = i.id);

-- Ligações dos arquivos de carga que podem ter caído junto com uma instrução que repetia outra ligação
INSERT INTO diagnostico_resultado (diagnostico_id, resultado_id)
SELECT d.id, r.id
FROM (VALUES ('00004', '1924'), ('00046', '1101'), ('00085', '0208'), ('00489', '2300')) AS v(diagnostico, noc)
JOIN diagnosticos d ON d.codigo = v.diagnostico
JOIN resultados r ON r.codigo = v.noc
WHERE NOT EXISTS (SELECT 1 FROM diagnostico_resultado x WHERE x.diagnostico_id = d.id AND x.resultado_id = r.id);

INSERT INTO diagnostico_intervencao (diagnostico_id, intervencao_id, papel)
SELECT d.id, i.id, v.papel
FROM (VALUES
  ('00004', '6540', 'principal'),
  ('00046', '3584', 'principal'),
  ('00085', '0224', 'sugerida'),
  ('00489', '2120', 'principal'),
  ('00448', '5360', 'principal')
) AS v(diagnostico, nic, papel)
JOIN diagnosticos d ON d.codigo = v.diagnostico
JOIN intervencoes i ON i.codigo = v.nic
WHERE NOT EXISTS (SELECT 1 FROM diagnostico_intervencao x WHERE x.diagnostico_id = d.id AND x.intervencao_id = i.id);

-- Ligações do livro que faltavam (00132 p. 203-204, 00031 p. 198, 00032 p. 367, 00026 p. 409); oxigenoterapia fica complementar porque depende do quadro
INSERT INTO diagnostico_intervencao (diagnostico_id, intervencao_id, papel, origem)
SELECT d.id, i.id, v.papel, v.origem
FROM (VALUES
  ('00132', '6680', 'sugerida', 'livro e caso validado'),
  ('00132', '3320', 'complementar', 'livro e caso validado'),
  ('00031', '3320', 'complementar', 'livro e caso validado'),
  ('00031', '3390', 'sugerida', 'livro de ligações'),
  ('00032', '3390', 'sugerida', 'livro de ligações'),
  ('00026', '2080', 'sugerida', 'livro de ligações')
) AS v(diagnostico, nic, papel, origem)
JOIN diagnosticos d ON d.codigo = v.diagnostico
JOIN intervencoes i ON i.codigo = v.nic
WHERE NOT EXISTS (SELECT 1 FROM diagnostico_intervencao x WHERE x.diagnostico_id = d.id AND x.intervencao_id = i.id);

-- Ligações da 008 que estão na tabela do diagnóstico no livro: as gerais ganham o papel do livro, as de uma condição específica seguem complementares
UPDATE diagnostico_intervencao x SET papel = v.papel, origem = 'livro e caso validado'
FROM (VALUES
  ('00031', '3250', 'sugerida'),
  ('00031', '3230', 'sugerida'),
  ('00026', '6680', 'sugerida'),
  ('00421', '4180', 'principal'),
  ('00032', '3210', 'complementar'),
  ('00032', '3320', 'complementar'),
  ('00240', '4044', 'complementar'),
  ('00421', '2120', 'complementar')
) AS v(diagnostico, nic, papel), diagnosticos d, intervencoes i
WHERE d.codigo = v.diagnostico AND i.codigo = v.nic
  AND x.diagnostico_id = d.id AND x.intervencao_id = i.id AND x.origem = 'caso validado';

-- Conferência 1: ligações desta migração que não entraram (código ausente no seu banco). Deve voltar vazia.
SELECT v.tipo, v.diagnostico, v.codigo
FROM (VALUES
  ('NOC', '00004', '1924'), ('NOC', '00046', '1101'), ('NOC', '00085', '0208'), ('NOC', '00489', '2300'),
  ('NIC', '00004', '6540'), ('NIC', '00046', '3584'), ('NIC', '00085', '0224'), ('NIC', '00489', '2120'), ('NIC', '00448', '5360'),
  ('NIC', '00241', '5330'), ('NIC', '00132', '6680'), ('NIC', '00132', '3320'), ('NIC', '00031', '3320'),
  ('NIC', '00031', '3390'), ('NIC', '00032', '3390'), ('NIC', '00026', '2080')
) AS v(tipo, diagnostico, codigo)
WHERE NOT EXISTS (
  SELECT 1 FROM diagnostico_resultado x JOIN diagnosticos d ON d.id = x.diagnostico_id JOIN resultados r ON r.id = x.resultado_id
  WHERE v.tipo = 'NOC' AND d.codigo = v.diagnostico AND r.codigo = v.codigo
  UNION ALL
  SELECT 1 FROM diagnostico_intervencao x JOIN diagnosticos d ON d.id = x.diagnostico_id JOIN intervencoes i ON i.id = x.intervencao_id
  WHERE v.tipo = 'NIC' AND d.codigo = v.diagnostico AND i.codigo = v.codigo
);

-- Conferência 2: diagnósticos fora da regra 3+3 (menos de 3 NOC ou 3 NIC, ou sem NIC principal). Deve voltar vazia.
SELECT d.codigo, d.titulo,
       (SELECT count(*) FROM diagnostico_resultado x WHERE x.diagnostico_id = d.id) AS noc,
       (SELECT count(*) FROM diagnostico_intervencao x WHERE x.diagnostico_id = d.id) AS nic,
       (SELECT count(*) FROM diagnostico_intervencao x WHERE x.diagnostico_id = d.id AND x.papel = 'principal') AS nic_principais
FROM diagnosticos d
WHERE (SELECT count(*) FROM diagnostico_resultado x WHERE x.diagnostico_id = d.id) < 3
   OR (SELECT count(*) FROM diagnostico_intervencao x WHERE x.diagnostico_id = d.id) < 3
   OR NOT EXISTS (SELECT 1 FROM diagnostico_intervencao x WHERE x.diagnostico_id = d.id AND x.papel = 'principal')
ORDER BY d.codigo;

-- Conferência 3: NIC com origem marcada (15 desta migração e 4 que continuam 'caso validado')
SELECT d.codigo AS diagnostico, i.codigo, i.titulo, x.papel, x.origem
FROM diagnostico_intervencao x
JOIN diagnosticos d ON d.id = x.diagnostico_id
JOIN intervencoes i ON i.id = x.intervencao_id
WHERE x.origem IS NOT NULL
ORDER BY x.origem, d.codigo, i.codigo;
