# Folha de ensaio com player compartilhado

**Status:** plano aprovado e implementado em 2026-12-04; commit e push autorizados na mesma data. Deploy não autorizado.
**Antes:** [vínculo entre gravação e música](2026-12-04-vinculo-gravacao-musica.md) (commit `f995eb3`).

## Objetivo
Ensaiar com multitrack na própria tela da música: folha escura sobre a cifra, barra mínima, tela cheia e, no desktop web, faixas ao lado da cifra. Um único player; trocar de vista não interrompe o som. Sem mudança de backend, contrato HTTP ou motor de áudio. Biblioteca desligada em produção.

## Decisões
- Sair da música, trocar a música da sequência ou a versão, trocar de ministério ou usuário e sair da conta encerram a reprodução.
- Fora, por falta de dados: "Acorde atual" sincronizado, seção no tempo, forma de onda e "Próxima:" da escala. No Android o som continua parando quando o app vai para segundo plano.
- "Encerrar ensaio" (não está no mockup) libera o player sem sair da música.
- "Tela cheia" ao voltar reabre a folha.

## Como ficou
- **Web:** `audio/ministry-playback.ts` (autorização, renovação limitada e preparação, usada também pela Biblioteca) e `audio/ministry-playback-session.ts` (dono do motor na tela da música, com troca para o player compatível). `components/SongRehearsal.tsx` e `components/rehearsal/`. Diferença do plano: a Biblioteca compartilha a preparação, não a classe de sessão; o painel de mixer dela não mudou.
- **Android:** `SongMultitrackSection` é o dono: abre, mostra folha/barra/tela cheia e fecha ao ser descartada. `MinistryAudioMixerScreen(attached: true)` é a tela cheia. A tela da música agora remove o que estiver aberto sobre ela ao trocar de usuário ou ministério.
- "Ensaiar com multitrack" deixou de navegar para a Biblioteca; as entradas criadas só para isso foram removidas.

## Teste removido
`SongMultitrack.test.tsx` tinha "opens the mixer of the recording chosen on a song screen and names the way back". Ele montava a Biblioteca com as propriedades `openRecording` e `backLabel` e conferia três coisas. As propriedades existiam só para a navegação "música → Biblioteca → voltar à música", que a folha substituiu; foram removidas junto com o efeito que abria o mixer ao montar, e o teste não teria o que montar.

| O que o teste conferia | Onde está coberto agora |
|---|---|
| A gravação escolhida na música é a que abre | `SongMultitrack.test.tsx`: a escolha entrega a gravação certa; `SongRehearsal.test.tsx`: a autorização é pedida para o ministério e a gravação escolhidos (asserção acrescentada antes do commit); e2e `m22c-song-multitrack`: fluxo real na tela da música |
| A autorização é pedida com sinal de cancelamento | `SongRehearsal.test.tsx`, mesma asserção, e o teste que confere o cancelamento ao trocar versão, desmontar ou encerrar |
| Existe um caminho de volta para a música | Não se sai mais da música. A volta é "Minimizar e voltar para a cifra" e "Voltar para a cifra", cobertas por `SongRehearsal.test.tsx` e pelo e2e |

Sem cobertura: o rótulo fixo "Voltar ao ministério" do botão da Biblioteca, que o teste removido não conferia.

## Validação
Ver `docs/development/CURRENT_PROJECT_STATE.md`.
