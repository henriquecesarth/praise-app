# ExecPlan Concluído: Pesquisa de Mercado e Estratégia de Precificação Comercial (Decision v1)

**Status**: Completed  
**Author**: Antigravity  
**Created**: 2026-08-29  
**Completed**: 2026-08-29  
**Deliverables**:  
- `commercial-pricing-strategy.md` (privado, fora do repositório) (v3.0.0 — Commercial Pricing Decision v1)
- `simulate-commercial-pricing.mjs` (privado, fora do repositório) (v3.0.0 — Script Determinístico de Simulação Comercial)
- `cost-model.md` (privado, fora do repositório) (v3.0.0 — Guardrails Técnicos de Infraestrutura)

---

## 1. Resumo Executivo da Entrega

A estratégia comercial de precificação do **LouvAIO** foi formalmente concluída e alinhada com as decisões aprovadas pelo proprietário do produto, tomando como benchmark primário o **LouveApp** sob o posicionamento de **`Competitive Parity + Product Differentiation`** e o modelo **`Capacity-led Pricing v1`**.

### 1.1 Tabela Oficial de Decisão (`Commercial Pricing Decision v1`)

| Plano | Membros | Músicas | Mensalidade | Anual Oficial (-10%) | Add-ons de Membros |
|---|:---:|:---:|:---:|:---:|:---:|
| **Free** | 10 | 50 | **R$ 0,00** | R$ 0,00 | — |
| **Lite** | 20 | 100 | **R$ [valor omitido]** | **R$ [valor omitido] / ano** (R$ [valor omitido]/mês eq.) | — |
| **Lite+** | 30 | 150 | **R$ [valor omitido]** | **R$ [valor omitido] / ano** (R$ [valor omitido]/mês eq.) | — *(Future Simplification Candidate)* |
| **Essential** | 40 | 200 | **R$ [valor omitido]** | **R$ [valor omitido] / ano** (R$ [valor omitido]/mês eq.) | **+10 por R$ [valor omitido] / mês** (Máx 4 blocos = 80 membros) |
| **Pro** | 100 | 500 | **R$ [valor omitido]** | **R$ [valor omitido] / ano** (R$ [valor omitido]/mês eq.) | **+10 por R$ [valor omitido] / mês** (Máx 10 blocos = 200 membros) |
| **Premium** | 300 | 1.500 | **R$ [valor omitido]** | **R$ [valor omitido] / ano** (R$ [valor omitido]/mês eq.) | — *(NÃO É ILIMITADO — Limite transparente)* |
| **Enterprise**| Custom | Custom | **Sob Consulta**| Negociação | Customizado |

---

## 2. Decisões Comerciais e Metodológicas Registradas

1. **Paridade com Diferenciação de Produto**:
   - Preços calibrados em paridade com o LouveApp (R$ [valor omitido] vs R$ [valor omitido]; R$ [valor omitido] vs R$ [valor omitido]; R$ [valor omitido] vs R$ [valor omitido]; R$ [valor omitido] vs R$ [valor omitido]).
   - Diferenciação apoiada em UX, PWA, confirmação de escalas, chat e Smart Chords nativo em tempo real no browser.
2. **Capacity-led Pricing v1**:
   - Sem feature gating artificial no lançamento; diferenciação puramente volumétrica.
3. **Economia Intencional de Upgrade nos Add-ons**:
   - Essential (+10 por R$ [valor omitido]) conduz ao Pro (R$ [valor omitido] por 100 membros).
   - Pro (+10 por R$ [valor omitido]) conduz ao Premium (R$ [valor omitido] por 300 membros).
4. **Desconto Anual de 10%**:
   - Fórmula: $\text{Mensal} \times 12 \times 0,90$.
5. **Trial**:
   - Free permanente sem cartão de crédito no lançamento; trial de planos pagos mantido como experimento pós-lançamento.
6. **Esclarecimento Arquitetural**:
   - LouvAIO armazena dados estruturados e texto; não é storage pesado de mídia. "Full scan" é leitura de coleção no Firestore a ser otimizada.
7. **Simulação de Receita e Break-Even**:
   - MRR (100 min / 40 pagantes): **R$ [valor omitido] / mês** | Custo Infra: **R$ [valor omitido] / mês** | Infra/MRR: **16,94%** | Contribuição pós-infra: **R$ [valor omitido] / mês**.
   - MRR (1.000 min / 400 pagantes): **R$ [valor omitido] / mês** | Custo Infra: **R$ [valor omitido] / mês** | Infra/MRR: **12,57%** | Contribuição pós-infra: **R$ [valor omitido] / mês**.
   - MRR (10.000 min / 4.000 pagantes): **R$ [valor omitido] / mês** | Custo Infra: **R$ [valor omitido] / mês** | Infra/MRR: **11,89%** | Contribuição pós-infra: **R$ [valor omitido] / mês**.
   - Break-even técnico: **Apenas 7 clientes pagantes**.

---

## 3. Próxima Fase Técnica Formalmente Registrada

`Pre-Launch Cost & Scalability Optimization`:
- Paginação server-side e filtros indexados em `GET /songs`;
- Otimização do bootstrap autenticado;
- Contadores materializados em `/counts`;
- Eliminação do $N+1$ em `GET /members` e `folders`;
- Paginação no chat de escalas (`schedule_comments`);
- Recálculo determinístico do cost model após as melhorias.

---

## 4. Confirmação de Integridade

- **Nenhum código funcional foi alterado.**
- **Nenhum checkout, gateway de pagamento ou tela de cobrança foi implementada nesta fase.**
- **Nenhuma alteração em runtime ou banco de dados foi realizada.**
- Validações executadas: `node calculate-pricing.mjs (script privado, fora do repositório)`, `node simulate-commercial-pricing.mjs (script privado, fora do repositório)` e `git diff --check`.
