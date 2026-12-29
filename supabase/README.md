# Backend Supabase — Controle Financeiro

O site usa o projeto `controle-financeiro` em São Paulo. A URL e a chave pública ficam em `src/services/supabase-public.js`. A tabela e a função já estão publicadas nesse projeto. Para usá-lo, vá direto à seção 4. As seções 1 a 3 servem para criar outro ambiente.

## 1. Criar projeto gratuito no Supabase

1. Acesse [supabase.com](https://supabase.com) e crie uma conta.
2. Clique em **New project**, escolha um nome e uma senha forte para o banco.
3. Escolha a região mais próxima (ex.: `South America (São Paulo)`).

## 2. Criar tabela e regras de segurança (RLS)

1. No painel do projeto, abra **SQL Editor** → **New query**.
2. Cole o conteúdo inteiro de [`migrations/001_initial_schema.sql`](./migrations/001_initial_schema.sql).
3. Clique em **Run**.

O script cria a tabela `public.finance_snapshots` com **Row Level Security (RLS)** obrigatória. Cada usuário pode consultar, inserir e atualizar apenas o próprio backup. O navegador não tem permissão de exclusão.

## 3. Pegar Project URL e `anon key` (pública)

1. Vá em **Project Settings** → **API** (ou **API Keys**).
2. Copie:
   - **Project URL** (ex.: `https://abcdefgh.supabase.co`)
   - **anon public key** (ou **publishable key** `sb_publishable_...`)

> **Atenção de segurança:** **NUNCA** copie a chave `service_role` ou `sb_secret_...` para o navegador. O app rejeita essas chaves automaticamente.

## 4. Conectar no app Controle Financeiro

1. Abra **Mais → Conta e sincronização na nuvem**. Caso tenha removido a configuração, escolha **Usar a nuvem do site**.
2. Apenas para usar outro projeto, abra **Configuração do projeto Supabase**, informe a URL e a chave pública e salve.
3. Crie sua conta com e-mail e senha (ou entre em uma conta existente).
   - Se a confirmação de e-mail estiver ativa no Supabase, confirme o link enviado antes de fazer login.
4. No primeiro dispositivo, use **Enviar para a nuvem**. No segundo, entre na mesma conta e use **Buscar da nuvem**.

A sincronização é manual e substitui a cópia de destino inteira. Antes de trocar de conta ou restaurar um backup, exporte os dados locais que deseja preservar. Sair da conta mantém os lançamentos no navegador.

Se outra pessoa ou dispositivo alterar o backup durante o envio, o aplicativo interrompe a gravação. Confira as duas cópias antes de tentar novamente. A data da última sincronização é específica de cada conta e projeto neste navegador.

## 5. (Opcional) Deploy da Edge Function `market-quotes` (B3)

O projeto padrão permite consultar PETR4, VALE3, ITUB4 e MGLU3 após o login, sem token da brapi. Para habilitar outros ativos, cadastre `BRAPI_TOKEN` em **Edge Functions → Secrets** no Supabase. Preserve o token fora do repositório. A variável `ALLOWED_ORIGIN`, quando fornecida, substitui a lista de origens padrão da função. Inclua todas as origens necessárias.

Cotações de cripto (CoinGecko), câmbio (AwesomeAPI) e taxa CDI (Banco Central) já funcionam sem servidor. Para ações/FIIs/ETFs da B3 via `brapi.dev` sem expor token no frontend:

1. Crie uma conta gratuita em [brapi.dev](https://brapi.dev) e gere seu token.
2. Instale a [Supabase CLI](https://supabase.com/docs/guides/cli) e faça login:
   ```bash
   supabase login
   supabase link --project-ref SEU_PROJECT_REF
   ```
3. Configure os segredos no servidor (nunca no código do site):
   ```bash
   supabase secrets set BRAPI_TOKEN=seu_token_brapi
   supabase secrets set ALLOWED_ORIGIN=https://seu-usuario.github.io
   ```
   *(Você pode informar múltiplas origens separadas por vírgula.)*
4. Faça o deploy da função:
   ```bash
   supabase functions deploy market-quotes
   ```

Pronto! O app enviará seu JWT de login para `/functions/v1/market-quotes`, que valida sua sessão e consulta a `brapi.dev` usando o segredo privado do servidor.

## 6. Conferir os dados das fontes

Execute `npm run quotes:live` na raiz para consultar BTC, USD e CDI sem usar a carteira. O comando mostra a hora de Brasília para as cotações e a data civil de referência para o CDI. O horário da consulta pode ser posterior ao preço publicado.

Para validar a função no site, inclua a origem exata do site em `ALLOWED_ORIGIN` (por exemplo, `http://127.0.0.1:8080` para o servidor local). Entre na conta, adicione um ativo de exemplo da B3 em **Investimentos** e selecione **Atualizar cotações agora**. Confira o preço e o horário do ativo. A atualização automática consulta as fontes a cada cinco minutos enquanto estiver ativada.
