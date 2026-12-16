# M20-C9B — deployment Web Preview isolado

2026-11-03. Sem push/commit/merge. Guarda Preview atualizada exclusivamente para `https://praise-qfx0vflvn-henriquecesarths-projects.vercel.app/api/v1`; validação fail-closed preservada. Variáveis remotas inalteradas.

- Projeto: `praise-app-m7tn`, `prj_IXyRDcVckZ5E15nVWPch1YKD9m5S`; team `team_ylfphncn6owT7qNenQR0kyjY`; Root Directory `web`.
- Configuração Preview da branch M20 carregada previamente pela CLI; comparação exata de API/ambiente PASS.
- Testes de configuração: 16 PASS. Build Web PASS. Build Vercel final executado sequencialmente: PASS, target preview, 34 entradas precache.
- Artefato estático verificado: sem funções, Backend, `.env*`, `.vercel` ou sessões na árvore publicada.
- Método: `vercel deploy --prebuilt --yes --scope team_ylfphncn6owT7qNenQR0kyjY`.
- Deployment: `dpl_7e3bTz8ca3LbM12WiCbreLXzQsEd`, READY. `vercel inspect` confirmou target preview; API confirmou Project ID.
- URL: https://praise-app-m7tn-go0z6b4h0-henriquecesarths-projects.vercel.app
- Alias autorizado reassociado com sucesso: https://praise-app-m7tn-git-feat-m20-p-904232-henriquecesarths-projects.vercel.app
- Smoke via `vercel curl`: HTML e bundle HTTP 200; bundle publicado idêntico byte a byte ao build local; URL Staging e remoção dos sublinhados confirmadas no bundle.
- Chrome sem sessão Vercel chegou à proteção `Login – Vercel` (HTTP 200), não à aplicação. Runtime autenticado/Smart Chords remoto: **Unknown / Not yet verified**. Nenhum dado de usuário escrito. Homologação funcional autenticada depende do proprietário.
- Backend, Firebase, WAF, proteção, variáveis remotas e produção não modificados. Apenas alias Preview autorizado alterado. Correção PDF local preservada.
- `git diff --check`: PASS (avisos LF/CRLF). Arquivos locais de ambiente ignorados. Working tree anterior preservado.
