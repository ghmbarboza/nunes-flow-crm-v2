# Varredura de bugs, área CONFIGURAÇÕES, MENU E DASHBOARD (20/11/2026)

Feita só lendo, sobre a `main` em `ff809e5`. Rodei `npx vitest run` nos testes do Dashboard, de Configurações, da casca, do `painel` e do `GeneralSettings` (25 arquivos, 329 testes, todos verdes). Nada foi editado no repositório.

**O que li**
- Telas: `DashboardPage`, `SettingsPage`, `HelpPage`, `LibraryPage`, `NotFound`; a casca (`CascaLayout`, `MenuLateral`, `MenuDaConta`, `Topo`, `Dock`, `MenuMais`, `SoAdmin`, `Inicio`, `areas.ts`); `dashboard/**` (`AvisoDoOnboarding`, `formatos`, `SlaCard`, `NpsCard`); `ajuda/**` (`StatusDaConta`, `GuiaDetalhe`); a rota em `App.tsx`.
- Configurações: `GeneralSettings`, `SeuCRMSettings`, `TeamSettings`, `EquipeSettings`, `SecuritySettings`, `FunilSettings`, `PipelineSettings`, `NegocioAutomaticoSwitch`, `HistoricoSettings`, `AtendimentoSettings` (SLA, NPS e respostas rápidas), `AISettings` e `ai/**` (Análises, Por origem, Conhecimento, Versões), `ProvedoresIACard`, `NotificationsTab`, `NotificationPreferences`, `NotificationTemplatesSettings`, `NotificationsAccountSelect`, `KitInicialSettings`, `DemonstrationSettings`, `OnboardingSettings`.
- Hooks: `useReports`, `useSlaReport`, `useNps`, `useOrgMembers`, `useTeamManagement`, `useAIConfig`, `useAISourceProfiles`, `useChaveDaIA`, `useConhecimento`, `useDiagnoseAI`, `useGenerateSystemPrompt`, `useContagem`, `useModoFoco`, `useLibraryTemplates`, `useStarterKit`, `useQuickReplies`, `useSla`, `useNotifications` (preferências), `useNotificationTemplates`, `useSetup` (organização).
- Lib: `painel.ts`, `ajuda.ts`, `chaveDaIA.ts`, `conhecimento.ts`, `avatar.ts`, `segredo.ts` (por cima), `csv.ts`, `functionError.ts`.
- Functions: `assistente` (com `_shared/assistente/telas.ts`, `instrucoes.ts`, `ferramentas.ts` no que toca a papel e links), `diagnose-ai-error`, `equipe` (`index.ts` e `nucleo.ts`), `store-api-key` (só a chave da IA), `_shared/ajuda/guias.ts`.
- Contexto: `CLAUDE.md`, `docs/ESTADO.md`, `auditoria/REMIX_2026-11-13.md`.

**O que ficou de fora**
- Por escopo: cartões de Integrações, API, Webhooks, Importação, CRM/ERP conectados, Automações, Cadências, Formulários, o tour.
- Não li a fundo: o cursor do assistente (`cursor/useRoteiro.ts`, 1.168 linhas), `PropostaCard`, o otimizador e o `QuadroDeEvolucao` (tem testes); a regra de acesso (RLS) das tabelas, que não está no repositório. O "Pedir ajuda" mora na conversa de conexão (outra área): li só de onde ele tira o contato (`lib/ajuda.ts` e Geral).

---

## Respostas às 4 perguntas

**1. Cada interruptor e cada "Salvar" grava de verdade e mostra o valor gravado ao reabrir?**
Quase todos sim: Geral (pessoal, empresa, contato do suporte), Usuários (pela function `equipe`), Funil (negócio automático, histórico, etapas, ordem), SLA, NPS, respostas rápidas, IA (liga/desliga, Salvar, Análises, critérios, Por origem, Conhecimento, Versões), Notificações (número dos avisos, modelos), Kit, Demonstração, Seu CRM e Onboarding gravam e releem. Exceções:
- `SecuritySettings`: o já conhecido "Atualizado" sem gravar, e em erro o interruptor não volta (CFG-16).
- Preferências de notificação: dois toques seguidos se sobrescrevem e o interruptor não anda até a releitura (CFG-11).
- IA: ligar ou desligar o atendimento grava, mas apaga o que estava digitado e não salvo (CFG-4); o Salvar grava em duas etapas e ignora a falha da versão do prompt (CFG-24).
- Respostas rápidas: o interruptor "Ativa" falha em silêncio (CFG-17).
- Kit inicial: grava pela metade numa falha e reaplicar quebra (CFG-14); e apaga o follow-up que existia (CFG-1).
- `useUpdateOrganization` não confere se alguma linha mudou (o próprio `lib/ajuda.ts` diz que o UPDATE barrado volta 0 linhas sem erro). Hoje só o admin chega a essas telas, então não vi caso real de "Salvo" falso fora do Segurança.

**2. Os números do Dashboard batem com as telas de origem, no fuso de Brasília e com mais de 1.000 linhas?**
- Fuso: sim. `painel.ts` conta pelo dia de Brasília; SLA e NPS usam a mesma janela (`inicioDoDia`/`fimDoDia`). O único erro de fuso da área é a validade do Fato (CFG-12).
- Mais de 1.000: o quadro, as etapas, os leads e as conversas usam `todasAsLinhas`. SLA e NPS não usam e cortam em 1.000 (CFG-7). As telas de origem Negócios (`useDeals`) e WhatsApp (`useConversations`) também leem sem páginas: com mais de 1.000, o Dashboard conta tudo e elas não (CFG-9, arquivos de outra área).
- Mesmo período: "Negócios abertos" do Dashboard são os criados no período que estão abertos (o texto diz isso); em "Tudo" batem com Negócios somando todos os funis. O cartão Atendimento conta conversas criadas no período pelo status atual; em "Tudo" bate com o WhatsApp até 1.000. Tarefas não aparece no Dashboard.
- Filtro de responsável: muda negócios, receita, SLA e NPS, mas não leads, conversas nem o cartão Atendimento (CFG-8).

**3. O que um membro vê, e consegue fazer pela tela algo que só o admin deveria?**
- Menu: Dashboard; Vendas (Negócios, Contatos, Empresas, Tarefas, Agenda, Produtos/Serviços); Atendimento (WhatsApp, Email, Voz); Análises (Lead Scoring, Metas); Ajuda. Sem Configurações. Menu da conta: só "Ver o tour de novo" e "Sair". Celular: o mesmo pelo Dock e pelo "Mais".
- Configurações: nada. Toda a rota `/settings/*` está atrás do `SoAdmin`, inclusive o perfil, a senha, as preferências de notificação e a agenda, que o código foi feito para o membro usar. O gerente e o diretor perdem o painel da equipe (CFG-2). Vários links da Ajuda, do Dashboard vazio e do assistente levam o membro ao "Acesso restrito" (CFG-3).
- Fazer o que só o admin faz: pela tela de Configurações, não. Fora dela: a `diagnose-ai-error` aceita qualquer membro, e o gerente ou diretor aplica uma mudança no prompt da IA pelo "Reportar resposta" do WhatsApp, enquanto o assistente diz que só o admin muda a IA (CFG-10). A `equipe`, a `store-api-key` e as propostas do assistente seguram o papel no servidor.

**4. O assistente: abre a tela certa, propõe só o que a pessoa pode, e o que acontece quando a IA falha?**
- Abrir tela: o catálogo (`telas.ts`) marca toda aba de Configurações como só de admin e recusa ao membro; o papel vem da sessão. Certo.
- Propostas: a ferramenta de proposta e o fato só chegam ao admin; `aplicar_proposta_assistente` confere admin no banco. Certo. Mas, nas respostas em texto, o membro recebe links para `/settings/...`: o `limparLinks` não olha o papel, o mapa do prompt não diz que todo `/settings` é de admin, e 7 guias sem marca de admin apontam para Configurações (CFG-3).
- IA fora do ar: a function devolve "O assistente está indisponível no momento. Tente de novo em instantes.", a conversa mostra a mensagem com "Tentar de novo". Se a tela, a proposta ou o fato já tinham saído, a resposta vem com a frase de reserva. A cota de 60 por hora é gasta antes da IA, então cada falha conta (DETALHE, sem ID).

---

## Achados

### CFG-1 Kit inicial apaga e desliga o follow-up que já existe, sem aviso
- Gravidade: BLOQUEIA
- Onde: `/settings/inicio`, seção Kit inicial, botão "Aplicar N itens"
- Passos: com o follow-up de WhatsApp já montado e ligado (Automações › Cadências), abrir Primeiros passos › Kit inicial, "Montar kit com IA", deixar a seleção como vem (tudo marcado) e "Aplicar".
- Acontece: os passos do follow-up atual são apagados e trocados pelos do kit, e o follow-up é desligado (`is_active: false`). A tela só avisa "aplicar de novo cria itens adicionais" e "tudo nasce desligado".
- Deveria: avisar que substitui e desliga a cadência atual (como a Biblioteca já avisa) ou vir desmarcado quando já existe follow-up.
- Causa: `src/hooks/useStarterKit.ts:85-97` (`followup_configs.upsert({ ..., is_active: false })`, depois `followup_steps.delete().eq("org_id", orgId)` e insert); `selecionarTudo` marca o follow-up (`useStarterKit.ts:52`); o texto está em `KitInicialSettings.tsx:63-66`. A Biblioteca tem o aviso (`TemplatePreviewDialog.tsx:147-182`), o kit não.
- Correção sugerida: com follow-up existente, vir desmarcado e mostrar o aviso "substitui e desliga a cadência atual" junto da caixa.
- Confiança: confirmado no código
- Já conhecido: não

### CFG-2 O membro não tem nenhuma configuração própria, e o gerente e o diretor perdem o painel da equipe
- Gravidade: CORRIGIR
- Onde: `/settings/*` (todas as abas) e o menu da conta
- Passos: entrar como membro (papel `member`); procurar onde trocar o nome, a foto, o telefone, a senha, os avisos ou conectar a agenda; abrir `/team` como gerente.
- Acontece: o menu da conta só tem "Ver o tour de novo" e "Sair". `/settings/...` mostra "Acesso restrito". O membro não muda o próprio nome, foto e telefone, não pede o link de senha nova, não escolhe os avisos (a tela diz "o que cada pessoa recebe") e não conecta a própria agenda. `/team` leva a `/settings/team`, que barra o gerente e o diretor.
- Deveria: o membro abrir pelo menos Geral (perfil e senha) e Notificações; o gerente e o diretor verem "Atendimento em tempo real", como o código das abas prevê.
- Causa: `src/App.tsx:171-173` embrulha `/settings/*` em `<SoAdmin>`, e `SoAdmin.tsx:13` só deixa `role === "admin"`. O resto foi escrito para o membro e não roda: `TAB_META` sem `admin` em Geral, Usuários, Notificações, Agenda e outras (`SettingsPage.tsx:53-130`), o `soDeAdmin` (`SettingsPage.tsx:240`), o ramo de gerente em `EquipeSettings.tsx:19-33`, os `isAdmin &&` de `NotificationsTab.tsx` e `GeneralSettings.tsx:544-545`. O comentário de `App.tsx:200-204` diz que gerente e diretor "precisam supervisionar". `MenuDaConta.tsx` não tem "Meu perfil".
- Correção sugerida: tirar o `SoAdmin` da rota e confiar no `admin` do `TAB_META` (já some com as abas de admin); ou pôr "Meu perfil" e "Meus avisos" no menu da conta.
- Confiança: confirmado no código
- Já conhecido: não

### CFG-3 Links da Ajuda, do Dashboard vazio e do assistente levam o membro ao "Acesso restrito"
- Gravidade: CORRIGIR
- Onde: `/help` (guias, "Sua conta hoje", "Ir para Primeiros passos"), `/dashboard` vazio, respostas do assistente
- Passos: como membro, abrir a Ajuda e tocar em "Abrir Notificações" no guia de notificações, ou num item de "Sua conta hoje"; com a empresa vazia, ler o Dashboard; perguntar ao assistente "como mudo meus avisos?".
- Acontece: 7 guias sem a marca "Admin" mandam para Configurações (respostas-rapidas, memoria, automacoes, campanhas, biblioteca, usuarios, notificacoes); 9 dos 10 itens de "Sua conta hoje" vão para `/settings/...`; o Dashboard vazio do membro diz "carregue dados de exemplo em Configurações → Demonstração" (aba que nem existe com esse nome); o rodapé da Ajuda diz "refaça o onboarding" e leva a `/settings/inicio`. O assistente recebe esses guias com `so_admin: false` e mantém os links `/settings` para o membro.
- Deveria: guia de tela de admin marcado `admin`; para o membro, sem o link (ou com "peça a um administrador").
- Causa: `supabase/functions/_shared/ajuda/guias.ts` (os 7 guias com `onde.to` em `/settings` e sem `admin: true`); `ajudaPlataforma` devolve `so_admin: !!g.admin` (`ferramentas.ts:337`); `limparLinks` e `rotaValida` aceitam `/settings` sem olhar o papel (`ferramentas.ts:155-166`); o mapa do prompt não diz que todo `/settings` é de admin (`instrucoes.ts:9`); `StatusDaConta.tsx` (itens com `to: "/settings/..."`); `DashboardPage.tsx:358-371`; `HelpPage.tsx:221-225`.
- Correção sugerida: marcar `admin: true` nos 7 guias (ou derivar da rota), esconder os links de `/settings` para quem não é admin na Ajuda e no `limparLinks`, e trocar o texto do Dashboard vazio do membro.
- Confiança: confirmado no código (o comportamento do modelo é provável)
- Já conhecido: não

### CFG-4 Ligar ou desligar o "Atendimento por IA" apaga o que estava digitado e não salvo
- Gravidade: CORRIGIR
- Onde: `/settings/ia`, interruptor "Atendimento por IA"
- Passos: editar o prompt, o nome do agente ou o horário sem salvar; tocar no interruptor do atendimento.
- Acontece: o interruptor grava, a configuração é relida, e o formulário inteiro volta ao que está no banco. As edições somem sem aviso.
- Deveria: o interruptor gravar só o `is_active` e manter o resto do formulário como está.
- Causa: `useUpsertAIConfig` invalida `["ai-config"]` (`useAIConfig.ts:141-144`); o `useEffect([config])` refaz `form`, `workingHours`, `triggers`, `intent`, `funnel` e `outreach` (`AISettings.tsx:272-314`); o `alternarAtendimento` (`AISettings.tsx:326-344`) dispara a releitura.
- Correção sugerida: no interruptor, atualizar o cache com `setQueryData` em vez de invalidar, ou só copiar o banco para o formulário na primeira leitura.
- Confiança: confirmado no código
- Já conhecido: não

### CFG-5 Rejeitar e depois Aprovar deixa a conta bloqueada; o rejeitado aparece como "Pendente"
- Gravidade: CORRIGIR
- Onde: `/settings/team`, botões "Rejeitar" e "Aprovar"
- Passos: rejeitar um cadastro pendente; ver a lista; tocar em "Aprovar" nele.
- Acontece: o rejeitado volta como "Pendente", igual a quem nunca foi visto. "Aprovar" mostra "Usuário aprovado", mas a conta segue inativa e com o login bloqueado; ela vira "Inativo" e precisa de "Reativar".
- Deveria: rejeitado com selo próprio; aprovar um rejeitado também reativar e liberar o login (ou o botão dizer "Reativar").
- Causa: `supabase/functions/equipe/nucleo.ts`: rejeitar grava `{ is_active: false, is_approved: false }` e bane; aprovar grava só `{ is_approved: true }` e não mexe no login. `TeamSettings.tsx` mostra "Pendente" para todo `!is_approved` e o filtro "Pendentes" junta os dois.
- Correção sugerida: em `aprovar`, se `is_active` for falso, gravar `is_active: true` e liberar o ban; na tela, "Rejeitado" quando `!is_approved && !is_active`.
- Confiança: confirmado no código
- Já conhecido: não

### CFG-6 "Desativar" e "Rejeitar" agem num toque, sem confirmação
- Gravidade: CORRIGIR
- Onde: `/settings/team`, coluna Ações
- Passos: tocar em "Desativar" (ou "Rejeitar", ao lado de "Aprovar").
- Acontece: a conta perde o acesso na hora (o servidor bane o login), sem pergunta. Num toque errado, a pessoa é deslogada.
- Deveria: pedir confirmação com o nome da pessoa.
- Causa: `TeamSettings.tsx:127` e `:131` chamam `rejectMember.mutate` e `deactivateMember.mutate` direto.
- Correção sugerida: `AlertDialog` antes das duas ações.
- Confiança: confirmado no código
- Já conhecido: não

### CFG-7 SLA e NPS do Dashboard cortam em 1.000 linhas
- Gravidade: CORRIGIR
- Onde: `/dashboard`, cartões de SLA e NPS
- Passos: empresa com mais de 1.000 conversas (ou respostas de NPS) no período; abrir o Dashboard em "Tudo" ou "12 meses".
- Acontece: tempo médio, "dentro do SLA", violações e NPS são calculados sobre 1.000 linhas quaisquer (a consulta não tem ordem), enquanto o resto do painel conta todas.
- Deveria: ler em páginas, como o `useReports`.
- Causa: `src/hooks/useSlaReport.ts:51-62` e `src/hooks/useNps.ts:88-98`: `await query` sem `todasAsLinhas` e sem `.order`.
- Correção sugerida: `todasAsLinhas` com `.order("id")` nos dois.
- Confiança: confirmado no código
- Já conhecido: não (o ESTADO cita `useContacts` e `useActivities`, não estes)

### CFG-8 O filtro de responsável vale para uma parte do painel
- Gravidade: CORRIGIR
- Onde: `/dashboard`, seletor "Toda a equipe"
- Passos: escolher um responsável.
- Acontece: mudam os negócios, a receita, o SLA (por `assigned_to`) e o NPS (por `agent_id`). Não mudam "Leads novos", "Conversas", o cartão Atendimento, "Leads por origem" e as conversas da "Conversão por canal". Na mesma tela, o SLA mostra as conversas da pessoa e o Atendimento as da empresa inteira.
- Deveria: o filtro valer para tudo (conversas por `assigned_to`) ou a tela dizer o que ele filtra.
- Causa: `src/hooks/useReports.ts:87-95` (contatos e conversas sem `ownerId`; o comentário da linha 43 diz que é de propósito) contra `useSlaReport.ts:58` e `useNps.ts:94`.
- Correção sugerida: aplicar `assigned_to` nas conversas do `useReports`, ou escrever abaixo do filtro "Vale para negócios, receita, SLA e NPS".
- Confiança: confirmado no código
- Já conhecido: não

### CFG-9 Com mais de 1.000, Negócios e WhatsApp não batem com o Dashboard
- Gravidade: CORRIGIR
- Onde: `/deals` e `/whatsapp` (telas de origem; arquivos de outra área)
- Passos: empresa com mais de 1.000 negócios ou conversas; comparar com o Dashboard em "Tudo".
- Acontece: o Dashboard conta todos (páginas); Negócios e a caixa do WhatsApp mostram só os 1.000 mais recentes.
- Deveria: as listas lerem em páginas (ou paginarem na tela).
- Causa: `src/hooks/useDeals.ts:175-179` e `src/hooks/useConversations.ts:63-67`, sem `todasAsLinhas`.
- Correção sugerida: `todasAsLinhas`, como foi feito no painel.
- Confiança: confirmado no código
- Já conhecido: não (o ESTADO cita só `useContacts` e `useActivities`)

### CFG-10 `diagnose-ai-error` aceita qualquer membro; o gerente muda o prompt da IA pelo WhatsApp
- Gravidade: CORRIGIR
- Onde: function `diagnose-ai-error`; no WhatsApp, "Reportar esta resposta da IA" › "Aplicar ao prompt"
- Passos: como gerente ou diretor (papel `member`), reportar uma resposta da IA, analisar e aplicar.
- Acontece: o servidor não confere o papel: qualquer membro ativo gasta IA e recebe um diagnóstico feito sobre o prompt inteiro da empresa. A tela libera o "Aplicar ao prompt" para gerente e diretor, que grava `ai_messaging_config.system_prompt` direto. O assistente diz "Só um administrador pode mudar a IA de atendimento", e a tela de IA é só de admin.
- Deveria: uma regra só: ou só admin muda o prompt (function com `exigirAdmin` e "Aplicar" só para admin), ou o gerente pode, e o assistente diz isso.
- Causa: `supabase/functions/diagnose-ai-error/index.ts:55` (`usuarioAtivo(req, admin)` sem `exigirAdmin`); `src/components/whatsapp/MessagePanel.tsx:235-238` (`podeReportar` inclui gerente e diretor); `ReportAIResponseDialog.tsx:65-75` (upsert direto); `supabase/functions/assistente/index.ts` (`SO_ADMINISTRADOR`).
- Correção sugerida: decidir (ver Dúvidas); se for só admin, `exigirAdmin: true` na function e o "Aplicar" só para `isAdmin`.
- Confiança: confirmado no código (se o gerente grava de fato depende da regra de acesso de `ai_messaging_config`: ver "Para testar ao vivo")
- Já conhecido: não

### CFG-11 Preferências de notificação: dois toques seguidos se sobrescrevem, e o interruptor demora a andar
- Gravidade: CORRIGIR
- Onde: `/settings/notifications`, os interruptores No app, E-mail e WhatsApp
- Passos: no mesmo evento, ligar E-mail e logo depois WhatsApp, antes de a lista reler.
- Acontece: o segundo pedido parte do cache antigo (E-mail ainda desligado) e grava por cima: ao reabrir, só o WhatsApp ficou ligado. Sem linha no banco, os dois pedidos fazem `select` vazio e dois `insert` (linha dobrada ou erro). O interruptor só muda depois da releitura, o que convida ao segundo toque.
- Deveria: mudar na hora (otimista), gravar só o canal tocado e travar o evento enquanto grava.
- Causa: `NotificationPreferences.tsx:38-45` (`currentFor` lê o cache); `useNotifications.ts:122-160` (select e depois update ou insert, os três canais juntos); o `Switch` sem `disabled` (`NotificationPreferences.tsx:94-100`).
- Correção sugerida: `upsert` por `(user_id, event_type)` com atualização otimista do cache, como o `HistoricoSettings` já faz com o `gravado`.
- Confiança: confirmado no código
- Já conhecido: não

### CFG-12 A validade do Fato termina às 20h59 de Brasília
- Gravidade: CORRIGIR
- Onde: `/settings/ia?aba=knowledge`, Fatos, campo "Válido até (opcional)"
- Passos: criar um Fato válido até hoje.
- Acontece: a data vai como `AAAA-MM-DDT23:59:59`, sem fuso; o banco lê em UTC, e o Fato sai do prompt às 20h59 de Brasília, 3 horas antes.
- Deveria: valer até 23h59 de Brasília.
- Causa: `src/components/settings/ai/ConhecimentoPanel.tsx:230` (`${e.target.value}T23:59:59`); o servidor compara com `new Date().toISOString()` (`_shared/conhecimento.ts:30-39`).
- Correção sugerida: gravar `fimDoDia(dia)` de `src/lib/painel.ts`, e mostrar com `diaDeBrasilia`.
- Confiança: provável (falta confirmar que a coluna é `timestamptz` e que o fuso da sessão é UTC, o padrão do Supabase)
- Já conhecido: não

### CFG-13 Apagar documento, Fato ou perfil por origem num toque, sem confirmação
- Gravidade: CORRIGIR
- Onde: `/settings/ia`, Conhecimento (lixeira dos documentos e dos fatos) e Por origem ("Remover perfil")
- Passos: tocar na lixeira.
- Acontece: apaga na hora, sem pergunta e sem desfazer. No erro, o aviso é só "Falhou".
- Deveria: confirmar com o título; erro com frase completa.
- Causa: `ConhecimentoPanel.tsx:126` e `:252` (`apagar.mutateAsync(...).catch((e) => erro(e, "Falhou"))`); `SourceProfilesPanel.tsx` (`remover(p)` direto).
- Correção sugerida: `AlertDialog` antes de apagar; para documento, oferecer "Arquivar".
- Confiança: confirmado no código
- Já conhecido: não

### CFG-14 Kit inicial: falha no meio grava parte; aplicar de novo quebra nas respostas rápidas
- Gravidade: CORRIGIR
- Onde: `/settings/inicio`, Kit inicial, "Aplicar"
- Passos: aplicar o kit duas vezes (o texto diz que "cria itens adicionais"), ou com uma resposta rápida de mesmo atalho já cadastrada.
- Acontece: as automações, sequências e modelos entram; a primeira resposta rápida repetida dá o erro do banco em inglês ("duplicate key value violates unique constraint...") e para tudo. A pessoa tenta de novo e duplica o que já tinha entrado. O atalho também não passa pelo `normalizarAtalho` da tela de respostas rápidas.
- Deveria: pular (ou atualizar) a resposta rápida que já existe e dizer o que entrou.
- Causa: `src/hooks/useStarterKit.ts:134-141` (`insert` simples em `quick_replies`, que tem chave única `(org_id, shortcut)`, ver `useQuickReplies.ts:97`); os blocos anteriores não se desfazem.
- Correção sugerida: `upsert` com `onConflict: "org_id,shortcut"` e o atalho normalizado; em erro, dizer quantos itens entraram.
- Confiança: confirmado no código
- Já conhecido: não

### CFG-15 Biblioteca: depois de ativar follow-up, FAQ ou objeções, a pessoa cai em Configurações › Geral
- Gravidade: CORRIGIR
- Onde: `/settings/library`, "Ver modelo" › usar o modelo
- Passos: ativar um modelo de WhatsApp (follow-up), de perguntas frequentes ou de objeções.
- Acontece: o aviso diz "Modelo ativado. Personalize antes de publicar." e leva para `/settings` (Geral), onde o modelo não está.
- Deveria: levar a Automações › Cadências (follow-up) e a IA › Conhecimento (FAQ e objeções).
- Causa: `src/hooks/useLibraryTemplates.ts:226-233` (`followup: "/settings"`, `ai_faq: "/settings"`, `ai_objection: "/settings"`).
- Correção sugerida: `/settings/automations?secao=cadencias` e `/settings/ia?aba=knowledge`.
- Confiança: confirmado no código
- Já conhecido: não

### CFG-16 Segurança e acesso: "Atualizado" sem gravar, e o interruptor não volta no erro
- Gravidade: CORRIGIR
- Onde: `/settings/team#seguranca`, "Exigir aprovação" e "Restringir cadastro por domínio"
- Passos: numa cópia com `project_config` vazia, ligar um interruptor; ou ligar com o servidor recusando.
- Acontece: sem a linha, mostra "Atualizado" e nada fica (já conhecido). Além disso, quando o servidor recusa, o interruptor fica na posição nova (o estado muda antes do pedido e não volta), e a tela mente até recarregar.
- Deveria: `upsert` com conferência de linha; em erro, voltar o interruptor.
- Causa: `SecuritySettings.tsx:34` (`update ... eq("key")` sem `.select()`); `:39-47` (`setRequireApproval(val)` antes e sem reverter).
- Correção sugerida: a do REMIX (upsert) e reverter o estado no `false` do `updateConfig`.
- Confiança: confirmado no código
- Já conhecido: sim, a parte do "Atualizado" (`auditoria/REMIX_2026-11-13.md`, "Segurança da cópia que não salva"); a volta do interruptor no erro é nova

### CFG-17 Respostas rápidas: editar com atalho repetido dá erro em inglês; o interruptor "Ativa" falha em silêncio
- Gravidade: CORRIGIR
- Onde: `/settings/atendimento`, lápis "Editar" e coluna "Ativa"
- Passos: editar uma resposta e pôr o atalho de outra; ou ligar "Ativa" sem rede.
- Acontece: na edição, o aviso é o texto cru do Postgres; só a criação traduz o 23505. No interruptor, a falha não mostra nada e a chave volta sozinha na releitura.
- Deveria: a mesma frase da criação ("Já existe uma resposta com o atalho /x."); aviso no erro do interruptor.
- Causa: `useQuickReplies.ts:73-85` (ramo do `update` sem tratar 23505); `AtendimentoSettings.tsx:459-461` (`salvar.mutate` sem `onError`).
- Correção sugerida: tratar 23505 nos dois ramos; `onError` com toast no interruptor.
- Confiança: confirmado no código
- Já conhecido: não

### CFG-18 Página 404 em inglês e fora da casca
- Gravidade: DETALHE
- Onde: qualquer rota inexistente (ex.: `/dashboard/x`)
- Passos: abrir um endereço que não existe.
- Acontece: "404", "Oops! Page not found", "Return to Home", sem menu; `console.error` a cada visita; o link recarrega o app inteiro (`<a href="/">`).
- Deveria: texto em português, dentro da casca para quem está logado, com `Link`.
- Causa: `src/pages/NotFound.tsx:8-19`; `App.tsx:207` (fora da rota de layout).
- Correção sugerida: "Esta página não existe." e "Voltar ao início", com `Link to="/"`.
- Confiança: confirmado no código
- Já conhecido: não

### CFG-19 IA › Análises: os números não deixam apagar o campo nem pôr 0
- Gravidade: DETALHE
- Onde: `/settings/ia?aba=analises`, "a cada quantas mensagens" e "Confiança mínima (0 a 100)"
- Passos: apagar o número para digitar outro; digitar 0 na confiança.
- Acontece: o campo vazio volta na hora para 5 ou 70 (`Number("") || 5`); 0 vira 70, embora a dica diga "0 a 100".
- Deveria: aceitar o campo vazio enquanto digita e o 0.
- Causa: `AnalysisSettingsPanel.tsx` (`Number(e.target.value) || 5` e `|| 70`).
- Correção sugerida: guardar o texto e converter no Salvar, com `Number.isFinite`.
- Confiança: confirmado no código
- Já conhecido: não

### CFG-20 Textos: travessão, inglês e nomes que não batem
- Gravidade: DETALHE
- Onde: várias telas
- Acontece:
  - travessão na tela: `GeneralSettings.tsx:92`, `SettingsPage.tsx:337` e `:341`, `PipelineSettings.tsx:171`, `AtendimentoSettings.tsx:423`, `AISettings.tsx:551` e `:679`, `NotificationPreferences.tsx:99` (nome lido pelo leitor de tela), e a mensagem de sessão expirada de toda function (`functionError.ts:4` e `:44`);
  - inglês e jargão: papéis "admin" e "member" e o aviso "Role atualizado" (`TeamSettings.tsx:100-104`, `useTeamManagement.ts`); "deal" e "kanban" (`PipelineSettings.tsx:137` e `:255`); "Mensagem de fallback", "prompt do sistema", "(ms)", "Template" (`AISettings.tsx`); "Chave de IA guardada no Vault." e "Falha ao salvar no Vault" (`ProvedoresIACard.tsx`, `store-api-key/nucleo.ts`); colunas do CSV "shortcut, title, message" (`AtendimentoSettings.tsx:364`); arquivo "relatorio-deals-por-etapa.csv" (`DashboardPage.tsx:108`);
  - "Email" no menu e "E-mail" em Configurações (`areas.ts`);
  - "Configurações → Demonstração" no Dashboard do membro, aba que se chama Primeiros passos (`DashboardPage.tsx:365-366`);
  - "Prefere redefinir por email?" quando é o único caminho (`GeneralSettings.tsx:556`).
- Correção sugerida: trocar pelos termos da tela ("Administrador", "Membro", "Papel atualizado", "negócio", "mensagem de transferência", "cofre") e tirar os travessões.
- Confiança: confirmado no código
- Já conhecido: em parte ("Close" do diálogo e "Produtos/Serviços" estão no `docs/ESTADO.md`; estes não)

### CFG-21 Filtro de responsável e nomes no SLA e NPS
- Gravidade: DETALHE
- Onde: `/dashboard`, "Toda a equipe" e as tabelas por agente
- Acontece: a lista traz quem ainda espera aprovação (só filtra `is_active`); quem foi desativado aparece como "-" nas tabelas de SLA e NPS; depois de desativar alguém, a lista não muda até recarregar (`staleTime: Infinity` e `org-members` não é invalidado pela `equipe`).
- Causa: `useOrgMembers.ts` (`.eq("is_active", true)` sem `is_approved`); `SlaCard.tsx:49` e `:117`, `NpsCard.tsx:31`; `useTeamManagement.ts` invalida só `team-members`.
- Correção sugerida: filtrar aprovados no seletor; ler os nomes de todos para as tabelas; invalidar `org-members` junto.
- Confiança: confirmado no código
- Já conhecido: não

### CFG-22 "Conversão por canal": o (i) diz negócios, a conta usa contatos
- Gravidade: DETALHE
- Onde: `/dashboard`, cartão "Conversão por canal", coluna "Negócios"
- Acontece: a coluna conta contatos distintos com negócio, não negócios (um contato com 2 negócios conta 1), e a taxa divide por conversas, não por contatos.
- Causa: `src/lib/painel.ts` (`dealContacts` e `dealCount` sobre `reached`); texto em `DashboardPage.tsx:257`.
- Correção sugerida: renomear para "Contatos com negócio" ou contar negócios.
- Confiança: confirmado no código
- Já conhecido: não

### CFG-23 CSV do Dashboard abre numa coluna só no Excel em português
- Gravidade: DETALHE
- Onde: `/dashboard`, Exportar › "Negócios por etapa (CSV)"
- Acontece: separador vírgula e valor com ponto; a planilha não diz o período nem os filtros.
- Causa: `DashboardPage.tsx:107-110` (`toCsv` com o separador padrão `,`); `planilhaModelo.ts:105` já usa `;`.
- Correção sugerida: `;` e o período no nome do arquivo.
- Confiança: confirmado no código
- Já conhecido: não

### CFG-24 IA: o Salvar grava em duas etapas e ignora a falha da versão; horário sem conferência
- Gravidade: DETALHE
- Onde: `/settings/ia`, "Salvar configuração" e Horário de atendimento
- Acontece: grava a configuração e depois a organização (tom, proibições, exemplo); se a segunda falha, a primeira ficou e a tela diz só "Não foi possível salvar". A nova linha de `ai_prompt_versions` é gravada sem conferir erro (a aba Versões pode ficar sem a versão). O horário aceita fim antes do começo.
- Causa: `AISettings.tsx:346-376`; `useAIConfig.ts:130-139` (insert sem checar `error`); `AISettings.tsx` nos campos `type="time"`.
- Correção sugerida: mensagem que diga o que ficou; checar o erro da versão; avisar quando o fim for antes do começo (se o servidor não aceita virada de dia).
- Confiança: confirmado no código (a virada de dia no servidor não conferi)
- Já conhecido: não

### CFG-25 A aba "Respostas rápidas" esconde o SLA e o NPS
- Gravidade: DETALHE
- Onde: `/settings/atendimento`
- Acontece: o título e a descrição falam só das respostas rápidas, mas a aba abre com o SLA e o NPS em cima. Os interruptores de SLA e NPS só valem no "Salvar", enquanto os outros interruptores de Configurações gravam na hora.
- Causa: `SettingsPage.tsx:109-112` (`TAB_META.atendimento`); `AtendimentoSettings.tsx:381-387`.
- Correção sugerida: renomear para "Atendimento: SLA, NPS e respostas rápidas" ou separar.
- Confiança: confirmado no código
- Já conhecido: não

### CFG-26 Documento arquivado some sem caminho de volta
- Gravidade: DETALHE
- Onde: `/settings/ia?aba=knowledge`, Documentos, "Arquivar"
- Acontece: a lista filtra `neq("status", "archived")`, e não há "Ver arquivados" nem "Desarquivar".
- Causa: `useConhecimento.ts` (`useKnowledgeDocuments`).
- Correção sugerida: um filtro "Arquivados" com "Voltar a usar".
- Confiança: confirmado no código
- Já conhecido: não

### CFG-27 Convite: botão de copiar sem nome e sem aviso de erro
- Gravidade: DETALHE
- Onde: `/settings/team`, "Novo usuário"
- Acontece: o botão só com ícone não tem `aria-label`; se o navegador recusa a área de transferência, a promessa rejeita sem aviso (erro no console).
- Causa: `TeamSettings.tsx` (`copySignupLink` sem `try/catch`; `<Button variant="outline">` com só `<Copy />`).
- Correção sugerida: `aria-label="Copiar o link"` e `toast.error` no `catch`.
- Confiança: confirmado no código
- Já conhecido: não

### CFG-28 `store-api-key` devolve o texto do banco no erro do cofre
- Gravidade: DETALHE
- Onde: function `store-api-key`, ao guardar a chave da IA
- Acontece: na falha do cofre, a resposta leva `details: cofre.erro` (a mensagem crua do Postgres) e "Falha ao salvar no Vault"; no `catch` geral, devolve `e.message`. Não vaza segredo, mas expõe detalhe interno.
- Causa: `store-api-key/nucleo.ts` (`erro(500, "Falha ao salvar no Vault", { details: ... })`); `index.ts` (`json({ error: e.message }, 500)`).
- Correção sugerida: registrar o detalhe no log e devolver só a frase em português.
- Confiança: confirmado no código
- Já conhecido: não

---

## Para testar ao vivo

1. **Membro sem configurações (CFG-2).** Entrar com uma conta `member`. Abrir o menu da conta (pé do menu e avatar no celular), depois `/settings`, `/settings/notifications` e `/team`. Observar: só tour e Sair no menu; "Acesso restrito" nas três rotas. Repetir com um membro de `crm_role` gerente em `/team`.
2. **Links que levam ao bloqueio (CFG-3).** Como membro, em `/help`: abrir o guia "Notificações" e tocar no botão do fim; tocar em "IA ativa" em "Sua conta hoje". Perguntar ao assistente "como mudo os avisos que recebo?". Observar se a resposta traz link `/settings/...` e se ele cai em "Acesso restrito".
3. **Kit e follow-up (CFG-1).** Numa conta de teste com follow-up ligado e 3 passos, ir a `/settings/inicio`, "Montar kit com IA", "Aplicar" com tudo marcado. Depois, em Automações › Cadências, observar os passos e o interruptor.
4. **Kit duas vezes (CFG-14).** Aplicar o kit de novo com as respostas rápidas marcadas. Observar o texto do erro e contar as automações duplicadas.
5. **IA, interruptor (CFG-4).** Em `/settings/ia`, mudar o nome do agente, sem salvar; tocar em "Atendimento por IA". Observar se o nome volta ao antigo.
6. **Rejeitar e aprovar (CFG-5).** Criar uma conta de teste, rejeitar em `/settings/team`, aprovar. Tentar entrar com ela. Observar o selo e o login.
7. **Gerente e o prompt (CFG-10).** Como gerente (papel `member`), no WhatsApp, reportar uma resposta da IA, "Analisar" e "Aplicar ao prompt". Observar se grava (aba Versões do admin ganha versão nova) ou se dá erro da regra de acesso.
8. **Notificações, dois toques (CFG-11).** Em `/settings/notifications`, num evento sem linha gravada, ligar E-mail e WhatsApp em menos de 1 s. Recarregar. Observar quais ficaram.
9. **Validade do Fato (CFG-12).** Criar um Fato "válido até" hoje. Depois das 21h de Brasília, perguntar ao assistente ou à IA algo que ele responde. Observar se ainda é usado.
10. **Filtro de responsável (CFG-8).** Em `/dashboard`, escolher um responsável. Comparar "Conversas" e o cartão Atendimento com a tabela do SLA.
11. **Biblioteca (CFG-15).** Em `/settings/library`, usar um modelo de perguntas frequentes. Observar para onde a tela vai.
12. **404 (CFG-18).** Abrir `/dashboard/xyz`. Observar o texto e a falta do menu.
13. **SLA com muitas conversas (CFG-7).** Numa conta com mais de 1.000 conversas no período, comparar "conversas consideradas" do SLA com "Conversas" do quadro.

## Dúvidas de produto

1. O membro deve abrir Geral (perfil e senha), Notificações e a própria Agenda? E o gerente e o diretor, o "Atendimento em tempo real"? O código das abas foi feito para isso; a rota barra.
2. Quem muda o prompt da IA: só o admin (como dizem o assistente e Configurações) ou também o gerente e o diretor (como permite o "Reportar resposta")?
3. O filtro de responsável do Dashboard deve valer para leads e conversas também?
4. O membro deve ver a receita e os números da empresa inteira no Dashboard?
5. Na Ajuda, o suporte é sempre `suporte@viverdeia.ai`, mesmo numa cópia de cliente; e o botão da conexão se chama "Falar com o suporte do Flow CRM", mas usa o WhatsApp que a cópia cadastrou. Fica assim?
6. "Conversão por canal": contar negócios ou contatos com negócio?
7. `/email-templates` (editor dos modelos de e-mail da empresa) fica aberto para o membro, fora de Configurações. É de propósito?

---

**Contagem:** BLOQUEIA 1, CORRIGIR 16 (um deles, o CFG-16, em parte já conhecido), DETALHE 11.

acoes_com_efeito: ["criei e apaguei em seguida /tmp/varredura/g.mts, um rascunho de leitura dos guias que não foi executado (fora do repositório)", "escrevi este relatório em /tmp/varredura/achados/configuracoes.md"]
