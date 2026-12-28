# 03 — Habilidades Reais de Sênior no Vibe Coding

A diferença entre quem só "cola prompt e torce" e um engenheiro sênior usando IA está em **quem toma as decisões de projeto e como você verifica o resultado**.

## 1. Spec-Driven Development (Especificar antes de codar)
- Nunca peça: *"faça um app de finanças completo"*.
- Sempre escreva primeiro um mini-escopo com **entradas, saídas, regras que não podem quebrar e critérios de aceite** (veja `docs/01-escopo-mvp.md`).
- **Por quê**: código é barato para gerar; retrabalho e bugs de regra de negócio saem caros.

## 2. Context Engineering (Curar o que a IA lê)
- Mantenha um `AGENTS.md` curto na raiz com as regras imutáveis do repo.
- Abra arquivos específicos e trechos pequenos em vez de despejar o projeto inteiro.
- Em tarefas longas, feche com um **handoff** curto (o que mudou, o que falta, decisões tomadas) e comece um chat limpo.
- **Resultado**: respostas muito mais precisas e até 5–10× menos tokens gastos.

## 3. Small Vertical Slices (Fatias verticais pequenas)
- Uma feature pequena de ponta a ponta por vez (ex.: *"só adicionar transação + validar + salvar"*).
- Terminou? Confira, entenda o código, faça **commit** no Git. Só então vá para a próxima fatia.
- **Armadilha comum**: pedir 5 telas + gráfico + importação num único prompt e perder o controle do que a IA fez.

## 4. Contratos e Fronteiras Claras (Arquitetura > Prompt)
- Separe **regra pura** (`domain`) de **efeito colateral** (`services`) e **interface** (`ui`).
- Defina primeiro o formato dos dados (`Transaction`, `amountCents`, `schemaVersion`).
- Quando o contrato é claro, você pode até trocar a IA ou o framework sem quebrar o núcleo.

## 5. Ler Diff e Revisar como Dono do Código
- Sempre pergunte: *"qual arquivo mudou e por quê?"*
- Antes de aceitar um patch, cheque 4 coisas:
  1. Resolve exatamente o pedido (sem código extra inventado)?
  2. Não misturou cálculo de dinheiro dentro do HTML/DOM?
  3. Trata entradas inválidas (vazio, negativo, zero, formato BR vs US)?
  4. Não adicionou dependências ou segredos desnecessários?

## 6. Invariantes e Casos de Borda (Mentalidade de Teste)
- Sêniors pensam no que quebra antes de acontecer: `0.1 + 0.2`, data `"2026-02-31"`, vírgula `"45,90"` vs ponto `"45.90"`, `localStorage` corrompido, lista vazia, linha duplicada no CSV.
- Documente essas verdades em `tests/casos-de-teste.md` antes de pedir testes automatizados.

## 7. Git como Máquina do Tempo
- Todo passo que funciona ganha um commit pequeno com mensagem clara (ex.: `feat: validar e converter moeda para centavos`).
- Se a IA bagunçar algo, você volta em segundos (`git diff`, `git restore`) em vez de entrar em pânico.

## 8. Segurança e Privacidade por Padrão
- Dados financeiros reais nunca vão para o repositório nem para o prompt da IA (`.gitignore` protege `data/*` e só libera `mock-*.csv`).
- Em projetos futuros com backend: validar tudo no servidor, nunca confiar em dado vindo do frontend e nunca hardcodar chaves em código.

---

## Prompts prontos para usar nas próximas sessões

**Para planejar antes de codar:**
> "Leia `AGENTS.md` e `docs/01-escopo-mvp.md`. Quero implementar [fatia X]. Antes de editar arquivos, liste apenas: arquivos que serão tocados, regras/edge cases e o menor plano possível. Aguarde meu OK."

**Para aprender de verdade enquanto a IA implementa:**
> "Implemente apenas [fatia X] mantendo as camadas de `AGENTS.md`. No final, me explique em 5 bullets as decisões mais importantes e aponte 1 ponto onde um iniciante costuma errar."

**Para fazer revisão crítica (mentalidade sênior):**
> "Revise o código que acabamos de escrever procurando bugs silenciosos, violação de camadas, edge cases de dinheiro/data e código desnecessário. Não edite ainda, apenas liste por severidade."

**Para encerrar sessão longa (handoff):**
> "Gere um resumo de handoff em até 10 linhas: o que está pronto, arquivos alterados, decisões tomadas, bugs/pendências e o próximo passo exato."
