# 04 — Roadmap em Fatias Verticais

Cada fase deve caber em **1 sessão curta** (<= ~25 turnos). Ao terminar cada fase: revise, entenda o código e faça commit.

## Fase 0 — Fundação & Git (Você + IA)
- [ ] Instalar **Git** e inicializar o repositório (`git init`, primeiro commit).
- [ ] Revisar `docs/01-escopo-mvp.md` e ajustar categorias para a sua realidade.
- [ ] Entender `src/domain/money.js` e `src/domain/types.js`.

## Fase 1 — Domínio Puro (sem mexer em visual)
- [x] Conferir `parsePositiveBrlToCents` com valores como `"10"`, `"10,5"`, `"1.250,90"`, `"-5"`, `"abc"`.
- [x] Conferir `summarizeTransactions` (total entradas, saídas, saldo e agrupamento por categoria).
- [ ] Checkpoint: você consegue explicar por que `src/domain/` não usa `document` nem `localStorage`.

## Fase 2 — CRUD Mínimo + Persistência
- [x] Formulário de nova transação conectado a `validateTransaction` + `saveState`.
- [x] Lista de transações com botão excluir e recálculo automático do saldo.
- [x] Tratamento visual de erro quando o input for inválido.

## Fase 3 — Filtros, Mês & Orçamento
- [x] Seletor de mês (`YYYY-MM`) e filtro por categoria/tipo.
- [x] Resumo de gastos por categoria + meta mensal (`Budget`) com barra de progresso simples (CSS puro).
- [x] Exportação e restauração de backup JSON com validação e confirmação.
- [ ] Verificar manualmente a restauração e os demais [cenários da Fase 3](../tests/casos-de-teste.md).

## Fase 4 — Importação de Extrato CSV (Dados Sujos!)
- [x] Evoluir `src/services/csv-parser.js` usando **apenas** `data/mock-transacoes.csv`.
- [x] Lidar com separador `;` ou `,`, vírgula decimal, linhas em branco e **detecção de duplicatas**.
- [x] Mostrar prévia e salvar somente as linhas selecionadas após confirmação.
- [x] Executar a suíte automatizada com o CSV fictício, incluindo prévia, seleção parcial, reimportação e conflitos entre abas.
- [ ] Conferir o seletor de arquivo e a apresentação da prévia em navegador real com os [cenários manuais](../tests/casos-de-teste.md).

## Fase 5 — Qualidade & Evolução Profissional (Opcional)
- [x] Automatizar os principais cenários das Fases 1 a 3 com Node.js e DOM simulado.
- [x] Migrar os contratos de dados para TypeScript e configurar a checagem estrita dos módulos JavaScript.
- [x] Manter JavaScript executável diretamente no navegador e verificar os contratos TypeScript com `npm run check`, sem etapa de compilação para uso do app.
- [x] [Avaliar SQLite local e PWA para uso no celular](05-opcoes-persistencia.md).
