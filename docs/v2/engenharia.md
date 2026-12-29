# Arquitetura proposta para o piloto brasileiro

O escopo inicial é leitura em BRL. Os bancos e corretoras do titular ainda precisam ser identificados. Pagamentos, ordens, aconselhamento, apuração fiscal e custódia ficam fora do piloto. Esta proposta depende de aprovação do mantenedor antes de alterar regras ou arquitetura.

## Caminho de um dado

```text
Banco / corretora → parceiro Open Finance → função de entrada → fila durável no Postgres
                                                                  ↓
CSV e manual → prévia → normalização → eventos de origem → conciliação → diário contábil
                                                                          ↓
Web responsiva ← consultas por usuário ← caixa, faturas, projeções, posições
       ↑                                                      ↑
       └─ SSE autorizado ← distribuidor de preços ← feed licenciado
```

Manter módulos ES e testes existentes. Adotar TypeScript primeiro nos contratos novos. Usar Supabase Auth, Postgres e funções para sessões curtas, callback e consultas. Um processo persistente separado assume a fila e o streaming quando necessários. Manter o modo local independente. Evitar credenciais de parceiro no navegador, no Android ou no repositório.

### Conexões somente leitura

1. Preencher uma linha por instituição com o titular. Começar pela que concentra a renda e pela corretora principal. Comprovar em sandbox e depois em piloto autorizado.

   | Instituição | Função | Dados que precisam ser comprovados | Janela e atraso | Situação |
   |---|---|---|---|---|
   | Banco A | Caixa | saldo disponível sem limite, transações, IDs e estornos | medir | pendente |
   | Banco B | Cartão | compras, parcelas, faturas, pagamentos parciais | medir | pendente |
   | Corretora C | Custódia | posições, operações, custos, proventos e eventos | medir | pendente |

2. Avaliar parceiro participante do ecossistema. [Banco Central](https://bcb.gov.br/estabilidadefinanceira/entender-open-finance) e [conectores Open Finance da Pluggy](https://v1.docs.pluggy.ai/docs/open-finance-regulated) são referências iniciais. Confirmar o responsável regulado, escopo contratado, cobertura por instituição, preço por vínculo, histórico recuperável, limites e revogação. A documentação de um produto não garante disponibilidade em cada banco. Se faltar cobertura, oferecer arquivo e cadastro manual com origem explícita.
3. Backend inicia sessão curta vinculada ao usuário e à finalidade. Validar retorno e estado de uso único. Autenticação ocorre na instituição. Registrar consentimento, escopo e validade. Oferecer revogar, exportar e excluir como ações distintas. Bloquear novos trabalhos imediatamente após revogação, inclusive os em andamento antes do commit.
4. Adaptador por parceiro com startConsent, listAccounts, listTransactions, listBills, listPositions, listOperations e revoke. Declarar capacidades ausentes. Validar autenticidade de notificações conforme contrato, persistir identificador e enfileirar. Buscar dados pela API autenticada. Revalidar vínculo, paginar e gravar cursor na mesma transação dos eventos. Repetir com espera crescente e limite, isolar falhas permanentes e reprocessar sem duplicar. Consultar periodicamente para recuperar notificações perdidas.
5. Antes de dados reais, revisar LGPD com responsável competente, finalidade, base legal, retenção por classe, operadores, incidentes e direitos. Segredos em cofre do servidor, permissões mínimas, logs sem payload, saldos, descrições ou tokens. RLS por titular em toda tabela e view exposta, FKs compostas com titular, políticas de escrita e leitura e testes entre dois usuários. Credencial privilegiada só no servidor com verificação independente de propriedade.

### Contratos e invariantes

| Entidade | Campos essenciais além do titular | Regra |
|---|---|---|
| connection | id, provider, consentRef, status, expiresAt, lastSuccess, cursor | Estado ativo, expirado, revogado ou degradado. Cursor por recurso. |
| source_event | connectionId, resourceId, externalId, revision, occurredAt, bookedOn, receivedAt, status | Unicidade por titular e chave da fonte com revisão. Uma retificação substitui o efeito anterior por reversão rastreável. |
| match | sourceIds, reason, decision, actor, version | Associar evidências sem apagar originais. Desfazer cria nova decisão. |
| journal e posting | id, effectiveDate, currency, account, signedCents, sourceRef | Soma zero por evento e moeda. Validar inteiro seguro antes de converter para JS. |
| commitment | dueOn, remainingCents, settlementRefs, state | Baixa parcial mantém só o restante. Vencidos em aberto continuam visíveis. |
| operation e position | custodian, instrumentId, quantity, unitPrice, feesCents, asOf | Quantidades e preços unitários decimais exatos em strings e NUMERIC. Registrar arredondamento só na liquidação monetária. |
| quote | instrumentId, venue, currency, source, marketAt, receivedAt, price, entitlement | Identidade estável por mercado. Rejeitar atualização mais antiga. |

Data civil do extrato para competência, instantes UTC e exibição em America/Sao_Paulo. Usar saldo de abertura reconciliado mais movimentos posteriores ou saldo bancário no corte. Nunca somar novamente movimentos já cobertos pelo saldo. Se a instituição incluir bloqueios, explicitar qual saldo foi usado.

**Exemplo de teste em reais** — caixa inicial de 5.000. Compra de 600 no cartão aumenta despesa e passivo. Patrimônio cai para 4.400. Pagamento parcial de 200 reduz caixa para 4.800 e dívida para 400. Patrimônio segue 4.400. Pix próprio de 300 só muda a distribuição entre contas. Aporte de 500 troca caixa por investimento. Com 4.300 em caixa, 400 de fatura restante, aluguel de 1.200 e reserva de 500, sobram 2.200. Se faltar dinheiro, mostrar déficit com sinal.

- Repetição com mesmo ID e revisão é inócua. Mesmo valor e data com IDs diferentes podem ser duas compras. Sem chave estável, propor vínculo para revisão. Um status pendente que vira confirmado não pode gerar nova despesa. Quando IDs mudarem, exigir evidência ou revisão.
- Pix próprio exige titularidade, pontas compatíveis e correlação inequívoca. Pareamento duvidoso fica pendente. Pagamento de cartão liquida passivo. Estorno referencia a compra. Juros são despesa separada. Para parcelados, distinguir dívida total e parcelas que vencem no horizonte.
- Posição importada é fotografia para conferência. Não somar a fotografia aos lotes reconstruídos. Se faltar histórico, exibir custo desconhecido. Tratar desdobramento, amortização, dividendos e mudança de código antes de atribuir diferenças a retorno. Comparar saldo e custódia por instituição no mesmo corte.

### Preços e atualização

A [B3 diferencia distribuição em tempo real e com atraso](https://b3.com.br/pt_br/market-data-e-indices/servicos-de-dados/market-data/distribuidores/perguntas-frequentes/). Verificar permissões de redistribuição, exibição, cache e usuários com o fornecedor. A consulta atual pode atender ao piloto com horário explícito. Atualizar a tela mais vezes não reduz o atraso contratado.

- Para ações líquidas, conectar feed licenciado ao processo persistente, agrupar assinaturas autorizadas e publicar deltas via SSE autenticado. Fornecer snapshot na abertura e após lacuna de sequência. Desligar assinatura ao perder permissão. Medir separadamente origem → servidor e servidor → tela. Meta inicial p95 inferior a 2 s no segundo trecho durante pregão.
- Guardar horário do negócio, recebimento e estado do mercado. Usar heartbeat para saúde do canal. Distinguir sem negócio recente, atrasado, fechado e indisponível. Em queda, manter último preço datado e suspender alertas. Sem preço, sinalizar cobertura parcial e nunca preencher com zero.
- Fundos usam data da cota publicada. Renda fixa exibe critério e data de marcação ou estimativa contratual. Separar preço intradiário de posição de custódia possivelmente diária. Começar com lista acompanhada e alertas internos deduplicados por cruzamento de limite.

## Migração reversível

1. Preservar a v1 e exportar backup versionado sob controle do usuário. Testar com dados sintéticos e sem escrever na origem. Mapear IDs antigos, recorrências, cartões, ativos e categorias. Não presumir quitação passada.
2. Importar em área isolada por lote idempotente. Comparar contagens, caixa, faturas e posições por período. Mostrar diferenças específicas, inclusive a mudança de passivo, e bloquear promoção se houver diferença sem explicação.
3. Rodar leituras em paralelo com uma única origem de escrita. Testar concorrência de dois dispositivos com revisão esperada, conflito explícito e exclusões versionadas. Validar restauração, exportação, OCR e widgets.
4. Ativar por usuário depois da revisão. Em falha, pausar escrita e ingestão, preservar eventos novos, voltar à leitura anterior e reconciliar o delta antes de liberar escrita. Não sobrescrever a base nova com um backup antigo.
