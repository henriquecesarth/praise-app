# M20-C10 — WAF e acesso restrito do Backend Preview

2026-11-03. Autorização específica do proprietário para WAF e exceção apenas no deployment dpl_4ce6RFEHyZqFx7jEFGtcx378q7un.

## Alterações executadas

Projeto praise-app / prj_VMRmyqvZ8mm0Dk90nmZwJYZCWDl2, equipe team_ylfphncn6owT7qNenQR0kyjY.

Regra existente rule_m20_c9_b_preview_login_XLV17w localizada live/active/valid; sem draft anterior. Preservados fixed_window, IP, 10 req/60s, ação rate_limit/429, path exato /api/v1/auth/login, método POST, environment preview e todos os hosts anteriores. Única alteração: acrescentar praise-rid6ne4cj-henriquecesarths-projects.vercel.app. Draft inspecionado, somente essa alteração publicada e relida live, sem duplicação ou draft residual. A CLI chama a publicação da configuração ativa de 'production'; a condição da regra continua exclusivamente Preview e nenhuma condição de produção foi alterada.

Após WAF confirmado, API PATCH /aliases/dpl_4ce6RFEHyZqFx7jEFGtcx378q7un/protection-bypass com override scope alias-protection-override/action create retornou sucesso. Nenhum segredo/share link criado, proteção global mantida all_except_custom_domains. Exceção limitada à URL imutável autorizada, sem outros aliases.

## Provas externas reais

Execução por Node fetch, sem SSO/cookies/bypass, Origin=alias Web autorizado:

- /api/health 200 com preview true.
- /api/v1/auth/me sem token 401.
- POST login com {}: 400 dez vezes, 429 na décima primeira requisição.
- Hostnames históricos praise-gnzzgrp0w e praise-r95710qil permanecem 302→SSO, antes/depois da alteração.
- Hostname anterior praise-qfx0vflvn já estava acessível antes da mudança; cobertura WAF preservada, não reexposto por esta execução.
- CORS fornece o alias Web exato; origem https://untrusted.example.test não recebe access-control-allow-origin. Nenhuma modificação CORS.
- Backend READY; Project ID confirmado. Firebase Staging exigido por guarda de inicialização; health confirmou inicialização Preview. Sem escrita Firestore direta.

Dados brutos não sensíveis: security-external.json.

## Gates pendentes

Login sintético autorizado, rejeição de usuário fora allowlist, /auth/me autenticado e preferências reais: NOT_EXECUTED. Conta/sessão sintética autorizada não disponibilizada; solicitação enviada ao proprietário apenas de identificador/mecanismo seguro, sem pedir segredos pelo chat. Não criar conta, fabricar token ou usar usuário real.

Consequentemente Web M20-C10 não publicada, referência local/API e variáveis Web não alteradas, alias Web preservado. Sincronização Web/mobile e Android físico seguem NOT_EXECUTED. Sem push/merge/deploy Production/alteração Firebase/WAF fora do hostname autorizado. WIP preservado; git diff --check PASS (LF/CRLF).
