# 02 — Arquitetura e Modelo de Dados

## ADR-001: Começar com ES Modules Puros + Camadas Isoladas
- **Contexto**: Objetivo duplo — resolver o controle financeiro **e** aprender fundamentos reais de vibe coding sem se perder em 400 pacotes npm.
- **Decisão**: Usar HTML + CSS + JavaScript ES Modules puros com separação rígida em 3 camadas (`domain`, `services`, `ui`) e persistência local (`localStorage` + backup JSON).
- **Consequências**:
  - Pró: zero build, zero dependência pesada, leitura total do código em minutos, fácil de migrar depois.
  - O histórico fica no navegador. A [avaliação da Fase 5](05-opcoes-persistencia.md) explica as opções para uso offline e em vários dispositivos.

## Tipos na Fase 5

Os contratos de conta, categoria, transação, orçamento e estado ficam em [contracts.ts](../src/domain/contracts.ts). O TypeScript confere os módulos JavaScript com `strict` e `checkJs`. O comando `npm run typecheck` usa `noEmit`, preservando a execução direta dos módulos no navegador.

Por exemplo, o conversor de valores retorna `number | null`. O formulário precisa tratar o caso `null` antes de preencher `amountCents`. Já o número `10.5` é aceito pelo tipo `number`, então a validação em execução continua exigindo centavos inteiros e seguros. O mesmo cuidado vale para dados vindos de JSON e CSV.

## Fluxo de Dependência (regra de ouro)
```mermaid
flowchart LR
  UI["src/ui (DOM e eventos)"] --> DOMAIN["src/domain (regras puras)"]
  UI --> SERVICES["src/services (storage e CSV)"]
  SERVICES --> DOMAIN
```
- `src/domain/` **nunca** importa `services` nem `ui`.
- Por quê? Porque assim você testa, troca de interface ou migra para um backend/mobile sem reescrever a matemática do seu dinheiro.

## Modelo de Dados (v1)

### `Account` (Conta)
| Campo | Tipo | Exemplo | Regra |
| :--- | :--- | :--- | :--- |
| `id` | `string` | `"acc_main"` | Único |
| `name` | `string` | `"Conta Corrente"` | Não vazio |
| `currency` | `"BRL"` | `"BRL"` | Fixo no MVP |

### `Category` (Categoria)
| Campo | Tipo | Exemplo | Regra |
| :--- | :--- | :--- | :--- |
| `id` | `string` | `"cat_food"` | Único |
| `name` | `string` | `"Alimentação"` | Não vazio |
| `kind` | `"income" \| "expense"` | `"expense"` | Define onde aparece |

### `Transaction` (Transação)
| Campo | Tipo | Exemplo | Regra |
| :--- | :--- | :--- | :--- |
| `id` | `string` | `"tx_..."` | Único (`crypto.randomUUID()`) |
| `accountId` | `string` | `"acc_main"` | Deve existir |
| `categoryId` | `string` | `"cat_food"` | Deve existir |
| `type` | `"income" \| "expense"` | `"expense"` | Enum fechado |
| `amountCents` | `integer` | `4590` (R$ 45,90) | `> 0`, inteiro seguro |
| `date` | `string` | `"2026-12-25"` | Formato ISO `YYYY-MM-DD` |
| `description` | `string` | `"Mercado do mês"` | Trimado, não vazio |
| `createdAt` | `string` | ISO timestamp | Auditoria simples |

### `Budget` (Orçamento — Fase 3)
| Campo | Tipo | Exemplo | Regra |
| :--- | :--- | :--- | :--- |
| `month` | `string` | `"2026-12"` | Formato `YYYY-MM` |
| `categoryId` | `string` | `"cat_food"` | Categoria `expense` |
| `limitCents` | `integer` | `120000` (R$ 1.200,00) | `>= 0` |

## Por que `amountCents` (inteiro) e não `float`?
Em JavaScript, `0.1 + 0.2 === 0.30000000000000004`. Em apps financeiros isso gera centavos "fantasmas". Com inteiros: `10 + 20 === 30` sempre exato. A conversão para `"R$ 0,30"` acontece **somente na camada de exibição**.
