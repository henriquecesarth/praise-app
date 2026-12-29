# Demonstração no staging (2026-12-09)

Deploy e publicação de índice exigem autorização explícita. Nunca rodar em produção.

## Ordem

1. **Contas.** Usar duas contas já existentes no staging, um líder e um membro. Não criar contas novas sem perguntar.
2. **Allowlist.** Os UIDs das duas contas precisam estar em `PREVIEW_ALLOWED_UIDS` do projeto da API de staging, antes do deploy da API.
3. **Índices.** Em `backend/`:
   `firebase deploy --only firestore:indexes --project louvaio-staging`
   Sem o `--project`, o `.firebaserc` aponta para **produção**; não alterar o arquivo. Publica o índice novo de `devotionals` e o pendente de `audio_recordings`. Esperar o status "Enabled" antes do passo 4.
4. **Deploy Preview manual**, da API e depois da web (o auto-deploy por Git está desligado): `scripts/vercel-staging-deploy.sh api` e `scripts/vercel-staging-deploy.sh web` (worktree limpo do HEAD, projeto conferido, `.vercelignore` da raiz versionado, alias e conferência dos nomes enviados; o commit precisa estar feito). O passo a passo manual abaixo é só referência: Na raiz do checkout, com `VERCEL_ORG_ID` e `VERCEL_PROJECT_ID` do projeto (`praise-app` = API, `praise-app-m7tn` = web):
   `vercel deploy --yes` (nunca `--prod`), depois `vercel alias set <url do preview> louvaio-staging-api.vercel.app` (ou `-web`).
   Antes de cada deploy, crie na raiz do checkout um `.vercelignore` com as linhas `mobile/`, `.env`, `.env.local` e `.env*.local`. O `vercel link` grava um `.env.local` (token OIDC) no checkout; apague-o antes de `vercel deploy`. Conferência em 2026-12-16 no deploy `praise-bfbylsimv`: nenhum `.env` ou `.env.local` foi enviado (só `backend/.env.example`, o modelo versionado), lida pela API de arquivos do deployment (`vercel api /v6/deployments/<id>/files`), só nomes.
   A API usa a `PREVIEW_ALLOWED_UIDS` geral de Preview.
5. **Dados.** Em `backend/`, em um terminal interativo (as senhas são digitadas sem eco e não são gravadas):
   `npx tsx scripts/demo-staging-seed.ts <e-mail do líder> <e-mail do membro>`
   Os demais integrantes são só nomes ("sem conta"). Rodar no dia da demonstração ou na véspera: as escalas futuras são criadas a +5 e +12 dias. O script recusa um segundo ministério "Louvor — Demonstração"; se parar no meio, excluir o ministério parcial antes de repetir.
6. **Conferência.**
   - Início: confirmar a escala e responder aos três eventos.
   - Estudos: estudo em destaque e histórico.
   - Relatórios: números, "sem conta" e impressão em PDF.
   - Uma conta membro não vê Relatórios.
   - "Esqueci a senha": e-mail chega a uma caixa real (**Unknown / Not yet verified** no staging).

## Limites para a demonstração

- Android recebeu só "Esqueci a senha"; o APK depende de push e CI.
- O período padrão dos relatórios inclui 30 dias futuros, então respostas ainda pendentes baixam a taxa.
- Limite de plano da conta do líder no staging: **Unknown / Not yet verified** (no emulador, o seed coube em um ministério novo).
