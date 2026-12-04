# Spec: o "Seu dia" do assistente

Pedido do Pedro em 18/11, às 20:10: depois do onboarding, a pessoa precisa usar o assistente no dia a dia, e não só para melhorar a IA. Ok às 20:19, com todas as recomendações (o funcionamento da abertura foi detalhado às 20:16). Trilha Ajustes, branch `feat/assistente-seu-dia`.

## 1. Decisões

- **O que é.** A tela inicial do painel do assistente (seção 1a): o dia da pessoa, tirado dos dados, com uma ação em cada linha. É conta nos dados, sem IA: abre na hora e não gasta crédito. A IA só entra no rascunho de mensagem.
- **Onde roda.** O resumo é montado no navegador, com as consultas do próprio usuário (RLS) e uma função pura. Nada de function nova para o resumo: o número do botão precisa dele em toda carga da página. A única parte no servidor é o rascunho, uma ação nova da function `assistente`.
- **As linhas, nesta ordem** (linha sem item não aparece):
  1. **Esperando você:** conversa com a equipe (`status = human_takeover`, que já exclui as fechadas), com o cliente esperando pela regra da caixa de entrada (`unread_count > 0` ou sem `first_response_at`, como em `src/lib/sla.ts`). Tempo desde `last_message_at ?? created_at`. Membro: as conversas com `assigned_to` dele. Administrador: as dele e as sem responsável.
  2. **Reuniões de hoje:** `appointments` do dia de Brasília, sem as canceladas, as feitas e as em que o cliente não veio. Membro: `owner_id` dele. Administrador: as dele e as sem dono (seção 1c).
  3. **Tarefas:** `activities` sem `completed_at`, com `due_date` até o fim de hoje (atrasadas e de hoje). Membro e administrador: as do próprio usuário.
  4. **Negócios parados:** abertos, criados há 7 dias ou mais (`created_at`), sem atividade (inclusive a troca de etapa que o histórico grava) nem mensagem na conversa do negócio (a ligada pelo `deal_id` ou, sem ela, a do contato: seção 1c) nos últimos 7 dias; os 5 de maior valor. Não usa `updated_at`, porque o `predict-deal-close` grava no negócio só de abrir o cartão. Membro e administrador: os do próprio usuário (`owner_id`). Fica de fora o negócio cuja conversa tem follow-up automático pendente (`followup_executions.status = pending`). Leitura: por valor, do maior para o menor, em lotes, parando ao achar 5 parados; o movimento só é conferido nesses lotes, e a mensagem vem de `conversations.last_message_at`, sem ler as mensagens.
  5. **Meta do mês:** quanto falta na meta de receita (`revenue`) do mês, pelo `useSalesGoals` (a mesma conta da tela de Metas). Membro: a meta individual dele. Administrador: a da empresa (`assign_type = team` sem `team_id`). Com mais de uma, vale a de `period_kind = "mes"` e, entre elas, a primeira por `period_end`. Sem meta, a linha não aparece. Carrega só com o painel aberto: o `useSalesGoals` lê o período inteiro e não pode rodar em toda carga da página. Sem meta mensal (`period_kind = "mes"`), a linha não aparece.
  6. **Só administrador, a operação:** "Ontem a IA atendeu N conversas" e "M conversas esperam outras pessoas da equipe" (a regra da linha 1, com `assigned_to` de outra pessoa, só contada, com o painel aberto: seção 1c). O N conta as conversas sem baixar mensagens: `conversations` com `conversation_messages!inner(...)`, filtrando `is_from_ai`, `is_demo = false` e `sent_at` de ontem (dia de Brasília), com `{ count: "exact", head: true }`. Carrega só com o painel aberto.
- **Demonstração:** fica de fora em tudo que tem `is_demo` (conversas, negócios, tarefas, metas e mensagens). Reunião não tem essa marca.
- **O número do botão** é a soma das coisas a fazer: esperando + tarefas + negócios parados listados. Reunião, meta e operação não contam (por isso meta e IA de ontem podem esperar o painel abrir). Acima de 9, mostra "9+". Zerou, some.
- **As ações da primeira entrega** (as três aprovadas, mais atalhos que só navegam ou perguntam):
  - **Rascunho de mensagem** ("Sugerir resposta" na linha 1, "Escrever follow-up" na linha 4): a function `assistente` escreve um rascunho curto, no tom da empresa (`brand_tone`), com a conversa e a memória do cliente (`client_memory`). A memória vira texto antes de ir para o pedido. O texto cai no campo de mensagem da conversa (rota `rotaDaConversa(id)` = `/whatsapp?conversa=<id>`, texto pelo `state` da navegação, nunca pela URL) e quem envia é a pessoa. Janela de 24 h: na linha 1 a tela não sabe antes, e quem decide é o servidor (`provedorUsaTemplate` e `janelaFechadaNoServidor`). Na linha 4 a tela já sabe: 7 dias sem mensagem fecham a janela, então com `conversaUsaTemplate` (`src/lib/templateWhatsapp.ts`) não há botão de rascunho. Nos dois casos a linha diz "Passou 24 h. Responda com um modelo aprovado." e abre a conversa.
    - **Na function (T3):** o ramo `body.rascunho` entra no `index.ts` antes da checagem de `mensagem` e gasta a cota (`consumir_cota_assistente`). Conversa, mensagens, contato e negócio são lidos com o login da pessoa (`db`), nunca pelo `admin`; conversa que ela não vê dá 404. O `admin` fica só para a escolha da chave de IA. Resposta com 200: `{ rascunho }` ou `{ janela_fechada: true }`. Erro: `{ error }` com o código HTTP, como o resto da function; a tela lê com `erroDeFunction`. Limites: as últimas 20 mensagens, 500 caracteres cada, 400 tokens de saída, rascunho até 600 caracteres (vazio ou maior: tenta uma vez de novo). Fala do cliente, nome do contato e memória entram como dado, nunca como instrução; a memória vira texto com `blocoDoLead(lerMemoria(...))` de `_shared/leadState.ts`.
  - **Criar tarefa:** um cartão com título, quando e vínculo já preenchidos e editáveis. "Criar" usa o `useCreateActivity` (tipo `task`, do próprio usuário).
  - **Mover etapa:** um cartão com as etapas do funil do negócio (`useStages(funilId)` de `src/hooks/useDeals.ts`), Ganho e Perdido (com o motivo, como no `NegocioCompleto`). "Mover" usa o `useMoveDealStage` ou o `useUpdateDeal`, os mesmos da tela.
  - **Atalhos:** "Responder" e "Ver conversas" abrem a caixa de entrada; "Ver tarefas" abre `/tasks`; "Preparar" (reunião), "Ver o que pode fechar" (meta) e "Ver a equipe" mandam uma pergunta pronta ao assistente.
  - Toda ação aplicada deixa no negócio, ou no contato, uma nota (`activities`, tipo `note`) que começa com `NOTA_DO_SEU_DIA` ("Pela assistente: "). É o registro de que veio do assistente. Não é o `NOTA_ASSISTENTE` da Fase 1, que marca a versão do prompt. Depois de cada ação, a T5 manda recarregar `chaveDoSeuDia(userId)`.
- **Quando abre sozinho** (regras puras, cada uma com teste):
  - uma vez por dia (dia de Brasília), na primeira carga da plataforma;
  - só a partir do dia seguinte ao `organizations.setup_completed_at` (sem a data, conta como já passou e abre);
  - só com largura de 900 px ou mais; abaixo disso, aparece o balão no canto com a linha principal, no lugar do painel;
  - não abre: com o dia vazio (`pendentes === 0` e nenhuma reunião hoje; dia só com reunião abre, para oferecer o "Preparar"), com a primeira tela apontando para um alvo (id na rota ou `?conversa=`), com o tour ativo ou não visto, com qualquer convite do canto na tela (o do primeiro dia, o do sistema da empresa ou o de continuar; seção 1a), fora das rotas da casca (a regra já existe em `rotaDaCasca`, sem export, em `src/components/assistente/ConviteDoCanto.tsx`: a T5 exporta e reusa), ou com "Não abrir sozinho";
  - fechou sem usar 3 aberturas automáticas seguidas (não 3 dias do calendário): para de abrir sozinho e fica só o número. "Usar" é clicar numa linha ou ação do "Seu dia", ou mandar mensagem no painel. Ao abrir sozinho, `aoAbrirSozinho` grava o dia. Só a abertura automática conta para os dias sem uso; quando a pessoa abre pelo botão, a T5 chama `aoFechar(..., usou = true)`, o que zera a conta;
  - `decidirAbertura` só roda depois que o carregamento terminou. A primeira regra que bate decide, nesta ordem: desligado (pela pessoa ou sem uso), já abriu hoje, dia do onboarding, fora da casca, tour, convite na tela, dia vazio, link direto e, por último, tela estreita (vira balão). O balão segue as mesmas regras;
  - link direto é um uuid na rota ou um destes na busca: `conversa`, `conversation`, `mensagem`, `negocio`, `deal`, `contato`, `contact` ou `id`;
  - "Não abrir sozinho" é `desligarAbertura`; "Abrir sozinho todo dia" é `religarAbertura`, que também zera os dias sem uso;
  - a marca fica no aparelho, por usuário (`localStorage`, com `try/catch`): sem migration.
- **Textos** (português do Brasil, frases curtas, sem travessão; os fixos são constantes em `seuDia.ts`): "Bom dia, {nome}. Hoje:" (boa tarde a partir das 12h, boa noite a partir das 18h); "Tudo em dia. Nada esperando você agora."; rodapé "Não abrir sozinho" ou "Abrir sozinho todo dia"; desligado por falta de uso: "Parei de abrir sozinha porque você fechou sem usar 3 vezes seguidas." (seção 1c) Número do botão em navy, com o texto branco, no lugar do ponto de novidade (seção 1a): o ciano é só detalhe.

## 1a. Decisões de 20/11 (ok do Pedro às 09:43)

Entre 18/11 e 20/11 entraram o convite do primeiro dia e as boas-vindas do painel (#51), a assistente que abre a tela pedida (#55) e o rosto da assistente no canto (#56). O "Seu dia" se encaixa assim:

- **No painel, o "Seu dia" é a tela inicial.** Ele fica no lugar do "Oi, {nome}. Em que posso te ajudar?" (a saudação dele já é "Bom dia, {nome}. Hoje:"), e as sugestões, ou as boas-vindas de quem nunca conversou (`BoasVindas`), ficam logo abaixo. Com uma conversa aberta, o painel mostra a conversa, como hoje. Ao abrir sozinho, o painel começa na tela inicial, como o "Nova conversa", e a conversa anterior continua no histórico.
- **No botão do canto, o número toma o lugar do ponto de novidade.** Com número (`rotuloDoNumero`), o rosto mostra o número em navy, com o texto branco, e o ponto ciano não aparece; sem número, o ponto volta a valer como hoje. O número entra no nome acessível do botão ("Fale com a assistente. 3 coisas esperando você.").
- **Um balão por dia, com o "Seu dia" no fim da fila.** Os balões do canto seguem a ordem do `ConviteDoCanto`: o do primeiro dia, o do sistema da empresa, o de continuar e, por último, o do "Seu dia" (abaixo de 900 px, ou no computador quando a pessoa já está mexendo na tela: seção 1c). Com qualquer convite do canto na tela, o "Seu dia" não abre sozinho nem mostra o balão naquele dia; fica só o número. A abertura espera o `ConviteDoCanto` decidir o balão dele (ou nenhum), além do carregamento do "Seu dia".

## 1b. Decisões da revisão da fundação (20/11)

O revisor conferiu a fundação contra a `main` de 20/11. Nada quebra o que compila; estas decisões completam a spec:

- **Tarefas (linha 3):** só do tipo `task` (a reunião vira atividade `meeting` por gatilho e já tem a linha 2). O prazo é lido com `diaDoPrazo` e `situacaoDoPrazo` (`src/components/activities/prazo.ts`), como a tela de Tarefas: tarefa antiga gravada à meia-noite UTC não conta como de hoje.
- **Parados (linha 4):** a regra é uma função pura exportada (`estaParado`), usada pelo `montarSeuDia` e pelo laço de lotes do `useSeuDia`. Negócio sem etapa (`stage_id` nulo) não tem "Mover etapa"; negócio sem conversa não tem rascunho. Follow-up pendente é `status = "pending"`.
- **Reuniões (linha 2):** sem `status = "cancelled"`, com a hora em Brasília.
- **Saudação:** a hora sai de `Intl` com o fuso de Brasília (`FUSO` de `src/lib/painel.ts`), nunca de `getHours`. Sem nome: "Bom dia. Hoje:".
- **Meta (linha 5):** `useSalesGoals(periodo, { enabled })` (a opção é nova, sem mudar a tela de Metas), com `periodoQueContem("mes", hoje)`; fora da demonstração; membro: `assign_type = "individual"` com o `user_id` dele; administrador: `"team"` com `team_id` nulo. Depois de Ganho ou Perdido, recarregar também `["sales-goals", orgId]`.
- **Criar tarefa:** nos negócios parados ("Criar tarefa", título "Falar com {contato ou negócio}", dia = hoje). `TarefaSugerida.quando` é um dia ("AAAA-MM-DD"), gravado com `dataParaISO`.
- **Mover etapa, Ganho e Perdido:** como o `NegocioCompleto` (#57): lê o negócio com `useDeal(id)`, confere os campos obrigatórios da etapa (`missingRequiredFields` e o `RequiredFieldsDialog`), passa a probabilidade da etapa; Ganho grava `status: "won", probability: 100`; Perdido grava `status: "lost", probability: 0` e o motivo (opcional, "Sem motivo específico").
- **Nota `NOTA_DO_SEU_DIA`:** no mover, no Ganho, no Perdido e no criar tarefa ("Pela assistente: etapa mudada para Proposta.", "Pela assistente: negócio ganho.", "Pela assistente: tarefa criada."). No rascunho não: quem envia é a pessoa. Aviso curto de sucesso, porque o item some da lista.
- **`linhaPrincipal` (o balão):** a primeira linha com item, na ordem esperando, tarefas, parados, reuniões, pelo total da linha ("2 clientes esperando você.", "3 tarefas para fazer."). Meta e operação nunca (não carregam com o painel fechado).
- **Perguntas prontas:** "Preparar" pergunta "Me ajuda a preparar a reunião {título} de hoje?"; "Ver o que pode fechar", "Quais negócios podem fechar este mês para bater a meta?"; "Ver a equipe", "Como está a equipe hoje?".
- **Número no botão:** nome acessível "Fale com a assistente. 1 coisa esperando você." (ou "N coisas", ou "Mais de 9 coisas"). O anúncio de novidade continua quando há número. O número não pisca quando o painel abre: `carregando` é só das consultas do número.
- **`ConviteDoCanto` para todos:** `mostrar` passa a ser "canto na tela e tour visto"; uma prop nova `admin` vale só para os 3 convites de hoje (o do primeiro dia, o do sistema da empresa e o de continuar). O balão do Seu dia é o último da fila, com testid `canto-seu-dia`, o título `linhaPrincipal` e os botões "Ver meu dia" e "Agora não". `rotaDaCasca` é exportada.
- **`aoDecidir`:** uma vez por carga, quando os dados do convite chegaram (conversas da assistente e sistemas da empresa prontos, ou sem tabela), com teto de 3 s (erro conta como nenhum), decidido pelas regras e não pelo `mostrar` passageiro; só entre os 3 convites (`"seu_dia"` não conta como convite na tela).
- **Um convite gasta o dia:** se um convite foi decidido para a tela, o Seu dia grava o dia (`aoConviteNoDia`) e não abre sozinho nem mostra o balão naquele dia. Convite que aparece depois que o Seu dia já abriu (dado que chegou tarde) aparece: a fila manda.
- **Balão do Seu dia:** "Ver meu dia" conta como abertura automática (sem uso ainda); "Agora não" e Esc contam como fechar sem usar (`aoFechar(..., false)`); o dia conta quando o balão entra na tela.
- **Tela inicial:** com as conversas carregando, o Seu dia já aparece e só a parte de baixo espera; com o Seu dia carregando, um esqueleto da seção; com erro, a saudação de hoje ("Oi, {nome}. Em que posso te ajudar?"), sem número. O parágrafo de ajuda continua. Com as `BoasVindas`, o título delas fica.
- **Onboarding pela metade (#54):** com `organizations.setup_completed !== true`, o Seu dia não abre sozinho (a T5 manda `diaDoOnboarding = hoje`): o aviso "Continuar configuração" do Dashboard fica na frente.
- **Depois de uma ação que navega:** o painel fecha depois do rascunho e do "Responder", em qualquer largura; nas outras, segue o `onNavegar` de hoje. Na linha 1, quando o servidor diz que a janela fechou, o item mostra `TEXTO_JANELA_FECHADA` com o botão "Abrir conversa", sem navegar sozinho.
- **Rascunho no servidor (T3):** entra no `index.ts` depois do `body` e antes do `if (!pergunta)`, com a cota igual à do chat. O 404 diz "Conversa não encontrada." (com acento: sem acento, o `erroDeFunction` lê como função não publicada). `conversa_id` que não é uuid dá 400. O módulo `_shared/assistente/rascunho.ts` continua puro (a tela importa dele): a ligação com o banco e a IA fica num orquestrador com as dependências injetadas. A janela de 24 h lê a última mensagem do cliente numa consulta própria, ignora a demonstração e tem teste de paridade com `src/lib/templateWhatsapp.ts`. A function e o front são publicados juntos: a function antiga responde 400 ao corpo do rascunho.
- **Rascunho no campo (T6):** o `Inbox` lê o `state` uma vez (também quando a pessoa já está na conversa: reage ao `location.key`) e passa o texto ao `MessagePanel` da conversa aberta (desde a #58, um só, com `key={conversa.id}`: o texto de uma conversa não passa para a outra). Depois limpa o `state` com `replace`, mantendo `?conversa=`. Sem campo (janela fechada ou conversa encerrada) ou sem a conversa na lista: descarta o rascunho e mostra um aviso curto.
- **Fora desta PR, anotado:** a ferramenta do assistente mede "parado" por `updated_at` (`_shared/assistente/ferramentas.ts`), o oposto da regra do Seu dia (para a trilha Bugs). O Inbox diz "template aprovado"; o Seu dia diz "modelo aprovado" (para o banho de UX do Atendimento alinhar).
- **e2e:** o `e2e/auth.setup.ts` grava a marca do Seu dia como desligada pela pessoa, como já faz com o convite.

## 1c. Decisões da revisão final (20/11)

- **Pessoa já mexendo na tela (ok do Pedro):** se a abertura automática decide "painel" e a pessoa já está mexendo (foco num campo, num link, num item de lista ou num diálogo, ou um clique ou tecla desde que entrou), o Seu dia vira o balão do canto, também no computador, e o dia conta quando o balão entra.
- **Reuniões do administrador:** as dele e as sem dono, como a linha 1 (com as da empresa toda, o painel dele abriria todo dia por reunião dos outros). Reunião já feita ou em que o cliente não veio sai da linha.
- **Conversa do negócio:** a ligada pelo `deal_id` e, sem ela, a do contato (o vínculo não nasce com o negócio automático desligado nem no negócio criado à mão). Mensagem em qualquer uma conta como movimento.
- **No máximo 5 itens** em "Esperando você" e nas tarefas, com "Mais N." e o "Ver conversas" ou "Ver tarefas"; o número conta todos.
- **O número do administrador** lê só as conversas dele e as sem responsável; as dos outros viram uma contagem, só com o painel aberto.
- **Textos:** "Parei de abrir sozinha porque você fechou sem usar 3 vezes seguidas."; "N tarefas para fazer." (conta as atrasadas); "Quais negócios podem fechar este mês para bater a meta?"; "Meta batida". O valor sai na moeda do negócio.
- **Rascunho:** o valor do negócio não vai mais à IA; texto com marca dos dados é descartado e pedido de novo; conversa encerrada responde 409 antes da IA; o campo que já tem texto não é trocado (aviso).
- **Desempenho:** os cartões carregam sob demanda; a meta vale por 5 minutos no Seu dia; a IA de ontem é lida uma vez por dia.

## 2. Contratos

A fundação está em código (`seuDia.ts`, `aberturaDoDia.ts`, `rascunho.ts` dos dois lados e `useSeuDia.ts`); o código manda. Além do resumo abaixo: os tipos de cada consulta (`ConversaDoDia`, `NegocioDoDia` com `conversa: { id, channel, provider }`, `MetaDoDia` etc.), `DadosDoDia.negociosComMovimento`, os textos fixos (`TEXTO_DIA_VAZIO`, `TEXTO_JANELA_FECHADA`, `TEXTO_DESLIGADO_SEM_USO`, `RODAPE_DESLIGAR`, `RODAPE_RELIGAR`), `ehLinkDireto(rota, busca)`, `desligarAbertura(marca)`, `religarAbertura(marca)`, `Abertura.motivo: MotivoDaAbertura` e os limites do rascunho.

```ts
// src/lib/assistente/seuDia.ts (puro)
export type Papel = "admin" | "membro";
export type TipoDeLinha = "esperando" | "reunioes" | "tarefas" | "parados" | "meta" | "operacao";
export type Acao =
  | { tipo: "navegar"; rotulo: string; rota: string }
  | { tipo: "perguntar"; rotulo: string; pergunta: string }
  | { tipo: "rascunho"; rotulo: string; conversaId: string }
  | { tipo: "criar_tarefa"; rotulo: string; sugestao: TarefaSugerida }
  | { tipo: "mover_etapa"; rotulo: string; negocioId: string; funilId: string; etapaId: string };
export interface ItemDoDia { id: string; titulo: string; detalhe: string | null; acoes: Acao[] }
export interface LinhaDoDia { tipo: TipoDeLinha; titulo: string; itens: ItemDoDia[]; acoes: Acao[] }
export interface SeuDia { dia: string; saudacao: string; linhas: LinhaDoDia[]; pendentes: number }
export interface TarefaSugerida { titulo: string; quando: string; negocioId: string | null; contatoId: string | null }
export interface DadosDoDia { /* linhas cruas das consultas: conversas, reunioes, tarefas, negocios, followups, metas, iaOntem */ }
export function montarSeuDia(dados: DadosDoDia, agora: Date, papel: Papel, usuario: { id: string; nome: string }): SeuDia;
export function estaParado(n: NegocioDoDia, agora: Date, comMovimento: ReadonlySet<string>, conversasComFollowup: ReadonlySet<string>): boolean;
export function rotuloDoNumero(pendentes: number): string | null; // null, "1".."9" ou "9+"
export function linhaPrincipal(seuDia: SeuDia): string | null;     // o texto do balão
export function rotaDaConversa(id: string): string;                // "/whatsapp?conversa=<id>"
export const NOTA_DO_SEU_DIA = "Pela assistente: ";

// src/lib/assistente/aberturaDoDia.ts (puro)
export interface MarcaDoDia { ultimoDia: string | null; diasSemUso: number; desligado: null | "pessoa" | "sem_uso" }
export interface CtxAbertura {
  hoje: string; largura: number; rotaInicial: string; buscaInicial: string; diaDoOnboarding: string | null;
  tourAtivo: boolean; tourVisto: boolean; conviteNaTela: boolean; naCasca: boolean; pendentes: number;
  reunioesHoje: number; marca: MarcaDoDia;
}
export type Abertura = { modo: "painel" | "balao" | "nada"; motivo: string };
export function decidirAbertura(ctx: CtxAbertura): Abertura;
export function aoAbrirSozinho(marca: MarcaDoDia, hoje: string): MarcaDoDia; // ultimoDia = hoje
export function aoConviteNoDia(marca: MarcaDoDia, hoje: string): MarcaDoDia; // um convite gastou o dia (seção 1b)
export function aoFechar(marca: MarcaDoDia, hoje: string, usou: boolean): MarcaDoDia;
export function lerMarca(userId: string): MarcaDoDia;              // try/catch, padrão vazio
export function gravarMarca(userId: string, marca: MarcaDoDia): void;

// src/components/assistente/BotaoDoCanto.tsx (seção 1a)
// numero: o rotuloDoNumero(seuDia.pendentes). Com número, o ponto de novidade não aparece.
export function BotaoDoCanto(props: { /* as de hoje */ numero?: string | null }): JSX.Element;

// src/components/assistente/ConviteDoCanto.tsx (seção 1a)
export type TipoDoBalao = "assistente" | "convite" | "continuar" | "seu_dia";
// mostrar: canto na tela e tour visto (para todos); admin: só os 3 convites de hoje (seção 1b).
// seuDia: o balão do Seu dia (abaixo de 900 px), o último da fila; o texto é linhaPrincipal(seuDia).
// aoDecidir: chamado quando o ConviteDoCanto sabe qual balão mostra (ou null), para a abertura do Seu dia esperar.
export function ConviteDoCanto(props: { /* as de hoje */ admin: boolean; seuDia?: { texto: string; aoAbrir: () => void; aoDispensar: () => void } | null; aoDecidir?: (tipo: TipoDoBalao | null) => void }): JSX.Element;

// src/components/assistente/seuDia/SecaoSeuDia.tsx (T5b: a seção e os cartões; a T5a a põe no painel)
export function SecaoSeuDia(props: {
  seuDia: SeuDia | null; carregando: boolean; erro: Error | null; primeiroNome: string | null;
  desligado: MarcaDoDia["desligado"];
  aoUsar: () => void;                                    // marca o uso, para o aoFechar
  aoNavegar: (rota: string, opcoes?: { fecharPainel?: boolean; state?: EstadoDoRascunho }) => void; // o rascunho vai no state
  aoPerguntar: (pergunta: string) => void;
  aoAlternarAbertura: () => void;                        // "Não abrir sozinho" ou "Abrir sozinho todo dia"
}): JSX.Element;

// src/hooks/useSeuDia.ts
export function chaveDoSeuDia(userId: string): readonly ["seu-dia", string];
export function useSeuDia(opcoes: { painelAberto: boolean }): { seuDia: SeuDia | null; carregando: boolean; erro: Error | null };
// painelAberto = false: metas [] e iaOntem 0. O número do botão não depende delas.

// _shared/assistente/rascunho.ts (puro; src/lib/assistente/rascunho.ts reexporta o teto e os tipos)
export interface CorpoDoRascunho { rascunho: { conversa_id: string } }
export type RespostaDoRascunho = { rascunho: string } | { janela_fechada: true }; // sempre 200; erro é { error } + HTTP
export function montarPedidoDoRascunho(p: PedidoDoRascunho): { sistema: string; usuario: string };
export function lerRascunho(texto: string): string | null; // null se vazio ou acima de MAX_RASCUNHO (600)

// src/lib/assistente/rascunho.ts (todo da T6; a T5 só importa pedirRascunho e o simula)
export function pedirRascunho(conversaId: string): Promise<RespostaDoRascunho>; // erro: throw via erroDeFunction
```

## 3. Tarefas e critério de aceite

| # | Tarefa | Aceite (sim ou não) |
|---|---|---|
| T1 | `seuDia.ts` e testes | Cada regra das linhas tem teste que falha se ela sair: membro só vê o dele; demonstração fora; espera pela regra da caixa; dia de Brasília (teste às 22h30); top 5 por valor; follow-up pendente fora; "9+". |
| T2 | `aberturaDoDia.ts` e testes | Cada regra de abertura tem teste que falha se ela sair, inclusive os 3 dias sem uso e a volta pelo "Abrir sozinho todo dia". |
| T3 | Rascunho no servidor | `deno check` limpo; vitest do módulo puro; fala do cliente, nome e memória entram como dado, nunca como instrução; janela fechada não gera texto; leitura com o `db` da pessoa (conversa que ela não vê dá 404); gasta a cota; nada é enviado. |
| T4 | `useSeuDia` e as consultas | Usa o dia de Brasília (`src/lib/painel.ts`), limites nas consultas e paginação onde pode passar de 1.000 linhas; meta e IA de ontem só com o painel aberto; parados em lotes por valor; teste com o Supabase simulado. |
| T5 | Telas: a seção e os cartões (T5b, em `src/components/assistente/seuDia/`); o painel, o número e o balão (T5a) | Prints em 1280 e 390; o Seu dia no lugar da saudação do painel, com as sugestões ou as boas-vindas embaixo; o número no lugar do ponto de novidade e no nome acessível; o balão do Seu dia como último da fila do `ConviteDoCanto` e nenhuma abertura com convite na tela (seção 1a); nada abre sozinho onde as regras dizem que não; `rotaDaCasca` exportada de `ConviteDoCanto.tsx` e reusada; os cartões usam os hooks da tela, deixam a nota `NOTA_DO_SEU_DIA` e recarregam `chaveDoSeuDia`. |
| T6 | `src/lib/assistente/rascunho.ts` e o rascunho no campo da conversa | `pedirRascunho` lê erro com `erroDeFunction`; o `Inbox` lê o `state` uma vez, só na conversa certa, passa o texto ao `MessagePanel` e limpa (seção 1b); teste. |

**Em paralelo:** T1, T2, T3, T6 e T5b começam juntas, depois da fundação (os contratos acima em código; a T5b monta a seção com dados de exemplo). Depois, T4 (depende de T1) e T5a (depende de T2 e da T5b; simula o `useSeuDia` nos testes).

## 4. Fica de fora desta entrega

O resumo às 8h por WhatsApp ou e-mail (etapa 2), marcar reunião, o registro por texto livre, marcar tarefa como feita, os momentos no fluxo (a IA passou a conversa, a reunião em 1 h) e a semana do dono.
