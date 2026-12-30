# LouvAIO Android: rascunho da ficha da Google Play

Estado: RASCUNHO de 2026-12-30, escrito só com o que o código do app mostra (`mobile/` na `main` `1050a91`). Nada foi enviado à Play Console. Onde o código não prova, está marcado **Unknown / Not yet verified** ou **Decisão do responsável**. Cada resposta do formulário é do responsável perante a Google: confira antes de enviar.

## 1. Identidade

| Campo | Rascunho |
|---|---|
| Nome do app (até 30) | **LouvAIO: Gestão de Louvor** (25) |
| Pacote | `com.louvaio.app` (sabor `production`) |
| Descrição curta (até 80) | **Escalas, repertório e cifras para a equipe de louvor da sua igreja.** (67) |
| Categoria | Música e áudio ou Produtividade. **Decisão do responsável.** |
| Idioma padrão | Português (Brasil) |
| Preço / anúncios / compras no app | Gratuito, sem anúncios (não há SDK de anúncios no `pubspec.yaml`), sem compras no app (não há cobrança no app; o faturamento do ministério é no portal web) |
| Política de privacidade | `https://praise-app-m7tn.vercel.app/privacidade` (no ar em produção, rota pública do app) |
| Exclusão de conta (URL exigida) | `https://praise-app-m7tn.vercel.app/exclusao-conta`; também aberta de dentro do app (`LegalLinks.accountDeletion`, `app_shell.dart`) |
| E-mail de contato | **Decisão do responsável** (o e-mail público de suporte é configurado por variável de ambiente do portal; não copiado aqui) |

## 2. Descrição completa (até 4000; este texto tem ~1,9 mil)

```
O LouvAIO ajuda o ministério de louvor da sua igreja a se organizar, do planejamento ao ensaio e ao culto.

ESCALAS
• Veja as escalas do ministério e confirme a sua presença.
• Acompanhe o roteiro do culto, quem toca cada função e os comentários da equipe.
• Receba avisos quando você for escalado, quando uma escala for cancelada e quando houver comentários, estudos ou eventos de preparação. Você escolhe o que quer receber.

REPERTÓRIO
• Guarde as músicas do ministério, com artistas, versões, tom e links de referência.
• Monte o setlist de cada escala e consulte tudo no aparelho.

CIFRAS INTELIGENTES
• Leia a cifra com os acordes sobre a sílaba certa, na fonte e no tamanho que você preferir.
• Troque o tom na hora e mantenha a grafia dos acordes (7M, º) do jeito que a equipe usa.
• Rolagem automática com controle de velocidade, para tocar sem tirar a mão do instrumento. A tela fica acesa enquanto você lê.
• Edite visualmente: toque em uma sílaba para pôr ou trocar o acorde, segure e arraste para mover, desfaça e refaça. Anotações por trecho, linha ou parte.
• Cole uma cifra em texto, importe de PDF ou de uma foto (o reconhecimento da imagem acontece no próprio aparelho) e confira o resultado antes de salvar.
• Exporte a cifra em PDF para imprimir ou compartilhar.
• O que você ainda não salvou fica guardado no aparelho: se o app fechar, você recupera o que estava fazendo.

ENSAIO E ESTUDO
• Pacotes de ensaio para estudar as músicas da escala em casa.
• Estudo da semana e aquecimento vocal.

MINISTÉRIO
• Integrantes, funções e equipes num só lugar. Cada pessoa vê só o que o seu papel permite.

PRIVACIDADE
• Suas cifras são suas: só aparecem para o ministério se você as vincular.
• Política de privacidade e exclusão de conta disponíveis dentro do app.

O LouvAIO é para quem já faz parte de um ministério de louvor: o acesso é por e-mail e senha, e o cadastro e a gestão do ministério acontecem no portal web do LouvAIO.
```

Afirmações conferidas no código: escalas, repertório, pacotes de ensaio, estudos, equipes, notificações por tipo (`UserNotificationType`: escala atribuída/cancelada, evento de preparação, estudo, comentários), cifras (leitor, editor, PDF, importação de texto/PDF/imagem, rascunho local), rolagem com velocidade e `wakelock_plus`, login só por e-mail e senha (`signInWithEmailAndPassword`; não há cadastro no app). "Aquecimento vocal" e "Estudo da semana" aparecem no Início do app; o que eles fazem por dentro não foi reavaliado para esta ficha.

## 3. Segurança dos dados (Data safety)

Base: `AndroidManifest.xml` (só `INTERNET` e `POST_NOTIFICATIONS` declaradas por nós; plugins acrescentam outras no manifesto mesclado, ver pendências), `pubspec.yaml` (Firebase Core/Auth/Messaging, notificações locais, seletor de arquivos, ML Kit de texto no aparelho, WebView, wakelock), `PrivacyPolicyView.tsx` e o código do app. Não há SDK de análise, de relatório de falhas, de anúncios nem de localização.

**Coleta e compartilhamento**

| Categoria Play | Coletado? | Detalhe (o que, para quê) | Compartilhado com terceiros? | Opcional? |
|---|---|---|---|---|
| Informações pessoais: nome | Sim | Nome de exibição do cadastro; aparece para os integrantes dos seus ministérios. Funcionalidade do app, gerenciamento de conta. | Não (processadores: Google/Firebase, Vercel) | Não |
| Informações pessoais: e-mail | Sim | Login e contato; visível a administradores do ministério. Funcionalidade, gerenciamento de conta. | Não | Não |
| Informações pessoais: IDs de usuário | Sim | Firebase UID. Funcionalidade, gerenciamento de conta. | Não | Não |
| Informações pessoais: telefone | **Decisão/Verificar** | O app só EXIBE o telefone de integrantes a administradores; não encontrei campo de entrada de telefone no app. O dado pode ser cadastrado no portal web. Se a Play considerar o que o serviço guarda (e não só o que o app envia), declare como coletado, para funcionalidade, não compartilhado. | Não | Sim |
| Fotos: foto de perfil | Sim | Envio opcional; recortada e reduzida no aparelho, sem metadados (política de privacidade). Armazenada em serviço de nuvem (Cloudflare R2). Funcionalidade. | Não (processador) | Sim |
| Conteúdo criado por usuários | Sim | Cifras, anotações, comentários, escalas, setlists, textos e PDFs que o usuário cola ou importa para conversão. Funcionalidade. Cifras sem vínculo são privadas ao autor. | Não | Sim |
| IDs de dispositivo ou outros | Sim | Token de notificações (FCM) e identificador de instalação do Firebase. Funcionalidade (notificações). | Não | Sim (recusar a permissão de notificações) |
| Localização, contatos, áudio gravado, calendário, saúde, mensagens SMS | Não | Sem permissão nem código de coleta (`RECORD_AUDIO`, localização e contatos ausentes do manifesto) | n/a | n/a |
| Informações financeiras | Não no app | A cobrança do ministério é no portal web (Asaas). Nada de pagamento no app. | n/a | n/a |
| Diagnóstico, desempenho, atividade no app | Não | Sem análise nem relatório de falhas. | n/a | n/a |

Fotos de cifras escolhidas para importação são lidas **no aparelho** (ML Kit de texto); só o texto reconhecido segue para conferência. PDF e texto colado vão para a API do LouvAIO para conversão a pedido do usuário.

**Práticas de segurança**
- Dados criptografados em trânsito: **Sim** (HTTPS obrigatório em produção; tráfego em texto puro desligado nas builds de release, `docs/mobile/release.md` §4.2).
- Pedido de exclusão de dados: **Sim**, pela URL de exclusão de conta acima e pela opção dentro do app. Há retenção/anonimização parcial descrita na seção 5 da política de privacidade.
- Revisão de segurança independente: **Não declarar** (não há).
- Compromisso com a política de Famílias: **Decisão do responsável** (o público-alvo não está definido no código; um ministério de louvor pode ter integrantes menores de 18 anos; a política de privacidade não cita menores: Unknown / Not yet verified).
- O app não permite criar conta (só entrar); a Play ainda exige a URL de exclusão por haver contas.

## 4. Declarações e formulários

| Formulário | Resposta proposta |
|---|---|
| Anúncios | Não contém anúncios |
| Compras no app | Nenhuma |
| Acesso ao app | Restrito: exige login. **A Play pede credenciais de teste para o revisor.** Use uma conta de demonstração do ministério "Louvor — Demonstração" com dados fictícios; o responsável cria e informa no formulário (não registrar a senha no repositório). |
| Classificação de conteúdo (IARC) | Sem violência, sexo, drogas ou jogos. Conteúdo gerado por usuários: sim, em grupos fechados (comentários, cifras). Sem localização compartilhada. Sem compras. Resultado esperado: Livre. **O responsável responde o questionário.** |
| Público-alvo | **Decisão do responsável.** Não é um app para crianças. |
| Permissões sensíveis | Só `POST_NOTIFICATIONS` (normal). Não há permissão de risco declarada por nós. |
| App de notícias, governo, saúde, financeiro | Não |

## 5. Imagens exigidas

- **Ícone** 512 × 512 px, PNG 32 bits, até 1 MB (a partir de `mobile/android/app/src/main/res/mipmap-*`; gerar a versão 512).
- **Gráfico de recursos** 1024 × 500 px (PNG ou JPEG, sem transparência). A criar.
- **Capturas de tela de celular**: mínimo 2, até 8 (lado de 320 a 3840 px, proporção até 2:1). Se o app for oferecido em tablet, a Play recomenda também **tablet de 7"** e **tablet de 10"**; o aparelho de teste é um tablet de 10" (1200 × 2000).
- Sugestão de 8 telas, em tema claro **e** escuro quando fizer diferença (retrato e paisagem no tablet):
  1. Início (próxima escala, estudo da semana)
  2. Escalas: detalhe com roteiro e equipe
  3. Repertório
  4. Cifra no leitor (acordes sobre a sílaba, barra de rolagem e velocidade)
  5. Editor de cifra com o seletor de acorde aberto
  6. Aa: fonte e tamanho
  7. Exportação em PDF
  8. Ministério e integrantes (sem dados reais)
- **Regra para os prints:** só conta e dados de demonstração. Nada de foto, nome, e-mail ou telefone de pessoa real (a barra do Android com a hora e o ícone de notificações também aparece; use o modo de demonstração do sistema ou recorte).
- Vídeo promocional: opcional (não necessário).

## 6. Pendências antes de enviar à Play

1. **Manifesto mesclado:** conferir no AAB (o workflow `android-release-aab.yml` já faz `bundletool dump manifest`) as permissões que os plugins acrescentam (por exemplo `WAKE_LOCK`, `VIBRATE`, `RECEIVE_BOOT_COMPLETED`); declarar na ficha as que forem sensíveis. Lista exata: Unknown / Not yet verified até o primeiro AAB.
2. **`versionCode`:** o `pubspec.yaml` está em `1.0.0+1` e o registro do dono diz que o 1 nunca foi enviado. Confirmar no Play Console.
3. Decidir categoria, público-alvo, e-mail de contato e se o telefone entra na declaração.
4. Conta de teste para o revisor da Play.
5. Atualizar a política de privacidade se a Play pedir menção específica ao app Android (hoje ela cobre o serviço como um todo).
