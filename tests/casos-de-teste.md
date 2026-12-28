# Casos de teste e invariantes do controle financeiro

## Execução automatizada

Use Node.js 22.16 ou superior e npm na raiz do projeto. No PowerShell do Windows, substitua `npm` por `npm.cmd` se houver bloqueio de scripts. Os testes usam dados fictícios e armazenamento em memória.

```powershell
npm ci
npm run check
```

`npm ci` instala as dependências locais de desenvolvimento conforme `package-lock.json`. Repita a instalação após mudanças nesse arquivo. O comando `npm run check` encadeia a checagem estática e a suíte de execução. Para verificar somente os tipos, use `npm run typecheck`. O arquivo [contracts.types.ts](./contracts.types.ts) verifica também se o compilador continua rejeitando exemplos inválidos.

Para verificar apenas domínio e serviços, use `npm run test:unit`. A suíte inclui `tests/ui.integration.mjs`, que usa jsdom para exercitar a interface.

## Navegador real

Com o Chrome instalado e as dependências preparadas, abra um terminal PowerShell na raiz e execute `$env:PORT='8187'; npm.cmd run dev`. Em outro terminal, execute `npm.cmd run test:browser`. Para repetir no Edge, use `$env:BROWSER_CHANNEL='msedge'; npm.cmd run test:browser`. Encerre o servidor com Ctrl+C.

O Playwright usa perfis isolados e dados fictícios. A suíte mede o layout pelo DOM, interage com seletores de arquivo e verifica o download. O comprovante é gerado em memória. A câmera física e os widgets nativos requerem aparelhos reais.

## `money.js`
| Entrada | Esperado | Por que importa |
| :--- | :--- | :--- |
| `"45,90"` | `4590` | Formato brasileiro com vírgula |
| `"1.250,50"` | `125050` | Milhar com ponto + decimal com vírgula |
| `"100"` | `10000` | Número inteiro sem casas |
| `"10,5"` | `1050` | Uma casa decimal |
| `0` ou `"0,00"` | `null` (inválido para transação) | Transação zerada não entra |
| `"-10,00"` | `null` | Sinal vem do campo `type` |
| `"abc"` | `null` | Lixo digitado pelo usuário |
| `formatCents(4590)` | `"R$ 45,90"` | Formatação consistente em PT-BR |
| `formatCents(-1200)` | `"-R$ 12,00"` (ou padrão `Intl` PT-BR) | Saldo negativo legível |

## `types.js` (`validateTransaction`)
- Rejeita descrição vazia ou só espaços (`"   "`).
- Rejeita `type` fora de `"income" | "expense"`.
- Rejeita data fora do formato `YYYY-MM-DD` ou impossível (ex.: `2026-02-31`).
- Rejeita `amountCents` não-inteiro (ex.: `10.5`) ou `<= 0`.
- Rejeita `accountId` ou `categoryId` vazios.

## `ledger.js`
- Lista vazia retorna `{ incomeCents: 0, expenseCents: 0, balanceCents: 0, expenseByCategoryCents: {} }`.
- Soma de todos os valores em `expenseByCategoryCents` (despesas) é **igual** a `expenseCents`.
- `balanceCents === incomeCents - expenseCents`.
- Filtro por mês `"2026-12"` ignora transações de `"2026-11"` e `"2027-01"`.

## Fase 2 — Cadastro e histórico (verificação manual)

Use um perfil de teste com histórico vazio e dados fictícios. Em cada aba, selecione dezembro de 2026 ao abrir ou recarregar a página. Mantenha todos os tipos e categorias e use as datas do passo 1 ao repetir os cadastros.

1. Cadastre uma saída de R$ 45,90 em 02/12/2026 (Mercado, Alimentação) e uma entrada de R$ 100,00 em 01/12/2026 (Pagamento, Salário). O saldo deve passar de −R$ 45,90 para R$ 54,10.
2. Recarregue a página. Mercado deve aparecer primeiro, com sinal negativo, seguido de Pagamento com sinal positivo. Confira as datas, categorias e a conta em cada linha.
3. Tente salvar uma saída de R$ 0,00. Deve aparecer um erro e o histórico deve continuar com dois itens.
4. Com falha de gravação após o carregamento, tente cadastrar uma saída de R$ 5,00 e excluir Mercado. Cada tentativa deve exibir erro e manter os dois itens e o saldo de R$ 54,10.
5. Com a gravação restabelecida, cancele a exclusão de Mercado e confira que nada mudou. Confirme a exclusão em nova tentativa. Após recarregar, só Pagamento deve permanecer, com saldo de R$ 100,00 e saídas zeradas.
6. Exclua Pagamento. O histórico deve indicar que está vazio e os três totais devem voltar a R$ 0,00.
7. Cadastre Pagamento de R$ 100,00 na aba A e abra o app em uma segunda aba B. Na B, salve Mercado de R$ 45,90 como saída. Na A, confirme a exclusão de Pagamento. A gravação deve ser bloqueada com um aviso para recarregar. Após recarregar A, os dois lançamentos devem permanecer e o saldo deve ser R$ 54,10.

## Fase 3 — Filtros, orçamento e backup (verificação manual)

Comece com os dois lançamentos do passo 7. Adicione uma saída de R$ 10,00 em Transporte em 03/12/2026 e outra de R$ 20,00 em Alimentação em 01/01/2027.

1. Em dezembro, confira três lançamentos e saldo de R$ 44,10. Filtre por saída e Alimentação. Só Mercado deve aparecer, com saldo de −R$ 45,90. Em janeiro, o mesmo filtro deve mostrar apenas a saída de R$ 20,00.
2. Em dezembro, selecione todas as categorias e apenas entradas. O saldo deve ser R$ 100,00. O orçamento ainda deve mostrar R$ 45,90 em Alimentação e R$ 10,00 em Transporte.
3. Salve o limite de R$ 50,00 em Alimentação. Devem restar R$ 4,10. Tente salvar −1 e confira que o limite anterior permanece. Salve zero e confira excesso de R$ 45,90 e barra cheia. Salve em branco para remover o limite.
4. Volte a salvar R$ 50,00 em dezembro. Janeiro deve continuar sem limite. Exporte o JSON com filtros ativos. Remova o limite de dezembro e cancele a importação. O limite deve continuar ausente. Confirme nova importação e recarregue. Confira os quatro lançamentos entre os dois meses e o limite apenas em dezembro.
5. Em cópias separadas do arquivo, altere `schemaVersion` para 999, duplique um lançamento ou use um limite negativo. Cada importação deve indicar erro e preservar todos os dados locais.
6. Importe uma cópia válida da versão 1 sem a propriedade `budgets`, como na Fase 2. Após confirmar, confira os mesmos lançamentos e saldos, sem limites. Salve um novo limite e confira sua persistência após recarregar e selecionar o mês correspondente.
7. Abra uma segunda aba e altere um limite nela. Tente exportar na primeira aba. O app deve pedir para recarregar e impedir o download. Após recarregar, o JSON exportado deve incluir o novo limite.
8. Digite limites em Alimentação e Transporte. Salve apenas Alimentação. O foco deve retornar ao campo salvo e o valor digitado em Transporte deve continuar visível, ainda sem alterar o limite gravado.

## Fase 4 — Importação CSV

Use um perfil de teste vazio, as categorias padrão e apenas [mock-transacoes.csv](../data/mock-transacoes.csv).

1. Selecione dezembro de 2026, sem restringir tipo ou categoria. Escolha o arquivo. Confira seis lançamentos na prévia e saldo ainda zerado. Cancele e recarregue. O histórico deve continuar vazio.
2. Abra o mesmo arquivo. Confira Alimentação para o supermercado e a sugestão de Renda Extra para o trabalho freelance. Confirme os seis itens e selecione dezembro de 2026. Espere R$ 6.300,00 em entradas, R$ 2.320,30 em saídas e saldo de R$ 3.979,70.
3. Recarregue e abra o arquivo novamente. Os seis itens devem estar sinalizados como possíveis duplicatas e desmarcados. Cancele e confira que o saldo de dezembro permanece igual.
4. Em um perfil vazio, desmarque a entrada de R$ 800,00 e confirme. Confira cinco lançamentos e saldo de R$ 3.179,70 em dezembro. Na próxima prévia, apenas a entrada de R$ 800,00 deve vir marcada.
5. Altere o histórico em outra aba depois de abrir a prévia. A confirmação na primeira aba deve avisar do conflito e preservar os dados da segunda.
