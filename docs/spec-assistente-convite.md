# Spec: o convite do primeiro dia e as boas-vindas do assistente

Pedido do Pedro em 19/11, às 14:49: "o usuário novo da plataforma nem sabe que isso existe". Ok às 15:05, com todas as recomendações. Trilha Ajustes, branch `feat/assistente-convite`. Contratos revisados em 19/11 (correções 1 a 11 da revisão da fundação, abaixo).

## 1. Decisões

- **O convite do assistente** é um convite novo do balão do canto (`ConviteDoCanto`), com os mesmos modos de hoje: colado ao símbolo, depois do tour, só nas rotas da casca, um de cada vez.
  - Aparece para administrador, com o tour já visto (`tour.visto`), enquanto a pessoa nunca abriu o painel (`via:canto-visto:<userId>` ausente) e nunca conversou com o assistente. Quem já abriu o painel (inclusive antes desta entrega) não vê.
  - **Quem já conversou** (as conversas ficam no banco) não vê, mesmo num aparelho novo: `jaConversou = a.conversas.length > 0 || a.conversasFalharam` (se a leitura falhou, não dá para saber: sem convite). O convite só decide com as conversas carregadas (`!a.carregando`), para não piscar; enquanto carregam, nenhum balão do canto entra.
  - **O tour é do aparelho** (`tour.visto`): sem o tour naquele aparelho, sem convite, como o do ERP. Aceito.
  - Não aparece enquanto a assistente responde (`!enviando`).
  - O balão: título igual a `TEXTO_DO_CONVITE` ("Posso deixar sua IA de atendimento mais afiada agora. Quer ver?"), sem texto nem link. Botão principal "Me mostra" (um botão, não link) e "Agora não". Test id `canto-assistente` (`canto-assistente-abrir`, `canto-assistente-agora-nao`).
  - "Me mostra": guarda o aceite e chama `aceitar` do painel, que é `() => a.abrir(PEDIDO_DO_CONVITE)` (abre o painel numa conversa nova e manda "Melhore o prompt do meu agente"; `abrir(pergunta)` já manda com `nova: true`). Marcar o canto visto acontece sozinho quando o painel abre (o efeito do `aberto` em `AssistentePainel`). O show do cursor segue.
  - **"Me mostra" sem IA configurada:** a resposta do assistente com o link da tela é o plano B, sem show. O convite aceito não volta, mesmo se o show falhar.
  - "Agora não" e Esc: guardam o dia (`dispensadoEm`); nesse dia o convite não volta. Num dia seguinte (dia de Brasília) ele volta uma vez. Depois de 2 dias com aparição, não volta mais. Abrir o painel pelo botão também encerra o convite (canto visto).
  - **A aparição conta quando o balão fica de fato na tela** (depois da espera de 600 ms e fora da rolagem), não quando a regra deixa. Uma aparição por dia: no mesmo dia, outra rota ou recarregar não gasta outra.
  - A aparição conta quando o balão entra na tela: a virada do dia com ele aberto não conta outra (o dia é lido por ref no efeito do `aoMostrar`).
  - O estado fica no aparelho (`via:convite-assistente:<userId>`, com `try/catch`): sem migration. **Sem armazenamento** (`setItem` falha), o estado vale na memória da tela, como o `adiadasAqui` do `ConviteDoCanto`. Sem leitura nenhuma do armazenamento, o painel já trata o canto como visto (a regra do ponto de novidade): sem convite.
- **Precedência:** o do assistente ganha do convite do ERP e do de "continuar". No dia em que o do assistente apareceu, os outros dois esperam o dia seguinte (`erpEspera`): um balão por dia. A precedência sai do `deveConvidar`, antes da espera de 600 ms: o balão que entra é o que fica.
- **O `ConviteDoCanto` não chama `useAssistente()`** (ele é montado sem provider nos testes). Recebe a prop opcional `assistente`, que o painel passa. Sem a prop, vale o comportamento de antes.
- **As boas-vindas do painel:** com `!a.carregando && a.conversas.length === 0` (e nenhuma conversa aberta), um cartão no lugar da saudação e das sugestões: "Oi, eu sou sua assistente. Posso fazer isto por você:".
  - Administrador: "Melhorar minha IA" (manda `PEDIDO_DO_CONVITE`) e "Uma resposta da IA saiu errada" (manda "A IA respondeu errado um cliente").
  - Membro: "Quem está esperando resposta?" (manda o mesmo), "Minhas tarefas de hoje" ("Quais são minhas tarefas de hoje?") e "Negócios parados há mais de 7 dias" ("Quais negócios estão parados há mais de 7 dias?").
  - As ações ficam desligadas enquanto a assistente responde.
  - Enquanto as conversas carregam, o painel vazio fica sem botões (`aria-busy`). Se a leitura falhou (`conversasFalharam`), ficam a saudação e as sugestões de hoje.
  - Depois de escolher uma ação (ou uma sugestão), o foco vai para o campo no computador e para a área da conversa no celular.
  - Com alguma conversa, o painel segue como hoje (inclusive as sugestões a cada "Nova conversa"). "Ver meu dia" entra com a PR do "Seu dia".
- Textos em português do Brasil, frases curtas, sem travessão. O ciano é detalhe, nunca texto.

## 2. Contratos

```ts
// src/lib/assistente/convite.ts (puro, fora o armazenamento com try/catch)
export const MAX_APARICOES_DO_CONVITE = 2;
export const TEXTO_DO_CONVITE = "Posso deixar sua IA de atendimento mais afiada agora. Quer ver?";
export const PEDIDO_DO_CONVITE = "Melhore o prompt do meu agente";
export interface EstadoDoConvite { aparicoes: number; ultimoDia: string | null; dispensadoEm: string | null; aceito: boolean }
export const ESTADO_VAZIO: EstadoDoConvite;
export interface CtxDoConvite {
  admin: boolean; tourVisto: boolean; cantoVisto: boolean; jaConversou: boolean; carregando: boolean; enviando: boolean;
  naCasca: boolean; hoje: string; estado: EstadoDoConvite;
}
export function diaDoConvite(agora: Date): string;                  // diaDeBrasilia de src/lib/painel.ts
// admin && tourVisto && !cantoVisto && !jaConversou && !carregando && !enviando && naCasca
//   && !aceito && dispensadoEm !== hoje && (ultimoDia === hoje || aparicoes < MAX_APARICOES_DO_CONVITE)
export function deveConvidar(ctx: CtxDoConvite): boolean;
export function aoMostrar(estado: EstadoDoConvite, hoje: string): EstadoDoConvite;   // uma aparição por dia
export function aoDispensar(estado: EstadoDoConvite, hoje: string): EstadoDoConvite; // dispensadoEm = hoje
export function aoAceitar(estado: EstadoDoConvite): EstadoDoConvite;
export function erpEspera(estado: EstadoDoConvite, hoje: string): boolean;          // ultimoDia === hoje
export function lerConvite(userId: string): EstadoDoConvite;        // try/catch, forma conferida campo a campo
export function gravarConvite(userId: string, e: EstadoDoConvite): void;

// src/components/assistente/ConviteDoCanto.tsx
export interface AssistenteDoConvite {
  userId: string; cantoVisto: boolean; jaConversou: boolean; carregando: boolean; enviando: boolean; aceitar: () => void;
}
export function ConviteDoCanto(props: { mostrar: boolean; assistente?: AssistenteDoConvite }): JSX.Element;

// src/components/assistente/BoasVindas.tsx
export interface AcaoDasBoasVindas { rotulo: string; pergunta: string }
export const ACOES_DE_ADMIN: readonly AcaoDasBoasVindas[];
export const ACOES_DE_MEMBRO: readonly AcaoDasBoasVindas[];
export function BoasVindas(props: { admin: boolean; desabilitado: boolean; aoEscolher: (pergunta: string) => void }): JSX.Element;
```

## 3. Tarefas e critério de aceite

| # | Tarefa | Aceite (sim ou não) |
|---|---|---|
| T1 | `convite.ts` e testes | Cada regra do `deveConvidar` tem teste que falha se ela sair: só admin; só depois do tour; nunca com o canto visto; nunca com conversa; nunca carregando nem enviando; só na casca; aceito não volta; não volta no dia do "Agora não"; no máximo 2 dias. `aoMostrar` conta uma por dia; `aoDispensar`; `aoAceitar`; `erpEspera` só no dia da aparição; `diaDoConvite` no fuso de Brasília; `lerConvite` com valor estranho. |
| T2 | O convite no `ConviteDoCanto` | Ganha do ERP e do continuar; os dois esperam o dia; "Me mostra" chama `aceitar` e o aceite não volta; "Agora não" e Esc guardam o dia; a aparição conta só na tela; não aparece para membro, com canto visto, com conversa, carregando ou enviando; sem armazenamento, vale na memória; testes antigos verdes. |
| T3 | `BoasVindas` no painel vazio | Admin e membro com as ações certas; o clique manda a pergunta; desabilitado enquanto envia; com conversa (ou carregando), não aparece; testes; prints em 1280 e 390. |

**Em paralelo:** T2 e T3 depois de T1.

## 4. Fica de fora

O convite para membro (vem com o "Seu dia" e o "onde fica") e "Ver meu dia" nas boas-vindas.
