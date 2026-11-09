# M20-C10 — Redeploy do hotfix de preferências e reteste autenticado

Data: 2026-11-03.
Branch: `feat/m20-phase-2a-android-share`.
HEAD: `452a2558e9fbb16e509a99a682c368e329821d15`.
WIP preservado; nenhum push ou merge realizado.

## 1. Contexto e Pré-requisitos
- Hotfix em `UserRepository.ts` para criação controlada atômica do perfil no Firestore quando inexistente durante `updatePreferences`.
- Testes locais backend (`auth.feature` + `user-preferences`): 43 testes PASS.
- Backend `npm run build`: PASS (`tsc` exit 0).
- Projeto Vercel: `praise-app` (`prj_VMRmyqvZ8mm0Dk90nmZwJYZCWDl2`), equipe `team_ylfphncn6owT7qNenQR0kyjY`.
- Root Directory: `backend`.
- Variáveis Preview e Firebase Staging confirmadas presentes.

## 2. Publicação Backend Preview
- Publicado exclusivamente via Vercel CLI com fonte isolada (`.vercel/m20-c10-backend-deploy/backend`), sem upload de `.env` ou diretórios alheios.
- Sem uso de `--prod` e sem Git push.
- Novo Deployment ID: `dpl_7v5R3AcgsjMpjs2qSzE9yMR5eY9s`.
- URL Preview: `https://praise-o9tqe2h7k-henriquecesarths-projects.vercel.app`.
- Status: `READY`.

## 3. Cobertura WAF e Deployment Protection
- Regra WAF `rule_m20_c9_b_preview_login_XLV17w` atualizada para incluir o hostname `praise-o9tqe2h7k-henriquecesarths-projects.vercel.app`, preservando hosts anteriores, método `POST`, path `/api/v1/auth/login`, ambiente `preview` e limite de 10 req/IP/60s.
- Publicação da regra verificada: `hasDraft: false, pendingChanges: 0`.
- Exceção de Deployment Protection aplicada exclusivamente ao deployment via `PATCH /aliases/dpl_7v5R3AcgsjMpjs2qSzE9yMR5eY9s/protection-bypass` (`alias-protection-override`).
- Proteção global e proteções de deployments anteriores preservadas (`praise-gnzzgrp0w` e `praise-r95710qil` permanecem 302→SSO).
- Efetividade WAF comprovada externamente: 10 requisições consecutivas retornam 400 (validação), e a 11ª requisição em diante retorna HTTP 429.

## 4. Reteste Autenticado
- Sessão obtida em memória para a conta sintética autorizada do Staging (`iAMAEGqN4ZR0RRK081UopYEOh5n2`), sem exposição de credenciais ou tokens em logs.
- Perfil Firestore `users/{uid}` inicialmente ausente (HTTP 404).
- GET inicial `/api/v1/auth/me` com Bearer token: HTTP 200 (preferências padrão).
- PATCH `/api/v1/auth/me/preferences` com `{ chord_line_spacing_px: 16 }`: HTTP 200.
- Criação controlada e atômica do documento `users/{uid}` confirmada no Firestore `louvaio-staging`.
- Novo GET `/api/v1/auth/me`: HTTP 200, retorna `chord_line_spacing_px: 16` e fonte padrão preservada.
- PATCH parcial com `{ chord_font_family: "monospace" }`: HTTP 200, `chord_line_spacing_px` retém 16.
- Validação estrita de valores inválidos (espaçamento ímpar 15, negativo -2, acima de 24, fonte desconhecida, campos não reconhecidos): todos rejeitados com HTTP 400.
- Restauração de preferências originais (`chord_line_spacing_px: 8`, `chord_font_family: "monospace"`): HTTP 200.
- Token inválido rejeitado com HTTP 401; token ausente rejeitado com HTTP 401.
- Nenhuma alteração em outros usuários ou ministérios.
