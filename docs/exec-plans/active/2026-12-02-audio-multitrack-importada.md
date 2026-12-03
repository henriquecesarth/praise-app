# Biblioteca Ministerial com multitracks importadas (2 a 10 faixas nomeadas)

Base: `256a26d`. Estado em 2026-12-02: implementado, testado localmente, revisado e medido no tablet, **sem commit, push ou deploy**; falta o teste de escuta com export real do Moises.

## Decisões do responsável (2026-12-02)
- A tarefa do MP3 único codificado no navegador foi cancelada.
- **O LouvAIO não separa mais faixas.** A Biblioteca Ministerial aceita só multitracks importadas (Moises, estúdio, compradas), MP3 ou WAV, de 2 a 10 faixas nomeadas, publicadas como foram enviadas.
- A separação no navegador fica atrás de `VITE_MINISTRY_AUDIO_LOCAL_SEPARATION`, desligada por padrão, sem apagar código; com ela desligada o modelo ONNX não é baixado. Remover a separação e o LAME é tarefa própria, futura.
- Gravações já publicadas (6 faixas, WAV v1 e MP3 v2) continuam tocando, sem migração.
- WAV: só 16 bits estéreo. Diferença de duração entre faixas: até 0,2 s.
- **A abertura de ~25 s não serve para o piloto.** Depois desta tarefa, uma tarefa própria usará a reprodução MP3 incremental do S4.2 com as multitracks, com **meta de menos de 5 s**. Não faz parte deste plano.
- **Publicações novas no formato antigo de 6 faixas são recusadas** (409 na reserva); as já publicadas continuam sendo lidas. Só cenários locais e testes criam esse formato (`legacyPublication` no router; `MINISTRY_AUDIO_LEGACY_PUBLICATION=1` no ambiente local de emuladores).
- A memória da web é medida durante o teste de escuta.

## Contrato (manifesto `schemaVersion` 3)
- 2 a 10 faixas `t1`…`tN`, na ordem escolhida; nome de 1 a 40 caracteres, único sem diferenciar maiúsculas; um só codec e uma só taxa.
- `pcm_s16le`: 8 a 48 kHz, estéreo, blocos RIFF extras aceitos (até 1 MiB antes e depois), `dataOffset`.
- `mp3`: MPEG-1 Layer III, 44,1 ou 48 kHz, mono ou estéreo, CBR ou VBR, até 32 MiB; `frames` = quadros MPEG de áudio × 1152.
- Até 600 s; faixas começam no quadro 0 e as curtas são completadas com silêncio. Exige transferência direta.
- v1 e v2 não mudam (mesmos ids, ordem, hash e formato de cache no Android).
- O sincronismo supõe que faixas do mesmo export têm o mesmo atraso de codificador. Com faixas sintéticas o desvio medido foi zero; com export real, **Unknown / Not yet verified**.

## Implementado
- Backend: schema v3, validador permissivo de MP3 e de WAV (`track-validators.ts`), manifesto, serviço e armazenamentos.
- Web: formulário de multitrack com nomes sugeridos (inclusive a partir do nome do arquivo), validações com mensagens, publicação sem conversão, reprodução v3, mixer de 2 a 10 faixas.
- Android: leitura de MP3 ligada por padrão (`LOUVAIO_EXPERIMENTAL_MP3_AUDIO=false` desliga; o incremental continua desligado); parser v3, cache próprio (v1/v2 inalterados), mixer, motor e ponte para 2 a 10 faixas. MP3 importado é decodificado inteiro para arquivo temporário antes de tocar; WAV é lido direto do cache.

## Validação (2026-12-02)
- Backend: build PASS; unitários 2966/2968, com 2 falhas de permissão de arquivo específicas do Windows em script não alterado (`m22c5d-r2-mp3-e2e-core`); integração `ministry_audio` no emulador 58 PASS, 1 ignorado.
- Web: `tsc` PASS; vitest 1799/1799 PASS; `vite build --mode test` PASS (`npm run build` exige o ambiente de publicação).
- Playwright `m22c-ministry-audio`, emuladores e simulador direto: publicação e reprodução de 8 faixas MP3 sintéticas 1/1 PASS, sem requisição `.onnx` ou `.wasm`; com `M22C_LOCAL_SEPARATION=1`, 3/3 PASS (a CLI do Firebase terminou com erro ao encerrar, depois dos testes).
- Android: JVM `ministryaudio` 168 executados, 0 falhas, 1 ignorado; `flutter analyze` sem problemas; `test/features/ministry_audio` 311 PASS.

## Medição no tablet (2026-12-02, PASS)
Lenovo TB-J616F, APK **debug** (flavor `vocal`), 8 faixas MP3 sintéticas de 600 s a 44,1 kHz (uma mono, uma 0,1 s menor), backend e simulador locais por `adb reverse` (sem latência de R2).
- Abertura com arquivo em cache, 5 vezes: 24,6 / 26,5 / 24,2 / 24,0 / 24,8 s (mediana 24,6 s). A primeira abertura, com download local, levou 24,9 s: o tempo é quase todo a decodificação para arquivo temporário (cerca de 850 MB, calculado).
- Tocar após aberto: primeiro avanço em 166 a 495 ms.
- CPU (de um núcleo, 8 núcleos): 7,2% parado com a gravação aberta; 32,1% tocando as 8 faixas por 60 s, sem amostras em buffering.
- Memória: RSS 340–349 MB, pico 501 MB; PSS 259–269 MB.
- Desvio entre faixas no áudio decodificado, cliques em 1, 300 e 599 s: 0 amostra entre as 8 (todas 2 amostras após o instante nominal). Mede os arquivos decodificados, não a saída acústica.
- Fim da música alcançado sem erro. Escuta humana: NOT_EXECUTED.
- Ferramentas: `backend/scripts/m22f-multitrack-fixtures.mjs`, `backend/scripts/m22f-multitrack-open-server.ts`, `mobile/integration_test/m22f_multitrack_open_test.dart`.

## Revisão independente (`feature-reviewer`, 2026-12-02)
0 bloqueios, 0 altos, 2 médios, 7 baixos. Revisão estática; não executou testes.
- Corrigido depois: L1 (WAV de 600 s a 48 kHz com blocos extras era recusado) e L6 (CI móvel agora dispara com `shared/fixtures/**`).
- Corrigido depois, achado na correção: o mixer da web limitava em 600 s cravados e recusaria um MP3 de 600 s aceito na publicação (quadros MPEG inteiros).
- Revalidação: backend build PASS, `ministry_audio` unitários 301/301 e integração 58 PASS, 1 ignorado; web `tsc` PASS, testes `ministry|multitrack` 97/97. As correções não passaram por nova revisão.
- M1 (a API aceitava reservas v1/v2 de 6 faixas): resolvido por decisão do responsável, com recusa e teste.
- Nomes do Moises confirmados com um export real (`<música>-<instrumento>-<tom> major|minor-<n>bpm-<n>hz`): o export tem **9 faixas** (Lead Vocals, Background Vocals, Drums, Bass, Guitars, Piano, Keys, Strings, Other), acima do limite inicial de 8.
- **Decisão do responsável (2026-12-02): o limite subiu para 10 faixas** (`t1`…`t10`), em backend, web e Android. Os registros de validação e de medição acima desta linha foram feitos com o limite de 8. Revalidação com 10: web `tsc` e testes ministeriais e multitrack 105/105; backend build, unitários 301/301 e integração 59 PASS, 1 ignorado; `flutter analyze` limpo e testes de áudio 312/312. O disco do computador encheu durante a primeira rodada; com autorização, `mobile/build` e temporários foram apagados.
- Revalidação dessas mudanças: web `tsc`, vitest 1802/1802 e `vite build --mode test` PASS; backend build PASS, unitários `ministry_audio` e bancada de selagem 314/314, integração (áudio, `m22c5d`, `m22s31`) 81 PASS, 3 ignorados; Playwright `m22c` 1/1 e, com separação, 3/3 PASS. Na suíte unitária completa seguem as 2 falhas de permissão do Windows; a da bancada de selagem passou isolada.
- Abertos: M2 (memória do mixer web: estimativa só do áudio decodificado de até 2,3 GB com 10 faixas de 600 s e cerca de 950 MB para 9 faixas de 5 min; a medir na escuta); L2 (pré-validação web mais branda que o servidor em CRC e sobra de 1 MiB); L3 (reserva com tentativas esgotadas fica presa até expirar); L4 (MP3 de outros codificadores no aparelho: verificar com o export real); L5 (E2E do R2 e comentários desatualizados); L7 (lacunas de teste).

## Publicação pela web e preparo da escuta (2026-12-03)
Backend, emuladores, simulador direto e Vite locais; navegador Chromium do Playwright, sem janela; Windows com 8 GB. APK debug `vocal` de `mobile/integration_test/m22f_multitrack_manual_test.dart` (sessão manual).
- Publicação pela interface: sintética de 8 faixas × 600 s em 12,6 s e export do Moises (9 faixas, 4:18,8, 48 kHz) em 11,4 s, PASS. Os 9 nomes do Moises vieram sugeridos: Backing vocal, Baixo, Bateria, Guitarra, Teclado, Voz, Outros, Piano, Cordas.
- Abertura e memória na web (processo da aba, memória privada; pico / durante a reprodução de 60 s / 5 s após fechar o mixer):
  - sintética 8 × 600 s: abre em 35,3 s; 2358 / ~1750 / 1748 MB (não liberou nos 5 s observados);
  - Moises 9 × 4:18,8: abre em 20,4 s; 1378 / ~1090 / 205 MB;
  - antiga WAV v1: abre em 1,5 s; pico 236 MB; antiga MP3 v2: abre em 2,3 s; pico 284 MB (30 s cada, tocadas até o fim).
  - Nenhuma requisição `.onnx` ou `.wasm`.
- Tablet, aberturas sem reprodução, gravações v1, v2, 8 e 9 faixas todas `ready`: antiga WAV 2,2 s; antiga MP3 4,4 s; sintética 57,6 s com download e 61,1 s em cache; Moises 31,3 s com download e 33,1 s em cache. **Não comparável à medição de 2026-12-02** (24,6 s): o aparelho tinha um vídeo em janela flutuante, carga média 26 e troca quase cheia (142 MB livres de 2,1 GB). A causa da diferença é **Unknown / Not yet verified**; repetir com o aparelho livre.
- Login por senha na web local retorna 500; a escuta na web usa token do emulador. Causa **Unknown / Not yet verified**.
- Escuta humana no tablet (2026-12-03): o responsável informou que testou e está tudo ok. O log do aparelho nesse intervalo mostra o Portas Abertas aberto do cache em 32 s, tocado por 3 min 42 s, pausado e fechado, sem erro; não registra reprodução das outras gravações no aparelho. Depois de reiniciar o app, o mesmo cache abriu em 17,6 s.
- Limpeza a pedido do responsável: a sintética e as duas antigas foram arquivadas na biblioteca local e apagadas do cache do tablet; ficou o Portas Abertas.

## Pendente
- Reprodução MP3 incremental do S4.2 com multitracks, meta de abertura abaixo de 5 s: concluído no plano `../completed/2026-12-03-audio-mp3-incremental-multitrack.md`.
- Repetição dos tempos de abertura no tablet com o aparelho livre (entra na tarefa do MP3 incremental).
- `web/e2e/m22c-r2-ministry-audio.spec.ts` (R2 real) ainda usa o formulário removido de 6 WAVs; precisa ser portado.
- Commit das ferramentas de 2026-12-03, push e deploy (dependem de autorização).
- Versões antigas do app diante de uma gravação v3: recusa esperada; no aparelho, **Unknown / Not yet verified**.
- Publicação em produção: não validada. Termos de uso e revisão jurídica continuam pendentes para o lançamento pago.

## Commit e CI (2026-12-02)
- `630afd3` enviado (push normal): Backend CI e Web CI PASS; o CI de staging falhou no `flutter analyze` porque o commit levou a variante R2 antiga (M22-D-E2) de `m22_e1_ministry_audio_test.dart`, que importa `integration_test/support/`, não rastreado.
- Correção: o arquivo volta ao conteúdo de `256a26d` no repositório; a variante R2 continua como alteração local, não commitada. `flutter analyze` numa cópia limpa (só arquivos rastreados) sem problemas.

## Comandos
- E2E (em `backend/`, com Java 21): `npx --no-install firebase emulators:exec --only firestore,auth --project demo-louvaio-unit --config d2b-emulator.config.json "cd ..\web && npx --no-install playwright test -c playwright.m22c.config.ts"`.
- Integração de áudio: `npx firebase-tools emulators:exec --only firestore --project demo-louvaio --config ..\firebase.json "npx vitest run --config vitest.integration.config.ts src/features/ministry_audio"`.
