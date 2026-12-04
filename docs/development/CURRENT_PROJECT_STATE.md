# Estado atual

Atualizado em 2026-12-04. Atualize ao fim de cada marco.

## Concluído: folha de ensaio com player compartilhado, 2026-12-04 (`d5c0e52`, CI verde)
Implementada em web e Android conforme `docs/exec-plans/active/2026-12-04-folha-de-ensaio.md`: folha escura, barra mínima, tela cheia e layout de desktop (web) sobre um único player; sair da música, trocar música ou versão, ministério ou usuário encerra a reprodução. Sem mudança de backend; biblioteca desligada em produção. Local: web 1862 testes PASS, build de teste PASS, e2e `playwright.m22c` (2) PASS (inclui folha, barra, tela cheia, desktop e fechamento dos contextos de áudio ao sair); Android: análise PASS, lotes de áudio e repertório 524 PASS e, após o ajuste de repetição, a seção de multitrack 23 PASS. E2e de repertório no celular (9 PASS, 1 skipped) rodado antes das correções da revisão. `feature-reviewer`: sem bloqueios; 2 médios do Android corrigidos (segundo plano e folha reabrindo ao dispensar a tela). Limites: tela cheia web sem aprisionamento de foco; sem teste no nível do App para troca de ministério/usuário na web. Tablet (APK temporário, emuladores locais, áudio sintético): som contínuo entre folha, barra e tela cheia; parada ao sair da música e ao ir para segundo plano (inclusive quando o alarme de um timer abriu por cima); 11 ciclos abrir/tocar/encerrar sem crescimento de memória (PSS 424 MB antes, 327 MB depois). Achado e corrigido no tablet: após o fim, ▶ exigia dois toques. Uma primeira abertura (1 em cerca de 18) terminou sem folha e não se reproduziu; causa **Unknown / Not yet verified**. Perda de foco de áudio sem sair do app e ligação telefônica: NOT_EXECUTED. Commit `d5c0e52` enviado em 2026-12-04; CI verde (Web CI 47410223707; Unified Staging CI & APK 47410223516). Backend CI não disparou: sem mudança no backend. **Deploy não autorizado**.

Pendências:
- Primeira abertura da folha no tablet terminou sem folha nem barra, 1 vez em cerca de 18; não se reproduziu (app reaberto, dados apagados, 11 ciclos). Causa **Unknown / Not yet verified**.
- Web: a tela cheia não prende o foco do teclado.
- Android: perda de foco de áudio sem sair do app e ligação telefônica não testadas.
- Decisão em aberto: reprodução em segundo plano no Android com controle na notificação. Hoje o som para quando o app sai do primeiro plano.

## Concluído: vínculo entre gravação e música/versão, 2026-12-04 (`f995eb3`, CI verde)
Implementado em backend, web e Android conforme `docs/exec-plans/active/2026-12-04-vinculo-gravacao-musica.md`: `songId`/`versionId` opcionais na gravação, vínculo só por admin, importação a partir da música (web), vincular e desvincular pela Biblioteca (web), "Ensaiar com multitrack" na tela da música (web e Android) com lista por título e última escolha por aparelho. A biblioteca continua desligada em produção. Local: backend 66 testes de integração do áudio no emulador PASS (1 skipped) e build PASS; unitários do backend 2967 PASS e 2 FAIL em `m22c5d-r2-mp3-e2e-core.test.ts` (journal, arquivo não tocado); web 1855 testes PASS, e2e `playwright.m22c` (2) PASS e, antes da mudança de herança, e2e de repertório/painel em 390x844 claro (9 PASS, 1 skipped); Flutter analyze PASS, lotes de áudio e repertório (512) PASS e a seção de multitrack (12) após os últimos ajustes; integração do áudio no emulador 67 PASS / 1 skipped. Tablet exercitado com backend local e áudio sintético antes das correções das revisões. Regra de herança: a versão mostra os próprios multitracks e depois os da música inteira, identificados. Duas rodadas do `feature-reviewer`, sem bloqueios; limites restantes no plano. Índice composto de `audio_recordings` declarado, **não publicado**; uso **Unknown / Not yet verified** (o emulador não informa). O build de produção da web não roda localmente (exige ambiente de publicação verificado). Commit e push autorizados em 2026-12-04; **deploy não autorizado**.

## Concluído: redesign da tela de música e cifra, 2026-12-04
Web e Android conforme `docs/design/mockups/Cifra.dc.html`: cabeçalho (título em Fraunces, controle de tom, BPM, duração), folha em JetBrains Mono (só no lugar da preferência `monospace`), rótulos de seção e painel do acorde reestilizado. A folha de multitrack e o layout WebMixer ficaram de fora: falta o vínculo gravação ↔ música, proposto em `docs/exec-plans/active/2026-12-04-vinculo-gravacao-musica.md` (não aprovado). Local: web 1840 testes e build de teste PASS; e2e pertinente nos 12 viewports PASS (o teste D2-B passou a esperar o fim da animação de entrada antes de medir a largura, o que elimina uma falha intermitente em 412/430 px); Flutter analyze e 2346 testes em lotes PASS (lote de repertório repetido após a correção da revisão: 185). `feature-reviewer`: sem bloqueios. Capturas antes e depois (web e Android no tablet), fora do repositório, em `Documents\p\praise\capturas\cifra` na máquina do responsável; elas revelaram o nome do acorde sem tamanho no painel Android, corrigido depois da revisão (lote `smart_chords` + telas de repertório: 715 PASS). Conferido pelo responsável no tablet. CI: ver o run do commit. **Sem deploy.**

Pendência pequena: no Android em tema claro, a barra de navegação do sistema continua creme abaixo do painel do acorde, que é verde (`chord_piano_diagram_sheet.dart`).

## Em andamento: base visual Sereno + Estúdio, 2026-12-04
Referência: `docs/design/direcao-visual.md`. Tokens claros, escuros e de estúdio, correções de contraste aprovadas e as fontes Fraunces, Inter e JetBrains Mono aplicados na web (`web/src/styles/tokens.css`) e no Flutter (`app_theme.dart`, `mobile/assets/fonts/`), sem redesenho de telas. Tema inicial da web: escolha salva em `praise_theme_choice`; sem ela, o sistema; sem preferência, claro (o antigo `praise_theme=dark`, gravado automaticamente, é ignorado). Local: web typecheck, 1831 testes, build de teste e `mobile-audit` (390x844 claro e escuro, 14) PASS; Flutter analyze e 2338 testes em lotes PASS. APK e aparelho: NOT_EXECUTED. CI: ver o run do commit. Fica para as telas: no Android, JetBrains Mono e acordes em `#9E4427` nos renderizadores de cifra (hoje `monospace` e `colorScheme.primary`), barra lateral clara, app bar, uso dos tokens de estúdio no mixer e cores fixas que ainda não usam tokens.

## Concluído: multitracks MP3 sem decodificar tudo antes, 2026-12-03
Android e web, commits `7d7933a` e `953d663` enviados com CI PASS. Plano, números e limitações: `docs/exec-plans/completed/2026-12-03-audio-mp3-incremental-multitrack.md`. Com 8 faixas de 10 min em cache: tablet abre em 4,6–4,9 s (build debug, margem pequena); web abre em 1,9–4,1 s com pico de aba abaixo de 400 MB (Chromium). Sincronismo conferido no aparelho e no navegador; WAV v1, MP3 v2 e WAV v3 continuam tocando; na web, a queda para o player antigo avisa e retoma a posição. Escuta do responsável aprovada com quatro músicas reais. **Sem deploy.** Safari: Unknown / Not yet verified.

## Concluído: tipos nos testes do backend, 2026-12-03
Os 35 erros de `tsc` em 7 arquivos de teste foram corrigidos sem alterar produção. O Backend CI passou a rodar `npm run typecheck` (fontes e testes). Dois erros escondiam testes que não exercitavam o que diziam: H07 alterava campos inexistentes do catálogo (`maxMembers`/`maxSongs`) e chamadas de liquidação passavam `nowIso`, ignorado. `backend/scripts/**` continua fora dessa checagem. No Windows, 2 testes de `m22c5d-r2-mp3-e2e-core.test.ts` (permissão e escrita atômica de arquivo) falham localmente.

## Branch
`fix/louvaio-audit-remediation-20261113`. Enviada ao remoto em 2026-11-26, incluindo as correções `be675ab` (WAV) e `d8417de` (MP3 incremental).

## CI em `41ab5d4`
Commit `41ab5d4` (correção dos testes que montavam datas inexistentes) enviado ao remoto. Verificado em 2026-11-30: Web CI PASS (run 46487424015) e CI de staging com APK PASS (run 46487423817). O Backend CI não dispara nesse commit (nenhum arquivo em `backend/` ou `shared/`). **Sem deploy**.

## Em andamento: multitracks importadas na Biblioteca Ministerial, 2026-12-02
**Decisão do responsável: o LouvAIO não separa mais faixas.** A biblioteca aceita só multitracks importadas (MP3 ou WAV, 2 a 10 faixas nomeadas), publicadas como enviadas. A separação no navegador fica atrás de flag desligada por padrão (sem baixar o modelo ONNX); gravações já publicadas continuam tocando; remover o código da separação e do LAME é tarefa futura. A tarefa do MP3 único codificado no navegador foi cancelada.
Backend, web e Android implementados, commitados e enviados, **sem deploy**; leitura de MP3 ligada por padrão no Android. `feature-reviewer` sem bloqueios. No tablet, 8 faixas MP3 sintéticas de 600 s: abertura em cache ~24 s, 32% de um núcleo tocando, pico de 501 MB, desvio de 0 amostra no áudio decodificado. Decisões: a abertura de ~25 s não serve para o piloto (tarefa seguinte: MP3 incremental do S4.2 com multitracks, meta < 5 s); publicações novas no formato antigo de 6 faixas são recusadas, com leitura mantida. O limite subiu de 8 para 10 faixas porque o export real do Moises tem 9; CI de `7f6dc54` PASS. Em 2026-12-03 as duas multitracks foram publicadas pela web local e, com as gravações antigas, abriram na web e no tablet; pico de memória da aba de 2,4 GB (8 × 600 s) e 1,4 GB (Moises). O responsável testou no tablet e informou que está tudo ok. Pendentes: commit das ferramentas e destes registros e push (inclui `f5be407`); em tarefa própria, MP3 incremental com meta de abertura < 5 s. Plano: `docs/exec-plans/active/2026-12-02-audio-multitrack-importada.md`.

## Histórico: viabilidade do áudio da Biblioteca Ministerial para o piloto, 2026-11-30
Retomada do download por faixa e repetição automática da abertura (503, timeout) no Android implementadas e testadas (`flutter test test/features/ministry_audio`: 298 PASS; `feature-reviewer` sem bloqueios), **sem deploy**. Commit `33687fc` enviado em 2026-12-01; CI de staging com APK PASS (run 46673492804). No tablet (2026-12-01): retomada com queda de rede PASS, antes da repetição da abertura (essa, não testada no aparelho); causa dos 503 intermitentes em aberto. MP3 com música real (495,9 s): 524,8 → 95,2 MB; **aprovado** na escuta pelo responsável, que pretende usar somente MP3 (ainda não é o padrão no código). Selagem de faixas de 600 s no R2 de desenvolvimento: PASS na segunda execução (até 30,2 s de 38 s); ~8 min aceitos como duração suficiente. Plano: `docs/exec-plans/active/2026-11-30-audio-piloto-download-mp3-600s.md`.

Depois do `33687fc` (2026-12-01), **sem deploy**: abertura abandonada passa a ser cancelada no Android (303 PASS, revisão PASS); no tablet, 3 aberturas seguidas com cache vazio sem intervenção PASS (uma com 70 s sem rede) e cancelamento no meio do download PASS; web completa 1786 PASS; LGPL do LAME atendida tecnicamente na web (aviso, créditos, fonte hospedado, modificações, troca do `mp3.wasm` pelo usuário, cópias embutidas e codificador Ogg fora do build; revisão PASS, achados corrigidos); medição do R2 em preview (0 falhas em 57 rajadas contra 3 em 57 a partir deste computador). **Faltam termos de uso** (LGPL e lançamento) e revisão jurídica antes do lançamento pago. Plano (cancelado): `docs/exec-plans/completed/2026-12-01-audio-mp3-formato-unico.md`. Commit `256a26d` enviado em 2026-12-01: Web CI PASS (run 46705713714) e CI de staging com APK PASS (run 46705713663).

## Encerrado: áudio de 600 s e modelo ONNX automático (M22-L1), 2026-11-30 (separação descontinuada em 2026-12-02)
Implementado sobre `c1e7978`, commit `98c7ace` enviado em 2026-11-30, **sem deploy**. Web e Backend CI PASS nesse commit; o CI de staging falhou em um teste do Dashboard que montava data somando dias sem virar o mês, corrigido em seguida. Limite de 300 para 600 s (web, backend, Android/Flutter, cache de 2 GiB) e download automático do modelo. `feature-reviewer` sem bloqueios no código. Música real de 430,5 s: separação (~47 min), publicação no R2 de desenvolvimento e reprodução no tablet com sincronismo confirmado pelo responsável.
Abertos: falha no primeiro download no tablet (causa Unknown / Not yet verified), ~455 MB por gravação WAV, qualidade do violão, música de 8 a 10 min real e separação completa de 600 s não executadas, produção não validada. Evidências: `docs/exec-plans/completed/2026-11-30-audio-10min-onnx-auto.md`.

## Em andamento: T3 do V3 Musical (acordes interativos acessíveis), 2026-11-27
Implementada na Web e no Android sobre `5b92119`; commit e push junto com a VH em 2026-11-27, **sem deploy**. A conferência humana no tablet (retrato, toque com o dedo e cifra sem deslocamento) não foi confirmada explicitamente. Evidências, limites e resíduos da revisão: seção "Fechamento da T3" em `docs/exec-plans/active/2026-11-16-v3-musical-phase-1-proposal.md`.

## Em andamento: VH do V3 Musical (violão e harmonia, antes chamada de T6), 2026-11-27
Motores e UI prontos na web e no Flutter, amostra aprovada, `feature-reviewer` sem bloqueios e teste no tablet aprovado pelo responsável; commit e push em 2026-11-27, **sem deploy**. As três pendências foram corrigidas depois da revisão; essas correções foram revisadas sem bloqueios e os achados corrigidos, exceto a notação nova no backend. Fechamento (licença do chords-db visível na web e no Flutter, teste do `AdminAvailabilityView`) no commit `945e119`, enviado em 2026-11-27, CI de staging PASS (run 46058824164), **sem deploy**. Detalhes: `docs/exec-plans/active/2026-11-27-v3-violao-harmonia.md`.

## Concluído: CI da web e do backend, 2026-11-27
Workflows novos `web-ci.yml` e `backend-ci.yml`; causas dos testes instáveis da web corrigidas (suíte 3 vezes verde local). Commit `38944cf` enviado; CI no GitHub PASS (web run 46068478302, 1767 testes; backend run 46068478229, 2944 testes), **sem deploy**. Detalhes: `docs/exec-plans/completed/2026-11-27-ci-web-backend.md`.

## Concluído: M22-S4.2 (reprodução MP3 incremental no Android)
Concluído em `c65b283` (commits `08b45aa`, `2cd265d`, `49df80d` e `c65b283`). A reprodução incremental é **experimental e desligada por padrão**; o limite continua em 300 s. Detalhes, medidas e riscos: `docs/architecture/m22s42-android-mp3-incremental.md`.

- Suíte Flutter: PASS, em seis lotes (2020 testes) e `ministry_audio` repetido após a última correção (274).
- JVM: 181 PASS, 1 ignorado. `flutter analyze`: PASS. Testes instrumentados no Lenovo TB-J616F: PASS.
- Revisão independente (Codex): aprovada na quinta rodada.

## Bloqueios restantes
`MP3_RELEASE_GATE = BLOCKED` e `PRODUCTION_DEPLOY_GATE = BLOCKED`.

- Tempo total de abertura com backend real: NOT_EXECUTED.
- Fones físicos, logout, troca de ministério e revogação no aparelho: NOT_EXECUTED.
- Escuta humana: depende do responsável.
- Um único aparelho; stems longos só em LAME 44,1 kHz e Lavc 48 kHz.
- Perda ou duplicação de PCM dentro do codec só é detectada depois de parte do áudio tocar (risco residual).

## Concluído: três defeitos do caminho WAV (`be675ab`)
Corrigidos em `MinistryAudioEngine.kt`: retomar após seek em pausa não toca mais o áudio antigo; pausar no dreno final não corta o fim; seek aceito durante a finalização é mantido.

- No Lenovo TB-J616F (Android 12), o AudioTrack pausado com tudo já escrito não voltou a avançar após `play()`. O motor passa a alimentar até 1 s de silêncio, sem bloquear, durante o dreno depois de uma pausa.
- JVM `ministryaudio`: 158 executados, 0 falhas, 1 ignorado. Os testes novos falharam antes da respectiva correção.
- Instrumentado `WavTransportDeviceTest` (flavor `vocal`, AudioTrack real): 3/3 PASS.
- Escuta humana (responsável, 2026-11-26, commit `be675ab`): PASS nos três cenários. Feita em app de escuta temporário com áudio sintético e o motor e AudioTrack reais; não cobre a tela de mixer do app.
- Suíte Flutter: NOT_EXECUTED (nenhum código Dart alterado).

## Concluído: corte do fim no MP3 incremental ao pausar no dreno (`d8417de`)
- Reproduzido no Lenovo TB-J616F: head parado em 38080 de 44100 frames após `resume`. Corrigido em `MinistryAudioEngine.kt`: o silêncio de até 1 s no dreno vale também para o incremental.
- JVM `ministryaudio`: 160 executados, 0 falhas, 1 ignorado. O teste novo de streaming falhou antes da correção; o do limite de 1 s do WAV falha se o limite for removido.
- Instrumentado (flavor `vocal`): `Mp3IncrementalDeviceTest` e `WavTransportDeviceTest`, 0 falhas; os casos que exigem fixtures longas foram ignorados (não estavam no app de teste). O teste de pausa no dreno passou 3 vezes nas quatro fixtures curtas.
- Depois do commit `d8417de`: `Mp3IncrementalDeviceTest` completo, com as gravações longas `s4long` e `s42lavc48`: 15/15 PASS, nenhum ignorado. Busca até voltar a avançar: medianas 1480 ms (LAME) e 1129 ms (Lavc).
- Investigação dos 1480 ms (mesmo tablet e fixtures, aparelho parado, um só harness; fase interrompida após 5 de 18 execuções). Medianas LAME / Lavc: `c65b283` 538 / 568 ms (n=12); `cbe36c6` 627 / 626 ms (n=6); `d8417de` 595 / 588 ms (n=12). Os 1480 ms não se reproduziram e não há sinal de regressão, com amostra menor que a planejada (36 por variante).
- **Sem regressão de seek.**
- Causa **provável, não demonstrada**, dos 1480 ms: o YouTube com o foco de áudio, tocando em paralelo (pediu o foco às 17:10:59 e só pausou às 17:21:10, durante a medição). A abertura dos seis codecs é a maior parte de cada busca.
- **Prova adiada para a homologação de foco de áudio** (rodada com o YouTube tocando: NOT_EXECUTED). O teste de busca cria o motor sem controle de foco; no app, que pede o foco, o YouTube tende a pausar. Para provar, medir com o harness sem foco e o YouTube tocando.
- Escuta humana (responsável, 2026-11-26): PASS ("está tudo ok"). Feita no app temporário "Escuta MP3" (pacote `com.louvaio.app.m21vocal`, fora do repositório), gravação `s4long`, motor e `AudioTrack` reais; não cobre a tela de mixer do app, download nem foco de áudio. Suíte Flutter (nenhum Dart alterado): NOT_EXECUTED.

## Pendências
- Rebuffering perto do fim também pausa o `AudioTrack` sem contar como pausa para o silêncio; se isso pode cortar o fim: **Unknown / Not yet verified**.
- Seek para muito perto do fim, sem pausa anterior, também reinicia o `AudioTrack` com buffer parcial e sem silêncio; se o fim é cortado nesse caso: **Unknown / Not yet verified**.
- E2/E3: a alteração local (não commitada) de `mobile/integration_test/m22_e1_ministry_audio_test.dart` importa um arquivo não rastreado de `integration_test/support/`. A versão commitada não tem esse import; regularizar ao commitar a alteração, antes de homologar um clone limpo.