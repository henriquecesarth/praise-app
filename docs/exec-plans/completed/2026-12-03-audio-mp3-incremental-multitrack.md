# MP3 incremental para multitracks importadas (Android e web)

Base: `441913c` (local = remoto no início). Continua o plano `2026-12-02-audio-multitrack-importada.md`. Fora do escopo: iOS e produção. Commit, push, deploy e dependências novas dependem de autorização.

## Objetivo
Abrir e tocar multitracks MP3 (2 a 10 faixas) sem decodificar tudo antes. Metas com 8 faixas de 10 min e arquivo em cache: abertura abaixo de 5 s no tablet e na web; pico de memória da aba abaixo de 600 MB. Gravações WAV (v1 e v3) e MP3 de 6 faixas (v2) continuam tocando.

## Decisões do responsável (2026-12-03)
- Android: reprodução MP3 incremental do S4.2, sem arquivos temporários de PCM.
- Web: WebCodecs `AudioDecoder` num worker com mixer num AudioWorklet, **só para multitracks MP3**. Navegador sem `AudioDecoder` para MP3 continua no caminho atual, sem as metas. WAV v3 fica no mixer atual.
- Guardar o PCM decodificado em 16 bits foi descartado: 847 MB só de áudio com 8 × 600 s, e ainda exigiria decodificar tudo antes de tocar.

## Medição inicial da web (2026-12-03, antes da mudança, 1 execução)
Chromium 151 sem janela, build de teste, 8 faixas sintéticas de 600 s: abertura 38,3 s; base 55 MB; pico na abertura 2220 MB; pronto 1806 MB; tocando 1809 MB; 73 MB 5 s após fechar o mixer, sem `AudioBuffer` vivo (a não liberação vista antes não se repetiu).

`AudioDecoder` de MP3: suportado em Chromium 151, Chrome 158 e Edge 158 (44,1 kHz mono e estéreo, 48 kHz estéreo). A saída crua tem exatamente quadros × 1152 amostras, atrasada 529 amostras em relação ao `decodeAudioData` além do atraso da tag; o quadro Info não deve ser entregue ao decodificador. Safari: Unknown / Not yet verified.

## Desenho
- Android: `ImportedMp3Indexer` (índice permissivo e SHA-256 numa passada) e `IncrementalPcmFeed` com 2 a 10 faixas, mono para estéreo e recorte por faixa (só o atraso da tag LAME, porque o codec da plataforma já compensa o atraso do decodificador). Decodificação integral apenas como fallback de calibração ou codec; arquivo corrompido ou divergente nunca cai em fallback.
- Web: arquivos em `web/src/audio/streaming/` (índice de quadros, worker de decodificação, worklet mixer, controlador); pula o atraso da tag + 529 (529 sem tag); seek com 10 quadros de preroll.

## Resultados
**Concluído em 2026-12-03.** Cenário local (emuladores, simulador de objetos assinados), sintética de 8 × 600 s, MP3, 44,1 kHz.

### Android (tablet Lenovo TB-J616F, build debug)
- A abertura em cache ficava em 8,6–9,2 s; o maior custo era o SHA-256 do cache no Dart (~5,7 s), agora calculado em isolates em paralelo (até 8).
- Abertura em cache, 5 medições: **4,89 / 4,64 / 4,82 / 4,77 / 4,76 s** (PASS, meta < 5 s; margem pequena). Com download no simulador local: 11,3 s.
- Nenhum WAV temporário. CPU 7,8% parado e 48,3% de um núcleo tocando 60 s, sem `buffering`; PSS 303–315 MB, pico de RSS 455 MB. Pausa mantém a posição; seek pausado→tocar avança em 703 ms e tocando em 1368 ms; a música chega a `completed`.
- Sincronismo (`ImportedMp3DeviceTest`, 2/2 PASS): saída incremental igual amostra a amostra à decodificação integral, inclusive após seeks, em 8 × 600 s e em 6 variantes de 48 kHz (VBR, mono, sem Info, ID3v2+v1, 32k mono curto, joint stereo); cliques em 1, 300 e 599 s com dispersão de 0 amostra entre faixas.
- `Mp3IncrementalDeviceTest` (S4.2, material sintético): 15/15 PASS.
- Regressão dos formatos (`m22g_formats_regression_test.dart`), PASS: abertura em cache MP3 v2 de 6 faixas 8,0 s (caminho v2 inalterado, decodificação integral), WAV v1 4,8 s, WAV v3 (3 × 60 s) 0,9 s, MP3 v3 (8 × 600 s) 5,0 s nessa execução (build com outro alvo de teste, uma amostra); os quatro tocam, pausam, fazem seek e chegam ao fim.

### Web (Chromium 151 sem janela, build de teste)
- 5 medições com 60 s de reprodução: abertura **1,95 / 1,93 / 2,59 / 2,00 / 1,96 s**; pico da aba na abertura **335 / 354 / 399 / 361 / 362 MB**; pico tocando 293–357 MB; 71–76 MB depois de fechar. PASS (metas < 5 s e < 600 MB). Repetições posteriores na mesma máquina, com menos memória livre: 3,1–4,2 s e 295–404 MB. Soma de todos os processos do navegador: 397–459 MB nas 5 primeiras.
- Chrome 158: 2,5 s e pico 371 MB; Edge 158: 2,0 s e 364 MB (1 execução cada).
- Sincronismo (script `m22g-multitrack-web-sync.mjs`, removido da árvore após o encerramento; fica no histórico do git até cbab48f, Chromium 151 e Edge 158, PASS): saída capturada do worklet igual à soma das faixas decodificadas inteiras por `decodeAudioData` (diferença 0) em janelas no início, nos cliques de 1, 300 e 599 s e no fim; pausa mantém a posição; ao fim volta a 0.
- Regressão dos formatos no Chromium (abrem e tocam em tempo real): WAV v1 10,3–10,7 s e pico 780 MB; MP3 v2 20,6 s e pico 1096 MB; WAV v3 1,7 s e 218 MB. Esses caminhos não mudaram. Numa primeira tentativa o WAV v1 não chegou a `playing` em 15 s (script encerrou); duas repetições passaram; causa Unknown / Not yet verified.
- Safari: Unknown / Not yet verified (sem Mac).

### Revisão e correções (2026-12-03)
`feature-reviewer` (somente leitura): nenhum bloqueio; 2 médios e 6 baixos. Corrigidos: sem fallback na web quando o player novo falha (agora a gravação reabre sozinha no mixer de decodificação integral; falha de download não troca de caminho); calibração da web mais fraca que o mixer (agora decodifica tudo, até a conferência do comprimento final, e reabre uma janela no meio, comparando as duas); promessas pendentes ao fechar; downloads não abortados em erro; comentário impreciso sobre o recorte no Android.

Depois das correções, na web: 5 medições de 60 s, abertura **4,11 / 2,02 / 3,09 / 1,97 / 3,06 s**, pico na abertura **319 / 313 / 381 / 335 / 324 MB**, tocando 325–361 MB (PASS); sincronismo no Chromium 151 com diferença 0; Chrome 158 4,5 s e 272 MB, Edge 158 3,9 s e 322 MB; com o worker de decodificação bloqueado, a gravação abriu pelo mixer antigo e tocou, sem alerta (47,6 s).

Segunda passada do `feature-reviewer` só nos trechos corrigidos: nenhum bloqueio. Observações não bloqueantes: sem teste de tela para a reabertura automática (conferida no navegador); a troca de caminho é silenciosa e volta ao início da música; qualquer falha do player, mesmo passageira, mantém a gravação no mixer antigo até a tela ser remontada.

### Testes (2026-12-03)
- Web: `tsc` limpo; vitest 88 arquivos, 1823/1823 PASS; Playwright `m22c` 1/1 PASS (asserção de início comum adaptada: um nó de worklet com 8 faixas, nenhum `AudioBufferSourceNode`). O `m22c` não roda no CI.
- Flutter: suíte completa em 6 lotes, 2338 testes PASS. JVM `testVocalDebugUnitTest --tests '*ministryaudio*'`: BUILD SUCCESSFUL.
- Backend: `src/` sem alteração; suíte NOT_EXECUTED.
- Escuta e CI: registrados abaixo.

### Commit, CI e queda para o player antigo (2026-12-03)
- Commit `7d7933a` enviado (push normal). Backend CI, Web CI e CI de staging com APK: PASS. No CI de staging a primeira tentativa falhou no build do APK porque o Gradle não baixou `kotlin-stdlib`; a reexecução do job passou.
- Na queda para o player antigo, a web agora mostra um aviso discreto e retoma a posição, o estado (tocando ou pausado) e a mixagem. Conferido no Chromium: worker derrubado em 2:05 tocando; retomou em 2:05,2 tocando depois de 45 s. `tsc` limpo, vitest 1827/1827, `m22c` 1/1; `feature-reviewer` sem bloqueios (dois apontamentos baixos corrigidos depois: aviso anunciado a leitores de tela e posição mantida se o play falhar). Commit `953d663`.
- `tsc` completo do backend: 35 erros em 7 arquivos de teste, anteriores a esta tarefa; o Backend CI não os detecta (`npm run build` exclui testes e o Vitest não confere tipos). Não corrigidos.

### Material real (export do Moises, 2026-12-03)
Quatro músicas, 8 ou 9 faixas MP3 320 kb/s, 48 kHz estéreo, 2:40 a 5:42, publicadas pelo formulário da web no cenário local (o áudio não entra no repositório). Commit `953d663` (aviso e retomada) enviado; Web CI PASS.
- Tablet (APK de sessão manual, 1 medição por música): em cache 4,7 s (Redenção), 3,3 s (Quão grande), 5,0 s (Coração, 5011 ms) e 2,1 s (Antífona); com download 5,5–12,5 s. As quatro tocam.
- Web (Chromium): as quatro abrem em 0,9–2,6 s sem cair no player antigo; Redenção, 5 medições: 2,6 / 2,0 / 2,0 / 3,2 / 1,9 s e pico 404–434 MB (tocando 430–453 MB).
- O script do cenário local passou a atender o login por senha pelo emulador de Auth.
- Escuta do responsável (2026-12-03): aprovada — "Ficou ótimo". Aparelhos e passos do roteiro cobertos não foram detalhados.

## Limitações conhecidas
- Web: sem vigia de decodificador parado durante a reprodução (o Android tem 20 s); downloads paralelos podem gastar mais de uma renovação da autorização numa mesma expiração; calibração só em mono.
- Android: no fallback de decodificação integral de faixas importadas não há conferência quadro a quadro; em arquivos gravados pelo programa LAME a plataforma não recorta o atraso, então no fallback essas faixas ficam alguns ms atrás de faixas Lavf/Lavc. No caminho incremental o atraso da tag é recortado.

## Melhorias futuras (registradas a pedido do responsável, 2026-12-03; fora desta tarefa)
- **Verificar a integridade só no download**, em vez de a cada abertura, para a abertura em cache cair para perto de 1 s. Precisa definir como detectar e descartar um arquivo alterado ou corrompido no cache.
- **Baixar o repertório do culto com antecedência**, como opção para o usuário, para que no culto as gravações já estejam no aparelho.
