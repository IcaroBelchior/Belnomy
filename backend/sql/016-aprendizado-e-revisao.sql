-- Migração 016: avaliação das respostas pelos alunos, revisão por enfermeiro(a) e casos aprendidos
-- Rode no pgAdmin (Query Tool, banco belnomy). Pode rodar mais de uma vez.
-- Depois de rodar, rode também: node scripts/importar-casos.js (grava os achados dos casos do gabarito com vetor).
--
-- Para dar a alguém o papel de revisor (quem valida as análises da IA), rode com o e-mail da conta:
--   UPDATE usuarios SET revisor = TRUE WHERE lower(email) = lower('email@exemplo.com');

ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS revisor BOOLEAN NOT NULL DEFAULT FALSE;

-- Polegar para cima ou para baixo do aluno em cada resposta da IA, com comentário opcional.
CREATE TABLE IF NOT EXISTS avaliacoes_respostas (
    id SERIAL PRIMARY KEY,
    mensagem_id INTEGER NOT NULL REFERENCES mensagens(id) ON DELETE CASCADE,
    usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
    util BOOLEAN NOT NULL,
    comentario TEXT,
    criado_em TIMESTAMP DEFAULT NOW(),
    atualizado_em TIMESTAMP DEFAULT NOW(),
    UNIQUE (mensagem_id, usuario_id)
);
CREATE INDEX IF NOT EXISTS idx_avaliacoes_mensagem ON avaliacoes_respostas (mensagem_id);

-- Casos validados: de onde vieram (gabarito ou revisão de uma análise), quem revisou, se a IA acertou
-- e se o caso ensina a IA (exemplo) ou fica guardado só para medir (teste).
ALTER TABLE casos_validados ADD COLUMN IF NOT EXISTS origem VARCHAR(20) NOT NULL DEFAULT 'gabarito';
ALTER TABLE casos_validados ADD COLUMN IF NOT EXISTS mensagem_id INTEGER REFERENCES mensagens(id) ON DELETE SET NULL;
ALTER TABLE casos_validados ADD COLUMN IF NOT EXISTS revisor_id INTEGER REFERENCES usuarios(id) ON DELETE SET NULL;
ALTER TABLE casos_validados ADD COLUMN IF NOT EXISTS ia_acertou BOOLEAN;
ALTER TABLE casos_validados ADD COLUMN IF NOT EXISTS conjunto VARCHAR(20) NOT NULL DEFAULT 'exemplo';
ALTER TABLE casos_validados ALTER COLUMN embedding DROP NOT NULL;

-- Achados de cada caso validado com o vetor, para comparar casos achado a achado (e não pelo texto inteiro).
CREATE TABLE IF NOT EXISTS casos_validados_achados (
    id SERIAL PRIMARY KEY,
    caso_id INTEGER NOT NULL REFERENCES casos_validados(id) ON DELETE CASCADE,
    achado TEXT NOT NULL,
    embedding vector(1024)
);
CREATE INDEX IF NOT EXISTS idx_casos_validados_achados_caso ON casos_validados_achados (caso_id);

-- Conferência: as colunas novas e quantos casos validados existem por origem e conjunto
SELECT column_name, data_type FROM information_schema.columns
WHERE table_name = 'casos_validados' AND column_name IN ('origem', 'mensagem_id', 'revisor_id', 'ia_acertou', 'conjunto');
SELECT origem, conjunto, ativo, count(*) FROM casos_validados GROUP BY origem, conjunto, ativo ORDER BY origem, conjunto;
