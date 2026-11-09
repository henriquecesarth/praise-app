# M20-C11 — Publicação Web Preview e Verificação do Bundle

Data: 2026-11-03.
Branch: `feat/m20-phase-2a-android-share`.
HEAD: `452a2558e9fbb16e509a99a682c368e329821d15`.
WIP preservado; sem push, merge ou alteração de ambiente de Produção.

## 1. Configuração e Homologação Backend
- Backend homologado inalterado: `dpl_7v5R3AcgsjMpjs2qSzE9yMR5eY9s`, URL `https://praise-o9tqe2h7k-henriquecesarths-projects.vercel.app`, API `https://praise-o9tqe2h7k-henriquecesarths-projects.vercel.app/api/v1`.
- Configuração Web em `web/src/config/preview.config.ts`: `VERCEL_PREVIEW_API_URL` apontando para o backend homologado.
- Validação fail-closed `validatePreviewBuildConfig` preservada e validada com testes unitários (6 PASS).
- Variável Vercel `VITE_API_URL` do branch `feat/m20-phase-2a-android-share` sincronizada via `vercel pull` (`https://praise-o9tqe2h7k-henriquecesarths-projects.vercel.app/api/v1`).
- Backend CORS verificado autorizando o alias `https://praise-app-m7tn-git-feat-m20-p-904232-henriquecesarths-projects.vercel.app`.

## 2. Testes e Build Preview
- Testes unitários Web relevantes (`preview.config`, `SmartChordsWorkspace`, `SongDetail`, `api`): 120 testes PASS.
- Build local Web (`tsc && vite build`): PASS (`dist/assets/index-DVI9Vuj7.js`).
- Build Vercel Preview (`vercel build`): PASS (target `preview`, saída estática em `.vercel/output`).
- Publicação Vercel CLI com `--prebuilt` (sem `--prod` e sem push):
  - Deployment ID: `dpl_G3TPwnav2DckPAL3qfvHpxLZynG7`
  - URL Imutável: `https://praise-app-m7tn-e1ni2qje7-henriquecesarths-projects.vercel.app`
  - Status: `READY`
  - Target: Preview (não produção)
  - Deployment anterior preservado para rollback: `dpl_DNppBUCQBEEnSBYD8mVbjRzM6N6c` (`https://praise-app-m7tn-nhkfuxeot-henriquecesarths-projects.vercel.app`)

## 3. Associação do Alias e Smoke Tests
- Alias de homologação reassociado: `https://praise-app-m7tn-git-feat-m20-p-904232-henriquecesarths-projects.vercel.app` apontando para `dpl_G3TPwnav2DckPAL3qfvHpxLZynG7`.
- HTML publicado verificado via `vercel curl`: HTTP 200, referenciando `/assets/index-DVI9Vuj7.js`.
- Bundle publicado baixado e inspecionado:
  - URL Backend Preview homologado confirmada presente (`https://praise-o9tqe2h7k-henriquecesarths-projects.vercel.app/api/v1`).
  - URL antiga ausente do bundle.
  - Controle de espaçamento (0–24px, passo 2px, padrão 8px) compartilhado entre leitura e PDF confirmado presente.
  - Margens físicas exatas de 10mm (`width:"190mm"`) sem padding CSS duplicado confirmadas presentes.
  - Pipeline de paginação real em memória (`getNumberOfPages`, `toCanvas`, `toPdf`) confirmado presente.
  - Interface com indicador real de páginas (`pdf-page-count`, `Preparando PDF`, `pdf-preview-page`, `pdf-preview-pages`) confirmada presente.
  - Reutilização do Blob em memória na visualização e no download confirmada presente.
  - Modal responsivo e proteção contra overflow confirmados presentes.
  - Correção anterior de sublinhados mantida (`text-decoration: none !important`).
- Limitações de acesso: requisições diretas sem credenciais de equipe Vercel são redirecionadas para login SSO (HTTP 302 para `https://vercel.com/sso-api`). Homologação manual no navegador requer sessão autenticada na Vercel.
- Nenhuma alteração em ambiente de Produção ou Firebase Production.
