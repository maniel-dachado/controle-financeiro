# AGENTS.md — Controle Financeiro Pessoal

> Regras curtas específicas deste projeto. Complementam as regras globais de economia de tokens.

## Objetivo e Modo de Trabalho
- Projeto de aprendizado real em **vibe coding** (controle de conta e gastos pessoais).
- **Não** entregue tudo pronto de uma vez: implemente apenas a fatia vertical pedida e explique o *porquê* da decisão técnica (contratos, separação de camadas, edge cases).
- Antes de mudar arquitetura ou regras de dinheiro, proponha o plano curto e peça confirmação.

## Arquitetura (respeitar sempre)
- `src/domain/`: regras puras (sem DOM, sem `localStorage`, sem `fetch`).
- `src/services/`: efeitos colaterais (persistência, CSV/OFX, futura API).
- `src/ui/`: interface e eventos (chama `domain` e `services`, nunca calcula regra de negócio inline).
- Valores monetários **sempre em centavos inteiros** (`amountCents`), nunca `float` para soma/subtração.

## Segurança e Privacidade
- Nunca ler, commitar ou colar extratos reais (`.csv`, `.ofx`, `.pdf`) ou dados bancários.
- Usar apenas `data/mock-transacoes.csv` (dados fictícios) para exemplos.

## Contexto Sob Demanda
- Escopo: `docs/01-escopo-mvp.md`
- Dados e ADR: `docs/02-arquitetura-e-dados.md`
- Guia sênior: `docs/03-guia-vibe-coding-senior.md`
- Roadmap: `docs/04-roadmap-fases.md`
