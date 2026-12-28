# Saldo mensal na tela inicial do iPhone

O widget do [Scriptable](https://scriptable.app/) mostra o mês e a hora em que o último resumo foi gerado. O saldo começa oculto. A atualização é manual, inclusive na virada do mês.

## Instalar e importar

1. Instale o Scriptable no iPhone. No Controle Financeiro, abra **Mais → Atalho no celular → Configurar no Android ou iPhone** e obtenha o [script do widget](./ControleFinanceiro.js).
2. No Scriptable, toque em **+**, cole todo o conteúdo de `ControleFinanceiro.js` e dê ao script o nome **Controle Financeiro**. Salve.
3. No navegador onde estão os lançamentos, abra **Mais → Exportar saldo do mês atual**. Salve `saldo-widget-AAAA-MM.json` em **Arquivos → No Meu iPhone**. Se o navegador usar iCloud Drive para downloads, altere o destino para armazenamento local antes de exportar. Se os dados estiverem em outro aparelho, transfira o arquivo diretamente, por exemplo, via AirDrop.
4. Execute o script dentro do Scriptable. Toque em **Importar resumo JSON** e selecione apenas o arquivo de saldo. O backup completo do aplicativo é incompatível.
5. Confira o mês. Escolha **Salvar sem link** ou, se reconhecer o endereço HTTPS exibido, **Salvar com link**. Confira a prévia.
6. Mantenha pressionada uma área vazia da tela inicial do iPhone, escolha **Editar → Adicionar Widget**, procure **Scriptable** e adicione o tamanho pequeno. Em algumas versões do iOS, o botão de adicionar aparece como **+**.
7. Mantenha o widget pressionado e escolha **Editar Widget**. Em **Script**, selecione **Controle Financeiro**. Deixe **Parameter** vazio para ocultar o saldo ou digite `mostrar` para exibi-lo. Para voltar a ocultar, apague o parâmetro.

## Atualizar, abrir e apagar

- Para atualizar, repita os passos 3 a 5. O iOS controla quando a tela inicial redesenha o widget. Confira **Resumo gerado em**, que mostra o horário local da exportação.
- Com o link habilitado, tocar no widget abre o endereço do app com `?widget=1`. O navegador precisa ter acesso ao app. A abertura usa os dados do próprio navegador e não importa o saldo de volta. Sem link, vale a ação configurada no Scriptable.
- Para remover a cópia local, execute o script e escolha **Apagar resumo local**. Apague também os arquivos exportados em **Arquivos** se não precisar mais deles.

## Privacidade

O resumo contém o saldo em centavos, o mês, o instante de geração e, quando disponível, o endereço HTTPS do app. Ocultar o saldo altera apenas a exibição. O JSON continua legível. O script armazena o resumo com `FileManager.local()`, sem chamada de rede ou sincronização própria. A abertura opcional do app transmite apenas a solicitação de navegação ao endereço confirmado. Nenhum valor financeiro é acrescentado ao link.

Consulte as referências oficiais sobre [seleção de documentos](https://scriptable.app/docs/reference/documentpicker/), [armazenamento local](https://scriptable.app/docs/reference/filemanager/), [parâmetros](https://scriptable.app/docs/reference/args/) e [toque no widget](https://scriptable.app/docs/reference/listwidget/).
