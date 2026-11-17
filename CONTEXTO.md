# CONTEXTO do Engram (para o Claude ler no começo de cada conversa)

Engram = app de estudo do Pedro (PWA). Frontend React + Vite + TypeScript; backend FastAPI + SQLAlchemy.
Pasta no PC dele: `D:\APP de Estudo\engram`. Fala em português do Brasil.

## Regras de trabalho (obrigatórias)
- **MANDAMENTO:** toda mudança visível (tela, botão, aba, comportamento) precisa de **mockup clicável** no canvas
  "APP de Estudo — Mockup" (https://claude.ai/artifact/VHWVqExwq8u7R5sbPspRk9 · slug `e50df606-3eb1-49dd-a5b9-81dc9e8f58de`),
  validado por ele **antes** de implementar. Um mockup por vez. Ele quer protótipo em que dá para clicar e ver o fluxo, não imagem parada.
- Mudar **só o que foi pedido**.
- Telas limpas: um título, texto longo escondido num ícone "i"; ações que apagam ou gastam IA vão no ⋯ com confirmação que diz o que se perde;
  menus ⋯ fecham ao clicar fora. Estados de carregando / pronto / erro sempre.
- Celular: sem rolagem horizontal, títulos em uma linha, botões compactos (só o "+").
- Quando ele faz uma **pergunta** ou pede **opinião**: responder, não construir.
- Instruções para ele: **um passo por vez**. Explicações didáticas, com analogia.
- Commits **no nome dele, sem "Co-Authored-By"**. O push é ele quem faz (dar `git push` num bloco só).
- Não ativar 2FA antes de existir o passo do código no login. Não commitar PDFs de curso (direitos autorais).

## Setup real dele
- Postgres no Docker (porta 5433), `AI_PROVIDER=gemini`, `GEMINI_MODEL=gemini-2.5-flash`, NVIDIA como reserva.
- `iniciar.bat` sobe o Docker e roda o uvicorn na porta 8000, servindo **`frontend/dist` já compilado**. Ele NÃO compila o frontend.
- Depois de mudar backend ou banco: pedir para fechar a janela preta e abrir o `iniciar.bat` de novo. Sempre: **Ctrl+Shift+R duas vezes**.

## Como entregar uma mudança (na nuvem → PC dele)
1. Trabalhar em `/home/claude/engram` (clonar/copiar do PC dele se não existir: `device_stage_files` ou tar pelo `device_bash`).
2. Testes: `cd backend && <venv>/bin/python -m pytest -q` (77 passando hoje). Frontend: `npx tsc --noEmit -p . && npm run build`.
3. Empacotar **os arquivos mudados E a pasta `frontend/dist`** (o dist está no .gitignore, mas é o que o app dele abre — esquecer isso = ele não vê nada).
4. `device_commit_files` → `~/mnt/APP de Estudo/_to_delete/dNN.tar.gz`; depois `device_bash`:
   `cd "$HOME/mnt/APP de Estudo/engram" && tar xzf ../_to_delete/dNN.tar.gz --overwrite`.
5. Commit no PC dele: `git -c user.name="Pedro" -c user.email="pedronit2016@gmail.com" add -A && git ... commit -qm "..."`.
   Não há permissão de apagar: depois do commit, mover `.git/HEAD.lock` e `.git/objects/maintenance.lock` para `.git/stale-...` (mv, não rm).
   Arquivos a apagar vão para `../_to_delete` com mv.
6. Última entrega: **d79** (próxima: d80). d79 = Turmas parte 4a (atividade tipo Tarefa: prazo, entrega, Seus trabalhos, Entregas). d78 = Turmas 5 (acordeão com temas, convite de não amigo vira pedido). d76 = Turmas parte 3a (materiais: arquivo e link). d75 = Turmas parte 2 (mural). d74 = Turmas parte 1. d73 = Só inglês com espaço extra. d72 = coleção com menos botões (mockup v19). d69 tirou o botão "Ouvir a lição inteira" do leitor; d70 trouxe a aba "Só inglês"; d71 refez a aba como livro da coleção inteira.

## Mockups
- Kit completo (geradores Python, simulador `hz/support.js`, prints) está em `D:\APP de Estudo\mockup-kit.tar.gz`.
  Extrair na nuvem em `/home/claude/mock`.
- Cadeia do Inglês: `genen7.py → … → genen14.py`; cada um faz `exec` do anterior cortado em `"\ndef board("`.
  Trocas de texto devem ser feitas no HTML já montado, não no código Python.
- Saída: `cvi/project/<Nome>-vN.dc.html` (+ versão `-Mobile-`). Formato dc: `sc-for` / `sc-if`, handlers `onClick/onInput/onChange`, setTimeout/setInterval funcionam.
- Testar no simulador: `python3 -m http.server 8790` dentro de `hz` + Playwright; matar com `pkill -f "http.server 8790"` **num comando sozinho**.
- Publicar: `mcp__claude-artifacts__publish_files` (slug acima, `base_version` do `get_artifact`), arquivos `project/X.dc.html` + `project/canvas.json`
  (ler o canvas.json atual antes). Quadros em x=7650 (desktop 1440×900) e x=9170 (celular 390×844), um abaixo do outro a cada 1000 de y.
  Último do Inglês: v19 em y=70901 (implementado no d72). Turmas: v4 em y=74901 (aprovado, partes 1 a 3a implementadas), **v5 em y=75901 (acordeão com temas, aprovado e implementado no d78)**.
  Os geradores do v15 ao v18 não estão no kit: para um mockup novo, ler o .dc.html mais recente do canvas (Artifact read com `paths`)
  e aplicar trocas no HTML pronto (exemplo: `genen19.py`, guardado em `D:\APP de Estudo\mockup-kit-extra`).
  Se a ferramenta mcp__claude-artifacts não existir, publicar com a ferramenta Artifact: `url` do canvas, `root` = pasta do scratchpad
  com `project/...`, `file_path` = um dos arquivos, `files` = os outros (canvas.json só quando muda quadro).
- Pegadinha: a regra `.ex-li:has(.menu){z-index:6}` deixa menus atrás do fundo escuro no mockup → sobrescrever com `.aw .ex-li:has(.menu){z-index:32}`.
- Servidor de teste do app: `AI_PROVIDER=mock DATABASE_URL=sqlite:///x.db uvicorn app.main:app --port 8771` em segundo plano;
  matar com `pkill -f "port 8771"` sozinho (sai com 144, normal).

## Mapa do módulo Inglês
- Backend `app/english.py` (rotas `/api/en/...`): textos e frases, tradução em blocos de 20, preparo de palavras em trechos de 5 (`WBLOCK`),
  dicionário por usuário (`EnDict`), explicar, mapear frase (termos + tempos do áudio), Desfazer (juntar/dividir/apagar),
  coleções (`EnCollection`), **áudios das lições** (`EnAudio`: `/audios`, upload até 80 MB, ordem, onde parou, ligado a texto).
- `app/ai.py`: cadeia Gemini → NVIDIA; `fast=True` = sem "pensar" no 2.5 Flash e espera curta.
- **Só inglês** (d70, refeito no d71): aba da coleção (Textos | Áudios | Só inglês) com `en/Book.tsx` — a coleção inteira como um livro (cada texto é um capítulo; Índice para pular), em **Rolar** ou **Páginas** (colunas CSS: 2 no computador, 1 no celular, sem animação, estilo Kindle). Só inglês; a **tradução vem desligada** (Aa › Tradução). Ligada: toque numa palavra (`enWordPeek`/`enWord`) ou arraste sobre um trecho (sempre fecha em palavras inteiras); frase(s) inteira(s) mostram o `pt` já salvo, trecho usa o mapeamento da frase ou `POST /en/sentences/{sid}/phrase` (guarda em `words_json["ph:..."]`, não repete a chamada), frase sem `pt` mostra Traduzir (`enTranslate`). Backend: `GET /en/collections/{cid}/book` (não marca como aberto). Fim do livro manda as palavras e trechos consultados para Palavras (`enSaveWord`). Guarda onde parou em `pos` (mesmo campo do Estudar; capítulos já passados viram lidos). Parágrafos: coluna `par` em `en_sentences`, marcada por `parse_marked`; sem marcas o front junta de 4 em 4 frases. ⓘ fica ao lado do título da coleção (`ColInfo` em `Ingles.tsx`). Palavras são `span` sem `role=button` de propósito: com `role`/`tabindex` o navegador não deixa selecionar por arrasto. Letra, fundo, tradução e modo ficam no localStorage (`engram.book.*`). Continuar na coleção abre sempre o Estudar.
- Frontend: `pages/Ingles.tsx` (abas Textos/Palavras/Áudios, coleções), `pages/InglesTexto.tsx` (leitor; "Ouvir a lição inteira"),
  `pages/InglesEditar.tsx` (Editar texto), `en/MapSentence.tsx`, `en/player.ts` (áudio da frase), `en/lesson.ts` + `en/Audios.tsx`
  (tocador das lições, fixo embaixo, guarda onde parou, Media Session).

## Turmas (APROVADO no mockup "Turmas 4"; **partes 1 (d74), 2 (d75) e 3a (d76) implementadas**; faltam 3b (matéria/coleção/texto do Inglês) e 4)
Mockup aprovado: canvas, quadros `Turmas-v4.dc.html` e `Turmas-Mobile-v4.dc.html` (y=74901). Gerador: `D:\APP de Estudo\mockup-kit-extra\genturma4.py`
(parte do genturma3 → 2 → 1). O **Turmas 5** é `genturma5.py` (parte do genturma4). Como o kit não tem o Ingles-Colecao-v19 (base do shell), copiar `Ingles-Colecoes-v12.dc.html` e `Ingles-Colecoes-Mobile-v12.dc.html` para `cvi/project/Ingles-Colecao-v19.dc.html` e `Ingles-Colecao-Mobile-v19.dc.html` antes de rodar (testado: todas as classes de CSS existem). Ler o HTML do v4 no canvas antes de implementar: é a referência de layout, textos e estados.
- Menu: item "Turmas" depois de Inglês (barra lateral e barra de baixo no celular).
- Lista de turmas: cartões com capa (cor + 1 de 6 desenhos no estilo do Engram), nome, tipo, avatar do líder, último post ou "N atividades pendentes"; botões "Entrar com código" e "+ Turma"; ⓘ explica.
- Criar turma: passo 1 nome, tipo (Matéria/Curso/Idioma/Outro), cor, capa, com prévia ao vivo; passo 2 convidar (abas Amigos / Buscar por @usuário exato, nunca lista geral nem e-mail) ou Pular; passo 3 código ao vivo + link + "Aprovar quem entra".
- Entrar: código ao vivo (6 caracteres, troca a cada 5 min, "Mostrar na tela" em tela cheia para aula presencial) e link de convite fixo (trocar/desligar no ⋯). Com "Aprovar quem entra", vira pedido que um líder aceita/recusa em Pessoas. Visitante sem conta = só olhar.
- Papéis: Dono (tudo, apagar, passar posse), Líder (rótulo livre: Professora, Monitora; gerencia membros, posta), Membro. Dono não pode ser removido.
- Página da turma: capa grande (nome, tipo, pessoas, selo "Código" para líderes, ⋯ com Mostrar código, Convidar, Renomear, Trocar a capa, Apagar / Sair) + abas Mural · Atividades · Pessoas, "+" à direita (Criar → Atividade ou Material; Convidar em Pessoas).
- Mural = linha do tempo: avisos do líder e cartões automáticos de material/atividade nova (com mensagem opcional), todos com comentários da turma (membros comentam, só líderes postam avisos).
- Atividades: filtro Tudo/Atividades/Materiais. Materiais: arquivo (PDF, imagem, Word, PPT, planilha, áudio; até 25 MB), link (com prévia), matéria, coleção ou texto do Inglês. Material compartilhado: original do líder, cada um estuda com o próprio progresso, "Guardar uma cópia para mim"; PDF tem "Estudar com o Engram" (vira fonte numa matéria do aluno).
- Atividade: tipo Tarefa (entrega arquivo/texto, cancelar entrega), Questionário (questões de uma matéria, corrige sozinho), Revisão (cartões de uma matéria, completa sozinho), Leitura (texto/coleção do Inglês, completa sozinho); prazo opcional; aparece no mural e no Hoje. Aluno: "Seu trabalho" + "Seus trabalhos" (Pendentes/Atrasadas/Entregues). Líder: "Quem fez"/"Entregas" com status de cada um.
- Avatares: sempre o personagem do perfil (profile/Avatar.tsx).
- Fase 2 (depois): temas, notas, devolver com comentário, calendário, arquivar turma.
- Plano de implementação por partes: (1) turma, membros, papéis, convite por amigos/busca, código ao vivo, link, pedidos; (2) mural com avisos e comentários; (3) materiais (arquivos, links, compartilhar matéria/coleção, cópia); (4) atividades e entregas + Hoje.

### Turmas · parte 1 (feita, d74)
- Backend: `app/turmas.py` (rotas `/api/turmas...`), tabelas `turmas` e `turma_members` (criadas sozinhas, sem migração). Testes em `tests/test_turmas.py`.
  Código ao vivo: guardado em `turmas.code` + `code_until`, vale 5 min, o próximo pedido de um líder gera outro. 10 códigos errados em 10 min travam a pessoa (429).
  Busca de pessoa: só `@usuário` exato ou código de amigo exato (`/turmas/search`), 40 por minuto. Conta apagada: a posse passa a um líder (senão ao membro mais antigo); sem ninguém, a turma some.
- Frontend: pasta `src/turmas/` (`Turmas.tsx` lista + criar + entrar, `Turma.tsx` página + convidar + capa + renomear, `shared.tsx`, `pats.ts` os 6 desenhos, `turmas.css`).
  Rotas: `#/turmas`, `#/turmas/<id>`, `#/t/<token>` (link de convite: abre "Entrar com código" já com a turma). Item "Turmas" no menu depois de Inglês.
- Decisões da parte 1: convidados (amigos ou busca) **entram direto como membros** (não há sistema de avisos; eles veem a turma na lista); só quem usa código/link passa pela aprovação.
  Sem a barra Mural · Atividades · Pessoas por enquanto: a página mostra só as pessoas, e a barra volta quando as partes 2 a 4 chegarem. O ⓘ da lista não cita Materiais ainda.
  "Renomear..." e "Apagar turma..." usam os diálogos que já existem no app (mockup só mostrava os itens do menu).
- **Sem tela ainda (precisam de mockup antes):** visitante sem conta olhando pelo link, rótulo livre do líder (Professora, Monitora; o campo `label` já existe no banco), passar a posse (rota `/turmas/{id}/owner` pronta), cancelar pedido de entrada.

### Turmas · parte 2 (feita, d75)
- Backend (`app/turmas.py`): tabelas `turma_posts` e `turma_comments`; rotas `GET/POST /turmas/{id}/posts`, `DELETE .../posts/{pid}`, `POST .../posts/{pid}/comments`, `DELETE .../comments/{cid}`. Cada rota devolve o mural inteiro atualizado (50 avisos mais novos, com comentários). Só líder posta (até 2000 letras); todo membro comenta (até 1000, 20 por minuto). Apagar aviso: quem postou ou o dono, e os comentários vão junto. Apagar comentário (rota pronta, **sem botão ainda**): o autor ou um líder. Conta apagada leva os avisos e comentários da pessoa; turma apagada leva tudo.
- Frontend: `src/turmas/Mural.tsx`; a página da turma voltou a ter a barra **Mural · Pessoas · N** (Mural abre primeiro; o "+" Convidar só aparece em Pessoas, para líderes). Caixa "Escreva um aviso para a turma" (só líder), cartão do aviso com selo do papel, ⋯ "Apagar do mural" (só no aviso próprio, com confirmação que diz o que se perde), comentários abrem/fecham (o primeiro aviso abre já com comentários), campo de comentário em todo aviso (Enter envia). Mural atualiza sozinho a cada 30 s.
- O cartão da lista agora mostra o último aviso ("Ana: Prova na sexta...") ou "Nenhum aviso ainda".
- Os estilos das Turmas são importados no `main.tsx` **depois** de `styles.css` (se importar dentro de um componente, o CSS geral ganha e quebra o visual).
- Cartões automáticos de material e atividade no mural (com mensagem opcional) entram nas partes 3 e 4. Falta tela para: apagar comentário (moderação), aba Atividades.

### Turmas · parte 3a (feita, d76): materiais por arquivo ou link
- Backend: `app/turma_items.py` + tabela `turma_items` (`kind` mat|atv, `type` pdf|img|doc|ppt|xls|aud|link, `data_json`); `turma_posts.item_id` (coluna nova, a migração em `db.py` acrescenta sozinha). Todo material novo cria um cartão automático no mural (mensagem opcional). Rotas: `GET /turmas/{id}/items`, `GET .../items/{iid}`, `POST .../items/file` (multipart, líder, até 25 MB), `POST .../items/link`, `DELETE .../items/{iid}` (quem adicionou ou o dono), `GET .../items/{iid}/open` (link assinado de 10 min, a aba nova não leva o login), `GET /turmas/file/{token}`, `POST .../items/{iid}/study`, `GET /turmas/link/preview?url=`.
  Arquivo é conferido pelo conteúdo (PDF, imagem, áudio, docx/pptx/xlsx como zip, doc/ppt/xls antigos), fica em `backend/media/turmas/` (fora do git). Prévia de link: YouTube/Vimeo pelo oEmbed, outros sites lendo só o começo da página, e **só endereços públicos** (nada de 127.x, 192.168.x etc.; testado).
  "Estudar com o Engram" (PDF): vira fonte (`Source`) numa matéria de quem estuda com o **mesmo nome da turma** (criada se não existir), sem duplicar.
- Frontend: `turmas/Itens.tsx` (aba **Atividades** com a lista, o detalhe e a janela "Adicionar material"), cartão do material no mural (abre o detalhe). Abas agora: Mural · Atividades · Pessoas · N. O "+" da aba Atividades (líder) abre direto "Adicionar material" (o menu Atividade/Material chega na parte 4). Sem o filtro Tudo/Atividades/Materiais até a parte 4.
- Acrescentado sem estar no mockup v4 (estava no v3): "Tirar da turma..." no ⋯ do detalhe, com confirmação.
- **Parte 3b (NÃO feita, decisão pendente):** compartilhar Matéria, Coleção ou texto do Inglês. O app todo é por usuário (cartões, questões e progresso ficam na linha do próprio usuário), então "cada um estuda com o próprio progresso" pede uma decisão de desenho (cópia ligada por aluno x visão compartilhada). Ver conversa.

### Decisões do Pedro sobre Turmas (02/11, valem para as próximas partes)
- **Compartilhar Matéria, Coleção e texto do Inglês = visão compartilhada** (não cópia ligada): o aluno lê direto o conteúdo do líder e o **progresso dele fica numa tabela separada** (cartões: tabela de progresso por pessoa; respostas de questões já são por pessoa). Aluno só lê; só o dono do conteúdo gera/edita; Tutor e estudo do aluno usam a IA dele. "Guardar uma cópia para mim" fica como opção. Sair da turma tira o acesso e o progresso fica guardado. A "porta" do acesso é `_own_materia`/`_own_source` (cerca de 47 usos) → passa a aceitar "é seu OU está compartilhado com sua turma (só leitura)". Matéria primeiro; Coleção do Inglês depois (posição de leitura e palavras salvas também por pessoa).
- **Convite de quem não é amigo vira pedido** (FEITO no d78): `TurmaMember.status = "convidado"` + `invited_by`; amigos entram direto, os outros veem o cartão "Fulana convidou você" com Aceitar/Recusar (`POST /turmas/{id}/convite/aceitar|recusar`); o líder vê "CONVITES ENVIADOS" em Pessoas e pode cancelar com `DELETE .../members/{uid}` (sem botão ainda). Quem foi convidado e usa o código/link aceita o convite na hora. Convidado ainda não acessa nada da turma (403).
- **"Estudar com o Engram"** (PDF): ação pessoal do aluno, vira *fonte* numa matéria dele e ele usa o estúdio com a IA dele (o que gerar é só dele). Agora pergunta "Em qual matéria?" (FEITO no d78: lista das matérias dele + "Nova matéria"; já vem marcada a matéria com o nome da turma, se existir, senão "Nova matéria"). Para cartões da turma toda, o líder usa o PDF como fonte na própria matéria e compartilha a matéria. Camadas: Matéria/Inglês = ferramentas pessoais; Turma = camada social (pessoas, mural, materiais, atividades).
- A tag "Dono"/"Líder" agora aparece também nos cartões automáticos do mural (FEITO no d78).
- **Pendência (depois):** leitor de documentos dentro da página (como o Classroom) e miniaturas reais do arquivo (PDF primeiro; Word/planilha com limites; PowerPoint difícil, só com LibreOffice no PC).
- **Não precisa agora:** botão para apagar comentário (moderação).
- **Aba Atividades em acordeão com temas** (mockup Turmas 5, FEITO no d78; tabelas `turma_topics` e `turma_items.topic_id`, rotas `/turmas/{id}/topics`, `PATCH .../items/{iid}` para mover; `GET .../items` agora devolve `{topics, items}`). Ainda sem o filtro Tudo/Atividades/Materiais e sem "Seus trabalhos" (chegam com a parte 4); temas vazios só aparecem para líderes; miniaturas são desenhos por tipo de arquivo: seções por tema que abrem e fecham, filtro de tema, "Recolher tudo", itens que expandem com cartão do arquivo e miniatura, "Seus trabalhos", "+" com Atividade / Material / Tema, "Mover para tema...".
- **Parte 4a FEITA no d79 — atividade tipo Tarefa** (`TurmaItem.kind="atv"`, `type="tarefa"`, `due_at`, `data_json {"inst"}`; tabela `turma_submissions` (item_id+user_id, text, files_json até 5 arquivos de 25 MB)). Rotas em `turma_items.py`: `POST /turmas/{id}/items/tarefa` (só líder; prazo opcional, com fuso, só no futuro), `POST/DELETE .../items/{iid}/submission` (só membro; 409 se já entregou; precisa de texto ou arquivo; cancelar apaga arquivos), `GET .../items/{iid}/submissions/{uid}/files/{n}/open` (autor ou líder; link assinado `t:"ts"`). Situação por aluno: `pend | late | sent | sent_late` (`_task_status`). Lista traz `my.status` (aluno) ou `stats {done,total}` (líder); detalhe traz `my` ou `subs` por aluno. Cartão da turma mostra "N atividades pendentes". Sair/ser removido/apagar atividade/apagar conta limpam entregas e arquivos. Front: `turmas/Tarefa.tsx` (NewTarefa com chips de prazo, MyWork "Seus trabalhos", TarefaDetalhe com "Seu trabalho"/"Entregas", DueChip), filtro Tudo/Atividades/Materiais, menu Criar > Atividade, cartão "postou uma atividade" no mural. Sem mockup para "Hoje" (não integrado).
- **Ainda NÃO feito da parte 4:** Questionário, Revisão, Leitura (dependem da visão compartilhada), Matéria/Coleção compartilhada, integração com Hoje (precisa de mockup), nota/devolver com comentário, tela "Você foi convidado" para quem não tem conta (precisa de mockup).

## Pendências
- **Mockup v13** (preparar as palavras por trás logo ao adicionar o texto): publicado, **aguardando aprovação**.
- **Erro 500** que ele viu ao tocar palavra: corrigido em teste (Postgres); se voltar, pedir o texto (Traceback) da janela preta.
- Testar no celular dele: áudio da lição tocando com a tela apagada.
- Melhorias do Inglês guardadas para depois: um áudio para o texto inteiro cortado em frases automaticamente; conferir "Marcar com IA"
  e palavras com vários sentidos com o Gemini real; melhorar o "Ouvir e escrever".
- Ideias de opinião (cada uma com mockup antes): "Editar texto" no ⋯ da linha da coleção + aviso de "falta coisa";
  nome melhor no ⋯ ("Editar texto (todas as frases)"); título padrão melhor para texto colado.
- Lista antiga (só quando ele pedir): passo de 2FA no login; segurança (segredo JWT por env, limite de tentativas, cookie httpOnly,
  e-mail real, OAuth, cifrar segredo TOTP, HTTPS, proteger URLs de mídia); modo offline; Classe, Prova, Notas, Código;
  escolha manual da IA; tirar "Chave de IA: em breve"; decidir "Pesquisa livre" x "Deep Search"; teste de 150 mil.
