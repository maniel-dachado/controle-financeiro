# Controle Financeiro para Android

O APK para Android 8 ou superior abre o aplicativo em uma WebView com arquivos locais. Os dados ficam separados do navegador. Para transferir lançamentos, exporte um backup JSON pelo menu **Mais** do site e importe-o no aplicativo. O resumo do widget é um arquivo separado.

## APK de teste no Windows

Na raiz do projeto, instale as dependências com `npm ci`. Configure `JAVA_HOME` para o JDK 17 e `ANDROID_HOME` para o SDK com plataforma 35 e Build Tools 35.0.0. Execute `.\mobile\android\build-debug.ps1` no PowerShell. Transfira `mobile/android/build/Controle-Financeiro-debug.apk` para o aparelho e abra o arquivo para instalar. A chave de teste fica em `%USERPROFILE%\.android\controle-financeiro-debug.jks`. Preserve-a para assinar atualizações de teste.

## Abrir e instalar

1. Abra a pasta `mobile/android` no Android Studio. Use o JDK 17, o Android SDK 35 e o Gradle 8.9. O projeto usa o Android Gradle Plugin 8.7.3.
2. O repositório não inclui Gradle Wrapper. Nas configurações de Gradle do Android Studio, escolha uma instalação local do Gradle 8.9. Para gerar um wrapper local, também é possível rodar `gradle wrapper --gradle-version 8.9` nesta pasta com o Gradle instalado.
3. Sincronize o projeto, conecte o aparelho ou selecione um emulador e execute a configuração do módulo `app`. A primeira sincronização requer acesso aos repositórios do Gradle e do Google.

## Usar o widget

1. Em **Mais** no site, exporte o resumo para o widget. Transfira o JSON de forma privada para o celular. Ele contém dados legíveis.
2. No aplicativo, toque em **Importar resumo para o widget** e depois em **Importar resumo**. Escolha o arquivo pelo seletor do Android. Confira o mês e o endereço antes de confirmar. Use somente arquivos de origem conhecida.
3. Mantenha pressionado um espaço livre na tela inicial, escolha **Widgets** e adicione **Saldo mensal**. Aumente a área do widget caso sua configuração de fonte corte o texto.
4. Toque em **Mostrar** ou **Ocultar**. A preferência é compartilhada entre os widgets e o saldo volta a ficar oculto em cada importação. Enquanto estiver visível, qualquer pessoa que veja a tela inicial poderá ler o saldo.
5. Toque na área do saldo para abrir o painel compacto no navegador pelo link HTTPS. Sem endereço válido, o toque abre o importador. O navegador consulta os próprios dados locais, que podem ser diferentes do resumo.
6. Ao alterar os lançamentos ou virar o mês, exporte e importe novamente. A data exibida é a geração do arquivo no fuso do aparelho. O botão **Apagar resumo local** remove a cópia usada pelos widgets e preserva o arquivo de origem.

## Formato e privacidade

O seletor fornece acesso ao arquivo escolhido. O app não solicita permissões de rede ou de armazenamento amplo. Guarda os dados do resumo em preferências privadas, excluídas do backup do app. O original permanece sob responsabilidade de quem o exportou.

O importador aceita JSON UTF-8 de até 8 KiB, rejeita campos extras ou repetidos e exige os seis campos abaixo. Exemplo fictício.

```json
{
  "schemaVersion": 1,
  "kind": "finance-widget",
  "month": "2026-12",
  "balanceCents": -4590,
  "updatedAt": "2026-12-27T12:00:00.000Z",
  "appUrl": null
}
```

O saldo é um inteiro seguro em centavos. O endereço pode ser nulo ou uma string. Um endereço HTTPS válido sem credenciais é convertido para o caminho do painel com `?widget=1`, descartando parâmetros e fragmentos anteriores. Não há envio do saldo na URL.

## Conferência manual com dados fictícios

- Verifique a orientação de importação antes de escolher o primeiro arquivo.
- Importe o exemplo, confira o mês e a data, revele o saldo e verifique o valor negativo de R$ 45,90. O toque no saldo deve abrir o importador.
- Importe outro resumo com a URL HTTPS do seu site. Confira o destino na confirmação e verifique a abertura do painel. O valor deve voltar a ficar oculto.
- Cancele a seleção e tente arquivos com versão incorreta, mês inválido e valor fracionário. O resumo anterior deve permanecer.
- Adicione uma segunda instância, alterne a visibilidade e apague o resumo local. Confira ambas as instâncias.
