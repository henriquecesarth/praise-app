# Publicação em produção, etapa 1

Criado em 2026-12-15. **Só plano: nada foi executado, configurado ou publicado.** Cada ação externa abaixo pede autorização própria do responsável. Etapa 2 (biblioteca de áudio): `2026-12-15-biblioteca-audio-producao.md`.

## Objetivo

Levar a produção (`praise-app-7a362`, API `praise-app-gray.vercel.app`, web de produção) do estado da `main` para o da branch `fix/louvaio-audit-remediation-20261113`: escalas, preparação, estudos, relatórios, notificações e perfil. A biblioteca de áudio **não** entra: as rotas `/audio-library` só existem em modo emulador e continuam assim nesta etapa. Piloto com plano cortesia para a igreja do responsável, sem Asaas real.

## Contexto verificado no código e no git

- A branch está 316 commits à frente da `main` e 0 atrás: o merge é fast-forward.
- Índices novos no arquivo (`backend/firestore.indexes.json`): `audio_recordings (songId, versionId, status)`, `devotionals (ministry_id, week_start, created_at, __name__)`, `notification_jobs (status, send_at)`. TTL em `expires_at` de `user_notifications`, `notification_jobs` e `notification_planner`.
- Sem `firestore.rules`. Sem migração ou backfill: os campos e as coleções novas são aditivos.
- Mudanças de contrato: `/liturgies` responde 410; comentários da escala dão 403 a quem não está escalado nem é admin; escala privada negada a membros; a confirmação já gravada prevalece ao editar a escala.
- O servidor só aceita produção com `VERCEL_ENV=production`, `NODE_ENV=production`, `JWT_SECRET`, projeto Firebase diferente de `demo-*` e de `louvaio-staging`, e e-mail de serviço do mesmo projeto. Com `PREVIEW_MODE` ou variável de emulador ele recusa subir.
- O build da web de produção exige `VITE_API_URL=https://praise-app-gray.vercel.app/api/v1` e `VITE_FIREBASE_PROJECT_ID=praise-app-7a362` (`publish-guard.ts`).
- O `.firebaserc` não está nesta pasta, mas o checklist de staging avisa que ele aponta para produção: todo comando de índice leva `--project` explícito.
- **Unknown / Not yet verified:** se a `main` dispara deploy automático na Vercel; o estado atual de produção (deploys, variáveis, índices, dados); faturamento do projeto Google; se a igreja já tem ministério em produção.

## Fora do escopo

Biblioteca de áudio (etapa 2); Asaas real; WhatsApp (só se o responsável decidir usá-lo no piloto); GAP-012, 016, 017, 020, 026 e 027; teto de armazenamento por ministério.

## Checklist de painéis (sem valores)

Marque cada item você mesmo. Eu não leio valores, só peço o "sim/não".

**A. Vercel, projeto da API, ambiente Production**
- [ ] Existem: `JWT_SECRET`, `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`, `FIREBASE_WEB_API_KEY`, `WEB_APP_URL`, `BILLING_PUBLIC_API_URL`, `NODE_ENV=production`.
- [ ] Novas desta etapa: `CRON_SECRET`; `AVATAR_R2_ACCOUNT_ID`, `AVATAR_R2_BUCKET`, `AVATAR_R2_ACCESS_KEY_ID`, `AVATAR_R2_SECRET_ACCESS_KEY`.
- [ ] `NOTIFICATIONS_SCHEDULER_ENABLED` fica **ausente** até o agendador estar ativo (passo 7).
- [ ] **Não** existem em Production: `PREVIEW_MODE`, `PREVIEW_ALLOWED_UIDS`, qualquer variável com "EMULATOR", `ASAAS_ENVIRONMENT=production`.
- [ ] Asaas: sem chave de produção. Com `ASAAS_API_URL` ausente ou de Sandbox, o provedor de cobrança fica inerte.
- [ ] Integração Git: anotar se a `main` dispara deploy de produção e se o deploy automático da branch de trabalho está desligado.

**B. Vercel, projeto da web, ambiente Production**
- [ ] `VITE_API_URL`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_API_KEY`, `VITE_PUBLIC_SUPPORT_EMAIL`, `VITE_CONTROLLER_DISPLAY_NAME`.
- [ ] Privacidade: `VITE_PRIVACY_CONTACT_EMAIL`, `VITE_ACCOUNT_DELETION_WEB_URL`.
- [ ] Web Push: `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`, `VITE_FIREBASE_VAPID_KEY`.
- [ ] **Ausentes ou `false`:** `VITE_EXPERIMENTAL_MP3_COMPRESSION`, `VITE_MINISTRY_AUDIO_LOCAL_SEPARATION`, `VITE_LOCAL_REHEARSAL_PACKAGES`, `VITE_LAME_WASM_URL`, `VITE_LAME_WASM_SHA256`, `VITE_DEMUCS_MODEL_URL`, `VITE_MINISTRY_AUDIO_EMULATOR`.

**C. Firebase / Firestore (projeto `praise-app-7a362`)**
- [ ] Índices: os 3 novos aparecem como "Enabled" (ou 25 no arquivo = 25 no console).
- [ ] TTL em `expires_at` nas 3 coleções: publicado pelo deploy dos índices; conferir no console que o estado chegou a "Ativo" (começa em "Criando").
- [ ] Autenticação: o provedor e-mail/senha está ligado e o domínio da web de produção está nos domínios autorizados.

**D. FCM e VAPID**
- [ ] Cloud Messaging API habilitada no projeto de produção.
- [ ] Par de chaves Web Push (VAPID) gerado no projeto de produção; a chave pública é a variável da web.
- [ ] App Android `com.louvaio.app` cadastrado no projeto de produção (o `google-services.json` do repositório já aponta para ele).

**E. Google Cloud (mesmo projeto)**
- [ ] Faturamento ativo (exigência do Cloud Scheduler).
- [ ] Cloud Scheduler API habilitada.
- [ ] Job novo `louvaio-production`: a cada 10 min, `GET /api/v1/internal/notifications/tick` com `Authorization: Bearer <CRON_SECRET>`; criar **pausado**.

**F. Cloudflare R2, fotos de perfil**
- [ ] Bucket privado `louvaio-profile-photos-production`.
- [ ] Token de API próprio, só nesse bucket (leitura e escrita), diferente de qualquer token de áudio.

**G. Asaas**
- [ ] Nenhuma ação. A trava do GAP-013 já recusa host de produção fora de `VERCEL_ENV=production`. Em Production, sem `ASAAS_API_KEY`, não há cobrança.

**H. Android**
- [ ] Keystore de release e `key.properties` disponíveis na sua máquina (fora do repositório).
- [ ] Faixa de distribuição do piloto decidida (teste interno na Play Store ou APK direto).

## Ordem

1. **Preparação, sem efeito no usuário.** Anotar os ids dos deploys atuais de produção (API e web) para a volta atrás; conferir os itens A a H; confirmar se o merge dispara deploy.
2. **Conferência local, sem rede de produção.** CI da branch verde (Backend, Web, Android); `git diff --check`; build da web com as variáveis de produção em modo de verificação do `publish-guard`; rodar `npm run check:mp3-distribution` (hoje não está em nenhum workflow) sobre o `dist` de produção.
3. **Dados (autorização 1).** Publicar os 3 índices com `firebase deploy --only firestore:indexes --project praise-app-7a362`; esperar "Enabled". O mesmo deploy publica as 3 políticas de TTL (`fieldOverrides` com `ttl: true`); não há passo separado no console, só a conferência de que ficaram "Ativo". Comparação feita em 2026-12-15 (leitura): produção tem 23 índices, todos presentes no arquivo; a criar: `audio_recordings`, `devotionals` e `notification_jobs`; nenhum só em produção; nenhum TTL em produção.
4. **Configuração (autorização 2).** Cadastrar em Production as variáveis novas (item A e B). `NOTIFICATIONS_SCHEDULER_ENABLED` fica de fora.
5. **Merge e deploy (autorização 3).** Fast-forward da branch na `main`, sem force. A Vercel faz o deploy da API e da web juntas; esperar os dois ficarem "Ready" e só então rodar o smoke. A autorização do merge cobre esse deploy.
6. **Smoke pós-deploy** (abaixo).
7. **Agendador (autorização 4).** Criar o job do Cloud Scheduler, ligar `NOTIFICATIONS_SCHEDULER_ENABLED=true`, redeployar a API, retomar o job e confirmar um tick 200.
8. **Plano cortesia (autorização 5).** `GRANT_DRY_RUN=1` primeiro; depois `grant-complimentary.ts <ministryId> <planId> <grantedBy> <motivo> <dias> --allow-production`. Só se o ministério da igreja existir em produção.
9. **Android (autorização 6).** AAB com `APP_ENV=production` e `API_BASE_URL` de produção; instalar no tablet e testar login, escala e notificação.

## Smoke pós-deploy

- [ ] `/api/health` 200; `/api/diag` sem dados internos.
- [ ] `/auth/me` sem sessão 401.
- [ ] Tick sem segredo 401; com o segredo 200 (depois do passo 7).
- [ ] Preflight CORS com a origem da web de produção 204.
- [ ] O pacote da web aponta para a API de produção e não contém o host de staging nem o de Sandbox do Asaas.
- [ ] `/audio-library` na API responde 404 (a etapa 1 não o expõe) e nenhum ministério mostra a biblioteca.
- [ ] Login real; criar escala; confirmar presença; notificação no navegador e no Android.
- [ ] Estudo: publicar e ler (usa o índice novo).
- [ ] Relatórios do líder.
- [ ] Foto de perfil: enviar, ver, remover; excluir uma conta de teste e conferir `account_photo_cleanups` vazio depois do tick.
- [ ] Console do Firebase: índices "Enabled" e TTL "Ativo". Logs da Vercel sem erro de configuração.

## Volta atrás

- **API e web:** promover de volta os deploys anteriores (API `praise-14v72ojpb`, web `praise-app-m7tn-bgk8g3cgx`) pelo painel da Vercel ou `vercel rollback`. Como a `main` é a Production Branch, um novo push na `main` refaz o deploy: não empurrar nada na `main` depois do rollback sem decidir antes.
- **Merge:** `git revert` na `main`; nada de force-push (regra do repositório).
- **Agendador:** pausar o job; `NOTIFICATIONS_SCHEDULER_ENABLED` removida (o envio volta a ser imediato, sem horário silencioso).
- **Dados:** aditivos. A versão antiga ignora campos e coleções novos; índices e TTL podem ficar. Nenhum dado é apagado pela volta.
- **Android:** sem volta rápida; retirar o AAB da faixa e manter a versão anterior.

## Riscos

- Código antes do índice: estudos, gravações e fila falham até o índice ficar "Enabled". Por isso o passo 3 vem antes do 5.
- Clientes antigos (aba de PWA aberta, APK antigo) recebem 410 em `/liturgies` e 403 em comentários.
- Sem o agendador, a remoção de fotos de contas excluídas e as novas tentativas de push não rodam.
- O estado real de produção é Unknown: se houver dados que o código novo trate diferente (escalas com participantes sem conta), só aparece no smoke.

## Autorizações necessárias

1. Publicar índices e TTL em produção. 2. Escrever variáveis na Vercel de produção. 3. Merge na `main` e deploy (API e web). 4. Criar o job do Cloud Scheduler e ligar o agendador. 5. Conceder o plano cortesia em produção. 6. Gerar e distribuir o AAB.

## Passo 1 (preparação), registro de 2026-12-15

Informado pelo responsável (não verificado nos painéis por mim):
- Production Branch da Vercel: `main`. **O merge na `main` dispara deploy de produção**, dos dois projetos ao mesmo tempo. O passo 5 deixa de ser "API, smoke, web": API e web sobem juntas e o smoke vem depois das duas. Por isso variáveis, índices e TTL precisam estar prontos antes do merge.
- Deploys de produção atuais (volta atrás): API `praise-14v72ojpb`, web `praise-app-m7tn-bgk8g3cgx`. Em produção a volta é pelo painel da Vercel (Deployments, "Promote to Production" no deploy anterior) ou `vercel rollback <deploy>`, não `vercel alias set`; o alias de domínio de produção é gerido pela Vercel.
- Domínio da web de produção: `praise-app-m7tn.vercel.app`. Consequência verificada no código: o CORS da API só aceita a origem de `WEB_APP_URL` (`cors.config.ts`); em Production ela precisa ser exatamente `https://praise-app-m7tn.vercel.app` (sem barra no final), senão a web não fala com a API. Esse domínio entra também nos domínios autorizados do Firebase Authentication.
- Ministério da igreja em produção: ainda não existe; será criado depois do deploy e receberá o plano cortesia (passo 8). O smoke de escala e estudo usa esse ministério ou uma conta de teste.
- Faturamento do `praise-app-7a362`: Blaze (Cloud Scheduler liberado).
- Android: Play Store, teste interno, conta paga. O AAB usa a versão e o código do `docs/mobile/release.md`; antes do upload conferir os `versionCode` já usados na Play Console.
- Fotos: bucket e token do R2 ainda a criar pelo responsável (item F).
- Demais itens de A a H: "não sei"; cada um é conferido com o responsável no passo em que for necessário (A e B no passo 4, C no passo 3, D e E nos passos 4 e 7, H no passo 9).

Verificado por mim, sem rede de produção:
- CI no commit `606fad5` (código): Backend CI, Web CI e Android, todos success. O HEAD atual (`09a1c0c`) só acrescenta os dois planos; CI desse commit: Unknown / Not yet verified.
- Backend `tsc --noEmit`: exit 0.
- O guard do build de produção da web exige a API `https://praise-app-gray.vercel.app/api/v1` e o Firebase `praise-app-7a362`; coerente com o domínio acima.

Pendente do passo 1 (a executar com autorização, só leitura): conferir o `dist` de produção com `check:mp3-distribution` e rodar `git diff --check` no estado final do merge. Os passos 2 em diante só começam com o ok do responsável.

## Passo 3 (índices e TTL), execução de 2026-12-15

- `firebase deploy --only firestore:indexes --project praise-app-7a362 --non-interactive`, sem `--force`: **falhou no TTL**. Os 3 índices foram criados (leitura posterior: 26 no projeto, 26 no arquivo, nenhum a criar, nenhum só em produção, nada apagado). A primeira política de TTL (`notification_jobs.expires_at`) recebeu **HTTP 403: "Project praise-app-7a362 has billing disabled"**. Nenhuma política de TTL existe em produção (`fieldOverrides` vazio na leitura posterior).
- Isso contradiz a informação de que o projeto está no Blaze. Possíveis causas: o projeto não está vinculado a uma conta de faturamento ativa; ou o Blaze está em outro projeto. Unknown até o responsável conferir em Console do Firebase, Uso e faturamento do `praise-app-7a362`.
- O estado "Enabled" dos 3 índices novos não pôde ser lido pelo CLI (`firestore:indexes` não informa estado) nem por `gcloud` (ausente nesta máquina). Conferir no console, aba Índices.
- Enquanto o faturamento estiver desativado: o Cloud Scheduler (passo 7) também fica bloqueado, e o TTL não pode ser publicado. **Bloqueia o passo 4 em diante** para notificações, e a Política de Privacidade (retenção de 90 dias) não pode ir ao ar sem o TTL.
- Depois de resolvido o faturamento, repetir o mesmo comando (idempotente: índices existentes são ignorados, só as 3 políticas de TTL são aplicadas) e conferir no console que as 3 chegaram a "Ativo".

### Passo 3, repetição (2026-12-15, após o faturamento ser vinculado)

- Mesmo comando, sem `--force`: **exit 0, "deployed indexes successfully"**.
- Leitura posterior pela API do Firestore com o login do próprio CLI (somente leitura): os 26 índices do projeto estão `READY`, inclusive `audio_recordings`, `devotionals` e `notification_jobs`.
- As 3 políticas de TTL (`user_notifications`, `notification_jobs`, `notification_planner`, campo `expires_at`) existem, mas estavam em **`CREATING`** na leitura logo após o deploy e ainda em `CREATING` ~4 minutos depois. **Ainda não "Ativo".** O passo 3 só fecha com as 3 em "Ativo"; nova conferência (console, ou a mesma leitura) antes do merge e antes do backfill.

## Passo 5 (merge e deploy), execução de 2026-12-15

- CI: sem execução para os commits só de documentação; aceito pelo responsável o CI verde de `606fad5` (delta só em `docs/`).
- Push fast-forward `5947309..f46543e` na `main`, sem force.
- A Vercel criou os deploys de produção `praise-qtsksb7kj` (API, projeto `praise-app`), `praise-app-m7tn-ovtvgrolm` (web) e `backend-9cv9cigil` (projeto `backend`, finalidade Unknown; ficou Ready). Eles **não assumiram os domínios sozinhos**: `praise-app-gray.vercel.app` e `praise-app-m7tn.vercel.app` continuaram nos deploys antigos até a promoção manual (a atribuição automática de domínios de produção parece desligada nos dois projetos; Unknown / Not yet verified).
- Promoção autorizada e feita com `vercel promote`: API `praise-qtsksb7kj` (`dpl_HSifRD2SXYwVUBxZSokb75WKiAcB`) e web `praise-app-m7tn-ovtvgrolm` (`dpl_UYTLCXAXK35Gm6LNVezHQp7a4LKd`). Os dois domínios passaram a apontar para elas (conferido com `vercel inspect`).
- Smoke sem sessão, PASS: health 200 e diag sem dados internos; `/auth/me` 401; tick sem segredo 401 e com segredo errado 401; rota interna do WhatsApp 401; `/liturgies` 401 e `/audio-library` 401 (sem sessão; a rota de áudio não existe em produção); preflight com a origem `https://praise-app-m7tn.vercel.app` 204 e `Allow-Origin` igual a ela; as origens de staging e `evil.example.com` não recebem `Allow-Origin`; web `/`, `/escalas`, `/sw.js` e `/push-sw.js` 200; o pacote (index + 7 scripts do precache) tem a API de produção e não tem `louvaio-staging`, `sandbox.asaas` nem LAME.
- Não feito: login real e demais itens do smoke com sessão; logs da Vercel; o 410 de `/liturgies` e o 403 de comentários (exigem sessão).
- Volta atrás, se preciso: `vercel promote` de `praise-14v72ojpb` (API) e `praise-app-m7tn-bgk8g3cgx` (web).

## Foto de perfil e agendador, 2026-12-15 (após o passo 5)

- Foto: o primeiro envio em produção deu `AccessDenied` do R2 (log de runtime: `PUT /api/v1/auth/me/avatar`, 15:00 de Brasília; as variáveis `AVATAR_R2_*` estavam presentes e o nome do bucket passou na validação). O responsável recriou o token do R2 (Object Read & Write, só `louvaio-profile-photos-production`) e atualizou `AVATAR_R2_ACCESS_KEY_ID` e `AVATAR_R2_SECRET_ACCESS_KEY` em Production. Redeploy `praise-hopijr41v` (`dpl_5qdarRgQfZqJxcddZvDdcE1H6Jhw`) e promoção; domínio conferido. Resultado do teste da foto: Unknown / Not yet verified (a confirmar pelo responsável).
- Agendador (passo 7): job do Cloud Scheduler de produção criado pausado pelo responsável; `NOTIFICATIONS_SCHEDULER_ENABLED=true` em Production; redeploy `praise-pfox20rdy` (`dpl_5SS1w5UnhpiseurfsZvD4evx71YZ`) promovido e conferido (health 200, `/auth/me` 401, tick sem segredo 401). Execução forçada do job com sucesso e job retomado (informado pelo responsável; não verificado por mim). Isso também liga a repetição da remoção de fotos de contas excluídas (GAP-022).
- Deploy de produção vigente da API: `praise-pfox20rdy`; anteriores para volta atrás: `praise-hopijr41v`, `praise-qtsksb7kj`, `praise-14v72ojpb`. Web: `praise-app-m7tn-ovtvgrolm`; anterior `praise-app-m7tn-bgk8g3cgx`.
- TTL: lido uma vez em 2026-12-15, depois do deploy: as 3 políticas (`user_notifications`, `notification_jobs`, `notification_planner`, campo `expires_at`) em **ACTIVE**. Passo 3 fechado.
- Pendência observada: erros `UNAUTHORIZED` nas rotas internas do WhatsApp nos logs (cron externo com o `CRON_SECRET` antigo, se existir).

## Backfill de `expires_at` dos `user_notifications` antigos

Motivo: o TTL só apaga documentos que tenham `expires_at`; os `user_notifications` criados pela versão antiga em produção não o têm e nunca expirariam, contra o que a Política de Privacidade promete (90 dias).

- Script `backend/scripts/backfill-notification-expires-at.ts` (lógica em `backend/src/scripts/`, com teste), no padrão do `grant-audio-library.ts`: carrega o `.env`, usa a mesma trava de ambiente (`resolveGrantTarget`): só `louvaio-staging`, a menos que `--allow-production`; aborta com emulador ativo.
- **Dry-run por padrão:** só grava com `--apply`. O dry-run imprime, sem escrever, quantos documentos foram lidos, quantos já têm `expires_at`, quantos receberiam, quantos têm `created_at` ausente ou inválido (somente ids, sem conteúdo) e **quantos expirariam logo que o TTL estiver ativo** (`created_at` com mais de 90 dias).
- Regra: para cada documento de `user_notifications` sem `expires_at`, gravar `expires_at` = `created_at` (texto ISO) + 90 dias, como `Timestamp` do Firestore, o mesmo tipo e prazo de `NotificationRepository` (`RETENTION_MS`). Nunca sobrescreve um `expires_at` existente; documento com `created_at` inválido é pulado e listado, não corrigido.
- Execução por páginas ordenadas pelo id do documento, em lotes de até 400 escritas (`BulkWriter`/batch), idempotente (reexecutar não altera nada), com contagem final e código de saída diferente de zero em erro.
- **Ordem em produção:** (1) TTL "Ativo" em `user_notifications`; (2) dry-run e leitura do relatório pelo responsável; (3) `--apply` com autorização própria, **antes** de a Política de Privacidade ir ao ar; (4) conferir de novo com o dry-run (zero a gravar). Com o TTL ativo, os documentos com mais de 90 dias são apagados pelo Firestore logo depois do backfill: é o efeito desejado, por isso o número do passo 2 precisa de ok.
- Testes antes do commit: unidade com o cálculo de data e os casos inválidos; emulador com documentos com e sem `expires_at`; trava de ambiente. Rodar primeiro em `louvaio-staging`.

### Implementado (2026-12-15)

- `backend/src/scripts/backfill-notification-expires-at.core.ts` (lógica pura, com `BackfillStore` injetado), `…core.test.ts` (19 testes, PASS: classificação, prazo igual ao de `NotificationRepository`, dry-run sem escrita, idempotência, conflito entre leitura e escrita, paginação, argumentos e a trava de vencidos) e `backend/scripts/backfill-notification-expires-at.ts` (entrada: `npx tsx scripts/backfill-notification-expires-at.ts [--apply] [--allow-production]`). `tsc --noEmit` do `src` e da entrada: exit 0. Sem teste de emulador do Firestore (a escrita com `lastUpdateTime` não foi exercitada contra um banco): NOT_EXECUTED.
- Revisão (`feature-reviewer`, somente leitura): PASS, sem bloqueio. Corrigido depois dela, com teste e sem nova revisão: (1) `--apply` recusa gravar, antes de escrever, se houver documentos já vencidos (o TTL os apagaria sem volta), a menos que `--max-expired=<n>` aceite o número; (3) o script aborta se o projeto Firebase realmente inicializado for diferente do projeto verificado pela trava; (5) `created_at` só vale com `Z` ou deslocamento, e dia inexistente (02-31) é inválido. Não tratado: contar à parte um `expires_at` de tipo errado (o repositório sempre grava Timestamp) e a escrita um documento por vez (lenta, mas segura e repetível). O adaptador do Firestore do script (ordem por id, `select`, `lastUpdateTime`, códigos 9 e 5) só é exercitado de verdade numa execução real: antes de produção, rodar em `louvaio-staging` em dry-run e depois com `--apply`.
- **Dry-run em produção** (autorizado; leitura pela sessão do `firebase` CLI, só os campos `created_at` e `expires_at`, mesma lógica do script): 1 documento lido em 1 página; 0 já com `expires_at`; **1 receberia** `expires_at`; 0 vencidos agora; `created_at` 2026-10-24 (prazo 2027-01-22); 0 com `created_at` ausente ou inválido. O dry-run não gravou nada. Rodar de verdade (`--apply`) ainda **não foi autorizado**.

## Painéis informados pelo responsável, 2026-12-15 (não verificados por mim)

- Firebase Authentication, produção: domínio `praise-app-m7tn.vercel.app` adicionado aos autorizados (item C).
- R2 de fotos (item F): bucket `louvaio-profile-photos-production` e token próprio criados; as 4 variáveis `AVATAR_R2_*` estão na Vercel da API, **só em Production** (item A). Smoke de foto: só depois do deploy.
- Continua aberto: faturamento do `praise-app-7a362` (ver "Passo 3"); `WEB_APP_URL`, `CRON_SECRET` e demais variáveis de A e B; VAPID e Cloud Messaging (D).

## Passo 4 (variáveis), confirmação do responsável, 2026-12-15 (não verificada por mim)

- Faturamento vinculado ao `praise-app-7a362`. `WEB_APP_URL` exatamente `https://praise-app-m7tn.vercel.app`; `CRON_SECRET` novo criado; variáveis obrigatórias da API e da web presentes; nenhuma variável proibida (`PREVIEW_*`, `EMULATOR`, `ASAAS_ENVIRONMENT=production`) nem experimental de áudio em Production; `NOTIFICATIONS_SCHEDULER_ENABLED` ainda não criada (passo 7).
- Web Push: `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID` e `VITE_FIREBASE_VAPID_KEY` de produção criadas; Cloud Messaging API habilitada; app Android `com.louvaio.app` cadastrado.

## Passo 2 (conferência local), 2026-12-15

- `vite build` da web em modo de produção (`VERCEL_ENV=production`, API `praise-app-gray.vercel.app/api/v1`, projeto `praise-app-7a362`, chaves públicas de mentira só para passar no guard), em pasta do scratchpad: **PASS** em 44 s; o `publish-guard` aceitou o destino de produção.
- `check:mp3-distribution --expect-absent` sobre esse build: **PASS** (nenhum codificador, `.wasm` do LAME ou cópia embutida). O único `.wasm` do pacote é o `ort-wasm-simd-threaded.jsep` (onnxruntime-web, inferência; não é codificador).
- O pacote contém o host da API de produção e nenhum `louvaio-staging` nem host de Sandbox do Asaas.
- Build temporário apagado (32,6 MB). `git diff --check` do plano: limpo.
- Não verificado: o build com as variáveis reais da Vercel; os arquivos de teste do CI deste commit (o CI verde é de `606fad5`).

## Passo 8 (plano cortesia) e verificação, 2026-12-15

- Backfill em produção (executado pelo responsável com a conta de serviço, na máquina dele): dry-run e `--apply`; a única notificação existente recebeu `expires_at` (criação 2026-10-24 + 90 dias = 2027-01-22, tipo Timestamp). Novo dry-run, lido por mim: 0 a gravar, 0 vencidos. Com o TTL já ACTIVE, a condição para publicar a Política de Privacidade (retenção de 90 dias) está atendida.
- Plano cortesia: o responsável criou o ministério da igreja (**Louvor Exemplo**, `<id-do-ministerio>`) e concedeu o plano `premium` por 365 dias com `grant-complimentary --allow-production`. Verificado por mim (leitura pela sessão do `firebase` CLI, só leitura): é a única assinatura cortesia do projeto; ministério existe; `plan_id: premium`, `subscription_mode: complimentary`, `billing_status: active`, `granted_at` 2026-12-15T20:24Z, `expires_at` 2027-12-15, sem carência, 0 blocos extras; `granted_by` preenchido (valor não exibido). Sem chamada ao Asaas.
- Scheduler de produção: execuções automáticas com sucesso e foto de perfil funcionando em produção (informado pelo responsável).
- Ainda sem verificação com sessão (login real): `/liturgies` 410, comentários 403 para quem não está escalado, telas principais.

## Passo 9 (Android), em andamento

- Distribuição: Play Store, teste interno (conta já paga). Build local do AAB de produção autorizado pelo responsável; arquivos grandes apagados ao final. `versionCode` e rascunho do formulário "Segurança dos dados": ver a seção seguinte quando preenchida.

## Progress Notes

- 2026-12-15: plano criado e aprovado pelo responsável. Próximo: o responsável confere a checklist de painéis (A a H); nenhuma ação externa feita.
