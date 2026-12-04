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
| Texto secundário | `#5E6B63` |
| Marca (cartão de destaque, botão primário escuro, títulos) | `#0F2A1F` |
| Texto sobre marca | `#F5EFE6`; secundário `#C9D6CE` |
| Destaque (ação principal, acordes, links) | `#B85A3C`; pressionado `#8E4229` |
| Sucesso (confirmado) | fundo `#DCE8DF`, texto `#1F5133` |
| Pendente | fundo `#F4DDD2`, texto `#8E4229` |

## Cores — estúdio (mixer, sempre escuro)
| Papel | Valor |
| --- | --- |
| Fundo | `#0B1612` |
| Superfície | `#13211B` |
| Linha de faixa | `#101C17` |
| Controles, trilho | `#1E2C26`, `#22322B` |
| Texto / secundário | `#EDE6DA` / `#9AA89F` |
| Destaque (play, mudo ativo, progresso) | `#E9A07F` |

Instrumentos: voz `#E9A07F`, bateria `#D9705A`, baixo `#7FA7D9`, violão `#D8C27A`, guitarra `#B795DE`, teclado `#6FC2A8`, click `#9AA89F`, guia `#EDE6DA`. Outros nomes: ciclar a mesma paleta. Na tela clara de importação, usar versões mais escuras para contraste.

## Tipografia
- Títulos: **Fraunces** 400 (títulos de tela 28–40 px) e 600 (títulos de seção 19–20 px).
- Texto: **Inter** 400/500/600 (15 px corpo, 13 px secundário, 11–12 px rótulos).
- Cifras: **JetBrains Mono**, acordes em `#B85A3C` peso 600 (no estúdio, `#E9A07F`).
- Rótulos de seção pequenos: 11–12 px, maiúsculas, espaçamento 0,08 em.

## Forma e espaço
- Cantos: 14 px (botões, campos), 18–20 px (listas), 24 px (cartões de destaque), 28 px (folha inferior).
- Alvo de toque mínimo de 44 px. Botão principal 52 px no celular.
- Espaçamento base de 4 px; margens laterais de 24 px no celular, 48 px no desktop.
- Navegação inferior no celular: Início, Escalas, Repertório, Ensaio, Perfil. No desktop, barra lateral clara com o ministério no topo e a conta no rodapé.

## Comportamentos definidos nas telas
- **Cifra + multitrack:** "Ensaiar com multitrack" abre as faixas numa folha escura (estúdio) sobre a cifra, com play/pausa, progresso, mudo e solo. A seta minimiza e volta para a cifra, deixando uma barra com play/pausa, seção e tempo; "Faixas" reabre a folha e "Tela cheia" leva ao mixer completo. A reprodução continua ao alternar.
- **Mixer em tela cheia:** mostra o acorde atual e a linha da cifra acima das faixas.
- **Painel do acorde:** só a aparência muda. Mantém o conteúdo atual do app: escolha entre violão e teclado, diagramas de teclado, explicação harmônica e o modal maior.
- **Navegação inferior:** ícone de traço acima de cada nome.
- **Cartão da próxima escala:** resumo em números (músicas, com multitrack, confirmados, passagem de som) em vez da lista de músicas.

## Pendente
- Tema escuro do app fora do mixer: a definir a partir da base.
- Ícones: traço de 1,8 px, sem emoji.
