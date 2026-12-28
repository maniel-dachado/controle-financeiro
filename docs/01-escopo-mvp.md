# 01 — Escopo do MVP (Controle Financeiro Pessoal)

## 1. Problema
Quero saber de forma rápida e confiável:
- Quanto entrou e quanto saiu da minha conta no mês;
- Qual é o meu saldo atual (sem depender só de olhar o extrato);
- Para onde está indo meu dinheiro (categorias);
- Quanto ainda posso gastar em cada categoria antes de estourar o orçamento mensal.

## 2. Escopo do MVP (o que ENTRA agora)
1. **Lançamento manual de transações** (`income` = entrada, `expense` = saída): data, descrição, valor em R$, categoria e conta.
2. **Lista com filtros básicos**: filtrar por mês (`YYYY-MM`), tipo (entrada/saída) e categoria.
3. **Resumo do mês**: total de entradas, total de saídas, saldo do período e gasto por categoria.
4. **Categorias simples**: fixas iniciais (ex.: Moradia, Alimentação, Transporte, Lazer, Saúde, Assinaturas, Salário, Outros).
5. **Persistência local segura no navegador** (`localStorage`) + **Exportar/Importar JSON** (backup manual).

## 3. Fora de Escopo (por enquanto — disciplina de sênior!)
> Regra de ouro: tudo que não resolve a dor principal agora vira dívida técnica se entrar cedo demais.
- Login/autenticação multiusuário ou nuvem;
- Conexão automática com banco (Open Finance);
- Cartão de crédito com parcelamento complexo/fatura fechada;
- Investimentos, cripto ou câmbio multimoeda;
- Gráficos sofisticados antes de o cálculo estar 100% correto.

## 4. Regras de Negócio Inegociáveis (Invariantes)
- Todo valor monetário é salvo como **inteiro em centavos** (`amountCents > 0`). O sinal vem do campo `type` (`income` ou `expense`).
- Não permitir transação com valor zero, negativo, `NaN`, data inválida ou descrição vazia.
- `saldo = soma(entradas) - soma(saídas)`.
- A soma dos gastos por categoria deve bater **exatamente** com o total de despesas do mesmo mês.
- Toda importação de backup valida `schemaVersion` e ignora/reporta linhas inválidas sem corromper os dados existentes.

## 5. Critérios de Aceite (como saber que o MVP terminou)
- [ ] Consigo cadastrar uma entrada e uma saída e ver o saldo atualizar na hora.
- [ ] Ao recarregar a página, os dados continuam salvos.
- [ ] Consigo filtrar por mês e ver apenas transações daquele mês no resumo e na lista.
- [ ] Consigo excluir uma transação e o saldo recalcula corretamente.
- [ ] Consigo exportar um backup `.json` e restaurá-lo após limpar os dados.
- [ ] Casos inválidos (valor vazio, negativo, letras no valor) exibem erro claro sem salvar lixo.
