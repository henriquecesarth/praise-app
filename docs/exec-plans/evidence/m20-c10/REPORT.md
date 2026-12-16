# M20-C10 — validação local

2026-11-03. Branch `feat/m20-phase-2a-android-share`, HEAD `452a2558e9fbb16e509a99a682c368e329821d15`. WIP C9B e guarda Preview preservadas. Sem git push, merge, commit, deployment, alterações de ambiente/credenciais, Firebase ou WAF.

## Implementação

Modal Web: cabeçalho título/fechar independente, controles agrupados com wrap, ação de download acessível, rolagem própria da folha A4, foco inicial/restauração, Escape e ciclo de Tab. Overlay acima da navegação móvel (achado na inspeção visual e corrigido).

Leitura Web/mobile: espaçamento pessoal de blocos 0–24px, passo2, default8, reset. Mantém folgas necessárias para acordes absolutos nas quebras automáticas; não altera parser/conteúdo/ancoragem. Linhas vazias preservadas. Leitor de repertório Web usa preferência; mobile encaminha ao mesmo SmartChordReaderScreen.

Preferência: `chord_line_spacing_px` no endpoint pessoal existente, default8 para clientes/dados antigos; PATCH parcial estrito aceita inteiro par0..24. Atualização atômica por campo preserva fonte e outras preferências, ownership da sessão. Clientes serializam gravações e invalidam respostas de sessões antigas. Mobile captura contexto antes de esperar fila; resposta inválida é rejeitada.

PDF: motor e layout do documento preservados; espaçamento novo é exclusivamente de leitura.

## Evidências executadas

- Backend: auth.feature + user-preferences, 38 testes PASS; build PASS. Cobertura limites/paridade, parcial, isolamento, concorrência fonte/espaçamento.
- Web: 119 testes em API/Workspace/SongDetail/Preview PASS. Após ajuste final de z-index, 113 testes nos três arquivos afetados PASS; build Web final PASS.
- Playwright `smart-chord-c10.spec.ts`, projeto390x844-dark, 5 testes PASS: viewport efetivo360/390/768/1024/1366, zoom100/125%, título longo, slider0/24, Arial/monospace, reabertura após persistência simulada, ausência de overflow do diálogo, botão visível, overlay cobre navegação. Capturas `modal-*.png` inspecionadas.
- PDF real: `smart-chord-pdf-validation.spec.ts` com `PDF_EVIDENCE_DIR=../docs/exec-plans/evidence/m20-c10/pdf-regression`, 3 testes PASS/19 PDFs. Estrutura A4: curto1/médio2/longo3 páginas. `pdf-regression/summary.json` registra comparação das imagens JPEG embutidas: todas idênticas às evidências C9B. Os casos médio/longo comparam a baseline anterior preservada; os curtos da baseline foram regenerados por erro de caminho na tentativa inicial, portanto não são baseline histórica independente nesta execução. Tentativa interrompida e destino corrigido. Pasta m20-c4b-pdf intacta.
- Exportação adicional com leitura24px gerou `pdf-regression.pdf` (1 A4), inspecionada visualmente e com gap PDF8px verificado no E2E.
- Mobile final após minimizar formatação e reparar acentuação: suíte completa afetada (reader, ChordLyricLine, AuthUser, AuthRepository) 105 testes PASS, exit0. Analyze em mobile sem erros, cinco infos preexistentes em cifraclub_capture_screen_test (status com ressalva, não clean).
- Revisão independente `/root/review_spacing`: nenhum BLOCKER/HIGH restante; achado LOW de resposta malformada mobile corrigido posteriormente com fail-closed.

API/session nos E2E são fixtures isoladas. Não houve escrita remota ou uso de credenciais reais. Teste físico mobile: NOT_EXECUTED. Sincronização real Web↔mobile: **Unknown / Not yet verified**, depende de futura publicação autorizada do Backend e clientes. Não declarar homologação externa.

Arquivos de produto: backend auth.types/auth.service/UserRepository; mobile AuthUser/AuthRepository/AuthNotifier/providers/SmartChordReaderScreen/ChordLyricLine; web api/types/SmartChordsWorkspace/SongDetail. Testes relacionados alterados/adicionados; ExecPlan e este relatório registram escopo. Arquivos C9B anteriores continuam no working tree e não fazem parte de novas mudanças de configuração nesta tarefa.

Revalidação final: 105 testes Flutter PASS após corrigir três falhas transitórias de strings corrompidas na limpeza de formatação. Analyze completo exit1 por cinco infos preexistentes, sem erros. Diff final mobile reduzido a alterações funcionais. git diff --check PASS.

