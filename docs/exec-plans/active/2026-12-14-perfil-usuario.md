# Perfil do usuário (nome, foto, e-mail para o líder) — web e Android

Aprovado em 2026-12-14. Ordem: backend → web → Android → Política de Privacidade. Tudo local; **sem deploy** (o backend desta branch espera a sessão 6 das notificações, GAP-019). Cada commit passa por testes direcionados e `feature-reviewer`.

## Decisões do responsável

- Foto em **Cloudflare R2**, bucket privado próprio para fotos de perfil, credencial própria sem acesso aos áudios.
- `GET` do avatar passa pelo backend, com `Cache-Control` privado e `ETag`.
- "Líder" = admin/owner do ministério.
- Autor de comunicados continua texto livre.
- Nome em comentários de escala corrigido junto.

## Contratos

- `PATCH /api/v1/auth/me` `{ name }` (2–80, sem `@`): grava `users`, as cópias em `ministry_members` ativos e o `displayName` do Auth. Alvo sempre da sessão.
- Escalas e comentários servem o nome atual na leitura; o gravado fica como está e é o retorno se a leitura falhar. Membro manual não muda.
- `PUT`/`DELETE /api/v1/auth/me/avatar`: JPEG até 200 KB e 512×512, sem metadados no servidor.
- `GET /api/v1/ministries/:ministryId/members/:memberId/avatar`: só com vínculo ativo dos dois no ministério.
- Exclusão da conta apaga a foto antes do documento do usuário.

## Etapas

1. [x] Backend: nome. Suíte do backend 3100/3102 (as 2 falhas conhecidas de permissão no Windows) antes das correções da revisão; depois, áreas afetadas 228/228 e typecheck PASS; `feature-reviewer` sem bloqueio.
2. [x] Backend: foto. Suíte do backend 3152/3154 (as mesmas 2 falhas), typecheck PASS, `feature-reviewer` sem bloqueio. R2 real: NOT_EXECUTED (smoke em staging quando o deploy for liberado).
   - Para os clientes: gravar a foto já na orientação certa e em sRGB (o servidor remove EXIF e ICC); login e criação/edição de membro não trazem `avatar_version`; não definir `If-None-Match` à mão na web (o CORS não o permite; o cache do navegador já revalida).
3. [x] Web: conta (nome e foto com recorte), avatares, e-mail nos seletores. `tsc` PASS, 1987 testes PASS, build em modo de teste PASS; `feature-reviewer` sem bloqueio. Navegador real e R2: NOT_EXECUTED. Aceito: quem não é admin não recebe `userId`, então autores do chat perguntam a foto direto e a resposta vale até o fim da sessão.
4. [x] Android: o mesmo. `flutter analyze` sem apontamentos; `feature-reviewer` PASS após corrigir 2 achados altos (salvar escala perdia `memberId`; o recorte não arrastava na vertical). Testes em lotes: app/core/preview 541, auth a profile 332, schedules a vocal 374, todos PASS; o lote repertório/áudio teve 4 falhas em 647 sob carga e os dois arquivos, isolados, passaram 87/87; `smart_chords` NOT_EXECUTED (o sistema encerrou o lote por falta de memória). Depois das correções: profile, members e controller de escala 91 PASS, schedules 201 PASS, profile 18 PASS. Aparelho real (orientação da câmera, gestos): NOT_EXECUTED. Aceito: foto consultada sem versão vale até o fim da sessão e o cache em memória não tem teto.
5. [x] Política de Privacidade (texto e data na web). 10/10 e `tsc` PASS; `feature-reviewer` PASS. Ficaram de baixa prioridade: no Android, quem não tem ministério não alcança "Meu perfil"; se apagar o arquivo no R2 falhar ao remover a foto, ela já fica oculta, mas o objeto só sai no próximo envio ou na exclusão da conta.

## Criar na Cloudflare (responsável; nenhum valor vai para o repositório)

Um conjunto por ambiente, sem compartilhar com os áudios:

| Item | Staging | Produção |
|---|---|---|
| Bucket R2 | `louvaio-profile-photos-staging` | `louvaio-profile-photos-production` |
| Acesso público | desligado (sem `r2.dev`, sem domínio próprio, sem CORS) | idem |
| Token de API R2 | "Object Read & Write", **só** neste bucket | outro token, **só** no bucket de produção |

Depois, no projeto do backend na Vercel, as quatro variáveis no escopo do ambiente certo (staging é o escopo Preview; produção é Production): `AVATAR_R2_ACCOUNT_ID`, `AVATAR_R2_BUCKET`, `AVATAR_R2_ACCESS_KEY_ID`, `AVATAR_R2_SECRET_ACCESS_KEY`. As quatro juntas: configuração pela metade faz as rotas de foto e a exclusão de conta falharem. Não usar regra de expiração no bucket.

Sem configuração, o envio responde 503 e o restante do app funciona.

**Estado em 2026-12-14 (informado pelo responsável, não verificado aqui):**
- Staging configurado: bucket `louvaio-profile-photos-staging` e token criados; as quatro `AVATAR_R2_*` estão na Vercel, projeto da API, escopo Preview (sem branch), como Secret. O smoke com R2 real espera a liberação do deploy.
- Produção: bucket, token e variáveis ficam para a publicação.
- Deploy Preview autorizado e feito em 2026-12-14 (ver `CURRENT_PROJECT_STATE.md`). Falta o teste com sessão real, R2 real, navegador e tablet.

## Contrato da foto para os clientes

- `PUT /api/v1/auth/me/avatar`: corpo `image/jpeg` (não multipart), quadrado, até 512×512 e 200 KB → `{ avatar_version }`.
- `GET /auth/me` e as listas/detalhe de membros trazem `avatar_version` quando há foto.
- `GET` do avatar exige o cabeçalho de sessão (não serve `<img src>` direto) e aceita o id do membro ou o id do usuário.
