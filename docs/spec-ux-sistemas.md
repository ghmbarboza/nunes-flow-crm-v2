# Spec: o cartão "Sistemas da sua empresa" (banho de UX)

Pedido do Pedro em 20/11, às 14:29 (o print do cartão: "Essa tela está ruim"). Perguntas e esboço às 14:31; ok às 14:35, com as 4 recomendações. Trilha Ajustes, branch `feat/ux-sistemas-da-empresa`. Só front: sem function e sem migration.

## Decisões

1. **Uma linha por sistema.** A inicial num quadrado, o nome (texto, sem link), o estado com o detalhe e **um botão só**: "Continuar" (falta terminar), "Gerenciar" (conectado) ou "Conectar de novo" (desconectado). Os três abrem a conversa da conexão daquela linha (`linkDaConexao(id)`).
2. **"Conectar outro sistema"** (contorno, com o ícone de mais) quando há pelo menos um sistema: no topo do cartão a partir de 900 px, embaixo da lista abaixo disso (`useMidia(CONSULTA_DO_CELULAR)`; um só no DOM, na ordem em que aparece). Sem nenhum sistema: o convite de hoje, com o principal "Conectar meu sistema".
3. **Tamanho das outras telas.** Título 17 (`--via-fs-cartao`), texto 15 (`--via-fs-corpo`), estado 14 (`Estado` do kit), botões do kit no tamanho padrão (40 no computador, 44 no celular). Sai o `BOTAO_GRANDE` (56).
4. **Onde parou.** "Falta terminar. Parou no passo N de 3: <rótulo>", com o passo que a conversa guarda (`jornada.passo`) e os rótulos da barra da conversa (`PASSOS_DA_BARRA`: Seu sistema, Acesso, Conferência). Sem o passo (falha na leitura, valor desconhecido): só "Falta terminar".
5. **Conectado:** o estado é só "Conectado" (a conexão pelo Studio nem sempre dá leitura à IA). "Gerenciar" abre a conversa, que já confere, troca a chave, muda o que a IA faz e desconecta. Na conexão feita pela conversa (`daJornada`), o "..." da linha (`MenuDaLinha`) tem "Desconectar", que abre embaixo da linha a confirmação de hoje (mesmos textos, mesmo erro, mesmo "Tentar de novo").
6. **Ordem:** falta terminar, conectado, desconectado. Dentro de cada grupo, a do banco (o mais novo primeiro). `a_conectar` e `dispensada` continuam fora.
7. **O texto do cartão** fica o aprovado de hoje ("Conecte o programa onde você cadastra clientes, produtos e pedidos, como Bling, Omie ou Tiny. A IA passa a trabalhar com esses dados."). O do esboço era ilustração.
8. Sem tabela no banco: "Esta parte ainda está sendo preparada. Volte em breve.", sem link (como hoje). Todo link do cartão esquece os Primeiros passos (`esquecerPrimeirosPassos`, como hoje). O tour continua achando `#integracoes-ferramentas`.
9. **Da revisão final (20/11):** "passo N de 3" não quebra no meio; "Conectar outro sistema" no tamanho do texto também no celular; as linhas sem "..." guardam o lugar dele quando outra linha tem, para os botões ficarem alinhados; depois de desconectar, o leitor de tela ouve "O Bling foi desconectado."; a confirmação usa o mesmo texto da conversa (`TEXTOS.confirmarDesconectar`); a linha que deixa de ser desligável no meio da confirmação fecha a confirmação e leva o foco ao título. Fora do cartão, duas mudanças pequenas: o botão que é link (`BotaoLink`) deixa de ficar sublinhado no hover, no app todo (o `a:hover` global vencia o kit); e a fala da conversa depois de desconectar manda tocar em "Conectar de novo", que é o botão que o cartão mostra agora.

## Contratos

`src/components/settings/sistemas/linhas.ts` (puro, testado):
- `type SituacaoDaConexao = "falta_terminar" | "conectado" | "desconectado"`;
- `situacaoDaConexao(l: LinhaFerramenta): SituacaoDaConexao | null` (null: fora da lista);
- `conexoesDoCartao(linhas: LinhaFerramenta[]): LinhaFerramenta[]` (filtra e ordena, estável);
- `nomeDoSistema(l: LinhaFerramenta): string` (catálogo, o nome escrito ou "Seu sistema") e `nomeNaFrase(l)` (o de reserva em minúscula, no meio da frase);
- `inicialDoSistema(nome: string): string` (a primeira letra ou número, maiúscula; "S" de reserva);
- `daJornada(l: LinhaFerramenta): boolean` (igual ao de hoje);
- `lerPasso(bruto: unknown): PassoDaJornada | null`;
- `estadoDaConexao(l: LinhaFerramenta, passo: PassoDaJornada | null): { tom: TomEstado; rotulo: string }`;
- `acaoDaConexao(l: LinhaFerramenta): { rotulo: string; rotuloAcessivel: string; para: string; testId: string }`.

`src/components/settings/sistemas/usePassosDasConexoes.ts`:
- `usePassosDasConexoes(orgId: string | null, linhas: LinhaFerramenta[]): Record<string, PassoDaJornada>`: lê `id, passo:jornada->>passo, v:jornada->>v` das linhas `conectando` da org, ao montar e quando o id ou o `updated_at` de uma delas muda; jornada de outra versão fica de fora (a conversa recomeçaria do passo 1). Erro: `{}` e `console.warn`. Resposta velha não vence a nova. Sem nada por terminar, o que foi lido some. A leitura crua (`lerPassosCrus`, em `src/lib/ferramentaExterna.ts`) usa o `tabela()` de lá, um dos dois acessos sem tipo à tabela que já existiam (o outro é o da conversa, em `src/components/conexao/servicos.ts`; `DIVIDA_TECNICA.md`, item 10).

`src/components/listas/MenuDaLinha.tsx` ganha dois opcionais: `refDoBotao?: Ref<HTMLButtonElement>` (o "...", para a confirmação devolver o foco) e `aoFecharFoco?: (evento: Event) => void` (o `onCloseAutoFocus` do menu, para o foco ir à confirmação em vez de voltar ao "...").

`src/lib/ferramentaExterna.falso.ts`: o `select` do banco falso passa a devolver também as colunas `apelido:coluna->>chave` e a anotar as colunas pedidas (`Chamada.colunas`).

O cartão sai de `IntegrationsTab.tsx` para `src/components/settings/sistemas/SistemasDaEmpresa.tsx` (+ `.module.css`); o teste dele vai junto (`SistemasDaEmpresa.test.tsx`).

## Tarefas e critério de aceite

| # | Tarefa | Aceite (sim ou não) |
|---|---|---|
| T1 | Fundação: `linhas.ts`, `usePassosDasConexoes.ts`, o falso e o `MenuDaLinha` | Testes do puro e do hook passam; o `MenuDaLinha` sem os opcionais fica igual. |
| T2a | Sem sistemas | Título, texto aprovado e "Conectar meu sistema" (principal) para `/integracoes/conectar`; sem lista. |
| T2b | Com sistemas | Ordem falta terminar, conectado, desconectado; cada linha tem 1 link de ação para a conversa dela e nenhum link no nome. |
| T2c | Onde parou | "Falta terminar. Parou no passo 2 de 3: Acesso" com o passo; "Falta terminar" sem ele. |
| T2d | Conectar outro sistema | Contorno, para `/integracoes/conectar`; no topo a partir de 900 px, embaixo da lista abaixo disso; um só. |
| T2e | Desconectar | "..." só na conexão da conversa; a confirmação de hoje; foco no "Desconectar" dela; "Cancelar" devolve o foco ao "..."; confirmar chama `conexao desconectar`; depois, foco no título; erro com "Tentar de novo". |
| T2f | Sem tabela, Primeiros passos e tour | Como hoje (decisão 8). |
| T2g | Tamanho | Nenhum 56 px nem texto de 18; botões do kit no padrão. |
| T3 | Prints 1280 e 390 | Com sistemas (falta terminar, conectado, desconectado), sem sistema e com a confirmação aberta. |

O cartão é pequeno: a construção é uma parte só. Na revisão final, 2 revisores em paralelo (código e dados; tela, acessibilidade e textos), 1 corretor e a checagem do corrigido.
