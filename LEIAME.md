# Engram

App de estudo (PWA). Primeira versão: **Fontes + Resumo + Flashcards com revisão espaçada**, nos temas Claro, Escuro (padrão) e Neon.

- Frontend: React + Vite + TypeScript, instalável como app (PWA)
- Backend: FastAPI + PostgreSQL
- IA: Gemini (plano gratuito do Google AI Studio)

## Rodar no Windows

Você precisa de: **Docker Desktop** (aberto), **Python 3.11+** e **Node.js 20+**.

1. Dê dois cliques em `setup.bat` (só na primeira vez). Ele sobe o banco, instala tudo e compila o frontend.
2. Crie a chave grátis do Gemini em https://aistudio.google.com/apikey
3. Abra `backend\.env` e preencha `GEMINI_API_KEY=` com a chave. Troque também `SECRET_KEY` por um texto longo qualquer.
4. Dê dois cliques em `iniciar.bat`. O app abre em http://localhost:8000.
5. Crie sua conta na primeira tela e adicione uma Fonte (PDF, TXT, MD ou texto colado).

Para testar sem chave do Gemini, ponha `AI_PROVIDER=mock` no `.env`. O conteúdo gerado é só um exemplo simples.

## Como funciona

- **Fonte:** você envia um PDF (com texto selecionável), TXT, MD ou cola o texto.
- **Gerar:** a IA monta o resumo por assunto (com "para lembrar" e "pegadinha") e os flashcards, usando só o texto da Fonte.
- **Revisão espaçada:** cada cartão volta no tempo certo conforme você marca Errei, Difícil, Bom ou Fácil. Atalhos: espaço mostra a resposta, 1 a 4 avaliam.

- **Questões:** na página da Fonte, o botão **Gerar questões** cria questões de múltipla escolha (uma chamada separada à IA, para poupar o limite gratuito do Gemini). Fontes que você já tinha precisam desse clique. A alternativa certa varia entre A, B, C e D.
- **Prova (simulado):** escolha a Fonte e o número de questões. Há cronômetro, marcação para revisar e, no fim, nota, desempenho por assunto e cada erro explicado.
- **Caderno de erros:** tudo que você erra na prática ou na prova entra aqui. Acertar de novo no caderno marca como dominado.

## Usar no celular

- Na mesma rede Wi-Fi, abra `http://IP-DO-SEU-PC:8000` no navegador do celular. O IP aparece no `ipconfig`.
- Para **instalar como app** no celular o navegador exige HTTPS. Isso exige publicar o app (um servidor próprio ou um túnel como o Cloudflare Tunnel). No computador, o Chrome e o Edge instalam em `http://localhost:8000` sem problema.

- **Dissertativa (aba Escrever):** na página da Fonte, **Gerar dissertativas** cria perguntas abertas. Você escreve, a IA corrige por critérios, dá a nota, mostra a resposta-modelo (só com o que está na Fonte) e avisa o que você escreveu que não está na Fonte. Dá para criar um flashcard do ponto que faltou.
- **Tutor (aba na página da Fonte):** chat que responde só com o que está na Fonte e mostra o trecho de onde tirou. Se não estiver na Fonte, ele diz.

- **Pesquisar um tema (botão na página Fontes):** você digita um tema, o Gemini pesquisa na web e o app mostra as fontes achadas, com tipo e confiança (fóruns começam desligados). Você escolhe quais incluir, vê o material marcado "da web" com a origem e salva como Fonte. O texto é um resumo da IA a partir da pesquisa, então confira o link de origem. A pesquisa na web gasta mais do limite gratuito do Gemini.

## Se der erro

- O banco usa a porta **5433** (para não brigar com um PostgreSQL já instalado no Windows, que usa a 5432).
- Se a janela do `iniciar.bat` mostrar erro, ela agora fica aberta: leia a mensagem. O mais comum é o Docker Desktop estar fechado.

## Desenvolvimento

- Backend: `cd backend`, ative o `.venv`, `uvicorn app.main:app --reload`. Testes: `pytest`.
- Frontend: `cd frontend`, `npm run dev` (abre em http://localhost:5173 e usa o backend em :8000).

## Ainda não existe nesta versão

Inglês, Notas e Código. Estão desenhados no mockup e entram nas próximas etapas.
