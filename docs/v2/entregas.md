# Operação de desenvolvimento

## Testar a primeira entrega

Abra Início e expanda “Quanto sobra até o próximo recebimento?”. Selecione uma data de hoje até 365 dias à frente e informe o restante das faturas sem repetir saídas já registradas. A reserva é opcional. A estimativa usa todas as contas e ignora filtros e receitas futuras. Confira se a lista inclui as recorrências esperadas. Recarregar apaga os campos da simulação.

O modelo de CI em controle-check.yml.example está inativo. Para habilitá-lo após revisão, um mantenedor com permissão de workflows pode copiá-lo para .github/workflows/controle-check.yml.

Abra docs/v2/demo.html diretamente no navegador. Nenhuma etapa requer banco conectado. Depois, no clone com Node 24, execute `npm ci` e `npm run check`. Para alterações em telas do app, execute `npm run dev` e em outro PowerShell rode `$env:SITE_URL='http://127.0.0.1:8080/'` e `npm run test:browser` com Chrome instalado. A suíte existente cobre a v1. O protótipo tem testes manuais abaixo. A CI proposta roda tipos e testes Node em pull requests, sem tokens bancários.

## Fila ordenada

Cada linha delimita uma entrega. Dividir se envolver mais de uma mudança de comportamento. A prioridade é remover risco financeiro antes de ampliar cobertura. O mantenedor aprova os critérios em cada issue.

| ID | Responsável | Entrega e aceite verificável | Depende de |
|---|---|---|---|
| 00 | coordenador | Incorporar plano, perfis, protótipo, modelo de CI e teste de caracterização. O simulador local antecipa parte da entrega 05 sem alterar os dados salvos. | revisão do pacote |
| 01 | testes | Construir cenário v1 de backup e restauração com compra, recorrência e investimento. Duas leituras preservam IDs e totais. | 00 |
| 02 | produto | Registrar decisão de corte, passivo inicial, baixa parcial e critérios de migração com o exemplo de engenharia. | 01 e mantenedor |
| 03 | contabilidade | Implementar liquidação parcial isolada atrás de configuração desativada. Pagamento de 200 preserva patrimônio de 4.400. | 02 aprovado |
| 04 | contabilidade | Parear Pix próprio e aporte. Não alterar resultado mensal. Duplicatas ambíguas ficam abertas. | 03 |
| 05 | experiencia | Entregar Hoje com detalhamento, déficit, ocultação e estado parcial usando dados locais. | 04 e teste de uso |
| 06 | conexoes | Criar tabelas, políticas e versões em ambiente descartável. Testar dois usuários e conflito entre aparelhos. | decisão de arquitetura |
| 07 | conexoes | Adaptador simulado com revogação e duas páginas. Repetir webhook e falhar na segunda página sem perder dados. | 06 |
| 08 | experiencia | Fila de revisão integrada com prévia e desfazer persistente. Conservar compras iguais legítimas. | 05 e 07 |
| 09 | conexoes | Primeiro banco em sandbox. Validar fluxo de consentimento, saldo inicial, expiração e recuperação. | 08 e cobertura confirmada |
| 10 | mercado | Importar custódia simulada e reconciliar operação fracionária sem somar posição e lotes. | 07 |
| 11 | conexoes | Primeira corretora em sandbox. Comparar posição por ativo e data, destacar histórico incompleto. | 10 e cobertura confirmada |
| 12 | mercado | Mostrar preços datados e atraso. Simular queda, fechamento e preço ausente. | 10 |
| 13 | mercado | Feed licenciado por usuário, reconexão e medida de latência. Sem contrato, manter 12. | 12 e licença |
| 14 | contabilidade | Ensaio de migração e reversão com diferença explicada por conta. Proibir perda silenciosa. | 09, 11 e 12 |

## Cadência sugerida

Duas vezes por semana, segunda e quinta às 10h de São Paulo, iniciar uma sessão Codex no clone atualizado com o texto abaixo. O arquivo Markdown orienta o trabalho quando há uma sessão. Para execução recorrente, cadastrar o texto em um agendador com acesso ao clone, GitHub e permissões definidas pelo mantenedor. Não há agendamento ou publicação neste pacote.

> Leia AGENTS.md e docs/v2/entregas.md. Use os subagentes relevantes. Examine issues com a etiqueta codex-ready e os PRs abertos. Primeiro resolva feedback do PR em andamento. Sem PR aberto, selecione somente a primeira issue aprovada com dependências concluídas. Crie uma branch codex/ID-resumo a partir de main atualizada em diretório limpo. Implemente a menor fatia, rode as verificações, obtenha revisão independente e preencha o modelo de PR. Com autorização de publicação já registrada para este repositório, envie a branch e abra um único draft vinculado à issue. Sem autorização, entregue diff e texto localmente. Sem tarefa elegível, encerre informando o bloqueio. Nunca faça merge.

O mantenedor cria a etiqueta e vincula cada ID à issue correspondente. Um PR aberto por vez reduz conflitos para uma equipe pequena. Medir tempo até revisão, regressões e defeitos de conciliação. Não gerar alterações cosméticas para cumprir calendário.

**Primeira issue pronta para uso** — “Preservar lançamentos após restaurar backup”. Em tests, gerar dados fictícios em memória. Exportar, restaurar em estado vazio e restaurar novamente. Comparar IDs, contagem, fatura mensal e patrimônio com o original. Incluir versão inválida e provar que o estado anterior permanece intacto. Nenhuma mudança de regra. Rodar npm run check e registrar resultado.

## Conferir o protótipo

Com saldo inicial de R$ 4.300, a simulação retém uma previsão adicional de R$ 120 em revisão. O valor livre começa em R$ 2.080. Vincular os dois registros libera a previsão e eleva o valor a R$ 2.200. Desfazer retorna ao início. Manter separados conserva a previsão. O preço da carteira tem atraso explícito. Recarregar restaura os dados fictícios.

## Escolha de modelos

A [orientação oficial sobre subagentes](https://developers.openai.com/codex/subagents) e o [catálogo do Codex](https://developers.openai.com/codex/models) fundamentam a divisão. Sol cuida de implementação e verificação geral. Astra recebe investigação entre serviços, cálculos e revisão de alto impacto. Luna fica com tarefas repetitivas delimitadas. Essa distribuição é uma proposta de custo e risco, sem benchmark no projeto. Reavaliar após cinco PRs com duração, custo e falhas por perfil.
