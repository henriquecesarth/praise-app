# Publicação em produção, sexta rodada: PLANO (não executado)

Estado: proposto em 2026-12-30, aguardando aprovação do responsável. Nada abaixo foi executado. Não mexe em produção, `main` nem Play Store até haver autorização separada para cada passo.

## 1. O que muda

**Para o usuário (web, PWA):**
- Telas de cifras como no canvas de design: renderizador único para leitor e editor, seletor de acorde sem rodapé (fecha por toque fora, arrasto ou Esc), acorde atual com lixeira, Aa em chips, coluna de leitura de 720 px no desktop.
- Arrastar acorde por Pointer Events (dedo segura ~300 ms; antes disso é rolagem) e ação "Mover acorde" para leitores de tela.
- Leitor rola com a página; barra inferior que se afasta; linhas de progressão (Intro:, Inter:, Solo:, Final:) do tamanho da folha.
- Controle de velocidade da rolagem automática estilo YouTube.
- Aviso discreto de atualização do PWA e checagem de nova versão (`544e896`).
- PDF: acordes não se sobrepõem nem apagam a letra (`69c108a`); progressões com espaçamento normal.
- Link da política de privacidade no perfil; rótulo "Repasse / Passagem de som".

**Não chega a ninguém por esta publicação:** o Android (editor, leitor, PDF, rascunho local). Vai por APK/AAB, fora de escopo (Play Store proibida). O servidor não muda.

**API:** nenhuma mudança. `git diff origin/main...HEAD -- backend` = 0 arquivos; `web/src/api.ts` sem rotas novas. Regras de acesso, quotas e contratos HTTP iguais.

**Regras do Firestore:** nenhuma mudança no diff (nenhum arquivo `firestore.rules`/`firestore.indexes.json` alterado).
**Índices:** `backend/firestore.indexes.json` idêntico ao da `main` (na quinta rodada: 26 = 26 contra `praise-app-7a362`, só leitura).
**Variáveis de ambiente:** nenhuma referência nova a `import.meta.env.*` nem `process.env.*` no diff (web e backend).
**Outros arquivos no diff:** `shared/fixtures/chord-editing-v1.json` (casos novos `chordPlacement`; Backend CI verde em `9f05623` e `a85a8b7`), `.vercelignore` na raiz, `scripts/vercel-staging-deploy.sh`, `mobile/`, `docs/`.

Tamanho: 55 commits à frente da `main` (`03cf7e2`), 0 atrás: fast-forward possível. 135 arquivos, 76 em `web/`, 34 em `mobile/`, 21 em `docs/`, 0 em `backend/`.

## 2. Comparação com produção, só por nome

- Já verificado no código: o diff não cria nome novo de variável nem de índice, então não há nada novo a exigir em produção.
- NOT_EXECUTED: listar os nomes que existem hoje em produção (`vercel env ls` por projeto; `firebase firestore:indexes --project praise-app-7a362`). Exigem a sessão logada do responsável; não acessei credenciais. Comandos de só leitura para ele rodar (a saída de `env ls` mostra nomes, não valores): `vercel env ls production --scope henriquecesarths-projects` dentro de `web/` e de `backend/` (projetos já vinculados), e `firebase firestore:indexes --project praise-app-7a362`.
- Comparar: nomes de produção contra os lidos pelo código em `main` (`git grep -hoE "import.meta.env.[A-Z_]+" origin/main -- web/src`; `process.env.*` em `backend/src`). Lista web em `main`: `VITE_DEMUCS_MODEL_URL`, `VITE_EXPERIMENTAL_MP…`, `VITE_LAME_WASM_*`, `VITE_LOCAL_REHEARSAL_PACKAGES`, `VITE_MINISTRY_AUDIO_*` (a saída foi truncada; a lista completa sai do comando).

## 3. Compatibilidade com quem ainda está na web antiga

- API inalterada: qualquer web antiga em cache continua funcionando contra ela.
- PWA instalado em versão anterior a `544e896` (a atual em produção): abre `/` do precache e pode seguir no pacote antigo até o service worker atualizar. Funciona, só demora a ver a novidade.
- Risco real (MÉDIO): um cliente antigo que ainda peça um chunk com hash antigo que deixou de existir recebe 404 e pode mostrar erro de carregamento até recarregar. O cliente novo trata isso (`preloadError`, `ChunkLoadBoundary`), o antigo não. Mitigação: recarregar resolve; se a Vercel mantém os arquivos do deploy anterior (skew protection): Unknown / Not yet verified.
- Android de produção (o que estiver na loja) não depende da web e não muda.

## 4. Passos (cada um com autorização explícita; parar se algo falhar)

0. **Antes:** CI verde no HEAD (feito: Unified `8f1cc7f` verde; Web CI `69c108a` verde, último a tocar `web/`; Backend CI `a85a8b7` verde). Anotar os deploys de produção atuais como alvo de volta atrás (último registro, 2026-12-18: API `praise-dpjrkfod9` = `dpl_2sN5WnmcqoAW3SemGzxEZVSexWBf`, web `praise-app-m7tn-na0dfzywx` = `dpl_ERLSXP8PvjCMWmo7chLc5CBhwU5W`). Reconfirmar com `vercel ls`/`vercel inspect` antes de promover: Unknown / Not yet verified hoje.
1. **Merge:** `git push origin HEAD:main` a partir da branch de trabalho (fast-forward, sem force). A Vercel cria deploys de produção dos dois projetos (precedente: sem promover). Esperar ambos `Ready`. Nenhum teste novo é necessário (HEAD já testado); o build de produção da web exige o ambiente de publicação.
2. **API:** sem mudança de código, então promover é opcional. Recomendo **não promover** a API (menor superfície) e deixar o deploy novo sem alias. Se o responsável preferir paridade, `vercel promote <url-da-api> --scope henriquecesarths-projects`.
3. **Web:** `vercel promote <url-da-web> --scope henriquecesarths-projects`.
4. **Smoke sem sessão (igual ao da quinta rodada):** `/api/health` 200; `/api/diag` só `status`, `service`, `environment: production`, `timestamp`; `/auth/me` 401; preflight 204 com a origem da web; web 200; o pacote tem um marcador novo (ex.: `scroll-speed` / `smart-chords-reading-sheet`) e não tem `louvaio-staging` nem `sandbox.asaas`. Login real e telas com sessão: só o responsável.
5. **Registrar** em `docs/development/CURRENT_PROJECT_STATE.md` (na branch).

## 5. Volta atrás

- **Web:** `vercel promote <deploy-anterior-da-web>` (alvo do passo 0). Efeito imediato; PWAs que já pegaram o pacote novo recebem o aviso de atualização para o antigo no próximo ciclo.
- **API:** se foi promovida, `vercel promote <deploy-anterior-da-api>`. Se não foi, não há o que desfazer.
- **Git:** não empurrar na `main` depois de um rollback sem decidir antes (o push redeploya). Para tirar o conteúdo da `main`: commit de `revert` novo (sem force, sem reescrever histórico).
- **Dados:** nada a desfazer; nenhuma migração, índice ou regra muda.

## 6. Riscos

1. O `.vercelignore` da raiz nasceu depois do último deploy de produção (`e91657c`, 2026-12-29). Se ele afeta os builds da integração Git, a primeira build de produção depois dele é a primeira com ele: Unknown / Not yet verified. Os projetos constroem a partir de `web/` e `backend/`; o arquivo só lista itens que não entram no build (`/mobile/`, `/docs/`, `/web/e2e/`, segredos). Prova segura antes do merge: branch descartável de sonda (ex.: `probe/vercel-ignore-20261230`) a partir do HEAD, fora da lista `deploymentEnabled:false`, ver os dois builds de Preview e apagar a branch. Precisa de autorização de push; Preview pode usar variáveis de Preview (Unknown), e os previews de 2026-12-16 do `praise-app-m7tn` terminaram em "failure" com causa Unknown.
2. Chunks antigos (seção 3).
3. A `main` ganha 3 commits `tmp:` de depuração do CI do Android (`85fb914`, `1f113ad`, `6b3c466`) e o histórico ainda contém preços de planos e dados pessoais já removidos dos arquivos (limpeza `998fad6`/`d30edab` não reescreve histórico). Esses commits já estão públicos na branch. Limpar exigiria reescrever histórico (não autorizado).
4. Deploy extra no projeto `backend` criado pela Vercel (função: Unknown / Not yet verified; não promover).
5. Não há teste com sessão real em produção: o smoke é sem login.

## 7. O que só o responsável pode fazer

- Autorizar o push na `main` e cada `vercel promote` (`LOUVAIO_ALLOW_PROD=yes` onde a regra pedir).
- Rodar (ou autorizar) as leituras de nomes de variáveis e índices em produção (exigem a sessão dele na Vercel e no Firebase).
- Confirmar os deploys atuais de produção (alvo de volta atrás).
- Decidir sobre promover a API, sobre a sonda do `.vercelignore` e sobre os commits `tmp:`.
- Entrar com sessão real em produção depois do smoke.
- Android de produção (AAB, Play Store): fora desta publicação.
