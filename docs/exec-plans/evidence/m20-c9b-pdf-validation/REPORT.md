---
tags: [louvaio, m20, pdf, validation]
status: completed
---
# M20-C9B — homologação local do PDF

Data: 2026-11-03. Branch `feat/m20-phase-2a-android-share`, HEAD base `452a2558e9fbb16e509a99a682c368e329821d15`.

## Resultado

PASS nos casos locais examinados. 19 PDFs reais gerados pelo botão do produto em Chrome, com html2pdf.js real. API e sessão isoladas por fixtures/mocks; não é evidência de persistência ou autenticação externa.

| Caso | Fonte/tamanho | PDFs | Páginas por PDF | Resultado |
| --- | --- | --- | --- | --- |
| Canção de Teste, quatro linhas exatas solicitadas, C | Seis fontes, 16px | 6 | 1 A4 | PASS |
| Mesma cifra, C → D | Arial, 16px | 1 | 1 A4 | PASS |
| Médio, primeiras 24 linhas da fixture C4B | Seis fontes, 16px | 6 | 2 A4 | PASS |
| Longo, fixture C4B completa, 40 linhas numeradas e tablatura extensa | Seis fontes, 16px | 6 | 3 A4 | PASS |

Fontes: Arial, Times New Roman, Georgia, Verdana, Courier New, monospace. Fixtures média/longa reutilizam o conteúdo sintético existente em `web/e2e/smart-chord-pdf-review.spec.ts`; não representam músicas reais de usuários.

Comparação visual realizada nas 18 montagens de fonte/caso e na montagem transposta: prévia à esquerda, imagens das páginas do PDF à direita. Letras e acordes completos, sem sublinhados indevidos, sobreposições ou cortes observados. As linhas numeradas 1–40 e o final permanecem presentes; quebras entre 14/15 e 35/36 no caso longo; nenhuma página vazia. Os acordes transpostos são D, A, Bm, G, D, A, G, A, D, com letras preservadas. Há diferenças esperadas de suavização de raster entre captura Chrome e JPEG do PDF, mais visíveis em Courier New.

## Causa e correção

Sublinhados eram explicitamente aplicados pelo CSS e pelo estilo inline das letras com acorde em `#printable-sheet-pdf`; remoção anterior preservada. A renderização por caractere e a ancoragem absoluta dos acordes foram preservadas.

Defeito adicional encontrado: o ajuste de tablaturas largas ocorria somente em `generatePDF`, fazendo a prévia cortar a linha enquanto o PDF a reduzia. O mesmo cálculo foi aplicado à prévia do modal, após carregamento das fontes, com cancelamento ao trocar contexto. Nenhuma alteração em importação, transposição, persistência, autenticação ou Backend.

Tablatura de estresse é muito longa: o ajuste reduz sua fonte para caber integralmente, inclusive o final `19p17--|`. Legibilidade reduzida dessa fixture é consequência do ajuste existente; agora prévia e PDF mostram o mesmo tamanho.

## Evidências e reprodução

Diretório: `docs/exec-plans/evidence/m20-c9b-pdf-validation/`.

- `manifest.json`: lista de PDFs e contagem de páginas.
- `*.pdf`: downloads reais; `*.structure.json`: estrutura A4 e imagens extraídas.
- `*-page-N.jpg`: raster das páginas efetivamente embutido no PDF (extraído pelo script existente).
- `*-preview.png`: captura da folha no navegador. Para capturar folhas completas, o teste remove temporariamente o clipping dos ancestrais do modal e o restaura antes do download.
- `*-comparison.png`: montagens comparativas; cinza é fundo da montagem, não página do PDF.
- `*-dom.json`: texto, acordes, coordenadas e decoração computada.

Comandos, da raiz salvo indicação:

- `npm --prefix web run build`: PASS após correção final; avisos de chunks/importações dinâmicas, sem falha.
- `npm --prefix web test -- src/utils/smart_chord.test.ts`: PASS, 49 testes após correção final.
- Em `web`: `npx playwright test e2e/smart-chord-pdf-validation.spec.ts --project=390x844-dark`: PASS, 3 testes, 19 downloads, após correção final. Viewport de inspeção configurado pelo teste em 1280×960.
- `node web/scripts/review-smart-chord-pdf.mjs <PDF>`: executado para os 19 arquivos.
- Em `web`: `node scripts/c9b-contact.mjs`: gera montagens e manifesto.
- `git diff --check`: PASS; avisos LF/CRLF.

Artefatos anteriores em `m20-c4b-pdf` e pasta de migração não foram escritos nesta execução. Working tree prévio preservado. Sem commit, push, merge ou deployment. Pronto para autorização de deployment exclusivamente na Web Preview.
