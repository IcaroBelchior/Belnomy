<div align="center">

<img src="frontend/public/marca.svg" alt="Belnomy" width="96">

# Belnomy

**Tutor de enfermagem com IA local para estudar diagnósticos NANDA-I, resultados NOC e intervenções NIC.**

![Node.js](https://img.shields.io/badge/Node.js-Express_5-339933?logo=node.js&logoColor=white)
![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-pgvector-4169E1?logo=postgresql&logoColor=white)
![Ollama](https://img.shields.io/badge/IA_local-Ollama-000000?logo=ollama&logoColor=white)
![Status](https://img.shields.io/badge/status-TCC_em_desenvolvimento-orange)

</div>

## Sobre o projeto

O Belnomy é o Trabalho de Conclusão de Curso de **Ícaro Belchior**. É uma aplicação web em que estudantes de enfermagem conversam com uma IA sobre as classificações NANDA-I, NIC e NOC e analisam casos clínicos, sem precisar folhear os três livros a cada dúvida.

A IA não responde "de cabeça": toda resposta se apoia nos dados de uma base PostgreSQL montada a partir dos livros de referência, e o código confere o que o modelo escolhe antes de mostrar ao estudante. O modelo de linguagem roda localmente com o Ollama, então os casos e as conversas não saem da máquina.

## Funcionalidades

- **Perguntas sobre as classificações**: códigos, títulos, definições, características definidoras, fatores relacionados e de risco, e as ligações entre diagnósticos, resultados e intervenções.
- **Análise de caso clínico**: o estudante descreve um caso e recebe o diagnóstico prioritário, os achados do caso que o sustentam, outros diagnósticos aplicáveis, os candidatos descartados, os NOC e as NIC sugeridos com o motivo de cada um e o que ainda convém avaliar no paciente.
- **Respostas em tempo real**: o texto chega aos poucos (Server-Sent Events), e dá para parar, gerar de novo ou reconectar a uma resposta que ainda está sendo escrita.
- **Contas de usuário**: cadastro com confirmação por e-mail, login, recuperação de senha, troca de e-mail e senha, lista de dispositivos conectados, saída de todas as sessões, exportação e exclusão dos dados.

## Como a IA analisa um caso

```mermaid
flowchart LR
    A[Caso clínico] --> B[Extração dos achados<br/>qwen3.5:4b]
    B --> C[Busca vetorial<br/>bge-m3 + pgvector]
    C --> D[Ranking combinado<br/>RRF de 4 sinais]
    D --> E[Etapa 1: diagnósticos<br/>com evidências]
    E --> F[Etapa 2: NOC e NIC<br/>só das ligações]
    F --> G[Resposta montada<br/>e conferida pelo código]
```

1. **Achados**: o modelo extrai do texto os achados clínicos, as condições de saúde citadas e a idade do paciente.
2. **Candidatos**: cada achado é comparado, por embeddings, com as características definidoras, os fatores relacionados, os fatores de risco e as condições associadas de todos os diagnósticos. Quatro sinais (cobertura dos achados, semelhança com o caso inteiro, hipóteses do modelo e condições associadas) são combinados por *Reciprocal Rank Fusion*.
3. **Decisão em duas etapas**: primeiro o modelo avalia os candidatos e marca, para cada diagnóstico aplicável, quais pares "achado do caso ↔ característica do banco" o sustentam. Depois escolhe NOC e NIC, mas só entre as ligações dos diagnósticos escolhidos e os planos das condições clínicas encontradas no caso.
4. **Conferência no código**: as escolhas são feitas em JSON com listas fechadas de códigos, então o modelo não inventa códigos. O código descarta evidências que não pertencem ao diagnóstico, rebaixa diagnósticos aplicáveis sem evidência e completa o mínimo de NOC e NIC do diagnóstico prioritário com as intervenções principais do livro.

## Base de conhecimento

| Fonte | Uso no Belnomy |
| --- | --- |
| NANDA-I 2024-2026 (13ª ed.) | Diagnósticos, definições, características, fatores e condições associadas |
| NIC, 7ª edição | Intervenções, definições e taxonomia (domínios e classes) |
| NOC, 6ª edição | Resultados, definições e classes |
| *Ligações NANDA-NOC-NIC* (Johnson et al.) | Ligações diagnóstico → resultado → intervenção e planos de condições clínicas |

As ligações do livro foram extraídas das tabelas por OCR, conferidas com as páginas originais e adaptadas para a NANDA-I 2024-2026 quando o diagnóstico mudou de título ou foi retirado. Cada ligação guarda a sua origem (livro, livro adaptado, caso validado ou raciocínio clínico), e a resposta mostra essa origem ao estudante.

As migrações em [`backend/sql`](backend/sql) complementam a base:

| Migração | O que faz |
| --- | --- |
| `010` | Ligações conferidas no livro para os diagnósticos mais usados |
| `011` | NIC e NOC que o livro de ligações usa e que faltavam na base |
| `012` | Todas as ligações do livro, os trios NOC → NIC e os planos das condições clínicas |
| `013` | Títulos anteriores dos diagnósticos e vetores das condições associadas |
| `014` | Busca vetorial exata nas tabelas de diagnósticos, NIC e NOC |
| `015` | Classe de cada NIC conforme a taxonomia da NIC 7ª |

## Tecnologias

- **Frontend**: React 18, Vite 5, React Router, react-markdown
- **Backend**: Node.js, Express 5, autenticação com JWT em cookie `httpOnly`, bcrypt, Helmet, limite de requisições, Nodemailer
- **Banco de dados**: PostgreSQL com a extensão pgvector
- **IA**: Ollama, com `qwen3.5:4b` para conversar e decidir e `bge-m3` para os embeddings (1024 dimensões)

## Estrutura do repositório

```
Belnomy/
├── backend/
│   ├── sql/              migrações da base de conhecimento
│   ├── scripts/          embeddings, importação e avaliação dos casos
│   └── src/
│       ├── ia/           análise de casos, conversa, ligações e ranking
│       ├── routes/       API: autenticação, conta e conversas
│       ├── services/     sessões, dispositivos, tokens e e-mail
│       └── templates/    e-mails e páginas simples
└── frontend/
    └── src/
        ├── paginas/      telas (chat, cadastro, entrar, configurações...)
        ├── componentes/  componentes de interface
        └── contexto/     sessão e conversas
```

## Como rodar localmente

**Pré-requisitos**: Node.js 18 ou superior, PostgreSQL com pgvector e [Ollama](https://ollama.com).

1. Baixe os modelos de IA:

   ```bash
   ollama pull qwen3.5:4b
   ollama pull bge-m3
   ```

2. Prepare o banco `belnomy` com a extensão `vector`, o esquema da aplicação e o catálogo NANDA-I, NIC e NOC. Esse esquema base e o catálogo completo não fazem parte deste repositório. Depois rode as migrações de [`backend/sql`](backend/sql) em ordem.

3. Configure e suba o backend:

   ```bash
   cd backend
   npm install
   cp .env.example .env        # preencha o .env
   node scripts/gerar-embeddings.js
   node scripts/gerar-embeddings-caracteristicas.js
   npm run dev                 # API em http://localhost:3001
   ```

   Para testar os e-mails de cadastro sem enviar nada de verdade, use um servidor SMTP local de testes, como o [Mailpit](https://mailpit.axllent.org), na porta 1025.

4. Suba o frontend:

   ```bash
   cd frontend
   npm install
   npm run dev                 # http://localhost:5173
   ```

   O Vite encaminha as chamadas `/api` para o backend na porta 3001.

## Avaliação da IA

A qualidade das análises é medida com casos clínicos com gabarito em [`backend/scripts/casos-gabarito.json`](backend/scripts/casos-gabarito.json):

```bash
cd backend
node scripts/avaliar-casos.js                                      # todos os casos
node scripts/avaliar-casos.js --sem-complementares --sem-exemplos  # medida só com o livro
node scripts/avaliar-casos.js --so-ligacoes                        # teto da base, sem chamar a IA
node scripts/avaliar-casos.js --comparar=scripts/resultados/<rodada>.json
```

O relatório mostra se o diagnóstico prioritário esperado apareceu na busca e foi escolhido, quantos NOC e NIC do gabarito foram sugeridos e, para os que faltaram, em que etapa se perderam. Os resultados ficam em [`backend/scripts/resultados`](backend/scripts/resultados).

## Aviso

O Belnomy é uma ferramenta de estudo e não substitui o julgamento clínico, a supervisão docente nem a consulta aos livros. NANDA-I, NIC e NOC são classificações protegidas por direitos autorais de seus autores e editoras (NANDA International e Elsevier). Este repositório tem fins exclusivamente acadêmicos.

## Autor

**Ícaro Belchior**: [github.com/IcaroBelchior](https://github.com/IcaroBelchior)
