# Áudio da Biblioteca Ministerial viável para o piloto

Base: `41ab5d4` (igual ao remoto, conferido em 2026-11-30).

## Escopo
1. Falha do primeiro download no tablet e retomada sem baixar de novo as faixas completas.
2. MP3 com música real: tamanho, escuta e sincronismo no tablet; se aprovado, só propor como padrão.
3. 600 s de ponta a ponta com selagem no R2 de desenvolvimento; apagar as faixas de teste.

Fora: modelo de separação, qualidade do violão, iOS. Pedir antes: commit, push, deploy.
Não incluir `mobile/integration_test/m22_e1_ministry_audio_test.dart`.

## Falha do primeiro download
- Causa no código (confirmada por leitura e teste): um erro no corpo da resposta (queda ou timeout de 60 s do Dio) não era convertido em `AppFailure`; o controlador o rotulava como `AUDIO_NATIVE_INTERNAL`. O `finally` apagava o staging, e a nova tentativa baixava tudo (766 MB transferidos para 455 MB).
- O que derrubou a conexão naquele dia: **Unknown / Not yet verified**.
- Correção: erro de transporte vira `NETWORK_ERROR`; até 2 novas tentativas automáticas por faixa (2 s e 8 s); faixas completas ficam em `partial/<recordingId>/` e são reaproveitadas depois de conferir tamanho e SHA-256. Um único conjunto parcial por usuário e ministério. A faixa interrompida recomeça do zero (sem HTTP Range).

## Repetição da abertura (2026-12-01, depois do teste no tablet)
A autorização de reprodução (abertura, download direto, revalidação após o preparo do MP3 e renovação) é repetida até 2 vezes (2 s e 8 s) em erro de rede ou timeout, 429 e 5xx. 401, 403, 404 e resposta inválida falham de imediato. Isso não corrige a causa dos 503. **Não testado no tablet.**

## Etapas
- [x] Correção do download, repetição da abertura e testes (`ministry_audio`: 298 PASS; `flutter analyze` da área sem problemas).
- [x] `feature-reviewer`: PASS, sem bloqueios (nova revisão após a repetição da abertura).
- [x] Tablet: 3 aberturas seguidas sem intervenção, já com a repetição.
- [x] MP3: tamanho e fidelidade numérica.
- [x] MP3: escuta e sincronismo no tablet (aprovado).
- [x] Download com queda de rede no tablet (retomada comprovada; 503 intermitentes em aberto).
- [x] Selagem de faixas de 600 s no R2 de desenvolvimento e limpeza do bucket.
- [x] Duração: ~8 min aceitos pelo responsável como suficientes.

## Execução real (2026-12-01)
"É Ele (Ao Vivo)", 495,9 s, tela real da web (Chrome headless), emuladores locais, R2 de desenvolvimento, computador de 8 GB.

| Item | Resultado |
|---|---|
| Separação | PASS, ~61 min; pico de memória privada do navegador 2,41 GiB |
| Compressão MP3 pela tela | PASS, 143 s; pico 1,83 GiB |
| Tamanho das 6 faixas | WAV 524,8 MB; MP3 95,2 MB (-81,9%). Em 600 s: WAV 635 MB; MP3 ~115 MB (calculado) |
| Fidelidade (decodificador do ffmpeg, não o do Android) | mesma contagem de frames e atraso 0 nas 6 faixas; SNR do mix 40,8 dB; por faixa 34,1 (bateria) a 65,3 dB (baixo) |
| Publicação WAV pela tela | PASS em 305 s, com **3 retomadas manuais** por 503 na selagem |
| Selagem WAV 495,9 s (87,5 MB) | sucessos 16,0 a 31,3 s |
| Selagem MP3 (15,9 MB) | 4,0 a 5,4 s; publicação em 43 s |
| Conjunto de 600 s (6 × 105,8 MB) | PASS na 2ª execução: selagem 19,5 a 30,2 s (limite 38 s), publicação 216 s, download com SHA-256 6/6. Na 1ª, 4 respostas 503 seguidas em ~12 s na voz (causa **Unknown / Not yet verified**) |
| Limpeza do bucket | PASS: 192 chaves conferidas, 37 existiam, nenhuma restou |

Limites: o conjunto de 600 s é a gravação real estendida repetindo o início, **não** uma gravação de 10 minutos, e não passou pela separação nem pelo tablet. Houve instabilidade de rede (2 timeouts `ECONNRESET` contra o R2 no log e uma queda no download). Produção não validada.

## Tablet (2026-12-01)
Lenovo TB-J616F, app real (flavor `vocal`, debug), emuladores locais por `adb reverse`, stems direto do R2 de desenvolvimento. A internet do tablet vem do computador (gnirehtet); a queda foi simulada pausando esse processo.

| Abertura com cache vazio | Queda | Resultado |
|---|---|---|
| 1 (WAV) | nenhuma | **FAIL**: 503 na autorização de reprodução, duas vezes; nada baixado |
| 2 (WAV) | 70 s | PASS: continuou sozinha; só as faixas interrompidas recomeçaram (591 MB transferidos) |
| 3 (WAV) | 150 s | PASS: `NETWORK_ERROR`; a nova tentativa baixou só as 4 faixas que faltavam |
| 4 (MP3) | nenhuma | PASS: 95,2 MB, pronta em 45,7 s |

- Aberturas 2 e 4 também precisaram de nova tentativa por 503. No log do servidor: timeouts de `HeadObject` contra o R2. Causa de rede ou outra: **Unknown / Not yet verified**. Naquele momento o app não repetia sozinho a autorização inicial.
- Sessão manual (MP3 já baixado): a primeira abertura terminou em erro após ~25 s; a segunda ficou pronta em ~25 s. Reprodução e pausas sem erro.
- Critério "3 downloads estáveis seguidos": retomada comprovada; **não cumprido sem intervenção**, por causa dos 503.

## Tablet, segunda rodada (2026-12-01, com a repetição da abertura e o M1)
Mesmo aparelho e montagem; uma chamada de abertura por tentativa, sem repetição feita pelo roteiro.

| Abertura com cache vazio (WAV, 524,8 MB) | Queda | Resultado |
|---|---|---|
| 1 | nenhuma | PASS: 345 s; 8 requisições (bateria e guitarra recomeçaram sozinhas; motivo **Unknown / Not yet verified**) |
| 2 | 70 s | PASS: 261 s; só o baixo recomeçou |
| 3 | nenhuma | PASS: 174 s; 6 requisições, sem bytes repetidos |

M1 no aparelho: fechar no meio do download encerrou a abertura em 118 ms; a gravação MP3 seguinte começou a transferir em 819 ms e ficou pronta em 72 s. Reprodução PASS nas três aberturas WAV. Limpeza do bucket PASS (96 chaves conferidas, 24 existiam, nenhuma restou). O critério de 3 downloads seguidos sem intervenção está **cumprido** nesta rodada. Se houve 503 absorvido pela repetição da autorização durante estas aberturas: **Unknown / Not yet verified**.

## Duração
O responsável não terá gravação de 10 minutos e aceitou os ~8 minutos testados como suficientes (2026-12-01). 600 s de ponta a ponta: NOT_EXECUTED.

## MP3: aprovado
Escuta no computador (WAV e MP3 "bem parecidos") e no tablet aprovadas pelo responsável, que pretende usar somente MP3. Ainda **não** é o padrão no código.

Tornar o MP3 o padrão exige: abrir o codec no backend (`serverByteValidation`), ligar a publicação MP3 na tela (hoje nenhuma tela passa `onPrepareExperimentalMp3`), ligar `VITE_EXPERIMENTAL_MP3_COMPRESSION` e os defines do Android, decidir a reprodução incremental conforme o tempo de abertura medido e concluir a revisão da licença LGPL do codificador.

## Resíduos da revisão (não bloqueiam)
- Faixas parciais ficam fora da cota e só são removidas por um download posterior no mesmo usuário e ministério.
- A parcial de outra gravação é descartada antes de se saber se o novo download é viável.
- M1 (MEDIUM), **corrigido** em 2026-12-01: fechar a tela, abrir outra gravação, trocar de contexto com sessão aberta ou descartar o controlador cancela a abertura anterior, inclusive a autorização em voo e um download em andamento (faixas completas ficam; a faixa em andamento recomeça). `ministry_audio`: 303 PASS, análise sem problemas, `feature-reviewer` PASS.
- Resíduos LOW do M1: troca de contexto durante o preparo do cache sem sessão não cancela o token (falha fechada; até 8 s de espera); cancelar logo após a promoção deixa a gravação com último acesso 0 (primeira a sair do cache); outro download descarta parciais abandonadas. Sem testes: nada promovido após cancelar, reabrir a mesma gravação, segundo plano durante o download, descarte do controlador no meio da abertura.
- Próximo ao tema e anterior à mudança: a checagem de contexto volta a `idle` mesmo se o fechamento falhar.
- Sem conexão, o aviso agora demora ao menos 10 s, sem indicar que está tentando de novo.
- Certificado inválido e resposta malformada também contam como `NETWORK_ERROR` e são repetidos; 429 ignora `Retry-After`.
- Sem testes: troca de contexto durante a espera no cache, fechamento no controlador durante a espera e classificação passando pelo `mapDioException` real.
- Algumas asserções antigas ainda olham `staging/`, que o download não grava mais.
- O texto de erro de espaço ou cota continua genérico.

## Decisões do responsável (2026-11-30)
- Áudio do teste longo: "É Ele (Ao Vivo) • DROPS.mp3", que tem **495,9 s**, não 600 s. O limite de 600 s não fica validado de ponta a ponta com esse arquivo.
- Tablet: não testar no Wi-Fi por agora.

## Notas
- `backend/scripts/m22-e2-r2-cleanup.ts` (não rastreado) só apaga chaves `.wav`; precisa cobrir `.mp3` antes de publicar MP3 no bucket.
- MP3 não é publicável pelo código atual (`serverByteValidation: false`); a avaliação abre o codec só em memória, em um servidor de homologação, sem alterar `audio-codec.ts`.
