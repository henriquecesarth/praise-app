# M20-C12 — Deploy Coordenado Backend + Web Preview e Homologação

Data: 2026-11-03.
Branch: `feat/m20-phase-2a-android-share`.
HEAD: `452a2558e9fbb16e509a99a682c368e329821d15`.
WIP preservado; nenhum push ou merge realizado; nenhum artefato de produção afetado.

## 1. Publicação Backend Preview
- **Projeto:** `praise-app` (`prj_VMRmyqvZ8mm0Dk90nmZwJYZCWDl2`), equipe `team_ylfphncn6owT7qNenQR0kyjY`.
- **Root Directory:** `backend`.
- **Método:** CLI com build remoto isolado, sem upload de `.env` ou código alheio.
- **Deployment ID:** `dpl_FqJPG3H3rTXHWVVVtZd9Jz4vTy8c`.
- **Status:** `READY`.
- **URL Preview:** `https://praise-qvjml6wfi-henriquecesarths-projects.vercel.app`.
- **API URL:** `https://praise-qvjml6wfi-henriquecesarths-projects.vercel.app/api/v1`.
- **Deployment anterior preservado:** `dpl_7v5R3AcgsjMpjs2qSzE9yMR5eY9s`.

## 2. Segurança, WAF e Deployment Protection
- **Regra WAF:** `rule_m20_c9_b_preview_login_XLV17w` atualizada com o novo hostname `praise-qvjml6wfi-henriquecesarths-projects.vercel.app`, preservando todos os 5 hostnames históricos, limite de 10 req/IP/60s em `POST /api/v1/auth/login`. Publicação conferida com `hasDraft: false, pendingChanges: 0`.
- **Deployment Protection:** Exceção restrita `alias-protection-override` aplicada exclusivamente via `PATCH /aliases/dpl_FqJPG3H3rTXHWVVVtZd9Jz4vTy8c/protection-bypass`. Proteção global e dos deploys históricos preservada (retornando 302→SSO).
- **CORS:** Restrito ao alias oficial `https://praise-app-m7tn-git-feat-m20-p-904232-henriquecesarths-projects.vercel.app`. Origens não autorizadas recebem `access-control-allow-origin: null`.

## 3. Verificação Funcional do Backend em Staging
- **Ambiente:** `louvaio-staging`, banco `(default)`.
- **GET /auth/me autenticado:** HTTP 200, retorna perfil e preferências.
- **PATCH /auth/me/preferences:** HTTP 200.
- **Padrão 0px:** Quando campo ausente no Firestore, retorna `chord_line_spacing_px: 0` e fonte padrão `monospace`.
- **Preservação de preferências anteriores:** Preferência explícita (ex.: 8px) mantida intacta e retornada sem sobrescrita.
- **Atualizações parciais atômicas:** Alterar fonte mantém espaçamento; alterar espaçamento mantém fonte.
- **Rejeições:** Valores inválidos (ímpar, negativo, >24, fonte desconhecida, campos inválidos) rejeitados com HTTP 400.
- **Guarda de Autenticação:** Token inválido ou ausente rejeitado com HTTP 401.

## 4. Publicação Web Preview
- **Projeto:** `praise-app-m7tn` (`prj_IXyRDcVckZ5E15nVWPch1YKD9m5S`), equipe `team_ylfphncn6owT7qNenQR0kyjY`.
- **Root Directory:** `web`.
- **Variável Preview:** `VITE_API_URL` atualizada no projeto Vercel para `https://praise-qvjml6wfi-henriquecesarths-projects.vercel.app/api/v1`.
- **Configuração Web:** `VERCEL_PREVIEW_API_URL` em `web/src/config/preview.config.ts` alinhada; guarda `validatePreviewBuildConfig` atendida.
- **Build Preview:** `vercel build` concluído com sucesso (`.vercel/output`).
- **Deployment ID:** `dpl_GaFpzqTJcUemL5RcjTEgzmXw5zPg`.
- **Status:** `READY`.
- **URL Imutável:** `https://praise-app-m7tn-mw44adhuf-henriquecesarths-projects.vercel.app`.
- **Alias Oficial de Homologação:** Reassociado para apontar para o novo deployment: `https://praise-app-m7tn-git-feat-m20-p-904232-henriquecesarths-projects.vercel.app`.
- **Deployment anterior preservado:** `dpl_G3TPwnav2DckPAL3qfvHpxLZynG7`.

## 5. Auditoria do Bundle Publicado
O arquivo `/assets/index-CxtbAXCf.js` publicado foi baixado e auditado via script com 100% de conformidade:
- Cabeçalho PDF mostra somente `Tom: {effectiveKey}` (labels antigas removidas do header).
- Transposição dinâmica refletida no cabeçalho PDF.
- Campo de Marcador do PDF disponível e alinhado à extrema direita (`pdf-header-custom-marker`).
- Isolamento e persistência de marcador por usuário (`louvaio_pdf_marker_user_${userId}`).
- Espaçamento padrão de 0px inicializado e restaurado pelo botão "Padrão".
- Intervalo de espaçamento de 0 a 24px com passo de 2px.
- Margens físicas de 10mm sem padding CSS duplicado.
- Contagem real de páginas via `getNumberOfPages`.
- Paridade estrita de Blob em memória entre preview rolável e download.
- Alinhamento lírico-harmônico silábico preservado.
- Letras sem sublinhados indevidos.
