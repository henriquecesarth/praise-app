# MP3 como único formato de publicação da Biblioteca Ministerial

> **Arquivado em 2026-12-02: tarefa cancelada pelo responsável.** A conversão para MP3 no navegador foi abandonada; a biblioteca passa a aceitar só multitracks importadas, publicadas como foram enviadas (`docs/exec-plans/active/2026-12-02-audio-multitrack-importada.md`). O que já estava commitado fica. O atendimento da LGPL do LAME continua implementado, e o código dele só aparece com a separação ligada por flag; a remoção da separação e do LAME é tarefa futura. As alterações locais revertidas estavam no patch `2026-12-01-mp3-unico-cancelado.patch` (removido da árvore; fica no histórico do git até cbab48f).

Estado: **passos 2 a 5 não implementados**; do passo 1, o atendimento técnico da LGPL na web foi implementado em 2026-12-01. Aberto no mesmo dia a pedido do responsável, que aprovou o MP3 na escuta (computador e tablet).

## Objetivo
Publicar somente MP3 CBR 256 (LAME 3.100 no navegador). Gravações já publicadas em WAV continuam tocando.

Base medida ("É Ele", 495,9 s): 524,8 MB em WAV contra 95,2 MB em MP3; selagem no R2 de desenvolvimento 4 a 5 s por faixa contra 16 a 31 s.

## Passo 1 — Licença (bloqueia todos os outros lançamentos)

Fontes lidas em 2026-12-01 no commit do fork usado (`arseneyr/lame@98db548`): cabeçalho de `libmp3lame/lame.c` ("GNU Library General Public License ... either version 2 of the License, or (at your option) any later version"), `COPYING` (LGPL 2.0) e `LICENSE`; texto da LGPL 2.1 em gnu.org. Leitura feita por subagente de busca na web; **isto não é parecer jurídico**.

### Android
**Nada**, no estado atual: o APK não leva código do LAME (nenhuma referência em `mobile/`; a decodificação usa `MediaCodec`, da plataforma). A LGPL só passa a valer no Android se o app passar a distribuir o LAME. Ação: verificar no CI que o APK não contém o `mp3.wasm`.

Patentes do formato MP3 não são assunto da LGPL e não foram analisadas: **Unknown / Not yet verified**.

### Web
O navegador recebe o LAME compilado (`assets/mp3-<hash>.wasm`). Tratar isso como distribuição. A situação antes da implementação era a da coluna abaixo; o que foi feito está em "Implementado".

| # | Exigência | Base | Antes |
|---|---|---|---|
| 1 | Aviso destacado de que o produto usa o LAME e que ele é coberto pela LGPL | §6 | Falta no produto |
| 2 | Entregar uma cópia do texto da LGPL | §1, §6 | Falta |
| 3 | Como o app mostra avisos de direitos autorais (tela "Licenças de terceiros"), incluir os do LAME (1999–2017, Mark Taylor, Takehiro Tominaga, Robert Hegemann, Gabriel Bouvigne, Alexander Leidinger) e apontar para a cópia da licença | §6 | A tela só cita o chords-db |
| 4 | Os termos do LouvAIO precisam **permitir** modificar a obra para uso próprio do cliente e fazer engenharia reversa para depurar essas modificações | §6 | Não encontrei termos de uso na web; os futuros não podem proibir |
| 5 | Disponibilizar o código-fonte completo da versão exata do LAME distribuída, no mesmo lugar de onde o binário é baixado (ou oferta escrita válida por 3 anos) | §4, §6 | Falta; há só links para repositórios de terceiros |
| 6 | Identificar a modificação do fork (2 linhas em `util.c`, com data) | §2 | Se o fork já traz o aviso: **Unknown / Not yet verified** |
| 7 | Permitir trocar o LAME. Pela 2.0: fornecer o código/objeto da parte que usa a biblioteca, para o usuário religar. Pela 2.1 (opção "any later version"): alternativamente, um mecanismo de biblioteca compartilhada em que uma versão modificada e compatível funcione | §6 a (2.0), §6 b (2.1) | **Não atendido**: o Worker recusa qualquer binário que não bata com o SHA-256 fixado; `VITE_LAME_WASM_URL` só serve para quem tem o código do app |

Além da LGPL:
- O `LICENSE` do LAME pede crédito com link para o site do projeto (`www.mp3dev.org`).
- O wrapper `wasm-media-encoders` é MIT: o aviso dele precisa ir junto.
- O pacote também embute um codificador Ogg que não usamos; a licença dele não foi levantada: **Unknown / Not yet verified**. Remover as cópias em base64 resolve esse ponto e deixa uma só cópia do LAME.

### Implementado em 2026-12-01 (decisão do responsável; sem parecer jurídico)
- Exigências 1 e 3: aviso e créditos em `/licencas` e aviso com link ao lado da compressão; aviso MIT do wrapper junto.
- Exigências 2, 5 e 6: `web/public/third-party/lame/` com o texto da LGPL 2.0, o fonte do commit exato, os arquivos de compilação e `MODIFICACOES.txt`.
- Exigência 7: "Opção avançada" aceita um `mp3.wasm` do usuário (até 5 MB), com aviso; vale só naquela tela e é descartado com as faixas. O binário padrão continua fixado por tamanho e SHA-256.
- Codificador Ogg: libvorbis e libogg são BSD-3-Clause (Xiph, API de licença do GitHub). Ele e a segunda cópia do LAME, ambos em base64 no pacote npm, são removidos do build (`web/src/config/strip-embedded-encoders.ts`); o build falha se alguma cópia chegar a um arquivo emitido.
- `THIRD_PARTY_NOTICES/lame-wasm.md` atualizado.

### Falta, antes do lançamento pago
- **Termos de uso**: não existem. São exigidos pela LGPL (§6: permitir modificar para uso próprio e fazer engenharia reversa para depurar) e pelo próprio lançamento.
- **Revisão jurídica**, que o responsável decidiu fazer antes do lançamento pago (inclusive exigências 4 e 7 e se WASM carregado por JavaScript é "ligação").
- Antes de publicar MP3 codificado no navegador: decidir o tratamento de resultados feitos com codificador do usuário. A verificação atual cobre integridade, duração e alinhamento, não se o áudio é a música.
- Tag/commit exato do wrapper 0.7.0 e recompilação com o mesmo SHA-256: **Unknown / Not yet verified**.

## Passo 2 — App Android (distribuir antes de qualquer publicação MP3)
- Ligar por padrão a leitura de manifestos MP3 (hoje `LOUVAIO_EXPERIMENTAL_MP3_AUDIO`).
- Confirmar como versões antigas do app se comportam diante de uma gravação MP3: **Unknown / Not yet verified**.

### 2a. Investigar a abertura lenta (~25 s com MP3 já baixado)
Hipótese, não medida: sem o modo incremental, o app decodifica as seis faixas para PCM temporário (~525 MB) antes de ficar pronto. O M22-S4.2 mediu `prepare` incremental de ~3 s, com gravações mais curtas.
1. Medir cada trecho da abertura: as duas autorizações de reprodução, SHA-256 do cache, `prepare` nativo e decodificação.
2. Repetir com `LOUVAIO_EXPERIMENTAL_MP3_INCREMENTAL` na mesma gravação de 8 min.
3. Reproduzir o erro visto na primeira abertura da sessão manual (código não registrado).
4. Decidir se o incremental vira padrão (riscos em `docs/architecture/m22s42-android-mp3-incremental.md`: erro tardio de decodificação).

Pronto quando: tempos por trecho registrados em ao menos 5 aberturas por modo e decisão tomada.

### 2b. Investigar o timeout do backend com o R2
Fatos: a autorização de reprodução faz seis `HeadObject` em paralelo, cada um com limite de 8 s (`r2-storage.ts`), e uma única falha devolve 503. Em 2026-12-01 o log local registrou `HeadObject` abortado por esse limite e `ECONNRESET`; também houve falhas em `PutObject` e `GetObject` na selagem. Causa: **Unknown / Not yet verified**.
1. Registrar duração, tentativa e se a conexão foi reaproveitada em cada chamada ao R2.
2. Comparar rajadas com intervalos longos (conexão parada), para testar a hipótese de conexão reaproveitada já morta.
3. Repetir de outra rede e de um deploy de preview, para separar rede local de backend (preview exige autorização).
4. Só então escolher a correção: nova tentativa por chamada no backend, limite diferente, configuração do agente HTTP ou menos chamadas por abertura.

Pronto quando: causa demonstrada ou rede local descartada, com taxa de 503 medida em ao menos 50 aberturas.

#### Medição de 2026-12-01: preview da Vercel (iad1) contra este computador
Sonda sem credenciais, publicada como preview separado (nunca produção) e removida depois, executando URLs pré-assinadas para o mesmo bucket de desenvolvimento; agente HTTPS com keep-alive e limite de 8 s, como no backend. Uma "rajada" são 6 `HEAD` em paralelo, o equivalente a uma autorização de reprodução.

| Fase | Origem | Rajadas com falha | Conexões reaproveitadas | p50 / p95 / máx (ms) |
|---|---|---|---|---|
| 50 rajadas seguidas | preview | 0 de 50 | 294 de 300 | 63 / 368 / 864 |
| 50 rajadas seguidas | computador | **2 de 50** (3 limites de 8 s) | 291 de 300 | 196 / 282 / 630 |
| 2 rajadas com 20 s de intervalo | preview | 0 de 2 | 6 de 12 | 195 / 443 / 443 |
| 2 rajadas com 20 s de intervalo | computador | **1 de 2** (`ECONNRESET` em 1,1 s) | 10 de 12 | 202 / 261 / 261 |
| 5 rajadas após ~95 s parado | preview | 0 de 5 | 0 de 30 | 101 a 167 / máx 963 |
| 5 rajadas após ~95 s parado | computador | 0 de 5 | 21 de 30 | 202 a 254 / máx 557 |
| 5 `GET` de ~16 MB | preview | 0 de 5 | 5 de 5 | 244 / 546 |
| 5 `GET` de ~16 MB | computador | 0 de 5 | 5 de 5 | 1586 / 2211 |

Total de rajadas `HEAD`: preview 0 falhas em 57; computador 3 em 57. Limpeza dos 7 objetos de teste: PASS.

O que isto mostra: as falhas apareceram só a partir da rede deste computador, todas em conexão reaproveitada. O que não mostra: a causa (conexão derrubada no caminho é hipótese), nem a taxa de 503 da rota real em nuvem, porque a biblioteca ministerial só liga em ambiente local com emuladores. A região do preview ser a mesma da produção: **Unknown / Not yet verified**. A correção do backend continua não escolhida.

## Passo 3 — Backend
- Abrir a publicação de MP3 (`serverByteValidation` em `audio-codec.ts`), com o validador de bytes existente.
- Medir a selagem MP3 em preview, com gravação de 8 min.
- Recusar publicações WAV novas só depois que a web publicar MP3 em produção.

## Passo 4 — Web
- **Tocar MP3 na biblioteca**: hoje `MinistryAudioLibraryView` não injeta o decodificador MP3, então a web não reproduz essas gravações.
- Comprimir automaticamente após a separação e publicar o MP3 (hoje nenhuma tela passa `onPrepareExperimentalMp3`).
- Ligar `VITE_EXPERIMENTAL_MP3_COMPRESSION` e ajustar `check-mp3-distribution.mjs`.
- Medido: compressão de 8 min em 143 s, pico de 1,83 GiB num computador de 8 GB.

## Passo 5 — Gravações antigas
Continuam em WAV e tocando; sem migração. Manter testes dos dois caminhos.

## Fora do escopo
Troca do modelo de separação, qualidade do violão, iOS, converter gravações já publicadas.

## Decisões do responsável (2026-12-01)
1. Exigência 7: trocar o binário em tempo de execução, em opção avançada, com aviso.
2. Revisão jurídica antes do lançamento pago.
3. Preview autorizado para o passo 2b (nunca produção).
