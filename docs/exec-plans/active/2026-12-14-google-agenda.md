# Google Agenda: eventos confirmados na agenda da pessoa

Criado em 2026-12-14. **Estado: frente pausada pelo responsável em 2026-12-14. Proposta não aprovada para implementação; nada implementado.** Para retomar: ok ao plano e respostas às "Decisões em aberto"; conferir de novo as regras do Google, que podem ter mudado.

## Fatos do código que moldam o plano

- Escala não tem campo de local; só os eventos de preparação têm (`prep-events.ts`). Escala tem `duration_minutes` (padrão 120); evento de preparação não tem duração.
- Mudar data/hora da escala **mantém** a confirmação; mudar data/hora de um evento de preparação **volta as respostas para pendente**.
- `removeMember` e `deleteMinistry` não limpam as escalas: a sincronização precisa conferir o vínculo ativo.
- Há fila (`notification_jobs`, com lease e versão) e tick em `/api/v1/internal/notifications/tick`. Cloud Scheduler ativo só no staging, a cada 10 min (informado, não verificado). Produção não tem.
- Horários são de `America/Fortaleza`. O backend não usa biblioteca do Google além do `firebase-admin`.

## 1. Escopo e verificação no Google

**Proposta:** pedir somente `https://www.googleapis.com/auth/calendar.app.created` e criar uma agenda secundária **LouvAIO** na conta da pessoa.

- O app cria essa agenda e só enxerga e altera os eventos dela; não lê os compromissos pessoais.
- Desconectar pode apagar a agenda inteira, sem sobras.
- Descartados: `calendar.events.owned` e `calendar.events` dão acesso a agendas que a pessoa já tem.
- Sem `email`/`openid`: a tela mostra "Conectado", sem dizer qual conta.
- A confirmar no aparelho: se o app Google Agenda do Android mostra a agenda nova sem a pessoa ativá-la, e os lembretes em agenda secundária (o plano define lembretes em cada evento: 1 dia e 1 hora antes).

**Classificação do escopo: Unknown / Not yet verified.** A documentação consultada não rotula o escopo; quem informa é o Console (Google Auth Platform → Data access). O plano assume o pior caso, "sensível". Se aparecer como não sensível, resta só a verificação de marca, sem limite de 100 usuários.

Se for sensível:

| Situação | Efeito |
|---|---|
| Status *Testing* | Só testadores cadastrados (até 100), tela de aviso, **o refresh token expira em 7 dias** |
| *In production* sem verificação | Tela "app não verificado", **100 usuários no total, na vida do projeto**, sem reinício |
| Verificado | Sem aviso e sem limite |

Requisitos da verificação: domínio próprio verificado no Search Console; página inicial pública que descreva o app (não pode ser só login); Política de Privacidade no mesmo domínio; vídeo (YouTube não listado) mostrando o consentimento, o client ID na barra de endereço e o uso do escopo; justificativa do escopo.

Prazo: a verificação de marca costuma ser rápida; a do escopo sensível "pode levar até 10 dias" segundo o Google, que em outra página fala em meses conforme o caso. Planejar de 2 a 6 semanas com idas e vindas (estimativa minha). Escopo de Agenda não é "restrito", então não há auditoria de segurança paga (fonte secundária).

**Domínio:** a web publica em `*.vercel.app`. Não achei confirmação oficial de que um subdomínio `vercel.app` passe na verificação, e há relatos de recusa. Contar com um domínio próprio. A Política de Privacidade já exibe `louvaio.com/exclusao-conta`; se o domínio não for seu, esse texto precisa mudar de qualquer forma.

## 2. Consentimento com acesso offline

Regra comum: o backend troca o código por tokens usando o cliente OAuth **web**; o client secret nunca sai do servidor. O código só é aceito numa chamada **autenticada** do próprio usuário, para que um link enviado por terceiro não ligue a agenda de uma pessoa à conta LouvAIO de outra.

**Web**
1. `POST /api/v1/me/google-calendar/authorize` cria um `state` (aleatório, guardado com hash, uso único, 10 min, preso ao usuário) e devolve a URL do Google com `access_type=offline`, `prompt=consent`, PKCE.
2. O Google volta para uma página da **web** (`/google-agenda/retorno`), que envia `code` + `state` para `POST /api/v1/me/google-calendar/connect` com a sessão.
3. O backend confere o `state`, troca o código, confere se o escopo foi concedido (a pessoa pode desmarcar), cria a agenda, grava e enfileira a primeira sincronização.

**Android**
- `google_sign_in` (autorização de servidor) devolve um `serverAuthCode` ao app, que o envia ao mesmo endpoint `connect`. Dependência nova no `pubspec`.
- Exige um cliente OAuth Android (pacote + SHA-1) no Console, sem segredo no app.
- Sem WebView (o Google bloqueia) e sem esquema de URL próprio.
- Se a troca não devolver refresh token, revogar e pedir o consentimento de novo.

## 3. Armazenamento, revogação e exclusão de conta

- `google_calendar_connections/{userId}`: refresh token cifrado (AES-256-GCM, `userId` como dado autenticado, `key_version`), id da agenda, status (`active`, `revoked`, `error`), geração, datas. Chave própria (`GOOGLE_TOKEN_ENCRYPTION_KEY`), separada da do WhatsApp.
- Access token não é gravado. Nenhum token volta pela API nem vai para log.
- **Desconectar** (`DELETE /api/v1/me/google-calendar`): por padrão apaga a agenda LouvAIO (a pessoa pode optar por manter), revoga em `oauth2.googleapis.com/revoke`, apaga token, mapeamentos e jobs. Se o Google falhar, apaga o que é local e orienta a remover o acesso na conta Google.
- **Exclusão de conta:** etapa nova na saga, antes de `deletePersonalData`, com checkpoint; mesma limpeza, sem travar a exclusão se o Google falhar.

## 4. Sincronização

**Modelo: reconciliar estado, não repassar ações.** O job diz apenas "reveja (usuário, escala)"; o worker lê o estado atual, calcula o que deveria existir e compara com o mapeamento. Repetir ou trocar a ordem não muda o resultado.

**Deve existir evento quando:** conexão ativa, vínculo ativo no ministério, escala visível para a pessoa, data de hoje em diante, e
- escala: participante com `confirmed === true`;
- preparação: resposta `confirmed` e escala confirmada.

Eventos passados ficam na agenda como histórico.

**Conteúdo:** título com tipo, escala e ministério; início; fim (escala: duração; preparação: 90 min); local (só preparação); função da pessoa e link para o app. Sem convidados, nomes de colegas, comentários ou repertório.

**Coleções**
- `calendar_sync_jobs`: mesmo padrão de lease e versão da fila de notificações, em coleção separada. Um job por (usuário, escala); um novo pedido reabre o job sem atropelar o lease em curso.
- `calendar_event_links`: usuário, ministério, escala, tipo (`service`, `rehearsal`, `run_through`, `alignment`), id do evento, hash do conteúdo.

**Idempotência:** id do evento determinístico (SHA-256 hex de usuário, geração, escala e tipo; cabe no alfabeto aceito pelo Google). Inserção repetida (409) vira atualização com `status: confirmed`; remoção com 404/410 conta como feita; hash igual não chama o Google.

**Gatilhos:** criar, editar e excluir escala; confirmar ou recusar; salvar eventos de preparação e responder; remover membro; excluir ministério. A resposta da própria pessoa processa na hora; mudança do admin só enfileira e sai no próximo tick (até 10 min).

**Agendador:** rota `/api/v1/internal/calendar/tick` e segundo job no Cloud Scheduler (mesmo `CRON_SECRET`), para não disputar o orçamento de 40 s das notificações. Uma varredura diária paginada cobre gatilhos perdidos.

**Erros**

| Resposta do Google | Ação |
|---|---|
| `invalid_grant` | conexão `revoked`, apaga o token, para os jobs, tela pede "Reconectar" |
| 401 | renova o access token uma vez |
| 429 ou 403 de cota | recuo exponencial com jitter, respeitando `Retry-After` |
| 403 de política ou permissão | conexão `error`, sem insistir |
| 5xx ou rede | nova tentativa com recuo; após 5, `failed` (a varredura recupera) |
| Agenda LouvAIO apagada pela pessoa | não recria sozinho; a tela oferece "Recriar agenda" |

Cotas documentadas: 10.000 req/min por projeto e 600 req/min por usuário, folgadas para o uso previsto. Um evento apagado à mão só volta quando a escala ou o evento mudar.

## 5. Tela "Google Agenda" (dentro de "Meu perfil", web e Android)

- Desconectado: explicação curta ("Criamos uma agenda chamada LouvAIO. Não lemos seus outros compromissos.") e **Conectar Google Agenda**.
- Conectado: última sincronização e **Desconectar** (diálogo com "Apagar a agenda LouvAIO e os eventos", marcado).
- Acesso perdido: aviso e **Reconectar**.
- Recurso desligado (`GOOGLE_CALENDAR_ENABLED`): a seção não aparece.
- Sem convite automático após confirmar presença (já existe o de notificações).

## 6. Trecho para a Política de Privacidade

> **Google Agenda (opcional).** Se você conectar sua conta Google, o LouvAIO cria uma agenda chamada "LouvAIO" e adiciona nela as escalas e os eventos de preparação que você confirmar, atualizando ou removendo quando algo mudar.
>
> **O que acessamos.** Somente as agendas criadas pelo próprio LouvAIO. Não lemos, alteramos nem apagamos seus outros compromissos ou agendas.
>
> **O que enviamos ao Google.** Título da escala ou do evento, nome do ministério, data, horário, local, sua função e um link para o LouvAIO.
>
> **O que guardamos.** A autorização concedida pelo Google, cifrada, o identificador da agenda e a relação entre os eventos do LouvAIO e os da agenda.
>
> **Como desfazer.** Em Meu perfil → Google Agenda → Desconectar, ou nas permissões da sua Conta Google. Ao desconectar pelo LouvAIO ou excluir sua conta, revogamos o acesso, apagamos a autorização e, se você quiser (na exclusão de conta, sempre), a agenda LouvAIO. Se o Google estiver indisponível nesse momento, você pode apagar a agenda manualmente.
>
> **Uso limitado.** O uso das informações recebidas das APIs do Google segue a [Política de Dados do Usuário dos Serviços de API do Google](https://developers.google.com/terms/api-services-user-data-policy), inclusive os requisitos de Uso Limitado. Não usamos esses dados para publicidade, não os vendemos e não os transferimos a terceiros, salvo para prestar o recurso ou cumprir a lei. O Google pode processar dados fora do Brasil, conforme as garantias da LGPD para transferência internacional.

Atualizar também a data, o card de terceiros (seção 2) e a seção de exclusão (5).

## 7. O que você configura no Google Cloud

Dois projetos separados (staging e produção): limite de usuários e verificação são por projeto. Nenhum valor precisa vir para o chat.

Em cada projeto:
1. Ativar a **Google Calendar API**.
2. **Branding:** nome, logo, e-mail de suporte e de contato; página inicial, política, domínios autorizados.
3. **Audience:** *External*. Staging em *Testing* com os testadores; se reconectar a cada 7 dias atrapalhar, publicar sem verificação.
4. **Data access:** adicionar o escopo e **anotar se cai em "sensível"**.
5. **Clients:** um *Web application* (URIs de retorno `.../google-agenda/retorno` do ambiente; localhost só no staging) e um *Android* por par pacote + SHA-1 em uso (chave fixa do staging; chave de release ou do Play na produção).
6. Variáveis na Vercel (Preview e Production): `GOOGLE_CALENDAR_ENABLED`, `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `GOOGLE_OAUTH_REDIRECT_URI`, `GOOGLE_TOKEN_ENCRYPTION_KEY` (32 bytes em base64, diferente por ambiente).
7. CI do Android: `GOOGLE_SERVER_CLIENT_ID` (id do cliente web; não é segredo).
8. Cloud Scheduler: job novo para o tick da agenda (conferir faturamento; produção ainda sem scheduler).
9. Conferir que as regras do Firestore negam acesso direto de clientes (o repositório não versiona regras).

## Sessões

| # | Entrega | Validação |
|---|---|---|
| 0 | Você: domínio, classificação do escopo, projeto de staging | checklist |
| 1 | Backend: configuração, cifra, `authorize`/`connect`/status/desconectar, exclusão de conta, flag | testes com Google simulado, `feature-reviewer` |
| 2 | Backend: cliente REST (`fetch`, sem dependência), mapeamento, fila, gatilhos, tick e varredura | testes de idempotência, concorrência e erros; índices; revisão |
| 3 | Web: tela, página de retorno, Política de Privacidade | testes, build, revisão |
| 4 | Android: `google_sign_in`, tela, estados | analyze, testes em lotes, revisão |
| 5 | Staging (deploy, variáveis, scheduler) e teste real no tablet com conta de testador | smoke real |
| 6 | Produção: domínio, página inicial, vídeo, envio para verificação | aprovação do Google |

Cada deploy, push e configuração externa pede autorização própria. O recurso fica desligado até a sessão 5.

## Decisões em aberto

1. **Evento de preparação remarcado** (a resposta volta a pendente). Recomendo atualizar o evento com o título "A confirmar: …" e remover só se recusar. Alternativa: remover até nova confirmação.
2. **Escala que não exige confirmação.** Recomendo criar só para quem confirmou, como você descreveu. Alternativa: criar para todos os escalados.
3. **Domínio próprio:** existe (`louvaio.com`?) ou precisa ser registrado?
4. **Duração dos eventos de preparação:** 90 min está bom?
5. **Conta Google conectada:** mostrar o e-mail na tela (pede o escopo `email` a mais)? Recomendo não.

## Fontes (consultadas em 2026-12-14)

- <https://developers.google.com/workspace/calendar/api/auth>
- <https://developers.google.com/identity/protocols/oauth2>
- <https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification>
- <https://support.google.com/cloud/answer/15549945>
- <https://support.google.com/cloud/answer/7454865>
- <https://support.google.com/cloud/answer/13464321>
- <https://developers.google.com/workspace/calendar/api/guides/quota>
- <https://developers.google.com/workspace/calendar/api/v3/reference/events/insert>
