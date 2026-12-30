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

## Equipe Codex para a v2

Leia [plano](docs/v2/README.md), [contratos](docs/v2/engenharia.md) e [fila](docs/v2/entregas.md) conforme a tarefa. O agente principal coordena, escolhe a menor entrega, delimita arquivos e responde pela integração. Use Sol como coordenador quando disponível.

| Perfil em .codex/agents | Modelo solicitado | Quando acionar |
|---|---|---|
| produto | GPT-6.2 Sol | Evidência, fluxo, métricas e critérios de aceite |
| experiencia | GPT-6.2 Sol | Interface, acessibilidade e testes de uso |
| contabilidade | GPT-6.3 Astra | Reconciliação, migração, eventos e invariantes monetárias |
| conexoes | GPT-6.3 Astra | Integração entre parceiro, servidor, banco e permissões |
| mercado | GPT-6.2 Sol | Posições, atualizações de preço e relógios de mercado |
| testes | GPT-6 Luna | Cenários repetitivos com resultado bem definido |
| revisao | GPT-6.3 Astra | Revisão independente de riscos entre módulos |

### Rotina para uma tarefa aprovada

1. Verifique branch, mudanças locais, issue e PRs em andamento. Se faltar aceite, peça ao perfil produto uma proposta. Antes de mudar arquitetura ou regras de dinheiro, apresente plano curto e aguarde confirmação do mantenedor, salvo se já registrada para aquele escopo.
2. Use apenas os perfis necessários. Peça a testes a reprodução e a um especialista a implementação. Atribua um único responsável por arquivo. Se dependerem do mesmo contrato, execute em sequência. Use dados inventados em testes e apenas o CSV fictício indicado acima para importações.
3. Integre o diff, revise dependências e execute npm run check. Para UI, suba o servidor e rode a suíte de navegador indicada na fila. Inclua comandos, resultados, arquivos afetados e limitações. Não use endpoints reais, segredos ou dados pessoais.
4. Acione revisao em modo leitura sobre o diff integrado. Corrija achados bloqueantes e repita testes. Sem revisor disponível, marque revisão pendente. Não declare revisão independente feita pelo próprio autor.
5. Prepare um PR pequeno com critério, evidência, risco e reversão. Publique rascunho somente com autorização explícita no repositório e destino certos. Não faça merge, deploy ou alterações em produção.

Os perfis TOML dependem do cliente, plano e modelos habilitados. Confira /model antes do uso. Se faltar um modelo, adapte o perfil a outro disponível e documente a troca. Se faltar suporte a subagentes, use os papéis sequencialmente e peça revisão humana.
