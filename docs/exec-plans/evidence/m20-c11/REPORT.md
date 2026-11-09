# M20-C11 — Fidelidade da pré-visualização e ajustes do PDF

Data: 2026-11-03  
Branch: `feat/m20-phase-2a-android-share`  
HEAD: `452a2558e9fbb16e509a99a682c368e329821d15`

## 1. Diagnóstico (Root Cause)

1. **Espaçamento entre linhas ausente no PDF (`PDF_LINE_SPACING`)**:
   - Na visualização de leitura Web (`[data-testid="reading-lines"]`), o espaçamento entre blocos utilizava `gap: ${chordLineSpacingPx}px`, porém na folha de exportação PDF (`#printable-sheet-pdf`) o container de linhas estava fixado em `gap: '8px'`.
2. **Margens A4 duplicadas (`PDF_MARGINS`)**:
   - O `html2pdf.js` já aplicava `margin: 10` (`10mm` nos 4 lados do papel A4 `210 × 297mm`, resultando na área útil de `190 × 277mm`), mas `#printable-sheet-pdf` aplicava simultaneamente `padding: '24px 30px'`, somando ~6,35mm no topo/base e ~7,94mm nas laterais (distância real de ~16–18mm até as bordas).
3. **Pré-visualização sem contagem real de páginas e sem paginação fiel (`REAL_PAGE_COUNT` & `PREVIEW_DOWNLOAD_PARITY`)**:
   - O modal exibia apenas o DOM contínuo sem executar o pipeline de paginação do `html2pdf.js`/`jsPDF` em memória, não informava a quantidade real de páginas (`internal.getNumberOfPages()`) e gerava um novo documento do zero apenas no clique em "Baixar PDF".

## 2. Alterações Implementadas

- **Espaçamento unificado (`0..24px`, passo `2`, padrão `8px`)**:
  - Aplicado `gap: ${chordLineSpacingPx}px` no container `[data-testid="pdf-sheet-lines"]` de `#printable-sheet-pdf` e compensação de margem nos espaçadores de quebra de página injetados pelo `html2pdf` (`margin-bottom: -${chordLineSpacingPx}px`), além de controle direto de espaçamento também no cabeçalho do modal sincronizado com a mesma preferência `chordLineSpacingPx`.
- **Margens A4 exatas de 10mm (1 cm)**:
  - Removido o `padding: '24px 30px'` duplicado de `#printable-sheet-pdf` (`padding: 0`, `margin: 0`, `width: '190mm'`, `boxSizing: 'border-box'`), preservando `margin: 10` (`10mm` nos 4 lados) no `html2pdf`/`jsPDF` sobre A4 (`210 × 297mm`, área útil `190 × 277mm`) e `paddingTop: ${printFontSize + 4}px` com `line-height: 1.1` nos acordes posicionados acima da letra.
- **Pré-visualização fiel em memória e paridade com o download**:
  - `buildPdfPreview` gera o PDF em memória via `html2pdf().set(opt).from(element).toCanvas().toPdf()`, obtém a contagem real de páginas via `pdf.internal.getNumberOfPages()`, extrai as páginas paginadas (`210 × 297mm` com margens de `10mm` e rótulos `"Página X de Y"`) e exibe o indicador `"PDF • N página(s)"` (e `"Preparando PDF..."` durante o carregamento).
  - O `Blob` gerado na pré-visualização é armazenado em `pdfBlobRef` (com invalidação por assinatura, fila serializada contra condições de corrida e `URL.revokeObjectURL` ao atualizar/fechar) e reutilizado diretamente pelo botão **Baixar PDF**.

## 3. Evidências Executadas (`docs/exec-plans/evidence/m20-c11/`)

- `summary.json`: métricas completas verificadas de:
  - **Espaçamento (`0`, `8`, `16`, `24px`)** em cifra média (`medium-spacing-0px.pdf`, `medium-spacing-8px.pdf`, `medium-spacing-16px.pdf`, `medium-spacing-24px.pdf`), comprovando variação real de altura (`1344.56px` → `1672.56px` → `2000.56px` → `2328.56px`) e mudança de paginação (`2` páginas em 0/8/16px e `3` páginas em 24px).
  - **Margens físicas A4 de 10mm**: MediaBox `[0, 0, 595.28, 841.89]` (`210 × 297mm`) e matriz `cm` com `leftMarginMm = 10`, `rightMarginMm = 10`, `topMarginMm = 10`, `bottomMarginMm = 10`, `widthMm = 190`, `heightMm = 277`.
  - **Seis fontes (`Arial`, `Times New Roman`, `Georgia`, `Verdana`, `Courier New`, `monospace`)**: `short-font-*.pdf` e `short-font-*-modal.png`, `overlapCount = 0`, `underlinesNone = true`, tablaturas em `monospace`.
  - **Transposição (`C` → `D`, +2 semitons)**: `short-transposed-D.pdf` com acordes `['D', 'A/C#', 'Bm7', 'G9', 'D', 'A']`.
  - **Multipágina longa (4 páginas)**: `long-multipage.pdf` e `long-multipage-modal.png`, paridade binária exata entre as imagens da prévia e os streams JPEG embutidos no PDF baixado, sem páginas em branco.
  - **Responsividade**: testada em larguras `360`, `390`, `768`, `1024` e `1366px` sem overflow horizontal.
