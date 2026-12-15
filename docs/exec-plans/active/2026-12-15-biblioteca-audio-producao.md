# Biblioteca de áudio em produção (etapa 2)

Criado em 2026-12-15. **Só plano: nenhum código escrito e nenhuma ação externa feita.** Depende da etapa 1 (`2026-12-15-publicacao-producao-etapa-1.md`). Meta: pronta antes do piloto (~2027-01-14).

## Objetivo

Multitracks importadas (só MP3) publicadas e tocadas por ministérios habilitados em produção, com armazenamento privado no R2, por um modo de produção próprio que falha se a configuração estiver incompleta e que se desliga sem novo deploy.

## Decisões do responsável (2026-12-15)

- Só MP3: 600 s e 25 MB por faixa. WAV é recusado na importação, no backend, na web e no Android, com a mensagem **"Use arquivos MP3. No Moises, exporte as faixas em MP3."** Gravações WAV já existentes continuam tocando.
- Piloto com plano cortesia (`grant-complimentary`), sem Asaas real.
- Teto total de armazenamento por ministério: depois do piloto.

## Verificado no código (2026-12-15, sem alterar nada)

**(a) Envio direto ao R2?** Sim para o envio. A rota `POST …/uploads/:id/stems/:stemId/upload-url` devolve uma URL assinada de PUT único (`getSignedUrl`, validade até 300 s, `r2-storage.ts`), e a web envia o arquivo direto ao R2; a importação "exige transferência direta" (plano `2026-12-02-audio-multitrack-importada.md`). O arquivo não passa pelo corpo de uma requisição da função da Vercel. A função ainda **lê o objeto do R2 para validar os bytes** na conclusão (`serverByteValidation`), dentro do limite de 60 s (`maxDuration`). Medido só com R2 de desenvolvimento e emuladores (publicação de 9 faixas em 11 a 13 s); com 10 faixas de 25 MB em produção: Unknown / Not yet verified.

**(b) Codificador LAME/LGPL distribuído?** Não por padrão, mas a garantia não está no pipeline.
- A web só inclui o codificador (worker e `.wasm`) com `VITE_EXPERIMENTAL_MP3_COMPRESSION=true`; o padrão em `vite.config.ts` é `false`. `wasm-media-encoders` 0.7.0 (LAME) é dependência da web.
- `web/scripts/check-mp3-distribution.mjs` (`npm run check:mp3-distribution`) falha se o `dist` contiver o `.wasm` do LAME. **Nenhum workflow de CI o chama.**
- Android: só decodificadores (`AndroidMp3PcmDecoder`, `Mp3Decoding` etc.); nenhum codificador.
- Não rodei build para confirmar o `dist`: Unknown / Not yet verified.

**(c) Limites hoje (`audio-codec.ts`, `ministry-audio.schema.ts`, `web/src/audio/ministry-audio-contract.ts`)**
- Duração: 600 s por faixa (`MP3_MAX_SECONDS`, `PCM_MAX_SECONDS`).
- Tamanho: MP3 importado até **32 MiB** (`MP3_TRACK_MAX_BYTES`; espelhado na web como `MAX_MINISTRY_MP3_TRACK_BYTES`). WAV importado até ~220 MB (`MAX_WAV_TRACK_BYTES`).
- 2 a 10 faixas; diferença de duração entre faixas até 0,2 s; MPEG-1 Layer III a 44,1 ou 48 kHz.
- Importação de multitrack existe **só na web** (`MinistryAudioMultitrackForm.tsx`). O Android toca, mas não importa.

## Contexto do bloqueio de produção

- `configureMinistryAudio` só monta as rotas se `NODE_ENV=test`, sem `VERCEL`/`VERCEL_ENV`, projeto `demo-*`, emuladores em 127.0.0.1 e `LOUVAIO_LOCAL_EMULATORS=1`. Em Vercel (staging inclusive) a rota `/audio-library` não existe.
- O R2 só aceita bucket `louvaio-ministry-audio-dev*` e variáveis `MINISTRY_AUDIO_R2_DEV_*`. O roteador ainda recebe um `SimulatedStemStorage` em disco temporário: **a verificar** para que serve além do modo emulador e se deve ser barrado na produção.
- A habilitação por ministério (`audio_library.enabled`, script `grant-audio-library.ts`) já existe, com trava de projeto, `--allow-production` e `GRANT_DRY_RUN=1`.

## Decisões fechadas (2026-12-15)

1. **25 MiB por faixa** (26 214 400 B). Um MP3 de 600 s a 320 kbps tem 24 000 000 B, o que deixa folga para etiquetas e capa.
2. **Android sem importação:** o líder importa pela web. No Android, só preservar a reprodução de WAV existente e conferir que nenhuma tela (incluindo o protótipo de pacotes locais, a verificar) aceite WAV novo.
3. **Rotas v1/v2 (faixas separadas em WAV ou MP3 de 256 kbps):** em modo de produção, recusar a publicação (só importação v3 em MP3), mantendo a leitura do que existe.

## Plano B para o limite de 60 s

Se a homologação mostrar que validar tudo ao concluir passa de 60 s (10 faixas de 25 MiB), a validação passa a ser **por faixa, ao concluir o envio dela** (`POST …/uploads/:id/stems/:stemId/complete`), em vez de todas no fim:
- Cada `complete` lê do R2 só aquela faixa, valida os bytes (quadros MPEG, duração, tamanho, hash) e grava o resultado no registro do envio (`validated`, com o hash e os quadros apurados).
- A conclusão final (`finalize`) deixa de reler os bytes: confere que as N faixas estão `validated`, que as durações batem dentro de 0,2 s e que o conjunto é coerente, e publica. Faixa não validada, ou validada com hash diferente do declarado, barra a publicação (fail-closed).
- Retentativa de `complete` é idempotente (mesma tentativa, mesmo resultado) e respeita `MAX_DIRECT_ATTEMPTS`.
- A web envia e conclui faixa a faixa, mostrando o progresso por faixa; uma faixa que falha pode ser reenviada sem refazer as outras.
- Cada requisição de validação fica bem abaixo de 60 s (1 faixa de 25 MiB). Só entra em tarefa própria se a medição do passo 6 exigir; o limite de 60 s não é subido às cegas.
- Testes: ordem trocada das conclusões, repetição, faixa trocada depois de validada, `finalize` com faixa pendente, e o caso de 10 faixas no emulador e no R2 de homologação.

## Plano de implementação

Cada bloco com testes direcionados e `feature-reviewer` antes do commit; sem push nem deploy sem autorização.

1. **Limites e recusa de WAV (backend, web).**
   - Backend: `trackSchema` de novas importações aceita só `mp3`; mensagem fixa **"Use arquivos MP3. No Moises, exporte as faixas em MP3."** com código próprio; limite de tamanho 25 MB e de duração 600 s; o leitor continua entendendo manifestos com WAV e v1/v2.
   - Web: o formulário recusa WAV antes de enviar, com a mesma mensagem; `MAX_MINISTRY_MP3_TRACK_BYTES` passa ao novo valor; textos e dicas do seletor de arquivos atualizados.
   - Android: conferir que a reprodução de WAV existente segue funcionando; sem tela de importação para mudar.
2. **Modo de produção (backend).**
   - Novo módulo de configuração, ao lado de `r2-development-config.ts`, com variáveis próprias `MINISTRY_AUDIO_R2_ACCOUNT_ID`, `_BUCKET`, `_ACCESS_KEY_ID`, `_SECRET_ACCESS_KEY` (sem `_DEV_`).
   - Regex do bucket: `louvaio-ministry-audio-production` e `louvaio-ministry-audio-staging` (homologação).
   - Recusa chave igual à de fotos de perfil, e a de produção em Preview (e a de homologação em Production).
   - Liga com `MINISTRY_AUDIO_MODE=production`; com ele ligado, qualquer variável ausente ou inválida **lança erro e a API não sobe** (como `createAvatarStorage`), sem recuar para o simulador.
   - O modo emulador não muda e não pode coexistir com o de produção.
   - Sem `MINISTRY_AUDIO_MODE`, tudo como hoje (rotas ausentes).
3. **Chave de desligar sem novo deploy.**
   - Documento `platform_config/audio_library` no Firestore (`{ enabled, changed_by, changed_at, reason }`), lido por um middleware das rotas `/audio-library` com cache curto (≈30 s), **fail-closed**: documento ausente, malformado ou erro de leitura resulta em 503 com código próprio.
   - Script operacional `set-audio-library-switch.ts`, com trava de projeto, `--allow-production`, `GRANT_DRY_RUN=1` e registro de auditoria, no mesmo padrão do `grant-audio-library.ts`.
   - Acompanha o corte por ministério (GAP-014: links já emitidos duram até 120 s para download e 300 s para envio).
4. **Pipeline do codificador.** Incluir `check:mp3-distribution` no Web CI e no build de produção; build de produção com as variáveis de LAME, separação e experimentais ausentes.
5. **Infra (autorização própria cada).**
   - Bucket R2 de produção privado e bucket de homologação, com tokens próprios por bucket.
   - CORS **só** para a origem exata da web de produção (e a do staging no bucket de homologação): métodos `PUT`, `GET`, `HEAD`; cabeçalhos de requisição que a web e o Android enviam (tipo de conteúdo, `If-Match`, `Range`, MD5 e `x-amz-*` usados pela assinatura); expor `ETag`; `MaxAge` curto. Conferir a lista exata no código antes de pedir o CORS.
   - Variáveis na Vercel (Preview com o bucket de homologação, Production com o de produção) e `VITE_MINISTRY_AUDIO_R2_ORIGIN` na web, se o código ainda a exigir (a verificar).
6. **Homologação no staging (bucket de homologação).**
   - Importar 10 faixas MP3 de 25 MiB e de 600 s; medir o tempo da conclusão contra o limite de 60 s da função. Se estourar, aplicar o **plano B** (validação por faixa ao concluir o envio), **sem** subir o limite às cegas.
   - Recusa de WAV na web, mensagem conferida; gravação WAV antiga ainda toca no tablet.
   - Reprodução no tablet e na web; revogação por ministério; chave global desligando e religando; limpeza do bucket de homologação ao fim.
7. **Produção.** Deploy da API e da web com o modo de produção; `GRANT_DRY_RUN=1` do `grant-audio-library`; habilitar só o ministério da sua igreja; smoke com uma música real; chave global testada uma vez (desligar, ver 503, religar).

## Volta atrás

- Primeiro recurso: a chave global desliga todas as rotas em até ≈30 s, sem deploy.
- Depois: `grant-audio-library --revoke` por ministério (imediato para novas requisições).
- Por último: remover `MINISTRY_AUDIO_MODE` e redeployar, o que devolve o comportamento da etapa 1 (rotas ausentes). Os objetos no R2 e os registros ficam intactos.

## Riscos

- Validação dos bytes dentro de 60 s com 10 faixas grandes: Unknown até a homologação.
- CORS errado impede o envio direto: só aparece com a web real; por isso a homologação usa a mesma forma de CORS.
- Tempo de abertura da reprodução no tablet com R2 real (a medição anterior foi de 25 s em arquivos grandes): meta de menos de 5 s do plano de MP3 incremental; confirmar no staging.
- Sem teto de armazenamento por ministério: aceito até depois do piloto; acompanhar o consumo do bucket de produção.
- Licença LGPL: sem codificador no pacote, a revisão deixa de ser bloqueante para esta etapa.

## Autorizações necessárias

1. Criar buckets e tokens do R2 e o CORS. 2. Variáveis na Vercel (Preview e Production). 3. Deploy no staging e na produção. 4. Escrita em `platform_config` e `audio_library` (dry-run primeiro).

## Progress Notes

- 2026-12-15: plano criado.
- 2026-12-15: plano aprovado pelo responsável, com as três decisões fechadas e o plano B do limite de 60 s. Nenhum código escrito; depende da etapa 1.
