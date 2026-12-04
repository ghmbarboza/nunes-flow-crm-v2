# Spec: o rosto da assistente em todo lugar

Pedido do Pedro em 19/11, às 18:40: o ícone da assistente na plataforma é diferente do onboarding, e ele quer o mesmo padrão. Às 18:43 ele escolheu o rosto, porque a pessoa já conheceu a assistente pelo rosto no onboarding e assim a reconhece para abrir. Às 18:45 ele escolheu o rosto também no botão do canto. Trilha Ajustes, branch `feat/assistente-rosto`. Só front: sem function e sem migration.

## 1. Decisões

- **O rosto é a assistente.** Onde ela está parada, como pessoa, aparece o rosto. É o `AvatarAssistente`, a mesma foto do onboarding (`public/avatar-assistente.webp`), com o rosto desenhado de reserva se a foto não carregar. Os lugares são:
  1. **O botão do canto** (`BotaoDoCanto`), em 52 px e redondo, com borda branca de 2 px e a sombra flutuante de hoje. Continuam o ponto ciano de novidade, o `id`, o `data-testid` e o `aria-label`. O hover e o foco reforçam a sombra, e o foco usa `--via-anel`. Ao apertar, nada muda de tamanho. O `data-simbolo-gatilho` sai: ele só serve para o hover do símbolo (`Simbolo.module.css`).
  2. **O guia do tour no canto** (`TourDaPlataforma`, `GUIA`), com o anel que pulsa enquanto ele fala. O elemento `tour-guia` continua o mesmo, com o mesmo tamanho: é nele que o voo da chegada pousa.
  3. **O cabeçalho do painel** (40 px), com o anel enquanto a assistente responde (`a.enviando`).
  4. **A marca de autor no começo de cada turno da assistente** (20 px), e no "digitando".
  5. **A barra do show** (28 px).
  6. **O cabeçalho da conversa "Conectar meu sistema"** (40 px), com o anel enquanto ela escreve. Sai o `avatar` passado ao `CabecalhoConversa`, que já usa o rosto por padrão, como no onboarding: um padrão só. Os estados de "lendo" e "pronto" continuam no texto embaixo do nome (`estado`), e o `data-testid="conexao-simbolo"` sai junto com o símbolo. O voo do canto até o avatar e a volta continuam com o símbolo, como o voo do despertar no onboarding.
- **O símbolo VIA fica no movimento e na marca:**
  - o despertar do onboarding, o preparo e a fusão do canal;
  - os voos, em que o símbolo pousa onde o rosto aparece: no cabeçalho do chat do onboarding e, na chegada à plataforma, no guia do canto;
  - o check do canal conectado, o palco do login, o logo do menu, a tela de carregamento e o ícone da aba.
- **Texto:** o anúncio da novidade para leitor de tela passa a ser "A assistente está no canto inferior direito. Clique nela para conversar." (`ANUNCIO_NOVIDADE`).
- O ponto de novidade continua ciano, como detalhe. O anel que pulsa é o do onboarding: navy a 35%, global (`src/index.css`), e a cor não muda. Nenhum texto em ciano.

## 1a. A assistente no feminino, nas telas

Decisão do Pedro em 19/11, às 19:15 ("Só as telas"): o rosto é de mulher, então as telas falam "a assistente". A Central de ajuda troca o ícone de robô pelo rosto (32 px, com anel branco no navy) e passa a "Pergunte à assistente" e "Ela consulta…"; o painel passa a "Fechar a assistente"; a busca sem resultado, o aviso do histórico e as recusas da proposta também. Um teste guarda contra a volta das frases antigas (`src/test/assistente/assistenteNoFeminino.test.ts`). A fala da IA fica como está: sem function para publicar.

## 1b. Decisões da revisão da fundação (19/11)

- **Canto:** a caixa continua de 52 (contam com ela o `LADO_DO_CANTO`, o círculo do painel e a folga do convite) e o rosto também tem 52. A borda branca de 2 px é um anel de `box-shadow` (56 à vista), nunca `border`. A sombra, o hover, o foco e o `:active` ficam no próprio `.canto`; o hover e o foco repetem o anel branco (o `--via-anel` já começa por ele). O fundo do círculo é branco, para o botão não ficar vazio enquanto a foto não pinta.
- **Guia do tour:** o mesmo anel branco, a mesma sombra e o mesmo fundo do canto, sempre: na casa, a troca pelo canto não pisca; na viagem, ele passa pelo menu navy e pelo conteúdo branco. O foco visível vai no próprio `.ponto`. O tamanho continua `GUIA` (44), e o `scale` que leva a 52 na casa fica. Sai o estica da viagem (`scale(1.06, 0.94)`), que amassa um rosto. O anel pulsa 3 vezes a cada parada (menos de 5 s), não sem parar.
- **Chegada:** o símbolo desvanece no guia e o rosto entra em 240 ms, como no onboarding (`soltar({ desvanecer: true })` e a entrada do avatar). Com movimento reduzido, sem animação.
- **Painel:** o disco que abre e fecha o painel a partir do canto deixa de ser navy e passa a ser o branco do painel. As posições ficam.
- **Conexão:** sai o `avatar` (e com ele o `estadoSimbolo` e o import do `Simbolo`). O rosto é o padrão do `CabecalhoConversa`, com o anel no `escrevendo` (que já junta `digitando` e `trabalhando`) e o testid `conversa-avatar`. Na saída, o rosto some no mesmo quadro em que o símbolo pousa no avatar, para não ficar para trás no chat fechado. O check do símbolo no cabeçalho deixa de existir; o texto embaixo do nome continua.
- **Código que perde o uso:** a prop `avatar` do `CabecalhoConversa` sai (um padrão só). O CSS do `[data-simbolo-gatilho]` em `Simbolo.module.css`, a doc e o teste dele saem: o canto era o único uso.
- **Testids:** `canto-rosto`, `tour-rosto`, `assistente-rosto` (cabeçalho), `assistente-autor-rosto` e `assistente-barra-rosto`; na conexão, `conversa-avatar`. O rosto desenhado leva `<testid>-reserva`. Nada de `canto-assistente`, `canto-convite` ou `canto-continuar`, que são do convite.
- **Fundo claro:** na barra do show (28) e na marca de autor (20), o rosto ganha um anel fino em `--via-linha`, porque o fundo da foto é quase branco e some no branco.
- **Revisão final (19/11):** na saída da conexão, o chat recolhido some junto com o rosto (fase `saiu`), para não deixar um disco branco durante o voo. O ponto de novidade fica sobre o claro, então usa `--via-ciano-forte`. O contorno transparente do guia (alto contraste) vai só no foco, como no canto. Aceito, sem mudar: na casa, o `scale(1.1818)` também cresce o anel (2,36 px) e a sombra do guia, e na troca pelo canto a diferença não se vê; a volta da conexão ao canto troca o símbolo pelo rosto de uma vez, sem vão (cruzar pediria mudar o `VooSimbolo`); com movimento reduzido, o guia fica sem o anel, porque parado ele viraria uma borda a parada inteira.
- **Import:** o rosto vem sempre de `@/components/conversa/AvatarAssistente`, nunca de `@/components/conversa` (o `index.ts` leva o CSS da conversa para o pacote principal; ver `conversa/ids.ts`).

## 2. Contratos

```ts
// src/components/conversa/AvatarAssistente.tsx: ganha testId, porque a tela pode ter vários rostos
export function AvatarAssistente(props: { tamanho?: number; pensando?: boolean; className?: string; testId?: string }): JSX.Element;
// testId padrão: "conversa-avatar" (o de hoje). O rosto desenhado leva `${testId}-reserva`.
```

## 3. Tarefas e critério de aceite

| # | Tarefa | Aceite (sim ou não) |
|---|---|---|
| T1 | O rosto nos 6 lugares | Cada lugar mostra o `AvatarAssistente` (com o testid da lista; na conexão, `conversa-avatar`) e nenhum `Simbolo` (`[data-desenho]`); o anel acende no painel enquanto envia, no guia enquanto fala e na conexão enquanto escreve. O botão do canto mantém o id, o testid, o nome acessível e o ponto de novidade. Sem a foto, entra o rosto desenhado. |
| T2 | O símbolo onde ele fica | O despertar, o preparo, a fusão, o check do canal, o login e a chegada continuam com o símbolo; o voo da chegada ainda pousa no guia (`tour-guia`), e a troca cruza em 240 ms, no mesmo passo. O canto e o guia têm foco visível, anel branco e sombra no próprio botão. |
| T3 | Texto e testes antigos | O anúncio novo. Os testes que procuravam o símbolo nesses lugares mudam de propósito. Prints em 1280 e 390: o canto, o painel com resposta, a barra do show, o guia do tour e a conversa de conexão. |

Cada comportamento tem teste que falha se ele sair. Um construtor só.

## 4. Fica de fora

Trocar a foto. O símbolo do despertar e dos voos. A fala da IA (a function `assistente` se apresenta como "o assistente do CRM") e as notas de versão gravadas pelo banco ("Antes do assistente").
