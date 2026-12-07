-- Migração 014: busca exata por vetor nos diagnósticos, NIC e NOC
-- Rode no pgAdmin (Query Tool, banco belnomy), depois da 013. Pode rodar mais de uma vez. Não muda dados.
-- Os índices ivfflat do esquema original são feitos para tabelas com milhões de linhas: com poucas centenas de linhas
-- e a configuração padrão (consulta 1 de 100 listas), a busca "os 15 diagnósticos mais parecidos com o caso" devolvia
-- só de 1 a 7 linhas, e nem sempre as mais parecidas. Sem índice, o banco compara o vetor com todas as linhas:
-- continua instantâneo nesse tamanho e não perde nenhum candidato.

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT n.nspname AS esquema, ic.relname AS indice
    FROM pg_index i
    JOIN pg_class c ON c.oid = i.indrelid
    JOIN pg_class ic ON ic.oid = i.indexrelid
    JOIN pg_namespace n ON n.oid = ic.relnamespace
    JOIN pg_am am ON am.oid = ic.relam
    WHERE am.amname IN ('ivfflat', 'hnsw') AND c.relname IN ('diagnosticos', 'intervencoes', 'resultados')
  LOOP
    EXECUTE format('DROP INDEX %I.%I', r.esquema, r.indice);
    RAISE NOTICE 'índice % removido', r.indice;
  END LOOP;
END $$;

-- Conferência: deve voltar vazia (nenhum índice vetorial aproximado nessas tabelas)
SELECT c.relname AS tabela, ic.relname AS indice, am.amname AS tipo
FROM pg_index i
JOIN pg_class c ON c.oid = i.indrelid
JOIN pg_class ic ON ic.oid = i.indexrelid
JOIN pg_am am ON am.oid = ic.relam
WHERE am.amname IN ('ivfflat', 'hnsw') AND c.relname IN ('diagnosticos', 'intervencoes', 'resultados');
