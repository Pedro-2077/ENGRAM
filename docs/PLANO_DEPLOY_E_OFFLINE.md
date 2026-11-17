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

5. [ ] **Banco e arquivos no servidor**
   - Banco: PostgreSQL com backup automático (no PC hoje é arquivo local).
   - Arquivos (áudios, imagens, PDFs em backend/media): disco permanente do servidor ou um
     "depósito" na nuvem (armazenamento de objetos).
   - Passar os dados do PC para o banco do servidor, uma vez só.

6. [ ] **Política de Privacidade** (LGPD: o app guarda e-mails e dados de estudo). Pode vir
   logo depois do primeiro deploy.

7. [ ] **Login por cookie httpOnly** em vez do token guardado no navegador (mais seguro).
   Depende da hospedagem escolhida; pode vir depois do primeiro deploy.

## Parte 2 — Dia do deploy (configuração, sem código)

Hospedagem escolhida em 17/11/2026: **Railway** (plano Hobby, US$ 5/mês com US$ 5 de uso incluídos).
O projeto já está pronto para ele: `Dockerfile` (monta as telas e o servidor num container só),
`.dockerignore` (nunca leva `.env`, chaves, banco ou arquivos locais) e `railway.json` (saúde em
`/api/health`, 1 cópia só, reinicia se cair).

Serviços no Railway: **Engram** (este repositório, do GitHub) + **PostgreSQL** + um **volume** (disco
permanente) montado em `/data` no serviço Engram.

Variáveis do serviço Engram:
| Variável | Valor |
|---|---|
| `DATABASE_URL` | referência ao PostgreSQL do Railway (`${{Postgres.DATABASE_URL}}`) |
| `SECRET_KEY` | chave nova e longa (sem ela o servidor nem liga, de propósito) |
| `DATA_KEY` | a mesma chave que embaralhou o 2FA no PC (ver abaixo) |
| `MEDIA_DIR` | `/data/media` (imagens, áudios e materiais das Turmas no disco permanente) |
| `PROXY_HOPS` | `1` |
| `APP_URL` | `https://<dominio>` (ou o endereço `.up.railway.app` até o domínio sair) |
| `CORS_ORIGINS` | o mesmo endereço do `APP_URL` |
| `BREVO_API_KEY`, `EMAIL_FROM`, `EMAIL_FROM_NAME` | os do Brevo (com a chave nova) |
| `AI_PROVIDER` e chaves de IA | como no `.env` do PC, se houver chave geral |


- [ ] Escolher a hospedagem. Sugestão: **Railway** (Pedro já usa no Cariocars; roda o servidor
      e o PostgreSQL juntos e publica sozinho a cada push no GitHub).
- [ ] Domínio do Engram (GitHub Student Developer Pack → Name.com, ex.: `.app`) + HTTPS.
- [ ] `SECRET_KEY` nova e longa (nunca a do PC).
- [ ] `DATA_KEY` (a chave que embaralha o segredo das duas etapas): na hora de passar os dados do PC
      para o servidor, usar a MESMA chave do PC (no PC, sem DATA_KEY, ela vem da SECRET_KEY do PC).
      Se não bater, o código do app autenticador não confere: entrar com um código de reserva e
      ligar as duas etapas de novo.
- [ ] `APP_URL` = endereço do domínio (é o que vai nos links dos e-mails; a logo do e-mail
      passa a aparecer no Gmail).
- [ ] Brevo: autenticar o domínio (SPF, DKIM, DMARC) e trocar `EMAIL_FROM` para algo como
      `contato@<dominio>`.
- [ ] Brevo: **trocar a chave de API** (a atual apareceu no chat em 16/11). Nova chave:
      acesso Restrito, só "E-mails transacionais = Todos".
- [ ] Brevo: **religar o bloqueio de IP das chaves de API**, autorizando só o IP do servidor
      (hoje está desligado porque o IP de casa muda).
- [ ] `CORS_ORIGINS` com o domínio.
- [ ] Rodar com 1 processo só (o limite de tentativas fica na memória do processo).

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

### Fases (cada uma com mockup quando tiver algo visível)
1. [ ] **Abrir offline e ver** tudo como estava na última sincronização (só leitura) +
       indicador de "sem internet" / "sincronizado às HH:MM".
2. [ ] **Revisar offline**: cartões do dia e frases do inglês, com a fila sincronizando depois.
3. [ ] **Editar offline** (cartões, questões, frases), com a regra de conflito.
4. [ ] **"Baixar para usar offline"** para áudios e PDFs.

## Atualizações (vale para tudo acima)
Mockup aprovado → implementação → teste no PC (iniciar.bat) → push no GitHub → o servidor
atualiza sozinho → web, computador e celular recebem a versão nova na próxima vez que abrem.
Sem loja e sem "baixe a versão nova". Se um dia quiser Play Store / App Store, dá para
"embrulhar" o mesmo app depois, sem reescrever.

A página de download do mockup inicial continua: os botões viram "Instalar no computador" e
"Instalar no celular", cada um mostrando o passo certo para o aparelho (Chrome/Edge: Instalar
app; Android: Instalar app; iPhone: Safari → Adicionar à Tela de Início).
