# Direção visual: Sereno + Estúdio

Aprovada em 2026-12-04. Referências das telas: `docs/design/mockups/` (arquivos `.dc.html` do canvas de design; leia como especificação de layout, cores, textos e medidas, não como código a copiar).

## Princípio
- **Sereno** em todo o app: fundo creme quente, títulos com serifa, muito espaço, poucas cores, cartões sem borda (separados pela cor da superfície).
- **Estúdio** no ensaio (mixer): sempre escuro, uma cor por instrumento, controles grandes e precisos.

## Cores — base serena (tema claro)
| Papel | Valor |
| --- | --- |
| Fundo | `#F5EFE6` |
| Superfície (cartões, listas) | `#FBF8F3` |
| Superfície secundária, divisória, chips | `#E9E1D4` |
| Texto | `#1C2B24` |
| Texto secundário | `#5A675F` |
| Marca (cartão de destaque, botão primário escuro, títulos) | `#0F2A1F` |
| Texto sobre marca | `#F5EFE6`; secundário `#C9D6CE` |
| Destaque (fundo de botão, ícones, detalhes) | `#B85A3C`; pressionado `#8E4229` |
| Destaque como texto, acordes e links | `#9E4427` |
| Texto sobre botão terracota | `#FFFFFF` |
| Destaque sobre a marca | `#E9A07F` |
| Sucesso (confirmado) | fundo `#DCE8DF`, texto `#1F5133` |
| Pendente | fundo `#F4DDD2`, texto `#8E4229` |

Os mockups usam valores anteriores à correção de contraste: onde divergirem, vale esta tabela. O cinza `#8A958E` dos mockups não é token; usar o texto secundário.

## Cores — base serena (tema escuro, fora do mixer)
Aprovado em 2026-12-04.

| Papel | Valor |
| --- | --- |
| Fundo | `#121C17` |
| Superfície (cartões, listas, barra lateral) | `#1A2620` |
| Superfície secundária, divisória, chips | `#25332C` |
| Borda forte | `#3A4A41` |
| Texto / secundário | `#F0E9DD` / `#A9B5AD` |
| Marca (cartão de destaque) | `#23463A`; texto `#F5EFE6` / `#C9D6CE` |
| Destaque / pressionado | `#E9A07F` / `#F5C2A8` |
| Texto sobre destaque | `#121C17` |
| Sucesso | fundo `#1F3A2B`, texto `#A9D3B8` |
| Pendente | fundo `#432A20`, texto `#F2BDA5` |
| Erro | fundo `#432220`, texto `#F4A9A0` |
| Aviso | fundo `#3B3018`, texto `#E8C77A` |
| Informação | fundo `#1B3040`, texto `#9FC4E8` |

Tema inicial na web: a escolha feita no botão de tema; sem escolha, a preferência do sistema; sem preferência, claro.

## Cores — estúdio (mixer, sempre escuro)
| Papel | Valor |
| --- | --- |
| Fundo | `#0B1612` |
| Superfície | `#13211B` |
| Linha de faixa | `#101C17` |
| Controles, trilho | `#1E2C26`, `#22322B` |
| Texto / secundário | `#EDE6DA` / `#9AA89F` |
| Destaque (play, mudo ativo, progresso) | `#E9A07F` |

Instrumentos: voz `#E9A07F`, bateria `#D9705A`, baixo `#7FA7D9`, violão `#D8C27A`, guitarra `#B795DE`, teclado `#6FC2A8`, click `#9AA89F`, guia `#EDE6DA`. Outros nomes: ciclar a mesma paleta. Bateria como texto sobre controle ou trilho: `#E07E69`. Na tela clara de importação, as versões mais escuras servem só a ícones e barras; o nome do instrumento usa o texto `#1C2B24`.

## Contraste
Texto: mínimo de 4,5:1.

## Tipografia
- Títulos: **Fraunces** 400 (títulos de tela 28–40 px) e 600 (títulos de seção 19–20 px).
- Texto: **Inter** 400/500/600 (15 px corpo, 13 px secundário, 11–12 px rótulos).
- Cifras: **JetBrains Mono**, acordes em `#9E4427` peso 600 (no estúdio, `#E9A07F`). Na tela de música, a JetBrains Mono substitui apenas a opção `monospace` da preferência de fonte do usuário (que segue como padrão); as demais escolhas e o editor de cifra bruta não mudam.
- Rótulos de seção pequenos: 11–12 px, maiúsculas, espaçamento 0,08 em.

## Forma e espaço
- Cantos: 14 px (botões, campos), 18–20 px (listas), 24 px (cartões de destaque), 28 px (folha inferior).
- Alvo de toque mínimo de 44 px. Botão principal 52 px no celular.
- Espaçamento base de 4 px; margens laterais de 24 px no celular, 48 px no desktop.
- Navegação inferior no celular: Início, Escalas, Repertório, Ensaio, Perfil. No desktop, barra lateral clara com o ministério no topo e a conta no rodapé.

## Comportamentos definidos nas telas
- **Cifra + multitrack:** "Ensaiar com multitrack" abre as faixas numa folha escura (estúdio) sobre a cifra, com play/pausa, progresso, mudo e solo. A seta minimiza e volta para a cifra, deixando uma barra com play/pausa, seção e tempo; "Faixas" reabre a folha e "Tela cheia" leva ao mixer completo. A reprodução continua ao alternar. A folha, a barra mínima, a tela cheia e o layout de desktop estão implementados (`docs/exec-plans/active/2026-12-04-folha-de-ensaio.md`); "Acorde atual", seção no tempo, forma de onda e "Próxima:" aguardam dados que ainda não existem. O vínculo entre gravação e música já existe (`docs/exec-plans/active/2026-12-04-vinculo-gravacao-musica.md`).
- **Mixer em tela cheia:** mostra o acorde atual e a linha da cifra acima das faixas.
- **Painel do acorde:** só a aparência muda. Mantém o conteúdo atual do app: escolha entre violão e teclado, diagramas de teclado, explicação harmônica e o modal maior.
- **Navegação inferior:** ícone de traço acima de cada nome.
- **Cartão da próxima escala:** resumo em números (músicas, com multitrack, confirmados, passagem de som) em vez da lista de músicas.

## Pendente
- Ícones: traço de 1,8 px, sem emoji.
