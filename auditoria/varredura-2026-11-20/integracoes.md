# Varredura 20/11/2026: Integrações e Automações

Trilha Bugs, só leitura, sobre a `main` em `ff809e5`.

**Lido (código de verdade, não só nomes):**
- Telas: Configurações › Integrações (`IntegrationsTab` inteiro: Sistemas da sua empresa, IA, ElevenLabs, Twilio, E-mail com Resend e Gmail, Cal.com, Nylas, ERP, Salesforce, Webhooks, Importar histórico, lista "Chaves cadastradas"), Configurações › Canais (`CanaisSettings`, `ChannelsSettings`, `ChannelAccountsPanel`), Agenda, E-mail (por cima), API, Formulários e `/f/:slug`, Automações (Regras e Cadências), Importação de histórico, `/conexao/zernio`, `/integracoes/conectar` (página e guarda de admin).
- Hooks: `useCaptureForms`, `useAutomations`, `useWebhooks`, `useApiKeys`, `useApiKeysRegistry`, `useOrgApiKey`, `useErpIntegration`, `useCalcom`, `useEmailConnection`, `useChannelAccounts` (desligar e religar), `useConversationImport`.
- Functions: `submit-capture-form`, `capture-form-embed`, `webhook-inbound`, `webhook-dispatcher`, `api` (`index.ts` e `rotas.ts`), `store-api-key`, `delete-api-key`, `validate-api-key`, `erp-outbound`, `erp-webhook`, `automation-dispatcher`, `crm-connect`, `crm-oauth-callback`, `integration-sandbox`, `conexao` (roteador e `desconectar`), começo de `conexao-oauth` e de `integration-studio` (sessão, org e tetos); `_shared/limite.ts`, `_shared/formRules.ts`, `_shared/google.ts` (renovação do token), `_shared/rede.ts` (começo), a migration `20261109010000_sincronizacao_sem_disparos.sql`.
- Contexto: `docs/ESTADO.md`, `auditoria/REMIX_2026-11-13.md`, `PRONTIDAO_INTEGRACOES.md`, `CLAUDE.md`.

**Ficou de fora ou só por cima:** a conversa "Conectar meu sistema" por dentro (`useJornadaConexao.ts`, 2.912 linhas, já com várias anotações no `ESTADO.md`), as telas do Studio (`StudioIntegracaoPage` e `components/integracoes/studio/**`), `_shared/receita.ts` (2.632 linhas, só o trecho de rede), `_shared/conexaoOauth.ts`, `_shared/studio.ts`, `EnvioDaEntrega*`, `VoicePicker`, `ImportSettings`, `ProviderWizard` (o assistente de canais, fora da lista), as functions de canal (`zernio-*`, `meta-*`, `evolution-*`) e os dispatchers de mensagem agendada e campanha. Nada rodou contra banco: o corpo das funções de gatilho (`enqueue_automations`, gatilhos de `deals` e de `tracking_events`) e as regras de RLS não estão no repositório, por isso alguns achados ficam "provável".

## Respostas às quatro perguntas

**1. Cartão que diz "Conectado" sem provar a credencial.** Sim, vários.
- Provam no provedor: chave da Anthropic (na hora de guardar), outro CRM por token e Salesforce (`crm-connect` lê a estrutura antes de gravar), conta do Zernio (o selo segue `needsReconnection`), sistema da empresa pela conversa (só fica `conectada` depois de conferir e ativar).
- Não provam: ElevenLabs ("Configurada" é ter a chave e a voz ligada), Twilio, Nylas e Salesforce ("Credenciais cadastradas"), Resend ("Resend com chave"), Cal.com ("Configurado" é só ter um link salvo), ERP ("Ativo" é só o interruptor, mesmo sem URL), Webhooks ("N conexões ativas" conta linhas ativas), OpenAI e Gemini.
- O "Testar" da lista "Chaves cadastradas" diz "Chave válida" e mostra o selo "Ativa" para qualquer serviço que não seja Anthropic ou ElevenLabs, só porque a chave existe (INT-8).
- Chave que vence ou é revogada depois: o Gmail continua "Gmail conectado" (a renovação que falha devolve o token velho e ninguém marca nada), o sistema da empresa continua "Conectado" (o erro vai para `ultimo_erro`, que nenhuma tela lê), o calendário mostra o erro em verde depois de "Conectado" (INT-9). O resto não muda de estado. Já conhecido em parte: `ESTADO.md`, "Esperando o Pedro decidir", item 3 (spec da Fase 1 esperando o "ok").

**2. Desconectar.**
- Sistema da empresa (pela conversa): desliga o destino, desativa o registro, sobrescreve o segredo no cofre e volta a tela para "Desconectado". Certo. A conexão feita pelo Studio não tem "Desconectar" no cartão.
- Outro CRM: apaga a conexão; o segredo sai pelo gatilho do banco (não conferido aqui).
- Chaves (ElevenLabs e lista): desligam e sobrescrevem o segredo. Certo, mas a tela fica velha em dois lugares depois do "Remover chave" do ElevenLabs (INT-19). A lista deixa remover a chave de uma conexão de sistema, que continua "Conectado" sem chave (INT-10).
- Gmail: só põe `is_active = false`. O access token e o refresh token ficam no banco, sem revogar no Google, e já iam para o navegador (INT-1).
- Canais: "Desligar" não apaga credencial (de propósito: "Religar"). Webhook do Zernio respeita a conta desligada.
- Cal.com: apaga só o link; o secret e o webhook ficam (o texto avisa).
- ERP: desligar marca como "failed" o que estava na fila, sem nova tentativa ao religar (INT-5). O token de entrada passa a dar 403.
- Automação desligada: a fila pula com "inactive". Sequência desligada: o dispatcher para.

**3. Entradas públicas.**
- Formulário (`submit-capture-form`): dado inválido volta 400 com o motivo; campo a mais no `values` é ignorado (só os campos do formulário são lidos), mas não há limite de tamanho por campo; envio repetido com o mesmo e-mail reaproveita o contato e o negócio aberto; só com telefone, duplica (INT-16, provável); origem estranha passa (CORS `*`, de propósito para o embed); muitas chamadas: 10 por minuto por IP e 300 por hora por formulário (a decisão do teto por IP está em aberto, `ESTADO.md` item 6). Falha do banco volta com a mensagem crua (INT-22). Erro de rede ou 500 ao carregar vira "este formulário não existe" (INT-20).
- `webhook-inbound`: corpo inválido 400, chave revogada 401, ação desconhecida 400, tudo no log. Repetição: com `Idempotency-Key`, a resposta original; se a primeira chamada morrer no meio, a chave fica presa em 409 para sempre (INT-12). Sem teto de chamadas e sem limite de tamanho do corpo.
- `api`: teto por chave por minuto, mas ele "falha aberto" se a RPC der erro (INT-23); data inválida vira 500 com a mensagem do banco; ids de outra organização no corpo não são conferidos (INT-13).
- `erp-webhook`: sem idempotência e sem teto (INT-14).

**4. Automações e cadências.**
- Org certa: sim. O dispatcher sempre filtra pela org do log, reivindica cada linha antes de rodar (não roda duas vezes pela corrida do cron) e confere tag, etapa, sequência e modelo na org.
- Uma vez só: não em dois casos. Formulário ligado a uma automação de "Novo contato criado" roda a mesma automação duas vezes (INT-7). O ERP de saída não reivindica a fila e pode entregar o mesmo evento duas vezes (INT-5).
- Laço: não há nenhuma guarda. "Negócio mudou de etapa → Mover negócio" de duas automações ficam movendo o negócio uma para a outra a cada minuto; "Mensagem recebida → Enviar mensagem" responde a toda mensagem, e com outro robô do outro lado vira pingue-pongue (INT-6).
- Dados de demonstração disparam "Novo contato criado", e o envio de e-mail e a sequência não pulam contato de demonstração (INT-4, provável).
- O histórico de cada automação mostra "Erro" em toda execução, inclusive nas que deram certo (INT-3).

## Achados

### INT-1 Gmail: o access token e o refresh token vão para o navegador, e desconectar não apaga nem revoga
- Gravidade: BLOQUEIA
- Onde: Configurações › Integrações › E-mail (Resend e Gmail); também Configurações › E-mail e o Inbox, que leem a mesma consulta.
- Passos: conectar a conta do Gmail; abrir Integrações com o DevTools aberto, aba Network, e olhar a resposta de `email_connections`. Depois, "Desconectar conta".
- Acontece: a resposta traz `access_token` e `refresh_token` (acesso de leitura e envio ao Gmail da pessoa), que ficam no cache do TanStack Query. "Desconectar" só grava `is_active = false`: os dois tokens continuam no banco e continuam valendo no Google.
- Deveria: o navegador recebe só `id`, `email`, `is_active` e `provider`; desconectar apaga os tokens (e, de preferência, revoga no Google).
- Causa: `src/hooks/useEmailConnection.ts:18-24` (`.from("email_connections").select("*")`) e `:62` (`update({ is_active: false })`). A migration `20261106120000_credenciais_so_no_servidor.sql` fechou por coluna só `evolution_configs`, `meta_configs` e `zernio_configs`, com o mesmo motivo ("a chave ia para o cache do app e para a aba Network em todo select(*)").
- Correção sugerida: `select("id, email, is_active, provider, token_expiry")` e a mesma revogação de coluna da migration de 06/11 para `email_connections`; no desconectar, zerar os tokens (ou function que chama o `revoke` do Google).
- Confiança: confirmado no código para o dono da conta; se um membro consegue ler a linha de outro depende da RLS (não está no repositório).
- Já conhecido: não.

### INT-2 ERP: a senha ou o token de saída e o token de entrada vão para o navegador
- Gravidade: BLOQUEIA
- Onde: Configurações › Integrações › Conectividade ERP.
- Passos: em "Enviar dados", escolher "Basic Auth" ou "Bearer Token", preencher e salvar; recarregar com a aba Network aberta.
- Acontece: `erp_integration_configs` volta inteira, com `outbound_auth_config` (usuário, senha ou token do ERP do cliente) e `inbound_token` (a chave que deixa qualquer um marcar negócio como ganho pelo `erp-webhook`). A tela ainda devolve a senha para o campo.
- Deveria: a credencial do ERP no cofre, como as outras (`store-api-key`), e a tela só sabendo se existe.
- Causa: `src/hooks/useErpIntegration.ts:85-89` (`select("*")`) e `src/components/settings/ErpSettings.tsx:63` (`setAuthConfig(config.outbound_auth_config)`); `supabase/functions/erp-outbound/index.ts:35-49` lê a senha da própria tabela.
- Correção sugerida: mover `outbound_auth_config` para o cofre (serviço `erp_outbound_*`), ler só as colunas da tela e revogar o SELECT das colunas sensíveis, como na migration de 06/11.
- Confiança: confirmado no código para o admin; para membro, depende da RLS.
- Já conhecido: não.

### INT-3 O histórico de toda automação mostra "Erro", até nas execuções que deram certo
- Gravidade: CORRIGIR
- Onde: Configurações › Automações › Regras, ícone "Histórico" de uma automação.
- Passos: criar "Novo contato criado → Criar atividade", criar um contato, esperar 1 minuto e abrir o Histórico.
- Acontece: o selo vermelho "Erro" em toda linha (sucesso, condição que não bateu e as que ainda estão na fila).
- Deveria: "Sucesso" para `ok`, "Pulada" para `ok` com `result.skipped`, "Na fila" para `queued` e `processing`, "Erro" só para `error`.
- Causa: `src/components/settings/AutomationsSettings.tsx:55-59` compara com `"success"`, mas o dispatcher grava `"ok"` ou `"error"` (`supabase/functions/automation-dispatcher/index.ts:585`, `:600` e `:645`), e o e2e confirma `status: "ok"` (`e2e/hard/automacoes.spec.ts:56`).
- Correção sugerida: mapear os quatro estados; mostrar o `result.skipped` quando houver.
- Confiança: confirmado no código.
- Já conhecido: não.

### INT-4 Dados de demonstração disparam as automações de "Novo contato criado", e e-mail e sequência não pulam contato de demonstração
- Gravidade: CORRIGIR
- Onde: Configurações › Primeiros passos (ou Ajuda) › dados de demonstração, com uma automação ativa de "Novo contato criado".
- Passos: criar "Novo contato criado → Enviar email (modelo X)" ou "→ Iniciar sequência"; carregar os dados de demonstração.
- Acontece: cada um dos contatos de demonstração entra na fila. "Enviar mensagem" e "Abordar pelo WhatsApp" pulam o contato de demonstração, mas "Enviar email" e "Iniciar sequência" mandam e-mail de verdade para endereços inventados em domínios que podem existir (`auroratech.com.br`, `bertoni.adv.br`…), pelo Resend ou Gmail da empresa. "Notificar agente" e "Criar atividade" também rodam para cada um.
- Deveria: contato de demonstração não dispara automação (como já não dispara webhook).
- Causa: `supabase/migrations/20261109010000_sincronizacao_sem_disparos.sql:76-79` (`tg_enqueue_contact_created` pula `import_id` e a sincronização, não `is_demo`; o `webhook_on_contact`, na mesma migration, pula `is_demo`); `supabase/functions/demo-data/index.ts:166-180` insere `is_demo: true` com e-mail `nome@dominio-real`; `automation-dispatcher/index.ts:185` (`actSendEmail` sem checar `is_demo`) e `sequence-dispatcher/index.ts` (lê `merged_into_id`, não `is_demo`).
- Correção sugerida: `if coalesce(new.is_demo, false) then return new; end if;` no gatilho; e checar `is_demo` em `actSendEmail` e no `sequence-dispatcher`.
- Confiança: provável. Falta o corpo de `enqueue_automations` no banco, que pode já filtrar.
- Já conhecido: não.

### INT-5 ERP de saída: o mesmo evento pode sair duas vezes, e evento que falhou uma vez nunca é reenviado
- Gravidade: CORRIGIR
- Onde: Configurações › Integrações › Conectividade ERP (fila de saída, cron de 1 minuto).
- Passos: ERP lento (mais de 10 s por chamada) e alguns negócios ganhos de uma vez; ou o ERP fora do ar por um minuto.
- Acontece: o cron lê até 50 linhas `pending` e só marca o desfecho depois de entregar, sem reivindicar antes. Um lote que passa de 1 minuto (50 × 10 s de timeout) se sobrepõe ao próximo cron, que pega as mesmas linhas e entrega de novo: pedido duplicado no ERP. E qualquer falha (timeout, 5xx) vira `failed` para sempre, sem nova tentativa e sem "Reenviar" na tela.
- Deveria: reivindicar (`pending → sending`) como o `webhook-dispatcher` faz, e tentar de novo com espera, como os webhooks.
- Causa: `supabase/functions/erp-outbound/index.ts:121-127` (select sem reserva) e `:158-160` (desfecho único, sem `attempts`).
- Correção sugerida: update condicional `status = 'sending'` por linha antes do `deliver`, e a mesma régua de tentativas do `webhook-dispatcher`.
- Confiança: confirmado no código (a sobreposição depende do ERP ser lento).
- Já conhecido: não.

### INT-6 Automação sem guarda contra laço
- Gravidade: CORRIGIR
- Onde: Configurações › Automações › Nova automação.
- Passos (a): automação A "Negócio mudou de etapa → Mover negócio para Proposta"; automação B "Negócio mudou de etapa → Mover negócio para Qualificado"; mover um negócio. Passos (b): "Mensagem de WhatsApp recebida → Enviar mensagem pelo WhatsApp: Oi, já te respondo" e falar com o número a partir de outro número com resposta automática.
- Acontece: (a) cada movimento enfileira as duas de novo, e o negócio fica pulando entre as duas etapas a cada minuto, com histórico e webhooks de `deal.stage_changed` a cada volta. (b) a mensagem sai a cada mensagem recebida; a única trava é "o mesmo texto ainda pendente na fila", que some assim que a mensagem sai.
- Deveria: a ação de uma automação não reabrir a mesma cadeia (marcar a origem "automação" e não reenfileirar, ou limite de execuções por entidade e automação), e "Enviar mensagem" com "uma vez por contato" ou intervalo mínimo.
- Causa: `supabase/functions/automation-dispatcher/index.ts:220-232` (`actMoveDeal` chama `mover_negocio`, que dispara o gatilho de etapa) e `:362-366` (a única idempotência do envio); `processLog` (`:567-656`) não olha profundidade nem origem.
- Correção sugerida: o gatilho de `deals` não enfileira quando o movimento veio com `p_origem = 'automacao'`; no dispatcher, pular a ação se a mesma automação já rodou para a mesma entidade nos últimos N minutos.
- Confiança: confirmado no dispatcher; o gatilho de `deals` não está no repositório (se ele só enfileira na troca real de etapa, o caso de uma automação só para sozinho, e o de duas não).
- Já conhecido: não.

### INT-7 Formulário ligado a automação de "Novo contato criado" roda a automação duas vezes; o seletor aceita automação de qualquer gatilho
- Gravidade: CORRIGIR
- Onde: Configurações › Formulários › Novo formulário › "Automação ao capturar".
- Passos: criar "Novo contato criado → Enviar email de boas-vindas"; escolher essa automação no formulário; enviar o formulário com um e-mail novo.
- Acontece: o gatilho do banco enfileira a automação pelo contato criado, e a function enfileira de novo pelo vínculo do formulário: dois e-mails. Se a automação escolhida for de "Negócio mudou de etapa", o dispatcher lê `trigger_data.id` como o id do negócio, mas ali é o id do contato, e "Mover negócio" falha.
- Deveria: o seletor listar só automações ativas de "Formulário submetido", e a function não enfileirar quando o gatilho da automação não for esse.
- Causa: `src/components/settings/CaptureFormsSettings.tsx` (seletor `(automations ?? []).map`, sem filtro); `supabase/functions/submit-capture-form/index.ts:210-224`; `automation-dispatcher/index.ts:96-101` (`deal_stage_changed` usa `data.id`).
- Correção sugerida: filtrar o seletor por `trigger.type === "form_submitted"` e checar o gatilho na function antes de inserir o log.
- Confiança: confirmado no código (o contato criado enfileira "contact_created" pelo gatilho da migration de 09/11).
- Já conhecido: não.

### INT-8 "Testar" diz "Chave válida" para qualquer serviço, e o nome digitado com outra grafia fica guardado sem uso
- Gravidade: CORRIGIR
- Onde: Configurações › Integrações › "Nova chave" (topo) e "Chaves cadastradas" (fim) › "Testar".
- Passos: "Nova chave", digitar o serviço "Resend" (ou "ElevenLabs", "OpenAI") e uma chave qualquer; salvar; "Testar".
- Acontece: toast "Chave válida" e selo verde "Ativa". Fora Anthropic e `elevenlabs` (minúsculo), o teste só confere que a chave existe. E o serviço é texto livre: "Resend" fica guardado assim, mas o sistema lê `resend`; o cartão continua "Não configurado", a lista mostra a chave como válida, e nada usa a chave.
- Deveria: "Testar" só onde há teste de verdade (e "Não dá para testar este serviço aqui" no resto); o serviço escolhido numa lista, ou normalizado para minúsculas.
- Causa: `supabase/functions/validate-api-key/index.ts:88-93` ("presence of a non-empty key counts as 'valid'"); `src/components/settings/ApiKeysList.tsx:61-64`; `src/components/settings/ApiKeyDialog.tsx` (campo livre); `supabase/functions/store-api-key/nucleo.ts:118` (só a Anthropic e a conexão são normalizadas).
- Correção sugerida: devolver `{ status: "sem_teste" }` para os serviços sem teste e mostrar "Não testável"; `servico.trim().toLowerCase()` em todo serviço do catálogo.
- Confiança: confirmado no código.
- Já conhecido: em parte (`ESTADO.md`, "Esperando o Pedro decidir", item 3: "18 não validam").

### INT-9 "Conectado" continua depois que a credencial vence ou é revogada
- Gravidade: CORRIGIR
- Onde: Integrações › Sistemas da sua empresa; Integrações › E-mail ("Gmail conectado"); Configurações › Agenda › Meu calendário.
- Passos: conectar o sistema (ou o Gmail, ou o calendário) e depois revogar a chave ou o acesso no próprio sistema.
- Acontece: sistema: a sincronização grava o motivo em `ultimo_erro`, o `status` segue `conectada`, e nenhuma tela lê `ultimo_erro`. Gmail: a renovação que falha devolve o token vencido sem marcar nada, e o cartão segue "Gmail conectado". Calendário: aparece "✓ Conectado · <erro>", em verde.
- Deveria: "Com problema" com o motivo e o caminho para trocar a chave.
- Causa: `supabase/functions/_shared/conexao/sincronizar.ts:203` (grava só `ultimo_erro`); `src/lib/ferramentaExterna.ts:80-94` (`LinhaFerramenta` nem traz `ultimo_erro`) e `src/components/settings/IntegrationsTab.tsx:43-47`; `supabase/functions/_shared/google.ts:126` (`if (!resp.ok) return conn.access_token;`); `src/components/settings/AgendaSettings.tsx:86-88`.
- Correção sugerida: ler `ultimo_erro` e mostrar "Com problema"; no Gmail, gravar o erro da renovação e mostrar; no calendário, tom de atenção quando houver `last_error`.
- Confiança: confirmado no código.
- Já conhecido: em parte (`ESTADO.md`, "Esperando o Pedro decidir", item 3.3).

### INT-10 A chave de uma conexão de sistema aparece em "Chaves cadastradas" e pode ser removida sem desconectar
- Gravidade: CORRIGIR
- Onde: Configurações › Integrações › Chaves cadastradas.
- Passos: conectar o Bling (ou outro) pela conversa; descer até a lista.
- Acontece: aparece uma linha `conexao_1a2b3c4d`, com "Alterar", "Testar" (diz "Chave válida") e "Remover". "Remover" apaga a chave do cofre, mas a conexão continua "Conectado" em Sistemas da sua empresa, e as vendas e a sincronização passam a falhar sem aviso (INT-9). Os segredos das receitas (`receita: ...`) também aparecem com o nome técnico.
- Deveria: a lista esconder `conexao_*` (a troca e o desconectar ficam na conversa), ou o "Remover" dela chamar o desconectar da conexão.
- Causa: `src/hooks/useApiKeysRegistry.ts:23-32` (sem filtro); `src/components/settings/ApiKeysList.tsx:82-130`.
- Correção sugerida: filtrar `service_name` que começa com `conexao_` e mostrar um rótulo legível para os demais (`twilio_account_sid` → "Twilio: Account SID").
- Confiança: confirmado no código.
- Já conhecido: não.

### INT-11 Webhook de saída e ERP sem a guarda de rede das receitas
- Gravidade: CORRIGIR
- Onde: Integrações › Webhooks › Novo destino (formato FlowCRM ou Painel Preditivo) e Integrações › ERP › URL de destino; botão "Testar".
- Passos: cadastrar como destino `http://169.254.169.254/latest/meta-data/` (ou `http://127.0.0.1:...`, ou um https que redireciona para um IP interno) e clicar em "Testar".
- Acontece: o `fetch` sai sem conferir o endereço, aceita `http`, segue redirecionamento, e os primeiros 500 caracteres da resposta voltam para a tela e para `last_response`. As receitas, a conexão e o Evolution já passam pela `_shared/rede.ts` (só https, nunca rede interna, redirect manual).
- Deveria: a mesma regra de rede em todo endereço que vem de fora.
- Causa: `supabase/functions/webhook-dispatcher/index.ts:264-269` (`fetch(destino.url, ...)` sem `redirect: "manual"` nem checagem); `supabase/functions/erp-outbound/index.ts:73`; `src/hooks/useWebhooks.ts:201` aceita `http://`.
- Correção sugerida: passar por `enderecoBloqueado` e pelo resolvedor de DNS de `_shared/rede.ts`, com `redirect: "manual"`, nos dois `fetch`.
- Confiança: confirmado no código (só admin cadastra destino).
- Já conhecido: não.

### INT-12 Webhook de entrada: a Idempotency-Key fica presa em 409 quando a primeira chamada morre no meio
- Gravidade: CORRIGIR
- Onde: `POST /functions/v1/webhook-inbound` com `Idempotency-Key`.
- Passos: a primeira chamada reserva a chave (`processing`) e a function cai ou estoura o tempo antes de gravar o desfecho; a solução do outro lado reenvia com a mesma chave.
- Acontece: toda repetição recebe 409 "ainda está sendo processada", para sempre: nada expira o `processing`. Se o índice único também cobrir as linhas `failed` (não está no repositório), uma chamada que falhou (422, etapa inexistente) também nunca mais é aceita com a mesma chave, e a mensagem diz "sendo processada". Não há teto de chamadas nem limite de tamanho do corpo.
- Deveria: `processing` com mais de 2 minutos volta a valer (como o `sending` do dispatcher), e a falha libera a chave.
- Causa: `supabase/functions/webhook-inbound/index.ts:530-554`.
- Correção sugerida: na colisão, se a linha anterior está `processing` há mais de 2 min ou `failed`, reaproveitar a reserva e processar de novo.
- Confiança: confirmado para o `processing` preso; provável para o `failed` (depende do índice).
- Já conhecido: não.

### INT-13 IDs de outra organização aceitos sem conferir (API e importação de CRM)
- Gravidade: CORRIGIR
- Onde: `POST /api/deals`, `PATCH /api/deals/:id`, `POST /api/contacts`, `POST /api/activities`; action `sync` da `crm-connect`.
- Passos: com uma chave de API da org A, criar negócio com `contact_id` (ou `company_id`) de um registro da org B; ou chamar `crm-connect` `sync` com `import_id` de uma importação da org B.
- Acontece: o negócio da org A nasce ligado a contato e empresa da org B (a function lê até o `company_id` do contato de B sem filtro de org); a atividade grava `contact_id` e `deal_id` de B; o `sync` atualiza `stats`, `status` e o relatório da importação de B e grava contatos de A com o `import_id` de B. Exige conhecer um UUID da outra org.
- Deveria: todo id vindo do corpo conferido contra a org da chave ou da sessão.
- Causa: `supabase/functions/api/rotas.ts:225-245` (`contatoId` do corpo e leitura de `contacts` sem `org_id`), `:152`, `:292`, `:430-440`; `supabase/functions/crm-connect/index.ts:177` e `:221`.
- Correção sugerida: `.eq("org_id", chave.orgId)` antes de usar cada id; no `sync`, ler o `import_id` com `org_id` e `connection_id`.
- Confiança: confirmado no código (a gravidade real depende de haver mais de uma org no mesmo projeto).
- Já conhecido: não (o item 10 do `ESTADO.md` é sobre colunas da conexão pela API REST, outro caso).

### INT-14 ERP de entrada sem idempotência, e e-mail sensível a maiúsculas
- Gravidade: CORRIGIR
- Onde: `POST /functions/v1/erp-webhook`.
- Passos: o ERP reenvia `pedido_faturado` (retry comum) para um cliente com dois negócios abertos; ou manda `nova_oportunidade` duas vezes; ou manda `cliente_email` com letra maiúscula.
- Acontece: o segundo `pedido_faturado` marca como ganho o outro negócio aberto; `nova_oportunidade` cria dois negócios; "Joao@Email.com" dá "Contato não encontrado" para um contato gravado em minúsculas. Sem teto de chamadas.
- Deveria: chave de idempotência (`pedido_id`) e busca por e-mail sem diferença de caixa, como no `webhook-inbound`.
- Causa: `supabase/functions/erp-webhook/index.ts:21-31` (`.eq("email", email)`) e `:85-103`, `:150-171`.
- Correção sugerida: guardar `pedido_id` e recusar a repetição; `ilike` com o e-mail escapado.
- Confiança: confirmado no código.
- Já conhecido: não.

### INT-15 Canais do Zernio: YouTube e Threads nunca ficam "Conectado"
- Gravidade: CORRIGIR
- Onde: Configurações › Canais › aba "Canais do Zernio".
- Passos: com o Zernio, clicar "Conectar" em YouTube ou Threads e concluir o login.
- Acontece: o cartão continua com "Conectar", porque a regra do selo só conta plataformas de atendimento, e essas duas não estão nela. A pessoa conecta de novo, sem fim; e elas nem entregam mensagem no inbox.
- Deveria: a lista da aba usar só as plataformas de atendimento.
- Causa: `src/components/settings/ChannelsSettings.tsx:22-24` (`"youtube"`, `"threads"`) contra `src/lib/conexaoZernio.ts:100-112` (`PLATAFORMAS_DE_ATENDIMENTO` sem as duas).
- Correção sugerida: montar `ZERNIO_CHANNELS` a partir de `PLATAFORMAS_DE_ATENDIMENTO`.
- Confiança: confirmado no código.
- Já conhecido: não.

### INT-16 Formulário público: envio repetido só com telefone duplica contato e negócio
- Gravidade: CORRIGIR
- Onde: `/f/:slug` de um formulário com Nome e Telefone (sem e-mail).
- Passos: enviar o formulário; voltar e enviar de novo com o mesmo telefone.
- Acontece: o reaproveitamento só existe para e-mail (o índice único do e-mail devolve 23505). Com telefone, cada envio cria um contato novo e um negócio novo, contra a "regra da casa" escrita na própria function.
- Deveria: procurar o contato pelo telefone antes de criar, como o `webhook-inbound` faz (`acharContato`).
- Causa: `supabase/functions/submit-capture-form/index.ts:139-161`.
- Correção sugerida: antes do insert, buscar por e-mail (`ilike`) e por telefone normalizado; achou, completa e reaproveita.
- Confiança: provável (falta saber se há índice único de telefone em `contacts`).
- Já conhecido: não.

### INT-17 Kit inicial: a automação de boas-vindas do formulário não dispara, e pula o lead que vem de campanha
- Gravidade: CORRIGIR
- Onde: Configurações › Primeiros passos › kit inicial; depois Configurações › Automações.
- Passos: gerar o kit; enviar um formulário (com e sem `?utm_source=instagram`).
- Acontece: o kit cria "boas-vindas ao lead do formulário" com gatilho `form_submitted` e condição `source = capture_form`. No código, `form_submitted` só entra na fila quando a automação está escolhida no próprio formulário, e o kit não liga a automação a nenhum formulário. E com UTM a origem vira `instagram`, então a condição falha e a execução é pulada.
- Deveria: o kit ligar a automação aos formulários (ou um gatilho geral de envio de formulário) e não condicionar pela origem.
- Causa: `supabase/functions/generate-starter-kit/index.ts:64` (pede a condição `source = capture_form`); `supabase/functions/submit-capture-form/index.ts:210-224` (único lugar que enfileira para formulário); `_shared/formRules.ts` `origemDoTracking` (UTM vence o padrão).
- Correção sugerida: tirar a condição de origem do kit e enfileirar `form_submitted` para toda automação ativa desse gatilho na org, no envio.
- Confiança: provável (pode haver um gatilho em `tracking_events` no banco).
- Já conhecido: não.

### INT-18 Ações que quebram a integração na hora, sem confirmação
- Gravidade: CORRIGIR
- Onde: Configurações › API › "Revogar"; Integrações › Webhooks › destino › "Trocar" (secret); Integrações › ERP › "Regenerar" (token); Configurações › Agenda › "Desconectar"; Automações › Cadências › Follow-up › lixeira "Remover etapa".
- Passos: um clique em qualquer um.
- Acontece: a chave de API é revogada sem volta, o secret e o token mudam (o outro lado passa a ser recusado), o calendário sai e a etapa some, sem pergunta. As outras saídas da área já usam `DesconectarIntegracao` com a consequência escrita.
- Deveria: a mesma confirmação, dizendo o que para de funcionar.
- Causa: `src/components/settings/ApiSettings.tsx:79`; `src/components/settings/WebhooksSettings.tsx:524-535`; `src/components/settings/ErpSettings.tsx:291-305`; `src/components/settings/AgendaSettings.tsx:92`; `src/components/settings/FollowupSettings.tsx:110-117` e `:148`.
- Correção sugerida: envolver os cinco em `DesconectarIntegracao` (ou `AlertDialog`) com o texto da consequência.
- Confiança: confirmado no código.
- Já conhecido: não.

### INT-19 Remover a chave do ElevenLabs deixa a tela desatualizada, e o botão some com a voz desligada
- Gravidade: DETALHE
- Onde: Integrações › ElevenLabs › "Remover chave".
- Passos: com a chave salva e a voz ligada, "Remover chave"; olhar o rótulo do campo e a lista "Chaves cadastradas".
- Acontece: o status do cartão muda, mas o campo segue "(cadastrada)" e a lista do fim ainda mostra `elevenlabs` até recarregar. Com a chave salva e a voz desligada ("Chave salva, voz desativada"), o "Remover chave" nem aparece.
- Deveria: invalidar as três consultas, como a lista faz; o botão aparece sempre que houver chave.
- Causa: `src/components/settings/IntegrationsTab.tsx:279-289` (só `["org-api-key"]`) e `:362` (`voz.status === "ok"`); compare com `useInvalidateApiKeysRegistry`.
- Correção sugerida: usar `useInvalidateApiKeysRegistry()` e mostrar o botão com `temChaveVoz`.
- Confiança: confirmado no código.
- Já conhecido: não.

### INT-20 Página pública do formulário: falha de rede ou do servidor vira "este formulário não existe"
- Gravidade: DETALHE
- Onde: `/f/:slug`.
- Passos: abrir o link com a internet instável, ou com o teto de pedidos estourado (429) ou com o banco fora (500).
- Acontece: "Formulário indisponível. Este formulário não existe ou não está mais ativo. Confira o link com quem o compartilhou."
- Deveria: separar 404 (não existe) de falha passageira ("Não deu para abrir o formulário agora. Tente de novo.") com botão.
- Causa: `src/pages/PublicFormPage.tsx:85-88` (qualquer `error` vira `not_found`).
- Correção sugerida: olhar o status do erro (`FunctionsHttpError` 404) antes de decidir.
- Confiança: confirmado no código.
- Já conhecido: não.

### INT-21 Slug comprido quebra o embed; slug repetido em outra org devolve erro cru
- Gravidade: DETALHE
- Onde: Configurações › Formulários › Novo formulário (Slug) e "Código de embed".
- Passos: nome do formulário com mais de 80 letras; copiar o script de embed e colar num site.
- Acontece: o `/f/<slug>` funciona, mas o script responde 400 "parâmetro form inválido" (o embed aceita até 80 caracteres e o slug não tem limite). A conferência de slug repetido é por org, mas a página pública busca o slug em todas; se o banco tiver `slug UNIQUE` (o guia de criação diz que sim), a gravação devolve o erro do Postgres em inglês.
- Deveria: limitar o slug a 80 e conferir a repetição no projeto todo, com mensagem em português.
- Causa: `src/hooks/useCaptureForms.ts:29-37` e `:131-140`; `supabase/functions/capture-form-embed/index.ts:35`; `supabase/functions/submit-capture-form/index.ts:60-64`.
- Correção sugerida: `slugify(...).slice(0, 80)`; conferir sem `org_id` e traduzir o 23505.
- Confiança: confirmado o limite de 80; provável o erro cru (depende do índice).
- Já conhecido: não.

### INT-22 Entradas públicas devolvem a mensagem crua do banco, e dado inválido vira 500
- Gravidade: DETALHE
- Onde: `submit-capture-form`, `webhook-inbound`, `api`, `erp-webhook`.
- Passos: `due_date: "amanhã"` na API ou no webhook de entrada; `valor: "abc"` em `nova_oportunidade`; `values: "texto"` num formulário com campo oculto.
- Acontece: 500 com o texto do Postgres ou do JavaScript em inglês (`invalid input syntax for type timestamp`, `Cannot create property ... on string`), inclusive no formulário público, onde o visitante lê.
- Deveria: 422 com o campo e o formato esperado; 500 só com mensagem genérica.
- Causa: `supabase/functions/submit-capture-form/index.ts:65`, `:162`, `:195`, `:231`; `supabase/functions/webhook-inbound/index.ts:352` (`due_date` sem conferir); `supabase/functions/api/rotas.ts` (`close_date`, `due_date`); `supabase/functions/erp-webhook/index.ts:150-171`.
- Correção sugerida: validar data e número antes de gravar; no formulário, devolver "Não deu para enviar agora" e registrar o código no log.
- Confiança: confirmado no código.
- Já conhecido: não.

### INT-23 API: busca com vírgula quebra, e o teto por minuto falha aberto
- Gravidade: DETALHE
- Onde: `GET /api/contacts?q=`, `GET /api/products?q=`; todas as rotas (teto).
- Passos: `q=Silva, João`; ou a RPC `consumir_cota_api` dar erro.
- Acontece: o texto entra cru no filtro `or(...)` do PostgREST: a vírgula vira separador e a chamada volta 500 com o erro do PostgREST. Se a RPC do teto falhar, `data` vem nulo e a chamada passa sem teto.
- Deveria: escapar o texto (aspas no `or`) e fechar o teto no erro, como o `_shared/limite.ts` faz ("Fechado: se o banco não responder, nada sai").
- Causa: `supabase/functions/api/rotas.ts:115` e `:451`; `supabase/functions/api/index.ts:43-44`.
- Correção sugerida: `ilike.%"${q.replace(/"/g, '\\"')}"%` (ou duas consultas); `if (error) throw new ErroApi(503, ...)`.
- Confiança: confirmado no código.
- Já conhecido: não.

### INT-24 Construtor de automação: salva ação incompleta e pede o id da etapa
- Gravidade: DETALHE
- Onde: Configurações › Automações › Nova automação.
- Passos: adicionar "Enviar email" sem escolher o modelo (ou "Mover negócio" sem etapa) e salvar; adicionar a condição "Etapa (id)".
- Acontece: salva, e cada execução falha com "template_id ausente"; a condição de etapa pede um UUID digitado; o interruptor "Ativa" da lista não avisa quando a gravação falha.
- Deveria: exigir o parâmetro de cada ação; condição de etapa com a lista das etapas (com o nome do funil); toast de erro no interruptor.
- Causa: `src/components/automations/AutomationBuilderDialog.tsx:174-183` (só confere nome e ações), `:206` (`"Etapa (id)"`); `src/components/settings/AutomationsSettings.tsx:146-150` (`toggle.mutate` sem `onError`).
- Correção sugerida: validar `action.params[meta.param]` (menos `ai_outreach`, opcional) antes de salvar; seletor de etapas na condição.
- Confiança: confirmado no código.
- Já conhecido: não.

### INT-25 Excluir sequência fica invisível no celular e no teclado
- Gravidade: DETALHE
- Onde: Configurações › Automações › Cadências › Sequências de e-mail.
- Passos: abrir a tela no celular (390 px) ou navegar com Tab.
- Acontece: a lixeira tem `opacity-0` e só aparece com o mouse em cima.
- Deveria: visível sempre (ou também em `focus-visible` e em tela de toque).
- Causa: `src/components/settings/SequencesSettings.tsx:109`.
- Correção sugerida: tirar o `opacity-0` ou somar `focus-visible:opacity-100` e `max-sm:opacity-100`.
- Confiança: confirmado no código.
- Já conhecido: não.

### INT-26 Textos com travessão, inglês e jargão
- Gravidade: DETALHE
- Onde: Integrações ("Agendamento — Cal.com", "Importar histórico — outras ferramentas", "URI de redirecionamento — cole…", consequências do Gmail e do Cal.com); Importar histórico ("…no inbox — sem acionar IA…"); `/conexao/zernio` ("conectado — usuário", "…o Flow CRM — o canal…"); Automações ("Sem condições — roda sempre…"); ERP ("Atualize o ERP — o anterior…", "Deal ganho", "Bearer Token", "Basic Auth", "API Key (header)", toast com 🎉); Canais › Distribuição ("Round-robin", "Timeout (min)", "Máx/agente"); Cal.com ("Settings → Developer → Webhooks → New", "Secret"); Formulários ("Slug (URL pública)", "embed"); "Chaves cadastradas" com o nome técnico do serviço (`twilio_account_sid`); escopos da API crus (`contacts:read`).
- Passos: abrir cada tela.
- Acontece / Deveria: frases sem travessão, sem inglês nem jargão (regra do `CLAUDE.md`).
- Causa: `IntegrationsTab.tsx:438` e `:546`; `GmailSetup.tsx:112` e `:161`; `CalcomSettings.tsx:117` e `:184`; `ImportHistorySettings.tsx:31`; `ConexaoZernioPage.tsx:56` e `:61`; `AutomationBuilderDialog.tsx:253`; `ErpSettings.tsx:26-29`, `:96`, `:298`; `useErpIntegration.ts:12-13`; `ChannelsSettings.tsx:28`, `:246-247`; `ApiSettings.tsx:76`.
- Correção sugerida: trocar por ":" ou ponto; "Rodízio", "Tempo sem resposta (min)", "Negócio ganho", "Chave secreta".
- Confiança: confirmado no código.
- Já conhecido: não.

### INT-27 Miúdos de erro e estado
- Gravidade: DETALHE
- Onde: vários.
- Acontece:
  - Gmail, "Copiar" do endereço de volta: `navigator.clipboard.writeText` sem `try`, promessa rejeitada sem aviso quando o navegador nega (`GmailSetup.tsx:61-64`); os outros "Copiar" da área têm o `catch`.
  - "Nova chave": a chave digitada é apagada antes de mostrar o erro, e a pessoa precisa colar de novo depois de uma recusa da Anthropic (`ApiKeyDialog.tsx:47-55`).
  - Canais › Distribuição › "Adicionar": fecha o formulário mesmo quando a gravação falhou (`ChannelsSettings.tsx:358-365`; `persist` engole o erro), e "Máx/agente" aceita 0 ou negativo.
  - "Testar" do ElevenLabs: 429 ou 5xx do provedor vira "Chave inválida" (`validate-api-key/index.ts:74-79`, só `resp.ok`).
  - Cal.com: "Remover integração" aparece assim que se digita um link ainda não salvo (`CalcomSettings.tsx:181`, olha o `form`, não o salvo).
  - Webhooks › "Criar chave" com o nome vazio fica habilitado (`WebhooksSettings.tsx:585-597`).
- Deveria: o tratamento que as outras telas da área já têm.
- Causa: os arquivos e linhas acima.
- Correção sugerida: uma PR pequena com os seis.
- Confiança: confirmado no código.
- Já conhecido: não.

## Para testar ao vivo

1. **INT-3.** `/settings/automations?secao=regras`: criar "Novo contato criado → Criar atividade (título Teste)"; criar um contato em Contatos; esperar 1 a 2 minutos; abrir o ícone de relógio da automação. Observar: o selo "Erro" numa execução que criou a tarefa (conferir em Tarefas).
2. **INT-7.** Com a automação do item 1, em `/settings/capture` ligar "Automação ao capturar" a ela; enviar o formulário por `/f/<slug>` com um e-mail novo; esperar 2 minutos. Observar: duas tarefas "Teste" no mesmo contato e duas linhas no histórico.
3. **INT-6 (a).** Criar duas automações "Negócio mudou de etapa → Mover negócio" para etapas diferentes (A e B); mover um negócio de teste; olhar o histórico do negócio por 3 a 4 minutos. Observar: o negócio alternando entre A e B a cada minuto. Desligar as duas no fim.
4. **INT-4.** Com uma automação "Novo contato criado → Notificar agente", carregar os dados de demonstração (Primeiros passos). Observar: uma notificação por contato de demonstração no sino. Não testar com "Enviar email": mandaria e-mail de verdade.
5. **INT-1 e INT-2.** Integrações com o DevTools, aba Network: abrir o cartão de E-mail e o do ERP. Observar: `access_token` e `refresh_token` na resposta de `email_connections`; `outbound_auth_config` e `inbound_token` na de `erp_integration_configs`. Repetir logado como membro (não admin), pedindo `email_connections` e `erp_integration_configs` no console com o cliente do app, para saber se a RLS deixa ler a linha de outra pessoa.
6. **INT-15.** `/settings/canais` › "Canais do Zernio", com o Zernio configurado: conectar o YouTube. Observar: o cartão continua "Conectar".
7. **INT-8.** Integrações › "Nova chave": serviço `Resend` (com R maiúsculo) e uma chave falsa; salvar; "Testar" na lista. Observar: "Chave válida" e o cartão de E-mail ainda "Não configurado". Remover a chave no fim.
8. **INT-10.** Numa cópia com um sistema conectado pela conversa: Integrações › fim da página. Observar: a linha `conexao_xxxxxxxx` em "Chaves cadastradas". Não clicar em "Remover".
9. **INT-16.** Formulário com Nome e Telefone (sem e-mail): enviar duas vezes com o mesmo telefone. Observar: dois contatos e dois negócios em Contatos e Negócios.
10. **INT-20.** Abrir `/f/<slug>` válido com a rede em "Offline" no DevTools. Observar: "Formulário indisponível… não existe".
11. **INT-21.** Criar formulário com nome de 90 letras; copiar o script de embed e abrir a URL do `src` do script numa aba. Observar: `console.error("[FlowCRM] parâmetro form inválido")`.
12. **INT-9.** Em Configurações › Agenda, com um calendário conectado que tenha `last_error`: observar o erro em verde depois de "Conectado".
13. **Permissão das automações (Dúvida 1).** Logado como membro: `/settings/automations`. Observar: se aparece "Nova automação" e se salvar funciona (a tela não esconde; a RLS decide).
14. **Formulário de captura sem gatilho geral (INT-17).** Criar automação "Formulário submetido → Criar atividade" sem ligar a nenhum formulário; enviar um formulário. Observar: se nada roda (confirma que não há gatilho no banco).
15. **Teto do formulário.** No `/f/<slug>`, enviar 11 vezes em menos de 1 minuto (pode usar o botão com o formulário preenchido). Observar: a partir do 11º, "Recebemos muitos envios agora. Tente de novo em um minuto."

## Dúvidas de produto

1. **Quem cria automação.** A aba Automações aparece para membro, sem nenhuma checagem de admin na tela (`SettingsPage.tsx:310`), e uma automação manda WhatsApp e e-mail para todo contato novo. Só admin, ou todos?
2. **Desconectar o Gmail** apaga e revoga o token, ou só pausa (como hoje, para "reconectar é um clique")? A recomendação é apagar (INT-1).
3. **Conexão feita pelo Studio** aparece "Conectado" em Sistemas da sua empresa, mas não tem "Desconectar" ali (é pela aba Webhooks). Dá o botão também?
4. **"Mensagem de WhatsApp recebida"** como gatilho de envio: limitar a uma vez por contato por dia, ou deixar livre com aviso no construtor?
5. **Teto do formulário público** (já em `ESTADO.md`, "Esperando o Pedro decidir", item 6): o teto de 300 por hora por formulário deixa um script com muitos IPs travar o formulário por uma hora.
6. **Validação de cada cartão** (já em `ESTADO.md`, item 3): enquanto a Fase 1 não entra, trocar "Configurado" e "Ativo" por "Chave salva, não testada" nos cartões que não provam nada?

acoes_com_efeito: []
