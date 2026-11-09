# M20-C10 — diagnóstico 404 das preferências e correção local

2026-11-03. Sem publicação ou escrita remota. Branch e HEAD preservados.

## Causa confirmada

Deployment inspecionado somente leitura: dpl_4ce6RFEHyZqFx7jEFGtcx378q7un. Árvore e conteúdo de UserRepository.ts obtidos pela API Vercel; SHA256 `d0a234e1216820876835e7df1df7487af5c1afeccab288a19e7f9b5dd4a150be`, idêntico à cópia isolada usada no upload.

Código publicado: findById usa Firebase Auth quando users/{uid} não existe; GET retorna preferências padrão. updatePreferences usa DocumentReference.update e converte NOT_FOUND em AppError404 `Perfil de usuário não encontrado.`. A rota PATCH existe e passa por authenticate/validação.

Para a conta sintética informada pelo proprietário, GET restrito ao documento users/{uid}, projeto louvaio-staging, banco(default), com field mask `diagnosticExistenceOnly`, retornou404. Nenhum campo de perfil foi obtido ou registrado. Acesso via cliente autenticado já existente do Firebase CLI. Consulta inicial com máscara reservada foi recusada400; consulta corrigida retornou404. Sem criação ou alteração de documento. O UID não é reproduzido neste relatório.

GET /auth/me200 e espaçamento8 foram confirmados pelo proprietário; o estado remoto e o código publicado explicam o PATCH404. A mensagem específica do PATCH foi identificada no código, não capturada novamente com token do usuário.

## Correção local

UserRepository.updatePreferences mantém atualização pontilhada atômica para perfil existente. Para perfil ausente: valida allowlist Preview, confirma Firebase Auth.getUser do UID de sessão, rejeita UID divergente/conta desabilitada, cria perfil mínimo com identidade validada e patch solicitado. create atômico impede substituir perfil concorrente; ALREADY_EXISTS leva a update somente dos campos pontilhados. Preferências e identidade existentes preservadas. Apenas auth/user-not-found mapeia404; falhas de infraestrutura propagam sem escrita. Parser, Web, mobile, guards e regras remotas não alterados nesta etapa.

## Validação

- Testes auth.feature + user-preferences: PASS43. Incluem perfil existente/ausente, UID fora da allowlist sem operações, identidade ausente/divergente/desabilitada, falha de Auth, atualizações parciais e colisão de criação concorrente.
- Backend npm run build: PASS.
- git diff --check: PASS, avisos LF/CRLF.
- Revisão independente read-only: nenhum BLOCKER/HIGH restante.

Arquivos desta correção: backend/src/repositories/UserRepository.ts e backend/src/features/auth/user-preferences.test.ts; este relatório. Alterações anteriores do working tree preservadas.

Limitação operacional: uma listagem JSON do Firebase CLI retornou indevidamente campos de autenticação na saída da ferramenta. Não reproduzidos neste documento nem usados como entrada manual. Não foram feitas mudanças de credenciais. Nas consultas seguintes, saída restrita a projeto/banco/existência/status, sem campos de perfil ou tokens.

Pronto tecnicamente para futura autorização de redeploy Backend Preview e reteste do PATCH com conta sintética. Nenhum push/deployment/alteração Vercel/WAF/Deployment Protection/Firebase remoto realizado nesta tarefa. Perfil continua ausente até eventual PATCH autorizado após redeploy.
