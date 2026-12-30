# Controle Financeiro • plano de reconstrução

**Decisão proposta** — desenhar do zero a experiência de quem recebe em um banco, paga cartão em outro e investe numa corretora. Migrar o motor aos poucos. A primeira tela deve responder “Quanto ainda posso comprometer até o próximo pagamento e o que pode mudar essa conta?”.

[Experimentar com dados fictícios](demo.html) · [Plano técnico e migração](engenharia.md) · [Fila de PRs e operação](entregas.md) · [Agentes](../../AGENTS.md)

## O que existe

Leitura da [revisão 780970a](https://github.com/maniel-dachado/controle-financeiro/tree/780970a91682e9f815454ddad2ed915b45084c00). O README e os testes descrevem mais recursos do que o escopo inicial em docs/01. A linha de base local passou em npm run check com 83 testes. Isso não certifica serviços externos.

| Evidência no código | Consequência para o novo produto |
|---|---|
| src/domain/contracts.ts aceita income e expense. O meio de pagamento distingue conta e cartão. | Criar eventos próprios para transferência, aporte e liquidação antes de importar as duas pontas de um Pix. |
| src/domain/net-worth.js soma todas as despesas de cartão como passivo. month filtra a fatura. asOfDate vai para a carteira, sem corte do caixa. | Uma baixa lançada como despesa pode descontar duas vezes. Separar competência, caixa e saldo devedor. Especificar data de corte. |
| README e src/services/supabase-client.js descrevem o fluxo manual de envio e leitura. O destino é substituído por inteiro. | Manter restauração explícita e separar a sincronização incremental entre aparelhos. |
| src/services/market-data.js usa cache de cinco minutos. supabase/functions/market-quotes autentica e busca preços. | Aproveitar o adaptador para consulta pontual. Medir atraso na origem antes de oferecer tempo real. |
| src/domain/recurring.js, cards.js, investimentos em investments.js, CSV, backup, OCR e widgets | Preservar regras e formatos em testes de compatibilidade. Manter a versão atual utilizável até haver paridade. |

## Oportunidade e limites da pesquisa

Os relatos abaixo são sinais individuais. Não medem prevalência, nem provam que os problemas continuam ou que nenhuma aplicação os resolveu.

| Sinal público | Hipótese a testar | Teste observável |
|---|---|---|
| [Cliente do Mobills relata parcelas duplicadas e dificuldade para apagar](https://www.reclameaqui.com.br/mobills-educacao-financeira/meu-mobills-registra-lancamentos-duplicados-e-nao-apaga-despesas_usW22N1JWh1B6avU/) | A pessoa precisa poder explicar e desfazer uma associação entre lançamento manual e importado. | Mostrar duas compras iguais e uma repetição de importação. A pessoa mantém ambas as compras e remove só a repetição? |
| [Cliente do Kinvo relata divergência de preço médio por precisão](https://www.reclameaqui.com.br/kinvo/demora-no-atendimento-e-divergencia-no-calculo-do-preco-medio-de-ativos-na-plataforma-kinvo_2lUdu_uMkxol3Wyy/) | Mostrar operações, taxas, precisão e fonte ajuda a localizar uma diferença sem abrir chamado. | Dar um ativo com custo unitário de quatro casas. Pedir que encontre o arredondamento e reconstrua o custo. |
| [Organizze já importa transações e explica limites de lançamentos futuros](https://ajuda.organizze.com.br/hc/pt-br/articles/34229891699475-O-que-%C3%A9-a-Conex%C3%A3o-Banc%C3%A1ria-no-Organizze) | Unir agenda planejada e pagamentos confirmados pode reduzir a conferência manual. | Apresentar aluguel previsto e débito efetivado. Verificar se a pessoa sabe quanto sobrou e por quê. |

**Aposta de diferenciação** — de qualquer total, abrir a memória de cálculo, localizar a fonte e corrigir uma divergência com prévia do impacto e desfazer. Comparar a mesma tarefa em Mobills, Organizze, Kinvo e na planilha do participante. Registrar versão, plano, tempo, erros e etapas. Usar “não verificado” quando faltar acesso. Só comunicar vantagem após comparação reproduzível.

## Experiência proposta

1. **Entrada** — experimentar sem conta, importar arquivo ou conectar via consentimento. Explicar dados lidos, finalidade, validade e desconexão. Pedir data do próximo recebimento e reserva que o usuário quer preservar. Permitir pular.
2. **Hoje** — exibir caixa confirmado, compromissos até a véspera do recebimento e reserva. Um toque abre a conta. Indicar se há saldo defasado. Salário esperado, limite de crédito e carteira ficam fora do disponível.
3. **Revisão** — ordenar dúvidas pelo impacto financeiro. Mostrar origem, data, motivo da sugestão, saldo antes e depois. Vincular, manter separado ou adiar. Uma decisão pode ser desfeita.
4. **Carteira** — separar evolução por aporte, retirada e valorização. Mostrar horário da posição e do preço separadamente. Cada ativo abre lotes e histórico. Preço indisponível deixa o total parcial.
5. **Conexões** — por instituição, mostrar cobertura, última tentativa, último sucesso, erro acionável e revogação. Preservar cadastro manual, CSV e botão de lançamento rápido.

No celular, navegação inferior e ações ao alcance do polegar. No desktop, lista e detalhe lado a lado. Usar contraste AA, foco visível, moeda pt-BR, texto além de cor e opção de ocultar valores. Sem conexão, mostrar a data da cópia e suspender ações que exijam confirmação remota.

## Validação antes de gastar com provedores

- Recrutar oito pessoas que conciliam pelo menos duas instituições e uma carteira. Pedir que descrevam a última divergência, consequência, frequência e solução usada. Não coletar extratos, credenciais nem gravações de saldo.
- Usar casos fictícios e alternar a ordem entre a ferramenta atual e o protótipo. Medir tempo até explicar o disponível, desfazer um vínculo e perceber preço atrasado. Registrar desistências.
- Critérios propostos para avançar ao piloto — ao menos 6 de 8 explicam o saldo sem ajuda em 90 s, ninguém interpreta valor desatualizado como garantido e ao menos 4 relatam conferência manual recorrente. Se falhar, revisar linguagem e fluxo antes da integração.
- No piloto de quatro semanas, acompanhar retorno semanal, tempo até primeira conciliação, correções por 100 importações e custo por conexão ativa. Qualquer fusão indevida confirmada suspende a regra. Coletar apenas contagens agregadas com consentimento.
- Testar gratuito local e assinatura para sincronização e monitoramento. Levantar custo de agregador, licença por usuário e suporte antes de propor preço. Validar disposição de pagamento separadamente da satisfação com a tela.
