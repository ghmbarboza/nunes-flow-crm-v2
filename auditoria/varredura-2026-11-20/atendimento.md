# Varredura de bugs: área ATENDIMENTO (20/11/2026)

Repositório `/home/claude/remix-of-remix-flow-crm-crm-plug-and-play`, `main` em `ff809e5`. Só leitura: nenhum arquivo do repositório foi alterado, nada rodou contra banco, provedor ou servidor.

## O que foi lido

- **Telas:** `/whatsapp` (`WhatsAppPage`, `Inbox`, `ConversationList`, `MessagePanel`, `SendTemplateDialog`, `LinkContactDialog`, `TransferDialog`, `QuickReplyPicker`, `MediaMessage`, `SlaBadge`, `WhatsAppStatusBadge`, `ReportAIResponseDialog`); `/inbox` (`InboxPage`, `ComposeEmailDialog`); `/voz` (`VozPage` inteira); `/settings/campaigns` (`CampaignsPage`, o passo de agendamento do `CampaignFormDialog`); `EmailTemplatesPage` (exclusão); `AgentLoadPanel`; `NotificationBell`; `BotaoDeDitado` e `useDitado`.
- **Hooks:** `useConversations`, `useScheduledMessages`, `useCampaigns`, `useEmails`, `useEmailConnection`, `useEmailSequences` (inscrição), `useVoz`, `useNotifications`, `useAgentLoad`, `useQuickReplies`, `useWhatsAppConfig` (parte do `configured`), `useModoFoco` (filtro).
- **Lib:** `templateWhatsapp.ts`, `sla.ts`, `channelStatus.ts`.
- **Functions:** `evolution-webhook`, `meta-webhook`, `zernio-webhook` (ingestão e status), `ai-reply` (inteira), `ai-outreach`, `analyze-conversation` (gatilho), `evolution-send-message`, `meta-send-message`, `zernio-send-message` e `send-template-message` (caminho de falha), `campaign-dispatcher`, `followup-dispatcher`, `sequence-dispatcher`, `scheduled-message-dispatcher`, `nps-dispatcher`, `notification-dispatcher`, `voice-campaign-dispatcher`, `voice` (ação `number_release`), `send-email`, `gmail-sync`, `improve-text` (autenticação); `_shared/canal.ts`, `conversa.ts`, `audio.ts` (transcrição), `evolution.ts` (`jidDeContato`, `rotaDaInstancia`), `horario.ts`, `email.ts`, `usuario.ts`.
- **Conferido contra:** `docs/ESTADO.md`, `auditoria/REMIX_2026-11-13.md`, `auditoria/INTEGRACOES_CANAIS_2026-11-06.md`, `DIVIDA_TECNICA.md`, `src/integrations/supabase/types.ts`, `src/components/settings/AISettings.tsx` (onde a IA é configurada).

## O que ficou de fora (não lido ou lido só por cima)

`evolution-connect`, `evolution-list-instances`, `evolution-sync-status`, `meta-verify`, `zernio-connect-channel`, `zernio-list-accounts`, `zernio-register-webhook`, `zernio-verify`, `message-templates`, `email-settings`, `gmail-auth-url`, `gmail-oauth-callback`, `voice-call-finalize`, `voice-webhook`, `elevenlabs-voices`, o resto da `voice`; os assistentes de conexão (`ProviderWizard`, `EvolutionSetup`, `MetaSetup`, `ZernioSetup`), `TemplateFormDialog` (e-mail e WhatsApp), `TemplatesTab`, `SequenceSheet`, `EnrollDialog`, `MelhorarComIA`; os hooks `useConversationImport`, `useMessageTemplates`, `useWhatsappTemplateDrafts`, `useEmailSettings`, `useEmailTemplates`, `useElevenLabsVoices`, `useNotificationTemplates`, `useNps`, `useSla`, `useSlaReport`, `useChannelAccounts`, `useChannelStatus`, `useActiveChannels`, `useZernioConfig`, `useClientMemory`, `useFollowup`; as libs `campaign-channels.ts`, `messageVars.ts`, `templates.ts`, `emailHtml.ts`, `horarioAtendimento.ts`, `conversation-import.ts`, `clientMemory.ts`, `evolutionUrl.ts`, `ditado.ts`. O corpo das funções e gatilhos SQL (`capture_nps_response`, `pick_agent_for_channel`, a view `agent_conversation_load`) não está no repositório. Nada foi aberto no navegador.

## Respostas diretas às 4 perguntas

1. **Mensagem que chega.** Aparece em tempo real: a lista assina `conversations` e o painel assina `conversation_messages` da conversa aberta (`useConversations.ts:44-57` e `95-113`). Cai na conversa certa (uma por telefone e por número da empresa, à prova de rajada, `_shared/conversa.ts`) e no contato certo (casado por `whatsapp_phone`). Duas mensagens seguidas: as duas entram; no Evolution a IA espera 8 s e responde uma vez só, mas na Meta e no Zernio não há essa espera e a IA responde duas vezes (ATE-6). Mídia: entra na hora com o rótulo e o arquivo chega depois; até chegar, a bolha diz "Arquivo não pôde ser baixado" (ATE-37). Áudio: é transcrito pelo ElevenLabs; sem chave, fica sem transcrição e a IA fica calada (ATE-12). Grupo: o Evolution ignora de propósito (`jidDeContato`), e a Meta não entrega grupo. Mas o Evolution também descarta localização, cartão de contato e, provavelmente, documento com legenda e contatos com endereço `@lid` (ATE-1 e ATE-2).
2. **Mensagem que sai.** Quando o envio falha, a pessoa vê um aviso no canto (toast) e o texto continua no campo, mas a mensagem fica gravada no fio como `failed` e a bolha é idêntica a uma enviada: não há marca de falha (ATE-7). Na Meta, falhas que chegam depois (pelo webhook de status, como a janela de 24 h fechada) também só mudam o `status`, sem nada na tela. Token vencido na Meta chega à tela em inglês (ATE-39). Canal desconectado: o inbox não avisa nada antes de a pessoa tentar (ATE-21). A janela de 24 h da API Oficial é tratada na tela: o campo de texto vira "Enviar template" (`MessagePanel.tsx:538-553`).
3. **A IA.** Responde quando a conversa está em `ai_active`, a IA da empresa está ligada, a conta do número tem IA ligada e está dentro do horário (`ai-reply/index.ts:341-368`). Não responde fora do horário, com a conversa em `human_takeover` (Assumir ou Transferir) ou encerrada, nem a áudio sem transcrição e mídia sem legenda (no Evolution e no Zernio). Em todos esses casos a conversa continua com o selo "IA ativa" e ninguém é avisado (ATE-12). Pode responder duas vezes ao mesmo lead: na Meta e no Zernio, sempre que duas mensagens chegam juntas (ATE-6); no Evolution, quando a segunda chega depois dos 8 s mas antes de a primeira resposta ser gravada (mesmo ATE-6). Se o atendente responde sem clicar em "Assumir", a IA continua respondendo por cima dele (ATE-13).
4. **Disparos.** Nenhum respeita horário de Brasília, fora a abordagem ativa (`ai-outreach`): follow-up, NPS, sequência de e-mail e campanha de voz saem a qualquer hora (ATE-22). Campanha de WhatsApp agendada nunca dispara sozinha (ATE-3). Disparam uma vez só? A campanha pode disparar duas vezes com dois cliques em abas diferentes (ATE-26); mensagens agendadas e NPS não reservam a linha antes de enviar (ATE-15). Param quando o lead responde? A cadência de follow-up pausa, mas retoma do ponto em que estava e acaba marcando o contato como "churned" (ATE-9); a sequência de e-mail não para nunca (ATE-17); a mensagem agendada não para (decisão de produto). Param quando o lead sai? Não há descadastro em nenhum disparo (Dúvidas de produto).

---

## Achados

### ATE-1 Evolution descarta localização, cartão de contato e documento com legenda
- Gravidade: BLOQUEIA
- Onde: `/whatsapp`, mensagens recebidas pelo Evolution
- Passos: um lead manda pelo WhatsApp (número no Evolution) a localização, um contato do celular, ou um PDF com legenda.
- Acontece / Deveria: a mensagem some. Nada é gravado e o webhook responde `ignored: "mensagem sem texto nem mídia"`. A legenda de vídeo e de documento sem o invólucro também se perde (só a de foto é lida). Deveria gravar como a Meta já faz (`meta-webhook/index.ts:147-159` trata `location` e `contacts`).
- Causa: `supabase/functions/evolution-webhook/index.ts:323-340`: só `conversation`, `extendedTextMessage`, `imageMessage`, `videoMessage`, `documentMessage`, `stickerMessage` e `audioMessage` são lidos; `const textoRecebido = message.conversation ?? message.extendedTextMessage?.text ?? message.imageMessage?.caption ?? ""`; `if (!textoRecebido && !audioMessage && !MIDIAS) return ok({ ignored: ... })`. Não há `locationMessage`, `contactMessage`, `documentWithCaptionMessage` nem `videoMessage.caption`.
- Correção sugerida: ler `locationMessage` e `contactMessage(s)` como texto (como na Meta), desembrulhar `documentWithCaptionMessage.message` e usar a legenda de vídeo e documento.
- Confiança: confirmado no código para localização, contato e legenda de vídeo/documento; provável para `documentWithCaptionMessage` (depende de a Evolution entregar o invólucro do Baileys, conferir num envio real).
- Já conhecido: não

### ATE-2 Contato com endereço `@lid` no WhatsApp é ignorado pelo Evolution
- Gravidade: BLOQUEIA
- Onde: `/whatsapp`, entrada pelo Evolution
- Passos: um contato cujo WhatsApp já usa o identificador oculto (`<id>@lid`) manda mensagem.
- Acontece / Deveria: a mensagem é descartada com `ignored: "não é conversa individual"`. Deveria usar o telefone que a Evolution manda junto (`key.senderPn` ou `key.remoteJidAlt`) e gravar.
- Causa: `supabase/functions/_shared/evolution.ts:97-101`: `if (!remoteJid.endsWith("@s.whatsapp.net")) return null;`, e `evolution-webhook/index.ts:305-308` sai antes de gravar.
- Correção sugerida: quando `remoteJid` termina em `@lid`, tentar `key.senderPn`/`key.remoteJidAlt`; só ignorar se nenhum trouxer telefone.
- Confiança: provável (o código descarta todo `@lid`; falta ver num servidor Evolution real quantos contatos chegam assim e se o telefone vem junto).
- Já conhecido: não

### ATE-3 Campanha "Agendada" nunca dispara sozinha
- Gravidade: BLOQUEIA
- Onde: `/settings/campaigns`, "Nova campanha", passo "Agendamento (opcional)"
- Passos: criar campanha com data e hora no agendamento; esperar o horário.
- Acontece / Deveria: a campanha fica "Agendada" para sempre. Nada no projeto chama o `campaign-dispatcher` no horário, e ele nem aceitaria o cron: exige usuário logado. Deveria disparar no horário (de Brasília).
- Causa: `src/hooks/useCampaigns.ts:160-161` grava `scheduled_at` e `status: "scheduled"`; `supabase/functions/campaign-dispatcher/index.ts:54-55` só passa com `usuarioAtivo` (token de usuário, `_shared/usuario.ts:66-101`); nenhuma function ou cron lê `campaigns.scheduled_at` (busca por `campaign-dispatcher` só acha o hook).
- Correção sugerida: aceitar `cronAutorizado` no dispatcher e criar a rotina que pega campanhas `scheduled` vencidas; ou tirar o campo de agendamento até existir.
- Confiança: confirmado no código (falta só conferir no banco que nenhum dos 12 agendamentos chama o dispatcher).
- Já conhecido: não

### ATE-4 Campanha com mais de 1.000 destinatários envia só 1.000 e fica "Concluída"
- Gravidade: BLOQUEIA
- Onde: `/settings/campaigns`, botão "Disparar"
- Passos: criar campanha para um público com mais de 1.000 contatos com WhatsApp e disparar.
- Acontece / Deveria: o dispatcher lê os pendentes sem páginas (o PostgREST corta em 1.000), envia esses e marca a campanha como `completed`. O resto fica `pending` e não há como retomar ("Campanha já concluída."). O mesmo corte vale na criação: `resolveAudience` lê contatos sem páginas, então o público já nasce cortado em 1.000. Deveria ler em páginas e só concluir quando não houver pendente.
- Causa: `supabase/functions/campaign-dispatcher/index.ts:137-141` (`.eq("status", "pending")` sem `range`), `259-267` marca `completed`; `66-68` recusa nova execução; `src/hooks/useCampaigns.ts:95` (`await query` sem páginas).
- Correção sugerida: `todasAsLinhas` na criação; no dispatcher, lotes com retomada e `completed` só quando a contagem de `pending` for zero.
- Confiança: confirmado no código
- Já conhecido: não

### ATE-5 Conversa com mais de 1.000 mensagens não mostra as novas
- Gravidade: BLOQUEIA
- Onde: `/whatsapp`, painel de mensagens
- Passos: abrir uma conversa longa (mais de 1.000 mensagens, contando as da IA).
- Acontece / Deveria: as mensagens são lidas da mais antiga para a mais nova, sem páginas; o PostgREST devolve as 1.000 primeiras e as mais recentes não aparecem, nem chegando em tempo real (a releitura corta de novo). A janela de 24 h também passa a ser calculada sem as mensagens recentes. Deveria trazer as mais recentes primeiro e carregar as antigas sob demanda.
- Causa: `src/hooks/useConversations.ts:118-125`: `.from("conversation_messages").select("*").eq("conversation_id", ...).order("sent_at", { ascending: true })`, sem `range`.
- Correção sugerida: ordenar decrescente com limite (ex.: 200), inverter na tela e oferecer "Ver mensagens anteriores".
- Confiança: confirmado no código
- Já conhecido: não

### ATE-6 A IA responde duas vezes ao mesmo lead (Meta e Zernio sempre; Evolution às vezes)
- Gravidade: CORRIGIR
- Onde: `/whatsapp`, conversa com "IA ativa"
- Passos: pela API Oficial ou pelo Zernio, mandar "Oi" e, logo depois, "quero saber o preço".
- Acontece / Deveria: cada mensagem chama a `ai-reply` na hora; as duas chamadas leem o histórico antes de qualquer resposta gravada e o lead recebe duas respostas. O intervalo mínimo da tela (3 s) não segura, porque só olha respostas já gravadas. No Evolution há a janela de 8 s, mas uma mensagem que chega depois dela e antes de a primeira resposta ser gravada também gera segunda resposta. Deveria responder uma vez por rajada.
- Causa: `supabase/functions/meta-webhook/index.ts:238-239` (`if (ctx.statusConversa === "ai_active" && temTexto) await triggerAI(ctx.conversationId);`, sem espera); `zernio-webhook/index.ts:449` (idem); a janela existe só em `evolution-webhook/index.ts:116-154`. `ai-reply/index.ts:389-398` só compara com `ultimaIA.sent_at`, e não confere se a última mensagem já é da IA.
- Correção sugerida: levar a janela de agrupamento para os três webhooks (ou para dentro da `ai-reply`) e, na `ai-reply`, sair se a última mensagem não interna já for de saída posterior à última recebida.
- Confiança: confirmado no código
- Já conhecido: não (a varredura de 13/11 cita só o webhook duplicado do Zernio numa cópia)

### ATE-7 Mensagem que falhou aparece igual a uma enviada
- Gravidade: CORRIGIR
- Onde: `/whatsapp`, painel de mensagens, bolha
- Passos: com o servidor Evolution fora do ar (ou janela fechada na Meta), escrever e clicar em "Enviar"; ou deixar a IA responder com o canal caído.
- Acontece / Deveria: o envio grava a mensagem com `status: "failed"` e o aviso some em segundos; a bolha fica azul como as outras, sem marca. Quem tenta de novo vê duas bolhas iguais. Respostas da IA que falharam ficam iguais às entregues, sem aviso nenhum. Deveria marcar "Não enviada" com "Tentar de novo".
- Causa: `src/components/whatsapp/MessagePanel.tsx:180-186`: o rodapé da bolha só trata `read` (`outbound && message.status === "read" && <CheckCheck/>`); nada lê `failed`. Gravação da falha: `evolution-send-message/index.ts:91-100`, `meta-send-message/index.ts:104-107`, `zernio-send-message` (linha 85), `ai-reply/index.ts:927`.
- Correção sugerida: estado visual para `failed` (ícone e texto) e botão de reenvio que reaproveita o conteúdo.
- Confiança: confirmado no código
- Já conhecido: não

### ATE-8 Um provedor fora do ar trava as mensagens agendadas e o NPS de todos
- Gravidade: CORRIGIR
- Onde: mensagens agendadas (ficha do contato e "Agendar" no inbox) e NPS automático
- Passos: agendar uma mensagem para uma conversa cujo servidor Evolution não responde (desligado ou lento); agendar outras depois.
- Acontece / Deveria: `enviarTextoPelaConta` lança erro no tempo esgotado ou na conexão recusada; o laço do dispatcher não tem `try`, a execução inteira cai e a mensagem continua `pending`. A cada 5 minutos ela é a primeira da fila e derruba a execução de novo, então todas as agendadas depois dela (de qualquer conta) param. Se o provedor recebeu a mensagem e só demorou a responder, ela é reenviada a cada rodada. O NPS tem o mesmo laço sem `try`. Deveria isolar cada envio e marcar falha.
- Causa: `supabase/functions/_shared/canal.ts:300-306` (`fetch` com `AbortSignal.timeout`, sem `catch`); `scheduled-message-dispatcher/index.ts:74-157` (laço sem `try`); `nps-dispatcher/index.ts:97-119` e `130-141` (idem).
- Correção sugerida: `try/catch` por item; no erro de rede, marcar `failed` (ou contar tentativas) e seguir para a próxima.
- Confiança: confirmado no código
- Já conhecido: não

### ATE-9 Follow-up retoma de onde parou depois que o lead responde e marca o contato como perdido
- Gravidade: CORRIGIR
- Onde: Configurações › Atendimento, follow-up automático; ficha do contato
- Passos: régua com 3 etapas. O lead não responde à 1ª e à 2ª; responde; a IA responde; o lead some de novo.
- Acontece / Deveria: a execução continua com `attempts = 2`; depois do silêncio vai a 3ª etapa e, esgotada, o contato vira `churned`, mesmo tendo respondido no meio. Deveria recomeçar a régua quando o lead responde.
- Causa: `supabase/functions/followup-dispatcher/index.ts:181-193` reaproveita `attempts` da última execução; nenhum webhook nem a própria function zera ou conclui a execução quando chega mensagem (busca por `followup_executions` só acha esta function e a tela). `195-197`: `update({ status: "churned" })`.
- Correção sugerida: concluir a execução quando houver mensagem recebida depois do `updated_at` dela (no dispatcher ou nos webhooks).
- Confiança: confirmado no código
- Já conhecido: não

### ATE-10 Follow-up na API Oficial depois de 24 h tenta para sempre, sem registro
- Gravidade: CORRIGIR
- Onde: follow-up automático em números da Meta (e conversas do Zernio)
- Passos: régua com etapa de 24 h ou mais, número na API Oficial.
- Acontece / Deveria: texto livre fora da janela é recusado pela Meta; `sendText` devolve `null`, nada é gravado e a mesma etapa é tentada a cada 15 minutos, para sempre. Conversas do Zernio caem no mesmo caminho (não há ramo Zernio) e também tentam para sempre. Deveria usar template, ou registrar a falha e parar.
- Causa: `supabase/functions/followup-dispatcher/index.ts:88-110` (só Evolution e Meta texto livre; Zernio cai em `conta.meta` nulo) e `235-256` (sem `else` para falha).
- Correção sugerida: na Meta e no Zernio, enviar template configurado na etapa; na falha, gravar a tentativa como falha com o motivo.
- Confiança: confirmado no código
- Já conhecido: não

### ATE-11 Botão "Reportar esta resposta" da IA não faz nada
- Gravidade: CORRIGIR
- Onde: `/whatsapp`, bolha de resposta da IA, bandeira que aparece no hover (admin, gerente, diretor)
- Passos: passar o mouse numa resposta da IA e clicar na bandeira.
- Acontece / Deveria: nada abre. Deveria abrir a janela de reporte.
- Causa: `src/components/whatsapp/MessagePanel.tsx:13` importa `ReportAIResponseDialog` e `233` guarda `reportando`, mas o componente nunca é desenhado (não há `<ReportAIResponseDialog` no arquivo nem no histórico do git).
- Correção sugerida: renderizar `<ReportAIResponseDialog messageId={reportando} onOpenChange={(o) => !o && setReportando(null)} />` e cobrir com teste.
- Confiança: confirmado no código
- Já conhecido: não

### ATE-12 Selo "IA ativa" quando a IA não vai responder
- Gravidade: CORRIGIR
- Onde: `/whatsapp`, lista e cabeçalho da conversa
- Passos: deixar a IA desligada em Configurações › IA (ou a IA do número desligada, ou fora do horário, ou áudio sem chave do ElevenLabs) e receber um lead.
- Acontece / Deveria: toda conversa nova nasce `ai_active` e mostra "IA ativa"; a `ai-reply` sai em silêncio e ninguém é avisado. O atendente acha que a IA está cuidando. Deveria nascer em atendimento humano quando a IA não vai atender, ou mostrar o motivo ("IA fora do horário").
- Causa: `evolution-webhook/index.ts:390`, `meta-webhook/index.ts:362`, `zernio-webhook/index.ts:222` gravam `status: "ai_active"` sem olhar a configuração; `ai-reply/index.ts:348-368` só devolve `skipped`; `_shared/audio.ts:105-109` devolve `null` sem chave.
- Correção sugerida: no webhook, consultar `ai_messaging_config.is_active` e `ai_enabled` da conta antes de criar; na `ai-reply`, registrar nota ou aviso quando pular por horário ou falta de transcrição.
- Confiança: confirmado no código
- Já conhecido: não

### ATE-13 Atendente responde sem "Assumir" e a IA continua falando
- Gravidade: CORRIGIR
- Onde: `/whatsapp`, campo de mensagem com a conversa em "IA ativa"
- Passos: abrir uma conversa da IA, escrever e enviar sem clicar em "Assumir"; o lead responde.
- Acontece / Deveria: a IA responde ao lead por cima do atendente. Deveria passar a conversa para atendimento humano no primeiro envio da equipe (ou perguntar).
- Causa: `evolution-send-message`, `meta-send-message` e `zernio-send-message` não mudam `conversations.status`; `ai-reply/index.ts:341` só olha `status`.
- Correção sugerida: no envio pela equipe (não nota interna), `status = 'human_takeover'` e `assigned_to = <quem enviou>` quando estava `ai_active`.
- Confiança: confirmado no código
- Já conhecido: não

### ATE-14 "Assumir" não coloca a conversa no nome de quem assumiu
- Gravidade: CORRIGIR
- Onde: `/whatsapp`, botão "Assumir"
- Passos: ligar o modo foco; assumir uma conversa que o rodízio deu a outro agente (ou a ninguém).
- Acontece / Deveria: aparece "Você assumiu a conversa.", mas `assigned_to` continua o de antes; a conversa não entra no modo foco de quem assumiu e a carga da equipe conta para o outro. Deveria gravar `assigned_to` com o usuário logado.
- Causa: `src/components/whatsapp/MessagePanel.tsx:308-321`: `updateConversation.mutateAsync({ id: conversation.id, status })`, sem `assigned_to`. Filtro do foco: `src/hooks/useModoFoco.ts:48`.
- Correção sugerida: em "Assumir" e "Reabrir para responder", mandar `assigned_to: user.id`.
- Confiança: confirmado no código
- Já conhecido: não

### ATE-15 Mensagem agendada e NPS sem reserva: dupla execução manda duas vezes
- Gravidade: CORRIGIR
- Onde: mensagens agendadas, NPS
- Passos: o cron roda enquanto alguém chama `executar_dispatcher_agora` (ou uma execução passa do minuto seguinte, no NPS).
- Acontece / Deveria: as duas execuções leem as mesmas linhas `pending` (ou a mesma conversa sem NPS), enviam, e só depois marcam. O lead recebe a mensagem duas vezes. Deveria reservar a linha antes de enviar (`update ... where status = 'pending' returning`), como o `voice-campaign-dispatcher` já faz.
- Causa: `scheduled-message-dispatcher/index.ts:65-71` lê, `135` envia, `153-155` marca; `nps-dispatcher/index.ts:99-117` confere, envia e só depois insere. Padrão certo em `voice-campaign-dispatcher/index.ts` ("reservado").
- Correção sugerida: reserva atômica antes do envio nos dois dispatchers.
- Confiança: provável (a janela de corrida existe no código; depende de duas execuções se sobreporem)
- Já conhecido: não

### ATE-16 NPS para de sair depois das primeiras 100 conversas encerradas
- Gravidade: CORRIGIR
- Onde: NPS automático (Configurações › Atendimento)
- Passos: com o NPS ligado, encerrar mais de 100 conversas ao longo do tempo.
- Acontece / Deveria: a busca pega 100 conversas encerradas, sem ordem e sem excluir as que já receberam a pesquisa. Depois de 100 pesquisas, a busca pode devolver só conversas já atendidas e as novas nunca recebem. Editar a configuração também perde as encerradas antes da edição (corte por `updated_at`). Deveria excluir as que já têm resposta e ordenar pelas mais recentes.
- Causa: `supabase/functions/nps-dispatcher/index.ts:83-95` (`.gte("resolved_at", config.updated_at)` e `.limit(100)` sem `order`), `99-105` (confere uma a uma depois do corte).
- Correção sugerida: filtrar no banco as que não têm `nps_responses` (RPC ou `not.in`) e ordenar por `resolved_at` decrescente; usar uma data de ativação em vez do `updated_at`.
- Confiança: confirmado no código
- Já conhecido: não

### ATE-17 Sequência de e-mail não para quando o lead responde
- Gravidade: CORRIGIR
- Onde: sequências de e-mail (`/email-templates`, Sequências; automação "iniciar sequência")
- Passos: inscrever um contato; ele responde o primeiro e-mail.
- Acontece / Deveria: os próximos passos saem no prazo. A inscrição só para quando o contato fica sem e-mail ou é mesclado. Deveria parar quando chega resposta (ou ao menos oferecer a opção).
- Causa: `supabase/functions/sequence-dispatcher/index.ts:42-111` (nenhuma checagem de e-mail recebido); `gmail-sync` não toca em `email_sequence_enrollments`.
- Correção sugerida: no dispatcher, parar a inscrição se houver `emails` `inbound` do contato depois de `enrolled_at`.
- Confiança: confirmado no código
- Já conhecido: não

### ATE-18 Sequência e follow-up olham só as primeiras 200 linhas
- Gravidade: CORRIGIR
- Onde: sequências de e-mail e follow-up automático
- Passos: ter mais de 200 inscrições ativas (sequência) ou mais de 200 conversas abertas (follow-up).
- Acontece / Deveria: na sequência, as 200 mais antigas (muitas esperando dias) ocupam o lote e as novas nunca recebem o 1º passo. No follow-up, o lote de 200 conversas não tem ordem, então parte das conversas nunca é avaliada. Deveria filtrar no banco só o que venceu, ou paginar.
- Causa: `sequence-dispatcher/index.ts:118-124` (`order enrolled_at` + `limit(200)`, a espera é decidida depois, em `57-58`); `followup-dispatcher/index.ts:157-166` (`limit(200)` sem `order`).
- Correção sugerida: guardar `next_due_at` e filtrar `lte(next_due_at, agora)`; no follow-up, paginar ou ordenar por `last_message_at`.
- Confiança: confirmado no código
- Já conhecido: não

### ATE-19 O limite "Máx. respostas antes de humano" pode nunca disparar
- Gravidade: CORRIGIR
- Onde: Configurações › IA, "Máx. respostas antes de humano" (efeito no `/whatsapp`)
- Passos: configurar 15 respostas com janela de contexto 20; conversar.
- Acontece / Deveria: as respostas da IA são contadas só dentro das 20 últimas mensagens, onde cabem cerca de 10; o limite de 15 nunca chega e a IA não transfere. Deveria contar todas as respostas da IA desde a última transferência.
- Causa: `supabase/functions/ai-reply/index.ts:371-382`: `ordered` vem de `.limit(windowSize)` e `const aiTurns = ordered.filter((m) => m.is_from_ai).length;`; `410-412` compara com o limite.
- Correção sugerida: contar com `select count` à parte (`is_from_ai = true`, desde o último `human_takeover`).
- Confiança: confirmado no código
- Já conhecido: não

### ATE-20 Palavra de transferência só vale na última mensagem da rajada
- Gravidade: CORRIGIR
- Onde: Configurações › IA, palavras-chave de transferência e de intenção de compra
- Passos: lead manda "quero falar com um atendente" e, em seguida, "por favor".
- Acontece / Deveria: com o agrupamento, a IA responde uma vez e confere a palavra-chave só em "por favor"; não transfere. A intenção de compra tem o mesmo defeito. Deveria olhar todas as mensagens recebidas desde a última resposta.
- Causa: `supabase/functions/ai-reply/index.ts:381` (`lastInbound` = só a última) e `410-413`, `461-462`.
- Correção sugerida: juntar o texto das mensagens recebidas depois da última saída e testar as regras nele.
- Confiança: confirmado no código
- Já conhecido: não

### ATE-21 Inbox não avisa que o número está desconectado
- Gravidade: CORRIGIR
- Onde: `/whatsapp`
- Passos: deixar a instância Evolution cair (ou o webhook da Meta sem verificar) e abrir o inbox.
- Acontece / Deveria: o inbox abre normal; o atendente só descobre ao enviar, e as respostas da IA falham sem aviso. Deveria mostrar uma faixa "O número X está desconectado. Reconectar".
- Causa: `src/hooks/useWhatsAppConfig.ts:104,122` (`configured: contasAtivas.length > 0`, só `is_active`); o estado real existe em `src/lib/channelStatus.ts` (`statusDoCanal`), mas nenhuma tela do inbox o usa.
- Correção sugerida: usar `statusDoCanal(setup.contas)` no `WhatsAppPage` e mostrar a faixa quando não for "conectado".
- Confiança: confirmado no código
- Já conhecido: não

### ATE-22 Follow-up, NPS, sequência e campanha de voz saem de madrugada
- Gravidade: CORRIGIR
- Onde: todos os disparos automáticos
- Passos: régua de follow-up de 1 h; lead para de responder às 23 h. Ou campanha de voz criada às 21 h.
- Acontece / Deveria: o follow-up sai à meia-noite; a campanha de voz liga até 120 pessoas por hora a noite toda. Só a abordagem ativa respeita o horário de atendimento. Deveria esperar o horário de atendimento (fuso da empresa, padrão Brasília).
- Causa: `dentroDoHorario` só aparece em `ai-outreach` e `ai-reply` (busca em `followup-dispatcher`, `nps-dispatcher`, `sequence-dispatcher`, `voice-campaign-dispatcher`, `scheduled-message-dispatcher` não acha nada).
- Correção sugerida: nos dispatchers, pular (sem consumir tentativa) quando `!dentroDoHorario(working_hours, timezone)`.
- Confiança: confirmado no código
- Já conhecido: não

### ATE-23 Notificação de conversa não abre a conversa (sino e e-mail)
- Gravidade: CORRIGIR
- Onde: sino de notificações; e-mail e WhatsApp de aviso para a equipe
- Passos: receber "Intenção de compra detectada" ou "Follow-up esgotado"; clicar no sino. Ou abrir o link do e-mail de aviso.
- Acontece / Deveria: no sino, o item não é clicável (o tipo `conversation`/`whatsapp_conversation` não tem rota). No e-mail e no WhatsApp, o link vai para `/inbox?conversation=<id>`, que é a tela de E-mail, e o parâmetro nem é lido. Deveria abrir `/whatsapp?conversa=<id>`.
- Causa: `src/components/notifications/NotificationBell.tsx:30-48` (sem `conversation`); `supabase/functions/notification-dispatcher/index.ts:45` (`case "conversation": return \`/inbox?conversation=${entityId}\``); rota do WhatsApp em `src/App.tsx:161` e leitura de `conversa` em `src/components/whatsapp/Inbox.tsx:25`. `followup-dispatcher/index.ts:206` usa `entity_type: "whatsapp_conversation"`.
- Correção sugerida: rota `conversation` e `whatsapp_conversation` → `/whatsapp?conversa=<id>` nos dois lugares.
- Confiança: confirmado no código
- Já conhecido: não

### ATE-24 SLA conta como "aguardando" a conversa que a IA já respondeu
- Gravidade: CORRIGIR
- Onde: `/whatsapp`, selo de tempo (SLA) na lista
- Passos: lead escreve, a IA responde em segundos, ninguém abre a conversa.
- Acontece / Deveria: `unread_count` continua maior que zero e `last_message_at` vira a hora da resposta da IA; o selo conta a partir dela e chega a "SLA estourado". Deveria considerar respondida a conversa cuja última mensagem é de saída.
- Causa: `src/lib/sla.ts:59-63` (`unread_count > 0 ? last_message_at`); `supabase/functions/ai-reply/index.ts:933-940` atualiza `last_message_at` sem zerar `unread_count`.
- Correção sugerida: guardar a hora da última mensagem recebida (ou zerar `unread_count`/marcar a direção da última) e contar a partir dela.
- Confiança: confirmado no código
- Já conhecido: não

### ATE-25 Enter envia a mesma mensagem duas vezes
- Gravidade: CORRIGIR
- Onde: `/whatsapp`, campo de mensagem
- Passos: escrever e apertar Enter duas vezes rápido (ou Enter enquanto o envio demora).
- Acontece / Deveria: o botão fica desligado durante o envio, mas o Enter chama `handleSend` de novo com o mesmo texto (ele só é limpo no sucesso); o cliente recebe duas. Deveria ignorar o Enter enquanto envia.
- Causa: `src/components/whatsapp/MessagePanel.tsx:292-306` (`handleSend` não confere `sendMessage.isPending`) e `586-589`.
- Correção sugerida: `if (sendMessage.isPending) return;` no começo de `handleSend`.
- Confiança: confirmado no código
- Já conhecido: não

### ATE-26 Campanha pode ser disparada duas vezes em paralelo
- Gravidade: CORRIGIR
- Onde: `/settings/campaigns`, "Disparar"
- Passos: clicar "Disparar" em duas abas (ou duas pessoas) quase ao mesmo tempo.
- Acontece / Deveria: as duas execuções veem `draft`, as duas marcam `sending` e as duas enviam a lista de `pending`; cada contato recebe duas. Deveria trocar o status de forma atômica e só seguir quem trocou.
- Causa: `supabase/functions/campaign-dispatcher/index.ts:66-75` (confere) e `132-135` (`update({ status: "sending" })` sem condição).
- Correção sugerida: `update ... .in("status", ["draft","scheduled"]).select()` e sair se não voltar linha; marcar cada destinatário `sending` antes de enviar.
- Confiança: provável (depende de duas chamadas simultâneas; o botão da mesma aba já fica desligado)
- Já conhecido: não

### ATE-27 Mensagem da campanha não entra na conversa, e a IA responde sem contexto
- Gravidade: CORRIGIR
- Onde: `/whatsapp` depois de uma campanha
- Passos: disparar campanha; um contato responde.
- Acontece / Deveria: a conversa abre só com a resposta do lead; nem a equipe nem a IA veem o que foi enviado. Deveria gravar a mensagem enviada (texto renderizado) na conversa do contato.
- Causa: `supabase/functions/campaign-dispatcher/index.ts:235-248` só atualiza `campaign_recipients`; nenhum `insert` em `conversation_messages` ou `conversations`.
- Correção sugerida: abrir ou reaproveitar a conversa (`obterOuCriarConversa`) e gravar a mensagem com `provider_message_id`.
- Confiança: confirmado no código
- Já conhecido: não

### ATE-28 Abrir conversa de e-mail do Gmail mostra o painel vazio
- Gravidade: CORRIGIR
- Onde: `/inbox`, lista de conversas de e-mail
- Passos: conectar o Gmail, "Sincronizar", clicar numa conversa sincronizada.
- Acontece / Deveria: a consulta junta `thread_id.eq.<id do Gmail>` com `id.eq.<id do Gmail>`; como `id` é uuid e o id do Gmail não é, o banco recusa a consulta inteira e o painel fica em branco, sem mensagem de erro. Deveria mostrar os e-mails da conversa.
- Causa: `src/hooks/useEmails.ts:70-75` (`.or(\`thread_id.eq.${threadId},id.eq.${threadId}\`)`); a chave da conversa é `email.thread_id ?? email.id` (`useEmails.ts:47`) e o `gmail-sync` grava `thread_id: msg.threadId` (`gmail-sync/index.ts:120`). `src/pages/InboxPage.tsx:27-33` não trata `error`.
- Correção sugerida: filtrar por `thread_id` quando a chave não for uuid (ou guardar a chave já resolvida na conversa) e mostrar o erro na tela.
- Confiança: provável (confirmar que `emails.id` é uuid no banco; o `types.ts` mostra só `string`)
- Já conhecido: não

### ATE-29 "Sincronizar" duplica os e-mails enviados pelo CRM
- Gravidade: CORRIGIR
- Onde: `/inbox`, "Sincronizar"
- Passos: enviar um e-mail pelo CRM (Gmail) e depois clicar em "Sincronizar".
- Acontece / Deveria: o e-mail aparece duas vezes como "Enviado". O envio grava `sent_at` com a hora do servidor (milissegundos); a sincronização compara pela data do cabeçalho do Gmail (segundos) e não acha. Deveria reconhecer pelo id da mensagem do Gmail.
- Causa: `supabase/functions/_shared/email.ts:133-134` (`sent_at: new Date().toISOString()`) contra `gmail-sync/index.ts:88` e `93-101` (dedup por `thread_id` + `sent_at`).
- Correção sugerida: guardar o id da mensagem do Gmail no envio e deduplicar por ele.
- Confiança: confirmado no código
- Já conhecido: não

### ATE-30 "Novo email" perde as quebras de linha, não liga ao contato e não deixa responder
- Gravidade: CORRIGIR
- Onde: `/inbox`, "Novo email"
- Passos: escrever um texto em parágrafos e enviar; depois procurar o e-mail na ficha do contato; tentar responder uma conversa.
- Acontece / Deveria: o texto do campo vai como HTML cru e chega numa linha só (e um `<` some). O e-mail não é ligado ao contato (`contact_id` nulo), então não aparece na ficha. Na leitura não existe "Responder". E a janela diz "Enviado pela sua conta do Gmail conectada" mesmo quando a empresa usa o Resend. Deveria converter o texto em HTML, achar o contato pelo e-mail, ter "Responder" e dizer o remetente certo.
- Causa: `src/components/email/ComposeEmailDialog.tsx:50-56` (`body_html: form.body`, `contact_id: preset?.contactId ?? null`) e `69`; `src/pages/InboxPage.tsx:232` (sem `preset`), `ThreadView` sem botão; `supabase/functions/_shared/email.ts:209-213` (Resend tem prioridade quando configurado).
- Correção sugerida: escapar e trocar `\n` por `<br>`; resolver o contato pelo e-mail no `send-email`; botão "Responder" com `preset` da conversa.
- Confiança: confirmado no código
- Já conhecido: não

### ATE-31 Follow-up com anexo aparece como "Arquivo indisponível"
- Gravidade: CORRIGIR
- Onde: `/whatsapp`, bolha do follow-up com foto ou documento
- Passos: etapa de follow-up com anexo; esperar o envio; abrir a conversa.
- Acontece / Deveria: o dispatcher grava em `media_url` a URL completa (assinada por 1 h, ou externa); a tela trata `media_url` como caminho no bucket e falha. Deveria gravar o caminho do bucket (ou a tela aceitar URL).
- Causa: `supabase/functions/followup-dispatcher/index.ts:237-240` (`media_url: media?.url`), `118-131` (URL assinada); `src/components/whatsapp/MediaMessage.tsx:33-40` (`createSignedUrl(path)`).
- Correção sugerida: gravar `step.media_path` quando houver; para URL externa, a `MediaMessage` usar o link direto.
- Confiança: confirmado no código
- Já conhecido: não

### ATE-32 Na Meta, foto sem legenda faz a IA responder às cegas
- Gravidade: CORRIGIR
- Onde: `/whatsapp`, API Oficial
- Passos: o lead manda só uma foto.
- Acontece / Deveria: o webhook da Meta chama a IA para mídia sem texto; a IA não vê a imagem e responde de novo à mensagem anterior (ou a "Olá"). No Evolution e no Zernio, mídia sem legenda não chama a IA, de propósito. Deveria seguir a mesma regra.
- Causa: `supabase/functions/meta-webhook/index.ts:238`: `const temTexto = lida.tipo === "audio" ? !!transcricao : !!lida.texto || lida.tipo !== "text";` (a última parte vale para foto, vídeo e documento).
- Correção sugerida: `!!lida.texto` para mídia, como em `evolution-webhook/index.ts:509-510`.
- Confiança: confirmado no código
- Já conhecido: não

### ATE-33 Lista de conversas corta em 1.000
- Gravidade: CORRIGIR
- Onde: `/whatsapp`, lista e busca
- Passos: org com mais de 1.000 conversas; buscar um contato antigo.
- Acontece / Deveria: a lista traz só as 1.000 mais recentes; a busca é feita na tela e não acha as outras. Cada mensagem recebida faz a lista inteira ser lida de novo (tempo real). Deveria paginar e buscar no servidor.
- Causa: `src/hooks/useConversations.ts:59-71` (sem `range`) e `44-57` (invalida a lista a cada mudança); busca em `src/components/whatsapp/ConversationList.tsx:69-87`.
- Correção sugerida: paginação por `last_message_at` com "carregar mais" e busca no servidor (`ilike`/`unaccent`).
- Confiança: confirmado no código
- Já conhecido: não (o ESTADO cita o mesmo problema em `useContacts` e `useActivities`)

### ATE-34 Cancelar agendamento já enviado diz "Envio cancelado."
- Gravidade: CORRIGIR
- Onde: `/whatsapp`, "Cancelar envio" no cartão "Agendada para"
- Passos: a mensagem agendada sai enquanto o cartão ainda está na tela (não há tempo real nessa lista); clicar em "Cancelar envio".
- Acontece / Deveria: a atualização casa zero linhas (`status = 'pending'`), não dá erro e aparece "Envio cancelado." Além disso, o cartão pendente e a mensagem enviada ficam os dois na tela até a lista ser lida de novo. Deveria avisar "Essa mensagem já foi enviada" e atualizar sozinho.
- Causa: `src/hooks/useScheduledMessages.ts:72-79` (sem `.select()` para conferir) e `24-38` (sem tempo real nem invalidação quando chega a mensagem); `MessagePanel.tsx:204-217`.
- Correção sugerida: `.select("id")` e erro se vier vazio; invalidar `scheduled-messages` quando chegar mensagem com `scheduled_message_id`.
- Confiança: confirmado no código
- Já conhecido: não

### ATE-35 "Transferir ao detectar sentimento negativo" não faz nada
- Gravidade: CORRIGIR
- Onde: Configurações › IA, interruptor "Transferir ao detectar sentimento negativo" (efeito no atendimento)
- Passos: ligar o interruptor; o lead reclama irritado.
- Acontece / Deveria: o valor é gravado, mas a `ai-reply` não o lê; a IA continua. Deveria transferir, ou o interruptor sair da tela.
- Causa: `src/components/settings/AISettings.tsx:659-664` grava `negative_sentiment`; `supabase/functions/ai-reply/index.ts:86-90` (`TriggerRules` só tem `keywords`, `max_ai_turns`, `purchase_intent`) e `115-119`.
- Correção sugerida: decidir com o Pedro; ou implementar (classificação na própria chamada da IA) ou esconder.
- Confiança: confirmado no código
- Já conhecido: não

### ATE-36 Abordagem por template grava "Template "nome"" como se fosse a mensagem
- Gravidade: DETALHE
- Onde: `/whatsapp`, conversa aberta pela abordagem ativa na Meta ou no Zernio
- Passos: automação de abordagem com template; abrir a conversa.
- Acontece / Deveria: a bolha mostra `Template "boas_vindas" (Ana)`, e a IA lê isso como a primeira fala dela. Deveria gravar o texto do template renderizado, como o `send-template-message` faz.
- Causa: `supabase/functions/ai-outreach/index.ts:203`.
- Correção sugerida: buscar o corpo do template e renderizar com `params`.
- Confiança: confirmado no código
- Já conhecido: não

### ATE-37 Mídia e áudio recém-chegados aparecem como "não pôde ser baixado"
- Gravidade: DETALHE
- Onde: `/whatsapp`, bolha de foto, documento ou áudio recebido
- Passos: receber uma foto com a conversa aberta.
- Acontece / Deveria: por alguns segundos a bolha diz "Arquivo não pôde ser baixado do WhatsApp" (ou "Áudio indisponível" e "Sem transcrição") e só depois mostra o arquivo. Deveria dizer "Carregando arquivo…" enquanto a mensagem é recente.
- Causa: `src/components/whatsapp/MessagePanel.tsx:127-151` e `172-178` tratam `media_url` nulo como falha; o webhook grava a mensagem antes do download (`evolution-webhook/index.ts:437-471`).
- Correção sugerida: estado "carregando" quando `media_url` é nulo e a mensagem tem menos de 1 ou 2 minutos.
- Confiança: confirmado no código
- Já conhecido: não

### ATE-38 Voz: status em inglês e ações caras sem confirmação
- Gravidade: DETALHE
- Onde: `/voz`, abas Campanhas e Números
- Passos: criar campanha de ligação; ver a lista. Na aba Números, clicar na lixeira ou em "Comprar".
- Acontece / Deveria: o selo da campanha mostra `running`, `paused`, `canceled`, `completed`; o do número mostra o status cru quando não está pronto. A lixeira remove o número do agente na hora e "Comprar" compra um número no Twilio num clique. Os contadores da campanha não se atualizam sozinhos. Deveria ter rótulos em português, confirmação nas duas ações e atualização periódica.
- Causa: `src/pages/VozPage.tsx:423` (`<Badge ...>{c.status}</Badge>`), `190` (`n.status`), `199` (`number_release` sem confirmação), `155` (`numbers_buy` sem confirmação); `src/hooks/useVoz.ts:116-127` (sem tempo real nem `refetchInterval`). Também `256`: apagar o campo de duração volta a 600 na hora.
- Correção sugerida: mapa de rótulos, `AlertDialog` nas duas ações e `refetchInterval` enquanto houver campanha `running`.
- Confiança: confirmado no código
- Já conhecido: não

### ATE-39 Erro da Meta chega à tela em inglês
- Gravidade: DETALHE
- Onde: `/whatsapp`, envio na API Oficial com token vencido
- Passos: token da Meta vencido; enviar mensagem.
- Acontece / Deveria: o aviso mostra a mensagem crua da Meta ("Error validating access token: Session has expired..."). Deveria dizer "A conexão com a Meta venceu. Reconecte em Configurações › Canais."
- Causa: `supabase/functions/meta-send-message/index.ts:110-114` (fora 131047 e 131026, devolve `details ?? err?.error?.message`). O mesmo vale para a campanha (`campaign-dispatcher/index.ts:203`).
- Correção sugerida: traduzir pelo `code` (190 e 10 = token; 100 = parâmetro; 368 = bloqueio) e mandar o resto só para o log.
- Confiança: confirmado no código
- Já conhecido: não

### ATE-40 O painel de mensagens é montado duas vezes
- Gravidade: DETALHE
- Onde: `/whatsapp`
- Passos: abrir uma conversa em qualquer largura.
- Acontece / Deveria: o `MessagePanel` existe duas vezes (um escondido por CSS): duas assinaturas de tempo real, dois "marcar como lida", `data-testid` repetidos. Deveria montar só um.
- Causa: `src/components/whatsapp/Inbox.tsx:76-97` (um em `hidden md:block`, outro em `md:hidden`).
- Correção sugerida: decidir por `useMidia` qual montar.
- Confiança: confirmado no código
- Já conhecido: não

### ATE-41 Textos com travessão, inglês e grafia fora do padrão
- Gravidade: DETALHE
- Onde: `/whatsapp`, `/inbox`
- Acontece / Deveria: "Conversa de demonstração — envios são simulados…" (`MessagePanel.tsx:473`); "Respostas rápidas — Enter usa, Esc fecha" (`QuickReplyPicker.tsx:81`); "Nenhuma conversa sua no momento — o modo foco…" (`Inbox.tsx:72`); rótulo de leitura do SLA com "—" (`SlaBadge.tsx:52`); prévia vazia "—" (`ConversationList.tsx:210`). Na tela de e-mail: "Email", "Novo email", "Nenhum email ainda", "email(s) sincronizado(s)", "desconectar" em minúscula (`InboxPage.tsx:106,150,154,165,182,85`; `ComposeEmailDialog.tsx:57,68`). Deveria ser "E-mail" e frases sem travessão.
- Correção sugerida: trocar o travessão por ponto ou dois-pontos e padronizar "E-mail".
- Confiança: confirmado no código
- Já conhecido: não

### ATE-42 Detalhes menores do atendimento
- Gravidade: DETALHE
- Onde: `/whatsapp`
- Acontece / Deveria:
  - a busca de conversas diferencia acento ("Joao" não acha "João") e telefone formatado (`ConversationList.tsx:70-85`);
  - "Encerrar" não pede confirmação e, com NPS ligado, a pesquisa sai minutos depois (`MessagePanel.tsx:380-385`);
  - a pergunta e o obrigado do NPS são gravados como resposta da IA (selo "IA" e bandeira de reporte) (`nps-dispatcher/index.ts:54`);
  - `unread_count` é lido e somado na function: duas mensagens simultâneas contam 1 (`evolution-webhook/index.ts:427`, `meta-webhook` e `zernio-webhook` iguais);
  - com o filtro de número escolhido, se os chips somem (sobra uma conta) o filtro continua valendo sem como desfazer (`ConversationList.tsx:46,108`);
  - "Vincular contato" busca só nos primeiros 1.000 contatos, sem telefone e com acento, e o "Criar novo" pode duplicar contato (`LinkContactDialog.tsx`, `useContacts`);
  - a resposta da IA usa `fetch` sem tempo limite para entregar (`ai-reply/index.ts:191-210`, `237-244`, `296-311`), diferente de `_shared/canal.ts`.
- Confiança: confirmado no código
- Já conhecido: a leitura sem páginas de `useContacts` está no ESTADO ("Para a trilha Bugs", linha 71)

---

## Para testar ao vivo

1. **Painel no celular (390 px).** `/whatsapp`, com mais de 10 conversas: tocar numa conversa. Observar se o painel aparece (o código empilha lista e painel no mesmo cartão de altura fixa, sem "Voltar"; `Inbox.tsx:58-97`) e se dá para voltar à lista. Repetir em `/inbox` (mesma grade, `InboxPage.tsx:171`).
2. **Duas respostas da IA (ATE-6).** Número na API Oficial ou no Zernio, IA ligada e dentro do horário: mandar "Oi" e, em menos de 2 s, "qual o preço?". Observar se chegam duas respostas no celular do lead.
3. **Bolha de falha (ATE-7).** Desligar a instância Evolution no servidor; em `/whatsapp`, enviar "teste". Observar o aviso, a bolha (igual às outras?) e o que acontece ao enviar de novo.
4. **Documento com legenda e localização no Evolution (ATE-1).** Do celular, mandar ao número do Evolution um PDF com legenda e uma localização. Observar se aparecem em `/whatsapp` e o log da `evolution-webhook` (`ignored`).
5. **Contato `@lid` (ATE-2).** No log da `evolution-webhook`, procurar `ignored: "não é conversa individual"` em conversas que não são grupo.
6. **Conversa de e-mail do Gmail (ATE-28).** `/inbox`, "Sincronizar", clicar numa conversa. Observar se o painel mostra os e-mails e, no DevTools, se a consulta a `emails` volta 400 (`invalid input syntax for type uuid`).
7. **Reportar resposta da IA (ATE-11).** Como admin, em `/whatsapp`, passar o mouse numa resposta com selo "IA" e clicar na bandeira. Observar se abre alguma janela.
8. **Campanha agendada (ATE-3).** Criar campanha com agendamento para daqui a 5 minutos; esperar 10. Observar se o status sai de "Agendada". No editor de SQL: `select jobname, command from cron.job` e procurar `campaign`.
9. **Mensagem em conversa encerrada.** Encerrar uma conversa em `/whatsapp`; do celular do lead, escrever de novo. Observar se a conversa reabre, se a IA responde e onde ela aparece na lista.
10. **Selo SLA na conversa da IA (ATE-24).** Com SLA ligado, deixar a IA responder um lead e não abrir a conversa por 30 minutos. Observar o selo de tempo na lista.

## Dúvidas de produto

1. **Conversa encerrada que recebe mensagem:** hoje continua "Encerrada", a IA não responde e o atendente precisa clicar "Reabrir para responder". Reabrir sozinha (e com a IA, se for o caso)?
2. **Enviar áudio, foto e documento pelo inbox, e ditado:** o campo do WhatsApp só envia texto, nota e template; o ditado por voz existe só no onboarding e no assistente (por decisão de 19/11, `docs/spec-ditado-por-voz.md`). Vale levar os três ao inbox?
3. **Descadastro (opt-out):** nenhum disparo (campanha, follow-up, sequência, NPS, voz) confere se o contato pediu para não receber, e não há campo para isso no contato. Criar?
4. **Mensagem agendada quando o lead responde antes:** hoje sai mesmo assim. Cancelar sozinha?
5. **Follow-up em conversa que um humano assumiu:** hoje o robô manda follow-up também em `human_takeover`. É o desejado?
6. **Quem pode disparar campanha:** qualquer membro aprovado vê `/settings/campaigns` e o servidor deixa disparar (`campaign-dispatcher` não exige admin). Restringir a admin?
7. **E-mails da equipe:** a tela de E-mail lista os e-mails de toda a organização (`useEmails.ts:29-33`), inclusive os da caixa de outros usuários. É o desejado?
8. **Mensagem fora do horário:** quando a IA fica calada fora do horário, mandar um aviso automático ("Respondemos a partir das 9h")?
9. **Agendamento no fuso do navegador:** o campo de data e hora de mensagens e campanhas usa o fuso do computador de quem agenda, não o de Brasília. Fixar em Brasília?

acoes_com_efeito: []
