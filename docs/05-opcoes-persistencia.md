# 05 — Onde guardar os dados e como usar o app no celular

**Recomendação para o MVP** — Manter o `localStorage` e verificar a restauração do backup JSON em outro perfil do navegador. Se a prioridade for abrir o app no celular sem internet, a próxima experiência pode ser uma PWA com dados locais. Se houver necessidade de compartilhar um único histórico entre dispositivos, vale avaliar uma API com SQLite.

Esta avaliação preserva a [decisão de arquitetura atual](./02-arquitetura-e-dados.md). A PWA trata da instalação e da abertura do app. A escolha do armazenamento define onde ficam os lançamentos. As duas decisões podem evoluir separadamente.

## Comparação para este projeto

| Critério | App atual | PWA com dados no aparelho | API leve com SQLite no computador |
| --- | --- | --- | --- |
| Celular | Acessa a página se o servidor estiver disponível. Cada navegador mantém sua cópia. | Pode oferecer instalação e abertura pela tela inicial. Os dados continuam locais. | Acessa o histórico do computador se a API estiver acessível e tiver controle de acesso. |
| Sem internet | Uma página já aberta pode salvar. Reabrir depende de conseguir carregar os arquivos. | Após preparar o cache, pode reabrir, cadastrar e consultar sem rede. | Pode funcionar na rede local sem internet. Sem conexão com o computador, as operações que dependem da API ficam indisponíveis. |
| Gravação | Reescreve o estado inteiro. A comparação entre abas detecta mudanças anteriores, mas duas gravações simultâneas ainda podem conflitar. | Mantém essas limitações se continuar usando `localStorage`. | Uma transação no banco pode gravar o lote inteiro ou desfazê-lo. A API precisa detectar edições concorrentes. |
| Recuperação | Limpar dados do site pode apagar o histórico. A recuperação depende do JSON exportado. | O cache da interface permite reabrir o app. O histórico ainda precisa de backup próprio. | O histórico fica no computador. Planejar cópias consistentes do banco e manter a exportação JSON. |

## Privacidade e operação

- **Hoje** — O JSON contém descrições e valores legíveis. Guarde a cópia fora do repositório e em local com acesso restrito. O CSV de extrato não inclui todos os cadastros e limites necessários para restaurar o app.
- **PWA** — Planejar uma origem HTTPS estável e um serviço de cache para HTML, CSS e módulos JavaScript. O cadastro e a importação usam `crypto.randomUUID()`, que requer um contexto seguro. Abrir um endereço HTTP da rede local no celular pode impedir essas operações. Manter extratos, backups e dados financeiros fora do cache da interface. Verificar a atualização com uma aba antiga aberta.
- **SQLite** — Uma API limitada a `localhost` no computador atende apenas o próprio computador. Antes de permitir acesso pelo celular, planejar autenticação, transporte protegido e validação no servidor. Evitar registrar descrições e valores em logs. A máquina precisa ficar disponível durante o uso.

## Como migrar sem perder o histórico

1. **Preparar uma cópia.** Pausar edições em outras abas e exportar o JSON completo. Conferir a restauração em ambiente separado seguindo os [cenários da Fase 3](../tests/casos-de-teste.md). A restauração substitui o estado local. Exportar também o destino se já tiver dados.
2. **Escolher o destino.** Para uma PWA, conferir se o navegador instalado acessa o mesmo armazenamento. Trocar protocolo, domínio ou porta muda a origem. Se a nova origem estiver vazia, restaurar a cópia. Para SQLite, importar primeiro em um banco separado, com IDs únicos, referências válidas e um limite por mês e categoria.
3. **Validar antes de substituir.** Usar o contrato de [backup](../src/services/backup.js) com `schemaVersion: 1`, incluindo arquivos antigos sem `budgets`. Interromper se houver registros rejeitados. Preservar IDs, datas e valores inteiros em centavos. Para SQLite, confirmar o lote em uma única transação.
4. **Conciliar e escolher a cópia principal.** Comparar quantidades de contas, categorias, lançamentos e limites. Conferir entradas, saídas, saldo e gastos por categoria em cada mês, sem filtros adicionais. Em caso de divergência, manter a origem como principal e investigar antes de aceitar novas edições no destino.

**Próxima decisão** — Se for preciso lançar sem rede no celular e depois conciliar com o computador, será necessário definir como sincronizar inclusões, exclusões e alterações de limites. Restaurar alternadamente o JSON em dois aparelhos pode apagar lançamentos feitos depois da última exportação.
