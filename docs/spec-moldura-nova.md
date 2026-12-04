# Spec: a moldura nova e o Dashboard (PR 1 do banho de UX)

Pedido do Pedro em 19/11: um banho de UX em todas as telas, menos poluído e com cara de produto. Diagnóstico no doc "Diagnóstico de UX do Flow CRM" (https://claude.ai/artifact/JH5u4fHcMszQ6CfVG9A8h4); prévia local com vídeo mostrada às 15:20. Branch `feat/moldura-nova`, de `origin/main` 2eeab10.

## Decisões (do Pedro, 19/11, 15:29)
1. Esta sessão toca o trabalho, dentro da trilha Ajustes.
2. Uma PR por área, cada uma com as janelas dela: 1) a moldura e o Dashboard (esta); 2) Vendas, com Contatos; 3) Atendimento; 4) Análises; 5) Configurações.
3. Vendas espera o merge da `feat/telemetria`, que trava o `ContactsTable.tsx`. Esta PR não toca arquivo travado.
4. Controles de 40 px e canto de 10 px em toda a plataforma interna, inclusive janelas, menus e avisos. Login e onboarding ficam como estão.
5. Conferir o hover de todos os botões: nenhum some, nenhum fica da cor do fundo. Corrigir os detalhes achados.

## Premissas (da sessão)
- Só front: nenhuma function nem migration.
- Muda a forma, não o que a tela faz. As exceções já estavam na prévia: o período fica à vista, a saudação sai do Dashboard, o tour e o Sair vão para o menu da conta.
- No computador (900 px ou mais) não há topo: a tela começa no cabeçalho dela. No celular, o topo e o dock seguem.
- Todo movimento desliga com "reduzir movimento" do sistema.
- O que a varredura do hover achar fora do que esta PR causa, e fora de componente compartilhado, fica anotado para a PR da área.

## Contratos

### Tokens (`Casca.module.css`)
Valem no `body` que tem a casca, para chegar às janelas e menus (abrem fora da casca):
`--via-r-pilula: 10px`, `--via-r-icone: 10px`, `--via-sombra-card: 0 0 0 1px var(--via-linha)`. A partir de 900 px: `--via-controle: 40px`, `--via-controle-campo: 40px`, `--via-controle-principal: 44px`, `--via-controle-compacto: 34px`, `--via-fs-campo: 0.9375rem` e `--casca-topo: 0px`.

### `CabecalhoDaTela` (`src/components/via/CabecalhoDaTela.tsx`)
`{ titulo: string; resumo?: ReactNode; acoes?: ReactNode; children?: ReactNode; className?: string }`. Um `<header>` com o `h1`, o resumo (some abaixo de 600 px), as ações à direita e as ferramentas (`children`) embaixo. Entra com `data-entrada` (ordens 0 e 1).

### `Segmentado` (`src/components/via/Segmentado.tsx`)
`<V extends string>{ rotulo: string; opcoes: readonly { valor: V; rotulo: string; total?: number }[]; valor: V; aoMudar: (v: V) => void; className?: string; testId?: string }`. `role="radiogroup"` com `aria-label`; cada opção é `role="radio"` com `aria-checked` e só a escolhida no Tab. As setas trocam a escolha. A escolha aparece na hora (o fundo desliza) e `aoMudar` roda em `startTransition`.

### `useContagem` (`src/hooks/useContagem.ts`)
`useContagem(alvo: number, elemento: RefObject<Element>, duracao = 900): number`. Sobe de onde estava até o alvo quando o elemento aparece na tela. Sem movimento (preferência do sistema, ou sem `matchMedia` ou `IntersectionObserver`), devolve o alvo direto.

### Menu lateral (`MenuLateral.tsx`) e topo (`Topo.tsx`)
- Topo do menu: a marca e o recolher (`menu-recolher`), que aparece com o cursor no menu ou no foco.
- Só a navegação rola. Um marcador único desliza até o item ativo.
- Pé: a conta (`menu-conta`), que abre para cima com "Ver o tour de novo" (`menu-tour`, para quem já viu) e "Sair" (`menu-sair`), e o sino.
- O canal de notificações é assinado uma vez, na `CascaLayout` (o sino aparece no menu e no topo do celular).
- `Topo` é só do celular: a marca, o sino e a conta.

### Dashboard
`CabecalhoDaTela` "Dashboard" com Exportar (menu: planilha CSV, imprimir). Filtros: `Segmentado` do período (`reports-period`: tudo, 7, 30, 90 e 365 dias), responsável e canal. Os indicadores contam; as barras das listas enchem quando aparecem (`data-visivel`).

## Tarefas (critério de aceite: sim ou não)
1. Fundação na branch: tsc verde, e Dashboard, Contatos, Negócios e Configurações abrem sem erro.
2. Varredura do hover em todas as rotas internas, em 1280, na `main` e na branch, mais janelas e menus abertos: existe o relatório, e cada caso tem destino (corrigido aqui ou anotado para a área).
3. Depois das correções, a varredura não acha botão que some no hover, nem hover da cor do fundo, nem texto com contraste abaixo de 4,5:1 no hover, nas telas que esta PR muda.
4. Textos do menu navy com contraste de 4,5:1 ou mais.
5. Telas de altura cheia (WhatsApp, Email, Agenda) sem rolagem dupla nem corte, com o topo a 0 no computador.
6. Testes: os que mudaram pelo desenho, atualizados; novos para `Segmentado`, `useContagem`, a conta no menu, o sino assinado uma vez e as barras que enchem ao aparecer. vitest verde.
7. tsc, eslint e build verdes.
8. Prints do Dashboard em 1280 e 390 e de 4 outras telas com a moldura, mostrados ao Pedro.

## Execução
- Em paralelo: a varredura (tarefa 2) roda enquanto os testes (tarefa 6) são atualizados.
- Revisão: 1 revisor lê o diff da fundação contra esta spec. No fim, 1 revisor por área (casca, Dashboard, kit e tokens) em paralelo; depois a correção e a checagem só do corrigido.
