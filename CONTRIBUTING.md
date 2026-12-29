# Como contribuir

Para sugerir uma melhoria ou relatar um erro, abra uma [issue](https://github.com/maniel-dachado/controle-financeiro/issues). Descreva os passos, o resultado esperado e o que aconteceu. Use exemplos fictícios. Nunca anexe extratos, comprovantes pessoais, backups, credenciais ou tokens.

## Preparar uma alteração

1. Faça um fork e clone sua cópia. Instale as dependências conforme o [README](README.md).
2. Crie uma branch a partir de `main`. A branch `gh-pages` contém somente os arquivos publicados.
3. Mantenha regras financeiras em `src/domain`, acesso a dados em `src/services` e eventos da interface em `src/ui`. Use centavos inteiros para valores em reais.
4. Acrescente um teste que reproduza o cenário. Para testar importações, use [o CSV fictício](data/mock-transacoes.csv).
5. Execute `npm run check`. Para mudanças na interface, execute também os testes de navegador abaixo.
6. Abra um pull request para `main` com um resumo das mudanças e das verificações realizadas.

## Testes no navegador

Com o Google Chrome instalado, inicie `npm run dev`. Em outro terminal, configure `SITE_URL` com o endereço do servidor e execute a suíte.

### PowerShell

```powershell
$env:SITE_URL = 'http://127.0.0.1:8080/'
npm run test:browser
```

### Linux e macOS

```sh
SITE_URL=http://127.0.0.1:8080/ npm run test:browser
```

## Serviços externos

O modo local e os testes comuns dispensam uma conta Supabase. O teste `supabase.live.mjs` é separado porque grava dados remotos. Use somente um ambiente próprio e uma conta descartável para testar esse fluxo.

Se publicar uma cópia do site, configure seu próprio projeto seguindo o [guia do Supabase](supabase/README.md). Substitua a configuração em `src/services/supabase-public.js` e ajuste as origens permitidas da função de cotações. Apenas a URL e a chave pública pertencem ao cliente. Guarde segredos exclusivamente no servidor.
