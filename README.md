# Controle Financeiro Pessoal

Projeto de código aberto sob a [licença MIT](LICENSE). As dependências de terceiros mantêm suas próprias licenças.

Controle receitas, despesas, cartões de crédito, orçamentos e investimentos pelo navegador. O aplicativo permite cadastrar lançamentos recorrentes, ler comprovantes em português e acompanhar o patrimônio em reais.

[Abrir o aplicativo](https://maniel-dachado.github.io/controle-financeiro/) · [Como contribuir](CONTRIBUTING.md) · [Relatar um problema](https://github.com/maniel-dachado/controle-financeiro/issues)

Você pode usar o aplicativo sem criar conta. Os dados ficam no navegador. Exporte um backup antes de limpar os dados do site ou trocar de aparelho.

## Como começar

Use Git e Node.js 24 LTS com npm.

```sh
git clone https://github.com/maniel-dachado/controle-financeiro.git
cd controle-financeiro
npm ci
npm run dev
```

Abra [http://127.0.0.1:8080](http://127.0.0.1:8080). Use sempre o mesmo endereço, incluindo porta e nome do host, para acessar o histórico local.

## Documentação do projeto

   - [docs/01-escopo-mvp.md](./docs/01-escopo-mvp.md)
   - [docs/02-arquitetura-e-dados.md](./docs/02-arquitetura-e-dados.md)
   - [docs/03-guia-vibe-coding-senior.md](./docs/03-guia-vibe-coding-senior.md)
   - [docs/04-roadmap-fases.md](./docs/04-roadmap-fases.md)
   - [docs/05-opcoes-persistencia.md](./docs/05-opcoes-persistencia.md)

## Sincronização opcional

Em **Mais → Conta e sincronização na nuvem**, crie sua conta, confirme o e-mail e entre. O projeto Supabase já vem configurado no site. Os lançamentos continuam no navegador até você usar **Enviar para a nuvem**. Em outro dispositivo, entre na mesma conta e escolha **Buscar da nuvem**. A sincronização substitui a cópia de destino inteira. Exporte um backup antes de substituir dados que deseja preservar.

Em **Investimentos**, entre na conta para consultar PETR4, VALE3, ITUB4 e MGLU3. As demais ações dependem da configuração de um token no servidor. Veja o [guia do Supabase](./supabase/README.md).

## Conciliar um pagamento de cartão

1. Registre a compra no cartão. Quando pagar o banco, localize a saída em conta importada ou cadastre uma saída pelo valor pago. Não cadastre outra saída se ela já existir.
2. Em **Início**, selecione o mês da fatura, mesmo que o pagamento tenha ocorrido depois. Em **Cartões de crédito**, abra **Conciliar pagamento** e confira conta, data, descrição e valor do débito.
3. Confirme o vínculo. Cada saída paga uma única fatura pelo valor integral do débito. Você pode vincular várias saídas à mesma fatura. Só aparecem despesas em conta até hoje, sem vínculo e dentro do valor restante.
4. Para corrigir um vínculo, abra **Conciliar pagamento** ou **Ver pagamentos** e escolha **Desfazer conciliação**. O débito volta a contar como despesa comum. Desfaça o vínculo antes de editar ou excluir o pagamento.

Com R$ 5.000 em conta e uma compra de R$ 600, o patrimônio é de R$ 4.400. Após pagar e conciliar R$ 200, o caixa passa a R$ 4.800 e a dívida cai para R$ 400. O patrimônio continua em R$ 4.400. A despesa mensal permanece no mês da fatura. O limite exibido considera apenas a fatura selecionada.

**Compatibilidade** — salve um backup antes da primeira baixa. Enquanto houver vínculos, os dados locais, backups e cópias na nuvem usam a versão 2. Atualize o aplicativo nos demais aparelhos antes de sincronizar. A versão anterior recusa esses arquivos. Após desfazer todos os vínculos, novas exportações voltam à versão 1. A conciliação é manual e não movimenta dinheiro no banco.

## Uso diário

- **Início** mostra o saldo filtrado, a evolução dos seis meses e os gastos por categoria. Toque em uma barra ou categoria para conferir detalhes.
- Em **Lançar**, use um atalho para completar descrição e categoria. Digite a data como dia/mês/ano ou use Hoje, Ontem e Calendário.
- Para salário e aluguel, marque a repetição mensal no primeiro lançamento. Ao cadastrar, abrir ou voltar ao app e restaurar um backup, ele registra as ocorrências vencidas até a data local de hoje. Em meses curtos, usa o último dia disponível e volta ao dia original no mês seguinte. Uma transação existente na mesma conta, com data, tipo, descrição normalizada e valor iguais, cobre uma ocorrência. Em **Lançar**, pule o próximo mês ou encerre a série mantendo o histórico. Excluir um lançamento já processado não encerra a série nem recria aquele mês.
- **Foto** abre a câmera ou permite escolher uma imagem. O Tesseract.js usa os arquivos instalados localmente pelo npm. A foto fica em memória e os dados sugeridos precisam de revisão. A imagem não faz parte do backup.
- **Mais** reúne o painel compacto para celular, o CSV e o backup. O endereço `?widget=1` abre o painel com o saldo oculto. Salvar o atalho no celular exige que o site esteja disponível nesse aparelho. O servidor de desenvolvimento escuta apenas no computador local. Para uso no celular, utilize uma instalação HTTPS com os recursos do leitor disponíveis na mesma origem. O atalho abre o painel ao toque e não sincroniza os dados entre dispositivos.

## Widget de saldo no celular

Em **Mais**, use **Exportar saldo do mês atual**. O arquivo contém o saldo daquele mês, sem filtros, o horário de geração e o endereço do site se estiver em HTTPS. Não contém o histórico. Transfira-o de forma privada para o celular. Para atualizar a tela inicial, faça uma nova exportação e importação.

- [Android — projeto para Android Studio](mobile/android/README.md)
- [iPhone — widget para o Scriptable](mobile/ios/README.md)

## Como usar a Fase 3

- O resumo e o histórico começam no mês atual. Use os filtros de tipo e categoria para restringir ambos. **Limpar filtros** volta ao mês atual.
- O orçamento soma todas as despesas do mês selecionado por categoria. Salve cada limite individualmente. Zero indica que qualquer gasto ultrapassa o limite. Salvar o campo em branco remove o limite.
- **Exportar JSON** inclui todas as contas, categorias, transações e limites de todos os meses. Guarde o arquivo em local privado.
- **Importar backup** substitui todos os dados locais após validação e confirmação. Exporte uma cópia antes de restaurar. Se houver registros inválidos ou duplicados, a restauração é bloqueada. Backups da Fase 2 iniciam sem limites.

## Como importar um CSV na Fase 4

1. Selecione a conta e escolha [o extrato fictício](./data/mock-transacoes.csv). O arquivo é lido localmente.
2. Confira datas, valores e categorias na prévia. O sinal do valor define o tipo. Uma linha cujo tipo informado contradiz o sinal é rejeitada.
3. Revise as possíveis duplicatas. A comparação usa data, valor em centavos e descrição normalizada, tanto no arquivo quanto no histórico. Marque uma repetição somente se ela representar outro lançamento.
4. Confirme a seleção para salvar o lote. Para ver o exemplo completo no histórico, selecione dezembro de 2026 e todos os tipos e categorias.

Use UTF-8 com cabeçalho `data;descricao;valor;categoria;tipo`. As colunas `categoria` e `tipo` são opcionais. Informe a data como `DD/MM/AAAA` ou `AAAA-MM-DD`. Ao usar vírgula como separador, coloque o valor decimal entre aspas, como `"-425,90"`.

No exemplo, a entrada de trabalho freelance vem como “Outros”. Como essa categoria padrão é de saída, a prévia sugere “Renda Extra”. Confira a sugestão antes de confirmar.

## Verificação de tipos e testes

Use **Node.js 22.16 ou superior** com npm para as verificações de desenvolvimento. O navegador executa os módulos JavaScript diretamente. Os contratos TypeScript e as ferramentas de teste ficam fora da execução do app.

Na raiz do projeto, execute `npm ci` para instalar as versões registradas no arquivo de lock. No PowerShell do Windows, use `npm.cmd` no lugar de `npm` se a execução de `npm.ps1` estiver bloqueada.

| Comando | O que verifica |
| --- | --- |
| `npm run check` | Confere os tipos e executa os testes locais do Node.js. |
| `npm run typecheck` | O TypeScript confere o JavaScript e as anotações JSDoc em `src/` com `checkJs`, sem gerar arquivos. |
| `npm run test:unit` | Regras financeiras, persistência, backup e importação CSV. |
| `npm test` | Testes locais, incluindo a integração da interface em um DOM simulado pelo jsdom. |
| `npm run test:browser` | Testes no navegador, com servidor iniciado conforme o [guia de contribuição](CONTRIBUTING.md). |

Consulte os [cenários de teste](./tests/casos-de-teste.md) para conferir o comportamento esperado e as verificações manuais. As [opções de persistência](./docs/05-opcoes-persistencia.md) registram alternativas para a evolução do armazenamento local.

## Estrutura
```text
controle-financeiro/
├── AGENTS.md              # Contrato técnico para IA (Codex/Antigravity/Claude)
├── CLAUDE.md              # Aponta para AGENTS.md
├── index.html             # Casca semântica da interface
├── data/                  # Apenas dados fictícios no Git (reais são ignorados)
├── docs/                  # Escopo, ADR, guia sênior e roadmap
├── src/
│   ├── domain/            # Regras puras (dinheiro, tipos, ledger)
│   ├── services/          # Persistência e importação (localStorage, CSV)
│   ├── styles/            # Variáveis e estilos base
│   └── ui/                # Ligação entre domínio, serviços e DOM
└── tests/                 # Testes automatizados e cenários manuais
```
