# Redesenho restante (web e Android)

Aberto em 2026-12-07. Completa o redesenho "Sereno + Estúdio" (`docs/design/direcao-visual.md`) depois de Início, Escalas, Repertório e Exercícios vocais (`c2a1ca2`, `7932f92`).

Concluído em 2026-12-08: 8 lotes enviados (`cb15c5a`), Backend CI, Web CI e Unified Staging CI & APK verdes. Sem deploy.

## Regras
- Só aparência e organização: mesmas ações, permissões e preferências. Item de mockup que não existe no app não é criado; é mostrado ao responsável.
- Tokens existentes (`web/src/styles/tokens.css`, `louvaio-brand.css`, `home-schedules.css`; `mobile/lib/app/theme/app_theme.dart`, `sereno_widgets.dart`). Claro e escuro, celular, tablet e desktop.
- Em todas as telas: cores, cantos e fontes pelos tokens, título em Fraunces, listas sem borda, toque de 44 px, contraste de 4,5:1.
- Cada lote: testes, `feature-reviewer` sem bloqueios, um commit; o responsável confere no tablet antes do push. Capturas fora do repositório; e2e grava fora de `docs/`. Deploy não autorizado.

## Decisões do responsável (2026-12-07)
- Login sem "Esqueci a senha" e sem "Entrar com Google" (não existem).
- Importação só na web (o Android não importa). Resumo calculado dos arquivos, cor por instrumento e arrastar para reordenar; sem "Usará X MB de 5 GB" (não há cota).
- Não criar tela de Preferências nem assinatura no Android.
- Lista abaixo aprovada.

## Lotes
Número entre parênteses: captura web da lista aprovada.

### 1. Login, Importação e registro do CI — concluído
- [x] Login web e Android conforme `Login.dc.html`.
- [x] Importar multitrack (web) conforme `Importar.dc.html`.
- [x] CI de `7932f92` no `CURRENT_PROJECT_STATE.md`.

Validação: web 1888 testes e build de teste PASS; e2e `mobile-audit` e `rehearsal-package-library` (390 claro e escuro, 320) PASS; Android análise e suíte completa em lotes PASS. `feature-reviewer`: 2 bloqueios (e2e com o título antigo; botão de mostrar senha fundido ao campo no TalkBack) e os apontamentos sobre rodapé fixo, resumo, arrasto, tela deitada e testes corrigidos e revalidados; sem teste de envio do formulário de login no Android. NOT_EXECUTED: e2e `m22c` (exigem emuladores).

### 2. Biblioteca e mixer do Android no estilo Estúdio — concluído
- [x] Biblioteca (10). Web: gravações em lista, "Abrir mixer" em destaque e as demais ações em segundo plano. Android: nome do ministério ilegível na barra verde.
- [x] Mixer do Android no "Estúdio": sempre escuro, uma cor por instrumento (`StudioColors`), mudo e solo como "M" e "S", igual à folha de ensaio. Tema e cores em `widgets/studio.dart`.
- [x] No tablet: áudio e sincronismo sem mudança (2026-12-08, Lenovo TB-J616F, emuladores e simulador locais, sintética de 8 × 600 s MP3). Diff vazio contra `7932f92` em `android/`, `data/`, `domain/` e controllers.
  - `m22f_multitrack_open_test` PASS: abertura em cache 4,66–4,86 s (referência 4,64–4,89), download 11,3 s (igual), pausa mantém a posição, saltos retomam, chega a `completed`, sem `buffering`. CPU 10,3% parado e 56,6% tocando (referência 7,8% e 48,3%), pico de RSS 514 MB (455): esse teste não desenha a biblioteca nem o mixer; causa **Unknown / Not yet verified**.
  - `ImportedMp3DeviceTest` PASS: saída idêntica amostra a amostra à decodificação integral, inclusive após saltos; cliques em 1, 300 e 599 s com dispersão de 0 amostra. O conjunto de outras codificações não foi enviado (pulado).
  - Pela tela nova: tocar, mudo e solo respondem e a posição avança em tempo real. Achado e corrigido: os volumes ficaram curtos em tela larga (conteúdo agora até 1200).
  - NOT_EXECUTED: `m22g_formats_regression_test` (formatos antigos; caminho não alterado).
  - Responsável testou no tablet em 2026-12-08, aprovou e autorizou commit e push dos lotes 1 e 2.

Validação: web 1888 testes e build de teste PASS; Android análise PASS e `app`, `auth`, `ministry_audio` (448) PASS; capturas da biblioteca web. `feature-reviewer`: 2 bloqueios de contraste (botão de tocar e "M"/"S" ligados, também na folha de ensaio) corrigidos e cobertos por teste, junto da grade em tablet largo, da trilha de carregamento e da leitura do "M" no TalkBack.
Inclui correção do lote 1: os testes de dispositivo `m22f`/`m22g` localizavam os campos do login pelo rótulo; agora usam chaves. Os `m22_*` não versionados e o `m22_e1` (alterado localmente) não foram tocados e ainda usam o rótulo.
Observado, anterior a este trabalho e não corrigido: no mixer do Android a barra de posição não acompanha o dedo (só salta ao soltar); com fonte muito grande os subtítulos apertam a barra de topo.

### 3. Ministério e equipe — concluído (conferido no tablet e enviado em 2026-12-08)
- [x] Ministério (20): ações agrupadas em listas (Equipe, Escalas, Músicas e ensaio, Plano e notificações, Zona de Perigo); "Gravações de seis faixas" passa a "Gravações multitrack". Na web, estas telas desenham o próprio título; Plano e WhatsApp seguem com o cabeçalho do módulo (lotes 5 e 7).
- [x] Equipes, Funções, Classificações, Administradores, Modelos (22–26): cabeçalho e lista das telas já redesenhadas. O Android só tem Equipes.
- [x] Disponibilidade (27, 28): idem, filtros de período em chips; o filtro por integrante segue como lista de seleção.
- [x] Membros e convites (21, 41, 42): lista com avatar e selo de papel; modais e folhas no padrão.

Validação: web 1888 testes, tipos e build de teste PASS; e2e `mobile-audit` (320, 360, 390) PASS; Android análise PASS e `app`, `teams`, `members`, `availability`, `ministry_context`, `dashboard`, `session_state`, `schedules` PASS. `feature-reviewer`: sem bloqueios; os 9 apontamentos foram corrigidos (cascata do `index.css` sobre o estilo novo, `/ministerio/assinatura` sem menu de conta, contraste, estouros em tela estreita e fonte grande, nomes para o TalkBack). O revisor não viu o diff nem executou testes.

### 4. Conta e telas de apoio — concluído (conferido no tablet e enviado em 2026-12-08)
- [x] Perfil (40). Android: cartão da conta e ações agrupadas; barra de topo desta aba na cor da página. Web: menu de conta e rodapé lateral.
- [x] Exclusão de conta, Privacidade, Licenças (43–45): textos idênticos (conferido por comparação do JSX); o botão de excluir e o "Verificar" não passam mais da borda. Privacidade e Licenças estavam sem espaçamento porque `* { margin: 0; padding: 0 }` do `index.css` anula o Tailwind; usam classes próprias (`styles/account.css`).
- [x] Notificações, "sem ministério" e pacotes de ensaio: só visual. Corrigido também: na web, os pacotes estavam ilegíveis no tema claro por usar o cartão escuro do aquecimento vocal. O Android não tem tela de Privacidade.

Validação: web 1888 testes, tipos e build de teste PASS (após os ajustes da revisão, os 188 das telas afetadas); e2e `mobile-audit` e `rehearsal-package-library` (320, 360, 390) PASS; Android análise PASS e `app`, `profile`, `notifications`, `rehearsal_packages`, `ministry_context`, `auth`, `push_notifications` PASS (`auth` e `push_notifications` antes dos ajustes da revisão). `feature-reviewer`: sem bloqueios; 6 apontamentos corrigidos.

Correção após a conferência (2026-12-08, commit próprio): no Android, quem tinha um só ministério não tinha como criar ou entrar em outro. O nome no topo de Início, Escalas e Repertório abre sempre a folha de ministérios; o botão do Perfil sempre aparece; tocar no ministério atual só fecha a folha.

### 5. Plano e assinatura (web) — concluído (conferido pelo responsável em 2026-12-08)
- [x] Plano (30) e aviso de restrição: tokens, cabeçalho das telas de ministério (com o nome do ministério) e plano atual como cartão de destaque. Ações, permissões e textos sem mudança.

Validação: web 1888 testes, tipos e build de teste PASS; e2e `mobile-audit` (320, 360, 390) PASS; capturas claro e escuro, 1440 e 390. Após os ajustes da revisão, os 214 testes das telas afetadas e o e2e de assinatura. `billing-reviewer`: 1 bloqueio (contraste no cartão atual, tema escuro) e os apontamentos de foco, contorno, divisórias e selo corrigidos. O revisor não viu o diff nem executou testes.

### 6. Cifras e editor — concluído (conferido pelo responsável em 2026-12-08)
- [x] Biblioteca de cifras e editor (50, 51), importação e diagrama de acorde no Android. A fonte da cifra escolhida pelo usuário é preservada; PDF sem mudança. O painel de acorde da web já estava no padrão.

Validação: web tipos, 1888 testes e build de teste PASS; Android análise e testes de cifras (630) e repertório PASS; e2e de cifras e `mobile-audit` PASS, exceto `smart-chord-gate2` e `smart-chord-gate5`: 10 casos falham igual no HEAD sem o lote (esperam o editor, a cifra abre em "Visualizar") e "real Preview", que consulta um deploy remoto, falhou por resposta que não é JSON (não executado no HEAD). `feature-reviewer`: sem bloqueios; corrigidos o botão de tema ausente com a cifra aberta e o título encolhido no leitor do Android, revalidados (255 testes web, 320 do Android, e2e). O revisor não viu o diff nem executou testes.

### 7. Restante — concluído (conferido pelo responsável em 2026-12-08)
- [x] Escala nova (60), música e versão (61, 62): só visual; abas, campos e passos iguais.
- [x] WhatsApp (31): tokens e o cabeçalho das telas de ministério.
- [x] Android: botões flutuantes em terracota e containers do tema claro fora do verde-menta.
- [x] Cores fixas em Início, Repertório e Vocal e cartões do Início sem borda. Mantidas as cores do teclado de piano e das paletas de roupa.
- [x] `web/src/components/AuthModal.tsx` removido (nada o usava).
- [x] Android: a barra de posição do mixer acompanha o dedo; o salto continua só ao soltar.

Um texto mudou: no Android, "Destaca o aviso em amarelo…" passou a "Destaca o aviso…", porque o cartão não é mais amarelo.

Validação: web tipos, 1888 testes e build de teste PASS; e2e `mobile-audit`, `whatsapp` e `rehearsal-package-library` (390 claro, 320 escuro) PASS; Android análise e suíte completa em lotes PASS, com `app`, `dashboard`, `schedules` e `ministry_audio` repetidos após a revisão. `feature-reviewer`: sem bloqueios; corrigidos a sombra `--shadow-elevated` indefinida (afetava também os lotes 3 e 5), mensagens do chat com o mesmo fundo no claro, barra do mixer presa ao girar a tela e o texto do aviso. Corrigidos também dois espaçamentos indefinidos no login web (lote 1). O revisor não viu o diff nem executou testes.

### 8. Ajustes da conferência (2026-12-08) — concluído (conferido pelo responsável em 2026-12-08)
Pedidos do responsável ao conferir os lotes 5 a 7. Mudam o produto, não só o visual.
- [x] Aba Ensaio (web e Android): escolher entre Exercícios vocais e a lista das músicas com multitrack; tocar na música abre a música. Sem a biblioteca de áudio ligada (produção hoje), Ensaio segue direto nos exercícios.
- [x] Consulta nova `GET /ministries/:ministryId/audio-library/songs`, para qualquer membro.
- [x] Ninguém importa pacotes `.louvaio-rehearsal.zip`: entradas e cartão "áudio local" escondidos por chave desligada (`VITE_LOCAL_REHEARSAL_PACKAGES`, `LOCAL_REHEARSAL_PACKAGES`). Nada é apagado.
- [x] Web: "Biblioteca Ministerial" só para administrador; envio e vínculo de multitrack já eram restritos no servidor.
- [x] Web: espaçamento dos botões de multitrack na tela da música.
- [x] Android: aba "Perfil" passa a "Ministério".

Validação: backend build e testes de integração da ligação música–multitrack (9) PASS; web tipos, 1888 testes mais 4 novos e build de teste PASS; e2e `mobile-audit`, `rehearsal-package-library` e `song-version-audio-session` PASS (180 casos; após a revisão, 15 em 390 claro). O build de teste liga os pacotes para os e2e; produção e desenvolvimento, desligados. Android análise e suíte em lotes PASS (um teste do validador de pacotes falhou no lote e passou sozinho). `feature-reviewer`: sem bloqueios; corrigidos a troca de ministério na aba Ensaio, os e2e dependentes de variável manual, a contagem por versão, a linha inconsistente derrubando a lista e a lista do Android após troca de ministério (revalidado; M1 sem teste próprio). O revisor não viu o diff nem executou testes.

Em aberto, da revisão: na web, o "voltar" da música aberta pela aba Ensaio leva ao Repertório; recarregar `/ensaio` offline mostra a página offline; a consulta lê até 500 gravações (rever antes de produção). Quem já tinha importado pacotes não os toca nem apaga pelo app.

## Investigar à parte
Anteriores a este trabalho (revisão do lote 7, por leitura): a escala nova sem peça de roupa grava o texto `var(--primary-brand)` em `colorPalette`; contraste baixo no ícone "Roteiro do Culto" (claro) e no botão do interruptor desligado; variáveis CSS indefinidas `--shadow-lg`, `--border-radius-md` e `--accent-primary`.

Cifras, anteriores a este trabalho (revisão do lote 6, por leitura, não reproduzidos):
- No Android, o diálogo após importar diz que o vínculo "é privado e não expõe sua cifra a outros integrantes", mas o vínculo ativo de admin publica a cifra para os membros; "Vincular" é oferecido sem checar o papel.
- Web: a busca promete "título ou artista" e o backend filtra só por título; a lista para em 50 cifras e o contador conta só essa página; o selo "Vinculada" não distingue o ministério.
- E2E `smart-chord-gate2` e `smart-chord-gate5` desatualizados (ver lote 6).

Plano e assinatura, anteriores a este trabalho (achados do `billing-reviewer`, por leitura, não reproduzidos): "Ir para Pagamento" não é desabilitado durante a requisição (`setCheckoutLoading(true)` não existe), e dois cliques chamariam o checkout duas vezes (se o backend deduplica: **Unknown / Not yet verified**); o cartão "Seu plano" mostra preço e capacidade sem os adicionais contratados.

Android, criar e entrar em ministério (achados da revisão, por leitura, não reproduzidos): a folha pode ser fechada por toque fora ou "voltar" durante o envio; erro anterior reaparece ao reabrir; resposta atrasada de Início ou Escalas pode chegar a um controller já descartado na troca.

Consumo de CPU e memória no tablet (Lenovo TB-J616F, `m22f_multitrack_open_test`, sintética de 8 × 600 s MP3). Fora dos lotes de visual.

| Medida | Antes do mixer no estilo Estúdio | Depois (2026-12-08) |
| --- | --- | --- |
| CPU parado | 7,8% | 10,3% |
| CPU tocando | 48,3% | 56,6% |
| Pico de memória (RSS) | 455 MB | 514 MB |

O teste não desenha a biblioteca nem o mixer, e `android/`, `data/`, `domain/` e os controllers não mudaram contra `7932f92`. Causa **Unknown / Not yet verified**.
