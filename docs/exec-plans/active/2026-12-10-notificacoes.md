# Notificações: levantamento e plano

Status: **aprovado em 2026-12-10** (decisões na seção 4). Antes da sessão 1: correção da escala privada. Levantamento em 2026-12-10 sobre `d3ff722`, por leitura de código; nenhum teste ou envio real executado.

## 1. O que já existe

| Item | Situação |
| --- | --- |
| Lista in-app (backend) | `user_notifications`, ID determinístico por `dedupe_key`, paginação por cursor, contagem e marcar como lida; índices no arquivo |
| Tokens | `push_devices` (ID = SHA-256 do token), plataformas `android`/`ios`/`web`, 409 se o token é de outro usuário, ignorados após 60 dias sem uso, apagados na exclusão de conta |
| Envio | `sendEachForMulticast` em blocos de 500, um usuário por vez, dentro do request HTTP |
| Gatilhos | escala criada; escalado novo; data/hora/título/duração alterados; comentário; comunicado |
| Android | FCM, canal local, registro e rotação de token, central de notificações, roteador com troca segura de ministério (escala, comentário, comunicado) |
| Web/PWA | Nada: sem lista, sem Web Push, sem dependência `firebase`. Há service worker gerado por `vite-plugin-pwa` (`generateSW`) |
| Agendamento | Nenhum `crons` em `backend/vercel.json`. Há padrão de rota interna autenticada por `CRON_SECRET` (limpeza do WhatsApp) |
| Fuso | `nowInFortaleza`, `mondayOf` em `backend/src/lib/local-date.ts` |
| WhatsApp | Desacoplado: nenhum gatilho de escala ou notificação o chama |
| FCM em staging | CI injeta o `google-services.json` do flavor. Entrega real de push: **Unknown / Not yet verified** |

Não existem: aviso de evento de preparação, de estudo, de cancelamento de escala, lembretes, preferências, horário silencioso, nova tentativa de envio.

### Defeitos encontrados no que existe

1. `messaging/invalid-argument` apaga o token; esse código também sai por payload inválido, o que apagaria tokens válidos.
2. Falha de push nunca é reenviada: a notificação já gravada bloqueia nova tentativa.
3. Escala marcada "Privado (apenas para admins)" notifica os escalados. O backend não usa `isVisible` em nenhuma leitura (fora deste escopo; avaliar à parte).
4. Manifesto Android sem canal FCM padrão: push com o app em segundo plano não usa o canal do LouvAIO.
5. Envio sequencial no request (membros relidos, uma transação e uma consulta por destinatário).
6. `markAllAsRead` usa um lote sem limite (falha acima de 500); `user_notifications` cresce sem retenção.

## 2. Proposta

### Canais
Lista in-app é o registro de verdade, sempre gravada. Push Android e Web Push são entregas dela. Quem não tem token ou permissão vê tudo na lista. Membros manuais (sem conta) ficam de fora. WhatsApp fora do escopo.

Web Push: FCM para Web (reaproveita `push_devices`, envio e limpeza). Módulo próprio na web (não componente) para obter o token; service worker trata `push`/`notificationclick` via `workbox.importScripts`, mensagem só de dados. Adiciona a dependência `firebase` na web. Permissão só por clique; no iPhone só com o PWA instalado.

### Gatilhos

| Gatilho | Destinatários | Quando |
| --- | --- | --- |
| Escala criada / escalado novo | escalados | imediato |
| Data, hora ou título alterados | escalados | agrupado (5 min) |
| Escala cancelada (acréscimo sugerido) | escalados | imediato |
| Preparação criada ou editada | confirmados da escala (`confirmed === true`) | agrupado (5 min) |
| Estudo publicado | confirmados de escalas na semana do estudo | na publicação; se a semana é futura, na segunda 08:00. Edição não reavisa |
| Lembrete de estudo | idem | terça e quinta, 12:00; no máximo um por pessoa por dia |

O autor da ação nunca é avisado. Escala privada não notifica. Destinatários são calculados **no envio**, não na criação do job.

Lembrete: o toque abre a escala no LouvAIO (ou a música, se houver só uma). YouTube (`youtube_url`) é botão no item e na tela da música, restrito a `youtube.com`/`youtu.be`.

### Fila, agendamento e idempotência
- `notification_jobs`: ID determinístico (tipo + recurso + ocorrência), `send_at`, `status`, `attempts`, lease transacional. Edições dentro da janela atualizam o mesmo job (adiamento com teto).
- `GET /api/v1/internal/notifications/tick` com `CRON_SECRET`: lê `status == pending && send_at <= agora`, com limite e orçamento de 45 s. Imediatos tentam envio no próprio request e o tick recolhe o que sobrar.
- Estado do push por destinatário no item da lista. FCM não tem chave de idempotência: resultado ambíguo (queda no meio) não é reenviado; só erro explicitamente repetível. `tag`/`collapseKey` por recurso para substituir duplicata no aparelho.
- Planejador de lembretes no mesmo tick: escalas com `date` nos próximos 7 dias, paginado.

**Agendador.** Vercel Cron só roda em Production, é "best effort", sem nova tentativa, pode duplicar; no plano Hobby é uma vez por dia. O staging é Preview, então não roda lá. Plano Vercel da conta: **Unknown / Not yet verified**.
Recomendação: Google Cloud Scheduler a cada 10 min, um job por ambiente (3 grátis por conta de faturamento; US$ 0,10/mês por job extra). Exige faturamento ativo no projeto Google (**não verificado**) e é infraestrutura nova.
Alternativa: Vercel Cron (Pro) só em produção, com disparo manual no staging. GitHub Actions agendado: descartado (atrasa e só roda no branch padrão).

### Horário silencioso (America/Fortaleza)
21:00 às 08:00. A lista é gravada na hora; o push é adiado para 08:00. Exceção: mudança ou cancelamento de algo que acontece antes das 12:00 do dia seguinte sai na hora. Fixo na primeira versão.

### Preferências
`notification_preferences/{userId}`, por usuário: escalas, comentários, comunicados, preparação, estudos, lembretes (todas ligadas). Desligar corta o push; a lista continua, exceto lembrete desligado, que não é criado. `GET`/`PUT` com usuário vindo da sessão; entra na exclusão de conta. Sem restrição por plano.

### Deep link

| Tipo | Android | Web |
| --- | --- | --- |
| escala, comentário, preparação | detalhe da escala | `/escalas/:id` |
| estudo | tela de Estudos no item | `/preparacao` |
| lembrete | escala ou música | `/escalas/:id` ou `/repertorio/:id?version&fromSchedule` |
| comunicado | Início | `/` |

Payload leva só tipo, `ministryId`, `resourceId`, `notificationId`. Na web o link precisa levar o ministério e trocar o contexto só se o usuário pertencer a ele. Android antigo cai no Início em tipo novo.

### RBAC e isolamento
Destinatários saem de `ministry_members` ativos do ministério do recurso; nenhum ID de destinatário vem do cliente. Texto sem corpo de estudo, e-mail ou telefone. Comentário (decisão de 2026-12-14): o push leva o começo do texto (120 caracteres), com título "Nome · Escala de dd/mm/aaaa" e uma notificação por escala; o texto é lido no envio e não é copiado para o job nem para a lista. No Android atual vai como mensagem de dados (`chat_messages` no registro do aparelho), montada pelo app em conversa, privada na tela bloqueada; APKs antigos recebem a notificação comum com o texto. A lista passa a ocultar (sem apagar) itens de ministério do qual o usuário saiu. Abrir o link passa pela autorização normal da API.

### Custos e robustez
- Membros lidos uma vez por job; preferências por `getAll`; tokens por `user_id in` (até 30 por consulta); multicast de até 500.
- Tick com limite de jobs; fila vazia custa 1 leitura (144 por dia a cada 10 min).
- Remover só `registration-token-not-registered` e `invalid-registration-token`; varredura diária limitada de tokens parados há mais de 60 dias.
- 429, 503 e erro interno: reagendar o job (sem `sleep` na função) respeitando `Retry-After`, senão 60 s, exponencial com variação, até 5 tentativas; lembrete vencido é descartado.
- Retenção de 90 dias por campo `expires_at` + política TTL do Firestore (ação externa).
- Índice novo: `notification_jobs (status, send_at)`.

## 3. Sessões

Cada uma com testes direcionados e `feature-reviewer` antes do commit.

1. **Fundação (backend):** corrigir defeitos 1, 2, 5, 6 e o aviso de escala privada; fila, tick, lease, envio em lote, backoff, horário silencioso. Gatilhos atuais migrados sem mudar o contrato HTTP.
2. **Gatilhos e preferências (backend):** preparação, estudo, cancelamento, lembretes, preferências, exclusão de conta.
3. **Android:** tipos e destinos novos, tela de preferências, canal FCM padrão, convite de permissão.
4. **Web, lista in-app:** sino com contagem, lista, preferências, deep link com ministério.
5. **Web Push:** token, service worker, permissão, desregistro no logout.
6. **Staging:** índices, deploy, agendador, TTL e teste em aparelho e navegador reais. Cada ação externa pede autorização própria.

### Sessão 1 (local, sem deploy)
- `NOTIFICATIONS_SCHEDULER_ENABLED=true` liga o horário silencioso e o agrupamento. Desligado (padrão), nada é retido, porque não haveria quem entregasse; novas tentativas também só acontecem com o agendador. Ligar na sessão 6, junto com `CRON_SECRET`.
- Envio por `sendEach` (até 500 mensagens), não multicast: cada pessoa recebe o próprio `notificationId`.
- Coleção nova `notification_jobs`; `user_notifications` ganha `push_status` e `expires_at` (fora da resposta da API). Sessão 6: índice `(status, send_at)` e TTL de `expires_at` nas duas coleções.
- Mudança a menos de 2 h do evento não é agrupada.
- Diferenças do plano: `Retry-After` não é lido (o SDK não o expõe; espera mínima de 60 s, exponencial); no aviso agrupado, o item da lista é gravado no envio, não na hora.
- Ficaram para a sessão 2: ocultar itens de ministério do qual a pessoa saiu e a varredura de tokens parados.
- Limitações aceitas na revisão, a rever antes da sessão 6:
  - sem agendador, uma falha ao calcular destinatários deixa o evento sem aviso (não há quem repita);
  - aviso de escala adiado leva o texto do momento do evento;
  - `notification_jobs` não entra na exclusão de conta e depende do TTL (7 dias); um envio simultâneo à exclusão pode recriar um item na lista;
  - se um envio durar mais que o lease de 60 s, as novas tentativas dele se perdem.

### Sessão 2 (local, sem deploy)
- Tipos novos na lista: `schedule_cancelled`, `prep_event`, `study_published`, `study_reminder`. Push de estudo usa `type: study`. Preferências em `GET`/`PUT /api/v1/auth/notifications/preferences`.
- Lembretes: planejados no tick (terça e quinta, 12:00 às 18:00, 50 escalas por execução); descartados se não saírem no mesmo dia, fora do silêncio.
- Varredura diária apaga até 200 aparelhos sem uso há mais de 60 dias.
- Sessão 6: nenhum índice composto novo; ligar TTL de `expires_at` também em `notification_planner`.
- **Obrigatório na sessão 3 (Android):** a lista atual abre qualquer tipo desconhecido como escala, e estudo e cancelamento caem em "não encontrada" (o toque no push já cai no Início). APKs já instalados continuam assim. Tratar também página vazia com cursor (hoje mostra "Nenhuma notificação" sem carregar mais).
- Limitações aceitas na revisão:
  - editar o estudo antes do envio não altera o título nem a data do aviso já agendado;
  - quem está em duas escalas recebe um lembrete; numa nova tentativa, o toque pode levar à outra escala;
  - lembrete que falhou para uma escala não é replanejado naquele dia.

### Sessão 3 (Android, local)
- Tipos e destinos novos; música única abre direto; botão do YouTube no item; preferências pelo ícone na lista; canal FCM padrão; convite de permissão na lista (só quando o aparelho bloqueia).
- Estudo abre a tela de Estudos (o da semana em destaque), não o item: um aviso antigo mostra o estudo atual, com o dele no histórico.
- Corrigido junto (defeito anterior): o toque feito antes de a sessão e o ministério estarem prontos se perdia.
- **Antes da sessão 6:** a tela de preferências mostra erro enquanto a API não for publicada.
- Ficam para o teste em aparelho (sessão 6): abertura com app fechado; toque num aviso local depois de o app ser encerrado (anterior, não tratado); o aviso de permissão só some ao reabrir a lista; o toque guardado não expira enquanto o app estiver aberto.

- Ajuste pós-sessão: convite contextual logo após confirmar presença (Início ou detalhe da escala), só com as notificações bloqueadas; no máximo dois por conta no aparelho, o segundo depois de 3 dias.

### Sessão 4 (2026-12-10, web)
- Sino com contagem nos cabeçalhos, `/notificacoes` (lista, marcar lida/todas, vídeo) e `/notificacoes/preferencias`.
- Links levam `?ministerio=<id>`: troca o contexto só se o usuário pertencer (relê a lista de ministérios uma vez antes de negar). A sessão 5 (clique no Web Push) reutiliza este parâmetro.
- A contagem atualiza ao navegar e ao voltar para a aba; não há atualização periódica.
- Limites conhecidos: token expirado ao abrir um link leva ao Início após o login (comportamento anterior de todos os links); layout em 320–360 px e navegador real não verificados.

### Sessão 5 (2026-12-10, Web Push)
- `web/src/push/web-push.ts` é o único ponto da web que fala com o Firebase; `web/public/push-sw.js` entra no service worker por `workbox.importScripts`. Backend manda a navegador só dados (`title`, `body`, `tag`).
- Permissão só pelo botão "Ativar avisos" (na lista e nas preferências). Sair, sessão expirada ou token inválido cancelam a inscrição do navegador.
- Sem as variáveis `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID` e `VITE_FIREBASE_VAPID_KEY` a opção não aparece.
- Usa `getToken` (marcado como obsoleto no Firebase 13): o substituto envia por ID de instalação e mudaria o contrato compartilhado com o Android.
- Limites: toque com a janela em `offline.html` ou em versão antiga do app só foca a janela; navegador real e envio real não testados.

### Checklist da sessão 6 (staging no ar em 2026-12-11; falta o teste em aparelho e navegador)
Estado: correções no commit `51141dc` (+ `13321cc`, só um import de teste); índices e TTL publicados em `louvaio-staging`; API Preview `praise-eq79hm0hu-…` com alias `louvaio-staging-api`; web Preview `praise-app-m7tn-bmkbhm8fe-…` com alias `louvaio-staging-web`; APK pelo CI (run 48806606293, artefato `louvaio-unified-staging-debug`, expira 2026-12-18). Rollback dos aliases: API `praise-hbxuv6mc1-…`, web `praise-app-m7tn-p5i04mktt-…`. Não confirmado: estado "Enabled" do índice e das políticas TTL no Console; tick autorizado com `CRON_SECRET` (só o 401 sem segredo foi visto). Suíte do backend: 3084/3086; as 2 falhas são de permissão de arquivo no Windows (`m22c5d-r2-mp3-e2e-core.test.ts`).
- [x] Política de Privacidade: seção "Notificações" escrita e commitada (2026-12-11), **sem ir ao ar antes da sessão 6**. O texto já descreve o comportamento final, então só publicar junto com as correções abaixo.
- [x] Correção: a varredura dos 60 dias (`sweepStaleDevices`) deve incluir registros sem `last_seen_at` (usar a data de criação) e rodar no agendador.
- [x] Correção: a saída forçada no Android (erro de autenticação em `auth_controller.dart`) também deve cancelar o token no servidor e localmente.
- [ ] TTL de 90 dias da lista (`user_notifications.expires_at`) ativo no Firestore **antes de publicar a política**. Política publicada em `louvaio-staging` (2026-12-11); falta confirmar o estado "Ativo" no Console.
- [x] Horário silencioso (21h às 8h) só existe com `NOTIFICATIONS_SCHEDULER_ENABLED=true`: ligar no ambiente junto com o agendador, pois a política o promete. Staging (informado pelo responsável em 2026-12-14, não verificado aqui): o job do Cloud Scheduler de `louvaio-staging` existe desde 2026-12-11, chama o tick a cada 10 min e executa com sucesso; agrupamento, horário silencioso e lembretes estão ativos. Produção: pendente.
- [ ] Produção: o job do Cloud Scheduler também repete a remoção de fotos de contas excluídas (`account_photo_cleanups`, GAP-022). Sem ele, uma foto que o armazenamento não apagou na hora fica lá.
- [ ] Rodar a suíte completa do backend **antes do deploy**.
- [ ] Conferir faturamento ativo no projeto Google (Cloud Scheduler).
- [x] Definir as variáveis `VITE_FIREBASE_*` da sessão 5 por ambiente.
- [x] Liberar na chave de API as APIs FCM Registration e Firebase Installations.
- [ ] Índices, deploy, agendador, TTL e teste em aparelho e navegador reais; cada ação externa pede autorização própria.

## 4. Decisões (2026-12-10)

1. Agendador: Google Cloud Scheduler. **Exige faturamento ativo no projeto Google: conferir antes da sessão 6.**
2. Escala sem exigência de confirmação (`requireConfirmation: false`): para estudo e lembretes, contam todos os escalados que não recusaram. Preparação: só quem confirmou.
3. Padrão: silêncio das 21:00 às 08:00; lembretes terça e quinta às 12:00.
4. Web Push via FCM; dependência `firebase` na web autorizada.

## Fontes externas
- https://vercel.com/docs/schedules/cron-jobs/manage-cron-jobs
- https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing
- https://cloud.google.com/scheduler/pricing
- https://firebase.google.com/docs/cloud-messaging/scale-fcm
