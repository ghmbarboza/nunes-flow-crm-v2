# Spec: o aviso do onboarding no Dashboard e os passos clicáveis

Pedido do Pedro em 19/11, às 17:24 (itens 1 e 2); ok às 17:29, com todas as recomendações. Trilha Ajustes, branch `feat/onboarding-aviso-e-passos`. Só front: sem function e sem migration.

## 1. Decisões

**O aviso no Dashboard (item 1)**
- Um `Aviso` do kit (tom `info`) no topo do Dashboard, logo depois do `CabecalhoDaTela` e antes do `ErrorState` e do painel. Aparece também quando o painel está vazio (`PainelVazio`) ou com erro, e leva `data-sem-impressao`: o "Imprimir ou salvar em PDF" não o leva.
- Aparece só para o administrador, com `organizations.setup_completed !== true`. A ordem importa, porque o `useSetupProgress` cria a linha no banco quando ela não existe:
  1. um componente de fora confere o `isAdmin` do `useAuth`, antes de qualquer consulta;
  2. o do meio lê a organização (`useOrganization`) e só segue com ela carregada e `setup_completed !== true`;
  3. o de dentro lê o progresso (`useSetupProgress`).

  Carregando é `!org || !progresso` (no react-query v5, o `isLoading` é falso com a consulta desligada): nada aparece, para não piscar. Progresso `null` conta como vazio (passo 1). Com erro na leitura do progresso e sem dado, o aviso aparece sem a frase do passo, só com o título e o botão; com dado e erro juntos (a releitura que falha no v5 guarda o dado), a frase continua.
- O aviso entra com a coreografia da tela (`data-entrada` no próprio aviso, que monta depois das leituras), na ordem 1 (`style={ordem(1)}` vindo do Dashboard).
- Título: "Falta terminar a configuração inicial". Texto: "Você parou no passo N de 7: <rótulo>.", com N e o rótulo da fase em que o onboarding abriria agora (`faseInicial`). Ação: `BotaoLink` compacto "Continuar configuração", para `/setup`. Lá, a `SetupPage` rearma o guard (`retomarSetup`), e o fluxo abre nessa mesma fase.
- O aviso não tem botão de fechar: some sozinho quando o onboarding termina.
- O membro não vê o aviso, porque não consegue terminar o onboarding.
- O onboarding continua abrindo sozinho para o administrador a cada visita nova, como hoje. O "Continuar depois" passa a levar ao Dashboard (`/dashboard`), e não à tela inicial do modelo: quem tem um CRM planejado que abre em Negócios cairia longe do aviso. O e2e "é a entrada da plataforma…" espera `/dashboard` e o `aviso-onboarding`.

**Os passos clicáveis (item 2)**
- Na barra dos 7 passos, aceitam clique os passos feitos e o passo onde a pessoa parou. O atual e os de depois não aceitam: os passos de depois usam as respostas de antes.
- **No preparo, nada aceita clique**, nem com a barra à vista: o preparo grava a conclusão, e um clique o desmontaria no meio. A `SetupPage` só passa `onIrPara` com `fase && fase !== "preparando" && !recolhida`, e o `irPara` ignora o pedido com a fase atual "preparando".
- "Onde a pessoa parou" é a fase mais adiante desta visita (`alcancada`). Ela só aparece separada do atual quando a pessoa está revendo um passo de trás. Hoje a barra a mostra como "futuro"; agora ela ganha a situação `parou`: o número sem o check, com um anel navy de 1,5 px (sem ciano), e o texto para leitor de tela "(onde você parou)". O teste antigo "revendo um passo de trás, os passos até onde a pessoa estava continuam feitos" muda de propósito: o passo mais adiante agora é `parou`, não "futuro".
- Um clique num passo feito abre a fase como revisão: é o mesmo caminho do "Voltar" (`setFase(fase, true)`), e nada do que foi feito se perde. Um clique no passo `parou` volta a ele em modo normal (`setFase(fase)`), de onde a pessoa segue. O despertar (passo 1) aceita clique quando está feito, como no "Voltar". Revendo o 2, um clique no 4 (feito) abre o 4 como revisão.
- Só o despertar e a conversa têm modo de revisão (`revisao`). Seu CRM, dados, atendente e canal abrem como a tela normal, como já acontece pelo "Voltar"; seguir dali leva à primeira fase aberta.
- O `irPara` faz tudo o que o "Voltar" faz: `setRetomada(false)`, `voltouPelaBarra.current = true` (o foco vai para o título da fase) e a mesma guarda `ultimoVoltar`: um "Voltar" e um clique num passo em menos de `VOLTAR_DUPLO_MS` contam como um só.
- Enquanto o Seu CRM grava o "Aprovar" (funil, modelo, etapa), o `irPara` e o `voltar` ignoram o pedido: o `TelaModelo` avisa o começo e o fim da gravação (`aoGravar`, também no erro), e o fluxo guarda isso num ref.
- O fluxo trata o progresso `null` como vazio, a mesma regra do aviso: o "Continuar configuração" não fica parado em "Abrindo o onboarding…".
- O passo clicável é um `<button type="button">` dentro do `<li>`, com o mesmo texto para leitor de tela de hoje. O `aria-current="step"` continua no atual. Passo que não aceita clique continua `<span>`.
- Visual: o clicável ganha cursor de mão e hover com fundo `--via-navy-06`. O foco visível usa `--via-anel`. O ciano continua só detalhe, nunca texto.
- No celular, a área de toque é a fatia inteira do `<li>` (cerca de 37 px de largura em 390) com 40 px de altura, sem mudar o tamanho do desenho e sem sobrepor o vizinho.
- Com a barra recolhida (no preparo), nada aceita clique, como hoje (`inert`).

## 2. Contratos

```ts
// src/components/setup/fase.ts: a trilha sai da BarraEtapas e fica aqui, numa fonte só
export const PASSOS_DO_ONBOARDING: readonly { fase: Fase; rotulo: string }[]; // Assistente, Seu negócio, Seu CRM, Seus dados, Atendente, Canal, Plataforma
export interface OndeParou { fase: Fase; numero: number; total: number; rotulo: string }
export function ondeParou(progresso: Pick<SetupProgress, "completed_steps" | "current_step">): OndeParou; // pela faseInicial

// src/components/setup/BarraEtapas.tsx
export type SituacaoDoPasso = "feito" | "atual" | "parou" | "futuro";
export function situacaoDoPasso(i: number, indice: number, ate: number): SituacaoDoPasso; // ate < indice vale como indice; a barra usa esta função
export function passoClicavel(situacao: SituacaoDoPasso): boolean; // feito ou parou
// props novas: onIrPara?: (fase: Fase) => void

// src/components/setup/FluxoSetup.tsx
export interface ControleDoFluxo { voltar(): void; irPara(fase: Fase): void }

// src/components/dashboard/AvisoDoOnboarding.tsx
export const TEXTOS_DO_AVISO_DO_ONBOARDING: { titulo: string; acao: string; parou(o: OndeParou): string };
export function AvisoDoOnboarding(props?: { style?: CSSProperties }): JSX.Element | null; // style: a ordem da entrada

// src/components/setup/modelo/TelaModelo.tsx: prop nova
aoGravar?: (gravando: boolean) => void; // true no começo do "Aprovar", false no fim (também no erro)
```

## 3. Tarefas e critério de aceite

| # | Tarefa | Aceite (sim ou não) |
|---|---|---|
| T1 | `PASSOS_DO_ONBOARDING` e `ondeParou` em `fase.ts`; a `BarraEtapas` usa a lista daqui | A barra mostra os mesmos 7 passos de antes, com os testes antigos verdes. `ondeParou` dá o passo e o rótulo certos para: nada respondido (1, Assistente), o negócio aberto (2), dados abertos (4), tudo fechado sem concluir (7, Plataforma). |
| T2 | O aviso no Dashboard | Aparece para admin com `setup_completed` falso, com o texto do passo e o botão que leva a `/setup`. Não aparece: para membro (sem nenhuma consulta), com o onboarding concluído, carregando. Com erro no progresso, aparece sem a frase do passo. Aparece também com o painel vazio, antes do erro, e não sai na impressão. Os testes antigos do Dashboard continuam verdes (onde não há `QueryClient`, o aviso é simulado ou não consulta); o teste "sem consultar ou bloquear por onboarding" passa a dizer só "sem bloquear". Prints em 1280 e 390. |
| T3 | Os passos clicáveis e o "Continuar depois" | `situacaoDoPasso` e `passoClicavel` em cada caso, inclusive `ate < indice`. Na barra, só os feitos e o `parou` são botões, e o clique chama `onIrPara` com a fase; sem `onIrPara` (e no preparo), nenhum botão. No fluxo, `irPara` abre o feito como revisão (inclusive o 4 revendo o 2), abre o `parou` em modo normal, monta a tela normal no Seu CRM, nos dados e no canal, ignora o atual, os de depois, o preparo e o clique duplo (também com o "Voltar"), e leva o foco ao título. A `SetupPage` liga a barra ao fluxo (o fluxo simulado do teste ganha `irPara`) e o "Continuar depois" leva a `/dashboard`. Prints da barra em 1280 e 390, revendo um passo. |

Cada comportamento tem teste que falha se ele sair. **Em paralelo:** dois construtores. Um faz T1 (o `ondeParou`) e T2, em `fase.ts`, `AvisoDoOnboarding.tsx`, `DashboardPage.tsx` e os testes deles. O outro faz T3, em `BarraEtapas.*`, `FluxoSetup.tsx`, `SetupPage.tsx` e os testes deles.

## 4. Fica de fora

Pular para um passo de depois. O aviso em outras telas.
