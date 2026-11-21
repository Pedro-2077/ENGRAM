# Plano do Engram: deploy e uso offline

Aprovado pelo Pedro em 16/11/2026. Ordem combinada: **primeiro o deploy, depois o offline**
(o offline precisa de uma nuvem para sincronizar). Cada item com tela nova ou aviso visível
passa por mockup no canvas "APP de Estudo — Mockup" antes de implementar.

Legenda: [ ] a fazer · [x] feito

---

## Parte 1 — Antes do deploy (código)

1. [x] **IP real atrás do proxy** (só servidor, sem mockup)
   No servidor, todo mundo chega por um "porteiro" (proxy). Hoje o limite de tentativas
   (ratelimit) usa o IP de quem chama; sem ajuste, todos os usuários teriam o IP do porteiro
   e um usuário errando a senha travaria o login de todo mundo.
   Fazer: ler o IP real do cabeçalho do proxy só quando o servidor estiver configurado para
   confiar nele (variável de ambiente), nunca por padrão.

2. [x] **Confirmar o e-mail ao criar conta** (tem tela nova → mockup antes)
   Motivo: no teste de 16/11 a conta estava com `pedro@gmail.com` (e-mail de outra pessoa) e o
   "Esqueci a senha" mandou o link para um estranho. A conta só fica confirmada depois que a
   pessoa clica no link que chegou no e-mail dela. Pensar: o que a conta não confirmada pode
   fazer, reenviar o link, trocar o e-mail no Perfil também pedir confirmação.

3. [x] **Turmas da outra sessão**: terminar e commitar (ou deixar de fora) antes de subir.
   Arquivos ainda sem commit: CONTEXTO.md, backend/app/db.py, models.py, turma_items.py,
   turmas.py, tests/test_turma_items.py, frontend/src/api.ts, frontend/src/turmas/*.

4. [x] **Criptografar o segredo do 2FA no banco** (só servidor). Espera o commit do item 3,
   porque mexe em models.py e db.py.

5. [x] **Separar modo local (PC) e produção (servidor)** — 20/11/2026
   Uma chave só, `APP_ENV`: `local` no PC (arquivos na pasta, e-mail na outbox) e `production` no
   servidor (já vem no `Dockerfile`). Em produção o servidor confere todas as peças na partida e
   **não liga** se faltar alguma, dizendo o que falta (`config.production_problems`). Em produção a
   documentação automática da API (`/docs`) fica desligada. Modelo das variáveis em `backend/.env.example`.

6. [x] **Arquivos fora do servidor (depósito S3)** — 20/11/2026
   `backend/app/storage.py`: `STORAGE=local` (pasta, como antes) ou `STORAGE=s3` (Neon Object
   Storage; serve também para Cloudflare R2 só mudando as variáveis). Cada arquivo tem uma
   **etiqueta fixa** (a chave: `<id>.<ext>` ou `turmas/<id>.<ext>`), a mesma no PC e na nuvem; é por
   ela que o offline vai guardar arquivos no aparelho. O servidor confere quem pode ver e devolve um
   **ticket** (link assinado de 6 h, redirecionamento 302) que leva o navegador direto ao depósito:
   o arquivo não passa pelo servidor (o Render grátis tem tráfego limitado). Exceção: quando o app
   lê o áudio por código ("Marcar automático" do inglês), pede `?via=app` e o servidor entrega os
   bytes (o depósito fica em outro endereço e o navegador bloquearia).
   Mudança dos arquivos do PC: `python -m app.subir_arquivos` (só conta) e `--enviar` (sobe; pula o
   que já está lá, dá para repetir).

7. [x] **Pipeline mínima de qualidade e segurança (grátis)** — 20/11/2026
   `.github/workflows/qualidade.yml` a cada push: testes do servidor, telas compilam, segredos
   vazados (gitleaks; `.gitleaksignore` só com as senhas de mentira dos testes), bibliotecas com
   falha conhecida (pip-audit e npm audit). `.github/dependabot.yml`: avisos semanais de atualização.
   Já na primeira rodada achou a `python-jose` com falha sem correção → trocada pela `PyJWT`.
   Foco é o mínimo; nada de ferramentas pesadas antes do primeiro deploy.

8. [ ] **Política de Privacidade** (LGPD: o app guarda e-mails e dados de estudo). Pode vir
   logo depois do primeiro deploy.

9. [ ] **Login por cookie httpOnly** em vez do token guardado no navegador (mais seguro).
   Pode vir depois do primeiro deploy.

## Parte 2 — Deploy grátis (configuração)

Decidido em 20/11/2026: **tudo grátis**. Railway saiu (o teste grátis acabou), Oracle saiu (pede CNPJ
ativo), banco do Render saiu (é apagado em 30 dias). Conferido nos sites oficiais em 20/11/2026.

| Peça | Serviço | Grátis | Cuidado |
|---|---|---|---|
| Servidor (a "cozinha") | **Render** (Web Service, Docker), região Virgínia | 750 h/mês (dá 1 serviço ligado o mês todo) | dorme após 15 min sem visita (~1 min para acordar); sem disco permanente; tráfego de saída limitado (sem cartão, passa do limite = suspenso até o mês seguinte) |
| Banco (o "caderno") | **Neon** PostgreSQL, região `aws-us-east-1` (Virgínia) | 1 GB, 100 CU-horas/mês, volta no tempo até 6 h | dorme após 5 min sem uso (bom: só gasta horas quando alguém usa) |
| Arquivos (o "depósito") | **Neon Object Storage** (bucket privado, mesmo projeto) | 5 GB | serviço novo; se der problema ou faltar espaço, trocar para Cloudflare R2 (10 GB) só pelas variáveis |
| Despertador | **UptimeRobot** chamando `/api/health` a cada 5 min | 50 monitores | `/api/health` **não toca no banco**: o servidor fica acordado sem gastar as horas do Neon |

Variáveis do serviço no Render (nunca no GitHub):
| Variável | Valor |
|---|---|
| `APP_ENV` | `production` (já vem no Dockerfile) |
| `DATABASE_URL` | endereço do banco no Neon |
| `SECRET_KEY` | chave nova e longa (nunca a do PC) |
| `DATA_KEY` | a chave que embaralhou o 2FA no PC (a SECRET_KEY do PC) — ver abaixo |
| `STORAGE` | `s3` |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | do depósito no Neon (credencial com `storage:read` + `storage:write`) |
| `PROXY_HOPS` | `1` |
| `APP_URL` | `https://<serviço>.onrender.com` (depois o domínio) |
| `CORS_ORIGINS` | o mesmo endereço do `APP_URL` |
| `BREVO_API_KEY`, `EMAIL_FROM`, `EMAIL_FROM_NAME` | os do Brevo (com a chave nova) |
| `AI_PROVIDER` e chaves de IA | como no `.env` do PC, se houver chave geral |

Ordem:
- [x] Neon: projeto `engram` (aws-us-east-1, Postgres 18), bucket privado `engram-arquivos` e credencial — 20/11/2026.
      Segredos no PC em `backend/neon.env` (ignorado pelo git); `testar_nuvem.bat` confere banco e depósito.
- [x] Render: serviço `engram` (Docker, Virgínia, Free), **https://engram-7w8o.onrender.com**, Health Check
      `/api/health`, Auto-Deploy **After CI Checks Pass** — 20/11/2026. Variáveis coladas de `backend/render.env`
      (no PC, ignorado pelo git; SECRET_KEY nova, DATA_KEY = SECRET_KEY antiga do PC).
- [x] Mudança de casa com `mudar_para_nuvem.bat` — 20/11/2026: 33 tabelas e 2389 linhas iguais; 211 arquivos (52,3 MB).
      **Não rodar de novo**: agora a nuvem é a casa oficial e o script apaga o banco da nuvem.
- [x] `DATA_KEY` = a mesma chave do PC (no PC, sem DATA_KEY, ela vem da SECRET_KEY do PC). Se não
      bater, o código do app autenticador não confere: entrar com um código de reserva e ligar as
      duas etapas de novo.
- [x] UptimeRobot: monitor "Engram" em `https://engram-7w8o.onrender.com/api/health`, a cada 5 min (o plano grátis
      só checa com HEAD; o `/api/health` aceita HEAD e GET).
- [x] Teste: login, matérias, cartões e arquivos funcionando no site — 20/11/2026.
- [ ] Teste no celular (instalar pelo navegador). O PC vira só a "oficina" (testes); a nuvem é a casa oficial.
      Não apagar nada do PC nos primeiros dias.
- [ ] Rodar com 1 processo só (o limite de tentativas fica na memória do processo; já no Dockerfile).

Depois:
- [ ] Domínio do Engram (GitHub Student Developer Pack → Name.com) + HTTPS; trocar `APP_URL` e `CORS_ORIGINS`.
- [ ] Brevo: autenticar o domínio (SPF, DKIM, DMARC) e trocar `EMAIL_FROM` para `contato@<dominio>`.
- [ ] **Trocar segredos que apareceram no chat** (20/11): senha do banco do Neon (Roles → Reset password), chave do
      depósito (revogar e criar outra) — atualizar `neon.env`, `render.env` e o Render.
- [ ] Brevo: **trocar a chave de API** (a atual apareceu no chat em 16/11). Nova chave:
      acesso Restrito, só "E-mails transacionais = Todos".
- [ ] Brevo: religar o bloqueio de IP das chaves de API com os IPs de saída do Render (conferir no painel).
- [ ] `railway.json` pode sair do repositório (não usamos mais o Railway).

## Parte 3 — Depois do deploy: Engram offline ("offline-first")

Objetivo do Pedro: no ônibus ou na rua, sem internet, o Engram funciona como um app normal
com o que estava salvo na última vez online; com internet, sincroniza com a nuvem. Vale para
celular e computador (o mesmo PWA instalado). A versão web segue sempre online.

### Como funciona (analogia: caderno e pasta do escritório)
Sem internet você anota no **caderno** (memória do aparelho). Quando volta a ter internet,
passa as anotações para a **pasta oficial** (a nuvem) e pega o que mudou lá.

Peças técnicas:
- **App guardado no aparelho** (service worker): telas e código abrem em modo avião.
- **Dados guardados no aparelho** (IndexedDB do navegador): cópia das matérias, cartões,
  textos de inglês etc.
- **Fila de mudanças**: tudo feito offline entra numa fila; com internet, a fila sobe e o app
  baixa o que mudou na nuvem.

### Regras e cuidados
- **Conflito entre aparelhos**: revisões não dão conflito (cada revisão é um fato com data e
  hora, todas contam). Edição do mesmo conteúdo em dois aparelhos offline: vale a mais recente.
- **IA precisa de internet** (Tutor, gerar, traduzir, pesquisar, explicar palavra): offline
  esses botões ficam desativados com aviso "precisa de internet"; o que já foi gerado continua.
- **Espaço**: texto e cartões pesam pouco; áudios e PDFs pesam. Botão
  **"Baixar para usar offline"** por coleção/matéria.
- **iPhone**: o Safari pode limpar dados de site pouco usado; instalado na tela de início isso
  costuma não acontecer, e se acontecer a nuvem tem tudo (baixa de novo).
- **Login**: a primeira entrada no aparelho precisa de internet.
- **Turmas**: offline mostra como estava na última sincronização.

### Ligação com a estrutura do deploy
- O app abre do aparelho: o servidor dormindo (Render grátis) só atrasa a sincronização, não a tela.
- Arquivos guardados no aparelho **pela etiqueta fixa** (a chave do depósito), nunca pelo endereço
  do ticket (o ticket vence em horas). Para baixar por código, usar `?via=app` (ou liberar CORS no
  depósito, se o Neon permitir).
- A sincronização vai precisar de "data da última mudança" nos dados (entra nas fases abaixo).

### Fases (cada uma com mockup quando tiver algo visível)
1. [x] **Abrir offline e ver** (20/11/2026, mockup "Offline 1" v2 aprovado): `frontend/src/offline.ts` guarda toda
       leitura (GET) no Cache Storage do navegador, separado por conta e apagado ao sair; ao abrir com internet,
       sincroniza em silêncio (listas, cada matéria, tutor, inglês); sem internet, lê do caderno. Ícone discreto
       (nuvem cortada amarela; girando ao sincronizar; nuvem verde 2 s; vermelha se falhar), caixinha de detalhes,
       recado ao tentar revisar/gravar, aviso na tela de entrar. Arquivos (áudio/PDF) ficam para a fase 4.
       indicador de "sem internet" / "sincronizado às HH:MM".
2. [x] **Revisar offline** (20/11/2026, mockup "Offline 2" v2 aprovado): revisões de cartões e frases do inglês
       sem internet vão para um bloquinho no aparelho (por conta; não é apagado ao sair) e sobem em ordem quando a
       internet volta, com a hora do aparelho (`at`) e um id (`op`) para o servidor não contar duas vezes
       (`review_guard.OfflineOp`). Número no ícone com as revisões esperando; cartão revisado não reaparece.
       **Saber se está tudo salvo:** a sincronização conta o que tentou e o que conseguiu (nuvem girando com
       "X de Y" ao clicar, verde quando tudo salvo, amarela "Faltou salvar" com o nome do que faltou) e a tela
       **Configurações › Usar sem internet** mostra a situação, o que está guardado e "Salvar tudo agora".
3. [x] **Editar offline** (20/11/2026, mockup "Offline 3" aprovado): criar, editar e apagar cartões e questões; mudar
       inglês, tradução, negrito e expressões das frases. Vai para o bloquinho (etiqueta "Esperando para subir"); sobe
       com a hora do aparelho (X-Offline-At) e um número único (X-Offline-Op, não repete). Vale a mais recente: se o item
       foi mudado depois em outro aparelho (coluna edited_at), a edição antiga não entra (409) e aparece o recado.
       Imagem e áudio novos continuam precisando de internet. Responder questões sem internet: fica para depois.
4. [x] **"Baixar para usar offline"** (20/11/2026, mockup "Offline 4" aprovado; feita antes da 3): `frontend/src/downloads.ts`
       guarda os arquivos na gaveta `engram-arquivos-v1` pela etiqueta fixa; `public/sw-arquivos.js` (no service worker)
       entrega de lá, com ou sem internet (recorta o pedaço pedido do áudio). Leves (imagens e áudios dos cartões,
       áudio das frases) baixam sozinhos depois do "Salvar tudo"; pesados por ↓ (ao lado de "Ouvir tudo" na coleção,
       no cartão da turma), com o tamanho antes; arquivo novo baixa sozinho. Configurações › Usar sem internet lista o
       que foi baixado, o espaço e "Remover". O servidor entrega os bytes com `?via=app` (lições e materiais).
       Também passou a guardar o mural, os materiais e as atividades de cada turma no "Salvar tudo".

## Depois do offline: site de abertura (combinado em 20/11/2026)
- [ ] One page de abertura (base: "Abertura (scroll)" do canvas) como primeira página para quem **não está logado**,
      com "Entrar" no topo (login por ali mesmo) e botões **Instalar no celular** / **Instalar no computador**.
- [ ] Botões inteligentes: Chrome/Edge (PC) e Android instalam com um clique (beforeinstallprompt);
      iPhone mostra o guia Compartilhar → Adicionar à Tela de Início; outros navegadores, passo a passo.
- [ ] Quem abre o app já instalado vai direto para o Engram, sem a abertura.
- [ ] Opcional depois: .exe (Tauri/Electron; sem certificado pago o Windows avisa) e APK/Play Store.

## Atualizações (vale para tudo acima)
Mockup aprovado → implementação → teste no PC (iniciar.bat) → push no GitHub → o servidor
atualiza sozinho → web, computador e celular recebem a versão nova na próxima vez que abrem.
Sem loja e sem "baixe a versão nova". Se um dia quiser Play Store / App Store, dá para
"embrulhar" o mesmo app depois, sem reescrever.

A página de download do mockup inicial continua: os botões viram "Instalar no computador" e
"Instalar no celular", cada um mostrando o passo certo para o aparelho (Chrome/Edge: Instalar
app; Android: Instalar app; iPhone: Safari → Adicionar à Tela de Início).
