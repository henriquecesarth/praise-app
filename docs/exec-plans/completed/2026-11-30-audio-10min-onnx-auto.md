# MVP de áudio da Biblioteca Ministerial: 600 s e ONNX automático

> **Arquivado em 2026-12-02: separação no navegador descontinuada.** O LouvAIO não separa mais faixas. A tela fica atrás de `VITE_MINISTRY_AUDIO_LOCAL_SEPARATION`, desligada por padrão (o modelo ONNX não é baixado), sem apagar código. O limite de 600 s continua valendo. As pendências sobre separação deixam de ser acompanhadas. Sucessor: `docs/exec-plans/active/2026-12-02-audio-multitrack-importada.md`.

Base: `c1e7978` (igual ao remoto em 2026-11-30).

## Escopo
1. Limite de 300 → 600 s: separação web, compressão MP3, contratos web/backend/Android, cache e armazenamento.
2. Modelo ONNX carregado automaticamente (progresso, cache, falha clara).
3. Música real de 8–10 min: separação, publicação no R2 de desenvolvimento, reprodução sincronizada no tablet.

Fora: iOS, produção, MP3 ligado por padrão. Pedir antes: dependência nova, commit, push, deploy.

## Decisões
- Modelo: `StemSplitio/htdemucs-6s-onnx`, revisão `49df9b6989cf2150840ea65b0bef77a2e471b678` (MIT; mesmo tamanho e SHA-256 já fixados no descritor). Sobrescrevível por `VITE_DEMUCS_MODEL_URL`. Download no clique de separar; cache em Cache Storage.
- Meta de memória (8 GB), proposta: pico de memória privada do navegador (árvore de processos) até 4 GB na separação e no mixer de uma música de 600 s.
- Cache Android: cota de 1 para 2 GiB (uma gravação WAV de 600 s a 48 kHz tem cerca de 691 MB).

- Música da homologação real (decisão do responsável, 2026-11-30): "Tudo é Teu (Ao Vivo)", 430,5 s (7 min 10 s), abaixo dos 8–10 min pedidos. O limite de 600 s fica coberto por testes e pela medição com áudio sintético de 599 s.
- R2 de desenvolvimento: autorizado carregar no backend local somente `MINISTRY_AUDIO_R2_DEV_*` do `.env` do checkout principal, sem exibir valores.

## Etapas
- [x] Limites no backend, web e Android/Flutter, com testes de borda.
- [x] Carregador do modelo e tela de separação sem seletor de arquivo.
- [x] Medição de memória em Chromium: mixer com 599 s; separação com 430,5 s (ver ressalva nas pendências).
- [x] Suítes pertinentes.
- [x] Música real: separação, R2 dev, tablet (430,5 s).
- [x] `feature-reviewer` (sem bloqueios no código) e `CURRENT_PROJECT_STATE`.

## Evidências (2026-11-30)
- Web: `tsc -b --noEmit` PASS; vitest 1780/1780 PASS.
- Backend: build PASS; suíte 2940/2944, com 2 falhas corrigidas depois (arquivo do bench 13/13) e 2 de permissão 0o600 específicas do Windows em arquivo não alterado.
- Android JVM `ministryaudio`: 161 executados, 0 falhas, 1 ignorado.
- Flutter: `analyze` sem problemas; `test/features/ministry_audio` 274 PASS, e o arquivo do gerenciador de download 33/33 após um teste novo.
- Playwright `m22c-local-separation`: 3/3 PASS (modelo e worker simulados). `m22e1-mp3-import`: NOT_EXECUTED (usa o modelo real).
- Memória, mixer, 599 s sintéticos, Chrome headless: decodificação 0,67 GiB, rascunho 1,15, carga do mixer 2,20, reprodução 2,22, compressão MP3 com o mixer aberto 2,90 (pico). Carga ~12 s, compressão ~98 s, drift 0.
- Memória, separação: INCOMPLETA. Pico observado ~2,57 GiB até 42% (~29 min), quando o computador reiniciou sem desligamento correto (Kernel-Power 41, 10:03). A causa, segundo o responsável, foi falta de energia.
- `feature-reviewer`, nova revisão: PASS no código (0 bloqueios). Aberto: F2 (tempo de selagem no R2); `m22e1-mp3-import` provavelmente ainda falha ao entregar o modelo por `route.fulfill`; testes do carregador para abort durante `cache.put` e travamento após o primeiro trecho.
- Teste com música real: BLOCKED. As variáveis `MINISTRY_AUDIO_R2_DEV_*` não estão no `backend/.env` do checkout principal. Nada foi enviado ao R2.
- Memória do computador: os emuladores em segundo plano foram encerrados por memória criticamente baixa com a sessão ociosa.

## Homologação real (2026-11-30, depois de as variáveis do R2 serem incluídas)
Música "Tudo é Teu (Ao Vivo)", 430,5 s, pela tela real da web (Chrome headless), emuladores locais e R2 de desenvolvimento. Substitui o BLOCKED acima.
- Modelo baixado automaticamente do Hugging Face em ~14 s: PASS.
- Separação: PASS, ~47 min (~6,5x a duração). Pico de memória privada do navegador 2,29 GiB (mixer 1,65; publicação 1,67).
- Publicação das 6 faixas WAV: PASS em 155 s, sem retomada manual.
- Selagem por faixa (F2): 14,7 a 21,4 s, limite 38 s. Projeção para 600 s: ~20 a 30 s (estimativa; produção não validada).
- Tablet Lenovo TB-J616F (build debug `vocal`): sincronismo mantido, confirmado pelo responsável. 1ª abertura FALHOU após ~4 min de download com `AUDIO_NATIVE_INTERNAL` (causa Unknown / Not yet verified); a 2ª funcionou (~3 min 40 s). Total transferido 766 MB: as faixas já recebidas foram baixadas de novo.
- Roteiro de teste manual do tablet: o binding descarta toques por padrão; usada uma cópia temporária com `shouldPropagateDevicePointerEvents = true` (removida).
- Avaliação do responsável: voz boa; violão com qualidade ruim (provável limitação do modelo de 6 faixas, não comparada); ~455 MB por gravação é grande demais.

### Objetos que ficaram no R2 de desenvolvimento
- runId `316ae2de-d8fc-4780-bae4-8bc73f4e57f8`
- ministryId `m22e2r2-316ae2de-d8fc-4780-bae4-8bc73f4e57f8-s1-a`
- recordingId `126c66bd5c2f5f02fb2c9d8b50ef0c9ebc6c9ba79da750a20bfacd0212af99e6`
- **Apagados em 2026-11-30** a pedido do responsável, com `backend/scripts/m22-e2-r2-cleanup.ts` (não rastreado). 1ª execução: FAIL (2 remoções falharam, 1 objeto não confirmado); 2ª: PASS, 24 chaves, nenhuma presente.

## Pendências abertas
- Falha no primeiro download no tablet; retomada sem rebaixar faixas completas.
- Tamanho da gravação: MP3 experimental continua desligado (decisão do escopo); qualidade e reprodução da música real em MP3: NOT_EXECUTED.
- Memória da separação com 600 s completos: NOT_EXECUTED (medido 430,5 s).
- `m22e1-mp3-import` E2E: NOT_EXECUTED e provavelmente falha ao entregar o modelo.

## Riscos
- Verificação no R2 (`SEAL_TIMEOUT_MS` = 38 s por faixa) com WAV de ~115 MB: medir no teste real.
- Produção (`maxDuration` 60 s): fora do escopo, não validada.
