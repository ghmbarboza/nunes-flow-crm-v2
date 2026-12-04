# Spec: a assistente abre a tela pedida

Pedido do Pedro em 19/11, às 17:24 (item 3): quando a pessoa pede ao assistente para ir a uma tela, ele já abre a tela, sem dar o caminho. Ok às 17:29, com todas as recomendações. É o "onde fica" que estava na fila, agora para administrador e membro. Trilha Ajustes, branch `feat/assistente-abrir-tela`. Muda a function `assistente`, que precisa ser publicada. Sem migration.

## 1. Decisões

- **Quando abre:** quando a pessoa pede para ir, abrir ou achar uma tela ("me leva para…", "abre…", "onde fica…", "quero ver a tela de…"), o modelo chama a ferramenta nova `abrir_tela`. Num "como eu faço…", ele explica os passos e põe o link da tela, como hoje, sem abrir nada.
- **A ferramenta `abrir_tela`** recebe `tela`, um id do catálogo `TELAS_DO_APP`: as 14 áreas do menu e as 17 abas de Configurações. A function confere tudo, e o id do modelo nunca vira rota sem passar pelo catálogo:
  - um id fora do catálogo dá erro para o modelo;
  - tela só de administrador pedida por membro dá a frase de hoje ("só administrador"), sem `navegar`. **Toda aba de Configurações é só de administrador**, porque a rota `/settings/*` inteira está dentro do `<SoAdmin>` do `App.tsx`;
  - a pessoa já está na tela (o `tela` que o painel manda) dá `jaEsta`: a resposta diz "Você já está em …", sem `navegar`. A regra é o `naTela`: sem busca, âncora e barra do fim, o caminho exato (em `/deals/<id>`, pedir Negócios abre a lista); a exceção é a área Configurações, em que qualquer `/settings/...` conta; `/settings` vale como `/settings/general`;
  - nos outros casos, a resposta leva `navegar: <id>`.
  - **Vale a tela da última chamada que deu `navegar`.** Um `erro` ou um `jaEsta` depois dela não a apaga; duas chamadas na mesma rodada seguem a ordem em que chegam.
- **A resposta segue o retorno da ferramenta,** e a descrição dela e as instruções dizem isso:
  - com `abriu`, uma linha, "Abri <rótulo>.", sem link e sem caminho;
  - com `jaEsta`, "Você já está em <rótulo>.";
  - com `erro`, explica o erro.

  Texto vazio ganha a frase de reserva do caso (`respostaDeAbrirTela` ou `respostaDeJaEsta`) em vez do erro de resposta vazia.
- **A segunda rodada do chat que falha** depois do `abrir_tela` não perde a tela: o `catch` do `index.ts` só relança sem proposta, sem fato, sem `navegar` e sem `jaEsta` (`if (!propostaId && !fato && !navegar && !jaEsta) throw err`), e a resposta sai com a frase de reserva.
- O `exigirFerramenta` obriga uma ferramenta, não o `abrir_tela`: se o modelo só der o link, a resposta vale como hoje, sem abrir nada.
- **O catálogo é um só:** `supabase/functions/_shared/assistente/telas.ts`, puro e sem nenhum import (nem de tipo), para o `tsc` do app não puxar o `ai.ts` do Deno. O app importa o mesmo arquivo, como já faz com `conexaoOauth.ts`. A definição da ferramenta (`FERRAMENTA_ABRIR_TELA`) fica em `ferramentas.ts`, ao lado das outras. Um teste confere o catálogo contra as `AREAS` (id, rótulo, caminho, `soAdmin`) e contra as abas de Configurações (`VALID_TABS` e `TAB_META`, que passam a ser exportados).
- **No app, o cursor leva:** a resposta com `navegar` monta o roteiro `irParaTela`, que começa depois da resposta aparecer, como o show da IA:
  - área: um passo `ir` (rota da área, alvos `menu-<id>` e `dock-<id>`, legenda "Abrindo <rótulo>");
  - aba de Configurações: um `ir` para `/settings` (alvos `menu-configuracoes` e `dock-configuracoes`) e um `ir` para `/settings/<aba>` (alvo `config-aba-<aba>`, com `esperarAlvo`: a aba só existe depois que a tela de Configurações carrega).

  O `ir` já pula o que não está à vista e vai pela rota, como faz quando Configurações fica no "Mais" do celular. O passo da área e o da aba levam `exato`: o executor só os pula no caminho exato, pela mesma regra do `naTela` (`naRotaDoPasso`), e a busca segue conferida como no `estaNaRota`. O passo de `/settings` da aba fica sem `exato`.
- **A ordem no app:** fato, depois proposta, depois caso, e por último `navegar`, que só vale sem os outros. O `respostaFinal` segue a mesma ordem: com proposta, fato ou caso, o `navegar` fica de fora, e a descrição do `abrir_tela` e as instruções dizem para não usá-lo junto com eles. O `if (papelRef.current === "admin")` do `perguntar` sai: quem decide é o `roteiroDaResposta`, e a chave `navegar` só vai na chamada quando existe.
- **Para membro também:** o roteiro `irParaTela` roda para administrador e membro; os outros continuam só de administrador. O app também confere o `soAdmin` antes de montar o roteiro. **Para o membro, o `conferirRoteiro` exige:** `caminho` "irParaTela"; todo passo do tipo `ir`; alvos só de `menu-`, `dock-` e `config-aba-`; e a rota de cada passo é a da tela (`telaPorId(roteiro.tela)`) ou `/settings`, este só quando a tela é uma aba. Risco aceito: um texto de cliente que o modelo lê pode fazê-lo chamar `abrir_tela`, mas o efeito fica em navegar dentro do catálogo e do papel.
- **Os alvos:** todo item do menu lateral e do dock leva `data-assistente-alvo`: `menu-<id>` e `dock-<id>`. Toda aba de Configurações leva `config-aba-<aba>`. `ALVOS_POR_PREFIXO` ganha `menu-`, `dock-` e `config-aba-`, e o `nomeConhecido` confere o sufixo contra o catálogo: id de área para `menu-` e `dock-`, aba para `config-aba-`. Assim, um alvo futuro como `menu-sair` não passa. Os nomes de hoje (`menu-configuracoes`, `config-aba-ia` etc.) continuam valendo. Nenhum desses alvos grava. Configurações nunca fica no dock, e com o CRM planejado algumas áreas ficam no "Mais": sem o item à vista, o `ir` vai pela rota.
- **No celular:** durante o show, o painel vira a barra, como hoje. Quando o `irParaTela` termina (`{ tipo: "terminou" }` no `acompanharRef`), o contexto fecha o painel (`setAberto(false)`) em vez de deixá-lo voltar, para a tela aparecer. Fechado com o painel na barra, ele vai direto a "fechado", sem animação e sem montar de novo, e o foco fica no botão do canto (o compositor não ganha foco, e o teclado não abre). Parar, Esc e recusa seguem como hoje. No computador, o painel volta ao lado, como nos outros shows. O print de 390 mostra a barra com a legenda e a tela aberta depois; a resposta fica na conversa, para quando a pessoa reabrir o painel.
- O `roteiroDeOndeFica` (o "passar" com "fica aqui") sai: o pedido agora é abrir a tela.

## 2. Contratos

```ts
// supabase/functions/_shared/assistente/telas.ts (novo, puro, sem import)
export interface TelaDoApp { id: string; rotulo: string; caminho: string; soAdmin: boolean; aba?: string }
export const TELAS_DO_APP: readonly TelaDoApp[];   // áreas: id da área; abas: "config-<aba>", rotulo "Configurações › <título>"
export function telaPorId(id: unknown): TelaDoApp | null;
export function naTela(telaAtual: string | null, tela: Pick<TelaDoApp, "caminho">): boolean;
export function respostaDeJaEsta(tela: Pick<TelaDoApp, "rotulo">): string; // "Você já está em <rótulo>."
export function abrirTela(a: { tela: unknown; ehAdmin: boolean; telaAtual: string | null }):
  { navegar: TelaDoApp | null; jaEsta: TelaDoApp | null; paraOModelo: Record<string, unknown> };
export function respostaDeAbrirTela(tela: Pick<TelaDoApp, "rotulo">): string; // "Abri <rótulo>."

// _shared/assistente/ferramentas.ts: FERRAMENTA_ABRIR_TELA (name "abrir_tela", tela: enum dos ids), nas listas dos dois papéis
// _shared/assistente/casoDaResposta.ts: camposDaResposta ganha navegar?: string | null; respostaFinal ganha navegar?: { id; rotulo } | null e jaEsta?: { rotulo } | null
// _shared/assistente/instrucoes.ts: a regra de quando abrir e quando só explicar

// src/lib/assistente/roteiro.ts
export interface RoteiroDeIrParaTela { caminho: "irParaTela"; tela: string; passos: PassoIr[] }
// PassoIr ganha esperarAlvo?: boolean (espera até TETO_DO_OPCIONAL_MS antes de ir pela rota)
// e exato?: boolean (só pula no caminho exato); export function naRotaDoPasso(local, passo): boolean
export function roteiroDeIrParaTela(tela: TelaDoApp): RoteiroDeIrParaTela;
export const ALVOS_POR_PREFIXO: { conversa; mensagem; menu: "menu-"; dock: "dock-"; abaDasConfiguracoes: "config-aba-" };
export const alvoDoMenu = (areaId: string) => string;
export const alvoDoDock = (areaId: string) => string;
export const alvoDaAba = (aba: string) => string;

// src/lib/assistente/show.ts: roteiroDaResposta ganha navegar e papel; o membro só recebe irParaTela
// src/components/assistente/cursor/alvos.ts: conferirRoteiro aceita membro só no irParaTela
// src/components/assistente/AssistenteContext.tsx: lê `navegar`, inicia o roteiro para os dois papéis e fecha o painel no fim, no celular
```

## 3. Tarefas e critério de aceite

| # | Tarefa | Aceite (sim ou não) |
|---|---|---|
| T1 | Servidor: `telas.ts`, a ferramenta, `respostaFinal`, as instruções e o `index.ts` | `naTela` e `abrirTela` em cada caso (id válido, desconhecido, membro com tela de administrador, já está, a tela de detalhe que não é a lista, `/settings` e `/settings/general`, `/settingsX`). O servidor e o app concordam nos mesmos casos. Vale a última chamada que deu `navegar`. `respostaFinal` leva `navegar` só quando há tela, com a frase de reserva do caso quando o texto vem vazio (também no `jaEsta`). O `catch` não perde o `navegar`. As duas listas de ferramentas têm `abrir_tela`, e a descrição e as instruções dizem quando abrir, quando só explicar e o que responder em cada retorno. `deno check` da function passa. |
| T2 | O catálogo contra o app | O teste falha se uma área ou aba mudar de id, rótulo, caminho ou `soAdmin` sem mudar o catálogo. A regra do `soAdmin` da aba é "a área Configurações é `soAdmin`" (toda aba). `VALID_TABS` e `TAB_META` ficam exportados da `SettingsPage` (dois avisos de lint aceitos, para mexer o mínimo numa tela que a sessão do banho de UX vai rever). |
| T3 | Os alvos: menu, dock e abas | Todo item à vista do menu e do dock e toda aba têm o alvo certo; `ehAlvoPermitido` aceita os prefixos novos só com sufixo do catálogo e recusa o resto. Os testes antigos que diziam o contrário mudam de propósito: `Casca.test.tsx` (o `menu-dashboard` sem alvo) e `SettingsPage.secoes.test.tsx` (só a aba IA com alvo). |
| T4 | O roteiro e o show | `roteiroDeIrParaTela` para área e para aba; o `esperarAlvo` do `ir`. `conferirRoteiro` para o membro, com as quatro exigências. A ordem fato, proposta, caso e `navegar`. A resposta com `navegar` inicia o show para admin e para membro; com tela só de administrador, o membro não ganha show. No celular, o fim fecha o painel; no computador, não. O `todosOsRoteiros` de `roteiro.test.ts` ganha o roteiro novo (área e aba), e o teste antigo de que o membro nunca chama `roteiroDaResposta` (`AssistenteContext.show.test.tsx`) muda de propósito. Prints em 1280 e 390: o cursor no menu, a tela aberta e a resposta. |

Cada comportamento tem teste que falha se ele sair. **Em paralelo:** T1 e T2 (servidor e catálogo) num construtor; T3 e T4 (app) noutro, depois da fundação.

## 4. Fica de fora

Abrir um contato, negócio ou conversa específica. Isso continua por link, como hoje.
