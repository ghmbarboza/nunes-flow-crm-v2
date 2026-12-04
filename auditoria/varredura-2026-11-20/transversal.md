# Varredura transversal do front: padrões que quebram em qualquer tela (20/11/2026)

**Área:** `src/**` inteiro (fora `src/integrations/supabase/**`, gerado), na `main` em `ff809e5`. Só leitura.

**Como foi feita:** grep e scripts de leitura (em `/tmp/trv-scripts/`, fora do repositório) para cada um dos 13 padrões, e cada ocorrência citada aqui foi aberta e conferida no código. Saídas brutas guardadas em `/tmp/varredura/trv-*.txt` (cadeias de `select`, mutações, travessões).

**Ferramentas pedidas:**
- `npx tsc -p tsconfig.app.json --noEmit`: **não rodou de verdade.** O `npm ci` falhou (`/tmp/varredura/npm-ci.log`: o `package-lock.json` está fora de sincronia com o `package.json` em `@lovable.dev/vite-plugin-hmr-gate` 1.8.2 contra 1.8.3), então não há `node_modules`. O `tsc` global parou em `TS2688: Cannot find type definition file for 'vitest/globals'`. Saída em `/tmp/varredura/trv-tsc.txt`.
- `npx eslint src ...`: **não rodou.** O `eslint` global parou em `ERR_MODULE_NOT_FOUND: Cannot find package '@eslint/js'`. Sem ele, o padrão 8 (dependências de `useEffect`) foi conferido só nos 35 `eslint-disable-next-line react-hooks/exhaustive-deps` do código. Saída em `/tmp/varredura/trv-eslint.txt`.
- Vale anotar para a trilha Bugs: o lock fora de sincronia também quebra qualquer `npm ci` (CI e agentes).

**O que foi lido:** os 13 padrões do pedido sobre os 891 arquivos `.ts`/`.tsx` de `src`; a fundo, `src/hooks/**` (todas as consultas e mutações), `src/App.tsx`, `src/pages/SettingsPage.tsx`, `src/components/ui/dialog.tsx` e `sheet.tsx`, e os componentes citados em cada achado.

**O que ficou de fora:** as edge functions (só abri as 3 que somam `unread_count`, para confirmar o TRV-6); o comportamento das regras do banco (RLS), que não dá para ver daqui; o laço ou dado velho de `useEffect` fora dos 35 pontos com a regra desligada (pede o eslint); o padrão 9 foi medido pelo código, sem print.

**Padrões que deram limpos (sem achado):**
- 11, rotas: todo `navigate(`, `to=`, `href="/` e `?secao=`/`?aba=`/`?integration=`/`#âncora` aponta para rota ou aba que existe em `App.tsx` ou `SettingsPage.tsx`. O problema de navegação que sobrou é de permissão (TRV-8).
- 13, moeda e número: `formatCurrency` e as datas usam `pt-BR`; o único `R$` montado à mão (`FunilVivo.tsx:124`, `modelo/miniaturas/tipos.ts:20`) usa `toLocaleString("pt-BR")`. Só sobrou detalhe (TRV-19).
- 2, datas: nenhum `toISOString()` para o dia local nas telas; o dia de Brasília está em `painel.ts`, `TasksPage`, `SalesGoalsPage` e `jornada.ts`. Só sobrou detalhe (TRV-18).

---

### TRV-1 Mesclar contatos ignora o erro de 8 gravações e pode perder vínculos e tags
- Gravidade: BLOQUEIA
- Onde: Contatos › Mais ações › "Verificar duplicatas" › "Mesclar contatos"
- Passos: abrir Contatos, "Verificar duplicatas", escolher um par e "Mesclar contatos", com qualquer falha no meio (rede caindo, regra de acesso numa tabela, tempo esgotado).
- Acontece: as gravações que reapontam atividades, negócios, e-mails, conversas, mensagens programadas e tags não olham o `error`. Se uma falha, o código segue, marca o contato absorvido como mesclado e inativo (some da lista) e mostra "Contatos mesclados.". Os negócios e conversas que não foram reapontados ficam presos a um contato escondido. Nas tags, se o `upsert` falha, o `delete` roda mesmo assim e as tags do absorvido somem.
- Deveria: parar no primeiro erro, sem marcar o absorvido, e avisar. O ideal é tudo numa transação.
- Causa: `src/hooks/useContacts.ts:279-295`
  ```ts
  await supabase.from("activities").update({ contact_id: keepId }).eq("contact_id", mergeId);
  await supabase.from("deals").update({ contact_id: keepId }).eq("contact_id", mergeId);
  ... (emails, conversations, scheduled_messages: mesma forma, sem olhar error)
  const { data: mergedTags } = await supabase.from("contact_tags").select("tag_id")...
  await supabase.from("contact_tags").upsert(...);          // erro ignorado
  await supabase.from("contact_tags").delete().eq("contact_id", mergeId);  // roda mesmo assim
  ```
  Depois, `:304-312` marca `merged_into_id` e `is_active: false`. O `onSuccess` (`:325-329`) também não invalida `["conversations", orgId]` nem a linha do tempo.
- Correção sugerida: uma função no banco (`mesclar_contatos(keep, merge)`) que faz tudo numa transação; enquanto isso, `if (error) throw error` em cada passo antes de marcar o absorvido.
- Confiança: confirmado no código
- Já conhecido: não

### TRV-2 Campanha manda só para os primeiros 1.000 contatos, sem aviso
- Gravidade: BLOQUEIA
- Onde: Configurações › Campanhas › "Nova campanha" (passo do público e "Criar campanha")
- Passos: numa conta com mais de 1.000 contatos com WhatsApp, criar campanha para "Todos" (ou para uma tag com mais de 1.000 contatos).
- Acontece: `resolveAudience` lê `contacts` (e `contact_tags`) sem páginas. O PostgREST corta em 1.000: a prévia diz "1.000 contatos", `total_recipients` grava 1.000 e só 1.000 linhas vão para `campaign_recipients`. O resto não recebe, e nada avisa. No filtro por tag, o erro da leitura de `contact_tags` é ignorado: uma falha vira "Nenhum contato com essa tag.". Com milhares de ids, o `.in("id", ids)` também pode estourar o tamanho do endereço.
- Deveria: o público inteiro, contado com `count` e lido com `todasAsLinhas`.
- Causa: `src/hooks/useCampaigns.ts:71-95`
  ```ts
  let query = supabase.from("contacts").select("id, whatsapp_phone, custom_fields").eq("org_id", orgId)...
  const { data: tagged } = await supabase.from("contact_tags").select("contact_id").eq("tag_id", sourceTagId);
  ...
  const { data: contacts, error } = await query;   // sem .range: no máximo 1.000
  ```
  A prévia (`:110-125`) usa `recipients.length` como contagem.
- Correção sugerida: `todasAsLinhas` com `.order("id").range(de, ate)` nas duas leituras, o filtro de tag por junção (`contact_tags!inner(tag_id)`) em vez de `.in`, e `if (error) throw` na leitura das tags.
- Confiança: confirmado no código
- Já conhecido: não

### TRV-3 Conversa com mais de 1.000 mensagens esconde as mais novas
- Gravidade: BLOQUEIA
- Onde: WhatsApp (Inbox), painel da conversa aberta
- Passos: abrir uma conversa longa (mais de 1.000 mensagens, comum em cliente antigo ou após importar histórico em Configurações › Integrações › "Importar histórico").
- Acontece: as mensagens são lidas em ordem crescente de `sent_at`, sem páginas. O PostgREST devolve as 1.000 **mais antigas**: as mensagens novas, inclusive a que acabou de chegar, não aparecem. O atendente responde sem ver o que o cliente escreveu.
- Deveria: mostrar as mais recentes (ler em ordem decrescente com limite e carregar as antigas sob demanda).
- Causa: `src/hooks/useConversations.ts:119-123`
  ```ts
  .from("conversation_messages").select("*").eq("conversation_id", conversationId!)
  .order("sent_at", { ascending: true });
  ```
- Correção sugerida: `.order("sent_at", { ascending: false }).limit(N)` e inverter na tela, com "Ver mensagens anteriores" por `.lt("sent_at", maisAntiga)`.
- Confiança: confirmado no código
- Já conhecido: não

### TRV-4 Listas, buscas e contagens cortadas em 1.000 linhas
- Gravidade: CORRIGIR
- Onde: Contatos, Negócios (Kanban e Lista), Tarefas, Empresas, Produtos, WhatsApp, E-mail, Dashboard (SLA, NPS, previsão da IA) e os seletores de contato das janelas
- Passos: conta com mais de 1.000 contatos (ou negócios, atividades, conversas): abrir a tela, buscar um contato antigo, contar.
- Acontece: as listas leem sem páginas e a tela filtra e conta no navegador. Com mais de 1.000 linhas: o resumo e os números do seletor de status param em 1.000; a busca não acha o contato 1.001 (a busca é sobre a lista carregada); "Exportar" sai com 1.000; "Verificar duplicatas" só compara 1.000; as somas por etapa do Kanban ficam erradas; no Dashboard, o SLA e o NPS do período são calculados sobre 1.000 linhas quaisquer (a consulta nem tem ordem).
- Deveria: `todasAsLinhas` onde a tela precisa de todas; `count: "exact", head: true` para contar; busca no servidor para os seletores.
- Causa (lista completa, todas sem `.range`/`todasAsLinhas`):
  - `src/hooks/useContacts.ts:58-64` (`["contacts", orgId]`): Contatos (`ContactsPage.tsx:100-105` conta `contacts.length`; `:177` exporta), `DuplicatesDialog` (`ContactsPage.tsx:298`), `LinkContactDialog.tsx:19` (WhatsApp › "Vincular contato"), `ActivityFormDialog.tsx:50`, `EnrollDialog.tsx:20`, `LeadScoringPage.tsx:176`, `GroupsPanel`, `ContactImportDialog`
  - `src/hooks/useDeals.ts:175-179` (`["deals", orgId]`): Negócios Kanban e Lista, `ActivityFormDialog.tsx:51`
  - `src/hooks/useActivities.ts:59-68`: Tarefas (`TasksPage.tsx:93-138` conta pendentes e atrasadas)
  - `src/hooks/useCompanies.ts:38-42`: Empresas (`CompaniesPage.tsx:119` usa `companies.length`); `:73-79` e `:92-96` no drawer da empresa
  - `src/hooks/useProducts.ts:17-21` e `:52`: Produtos e serviços (`ProductsPage.tsx:67-69, 136`)
  - `src/hooks/useConversations.ts:63-67`: lista do WhatsApp (busca local em `ConversationList`)
  - `src/hooks/useEmails.ts:29-33`: E-mail
  - `src/hooks/useSlaReport.ts:52-58` e `src/hooks/useNps.ts:87-94`: cartões de SLA e NPS do Dashboard
  - `src/hooks/useDealPrediction.ts:55-59`: "Previsão da IA" do Dashboard
  - `src/hooks/useContactTimeline.ts:41-58`, `src/hooks/useDealTimeline.ts:23-32`, `src/hooks/useLeadScoring.ts:117`, `src/hooks/useContactGroups.ts:54,134`, `src/hooks/useAgentLoad.ts:139`, `src/hooks/useTags.ts:95`: listas por contato, negócio, grupo ou agente (só passam de 1.000 em contas grandes)
- As 3 que a pessoa mais sente: (1) a busca de Contatos e o "Vincular contato" do WhatsApp não acham o contato 1.001, e a pessoa cria um duplicado; (2) o resumo "1.000 contatos" e as somas do Kanban erradas; (3) SLA e NPS do Dashboard calculados sobre uma amostra.
- Correção sugerida: `todasAsLinhas` nas listas inteiras (com `.order("id")`), `count` nos resumos, e as janelas com seletor passando para a busca no servidor que já existe (`useBuscaDeContatos`, com limite).
- Confiança: confirmado no código
- Já conhecido: sim, em parte (`docs/ESTADO.md`, achados de 19/11: `useContacts` e `useActivities`). O resto da lista é novo.

### TRV-5 A Agenda e as Tarefas não mostram o que a IA e o servidor criam, até recarregar a página
- Gravidade: CORRIGIR
- Onde: Agenda e Tarefas (e qualquer tela sem tempo real)
- Passos: deixar a Agenda aberta (ou só visitá-la uma vez); a IA marca uma reunião pelo WhatsApp (ou chega uma pelo Cal.com, ou o `appointment-dispatcher` muda o status); voltar à Agenda pelo menu.
- Acontece: o `QueryClient` está com `staleTime: Infinity`, `refetchOnMount: false` e `refetchOnWindowFocus: false`. Uma consulta já carregada nunca relê sozinha. A Agenda e as Tarefas não assinam tempo real (só `contacts`, `deals`, `conversations`, mensagens, `calls` e `notifications` têm canal), então a reunião marcada pela IA só aparece com F5. O mesmo vale para empresas, produtos, e-mails e atividades criadas por automação.
- Deveria: a Agenda refletir o banco ao abrir (o banco já publica `appointments` no tempo real, pela varredura de 13/11).
- Causa: `src/App.tsx:48-57`
  ```ts
  queries: { staleTime: Infinity, refetchOnMount: false, refetchOnWindowFocus: false, refetchOnReconnect: false }
  ```
  e `src/hooks/useAgenda.ts:41-55` (`useAppointments`) sem `staleTime`, sem `refetchOnMount` e sem canal; `src/hooks/useActivities.ts:55-70` igual.
- Correção sugerida: canal de tempo real em `appointments` (filtro por `org_id`), como em `useDeals`, e `refetchOnMount: "always"` nas telas que o servidor também escreve (Agenda, Tarefas).
- Confiança: confirmado no código (falta ver ao vivo)
- Já conhecido: não

### TRV-6 A conversa aberta acumula "não lidas"
- Gravidade: CORRIGIR
- Onde: WhatsApp, conversa aberta; o número de não lidas na lista e no menu
- Passos: abrir uma conversa e deixar aberta; o cliente manda novas mensagens.
- Acontece: o webhook soma 1 em `unread_count` a cada mensagem (`evolution-webhook/index.ts:427`, `meta-webhook/index.ts:394`, `zernio-webhook/index.ts:262`), e a tela só zera ao trocar de conversa. A conversa que a pessoa está lendo fica com o selo de não lidas.
- Deveria: zerar enquanto a conversa está aberta (a cada mensagem nova que chega).
- Causa: `src/components/whatsapp/MessagePanel.tsx:241-244`
  ```ts
  // Ao abrir/atualizar, zera não lidas e rola para o fim.
  useEffect(() => {
    if (conversation.unread_count > 0) markRead.mutate(conversation.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversation.id]);
  ```
- Correção sugerida: depender também de `conversation.unread_count` (o comentário já promete "Ao abrir/atualizar").
- Confiança: confirmado no código
- Já conhecido: não

### TRV-7 Mudança que não chega às outras telas: o dado fica velho até recarregar
- Gravidade: CORRIGIR
- Onde: drawer da empresa, cartões do Kanban, Tarefas, WhatsApp, linha do tempo do contato
- Passos e o que acontece (com o `staleTime: Infinity` do TRV-5, o que não é invalidado não relê nunca):
  1. Abrir uma empresa em Empresas; ir a Negócios e criar um negócio dessa empresa (ou criar um contato dela); voltar e abrir a empresa: a seção "Negócios" e a "Contatos" continuam as antigas. As chaves `["company-deals", id]` e `["company-contacts", id]` (`src/hooks/useCompanies.ts:69, 88`) não são invalidadas em lugar nenhum do código.
  2. Renomear um contato: o Kanban, a Lista de negócios, Tarefas e o WhatsApp seguem com o nome antigo. `useUpdateContact` só invalida `["contacts"]` e `["contact", id]` (`src/hooks/useContacts.ts:119-121`), e o nome vem embutido em `deals`, `activities` e `conversations` (`useDeals.ts:48`, `useActivities.ts:28`, `useConversations.ts:20`). O mesmo com `useDeleteContact` (`:135`) e com a edição de empresa (`useCompanies.ts:136-140`, não invalida `deals` nem `activities`).
  3. Criar, mudar ou apagar um negócio: a linha do tempo do contato (`["contact_timeline", id]`, `useContactTimeline.ts:36`, que lista negócios) não muda. `useCreateDeal`, `useUpdateDeal` e `useDeleteDeal` (`src/hooks/useDeals.ts:238, 254-257, 326`) só invalidam `["deals"]` e `["deal", id]`.
- Deveria: cada mutação invalidar as chaves que mostram o mesmo dado.
- Correção sugerida: um `invalidarVendas(queryClient, orgId)` com prefixos (`["company-deals"]`, `["company-contacts"]`, `["contact_timeline"]`, `["deals"]`, `["activities"]`, `["conversations"]`) chamado nas mutações de contato, empresa e negócio.
- As 3 que a pessoa mais sente: o drawer da empresa sem o negócio recém-criado; o nome antigo do contato no Kanban; a linha do tempo do contato sem o negócio novo.
- Confiança: confirmado no código
- Já conhecido: não

### TRV-8 Telas de membro com links para Configurações, que só abrem para admin
- Gravidade: CORRIGIR
- Onde: Agenda › "Configurar agenda"; Dashboard vazio › "Trazer meus dados" e "Carregar dados de exemplo"; Ajuda › "O que já está pronto na sua conta" (todos os itens) e "Ir para Primeiros passos"; WhatsApp › "Enviar template" › "Criar um template"; E-mail › link para Integrações; Voz › "Configurações > IA"
- Passos: entrar como membro (não admin) e tocar em "Configurar agenda".
- Acontece: toda a rota `/settings/*` está atrás do `SoAdmin`, que mostra "Acesso restrito". Mas várias telas abertas a membro levam para lá sem checar o papel. Além disso, as abas que o próprio `SettingsPage` marca como de todos (Geral, Notificações, Agenda, Respostas rápidas, Automações...) nunca abrem para membro: ele não conecta o próprio calendário nem muda o próprio perfil.
- Deveria: esconder o link para quem não é admin, ou abrir as abas pessoais para membro (ver "Dúvidas de produto").
- Causa: `src/App.tsx:171-173` (`<SoAdmin>` em `/settings/*`) e `src/components/casca/SoAdmin.tsx:13`; contra `src/pages/SettingsPage.tsx:53-130` (abas sem `admin: true`) e `:238` (`visivel = isAdmin || !TAB_META[aba].admin`). Links sem checagem: `src/pages/AgendaPage.tsx:231`, `src/pages/DashboardPage.tsx:397, 401`, `src/components/ajuda/StatusDaConta.tsx:48-62`, `src/pages/HelpPage.tsx:224`, `src/components/whatsapp/SendTemplateDialog.tsx:110`, `src/pages/InboxPage.tsx:129`, `src/pages/VozPage.tsx:237`.
- Correção sugerida: decidir o acesso de membro às abas pessoais; até lá, mostrar esses links só com `isAdmin`.
- Confiança: confirmado no código
- Já conhecido: não

### TRV-9 Erros engolidos: a ação falha e a tela não diz nada
- Gravidade: CORRIGIR
- Onde: interruptores e botões de Configurações, Lead Scoring, E-mail; leituras que tratam erro como "vazio"
- Acontece / Causa (lista completa conferida):
  - **`mutate()` sem `onError`, num hook que também não tem** (não há `onError` global de mutação no `QueryClient`, `App.tsx:48-57`): a falha some.
    - `src/components/settings/AutomationsSettings.tsx:148` (interruptor "Ativa" da automação)
    - `src/pages/LeadScoringPage.tsx:157` (interruptor da regra) e `:161` ("Excluir regra")
    - `src/components/settings/AtendimentoSettings.tsx:460` (interruptor da resposta rápida)
    - `src/components/settings/SequencesSettings.tsx:106` (interruptor da cadência)
    - `src/components/email/SequenceSheet.tsx:96, 113, 123` (remover e editar passo)
    - `src/components/settings/ChannelsSettings.tsx:306` (remover sobrescrita de canal)
    - `src/components/campaigns/TemplateDraftsList.tsx:53` (apagar rascunho)
    - `src/pages/InboxPage.tsx:154` ("Desconectar" o Gmail)
    - `src/components/notifications/NotificationBell.tsx:66, 110`, `src/components/whatsapp/MessagePanel.tsx:243`, `src/components/deals/DealPredictionCard.tsx:36, 55`, `src/components/whatsapp/EvolutionSetup.tsx:91`, `src/components/settings/WebhooksSettings.tsx:97`
  - **`error` do Supabase ignorado** (`const { data } = await ...`):
    - `src/hooks/useAIConfig.ts:111-115` e `:133-140`: se a leitura da versão falha, a versão do prompt volta a 1; o `insert` em `ai_prompt_versions` não olha o erro, e o histórico de versões perde a entrada sem aviso (Configurações › IA › Versões).
    - `src/hooks/useTeamManagement.ts:44`: falha em `user_roles` deixa todos sem papel na tabela de Usuários.
    - `src/components/ajuda/StatusDaConta.tsx:22`: falha vira "0", e a Ajuda diz "Base de conhecimento vazia".
    - `src/hooks/useLibraryTemplates.ts:385, 402`, `src/hooks/useSetup.ts:222, 427, 474`, `src/hooks/useEmailSequences.ts:160`: a checagem de "já existe" falha calada e o item é inserido de novo.
    - `src/hooks/useCampaigns.ts:86` (no TRV-2), `src/hooks/useContacts.ts:285` (no TRV-1), `src/components/settings/NotificationsTab.tsx:26`, `src/hooks/useDealProducts.ts:77`, `src/hooks/useContactTimeline.ts:76`.
  - **`.catch(() => null)` em ação que a pessoa espera:** `src/hooks/useAgenda.ts:96, 113`: a reunião grava no CRM, mas se a sincronização com o Google Agenda falha, ninguém sabe.
- As 3 que a pessoa mais sente: o interruptor de automação que não liga e não diz nada; a versão do prompt perdida sem aviso; a reunião que não foi para o Google Agenda.
- Deveria: toda falha vira aviso curto ("Não deu para ligar a automação. Tente de novo.").
- Correção sugerida: um `onError` padrão no `QueryClient` (`mutations: { onError: avisarErro }`) e `if (error) throw error` nas leituras listadas.
- Confiança: confirmado no código
- Já conhecido: sim, em parte: o `update` de 0 linhas com "Atualizado" em `SecuritySettings.tsx:34` (`auditoria/REMIX_2026-11-13.md`, "Ressalvas"). O resto é novo. Fora o `SecuritySettings`, todo `update` por `org_id` já confere as linhas (`useVoz.ts:75`, `useClientMemory.ts:56`).

### TRV-10 Duplo clique grava duas vezes, e ações de equipe sem trava nem confirmação
- Gravidade: CORRIGIR
- Onde: Configurações › IA › Conhecimento (perguntas frequentes e objeções) › "Salvar"; Configurações › Usuários › "Aprovar", "Rejeitar", "Desativar", "Reativar"; Lead Scoring › lixeira; Voz › ações da ligação e da campanha
- Passos: tocar duas vezes rápido em "Salvar" de uma pergunta frequente nova.
- Acontece: o botão não desliga durante o envio, e a pergunta é criada duas vezes. Em Usuários, os botões também não desligam (dois avisos de sucesso), e "Rejeitar" e "Desativar" cortam o acesso de um colega num toque, sem confirmação. Em Lead Scoring, a regra some num toque, sem confirmação e sem aviso de erro.
- Deveria: botão desligado enquanto grava; confirmação para "Rejeitar", "Desativar" e "Excluir regra".
- Causa:
  - `src/components/settings/ai/KnowledgePanel.tsx:130` e `:153` (`<Button size="sm" onClick={save}>Salvar</Button>`, sem `disabled`), com `save` em `:53-64` sem trava
  - `src/components/settings/TeamSettings.tsx:126, 127, 131, 134`
  - `src/pages/LeadScoringPage.tsx:161`
  - `src/pages/VozPage.tsx:342, 424-426`; `src/components/settings/ai/ConhecimentoPanel.tsx:117, 122, 126, 252, 296`; `src/components/settings/AgendaSettings.tsx:92`
  - Os botões `type="submit"` estão todos com `disabled` (conferido), então o Enter não envia duas vezes nos formulários.
- Correção sugerida: `const [salvando, setSalvando]` no `KnowledgePanel` com `disabled={salvando}`; `disabled={x.isPending}` nos demais; `AlertDialog` em "Rejeitar", "Desativar" e "Excluir regra".
- Confiança: confirmado no código
- Já conhecido: não

### TRV-11 Janelas compridas sem rolagem: no celular, o botão de salvar fica fora da tela
- Gravidade: CORRIGIR
- Onde: as janelas do `ui/dialog` sem `max-h-[90dvh] overflow-y-auto`
- Passos: no celular (390 x 844), abrir E-mail › "Novo template" (ou "Novo email") e procurar o "Salvar".
- Acontece: o `DialogContent` é `fixed top-[50%] translate-y-[-50%]` sem altura máxima (`src/components/ui/dialog.tsx:39`). Janela mais alta que a tela corta em cima e embaixo, sem rolar.
- Causa (as 21 sem rolagem; as 5 primeiras são as compridas de verdade):
  - `src/components/email/TemplateFormDialog.tsx:78` (`max-w-3xl`; no celular empilha nome, assunto, texto de 12 linhas e a prévia)
  - `src/components/email/ComposeEmailDialog.tsx:66` (para, modelo, assunto, texto de 8 linhas; com o teclado aberto passa da tela)
  - `src/components/campaigns/CampaignFormDialog.tsx:172` (assistente de 277 linhas, 7 campos)
  - `src/components/whatsapp/SendTemplateDialog.tsx:84` (modelo, variáveis e prévia)
  - `src/components/settings/AtendimentoSettings.tsx:482` (resposta rápida: atalho, título, categoria, texto de 4 linhas)
  - as menores: `ApiKeyDialog.tsx:65`, `ApiSettings.tsx:171`, `pipeline/StageFormDialog.tsx:56`, `pipeline/FunilToolbar.tsx:169`, `ReportAIResponseDialog.tsx:85` (tem lista com rolagem dentro, mas o resto não), `TransferDialog.tsx:46`, `SequencesSettings.tsx:132`, `TeamSettings.tsx:144`, `CaptureFormsSettings.tsx:232`, `ApiKeyTutorialDialog.tsx:40`, `deals/NegocioCompleto.tsx:336` ("Marcar como perdido"), `deals/RequiredFieldsDialog.tsx:22`, `team/AgentLoadPanel.tsx:49`, `campaigns/CampaignFormDialog.tsx:154`, `campaigns/TemplateFormDialog.tsx:84`, `settings/ImportHistoryDialog.tsx:153`
- Deveria: `max-h-[90dvh] overflow-y-auto` no `DialogContent`.
- Correção sugerida: pôr `max-h-[90dvh] overflow-y-auto` na classe base de `ui/dialog.tsx:39` resolve as 21 de uma vez.
- Confiança: confirmado no código (a altura de cada uma, só ao vivo)
- Já conhecido: sim, em parte (`docs/ESTADO.md`, achados de 16/11: "Vale olhar as outras janelas compridas"; a PR #43 corrigiu três). A lista é nova.

### TRV-12 `onSuccess` que não espera a nova leitura: o estado velho pisca
- Gravidade: CORRIGIR
- Onde: toda tela que usa `mutateAsync` e lê o dado logo depois (negócio completo, contato, empresa, tags, conversa)
- Passos: no negócio completo, tocar "Ganho".
- Acontece: o `onSuccess` dispara `invalidateQueries` sem `return`/`await`. O `mutateAsync` resolve antes da releitura, a janela fecha ou o botão volta, e por um instante aparece o estado antigo (o "Ganho" volta a ficar clicável).
- Causa: os 37 `onSuccess` com chaves e sem `await` (`/tmp/varredura/trv-muts.txt`; a linha citada é a do `useMutation` ou a do `onSuccess`). Nas telas de vendas: `src/hooks/useDeals.ts:254-257` (`useUpdateDeal`), `src/hooks/useContacts.ts:119-122` (`useUpdateContact`) e `:325-329` (mesclar), `src/hooks/useCompanies.ts:136-140, 154-158`, `src/hooks/useTags.ts:64-67, 80-83, 121-124`, `src/hooks/useConversations.ts:140, 195, 215, 253`, `src/hooks/useAgentLoad.ts:155, 191`. Os demais: `useAIConfig.ts:143`, `useClientMemory.ts:80`, `useConversationImport.ts:48`, `useDealPrediction.ts:28`, `useDemoData.ts:53`, `useEmailConnection.ts:80`, `useEmailSequences.ts:103, 139`, `useEmails.ts:101`, `useImportacao.ts:81, 114`, `useLibraryTemplates.ts:424`, `useMessageTemplates.ts:99`, `usePropostaAssistente.ts:139`, `useSetup.ts:263, 383, 453, 548`, `useStarterKit.ts:147`, `useVoz.ts:60`, `useWebhooks.ts:380`, `useZernioConfig.ts:56`, `settings/CredenciaisServico.tsx:62`.
- Deveria: `onSuccess: () => Promise.all([...invalidateQueries])`.
- Correção sugerida: trocar `{ a(); b(); }` por `() => Promise.all([a(), b()])` nos 37.
- Confiança: confirmado no código (o piscar só se vê ao vivo)
- Já conhecido: sim, em parte (`docs/ESTADO.md`, achados de 19/11: `useUpdateDeal`). Os outros 36 são novos.

### TRV-13 Textos em inglês na tela
- Gravidade: DETALHE
- Onde e causa:
  - Configurações › Usuários: o seletor de papel mostra "admin" e "member" (`src/components/settings/TeamSettings.tsx:100, 103-104`) e o aviso diz "Role atualizado" (`src/hooks/useTeamManagement.ts:69`).
  - Ficha do contato: "Score" (`src/pages/ContactDetailPage.tsx:211`); o menu e a tela "Lead Scoring" (`App.tsx:167`).
  - "Email" sem hífen nos avisos e rótulos (`ComposeEmailDialog.tsx:57` "Email enviado.", `InboxPage.tsx:85`, `LinkContactDialog.tsx:82`, `LeadScoringPage.tsx:80`, `LibraryPage.tsx:140`), e "Template" como rótulo (`SendTemplateDialog.tsx:117`, `ComposeEmailDialog.tsx:79`, `SequenceSheet.tsx:119`, `CampaignsPage.tsx:138`).
  - `MetaSetup.tsx:52`: "Preencha phone number ID, business account ID, access token e App Secret." (são os nomes da Meta, mas o aviso podia dizer "os quatro campos").
- Deveria: "Administrador" e "Membro", "Papel atualizado", "Pontuação", "E-mail", "Modelo".
- Correção sugerida: trocar os textos; o rótulo do papel por um mapa `{ admin: "Administrador", member: "Membro" }`.
- Confiança: confirmado no código
- Já conhecido: não

### TRV-14 Leitor de tela diz "Close" também nas gavetas
- Gravidade: DETALHE
- Onde: o X das gavetas (drawer do contato, da empresa, da cadência, do guia da Ajuda, das automações)
- Acontece: o leitor de tela lê "Close". É o mesmo caso já conhecido do `ui/dialog.tsx`, agora no `ui/sheet.tsx`.
- Causa: `src/components/ui/sheet.tsx:62` (`<span className="sr-only">Close</span>`); usado em `ContactDrawer.tsx:120`, `CompanyDrawer.tsx:93`, `SequenceSheet.tsx:52`, `GuiaDetalhe.tsx:12`, `AutomationsSettings.tsx:33`. Também em inglês, mas sem uso hoje: `ui/sidebar.tsx:237, 252, 255` ("Toggle Sidebar"), `ui/pagination.tsx:68`, `ui/breadcrumb.tsx:77`, `ui/carousel.tsx:189, 217`.
- Deveria: "Fechar".
- Correção sugerida: trocar em `sheet.tsx` junto com o `dialog.tsx:47`.
- Confiança: confirmado no código
- Já conhecido: sim para `ui/dialog.tsx:47` (`docs/ESTADO.md`, achado de 13/11); o `sheet.tsx` é novo.

### TRV-15 Botões só com ícone, sem nome para o leitor de tela
- Gravidade: DETALHE
- Onde e causa (os 5 encontrados; os de `size="icon"` estão todos com `aria-label`, conferido):
  - `src/components/settings/ErpSettings.tsx:307-309`: copiar o token do ERP
  - `src/components/settings/TeamSettings.tsx:154-156`: copiar o link de cadastro
  - `src/components/settings/WebhooksSettings.tsx:521-523`: copiar o secret
  - `src/components/settings/ai/KnowledgePanel.tsx:149-151`: X que cancela a edição da pergunta frequente
  - `src/components/automations/AutomationBuilderDialog.tsx:247-249`: "+" que adiciona condição
- Deveria: `aria-label="Copiar o token"` e afins.
- Correção sugerida: o `aria-label` em cada um.
- Confiança: confirmado no código
- Já conhecido: não

### TRV-16 Travessão (—) em textos da tela
- Gravidade: DETALHE
- Onde: 76 linhas fora de comentário (lista em `/tmp/varredura/trv-travessao.txt`). As que mais aparecem:
  - `src/lib/format.ts:17, 26, 60`: `formatDate`, `formatDateTime` e `formatDueDate` devolvem "—" para data vazia, em todas as tabelas e fichas; também `ConversationList.tsx:210`, `AgentLoadPanel.tsx:88`, `TeamSettings.tsx:100, 115`, `AtendimentoSettings.tsx:454`, `ErpSettings.tsx:379`, `FollowupExecucoes.tsx:69`, `AutomationsSettings.tsx:26`
  - `src/components/campaigns/CampaignFormDialog.tsx:176`: "Passo 1 de 4 — Público", e `:294, 340, 368, 401`
  - avisos: `ErpSettings.tsx:298`, `useQuickReplies.ts:141`, `useSetupChecklist.ts:61, 63, 76, 84` (Ajuda e Primeiros passos)
  - títulos e nomes gravados: `IntegrationsTab.tsx:438, 546`, `useLibraryTemplates.ts:25, 26, 304`, `useStarterKit.ts:108` (o nome do modelo de e-mail gravado leva "— etapa 2"), `CampoComVariaveis.tsx:102`, `QuickReplyPicker.tsx:81`, `MessagePanel.tsx:473`, `Inbox.tsx:72`, `SettingsPage.tsx:337, 341`
- Deveria: sem travessão (`CLAUDE.md`, "Código e textos"): dois-pontos, vírgula ou ponto; para vazio, "Sem data" ou célula vazia.
- Correção sugerida: começar por `format.ts` (um lugar, todas as telas).
- Confiança: confirmado no código
- Já conhecido: não

### TRV-17 `.single()` em leitura deixa o carregando para sempre
- Gravidade: DETALHE
- Onde: drawer da empresa; cartão "O que a IA sabe" da ficha do contato
- Passos: abrir uma empresa que outra pessoa acabou de apagar (ou com falha de rede).
- Acontece: `.single()` com 0 linhas dá erro; a tela trata "sem dado" como "carregando" e fica no esqueleto, sem mensagem.
- Causa: `src/hooks/useCompanies.ts:56-59` (`.single()`) com `src/components/companies/CompanyDrawer.tsx:96` (`isLoading || !company ?` esqueleto); `src/hooks/useClientMemory.ts:13` com `src/components/contacts/ContactMemoryCard.tsx:33` (`if (isLoading || !memoria) return <Skeleton/>`).
- Deveria: `.maybeSingle()` e um "Não encontrado" ou "Não deu para carregar".
- Correção sugerida: `.maybeSingle()` e tratar `isError` e `null` na tela. As outras 26 chamadas de `.single()` vêm depois de `insert`/`upsert`, e estão certas.
- Confiança: confirmado no código
- Já conhecido: não

### TRV-18 `sessionStorage` sem `try` no começo do app, fora de toda proteção
- Gravidade: DETALHE
- Onde: o app inteiro, ao abrir
- Acontece: `TriggerHealthCheck` lê e grava `sessionStorage` sem `try`. Onde o navegador recusa o armazenamento (iframe de outra origem com cookies de terceiros bloqueados, como a prévia do Lovable; alguns modos privados), a leitura lança `SecurityError`. O componente está acima de toda `ErrorBoundary`, então a tela fica em branco. Todos os outros acessos a `localStorage`/`sessionStorage` do `src` estão em `try` (conferido).
- Causa: `src/App.tsx:61` (`sessionStorage.getItem("auth_trigger_checked")`) e `:66`; montado em `:219`, fora do `ErrorBoundary`.
- Deveria: seguir sem a marca.
- Correção sugerida: `try { ... } catch { /* sem armazenamento: confere de novo */ }`.
- Confiança: provável (o lançamento depende do navegador; testar na prévia do Lovable com cookies de terceiros bloqueados)
- Já conhecido: sim, em parte: a varredura de 13/11 (bloqueio 3) aponta que esse componente marca a checagem mesmo na falha. O `try` é novo.

### TRV-19 Datas e números: dois detalhes
- Gravidade: DETALHE
- Onde e causa:
  - Configurações › IA › Conhecimento › validade do fato: `src/components/settings/ai/ConhecimentoPanel.tsx:230` grava `` `${e.target.value}T23:59:59` `` sem fuso. Se `expires_at` é `timestamptz`, o banco lê em UTC e o fato vence às 20:59 de Brasília, não no fim do dia.
  - Assistente: `src/components/assistente/AssistentePainel.tsx:206` decide "hoje" pelo fuso do aparelho (`toDateString()`), não pelo de Brasília.
  - Configurações › Automações › Cadências: o tamanho do arquivo sai "2.5 MB" (`src/components/settings/FollowupSettings.tsx:37`, `toFixed(1)`).
  - `src/components/ui/chart.tsx:212` usa `toLocaleString()` sem `pt-BR` (sem uso hoje).
- Deveria: `fimDoDia(dia)` de `src/lib/painel.ts`; `diaDeBrasilia`; `toLocaleString("pt-BR", { maximumFractionDigits: 1 })`.
- Confiança: confirmado no código (o tipo de `expires_at` não aparece no `types.ts`: provável)
- Já conhecido: não

### TRV-20 Tempo real: três canais sem o id da instância
- Gravidade: DETALHE
- Onde: Voz (ligações), painel de carga da equipe, sino de notificações
- Acontece: os outros canais usam `useId()` no nome; esses três não. Com o `realtime-js` 2.110, `channel(nome)` devolve o canal que já existe com o mesmo nome; se o mesmo hook montar duas vezes ao mesmo tempo (o duplo efeito do StrictMode em desenvolvimento, ou um segundo uso no futuro), o `.on()` depois do `subscribe()` lança erro. Hoje cada um é montado uma vez só. Todos têm filtro por org (ou por usuário) e `removeChannel` na saída (conferido).
- Causa: `src/hooks/useVoz.ts:90` (`calls-${orgId}`), `src/hooks/useAgentLoad.ts:112` (`agent-load:${orgId}`), `src/hooks/useNotifications.ts:43` (`notifications:${user.id}`).
- Correção sugerida: acrescentar `useId()` ao nome, como em `useDeals.ts:159`.
- Confiança: provável (risco de quebra futura; hoje não quebra)
- Já conhecido: não

---

## Para testar ao vivo

1. **TRV-6, `/whatsapp`:** abrir uma conversa e deixar aberta; mandar 2 mensagens do celular do cliente. Observar se a lista e o menu mostram não lidas para a conversa aberta, e se continuam depois de ler.
2. **TRV-5, `/agenda`:** abrir a Agenda; noutra aba ou pelo WhatsApp, fazer a IA marcar uma reunião (ou criar uma pelo Cal.com); voltar à Agenda pelo menu, sem F5. Observar se a reunião aparece. Repetir em `/tasks` com uma automação que cria tarefa.
3. **TRV-7, `/companies`:** abrir a empresa X; ir a `/deals`, criar um negócio da empresa X; voltar a `/companies` pelo menu e abrir X. Observar a seção "Negócios". Depois, renomear um contato em `/contacts` e olhar o cartão dele em `/deals`.
4. **TRV-11, celular (390 x 844), `/email-templates` › "Novo template" e `/inbox` › "Novo email":** observar se "Salvar" e "Enviar" aparecem e se a janela rola. Repetir em Configurações › Respostas rápidas › "Nova resposta rápida" e Configurações › Campanhas › "Nova campanha".
5. **TRV-10, Configurações › IA › Conhecimento:** "Adicionar" uma pergunta, preencher e tocar duas vezes rápido em "Salvar". Contar quantas entram na lista.
6. **TRV-8, conta de membro:** abrir `/agenda` e tocar "Configurar agenda"; abrir `/help` e tocar "Seu calendário". Observar "Acesso restrito".
7. **TRV-9, Configurações › Automações:** com a rede desligada no DevTools (Offline), virar o interruptor de uma automação. Observar se aparece algum aviso e se o interruptor volta.
8. **TRV-12, `/deals`:** abrir um negócio completo, tocar "Ganho" e olhar o botão no instante seguinte (gravar a tela a 60 qps, se preciso).
9. **TRV-18, prévia do Lovable:** no Chrome com "Bloquear cookies de terceiros", abrir a prévia. Observar se o app abre ou fica em branco (e o console).
10. **TRV-3 e TRV-4 (só com volume):** numa conta de teste com mais de 1.000 contatos (dados de exemplo não bastam), buscar em `/contacts` o contato mais antigo e ver o resumo; no WhatsApp, abrir uma conversa com histórico importado de mais de 1.000 mensagens e conferir se a última aparece.

## Dúvidas de produto

1. **Membro em Configurações (TRV-8).** Hoje `/settings/*` é só de admin, mas as abas Geral, Notificações, Agenda ("Seu calendário conectado"), Respostas rápidas e Automações estão marcadas como de todos. O membro deve conectar o próprio calendário e mudar o próprio perfil? Recomendo: abrir as abas pessoais (Geral, Notificações, Agenda) para membro e esconder os outros links. Alternativa: manter só admin e tirar os links das telas de membro.
2. **Dado que nunca relê (TRV-5).** O `QueryClient` está com `staleTime: Infinity` e nada relê ao voltar à aba. Vale reler ao voltar para a aba do navegador (`refetchOnWindowFocus`) nas telas de trabalho (Agenda, Tarefas, Negócios)? Custa algumas leituras a mais.
3. **Campanha grande (TRV-2).** Qual o teto de destinatários por campanha? Ler todos e gravar `campaign_recipients` em lotes resolve até alguns milhares; acima disso, o certo é montar a lista no servidor.
4. **Mesclar contatos (TRV-1).** A mescla segura pede uma função no banco (migration, pela fila de `docs/ESTADO.md`). Até lá, aceita a correção só no front (parar no primeiro erro)?

acoes_com_efeito: []
