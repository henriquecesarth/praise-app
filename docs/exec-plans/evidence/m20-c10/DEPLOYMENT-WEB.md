# M20-C10 — Publicação Web Preview e Verificação do Bundle

Data: 2026-11-03.
Branch: `feat/m20-phase-2a-android-share`.
HEAD: `452a2558e9fbb16e509a99a682c368e329821d15`.
WIP preservado; sem push, merge ou alteração de ambiente de Produção.

## 1. Configuração e Homologação Backend
- Backend homologado em Staging: `dpl_7v5R3AcgsjMpjs2qSzE9yMR5eY9s`, URL `https://praise-o9tqe2h7k-henriquecesarths-projects.vercel.app`, API `https://praise-o9tqe2h7k-henriquecesarths-projects.vercel.app/api/v1`.
- Configuração Web atualizada em `web/src/config/preview.config.ts`: `VERCEL_PREVIEW_API_URL` apontando para o backend homologado.
- Validação fail-closed `validatePreviewBuildConfig` preservada e validada com testes unitários (6 PASS).
- Variável Vercel `VITE_API_URL` do branch `feat/m20-phase-2a-android-share` atualizada via API e sincronizada no pull local.
- Backend CORS verificado autorizando estritamente o alias `https://praise-app-m7tn-git-feat-m20-p-904232-henriquecesarths-projects.vercel.app`.

## 2. Testes e Build Preview
- Testes unitários Web relevantes (`preview.config`, `SmartChordsWorkspace`, `SongDetail`, `api`): 119 testes PASS.
- Build local Web (`tsc && vite build`): PASS.
- Build Vercel Preview (`vercel build`): PASS (target `preview`, saída estática limpa sem node_modules ou funções em `.vercel/output`).
- Publicação Vercel CLI com `--prebuilt` (sem `--prod` e sem push):
  - Deployment ID: `dpl_DNppBUCQBEEnSBYD8mVbjRzM6N6c`
  - URL Imutável: `https://praise-app-m7tn-nhkfuxeot-henriquecesarths-projects.vercel.app`
  - Status: `READY`
  - Target: Preview

## 3. Associação do Alias e Smoke Tests
- Alias de homologação reassociado: `https://praise-app-m7tn-git-feat-m20-p-904232-henriquecesarths-projects.vercel.app` apontando para `dpl_DNppBUCQBEEnSBYD8mVbjRzM6N6c`.
- HTML publicado verificado via `vercel curl`: HTTP 200, referenciando `/assets/index-E3oeCDe4.js`.
- Bundle publicado baixado e inspecionado:
  - Tamanho exato: 876.983 bytes (idêntico byte a byte ao build local).
  - URL Backend Preview homologado confirmada presente (`https://praise-o9tqe2h7k-henriquecesarths-projects.vercel.app/api/v1`).
  - URL antiga ausente do bundle.
  - Controle de espaçamento (0–24px, passo 2px, padrão 8px) confirmado presente.
  - Persistência por usuário confirmada presente via chaves `louvaio_chord_line_spacing_user_` e eventos customizados.
  - Modal responsivo e proteção contra overflow confirmados presentes.
  - Regressões PDF eliminadas (sublinhados removidos e auto-ajuste de tablatura presentes).
- Acesso sem credenciais Vercel interceptado pela proteção de login SSO (HTTP 302 para `vercel.com/sso-api`).
- Nenhuma alteração em ambiente de Produção ou Firebase Production.
