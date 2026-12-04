# Vínculo entre gravação (multitrack) e música/versão

**Status:** proposta, aguardando aprovação. Nada foi implementado.
**Data:** 2026-12-04

## Problema
O redesign da tela de música prevê "Ensaiar com multitrack" na própria tela (`docs/design/mockups/Cifra.dc.html` e `WebMixer.dc.html`). Hoje a gravação tem só título, artista e versão em texto livre (`ministry-audio.schema.ts`), sem referência a música. Não há como saber quais faixas pertencem à música aberta. A biblioteca também segue desligada em produção.

## Modelo
- `AudioRecording` ganha `songId?` e `versionId?`. `versionId` só existe junto de `songId`; sem ele, o vínculo vale para todas as versões da música.
- Sem migração: gravações antigas ficam sem vínculo e continuam listadas e tocáveis pela Biblioteca.
- O vínculo não entra no manifesto, que é imutável e conferido por hash.
- Arquivar a gravação mantém os campos, mas ela deixa de aparecer na música. Excluir música ou versão não apaga gravação: o vínculo órfão é ignorado na leitura.

## Quem pode vincular
- Criar, alterar e remover: administrador do ministério (`repository.authorize(scope, true)`, a mesma regra da publicação).
- Ler: qualquer membro do ministério.
- O backend confere, na mesma transação, que a música (e a versão) existe no `ministryId` da rota. Música de outro ministério responde 404. Músicas antigas sem `versions` usam a versão sintética `<songId>_v1`: a conferência deve reaproveitar a resolução canônica de `smart_chord_version.ts`. `ministryId` e autor nunca vêm do corpo.

## Contrato HTTP
O parser do Android recusa chave desconhecida (`_exactKeys` em `ministry_audio_models.dart`). Por isso **o resumo atual da gravação não muda**.

| Operação | Rota (sob `/api/v1/ministries/:ministryId/audio-library`) | Observação |
|---|---|---|
| Faixas da música | `GET /?songId=…&versionId=…` | Mesma resposta de hoje (`items`, `nextCursor`), só publicadas. `songId` não combina com `q`; `limit` e `cursor` funcionam como na listagem. |
| Ler vínculo (admin) | `GET /:id/link` | `{ songId, versionId }`, com `null` quando não há. |
| Vincular ou trocar | `PUT /:id/link` `{ songId, versionId? }` | Só gravação publicada. Repetir é idempotente. |
| Desvincular | `DELETE /:id/link` | Idempotente. |
| Importar já vinculado | `POST /uploads` (schema v3) com `songId?`, `versionId?` | Entra no `requestHash`; requisições sem os campos mantêm o hash atual. |

Consulta: `where('songId','==',songId)` em páginas ordenadas pelo id do documento, com filtro de status e versão em memória, orçamento de leitura e cursor de continuação, como a listagem atual faz. Um limite fixo antes do filtro poderia esconder uma gravação publicada atrás de várias arquivadas. Ordenar por id usa o índice automático de campo único, sem índice composto novo (confirmar no emulador).

## Impacto
- **Backend:** `ministry-audio.schema.ts` (query, corpo do vínculo, v3), `repository.ts` (leitura por música, validação na transação), `service.ts`, `controller.ts`, `routes.ts`.
- **Web:** `api.ts` e o contrato de áudio; importação iniciada pela música envia o vínculo; Biblioteca ganha "Vincular a uma música" para admin; a tela de música mostra "Ensaiar com multitrack" só quando a consulta devolve faixas.
- **Android:** repository de áudio (filtro) e `song_detail_view.dart`. A importação continua só na web; o vínculo pelo Android fica para depois.
- **Flags:** a biblioteca segue desligada em produção. Com a flag desligada, a tela de música não consulta nem mostra nada.

## Folha de ensaio (tarefa seguinte, depois do vínculo)
- Um único controller de reprodução, pertencente à tela de música, usado pela folha escura, pela barra mínima, pelo mixer de "Tela cheia" e pelo layout de desktop (faixas à esquerda, cifra ao lado). Fechar a folha ou abrir a tela cheia não interrompe o som.
- Descarte ao sair da música ou trocar de ministério ou usuário; respostas obsoletas são ignoradas.
- O motor de áudio não muda. Hoje o mixer é dono do próprio ciclo de vida, então passar a posse para a tela é o ponto de maior risco e precisa de prova no tablet (memória e interrupções de áudio).

## Testes previstos
- Backend (emulador): membro não vincula (403); música de outro ministério (404); versão de outra música (404); gravação não publicada ou arquivada; idempotência; consulta não vaza outro ministério; publicada encontrada atrás de mais de 30 arquivadas; música antiga sem `versions`; reserva v3 sem os campos mantém o hash.
- Web e Android: o botão só aparece com faixas; troca de música ou ministério descarta resposta antiga; a reprodução continua ao abrir e fechar a folha e a tela cheia.

## Liberação
1. Backend primeiro: o backend atual rejeita parâmetros e campos novos (schemas estritos).
2. Web e Android depois, ainda com a flag desligada em produção.
3. Homologação em staging com um multitrack real e conferência no tablet.
4. Ligar a biblioteca em produção é decisão separada.

## Decisões em aberto
- Uma música ou versão pode ter mais de um multitrack publicado? Sugestão: sim, com escolha por título quando houver mais de um.
- A versão sem multitrack próprio deve herdar o vínculo geral da música? Sugestão: sim.
