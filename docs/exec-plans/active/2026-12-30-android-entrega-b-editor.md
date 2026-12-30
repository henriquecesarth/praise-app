# Android, Entrega B: editor e seletor de acordes

Referência: a web no HEAD (`web/src/components/smart-chords/SmartChordVisualEditor.tsx`, `SmartChordToolbar.tsx`). Não altera a API.

## Escopo

- Barra da tela: "Editando" (ou "Alterações não salvas"), desfazer/refazer, Concluir e ⋯ (modo texto/visual, colar cifra, prévia). Título como cabeçalho e uma linha "Artista · Tom X" que desdobra nos campos.
- Corpo do editor: fonte e posição dos acordes iguais às do leitor (`chordPlacement`: dentro da palavra só o acorde se desloca), progressão inline, ícone de anotação só na linha ativa.
- Seletor: folha modal (fecha ao tocar fora, arrastar para baixo ou voltar), acorde atual com lixeira, abas Acorde/Anotação, campo e botão no topo (acima do teclado), tríades do tom numa linha, "Mais acordes". Sem rodapé.
- Gestos: segurar 300 ms e arrastar move o acorde e destaca a sílaba; deslizar antes disso rola a página; toque abre o seletor do acorde; soltar no lugar seleciona o próprio acorde e nada abre na sílaba de baixo.
- TalkBack: ações "Mover para a sílaba anterior/seguinte" no acorde, com aviso em região ao vivo.
- Rascunho local por conta (`SmartChordDraftStore`, `SharedPreferences`): gravado a cada mudança e ao sair do app, recuperado ao reabrir com opção de descartar, apagado ao salvar ou ao descartar. Voltar do Android mantém a confirmação de descarte.

## Validação

- Testes: `smart_chord_visual_editor_test.dart`, `smart_chord_form_screen_test.dart` (CI: `flutter analyze`, `flutter test`).
- Tablet: APK de staging por `adb install -r`, prints em retrato e paisagem, claro e escuro, e os gestos um de cada vez.
- Fecho: a mesma cifra editada no Android e na web, com os acordes nas mesmas posições.

## Fora do escopo

TalkBack em aparelho (verificação manual dispensada pelo responsável na Entrega A), PDF e leitor (já entregues).
