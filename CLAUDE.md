# Flow CRM, solução do Viver de IA

O CRM que vira solução: cada cliente recebe um remix deste projeto no Lovable (`REMIX.md`). O alvo é a plataforma mais segura e otimizada possível, sem custo extra para quem usa.

Stack: Vite, React 18 e TypeScript, TanStack Query v5, Tailwind/shadcn com CSS Modules (a identidade nova está em `src/styles/jornada.css`), recharts, vitest (jsdom) e Playwright (e2e). O backend é o Supabase do Lovable Cloud: migrations em `supabase/migrations/` e edge functions (Deno) em `supabase/functions/`.

O dono do produto é o **Pedro**: ele decide, aprova, faz o merge e faz o que só se faz no Lovable.

**Antes de começar, leia `docs/ESTADO.md`:** o que está em andamento, o que espera o Pedro, a fila de migrations e o que é de cada trilha. No fim de cada entrega, atualize esse arquivo.

## Repositório

- Trabalhe sempre neste repositório: `pedromilagre-a11y/remix-of-remix-flow-crm-crm-plug-and-play`.
- Na organização `viverdeia-solucoes` do GitHub, **nunca edite nem mude nada**: nada de branch, PR, issue ou comentário.
- `pedromilagre-a11y/remix-of-remix-nina-subido` (o modelo da Nina) é só referência de leitura.

## Trilhas (uma sessão do Claude por trilha)

São duas sessões, desde 13/11. Cada uma sabe a sua trilha pela mensagem de abertura.

| Trilha | O que é dela | O que não é |
|---|---|---|
| **Ajustes** (ajustes na plataforma) | Features e ajustes de tela e de fluxo, com o fluxo inteiro (abaixo). Branch `feat/...`. | Bug solto e prontidão para remix. |
| **Bugs** | Bugs, segurança e o que trava o remix: o que a cópia refaz sozinha, `REMIX.md`, versão e notas de cada entrega, e como quem já remixou recebe atualização. PRs pequenas e rápidas, com as perguntas juntas, em lote. Branch `fix/...`. | Feature nova; migration grande sem passar pela fila. |

- Cada trilha trabalha na própria branch, numa worktree própria, e abre a própria PR.
- Arquivo que a outra trilha está mexendo (veja `docs/ESTADO.md`) espera a PR dela entrar.
- Ao começar uma PR, anote em `docs/ESTADO.md` os arquivos que ela trava. Ao terminar, tire a anotação.
- Achou algo da outra trilha? Anote em `docs/ESTADO.md`, com o nome da trilha, e não mexa.

## Lovable e git

- O Lovable sincroniza com a `main` nos dois sentidos. **O merge na `main` é sempre do Pedro.**
- Push não publica o site. O Pedro publica pelo Lovable, o que inclui as edge functions novas ou mudadas. Diga na PR quais functions precisam ser publicadas.
- Branch nova sai da `origin/main` atualizada, numa worktree própria (`git worktree add`). Nunca troque a branch da pasta principal.
- Nunca use force-push, rebase, amend nem squash em commit que já está no GitHub. Para trazer a `main` para a branch, faça merge; para desfazer, revert.
- Commits com a identidade do Pedro: `git -c user.name="Pedro Milagre" -c user.email="$(git log -1 --author='Pedro Milagre' --format=%ae)" commit -F <arquivo>`. Não escreva o e-mail dele em arquivo nenhum.
- **Commit, push e PR só com pedido literal do Pedro.** Antes do push, mostre `git log origin/main..HEAD --format='%h %an %s'` e espere o OK.
- PR pela API: `gh api repos/<dono>/<repo>/pulls --method POST --input <arquivo.json>`, com o corpo em arquivo.
- Se o Lovable mostrar "Lovable and GitHub have diverged", pare e avise o Pedro. Não clique em "Fix error" no Lovable.

## Banco (Lovable Cloud)

- O banco é o do Lovable Cloud. O MCP do Supabase não alcança este banco: não use.
- **Nunca leia o `.env`**, nem para conferir. Nunca grave segredo no repositório.
- **Migration:**
  1. Vai na PR como `supabase/migrations/<AAAAMMDDhhmmss>_<nome>.sql`.
  2. Depois do merge, você escreve a mensagem para o agente do Lovable: o SQL exato, o pedido de aplicar como migration e o de não mexer em `src/`.
  3. O Pedro cola a mensagem no chat do Lovable.
  4. O agente aplica, grava a migration em `drizzle/migrations/` e regenera `src/integrations/supabase/types.ts`.
  5. Confira o arquivo novo em `drizzle/migrations/` puxando a `main`, e peça ao Pedro o resultado de um SELECT que prove a mudança.

  As trilhas mandam uma migration por vez, pela fila de `docs/ESTADO.md`. Sem crédito no Lovable, o Pedro pode rodar o SQL no editor de SQL. Nesse caso não nasce arquivo em `drizzle/migrations/`: anote isso na fila.
- Gerados pelo Lovable, **nunca editar à mão**: `src/integrations/supabase/**` (inclusive `types.ts`), `drizzle/**`, `supabase/config.toml` e `.env`. Se uma coluna nova ainda não está no `types.ts`, use um cliente sem tipo num lugar só, anote em `DIVIDA_TECNICA.md` e tire quando o tipo vier.
- **Segredos:** o Pedro cadastra no Lovable. Nunca peça, mostre nem trate o valor de um segredo. O padrão da solução é não ter segredo de ambiente obrigatório: a credencial do cliente vai no Vault da organização, pela tela (`REMIX.md`, item 5).
- **Nunca ligue o Payments do Lovable neste projeto:** projeto com pagamentos não pode mais ser remixado.
- Ler mais de 1.000 linhas exige páginas, porque o PostgREST corta em 1.000 (veja `todasAsLinhas` em `src/lib/paginas.ts`).
- O dia é o do calendário de Brasília (`America/Sao_Paulo`): nunca use `toISOString()` para o dia local. Use `diaDeBrasilia`, `inicioDoDia` e `fimDoDia` de `src/lib/painel.ts`.

## Fluxo de feature

Para criar ou mudar feature (tela, função, relatório, automação ou comportamento), siga este fluxo, mesmo que pareça pequeno.

1. **Perguntas.** Blocos curtos:
   - o veredito em uma frase;
   - o que já existe e vai ser reaproveitado;
   - até 4 perguntas numeradas, cada uma com "Recomendo:" (e o porquê) e "Alternativa:" (e o custo);
   - premissas, uma linha cada;
   - por último, "Se concordar com todas as recomendações, responda 'ok'".

   **Nenhum código antes do "ok" do Pedro.**
2. **Spec e plano em 1 página** (num arquivo que os agentes leem): decisões, contratos (assinaturas e tipos), tarefas com critério de aceite que dá sim ou não, e o que roda em paralelo. O plano não espera aprovação.
3. **Fundação:** contratos em código, depois 1 revisor lê o diff contra a spec antes da construção.
4. **Construção:** cada parte se confere contra o critério de aceite. Tela: prints em 1280 e 390 de largura.
5. **Revisão final:** 1 revisor por área tocada, em paralelo; depois 1 corretor; depois a checagem só do que foi corrigido. No máximo 2 rodadas; depois, o Pedro decide.
6. **Entregar:** vitest, tsc, eslint e build verdes; telas mostradas ao Pedro; PR só com o OK dele.

## Agentes

- Tudo que não depende de outra coisa roda em paralelo. Cada agente tem modelo e esforço escritos no pedido.
- **Agente nunca:**
  - usa ferramenta MCP (Lovable, Supabase, Chrome, Docs…) ou Artifact;
  - faz git que grava;
  - instala pacote ou sobe servidor;
  - roda ssh, scp, docker, sudo, curl ou psql;
  - lê o `.env` ou escreve no banco.

  Todo pedido a agente diz isso por escrito.
- Dois agentes que escrevem nunca mexem no mesmo arquivo: cada um tem a sua worktree (`git worktree add --detach /tmp/wt-<tarefa>-<agente>`). A sessão principal junta o trabalho e remove a worktree.
- **O relatório do agente** fecha com `acoes_com_efeito` (lista vazia se nada). Depois, confira as chamadas de ferramenta no transcrito do agente com `jq`: ssh, curl, git commit/push ou qualquer `mcp__` é alerta.
- **Ao fim de cada rodada, diga ao Pedro:**
  - quantos agentes rodaram;
  - o que passou;
  - o que ficou de fora.

## Código e textos

- Textos da tela: português do Brasil, frases curtas, sem travessão, sem jargão.
- Comentários: em português, curtos, dizendo o porquê.
- Cada comportamento tem teste que falha se ele for tirado.
- Edge function é Deno: nada de import de npm puro. Módulo novo de `supabase/functions/_shared` é puro, para o vitest testar. Rode `deno check` em toda function tocada.
- Identidade visual (`src/styles/jornada.css`): o ciano é detalhe, nunca texto. Texto e link são navy.
- Testes da e2e rodam contra o banco de verdade: dado de teste leva marca clara e sai no `afterAll`.
- A telemetria da Viver de IA (`index.html` e `src/lib/via.ts`) não pode rodar em teste nem em print: conta como uso e registra cópia falsa. Os e2e bloqueiam o endereço dela no `playwright.config.ts`; print com o app aberto bloqueia do mesmo jeito (no Chrome, `--host-resolver-rules=MAP qrcizipfdygtvxivyqin.supabase.co ~NOTFOUND`).
