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
2. [ ] Backend: foto.
3. [ ] Web: conta (nome e foto com recorte), avatares, e-mail nos seletores.
4. [ ] Android: o mesmo.
5. [ ] Política de Privacidade.

## Criar na Cloudflare (responsável; nenhum valor vai para o repositório)

Ver a seção ao fim da etapa 2.
