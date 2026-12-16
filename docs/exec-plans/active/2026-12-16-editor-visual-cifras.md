# Editor visual de cifras e anotações (web e Android)

## Status
S1 (`1defa78`), S2 (`1d67e49`), S3 (`b1644ff`) e S4 (`feaf50f`) commitadas e pushadas, com CI verde; staging recebeu a S3 em 2026-12-16. S5 implementada e em revisão, sem commit.

## Objetivo
Editor visual de cifras: acordes acima da letra alinhados à sílaba, seletor com campo harmônico, mover/remover, colar cifra "acordes em cima, letra embaixo" com prévia, anotações por parte e por linha, mostrar/ocultar na leitura, toque no tablet e teclado na web, desfazer/refazer. Modo Texto continua disponível. Estilo Sereno.

## Invariantes
- Formato salvo inalterado: `[Acorde]` e `{{...}}` no texto. Nenhuma migração, nenhum campo novo na API.
- Acordes validados pelo T2 (`isMusicalChord`); acorde inválido nunca é gravado.
- Smart Chords privados do autor; importação gera prévia sem escrita; persistir e vincular exigem confirmação (regras existentes).
- Paridade web/Dart garantida por fixture comum, não por código comum.

## Decisões (aprovadas em 2026-12-16)
1. Anotação por parte e por linha, formato preservado.
   - Por linha: `{{texto}}` no offset 0 da linha de letra.
   - Por parte: linha própria `{{texto}}` logo abaixo do cabeçalho (`[Refrão]`). **Desvio do pedido literal ("no cabeçalho")**: colocar `{{...}}` na mesma linha quebraria `getSectionLabel`, que exige a linha só com o cabeçalho (usado em SongDetail e nos leitores). Linha própria mantém o cabeçalho reconhecido e é lida como anotação de linha inteira pelo parser atual. Pendente confirmação do responsável.
2. Mostrar/ocultar anotações: preferência local (navegador/aparelho), sem API nem banco.
3. Alinhamento por sílaba: estender `portuguese_syllabifier` do backend para `/import/text` (S4).

## Compartilhado web ↔ Dart
- `shared/fixtures/chord-editing-v1.json`: casos de parse/round-trip, operações, sílabas, snap, anotações de parte e campo harmônico. Web e Dart executam todos os casos; o backend executa os de sílabas (teste de paridade do silabificador). Toda edição só é aceita se o texto salvo reler com exatamente as mesmas marcas; senão a operação devolve nulo (ex.: acorde dentro de `[Refrão]`).
- Reimplementado por plataforma: modelo de edição (`smart_chord_editing.ts` / `.dart`), silabificador cliente, histórico, interface.

## Sessões
- [x] **S1 — Modelo e fixtures (sem UI).** `smart_chord_editing.ts/.dart`, silabificador web e Dart, histórico de desfazer/refazer, campo harmônico, fixture comum, teste de paridade do silabificador no backend. Observação: o `getHarmonicFieldChords` antigo do Dart tem tabela fixa e trata menores pelo mesmo tom maior; a S3 o substitui por `harmonicField`.
- [x] **S2 — Editor visual web.** Pré-existente, fora do escopo: `web/e2e/smart-chord-gate2.spec.ts` falha em 8/8 casos já em `1defa78` (worktree limpo, projeto 430x932-light), em `toHaveCSS('gap','8px')` do `reading-lines` (recebido `0px`). O CI da web não roda e2e. `SmartChordVisualEditor.tsx` + `visual-editor.css`; `SmartChordEditor` ganhou o alternador Visual | Texto (Visual padrão; última escolha em `localStorage` `louvaio_chord_editor_mode`). Seletor com campo harmônico (tríades e sétimas) e campo de digitação validado pelo T2; arrastar (mouse) e ← sílaba / sílaba → (toque e teclado); remover; Delete no acorde; Ctrl+Z / Ctrl+Y; foco volta à sílaba ao fechar o seletor; tema claro e escuro. Anotações `{{...}}` aparecem como etiquetas e são preservadas, mas só se editam na S5. Testes que usam o textarea fixam o modo Texto (`initialMode`, `localStorage`). Limitações conhecidas: cada sílaba é uma parada de Tab (sem roving tabindex; setas ←/→ percorrem a linha); arrastar não funciona em toque (use os botões); conteúdo vazio manda o usuário ao modo Texto.
- [x] **S3 — Editor visual Android** (commit `b1644ff`; Preview de staging e APK no tablet em 2026-12-16). `smart_chord_visual_editor.dart`; `SmartChordFormScreen` ganhou o alternador Visual | Texto (Visual padrão). Arrastar = segurar e arrastar; ← sílaba / sílaba →; remover; desfazer/refazer; alvos ≥ 48 dp (exceto a largura de sílabas curtas, 28 dp, com altura 48 dp). O modo fica só na sessão (`smartChordVisualModeProvider`), sem armazenamento novo. Testes que usam o campo de texto fixam o modo Texto. Limitações: sem auto-rolagem durante o arrasto (use os botões), anotações só se editam na S5, atalhos Ctrl+Z/Y dependem de foco no editor, cifras muito longas não foram medidas quanto a desempenho.
- [x] **S4 — Colar cifra com prévia (web e Android)** (commit `feaf50f`). Backend: `normalizeChordText` agora ancora cada acorde no início da sílaba sob a coluna (`snapToSyllable`, mesmo contrato do fixture compartilhado; sílabas calculadas uma vez por linha, busca binária); acordes além do fim da letra mantêm a coluna. Isto também vale para o import de PDF, que usa o mesmo normalizador. Clientes: botão "Colar cifra" no editor (web `SmartChordPasteDialog`, Android `smart_chord_paste_dialog.dart`) que chama `/import/text` (sem escrita), mostra a prévia com acordes sobre a letra (`chordOverLyric`, igual nos dois) e os avisos, e só aplica ao confirmar; se já há conteúdo o botão diz "Substituir conteúdo". Regra herdada da S1: um acorde na coluna logo após o fim de uma palavra vai para a última sílaba dessa palavra. Limitações: aplicar substitui o conteúdo inteiro (sem mesclar) e zera o histórico do editor visual; o tom detectado só preenche o campo de tom na web, quando está vazio (no Android o tom sempre tem valor padrão, então não é alterado); lyric com palavras só de dígitos/emoji misturadas a texto pode ancorar no fim da linha.
- [x] **S5 — Anotações** (implementada, aguardando revisão e commit). Editor web e Android: botão "＋ nota" por linha (`{{texto}}` no início da linha) e "＋ nota da parte" no cabeçalho (linha própria `{{texto}}` logo abaixo, o cabeçalho continua `[Refrão]`); seletor com 2x, Só voz, Instrumental, Pausa, Ritardando, Sobe ½ tom e texto livre (validado), trocar, remover, desfazer/refazer. Leitor: o web já desenhava anotações (P6), agora na cor de destaque (`--chord-text`), e o Android já usava a cor do acorde; botão Ocultar/Mostrar anotações só aparece quando a cifra tem anotação; a escolha é local (web `localStorage` `louvaio_chord_show_annotations`; Android `SharedPreferences` `louvaio_chord_hide_annotations`), nada vai à API, e vale também para o PDF (no Android a prévia do PDF usa o texto filtrado; no web a impressão usa o mesmo filtro). Limitações: o filtro do Android é só de exibição (`withoutAnnotations`), o texto salvo não muda; o PDF continua preto no web e usa as cores atuais do exportador no Android; anotação inline no meio da linha (fora do offset 0) aparece mas só se edita no modo Texto; sem verificação em aparelho.

## Riscos abertos
- Dois acordes no mesmo offset são válidos no formato; o modelo os preserva e a UI deve exibi-los lado a lado.
- `getSectionLabel` só reconhece uma lista fixa de cabeçalhos; anotação de parte só existe para eles.

## Fluxo
Commit de cada sessão com ok do responsável; push e CI autorizados após cada commit; staging só ao fim da S3. Mudanças de código passam por revisor separado antes do commit.
