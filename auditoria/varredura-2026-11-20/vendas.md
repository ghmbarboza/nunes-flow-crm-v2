# Varredura de bugs, área VENDAS (20/11/2026)

Repositório `remix-of-remix-flow-crm-crm-plug-and-play`, `main` em `ff809e5` (com a PR #57). Auditoria só de leitura.

## O que foi lido

- **Antes:** `CLAUDE.md`, `docs/ESTADO.md`, `auditoria/REMIX_2026-11-13.md` e `docs/spec-ux-vendas.md`.
- **Telas:** `ContactsPage`, `ContactDetailPage`, `CompaniesPage`, `DealsPage`, `DealDetailPage`, `ProductsPage`, `TasksPage`, `AgendaPage`, `SalesGoalsPage` e `LeadScoringPage`.
- **Componentes:** `contacts/` (`ContactsTable`, `ContactFormDialog`, `ContactDrawer`, `ContactImportDialog`, `DuplicatesDialog`, `MergeContactsDialog`, `ScheduleMessageDialog`, `contato.ts`), `deals/` (`DealsKanban`, `DealCard`, `DealsList`, `DealFormDialog`, `NegocioCompleto`, `JanelaDoNegocio`, `DealProductsSection`, `DealPredictionCard`, `negocios.ts`), `companies/CompaniesTable`, `products/` (`ProductsTable`, `ProductFormDialog`, `ProductImportDialog`), `activities/` (`ActivitiesTable`, `prazo.ts`), `listas/` (`BuscaDaLista`, `MenuDaLinha`, `MaisAcoes`) e `importacao/ImportadorPlanilha`.
- **Hooks:** `useContacts`, `useCompanies`, `useDeals`, `useDealProducts`, `useDealTimeline`, `useDealPrediction`, `useNegocioAberto`, `useProducts`, `useActivities`, `useAgenda`, `useSalesGoals`, `useLeadScoring`, `useTags`, `useContactGroups`, `useContactTimeline`, `useFiltrosNaUrl`, `useResultadoNaLista`, `useImportacao`, `usePipelines` (`useFunilAtivo`), `useScheduledMessages`; e o `QueryClient` de `src/App.tsx`.
- **Lib:** `csv.ts`, `duplicates.ts`, `reunioes.ts`, `previsaoDeFechamento.ts`, `funis.ts`, `format.ts`, `importacao.ts` (`normalizarValor`, `normalizarData`) e `metas.ts` (`_shared/metas.ts`).
- **Functions:** `import-run`, `_shared/importar.ts`, `predict-deal-close`, `crm-connect` (a parte de sincronização), `calendar`, `calcom-webhook` (assinatura e org) e `appointment-dispatcher`.
- **Testes rodados:** `npx vitest run src/lib/importacao.test.ts src/components/deals`: 117 testes passam. As contas de valor e de data da importação foram conferidas com `node -e`, com a mesma função copiada.

## O que ficou de fora

- A regra de exclusão das chaves estrangeiras (`ON DELETE`) do banco real: o esquema base não está no repositório. Só os desenhos em `FLOWCRM_CLAUDE_CODE_INIT.md` e `FLOWCRM2_CLAUDE_CODE_BUILD_GUIDE.md` e as relações do `types.ts`. Por isso, o que acontece com reuniões e mensagens agendadas ao excluir um contato vai para "Para testar ao vivo".
- As regras de acesso (RLS) de membro contra admin: não estão no repositório.
- Lidos só por cima: `ImportadorCrm.tsx`, `useImportacaoEmSegundoPlano`, `GroupsPanel`, `TagsPanel`, `CompanyDrawer`, `MetaFormDialog`, o kit `Tabela` e o `calendar-oauth-callback`.
- O app não foi aberto. O que depende de navegador está em "Para testar ao vivo".

## Respostas às 4 perguntas

**1. Depois de criar, editar, mover, ganhar, perder e excluir, as telas ficam certas sem recarregar?** Só a tela onde a ação foi feita. O app usa `staleTime: Infinity` e `refetchOnMount: false` (`src/App.tsx:51-52`). Por isso, consulta que ninguém invalida fica velha até recarregar a página. Fica certo: a lista e o resumo da própria tela; o Dashboard, que relê ao abrir (`useReports`, `staleTime: 0`); e Metas, que relê ao abrir. Fica velho:
- as colunas "Em negociação" e "Vendidos" de Produtos (VEN-6);
- a Previsão da IA do Dashboard (VEN-9);
- os negócios no histórico da ficha do contato e na gaveta da empresa (VEN-7);
- o nome do contato no Kanban, na Lista, em Tarefas e na Agenda depois de renomear o contato (VEN-8);
- a Agenda inteira quando a IA ou o Cal.com marcam uma reunião (VEN-4).

No Kanban, ganhar e perder não muda nada no cartão (VEN-5).

**2. Excluir contato, empresa ou produto com coisa ligada.**
- **Produto:** o banco recusa (RESTRICT), e a tela traduz o erro e manda desativar (`useProducts.ts:116`). Está certo.
- **Empresa:** o aviso diz que contatos e negócios ficam sem empresa. A lista de contatos é recarregada, e o Kanban pelo tempo real. Tarefas e a gaveta de outra empresa não são recarregadas.
- **Contato:** o aviso fala de negócios, atividades e conversas, que ficam sem o contato. Não fala do que é apagado junto, pelo desenho do banco: tags, grupos, inscrições em sequência de e-mail e o histórico de score. Também não fala de reuniões e mensagens agendadas, cuja regra no banco não dá para ver daqui (VEN-28, e "Para testar ao vivo", itens 6 e 7).
- **Mesclar contatos:** perde vínculos e ignora erros (VEN-12).

**3. Filtros, busca e ordenação.**
- **Acento:** a busca de Contatos, Empresas e Produtos diferencia ("joao" não acha "João"; VEN-17).
- **Campo vazio:** está tratado.
- **Mais de 1.000 linhas:** Negócios, Empresas, Produtos, a Previsão da IA e os membros de grupo cortam em 1.000 (VEN-18; Contatos e Tarefas já estavam anotados).
- **Voltar do navegador:** em Negócios, a vista e os filtros voltam certos pelo endereço. O funil escolhido no seletor não vai para o endereço (VEN-23). Em Contatos, Produtos, Tarefas e na semana da Agenda, os filtros se perdem ao voltar da ficha (VEN-22).

**4. Valores e datas.**
- **Dia de Brasília:** Tarefas ("hoje" e "atrasada" em `prazo.ts`), a data curta, a Agenda (lista e janela) e a previsão de fechamento (`limitesDaPrevisao`, com `diaDeBrasilia`) estão certas.
- **Importação:** "R$ 1.500" vira R$ 1,50 nas planilhas de negócios (VEN-2). "1999.90" vira R$ 199.990,00 na importação de produtos (VEN-1). Data com hora fica 3 horas antes, e "2026-11-18" vira o dia 17 (VEN-13).
- **Totais:** o Kanban e o resumo somam moedas diferentes como R$ (VEN-29).
- **Probabilidade:** "Reabrir" não devolve a probabilidade (VEN-11).
- **Mensagem agendada:** usa o fuso do navegador, e não o de Brasília (VEN-31).

---

## Achados

### VEN-1 Importar produtos: preço com ponto decimal fica 100 vezes maior
- Gravidade: CORRIGIR
- Onde: Produtos e serviços › Mais ações › Importar
- Passos: importar um CSV com a coluna Preço em "1999.90" ou "49.9", o formato de planilha em inglês, Google Sheets e muitas lojas virtuais.
- Acontece / Deveria: "1999.90" grava R$ 199.990,00; "49.9" grava R$ 499,00; "R$ 10,00" é recusado como "Preço inválido". A prévia não mostra o preço, então ninguém vê antes de gravar. Deveria ler as duas convenções, como faz o `normalizarValor` de `src/lib/importacao.ts`, e aceitar o "R$".
- Causa: `src/components/products/ProductImportDialog.tsx:65-68`. `raw.replace(/\s/g, "").replace(/\./g, "").replace(",", ".")` tira todos os pontos antes de ler. O comentário da linha 64 diz que aceita "1999.90", e não aceita. Conferido com `node -e`: `1999.90 → 199990`, `49.9 → 499`, `R$ 10,00 → null`.
- Correção sugerida: usar `normalizarValor` (a última pontuação é a decimal, e o "R$" sai) e mostrar o preço lido na prévia.
- Confiança: confirmado no código
- Já conhecido: não

### VEN-2 Importar planilha ou CRM: "R$ 1.500" vira R$ 1,50, e "1.500.000" vira 0
- Gravidade: CORRIGIR
- Onde: Configurações › Importação (`ImportadorPlanilha`), negócios e valores; também o motor do `crm-connect`
- Passos: importar uma planilha de negócios com Valor "R$ 1.500" ou "2.000", em milhar brasileiro sem centavos.
- Acontece / Deveria: "R$ 1.500" grava 1,5; "2.000" grava 2; "1.500.000" não é número e grava 0 (`numero(...) ?? 0`). Sem aviso. Deveria entender o ponto como milhar quando há 3 dígitos depois dele.
- Causa: `supabase/functions/_shared/importar.ts:50-56`. Sem vírgula, o ponto é sempre lido como decimal: `limpo.lastIndexOf(",") > limpo.lastIndexOf(".") ? ... : limpo.replace(/,/g, "")`. O uso fica em `importar.ts:413`: `value: numero(texto(d.value)) ?? 0`. Conferido com `node -e`: `"R$ 1.500" → 1.5`, `"1.500.000" → null`.
- Correção sugerida: tratar `^\d{1,3}(\.\d{3})+$` como milhar. O teste vai em `_shared/importar_test.ts`.
- Confiança: confirmado no código
- Já conhecido: não

### VEN-3 Reunião vira "Não compareceu" 15 minutos depois de começar, avisa o cliente no meio da reunião, e a tela não deixa corrigir
- Gravidade: CORRIGIR
- Onde: Agenda; function `appointment-dispatcher`, que roda a cada 5 minutos
- Passos:
  1. Marcar uma reunião de 30 minutos ou mais, com contato com WhatsApp.
  2. Fazer a reunião sem clicar "Confirmar" nem "Realizada" antes de começar.
- Acontece / Deveria:
  - 15 minutos depois do início (o padrão de `no_show_after_minutes`), o cron grava `no_show` e manda ao contato "não conseguimos nos falar em …. Quer remarcar?", com a reunião ainda acontecendo.
  - A "Realizada" só fica à vista depois do fim da reunião (decisão da PR #57).
  - Na Agenda, "Não compareceu" não tem ação nenhuma: nem Realizada, nem Remarcar.
  - Deveria contar a partir do fim da reunião e deixar a equipe trocar "Não compareceu" por "Realizada".
- Causa:
  - `supabase/functions/appointment-dispatcher/index.ts:104` e `:110` contam pelo `starts_at`: `if (agora - new Date(r.starts_at) < p.no_show_after_minutes * 60_000) continue;`, e a linha 114 manda a mensagem.
  - `src/lib/reunioes.ts:32-47`: `acaoPrincipal` devolve `null` e `outrasAcoes` devolve `[]` para `no_show`.
- Correção sugerida: medir pelo `ends_at` e oferecer "Realizada" e "Remarcar" em "Não compareceu".
- Confiança: confirmado no código
- Já conhecido: não

### VEN-4 Agenda sem tempo real: reunião marcada pela IA ou pelo Cal.com não aparece até recarregar
- Gravidade: CORRIGIR
- Onde: Agenda (`/agenda`)
- Passos:
  1. Abrir a Agenda.
  2. Deixar a IA (WhatsApp) ou o Cal.com marcar uma reunião, ou outro usuário marcar.
  3. Voltar para a Agenda sem recarregar.
- Acontece / Deveria: a semana continua sem a reunião, porque a consulta nunca fica velha (`staleTime: Infinity`). A lista só muda com recarregar ou com uma ação na própria tela. Deveria ouvir `appointments` no tempo real, como Negócios e Contatos (a tabela já está na publicação, segundo a varredura de 13/11).
- Causa: `src/hooks/useAgenda.ts:42-55` (`useAppointments`) não tem canal. O comentário das linhas 9-12 diz "a tela acompanha por realtime".
- Correção sugerida: um canal `postgres_changes` em `appointments` com `org_id`, que invalida `["appointments", orgId]`, como em `useDeals.ts:156-169`.
- Confiança: confirmado no código
- Já conhecido: não

### VEN-5 Kanban: ganhos e perdidos ficam nas colunas sem marca nenhuma, e o total da coluna soma os perdidos
- Gravidade: CORRIGIR
- Onde: Negócios › Kanban, cartão e topo da coluna
- Passos:
  1. Abrir um negócio e marcar "Perdido".
  2. Fechar a janela.
- Acontece / Deveria:
  - O cartão continua na mesma coluna, igual a um aberto: o `DealCard` não mostra o status.
  - O número e o total em R$ da coluna somam ganhos e perdidos, e o resumo do topo diz "N em aberto · R$ X" só dos abertos. Os números não batem entre si.
  - Arrastar um ganho ou um perdido também troca a probabilidade pela da etapa.
  - Deveria marcar o status no cartão (ou tirar o fechado do Kanban) e somar na coluna só os abertos.
- Causa:
  - `src/components/deals/DealsKanban.tsx:34-36`: `stageTotal` soma todos.
  - `DealsKanban.tsx:189-206`: a contagem e o total usam `stageDeals`, com todos os status.
  - `src/components/deals/DealCard.tsx`: não lê `deal.status`.
  - `DealsKanban.tsx:91-96`: move sem olhar o status.
- Correção sugerida: o `Estado` "Ganho" ou "Perdido" no cartão; contagem e total só com `status === "open"`; e não mexer na probabilidade de negócio fechado.
- Confiança: confirmado no código
- Já conhecido: não

### VEN-6 Produtos: "Em negociação" e "Vendidos" não mudam depois de ganhar ou de mexer nos produtos do negócio
- Gravidade: CORRIGIR
- Onde: Produtos e serviços, colunas "Em negociação" e "Vendidos"
- Passos:
  1. Abrir Produtos.
  2. Ir a Negócios, adicionar o produto a um negócio e marcar Ganho.
  3. Voltar a Produtos.
- Acontece / Deveria: os números continuam os de antes até recarregar a página. Deveriam mudar.
- Causa: `src/hooks/useProducts.ts:45-70`. A chave `["product-metrics", orgId]` não é invalidada em lugar nenhum (`grep` só acha a definição). `useDealProducts.ts:59-63` e `useUpdateDeal` não a tocam.
- Correção sugerida: invalidar `product-metrics` nas mutações de `deal_products`, de status do negócio e de excluir negócio, ou dar `staleTime: 0` com `refetchOnMount: "always"`, como em Metas.
- Confiança: confirmado no código
- Já conhecido: não

### VEN-7 Ficha do contato e gaveta da empresa não mostram o negócio criado, ganho, perdido ou excluído
- Gravidade: CORRIGIR
- Onde:
  - `/contacts/:id`, o histórico, que lista os negócios do contato;
  - Empresas, a gaveta, com as seções Contatos e Negócios.
- Passos:
  1. Na ficha, clicar "Negócio" e criar um.
  2. Ver o histórico logo abaixo.
  3. Ou: abrir a gaveta de uma empresa, criar um contato ou negócio dela e reabrir a gaveta.
- Acontece / Deveria: o negócio novo não aparece no histórico da ficha. Ganhar, perder, mover ou excluir também não muda o histórico. A gaveta da empresa mostra os contatos e negócios da primeira abertura até recarregar.
- Causa:
  - `src/hooks/useContactTimeline.ts:36`: a chave `["contact_timeline", id]` lê `deals` (linhas 50-54).
  - `useDeals.ts:238`, `:254-257` e `:326`: só invalidam `["deals"]` e `["deal", id]`.
  - `useCompanies.ts:69` e `:88`: `company-contacts` e `company-deals` nunca são invalidados.
- Correção sugerida: nas mutações de negócio, invalidar `["contact_timeline"]` e `["company-deals"]` (prefixo); nas de contato, `["company-contacts"]`.
- Confiança: confirmado no código
- Já conhecido: não

### VEN-8 Renomear um contato não muda o nome no Kanban, na Lista de negócios, em Tarefas e na Agenda
- Gravidade: CORRIGIR
- Onde: Contatos › Editar; depois Negócios, Tarefas e Agenda
- Passos:
  1. Abrir Negócios uma vez.
  2. Ir a Contatos e renomear um contato que tem negócio.
  3. Voltar a Negócios.
- Acontece / Deveria: o cartão e a linha mostram o nome antigo. O tempo real de `deals` não dispara, porque a linha do negócio não mudou. O mesmo vale para o vínculo em Tarefas e para o nome na Agenda. Deveria mostrar o nome novo.
- Causa: `src/hooks/useContacts.ts:117-120`. `useUpdateContact` invalida só `contacts` e `contact`. O nome vem embutido em `useDeals` (`SELECT`, linha 48), `useActivities` (linha 28) e `useAppointments` (linha 49).
- Correção sugerida: no `onSuccess` de editar, mesclar e excluir contato, invalidar também `deals`, `activities` e `appointments`.
- Confiança: confirmado no código
- Já conhecido: não

### VEN-9 Dashboard: a "Previsão da IA" fica com o valor da primeira leitura da sessão
- Gravidade: CORRIGIR
- Onde: Dashboard, cartão de negócios por etapa (`previsaoIA`)
- Passos:
  1. Abrir o Dashboard.
  2. Ganhar ou perder negócios em Negócios.
  3. Voltar ao Dashboard.
- Acontece / Deveria: os outros números relêem (`useReports` com `refetchOnMount: "always"`). A Previsão da IA continua somando o negócio que já fechou. Também corta em 1.000 negócios abertos.
- Causa: `src/hooks/useDealPrediction.ts:48-68`. `["ai-forecast", orgId]` não tem `staleTime: 0` nem é invalidada (só a previsão de um negócio invalida `deal` e `deals`), e a leitura não usa `todasAsLinhas`.
- Correção sugerida: `staleTime: 0` e `refetchOnMount: "always"`, como no `useReports`, e leitura em páginas.
- Confiança: confirmado no código
- Já conhecido: não

### VEN-10 Remarcar reunião não refaz o lembrete nem a confirmação
- Gravidade: CORRIGIR
- Onde: Agenda › "..." › Remarcar
- Passos:
  1. Reunião confirmada, com o lembrete já enviado ("· lembrete enviado").
  2. Remarcar para outro dia.
- Acontece / Deveria: continua "Confirmada" para o dia novo e com "lembrete enviado". O cron só manda lembrete com `reminder_sent_at` nulo, então o cliente não recebe lembrete do horário novo. Deveria voltar a "Marcada" (ou pedir confirmação de novo) e limpar `reminder_sent_at` e `confirmed_at`.
- Causa: `src/hooks/useAgenda.ts:80-89`. Os `campos` do update não tocam `status`, `reminder_sent_at`, `confirmed_at` nem `no_show_marked_at`. O filtro do cron fica em `appointment-dispatcher/index.ts:72`: `.is("reminder_sent_at", null)`.
- Correção sugerida: com `input.id` e `starts_at` mudado, mandar `reminder_sent_at: null, confirmed_at: null, status: "scheduled"`.
- Confiança: confirmado no código (não há gatilho no repositório que zere isso; o esquema base não está aqui)
- Já conhecido: não

### VEN-11 "Reabrir" deixa a probabilidade em 0% ou 100%, e editar um negócio fechado troca a probabilidade
- Gravidade: CORRIGIR
- Onde: negócio completo › Reabrir; e Editar
- Passos:
  1. Marcar Perdido (probabilidade 0).
  2. Clicar Reabrir.
- Acontece / Deveria: o negócio volta a "Em aberto" com 0%, e o ganho reaberto fica com 100%. Isso entra assim no forecast ponderado. E editar o título de um negócio ganho grava a probabilidade da etapa (ex.: 30%) num negócio ganho. Deveria voltar à probabilidade da etapa ao reabrir, e não mexer na probabilidade de negócio fechado ao editar.
- Causa:
  - `src/components/deals/NegocioCompleto.tsx:162`: `updateDeal.mutateAsync({ id, status: "open", loss_reason_id: null })`, sem probabilidade.
  - `src/components/deals/DealFormDialog.tsx:228`: `...(stage ? { probability: stage.win_probability } : {})` sempre.
- Correção sugerida: ao reabrir, mandar `probability: deal.stage?.win_probability`; no formulário, só mandar a probabilidade com etapa trocada e negócio aberto.
- Confiança: confirmado no código
- Já conhecido: não

### VEN-12 Mesclar contatos: erros ignorados e vínculos que não passam para o contato principal
- Gravidade: CORRIGIR
- Onde: Contatos › Mais ações › Verificar duplicatas › Mesclar
- Passos: mesclar dois contatos em que o absorvido tem reunião, grupo, ligação ou inscrição em sequência.
- Acontece / Deveria:
  - Os 5 updates de vínculo (atividades, negócios, e-mails, conversas, mensagens agendadas) não conferem erro: se um falha, a tela diz "Contatos mesclados." do mesmo jeito.
  - Ficam no contato absorvido, escondido da lista: `appointments`, `calls`, `contact_group_members`, `email_sequence_enrollments`, `lead_score_history`, `nps_responses` e `unanswered_questions`, todas com `contact_id` no `types.ts`.
  - A reunião continua apontando para o absorvido, e ele sai dos grupos fixos.
  - Também não invalida `activities`, `appointments` nem o histórico.
  - Deveria parar no primeiro erro e levar todos os vínculos.
- Causa: `src/hooks/useContacts.ts:279-283`. Os `await supabase.from(...).update(...)` não leem o `error`, e não há update para as outras tabelas. O `onSuccess` está em `:322-326`.
- Correção sugerida: uma RPC no banco que faça a mesclagem numa transação. Até lá, conferir cada `error` e incluir as tabelas que faltam.
- Confiança: confirmado no código
- Já conhecido: não

### VEN-13 Importação: hora da planilha gravada como UTC, data ISO volta um dia e data inválida vira outra
- Gravidade: CORRIGIR
- Onde: Configurações › Importação (planilha); `import-run` e `crm-connect` pelo `_shared/importar.ts`
- Passos: importar tarefas com "Prazo" "18/11/2026 14:30", ou contatos e negócios com "Criado em" "2026-11-18".
- Acontece / Deveria:
  - "18/11/2026 14:30" grava 14:30 UTC, que aparece como 11:30 em Brasília.
  - "2026-11-18" no `created_at` grava meia-noite UTC, que é 17/11 às 21h: a lista mostra "17 de nov." e o Dashboard conta no dia 17.
  - "31/02/2026" vira 03/03/2026 sem erro.
  - Deveria ler a hora como de Brasília (-03:00), a data pura como meio-dia de Brasília, e recusar data que não existe.
- Causa: `supabase/functions/_shared/importar.ts:58-68`: `Date.UTC(..., Number(br[4] ?? 12), ...)` e `new Date(v)`. Conferido com `node -e`. A cópia em `src/lib/importacao.ts:756-771` (`normalizarData`) tem a mesma regra.
- Correção sugerida: montar `${ano}-${mes}-${dia}T${hh}:${mm}:00-03:00`, conferir dia e mês de volta, e tratar `^\d{4}-\d{2}-\d{2}$` como data pura.
- Confiança: confirmado no código
- Já conhecido: não (a data do ganho importado sem data é outro ponto, já anotado em ESTADO, "Para depois", item 11)

### VEN-14 "Importar contatos" recusa o status que a própria lista exporta
- Gravidade: CORRIGIR
- Onde: Contatos › Mais ações › Importar contatos
- Passos:
  1. "Exportar a lista".
  2. Importar o mesmo arquivo (ou uma planilha com Status "Cliente").
- Acontece / Deveria: as linhas com "Cliente" ou "Perdido" caem em erro: `Status "Cliente" não existe. Use: lead, prospect, customer, churned.` A mensagem mostra os códigos em inglês. Deveria aceitar os rótulos da tela, sem diferença de caixa nem de acento.
- Causa: `src/components/contacts/ContactImportDialog.tsx:34` e `:144-152`: `raw.toLowerCase()` comparado com `["lead","prospect","customer","churned"]`. A exportação escreve `CONTACT_STATUS_LABEL` (`ContactsPage.tsx:169`).
- Correção sugerida: mapear "cliente", "perdido", "lead" e "prospect" (e os códigos) para o status, e citar os rótulos na mensagem.
- Confiança: confirmado no código
- Já conhecido: não

### VEN-15 Planilha salva pelo Excel em "CSV (separado por vírgulas)" chega com acento quebrado
- Gravidade: CORRIGIR
- Onde: os três importadores (Configurações › Importação, Importar contatos e Importar produtos)
- Passos: no Excel do Windows em português, "Salvar como › CSV (separado por vírgulas)" (Windows-1252), e importar.
- Acontece / Deveria: "João" vira "Jo�o" no nome gravado e no de/para dos cabeçalhos ("Endereço" deixa de ser reconhecido). Deveria detectar que o arquivo não é UTF-8 e reler como Windows-1252.
- Causa: `ImportadorPlanilha.tsx:165`, `ContactImportDialog.tsx:100` e `ProductImportDialog.tsx:98` usam `await file.text()`, que é só UTF-8. Não há `TextDecoder` em nenhum lugar de `src/`.
- Correção sugerida: `TextDecoder("utf-8", { fatal: true })` e, se falhar, `TextDecoder("windows-1252")`, num lugar só (`csv.ts`).
- Confiança: confirmado no código (a leitura é só UTF-8); o efeito com arquivo ANSI está em "Para testar ao vivo"
- Já conhecido: não

### VEN-16 "Exportar a lista" abre numa coluna só no Excel em português e não neutraliza fórmula
- Gravidade: CORRIGIR
- Onde: Contatos › Mais ações › Exportar a lista
- Passos: exportar e abrir com duplo clique no Excel em português.
- Acontece / Deveria:
  - Tudo cai na coluna A: o separador é ",". O próprio `toCsv` diz que com ";" o Excel em português separa certo.
  - Um nome que começa com "=", "+", "-" ou "@" (vindo do WhatsApp ou de formulário público) vira fórmula no Excel. É injeção de CSV.
  - Deveria usar ";" e prefixar essas células com "'".
- Causa:
  - `src/pages/ContactsPage.tsx:157-175`: `toCsv(...)` sem o terceiro argumento.
  - `src/lib/csv.ts:118-120` (comentário) e `:113-116` (`escapeCell` só põe aspas).
- Correção sugerida: `toCsv(..., ";")` e, em `escapeCell`, prefixar com "'" o valor que começa com `= + - @`.
- Confiança: confirmado no código
- Já conhecido: não

### VEN-17 A busca de Contatos, Empresas e Produtos diferencia acento e não acha telefone formatado
- Gravidade: CORRIGIR
- Onde: o campo de busca de `/contacts`, `/companies` e `/products`
- Passos: buscar "joao" com um contato "João"; ou "(11) 99999" com o telefone gravado "5511999998888".
- Acontece / Deveria: nada aparece. Deveria ignorar acento e caixa e comparar só os dígitos do telefone.
- Causa: `src/pages/ContactsPage.tsx:79-95`, `CompaniesPage.tsx:44-52` e `ProductsPage.tsx:53-60`: `toLowerCase()` e `includes`, sem `normalize("NFD")`. A função já existe em `src/lib/duplicates.ts:48-56` (`normalizeName`) e em `src/lib/produtos.ts`.
- Correção sugerida: um `textoDeBusca()` em `src/lib/` (sem acento, minúsculo), aplicado ao termo e ao texto, mais a comparação por dígitos para telefone.
- Confiança: confirmado no código
- Já conhecido: não. O ESTADO anota só a busca do novo negócio ("Para depois", item 15).

### VEN-18 Mais de 1.000 linhas: Negócios, Empresas, Produtos e grupos também cortam
- Gravidade: CORRIGIR
- Onde: Negócios (Kanban, Lista e resumo), Empresas, Produtos (lista e métricas), Dashboard (Previsão da IA) e Contatos › Grupos
- Passos: uma organização com mais de 1.000 negócios, empresas ou produtos, ou um grupo fixo com mais de 1.000 membros.
- Acontece / Deveria:
  - O PostgREST devolve só 1.000 linhas: o Kanban e o resumo "N em aberto · R$" contam só os 1.000 mais novos.
  - Em grupo fixo com mais de 1.000 membros, salvar os membros tenta inserir de novo quem já está depois da linha 1.000 (erro de chave repetida).
  - O `.in("contact_id", toRemove)` com milhares de ids estoura o tamanho do endereço.
  - Deveria ler em páginas com `todasAsLinhas`.
- Causa:
  - `src/hooks/useDeals.ts:174-182`, `useCompanies.ts:37-45`, `useProducts.ts:16-24` e `:50-54` (`products_with_metrics`).
  - `useDealPrediction.ts:54-58`.
  - `useContactGroups.ts:52-59` e `:134-153`.
- Correção sugerida: `todasAsLinhas` (`src/lib/paginas.ts`) nessas leituras. Para os grupos, inserir com `upsert ... ignoreDuplicates` e apagar em lotes.
- Confiança: confirmado no código
- Já conhecido: em parte. `useContacts` e `useActivities` estão no ESTADO ("Para a trilha Bugs", achados de 19/11). Os de cima, não.

### VEN-19 Importação que para no meio não atualiza as listas, e as tags importadas não aparecem
- Gravidade: CORRIGIR
- Onde: Configurações › Importação; depois Contatos, Negócios e Contatos › Tags
- Passos: importar uma planilha grande e derrubar a rede no meio (ou a function devolver erro num lote).
- Acontece / Deveria: as linhas dos lotes que entraram não aparecem nas listas até recarregar, porque a invalidação só roda no sucesso. Mesmo com sucesso, as tags criadas pela importação (`aplicarTags`) não aparecem em Tags. Deveria invalidar também no erro, e incluir `tags`.
- Causa: `src/hooks/useImportacao.ts:105-107`. Só há `onSuccess`, com `["imports","contacts","companies","deals","activities"]` (sem `tags`), e nenhum `onSettled`. O mesmo vale para `useUndoImport` (`:120-122`).
- Correção sugerida: trocar para `onSettled` e usar a lista `LISTAS` de `useImportacaoEmSegundoPlano.ts:31`.
- Confiança: confirmado no código
- Já conhecido: não. "Importação que falhou não tem desfazer" está no ESTADO, "Para depois", item 9, e é outro ponto.

### VEN-20 `crm-connect` (sincronizar): o `import_id` do corpo não é conferido com a organização
- Gravidade: CORRIGIR
- Onde: function `crm-connect`, ação `sync`
- Passos: um admin chama a ação `sync` com o `import_id` de uma importação de outra organização.
- Acontece / Deveria: os registros entram na organização de quem chama, com `import_id` alheio. As linhas 209 e 214 atualizam `stats`, `error_report` e `status` da importação da outra organização (`.eq("id", importId)`, sem `org_id`). O desfazer da outra organização passa a contar com linhas que não são dela. Deveria aceitar só `import_id` da própria organização, como o `import-run` faz (`import-run/index.ts:34`).
- Causa: `supabase/functions/crm-connect/index.ts:177`: `let importId = typeof body.import_id === "string" ? body.import_id : "";`, usado sem consulta.
- Correção sugerida: com `import_id` no corpo, ler `imports` com `.eq("org_id", orgId).eq("connection_id", cx.id)` e recusar se não achar.
- Confiança: confirmado no código. A exploração pede o uuid da outra importação, que não é adivinhável.
- Já conhecido: não

### VEN-21 Valor do negócio: aceita negativo e apaga o valor quando o campo não entende o número
- Gravidade: CORRIGIR
- Onde: Novo negócio e Editar negócio, campo "Valor (R$)"
- Passos: digitar "-500"; ou, na edição, digitar algo que o campo numérico não aceita (ex.: "1.500,00" num navegador em inglês).
- Acontece / Deveria: "-500" grava R$ -500,00: o formulário tem `noValidate`, e o `min="0"` não vale. O valor que o campo não entende chega como "" e grava 0, apagando o valor antigo sem erro. Deveria recusar negativo e avisar quando o valor não foi entendido.
- Causa: `src/components/deals/DealFormDialog.tsx:221`: `value: form.value.trim() ? Number(form.value) : 0`. O `noValidate` está na linha 264, e o campo nas linhas 289-296. A data já confere `validity.badInput` (linha 199); o valor, não.
- Correção sugerida: conferir `validity.badInput` e `< 0` no valor, como já é feito na data.
- Confiança: confirmado no código (o negativo); o "1.500,00" depende do navegador, em "Para testar ao vivo"
- Já conhecido: não

### VEN-22 Filtros de Contatos, Produtos, Tarefas e a semana da Agenda se perdem ao voltar
- Gravidade: DETALHE
- Onde: `/contacts` (busca e status), `/products` (busca, status e tipo), `/tasks` (situação, tipo e ordem) e `/agenda` (semana)
- Passos:
  1. Em Contatos, buscar "ana" e filtrar "Cliente".
  2. Abrir a ficha e clicar "Contatos" (ou o voltar do navegador).
- Acontece / Deveria: a lista volta sem busca e sem filtro. Na Agenda, voltar de um contato leva à semana de hoje. Deveria guardar no endereço, como Negócios (`useFiltrosNaUrl`).
- Causa: `ContactsPage.tsx:61-62`, `ProductsPage.tsx:45-47`, `TasksPage.tsx:65-67` e `AgendaPage.tsx:154` usam `useState`.
- Correção sugerida: `useFiltrosNaUrl` com `historico: "replace"` nessas telas.
- Confiança: confirmado no código
- Já conhecido: não. A spec da PR #57 só levou Negócios para o endereço.

### VEN-23 O funil escolhido no seletor não vai para o endereço
- Gravidade: DETALHE
- Onde: Negócios, seletor de funil
- Passos:
  1. Abrir `/deals?funil=<B>` (link de outro lugar).
  2. Trocar para o funil A no seletor.
  3. Recarregar.
- Acontece / Deveria: volta para o funil B, porque o do endereço vence o salvo. Deveria gravar o funil no endereço junto com os filtros.
- Causa: `src/hooks/usePipelines.ts:66-82`. `escolher` grava só no estado e no `localStorage`, e `pedido` dá prioridade a `funilDaUrl` sobre o salvo depois de recarregar.
- Correção sugerida: o funil como uma chave do `useFiltrosNaUrl` de `DealsPage`.
- Confiança: confirmado no código
- Já conhecido: não

### VEN-24 Adicionar o mesmo produto duas vezes ao negócio: erro cru do banco
- Gravidade: DETALHE
- Onde: negócio completo › Produtos/Serviços › Adicionar
- Passos: adicionar um produto que já está na lista do negócio.
- Acontece / Deveria: se o banco tem `UNIQUE(deal_id, product_id)`, como no desenho, aparece "Não foi possível adicionar: duplicate key value violates unique constraint …" em inglês. Deveria somar a quantidade ou dizer "Esse item já está no negócio".
- Causa: `src/hooks/useDealProducts.ts:65-89` não confere o item antes; `DealProductsSection.tsx:50-54` mostra `error.message`.
- Correção sugerida: tirar do seletor o produto já incluído, ou somar a quantidade.
- Confiança: provável (falta confirmar a regra única no banco real)
- Já conhecido: não

### VEN-25 Lead Scoring: textos em inglês e seletor de contato sem busca
- Gravidade: DETALHE
- Onde: `/lead-scoring`
- Acontece / Deveria:
  - Título "Lead Scoring" e exemplo "Ex.: Engajou com email" (deveria ser "e-mail").
  - O "Histórico por contato" é um seletor com todos os contatos (até 1.000), sem busca.
  - "Pontos" com texto inválido grava 0 (`Number(...) || 0`) e diz "Regra criada.".
  - A tela não usa o cabeçalho novo (`Pagina` e `CabecalhoDaTela`).
- Causa: `src/pages/LeadScoringPage.tsx:57`, `:79`, `:176-200` e `:243-249`.
- Correção sugerida: "Pontuação de leads" (ou o nome do menu), "e-mail", a busca de contato do kit e validar os pontos.
- Confiança: confirmado no código
- Já conhecido: não

### VEN-26 Textos: "email", emoji e "deal" nas telas de Vendas
- Gravidade: DETALHE
- Onde: Verificar duplicatas e o negócio completo (previsão por IA)
- Acontece / Deveria:
  - "Mesmo email" e "Pares de contatos com o mesmo email" (`src/lib/duplicates.ts:72`, `DuplicatesDialog.tsx:42`).
  - "Nenhuma duplicata encontrada. 🎉" (`DuplicatesDialog.tsx:49`).
  - A previsão devolve "Deal não encontrado." e "Só deals abertos têm previsão." (`supabase/functions/predict-deal-close/index.ts:66-67`).
  - O título da seção "Produtos/Serviços" (`DealProductsSection.tsx:83`) contra "Produtos e serviços" na tela.
- Correção sugerida: "e-mail", sem emoji, "negócio".
- Confiança: confirmado no código
- Já conhecido: não

### VEN-27 Nova reunião: busca de contato só pelo começo do primeiro nome, e duração sem limite
- Gravidade: DETALHE
- Onde: Agenda › Nova reunião
- Acontece / Deveria:
  - Busca só por `first_name` que começa com o texto, com acento ("joao" não acha "João"; "Silva" não acha ninguém) e mostra 20.
  - A duração aceita 1 ou 999 minutos: o `min` e o `max` não são conferidos, e apagar o campo vira 30 na hora.
  - Deveria buscar por nome inteiro, e-mail e telefone, sem acento, e limitar a duração.
- Causa: `src/hooks/useAgenda.ts:187-188` (`ilike("first_name", busca%)`) e `AgendaPage.tsx:459` (`Number(e.target.value) || 30`).
- Correção sugerida: reusar `useBuscaDeContatos` do novo negócio e conferir 15 a 240 ao gravar.
- Confiança: confirmado no código
- Já conhecido: em parte. O acento da busca do novo negócio está no ESTADO ("Para depois", item 15).

### VEN-28 Excluir contato: o aviso não diz o que é apagado junto
- Gravidade: DETALHE
- Onde: Contatos › ... › Excluir
- Acontece / Deveria: o aviso diz que negócios, atividades e conversas "não são apagados". Não diz que tags, grupos, inscrições em sequência e histórico de score saem junto (CASCADE no desenho do banco), nem o que acontece com reuniões e mensagens agendadas ainda por enviar. Deveria contar o que está ligado (ex.: "2 negócios, 1 reunião marcada, 1 mensagem agendada") antes de confirmar.
- Causa: `src/components/contacts/ContactsTable.tsx:189-192`. Excluir invalida só `["contacts"]` (`useContacts.ts:131`): Tarefas, Agenda e a gaveta da empresa seguem mostrando o contato até recarregar.
- Correção sugerida: contar os vínculos ao abrir a confirmação e invalidar `deals`, `activities` e `appointments` no sucesso.
- Confiança: provável (a regra de exclusão real de `appointments` e `scheduled_messages` não está no repositório)
- Já conhecido: não

### VEN-29 Totais somam moedas diferentes como R$
- Gravidade: DETALHE
- Onde: Negócios, o resumo do topo e o total de cada coluna
- Acontece / Deveria: um negócio em USD entra na soma em R$ (`formatCurrency(total)` sem moeda). Deveria separar por moeda ou avisar.
- Causa: `src/components/deals/negocios.ts:80-82` e `DealsKanban.tsx:34-36` e `:206`.
- Confiança: confirmado no código
- Já conhecido: não

### VEN-30 Em Tarefas, o vínculo com empresa abre a lista de empresas, não a empresa
- Gravidade: DETALHE
- Onde: Tarefas, coluna Vínculo
- Causa: `src/components/activities/ActivitiesTable.tsx:26`: `{ text: activity.company.name, to: "/companies" }`.
- Correção sugerida: abrir a gaveta da empresa (ex.: `/companies?empresa=<id>`).
- Confiança: confirmado no código
- Já conhecido: não

### VEN-31 Mensagem agendada usa o fuso do navegador, e a Agenda usa o de Brasília
- Gravidade: DETALHE
- Onde: ficha do contato › Agendar mensagem
- Acontece / Deveria: quem está em Manaus (UTC-4) ou fora do Brasil agenda "às 10h" e a mensagem sai às 10h locais. Na Agenda, a mesma pessoa vê "No horário de Brasília." e grava 10h de Brasília. Deveria seguir a regra da Agenda.
- Causa: `src/components/contacts/ScheduleMessageDialog.tsx:15-21` e `src/hooks/useScheduledMessages.ts:48`: `new Date(input.scheduledAt)` lido no fuso local.
- Correção sugerida: reusar `paraInputLocal` e `deInputLocal` de `AgendaPage.tsx:119-128`, levados para `src/lib/painel.ts`.
- Confiança: confirmado no código
- Já conhecido: não

### VEN-32 Editar no negócio completo pode perder o que foi digitado quando a previsão da IA chega
- Gravidade: DETALHE
- Onde: negócio completo › Editar
- Passos:
  1. Abrir um negócio aberto sem previsão recente.
  2. Clicar Editar logo e começar a digitar.
- Acontece / Deveria: a previsão roda sozinha ao abrir (`DealPredictionCard.tsx:31-36`) e grava no negócio. O tempo real recarrega `["deal", id]`, o `deal` muda, e o efeito do formulário zera os campos. Deveria carregar o formulário só ao abrir.
- Causa: `src/components/deals/DealFormDialog.tsx:111-127`. O efeito depende de `deal`, que é um objeto novo a cada mudança.
- Correção sugerida: depender de `open` e `deal?.id`, e não do objeto.
- Confiança: provável (depende do tempo da IA; está em "Para testar ao vivo")
- Já conhecido: não

---

## Para testar ao vivo

1. **`/agenda`, o no-show durante a reunião (VEN-3).**
   - Passos: marcar uma reunião começando daqui a 2 minutos, com 60 minutos de duração e contato com WhatsApp de teste; não clicar em nada.
   - O que observar: aos ~17 minutos do início, se o estado vira "Não compareceu", se o contato recebe a mensagem de remarcar e se sobra alguma ação na linha.
2. **`/agenda`, sem tempo real (VEN-4).**
   - Passos: com a Agenda aberta numa aba, marcar uma reunião em outra aba (ou pela IA).
   - O que observar: se a primeira aba mostra a reunião sem recarregar.
3. **`/deals`, o Kanban com status (VEN-5).**
   - Passos: marcar um negócio como Perdido e fechar a janela.
   - O que observar: o cartão na coluna, o número e o total da coluna contra o resumo do topo.
4. **`/products`, as métricas (VEN-6).**
   - Passos: abrir Produtos; adicionar um produto a um negócio e marcar Ganho; voltar a Produtos sem recarregar.
   - O que observar: "Em negociação" e "Vendidos".
5. **`/contacts`, a importação de status e de acento (VEN-14 e VEN-15).**
   - Passos: "Exportar a lista" e reimportar o arquivo; depois, salvar no Excel do Windows como "CSV (separado por vírgulas)" e importar pelo Configurações › Importação.
   - O que observar: os erros de status; e os acentos na prévia e no contato gravado.
6. **`/contacts`, excluir contato com reunião marcada.**
   - O que observar: a reunião em `/agenda` depois de recarregar (some, fica "Sem contato" ou dá erro); e, se o banco recusar, o texto do erro (mensagem crua em inglês?).
7. **`/contacts`, excluir contato com mensagem agendada para daqui a 10 minutos.**
   - O que observar: se a mensagem some ou se o cron tenta enviar sem contato.
8. **`/contacts`, excluir um contato que já foi o principal de uma mesclagem.**
   - O que observar: se o banco recusa por `contact_merges` ou `merged_into_id` e que texto aparece.
9. **`/deals`, o valor do negócio (VEN-21).**
   - Passos: no Novo negócio, digitar "1.500" e "1.500,00" no Valor, num Chrome em português e num em inglês, e salvar.
   - O que observar: o valor gravado no cartão.
10. **`/deals`, abrir e editar logo (VEN-32).**
    - Passos: abrir um negócio sem previsão da última hora, clicar Editar na hora e digitar no título.
    - O que observar: se o texto volta ao original quando a previsão aparece.
11. **`/deals`, produto repetido (VEN-24).**
    - Passos: no negócio completo, adicionar o mesmo produto duas vezes.
    - O que observar: a mensagem.
12. **Permissões, com um usuário membro (não admin).**
    - Passos: tentar excluir contato, empresa e negócio de outro responsável; mesclar contatos; criar e excluir regra de Lead Scoring.
    - O que observar: a tela não esconde nada disso de membro. Se o servidor recusa, qual texto aparece; se aceita, anotar como achado.
13. **`/contacts` › Exportar a lista (VEN-16).**
    - Passos: criar um contato com nome `=1+1` e exportar.
    - O que observar: abrir com duplo clique no Excel em português e ver se cai tudo numa coluna e se a célula vira fórmula.

## Dúvidas de produto

1. **Ganho e perdido no Kanban:** ficam na coluna com a marca "Ganho" ou "Perdido", ou saem do Kanban (e ficam só na Lista)? Hoje ficam sem marca (VEN-5).
2. **No-show automático:** contar a partir do fim da reunião, e com a mensagem ao cliente ligada ou desligada por padrão? Hoje: 15 minutos depois do início, com mensagem (VEN-3).
3. **Remarcar:** a reunião remarcada volta a "Marcada" e pede confirmação de novo, com lembrete novo (VEN-10)?
4. **Produtos do negócio:** tirar o último produto zera o valor do negócio, mesmo que o valor tenha sido digitado à mão antes (`useDealProducts.ts:40-52`). É o que se quer?
5. **Dois importadores de contatos:** "Importar contatos" (o antigo `ContactImportDialog`, que insere direto e checa duplicados só nos 1.000 primeiros) e Configurações › Importação (o motor novo). Fica um só?
6. **Previsão de fechamento vencida:** o negócio aberto com previsão no passado não tem marca no Kanban nem na Lista. Vale um "Atrasado" como o de Tarefas?
7. **Excluir contato com coisa ligada:** só avisar com a contagem, ou impedir quando houver reunião ou mensagem agendada pendente?

acoes_com_efeito: []
