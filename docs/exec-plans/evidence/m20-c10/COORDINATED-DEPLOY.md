# M20-C10 — publicação coordenada interrompida no gate de acesso

2026-11-03. Branch `feat/m20-phase-2a-android-share`, HEAD `452a2558e9fbb16e509a99a682c368e329821d15`. WIP preservado. Sem push/merge/reset/alteração de tag.

## Backend publicado

- Projeto `praise-app`, ID `prj_VMRmyqvZ8mm0Dk90nmZwJYZCWDl2`, team `team_ylfphncn6owT7qNenQR0kyjY`, Root Directory `backend`.
- Deployment `dpl_4ce6RFEHyZqFx7jEFGtcx378q7un`, target Preview confirmado por inspect, READY.
- URL https://praise-rid6ne4cj-henriquecesarths-projects.vercel.app
- Método: CLI com build remoto oficial, fonte isolada em `.vercel/m20-c10-backend-deploy/backend`, somente src/package.json/package-lock.json/tsconfig.json/vercel.json. Sem .env/sessões/Web/mobile no upload. Tentativa anterior de empacotamento local cancelada após demora; não publicada.
- Variáveis Secret existentes Preview não disponibilizaram valores no pull local. Metadados de presença/tipo conferidos sem imprimir valores. Não foram modificadas variáveis remotas. Código exige `louvaio-staging` e credenciais próprias em Preview, falhando antes de servir a aplicação se ausentes/incorretas; banco usa getFirestore padrão. Health remoto funcional comprova inicialização sob essa guarda; não houve leitura direta do Firestore.
- Pela CLI autenticada: GET /api/health HTTP200, status ok/service praise-backend/preview true. GET /api/v1/auth/me sem token HTTP401 e erro de token ausente.
- Reteste local de guardas JWT/allowlist/preferences: 59 testes PASS, 3 arquivos. Testes remotos de usuário autorizado/não autorizado, preferências e restauração: NOT_EXECUTED, nenhuma sessão sintética disponibilizada/utilizada.

## Bloqueio de acesso

Acesso normal sem sessão Vercel à nova URL respondeu HTTP302 de proteção. Deployment reporta vercel_authentication; projeto usa proteção all_except_custom_domains. CLI autenticada não comprova acesso cross-origin pelo navegador do usuário.

Interrompido antes de modificar Deployment Protection/WAF/CORS ou conectar Web. Próxima autorização precisa avaliar acesso do navegador exclusivamente ao hostname `praise-rid6ne4cj-henriquecesarths-projects.vercel.app` e cobertura WAF correspondente; nenhuma exceção pública, ampliação de CORS ou mudança de regra foi aplicada. Não se afirma cobertura WAF da nova URL sem verificação específica.

## Web e demais escopos

Projeto Web `praise-app-m7tn`, ID `prj_IXyRDcVckZ5E15nVWPch1YKD9m5S`, Root Directory web, conferido. Nenhum novo deploy Web. Alias `praise-app-m7tn-git-feat-m20-p-904232-henriquecesarths-projects.vercel.app` preservado. Guarda/API Web não modificadas nesta execução. Responsividade/PDF persistem com evidência local anterior; remoto M20-C10 NOT_EXECUTED. Sincronização Web/mobile e Android físico NOT_EXECUTED.

Somente vínculos e caches CLI locais ignorados foram gerados/atualizados, inclusive backend/.gitignore por vercel link. Vínculo raiz atualmente Backend; futuras ações Web exigem conferir novamente vínculo e pull Preview Web. Sem publicação de credenciais, alteração de produção, Firebase, índices, WAF, proteção ou recursos pagos adicionais. git diff --check PASS (avisos LF/CRLF).
