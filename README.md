# LouvAIO

Aplicação web e PWA para gestão completa de ministérios de louvor: integrantes, equipes, repertório, escalas, liturgias, cifras inteligentes, quotas operacionais e faturamento SaaS recorrente. O sistema reúne uma SPA React/PWA, um cliente Android em Flutter e uma API REST Express integrados a Firebase Authentication, Cloud Firestore e gateway Asaas.

## Estado atual

- Frontend: React 18, TypeScript, Vite, Tailwind CSS v4 e PWA.
- Mobile: cliente Flutter Android-first em `mobile/` (Riverpod, GoRouter, Dio), consumindo a mesma API `/api/v1`. Veja [`mobile/README.md`](mobile/README.md).
- Contratos compartilhados: `shared/` guarda fixtures e catálogos usados por web, backend e mobile (acordes, violão, exercícios vocais, manifesto do piano).
- Backend: Node.js, TypeScript, Express 5, Zod, Firebase Admin SDK e gateway Asaas.
- Persistência: Cloud Firestore.
- Autenticação: Firebase Authentication para credenciais e JWT próprio para sessões da API.
- Faturamento e Assinaturas: Sistema de planos, quotas, add-ons e assinaturas recorrentes com Asaas (fluxos principais homologados em Sandbox; gaps conhecidos em aberto; produção não presumida).
- Implantação declarada: configurações independentes do Vercel em web/ e backend/.
- Testes: Vitest para testes unitários e de integração do backend; Vitest/Testing Library e Playwright (E2E com fixtures locais) para o frontend.
- CI: GitHub Actions em `.github/workflows/` — `backend-ci.yml` e `web-ci.yml` (build e testes; rodam em push de qualquer branch e em PR para `main`, filtrados por caminho, incluindo `shared/**`), `unified-staging-ci.yml` (`flutter analyze`, `flutter test` e APK de staging nas branches listadas no arquivo), `smart-chords-p7-p8.yml` (validação isolada de cifras) e `android-release-aab.yml` (AAB de produção, disparo manual, ambiente `play-production`, sem envio à Play Store). Deploys de preview/staging na Vercel só por `scripts/vercel-staging-deploy.sh`.
- Docker e migrations: não existem neste repositório.

Documentos antigos mencionavam Supabase e migrations SQL. Esses artefatos não existem no checkout atual e não descrevem a implementação vigente.

## Execução rápida

Pré-requisito confirmado: Node.js com npm. O repositório não fixa uma versão em engines.

Backend:

    cd backend
    npm ci
    npm run dev

Frontend, em outro terminal:

    cd web
    npm ci
    npm run dev

O backend usa a porta 3000 por padrão e o Vite usa a porta 5173. A configuração local requer variáveis de ambiente; consulte [Getting started](docs/development/getting-started.md) e [`backend/.env.example`](backend/.env.example). Nenhum valor sensível é versionado.

## Validação

    cd backend
    npm run build
    npm test

    cd ../web
    npm run build
    npm test
    npm run test:e2e

    cd ../mobile
    flutter analyze
    flutter test

Verificação de integridade do repositório:

    git diff --check
    git status
    git diff --stat

O script backend `npm run lint` está declarado, mas a configuração/dependência do ESLint não está instalada. O frontend não possui script de lint. Os testes E2E usam mocks locais e não devem apontar para dados reais.

## Estrutura

    backend/   API REST, regras de aplicação, quotas, billing e acesso ao Firestore
    web/       SPA React, cliente HTTP, PWA e estilos
    mobile/    cliente Flutter Android-first (ver mobile/README.md)
    shared/    fixtures, catálogos e manifestos compartilhados entre web, backend e mobile
    fixtures/  exemplos de cifras usados por testes
    scripts/   utilitários de áudio e deploy de staging
    docs/      arquitetura, desenvolvimento, produto, operações, segurança, decisões e planos

## Documentação

- [Manual para agentes](AGENTS.md)
- [Memória durável](MEMORY.md)
- [Arquitetura](docs/architecture/overview.md)
- [Estrutura do projeto](docs/architecture/project-structure.md)
- [Fluxos de execução](docs/architecture/runtime-flow.md)
- [Integrações](docs/architecture/integrations.md)
- [Arquitetura de Billing](docs/operations/billing-architecture.md)
- [Guia de desenvolvimento](docs/development/getting-started.md)
- [Estado, inconsistências e lacunas](docs/system-status.md)
- [Visão funcional](docs/product/system-overview.md)
- [Planos e Limites](docs/product/plans-and-limits.md)
- [ExecPlans](docs/exec-plans/README.md)
