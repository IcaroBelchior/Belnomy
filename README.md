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
- **Conversa que entende o contexto**: perguntas de continuação ("e as NIC dele?", "por que não o segundo?") usam a análise feita na conversa; "e se ela não tivesse edema?" refaz o caso com a mudança e mostra o que mudou; o estudante pode pedir só o prioritário, só as NIC ou uma explicação mais simples. Siglas de prontuário (HAS, MMII, SpO2) e negações ("nega dor", "afebril") são reconhecidas.
- **Avaliação e revisão das respostas**: o estudante marca se a resposta ajudou; um(a) enfermeiro(a) revisor(a) corrige as análises numa tela própria, e cada caso revisado passa a ensinar a IA (veja [Como a IA aprende com as revisões](#como-a-ia-aprende-com-as-revisões)).
- **Respostas em tempo real**: o texto chega aos poucos (Server-Sent Events), e dá para parar, gerar de novo ou reconectar a uma resposta que ainda está sendo escrita.
- **Contas de usuário**: cadastro com confirmação por e-mail, login, recuperação de senha, troca de e-mail e senha, lista de dispositivos conectados, saída de todas as sessões, exportação e exclusão dos dados.

## Como a IA analisa um caso

```mermaid
flowchart LR
    A[Caso clínico] --> B[Extração dos achados<br/>termo NANDA, negados, siglas]
    B --> C[Busca híbrida<br/>sentido + palavras]
    C --> D[Ranking combinado<br/>RRF de 4 sinais]
    X[Casos revisados<br/>parecidos] --> E
    D --> E[Etapa 1: diagnósticos<br/>com evidências]
    E --> F[Etapa 2: NOC e NIC<br/>só das ligações]
    F --> G[Resposta montada<br/>e conferida pelo código]
```

1. **Achados**: o modelo extrai do texto os achados clínicos, cada um também reescrito no termo da NANDA-I ("SpO2 88%" → "hipoxemia"), os achados negados ("nega dor torácica", "afebril"), as condições de saúde citadas e a idade. As siglas conhecidas do texto vão junto, com o significado, e uma regra no código tira dos achados o que o caso nega.
2. **Candidatos**: cada achado é comparado com as características definidoras, os fatores relacionados, os fatores de risco e as condições associadas de todos os diagnósticos de duas formas: pelo sentido (embeddings, com o achado e com o termo NANDA) e pelas palavras ("edema em MMII" contém a característica "Edema"). Quatro sinais (cobertura dos achados, semelhança com o caso inteiro, hipóteses do modelo e condições associadas) são combinados por *Reciprocal Rank Fusion*.
3. **Decisão em duas etapas**: primeiro o modelo avalia os candidatos e marca, para cada diagnóstico aplicável, quais pares "achado do caso ↔ característica do banco" o sustentam. Depois escolhe NOC e NIC, mas só entre as ligações dos diagnósticos escolhidos e os planos das condições clínicas encontradas no caso.
4. **Exemplos**: casos já validados por enfermeiro(a) entram como referência quando os achados deles se parecem, um a um, com os do caso atual e quando dividem algum diagnóstico com os candidatos.
5. **Conferência no código**: as escolhas são feitas em JSON com listas fechadas de códigos, então o modelo não inventa códigos. O código descarta evidências que não pertencem ao diagnóstico, rebaixa diagnósticos aplicáveis sem evidência e completa o mínimo de NOC e NIC do diagnóstico prioritário com as intervenções principais do livro. Com poucos achados, a resposta avisa que é preliminar; sem nenhum, pede os dados do paciente.

### Como a IA lê as perguntas

- **Tipo e foco**: cada mensagem é classificada como caso, pergunta ou conversa, se ela muda o caso já analisado e o que o estudante pediu (completo, só o prioritário, só NOC, só NIC, diagnósticos de risco ou explicação mais simples).
- **Referências**: "ele", "dele", "esse diagnóstico" e "a segunda NIC" são trocados pelo item a que se referem, usando a análise e as mensagens recentes.
- **Busca**: além dos códigos citados e dos itens mais parecidos pelo sentido, a busca acha diagnósticos, NIC e NOC pelo nome, mesmo sem acento ou com erro de digitação.
- **Contexto**: a análise feita na conversa vai como um resumo compacto (prioritário, evidências, descartados com o motivo, NOC e NIC), com espaço reservado para os dados do banco.
- **Conferência**: se a resposta citar um código que não existe ou um título trocado ("3320 — Controle da dor"), ela é refeita uma vez com o erro apontado.

## Como a IA aprende com as revisões

O modelo não é treinado de novo: ele aprende por exemplos. Cada resposta pode receber um polegar para cima ou para baixo, com comentário. Quem tem o papel de revisor (enfermeiro(a) ou docente) vê na tela **Revisão das respostas** as análises, começando pelas mal avaliadas, e marca o prioritário, os outros diagnósticos, os NOC e as NIC certos. A revisão vira um caso validado, que:

- entra como **exemplo** para a IA em casos parecidos, comparado achado a achado; ou fica no conjunto de **teste**, guardado só para medir a IA;
- entra na avaliação com `node scripts/avaliar-casos.js --banco`, para o conjunto de teste crescer com casos reais;
- pode sugerir ligações novas: `node scripts/ligacoes-aprendidas.js` lista os NOC e NIC marcados pelos revisores que ainda não estão ligados ao diagnóstico e gera um SQL para conferir e rodar.

A IA não aprende sozinha com as próprias respostas, de propósito: sem alguém conferindo, ela passaria a repetir os próprios erros como se fossem certos. Por isso só o que um revisor validou vira exemplo.

Para dar o papel de revisor a uma conta: `UPDATE usuarios SET revisor = TRUE WHERE lower(email) = lower('email@exemplo.com');`

## Base de conhecimento

| Fonte | Uso no Belnomy |
| --- | --- |
| NANDA-I 2024-2026 (13ª ed.) | Diagnósticos, definições, características, fatores e condições associadas |
| NIC, 7ª edição | Intervenções, definições, atividades e taxonomia (domínios e classes) |
| NOC, 6ª edição | Resultados, definições, indicadores e classes |
| *Ligações NANDA-NOC-NIC* (Johnson et al.) | Ligações diagnóstico → resultado → intervenção e planos de condições clínicas |

As ligações do livro foram extraídas das tabelas por OCR, conferidas com as páginas originais e adaptadas para a NANDA-I 2024-2026 quando o diagnóstico mudou de título ou foi retirado. Cada ligação guarda a sua origem (livro, livro adaptado, caso validado ou raciocínio clínico), e a resposta mostra essa origem ao estudante.

As atividades das NIC (13.802, das 565 intervenções) e os indicadores dos NOC (11.558, dos 540 resultados) foram extraídos dos PDFs dos livros com os scripts de [`backend/scripts/extracao`](backend/scripts/extracao). Quando o estudante pergunta como aplicar uma NIC ou como avaliar um NOC, a IA recebe as atividades e os indicadores do livro e responde com base neles. Por causa dos direitos autorais, os arquivos gerados ficam em `backend/dados`, fora deste repositório, e entram no banco com `node scripts/importar-atividades-indicadores.js`.

As migrações em [`backend/sql`](backend/sql) complementam a base:

| Migração | O que faz |
| --- | --- |
| `010` | Ligações conferidas no livro para os diagnósticos mais usados |
| `011` | NIC e NOC que o livro de ligações usa e que faltavam na base |
| `012` | Todas as ligações do livro, os trios NOC → NIC e os planos das condições clínicas |
| `013` | Títulos anteriores dos diagnósticos e vetores das condições associadas |
| `014` | Busca vetorial exata nas tabelas de diagnósticos, NIC e NOC |
| `015` | Classe de cada NIC conforme a taxonomia da NIC 7ª |
| `016` | Avaliação das respostas, papel de revisor e casos revisados (com os achados vetorizados) |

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
│   ├── scripts/          embeddings, importação, extração dos livros e avaliação dos casos e da conversa
│   └── src/
│       ├── ia/           análise de casos, conversa, busca por nome, ligações, ranking e aprendizado
│       ├── routes/       API: autenticação, conta, conversas e revisão
│       ├── services/     sessões, dispositivos, tokens e e-mail
│       └── templates/    e-mails e páginas simples
└── frontend/
    └── src/
        ├── paginas/      telas (chat, revisão, cadastro, entrar, configurações...)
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
   node scripts/importar-casos.js        # casos do gabarito como exemplos
   node scripts/importar-atividades-indicadores.js   # atividades das NIC e indicadores dos NOC (backend/dados)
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

O relatório mostra se o diagnóstico prioritário esperado apareceu na busca e foi escolhido, quantos NOC e NIC do gabarito foram sugeridos e, para os que faltaram, em que etapa se perderam. Os casos do conjunto `variacao` reescrevem os de desenvolvimento com siglas e negações e herdam o gabarito deles. Os resultados ficam em `backend/scripts/resultados`.

Outros scripts de medida:

```bash
node scripts/avaliar-casos.js --banco          # inclui os casos revisados no app
node scripts/avaliar-conversa.js               # leitura dos pedidos: tipo, foco, referências, busca por nome, "e se", negações
node scripts/calibrar-limiares.js              # ajuda a escolher os cortes de semelhança do seu modelo de embeddings
node scripts/ligacoes-aprendidas.js            # ligações sugeridas pelos casos revisados
```

Ajustes opcionais do `.env`, para comparar rodadas:

| Variável | Padrão | O que faz |
| --- | --- | --- |
| `IA_PENSAR` | `0` | `1` liga o raciocínio do modelo ("thinking") nas duas etapas de decisão |
| `IA_VOTOS` | `1` | `3` decide o prioritário três vezes e fica com a maioria |
| `BUSCA_LEXICA` | `1` | `0` desliga a busca pelas palavras e deixa só a busca pelo sentido |
| `LIMIAR_COBERTURA`, `LIMIAR_FORTE`, `LIMIAR_MODERADA` | `0.72`, `0.8`, `0.65` | cortes de semelhança entre achado e característica |
| `LIMIAR_EXEMPLO`, `LIMIAR_CANDIDATO_EXEMPLO` | `0.75`, `0.85` | semelhança mínima para usar um caso validado como exemplo e para trazer o diagnóstico dele como candidato |
| `CORRIGIR_CODIGOS` | `1` | `0` desliga a nova tentativa quando a resposta cita código inventado |
| `LIMITE_CONTEXTO` | `16000` | caracteres de dados do banco por pergunta (`9000` se `CHAT_CTX` for menor que 16384) |

## Aviso

O Belnomy é uma ferramenta de estudo e não substitui o julgamento clínico, a supervisão docente nem a consulta aos livros. NANDA-I, NIC e NOC são classificações protegidas por direitos autorais de seus autores e editoras (NANDA International e Elsevier). Este repositório tem fins exclusivamente acadêmicos.

## Autor

**Ícaro Belchior**: [github.com/IcaroBelchior](https://github.com/IcaroBelchior)
