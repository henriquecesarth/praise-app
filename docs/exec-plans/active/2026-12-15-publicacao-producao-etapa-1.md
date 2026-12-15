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
- [ ] TTL ativo em `expires_at` nas 3 coleções (estado "Ativo").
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
3. **Dados (autorização 1).** Publicar os 3 índices com `firebase deploy --only firestore:indexes --project praise-app-7a362`; esperar "Enabled". Ligar o TTL das 3 coleções.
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

## Progress Notes

- 2026-12-15: plano criado e aprovado pelo responsável. Próximo: o responsável confere a checklist de painéis (A a H); nenhuma ação externa feita.
