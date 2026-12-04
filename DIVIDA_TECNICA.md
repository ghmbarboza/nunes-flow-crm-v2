# Dívida técnica

Itens conhecidos e conscientemente adiados. Cada entrada registra o que está
assim, por que foi aceito, e o que dispararia a correção.

---

## 1. Bucket `avatars` com leitura pública

**Estado:** o bucket `avatars` é público (`public = true`). Qualquer pessoa com a
URL de um avatar consegue abri-lo sem sessão.

**Reportado como:** warning do scanner de segurança do Lovable
(2026-07-28), com a descrição "as policies dependem apenas da convenção de
nomes de pasta".

**Por que não foi corrigido junto com o hardening de 2026-07-28:**

A parte do warning sobre "depender de convenção de nomes" **não procede**. A
policy de escrita compara a primeira pasta do caminho com `auth.uid()` e é
avaliada pelo RLS no servidor, não pelo cliente. Um usuário não consegue gravar
na pasta de outro, mesmo forjando o caminho. A escrita está correta.

O que sobra é a leitura pública, e para foto de perfil isso é a escolha comum e
normalmente deliberada: avatar aparece em lista de equipe, em atribuição de
lead e em comentário, e bucket privado obrigaria URL assinada com renovação em
todos esses pontos. O custo é real e o dado exposto é uma foto de perfil que a
própria pessoa subiu para ser vista.

**O que dispararia a correção:**

- O produto passar a tratar avatar como dado sensível (ex.: cliente
  corporativo com exigência contratual de mídia privada).
- O bucket passar a guardar qualquer coisa além de foto de perfil.
- Enumeração virar risco concreto — hoje o nome do objeto é o UUID do usuário,
  então não é adivinhável, mas uma URL vazada é permanente.

**Correção quando for a hora:** tornar o bucket privado, restringir o SELECT a
`authenticated` e servir os avatares por `createSignedUrl`, com cache no
cliente para não assinar a cada render de lista.

**Referência:** o mesmo desenho de caminho escopado foi aplicado ao
`whatsapp-media` em `supabase/migrations/20260729100001_hardening_seguranca.sql`
— serve de modelo, com a diferença de que lá o bucket ficou privado.

---

## 2. A IA padrão não é Claude (com a chave da Anthropic, é)

**Estado:** `supabase/functions/_shared/ai.ts` monta uma fila de provedores a
cada chamada: as chaves da organização guardadas no Vault (Anthropic, OpenAI,
Gemini), depois o secret `ANTHROPIC_API_KEY` do projeto, e por último o AI
Gateway do Lovable, que funciona sem configurar nada. Como o Gateway **não
serve modelos Claude a este app** (só Google e OpenAI), quem não tem chave
roda em Gemini. A chave da Anthropic se cadastra em Configurações ›
Integrações, ou na conversa, quando a IA falha na hora da atendente (de 10 a
16/11/2026 o onboarding a pedia logo no começo). Com ela, as respostas e as
outras tarefas saem pelo Claude Haiku 5.5, e o Gateway vira a rota de reserva
(chave sem crédito, no limite ou fora do ar).

**Por que ficou assim:** as três functions de IA exigiam `ANTHROPIC_API_KEY`, que
nunca foi configurada — as três respondiam 500 e o onboarding era intransponível
no passo 3. A `LOVABLE_API_KEY` é provisionada automaticamente, então o Gateway
funciona sem ninguém configurar nada. A chave por organização veio depois, para
o cliente pagar só o que usa, direto à Anthropic.

**Consequência prática:** os prompts são agnósticos de fornecedor (pedem JSON ou
texto puro, e a estrutura é validada na volta), mas a redação muda de modelo
para modelo. O prompt da atendente escrito no onboarding ainda sai pelo Gateway
(a chave é pedida depois da conversa); quem quiser a versão do Claude gera de
novo em Configurações › IA.

**O que ainda falta medir, com chave de verdade:** o caminho da Anthropic só tem
teste automático com respostas simuladas. Tempo e qualidade do Haiku 5.5 nas
respostas e nas gerações longas (um provedor que não é o último da fila tem 45 s
para responder antes de a reserva assumir), e o custo real por resposta. O
roteiro está em `TESTE_MANUAL.md`, "A chave da Anthropic".

O Studio de integrações manda até 600 mil caracteres de manual numa chamada, o
que pode passar de 100 mil tokens. O Haiku 5.5 cobra pelo tamanho do pedido:
acima de 100 mil tokens de entrada, o pedido inteiro paga cinco vezes mais
(US$ 0,50 por milhão de tokens de entrada e US$ 2,50 de saída, em vez de 0,10 e
0,50; tabela conferida em 10/11/2026 em
platform.claude.com/docs/en/models/haiku-5-5/overview). O pedido cabe com folga
(o modelo aceita 1 milhão de tokens de entrada e 128 mil de saída; o Studio
pede até 18 mil de saída), então nada é recusado pelo tamanho: só custa mais.
Falta medir com um manual grande.

**Como mudar de modelo:** sem redeploy, por variável de ambiente. Por tarefa:
`AI_ANTHROPIC_MODEL_CHAT` (respostas), `AI_ANTHROPIC_MODEL_ESTRUTURADO` (o que
sai de um clique: prompt do agente, kit, integrações, perfil do negócio e
diagnóstico) e `AI_ANTHROPIC_MODEL_ANALISE` (o que roda sozinho: análise de cada
conversa e ligação e a previsão de fechamento ao abrir um negócio);
`AI_ANTHROPIC_MODEL` troca as três. O mesmo vale para `AI_GATEWAY_MODEL`,
`AI_OPENAI_MODEL` e `AI_GEMINI_MODEL`. O otimizador do assistente (a tarefa
`otimizacao`, com o modelo mais forte de cada provedor) só muda com a variável
dele, `AI_ANTHROPIC_MODEL_OTIMIZACAO` e as dos outros provedores: a variável do
provedor não mexe nele. Os padrões estão em
`supabase/functions/_shared/modelosDeIA.ts`.

**Ficou de fora:** cache de prompt (cortaria o custo de entrada das respostas),
nível de raciocínio por tarefa e a conversa que termina com mensagem da própria
atendente (a Anthropic recusa e a resposta sai pela reserva).

---

## 3. ~~Passo 3 do wizard não tem caminho manual~~ — RESOLVIDA em 2026-07-29

**Era:** em `StepIA`, o botão de avançar era `disabled` enquanto não houvesse
blocos gerados. Não existia opção de escrever o prompt à mão nem de pular a
etapa, então qualquer indisponibilidade do provedor — 429, timeout, Gateway fora
— deixava o onboarding intransponível. O usuário via "Não foi possível gerar" e
não tinha para onde ir.

**Aconteceu em produção em 2026-07-29**, antes da correção: a geração falhou e o
passo 3 travou. A causa da falha nunca foi identificada, provavelmente 429 por
gerações em sequência curta.

**Como foi resolvida:** quando a geração falha, a tela oferece "Continuar com um
rascunho". `src/lib/promptRascunho.ts` monta os 8 blocos a partir do contexto já
coletado nos passos 1 e 2, sem chamar a IA, e o usuário revisa e avança
normalmente.

Duas decisões que fazem o rascunho ser aceitável:

1. **Não inventa.** O módulo não tem conhecimento de setor nenhum: reorganiza o
   que o usuário informou e marca `[COMPLETAR]` onde falta, dizendo o que
   preencher. Um template que fabricasse regras de financiamento imobiliário ou
   protocolos de saúde seria pior que não gerar nada — o usuário ativaria a IA
   confiando num texto que ninguém escreveu. Há teste unitário que falha se o
   rascunho mencionar termos de setor não fornecidos.
2. **Não ativa a IA.** Salvar por este caminho grava `is_active: false` de forma
   explícita (não confiando no default da coluna) e anota a versão como
   "Rascunho montado no setup sem IA — revise antes de ativar". Um prompt que a
   IA não escreveu não começa a atender cliente sozinho.

**Cobertura:** 11 testes unitários em `src/lib/promptRascunho.test.ts` e o e2e
"passo 3: falha da IA oferece rascunho e não trava o wizard". O e2e força a falha
interceptando a chamada, em vez de depender de o provedor estar fora — o teste
antigo só rodava quando a IA estava indisponível e por isso era pulado quase
sempre.

**O que ficou pendente:** o rascunho não importa FAQs nem objeções, porque essas
vinham do modelo. O usuário começa com base de conhecimento vazia e a preenche em
Configurações > IA.

---

## 4. Conexão Gmail sem credencial OAuth configurada

**Estado:** o botão "Conectar Gmail" em `/inbox` falha com "GOOGLE_CLIENT_ID não
configurado". As functions `gmail-auth-url`, `gmail-oauth-callback` e
`_shared/google.ts` estão prontas, mas os secrets `GOOGLE_CLIENT_ID` /
`GOOGLE_CLIENT_SECRET` nunca foram cadastrados no Supabase.

**Reportado como:** `http-500` na auditoria automatizada de 2026-07-30 — a
varredura clicou o botão e capturou a resposta.

**Por que não é defeito de código:** o frontend mostra a causa real num toast
(via `erroDeFunction`, da PR #22) e a function responde 500 com mensagem
explicativa em vez de quebrar. O fluxo inteiro depende de credencial criada no
Google Cloud Console (OAuth consent + client web), que é decisão de configuração
do produto, não de implementação.

**O que dispararia a correção:** decisão de ativar o canal de email para
clientes. Aí: criar o OAuth client no Google Cloud Console com o redirect
`<SUPABASE_URL>/functions/v1/gmail-oauth-callback`, cadastrar os dois secrets e
o `APP_URL` no Supabase, e testar o ciclo conectar → sincronizar → enviar.

---

## 5. CRM planejado (Parte 1): o que ficou para depois

**Estado:** o onboarding pergunta para que a empresa usa o CRM, monta um modelo
por regras (sem IA), mostra a prévia e grava o aprovado em
`organizations.crm_model`. O menu, o dock, o tour e a entrada na plataforma
seguem o modelo. Ficou de fora, de propósito:

- **A Parte 2:** os dados guiados pelo modelo (a planilha de produtos, por
  exemplo) e o papel da atendente por objetivo. O texto livre ("Quer contar com
  as suas palavras?") é guardado e ainda não muda nada: é a IA da Parte 2 que
  vai lê-lo.
- **Reordenar as áreas e escolher a tela inicial à mão.** Ajustar só liga e
  desliga áreas; desligar a tela inicial passa a vez à primeira que sobrar, e
  religar devolve o lugar e a vez (o menu depende só do que está ligado).
  Mudar os objetivos e montar de novo descarta os ajustes, sem avisar.
- **Editar o funil pelo painel de Configurações.** Em Configurações ›
  Primeiros passos › O seu CRM o funil só aparece, com o caminho para
  Configurações › Automações › Funil. Só a prévia do onboarding, numa empresa
  sem negócios, mexe nas etapas.
- **O Dashboard não muda por objetivo.** "Acompanhar números" abre no Dashboard
  de sempre.
- **O tour para em 5 áreas.** Modelo com mais áreas: as outras não ganham
  parada.

**Consequências da ordem nova (achados da revisão da fundação):**

- Quem fecha a aba depois de aprovar a atendente e antes de responder a
  pergunta do sistema reabre no canal, sem a pergunta (a etapa `ia` fecha a
  fase da atendente; a pergunta não tem marca própria).
- Desde 16/11/2026 o onboarding não tem mais a tela da chave. A chave continua em
  Configurações › Integrações, com o lembrete em Ajuda, e a conversa a oferece
  se a IA falhar na hora da atendente.

**Ressalvas achadas lendo o código (C9, 10/11/2026):**

- **Aprovar são três gravações em sequência**, não uma transação: o funil
  (ou só os motivos de perda), o modelo e a etapa `pipeline` com a marca
  `modelo`. O modelo vem depois do funil de propósito: `crm_model` gravado
  garante que o funil já foi tratado, e a conversa da atendente não aplica o
  funil do setor por cima dele. Falha no funil ou no modelo: a tela diz,
  deixa tentar de novo (as três aguentam repetição) e "Seguir e ajustar
  depois" leva ao funil do setor, aplicado pela conversa. Falha só na etapa:
  o modelo e o funil ficaram gravados, a tela diz isso, e quem fechar a aba
  ali reabre no "Seu CRM", com o que aprovou.
- **A etapa do funil pode ficar aberta num caminho estreito.** Quem segue sem
  guardar o modelo, escreve a atendente, fecha a aba antes de a conversa
  aplicar o funil, reabre (cai no "Seu CRM") e segue sem guardar de novo
  chega ao fim sem o funil do setor, e o preparo diz "As etapas do seu
  setor". Precisa de duas falhas de gravação em duas visitas. O conserto é a
  fase da atendente só fechar com o funil fechado (`src/components/setup/fase.ts`),
  e pede cuidado com o cache do progresso na troca de fase.
- **Dois admins ao mesmo tempo:** o último a guardar vence. Configurações relê
  a organização ao abrir o planejador, o que encurta a janela, mas não há
  trava. O modelo de uma versão futura (`versao` diferente de 1) é lido como
  "sem modelo", e guardar por cima grava a versão de hoje: a Parte 2 deve
  acrescentar campos sem trocar a versão e preservar os que não conhece.
- **O e2e só alcança o funil da conversa forçando um erro.** Com o modelo
  aprovado, a etapa do funil já vem fechada; a conversa só aplica o funil para
  quem seguiu por "Seguir e ajustar depois". O `e2e/setup-wizard.spec.ts`
  chega lá derrubando a escrita em `organizations` na tela do modelo (o
  funil, que é gravado antes, pode já ter entrado; a conversa aplica o do
  setor em seguida, e o `afterAll` devolve as etapas). Se a tela passar a
  gravar por outro caminho (uma RPC, por exemplo), esse atalho do teste
  precisa acompanhar.
- **O e2e não cobre** o menu visto por quem é da equipe, a seção "O seu CRM"
  de Configurações, a prévia de celular nem a edição das etapas do funil na
  prévia (ela só existe na empresa sem negócios, e a organização de teste é a
  de verdade, com ou sem negócios). Estão no
  `TESTE_MANUAL.md`, em "O CRM planejado", e nos testes de unidade.
- **O cliente sem tipo** em `src/hooks/useModeloDoCRM.ts` (`supabase as unknown
  as SupabaseClient`) fica até o `types.ts` regenerado pelo Lovable trazer
  `crm_model`. Sem a coluna no banco, o `beforeAll` do e2e do onboarding falha
  de propósito, dizendo isso.

**O que dispararia a correção:** o pedido da Parte 2, ou uma empresa pedir para
reordenar o menu. A gravação em sequência vira uma função no banco (uma
transação só) se o erro entre a primeira e a última gravação aparecer em uso.

---

## 6. Painel (Dashboard): as contas no navegador, sem agregação no banco

**Estado:** o painel lê as linhas do período e do período anterior (contatos,
negócios criados, negócios ganhos e conversas) em páginas de 1.000 e faz as
contas no navegador (`src/lib/painel.ts`). Em "Todo o período", que é o padrão,
lê tudo desde o começo. Uma empresa com 20 mil conversas faz 20 chamadas em
sequência só nelas na primeira visita, e o painel relê a cada visita.

- **SLA e NPS ainda leem sem páginas** (`useSlaReport`, `useNpsReport`): com mais
  de 1.000 conversas (ou respostas) no período, contam só as primeiras 1.000.
  Já era assim antes.
- **"Negócios abertos" e "Em aberto (forecast)"** contam os negócios criados no
  período que estão abertos agora, como antes. Com um período escolhido, não são
  todos os abertos.
- **Receita pela data do ganho** (`closed_at`), como em Metas. Pelo comentário
  do importador (`supabase/functions/_shared/importar.ts`), o banco preenche a
  data do ganho: o negócio ganho importado sem a data de fechamento da origem
  conta no dia da importação, como em Metas. A receita histórica aparece como um
  pico nesse dia.
- **As pontas da linha que somam menos dias** (hoje, que não acabou, e o começo
  cortado pelo período) ficam tracejadas no gráfico; o valor não é ajustado por
  dia. A linha pequena de cada cartão não usa essas pontas.
- **O custo de montar o painel no navegador** (`montarPainel`): medido com 50 mil
  linhas em cada lista (~167 mil no total), levava ~0,5 s antes de guardar o dia
  de cada hora. Depois, ~0,1 s em 30 dias e ~0,3 s em "Todo o período" (linhas
  espalhadas por anos, quase uma por hora, o pior caso para esse cache). Num
  celular médio, conte de 3 a 4 vezes isso, a cada visita.

**O que dispararia a correção:** uma empresa passar de uns 20 mil registros numa
das quatro tabelas, ou o painel demorar mais de 2 segundos para abrir. Aí, uma
função no banco (com a checagem da organização) que devolve as séries por dia e
os totais, e a tela só desenha.

---

## 7. Contato do suporte lido e gravado com o cliente sem tipo

**Estado:** `src/lib/ajuda.ts` lê e grava `organizations.ajuda` (o WhatsApp e o
horário do "Falar com o suporte do Flow CRM", Configurações > Geral) com `supabase as
unknown as SupabaseClient`, sem os tipos do banco. É o único arquivo que faz
isso para essa coluna.

**Por quê:** a coluna vem da migration
`supabase/migrations/20261111190000_contato_da_ajuda.sql`, e o
`src/integrations/supabase/types.ts` só ganha `ajuda` quando o Lovable aplicar a
migration e regenerar os tipos (ele não se edita à mão). Com o cliente tipado, a
leitura e o `.update({ ajuda })` não compilam. O conteúdo é conferido ao ler
(`contatoDaAjuda`), e uma leitura que falha (banco ainda sem a coluna) cai no
contato padrão, sem derrubar a tela.

**Quando tirar:** assim que o `types.ts` regenerado trouxer `ajuda` em
`organizations`. Aí `cliente()` volta a ser o `supabase` tipado, o cast do
`data` some e o `tsc` confere a coluna.

---

## 8. Propostas do assistente lidas e decididas com o cliente sem tipo

**Estado:** `src/hooks/usePropostaAssistente.ts` lê `assistente_propostas` e chama
as funções `aplicar_proposta_assistente` e `descartar_proposta_assistente` com
`supabase as unknown as SupabaseClient`, sem os tipos do banco. É o único arquivo
que faz isso para essa tabela e essas funções.

**Por quê:** a tabela e as funções vêm da migration
`supabase/migrations/20261118180000_assistente_propostas.sql`, que ainda não foi
aplicada. O `src/integrations/supabase/types.ts` só ganha essas definições quando
o Lovable aplicar a migration e regenerar os tipos (ele não se edita à mão). Com o
cliente tipado, o `.from("assistente_propostas")` e os `.rpc(...)` não compilam. O
que volta do banco é conferido ao ler (`lerProposta` e `lerResultadoDaDecisao`):
linha ou resposta com forma estranha não derruba o card.

**Quando tirar:** assim que o Lovable aplicar a migration e o `types.ts` regenerado
trouxer `assistente_propostas` e as duas funções. Aí `cliente()` volta a ser o
`supabase` tipado e o `tsc` confere as colunas e os argumentos.

---

## 9. O estado do símbolo na conversa de conexão, que a tela não mostra mais

**Estado:** `src/components/conexao/useJornadaConexao.ts` ainda guarda
`simbolo: EstadoSimbolo` e chama `trabalhar("check")` em quatro pontos (~2181,
~2344, ~2392 e ~2473). Desde que o cabeçalho da conexão passou a mostrar o rosto
da assistente no lugar do símbolo, a tela só lê `simbolo === "carregando"` (o
"trabalhando…" e o anel do rosto): o check não aparece em lugar nenhum.

**Por quê:** o hook espera outra PR, a parte 2 do ajuste 1a (a chave da Anthropic
na conversa de conexão). Mexer nele agora cruzaria as duas.

**Quando tirar:** na parte 2 do ajuste 1a, que já vai mexer no hook: trocar
`simbolo` por `trabalhando: boolean` e tirar os `trabalhar("check")`.

---

## 10. A tabela `ferramentas_da_empresa` lida e gravada com o cliente sem tipo

**Estado:** `ferramentas_da_empresa` é acessada sem os tipos do banco
(`supabase as unknown as SupabaseClient`) em dois lugares: o `tabela()` de
`src/lib/ferramentaExterna.ts` e o `tabela()` de `src/components/conexao/servicos.ts`
(a conversa "Conectar meu sistema"; o comentário do topo dele ainda diz que a
tabela não está nos tipos). Do primeiro sai também `lerPassosCrus`, a
leitura de `id, passo:jornada->>passo, v:jornada->>v` que o cartão "Sistemas da
sua empresa" usa para dizer em que passo a conexão parou
(`src/components/settings/sistemas/usePassosDasConexoes.ts`, que não tem cliente
próprio).

**Por quê:** a tabela já está no `src/integrations/supabase/types.ts`, mas, com o
cliente tipado, o `select` com `->>` faz o `tsc` parar em "Type instantiation is
excessively deep and possibly infinite" (TS2589). Ler a `jornada` inteira pelo
cliente tipado não serve: ela pesa até 220 KB por linha. O contrato é o local
(`LinhaFerramenta`), e o que volta é conferido ao ler (no cartão, `lerPasso` e a
versão da jornada: valor estranho vira só "Falta terminar").

**Quando tirar:** quando o `@supabase/supabase-js` do projeto inferir o `->>` sem
estourar (testar com `npx tsc --noEmit -p tsconfig.app.json` depois de uma
atualização da biblioteca), ou se a leitura do passo passar a ser uma função no
banco. Aí os dois `tabela()` voltam a ser o `supabase` tipado e o `tsc` confere as colunas.

---

## 11. O erro de lista com "Tentar de novo" em várias cópias

**Onde:** o mesmo bloco (`<div data-testid="error-state">` com `Aviso tom="erro"` e "Tentar de novo") nasceu em cada tela do acabamento das Configurações (`feat/ux-configuracoes-acabamento`): `importacao/pecas.tsx` (`ErroAoCarregar`), `settings/integracoes/ErroDeLeitura.tsx`, `PipelineSettings.tsx`, `CaptureFormsSettings.tsx`, `FollowupSettings.tsx`, `LibraryPage.tsx`, `CampaignsPage.tsx` e `campaigns/TemplatesTab.tsx`. Umas giram o botão enquanto relê, outras não.

**Por quê:** as partes foram feitas em paralelo, e nenhuma podia mexer no kit.

**Quando tirar:** quando uma PR mexer em duas dessas telas: uma peça só (no kit ou em `src/components/listas/`), com o giro, e as telas passam a usá-la, sem trocar o `error-state` que os e2e procuram.
