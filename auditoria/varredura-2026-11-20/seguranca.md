# Varredura de 20/11/2026: segurança e contrato com o banco

**Área:** segurança de ponta a ponta e o contrato entre o código e o banco do Lovable Cloud. Trilha Bugs. Repositório em `ff809e5`. Só leitura.

**O que foi lido:**
- `docs/ESTADO.md`, `auditoria/REMIX_2026-11-13.md`, `auditoria/INTEGRACOES_CANAIS_2026-11-06.md`, `DIVIDA_TECNICA.md` e `CLAUDE.md`, para separar o que já é conhecido.
- As 70 edge functions (`supabase/functions/*/index.ts` e os módulos delas) e o `_shared` de segurança: `seguranca.ts`, `usuario.ts`, `rede.ts`, `limite.ts`, `origem.ts`, `google.ts`, `nylas.ts`, `voz.ts`, `email.ts`, `audio.ts`, `importar.ts`, `conexaoOauth.ts` e as ferramentas do assistente.
- As 12 migrations do repositório.
- No front: `App.tsx`, `ProtectedRoute`, `SoAdmin`, `AuthContext`, os hooks que gravam (mapeados por script: 70 tabelas e 16 RPCs), as 7 assinaturas de tempo real, os caminhos de arquivo e os 5 clientes sem tipo.
- O e2e `e2e/hard/ctx.ts` e `email.spec.ts`, para ver o que um login comum consegue fazer pelo REST.
- Rodado: `npx tsc -p tsconfig.app.json --noEmit` (verde). Mais dois scripts só de leitura: as colunas de todo `select` literal das functions contra o `types.ts` (nenhuma coluna faltando) e o mapa das gravações do front.

**O que ficou de fora:**
- O banco real: as regras de acesso (RLS), os grants e o corpo das funções do banco não estão no repositório. Tudo o que depende deles está no Anexo B e na consulta única do fim.
- A versão publicada de cada function, que só o Lovable mostra.
- Não rodei e2e nem abri o app.
- As colunas de `update` e `insert` das functions (sem tipo) foram conferidas por amostra, não uma a uma.

Contagem: 4 BLOQUEIA, 6 CORRIGIR, 6 DETALHE. Dos 4 que bloqueiam, 2 estão confirmados no código e 2 dependem do banco (a consulta prova).

---

### SEG-1 A sandbox de testes no ar recebe segredos do cofre, e um membro troca o endereço da voz da empresa
- Gravidade: BLOQUEIA
- Onde: as functions `voice` (tela Voz), `calendar` (Configurações › Agenda), as receitas do `webhook-dispatcher` e a `integration-sandbox`.
- Passos: um membro, não admin, chama pelo console `supabase.functions.invoke("voice", { body: { action: "status", api_base: "<SUPABASE_URL>/functions/v1/integration-sandbox/<qualquer coisa>" } })`.
- Acontece:
  - A `voice` grava `voice_agents.api_base` com esse endereço antes de conferir se é admin. A checagem de admin vem depois e só barra o resto da ação.
  - Daí em diante, toda chamada da empresa ao ElevenLabs e ao Twilio vai para a sandbox, com o `xi-api-key` e o `Authorization: Basic` (SID e token do Twilio) lidos do cofre. Isso inclui a sincronização do admin e a finalização das ligações.
  - A sandbox grava os cabeçalhos e o corpo de cada chamada em `integration_sandbox_captures`. O e2e mostra que um login comum cria a sessão da sandbox e lê essas capturas pelo REST.
  - Não existe tela que volte `api_base` para nulo: a voz da empresa para até alguém mexer no banco.
  - O mesmo caminho existe no `calendar`, ação `connect`, aberta a qualquer membro: a troca do code manda `client_secret` com a chave do Nylas da empresa para a sandbox.
  - O admin tem mais caminhos para a sandbox: as receitas (`SANDBOX_PREFIXO`), o `crm-connect` e o `email_settings.api_base` (SEG-2).
- Deveria: em produção, nenhuma chamada com segredo do cofre sai para a sandbox. O `api_base` só deveria valer com o e2e ligado, só para admin e só depois da checagem.
- Causa:
  - `supabase/functions/voice/index.ts:62-65`: `apiBaseAceita` confere só o prefixo.
  - `voice/index.ts:71-75`: `agenteDaOrg` grava `api_base` (`update({ api_base: apiBase })`).
  - `voice/index.ts:164-166`: roda para qualquer ação, antes do `if (!ehAdmin)` da linha 237.
  - `_shared/voz.ts:55-56` e `:79-81`: o `xi-api-key` vai para `baseEleven(agente)`.
  - `calendar/index.ts:33-36` e `:72-75`, `calendar-oauth-callback/index.ts:40-43` e `_shared/nylas.ts:167-171` (`client_secret: cred.apiKey`).
  - `integration-sandbox/index.ts:160-170`: grava `headers: Object.fromEntries(req.headers)` e `raw_body`.
  - `e2e/hard/ctx.ts:169-201`: o login cria a sessão e lê as capturas.
- Correção sugerida: ligar a `integration-sandbox` e o `api_base` só com uma variável de ambiente do e2e, gravar `api_base` só depois da checagem de admin e nunca guardar `authorization` nem `*-key` nas capturas.
- Confiança: confirmado no código (a gravação por membro e o envio do segredo). Se um membro também lê as capturas, depende das regras de `integration_sandbox_sessions` e `integration_sandbox_captures` (itens 04, 06 e 21 da consulta).
- Já conhecido: não

### SEG-2 `email_settings.api_base` aceita qualquer endereço, e a chave do Resend sai do cofre para ele
- Gravidade: BLOQUEIA
- Onde: Configurações › E-mail, botão "Enviar teste". Também `send-email` e os avisos e sequências por e-mail dos dispatchers, todos pelo `_shared/email.ts`.
- Passos:
  1. Quem pode gravar em `email_settings` troca `api_base` pelo REST. O admin pode: o e2e faz isso com login comum.
  2. Qualquer membro clica em "Enviar teste", ou o cron manda um aviso por e-mail.
- Acontece: o servidor manda `Authorization: Bearer <chave do Resend do cofre>` para o endereço gravado. Não confere https, rede interna nem a sandbox. A chave que o cofre promete nunca devolver sai para fora.
- Deveria: endereço do Resend fixo, ou a sandbox só com o e2e ligado, como `voice`, `calendar` e `crm-connect` já fazem.
- Causa:
  - `supabase/functions/_shared/email.ts:141-145`: `const base = (cfg.api_base ?? RESEND_API_PADRAO)` e `Authorization: Bearer ${chave}`.
  - `email-settings/index.ts:52-53`, na ação `domain_status`.
  - A tela não manda `api_base` (`src/hooks/useEmailSettings.ts:32`), mas o REST aceita: `e2e/hard/email.spec.ts:35-38`.
- Correção sugerida: ignorar `api_base` fora do prefixo da sandbox (com a variável do e2e) e tirar de `authenticated` o UPDATE da coluna `api_base`, com grant por coluna, como em `voice_agents`.
- Confiança: confirmado no código. Se um membro também grava `email_settings`, depende da regra (itens 04 e 05 da consulta).
- Já conhecido: não. É da mesma família do item 10 de "Esperando o Pedro decidir" (colunas que só o servidor deveria gravar), que trata de outras tabelas.

### SEG-3 A aprovação da conta e a restrição de domínio só valem na tela e nas functions
- Gravidade: BLOQUEIA
- Onde: o cadastro (`/auth`), a espera por aprovação (`/pending-approval`) e todo o acesso pelo REST.
- Passos:
  1. Alguém de fora do domínio permitido chama `supabase.auth.signUp` direto, com a chave pública. A tela chama a `validate-signup` antes, mas nada obriga.
  2. Com a conta esperando aprovação e o e-mail já confirmado, a pessoa chama `supabase.from("contacts").select("*")` no console.
- Acontece:
  - O domínio só é conferido na `validate-signup`, que apenas aconselha a tela.
  - A espera por aprovação só existe no `ProtectedRoute` e no `usuarioAtivo` das functions.
  - Se as regras do banco não olham `is_approved`, a conta pendente lê e grava o CRM inteiro pelo REST.
  - O próprio código admite isso para a conta desativada: "o token segue valendo no PostgREST". Por isso a `check-user-active` bane o login de quem foi desativado. A conta pendente não é banida.
- Deveria: `current_org_id()` e `user_belongs_to_org()` só devolverem a empresa de perfil ativo e aprovado, e `handle_new_user` recusar (ou deixar sem empresa) o e-mail fora do domínio quando a restrição está ligada.
- Causa:
  - `src/contexts/AuthContext.tsx:185-192`: a `validate-signup` roda só na tela.
  - `supabase/functions/validate-signup/index.ts:41-58`: devolve `allowed`, não bloqueia.
  - `src/components/auth/ProtectedRoute.tsx:59`: a única trava da aprovação no front.
  - `supabase/functions/check-user-active/index.ts:77-80`: o comentário sobre o token no PostgREST.
  - O corpo de `handle_new_user`, `current_org_id` e `user_belongs_to_org` só existe no banco.
- Correção sugerida: conferir `is_active` e `is_approved` dentro de `current_org_id()` e `user_belongs_to_org()`, e o domínio dentro de `handle_new_user`.
- Confiança: provável. Os itens 10, 11, 12 e 13 da consulta provam.
- Já conhecido: em parte. A `project_config` vazia na cópia está na varredura de 13/11 ("Segurança da cópia que não salva"). A trava só na tela é nova.

### SEG-4 A pessoa talvez consiga gravar o próprio `is_approved`, `org_id` e `crm_role`
- Gravidade: BLOQUEIA
- Onde: a tabela `profiles`. Configurações › Geral, o onboarding e o login gravam o próprio perfil direto pelo REST.
- Passos: uma conta pendente, ou um membro, roda `supabase.from("profiles").update({ is_approved: true, crm_role: "diretor" }).eq("id", "<seu id>")`.
- Acontece:
  - A tela grava o próprio perfil pelo REST (`status`, `avatar_url`, nome, e-mail e telefone). Logo existe uma regra de UPDATE no próprio perfil.
  - Se ela não limita as colunas e nenhum gatilho protege, a pessoa se aprova sozinha e vira "diretor" (passa a ver a supervisão e o "Reportar").
  - Com mais de uma empresa no banco, a pessoa também troca o próprio `org_id`.
- Deveria: no próprio perfil, só as colunas de cadastro. `is_approved`, `is_active`, `org_id`, `crm_role`, `assigned_channels` e `manager_id` só pela function `equipe`, com o service role.
- Causa:
  - `src/contexts/AuthContext.tsx:180` e `:227`.
  - `src/components/settings/GeneralSettings.tsx:386-387` e `:410-416`.
  - `src/components/setup/conversa/useConversa.ts:315` (`update({ ...g.patch })`).
  - A regra e os grants de `profiles` só existem no banco.
- Correção sugerida: `revoke update on public.profiles from authenticated` e `grant update (full_name, email, phone, avatar_url, status, company, updated_at)`, ou um gatilho que recuse a mudança dessas colunas fora do service role.
- Confiança: provável. Os itens 04 ("regra de profiles"), 05 e 15 da consulta provam.
- Já conhecido: não. A regra de `profiles` sem sessão, já anotada, é outra: a leitura por `anon`.

### SEG-5 Os tokens do Gmail e a senha do ERP chegam ao navegador
- Gravidade: CORRIGIR
- Onde: a caixa de e-mail (`/inbox`, `useEmailConnection`) e Configurações › Integrações › ERP (`useErpConfig`).
- Passos: abrir `/inbox` com o Gmail conectado e olhar a resposta de `email_connections?select=*` na aba Network.
- Acontece:
  - O `select("*")` traz `access_token` e `refresh_token` do Gmail. Eles ficam no cache do app e em qualquer script da página.
  - Na tela do ERP, o `select("*")` traz `outbound_auth_config` (token, usuário e senha do ERP) e `inbound_token`.
  - A tela não usa nenhum desses valores. Quem usa é o servidor (`gmail-sync`, `_shared/email.ts`, `erp-outbound`).
  - É o mesmo defeito corrigido para os canais em 06/11. Se a regra de `email_connections` deixa a pessoa ler a conexão de outra, o token do Gmail de um admin vai para um membro.
- Deveria: listar só as colunas que a tela mostra, como `COLUNAS_EVOLUTION` faz, e revogar o SELECT dessas colunas para `authenticated`.
- Causa: `src/hooks/useEmailConnection.ts:18-25`; `src/hooks/useErpIntegration.ts:84-90`; e o que é gravado em `supabase/functions/gmail-oauth-callback/index.ts:79-88`.
- Correção sugerida: as colunas da tela no `select` e o grant por coluna numa migration, como `20261106120000_credenciais_so_no_servidor.sql`.
- Confiança: confirmado no código. Se o `select("*")` funciona hoje, as colunas estão liberadas (item 06 da consulta).
- Já conhecido: não. A correção de 06/11 cobriu só `evolution_configs`, `meta_configs` e `zernio_configs`.

### SEG-6 Disparar campanha em massa e criar template na Meta: a tela é só de admin, o servidor aceita membro
- Gravidade: CORRIGIR
- Onde: Configurações › Campanhas (botão de disparo) e Campanhas › Templates ("Criar template").
- Passos: um membro chama `supabase.functions.invoke("campaign-dispatcher", { body: { campaign_id } })` ou `supabase.functions.invoke("message-templates", { body: { action: "create", ... } })`.
- Acontece:
  - As duas functions só pedem uma conta ativa da empresa. A campanha sai para todos os destinatários pendentes, e o template vai para aprovação no WhatsApp da empresa.
  - A `campaign-dispatcher` ainda responde "Campanha já concluída" ou "já está em envio" antes de conferir a empresa da campanha, o que diz a qualquer logado que aquele id existe.
- Deveria: as duas exigirem admin, como `voice` (números), `crm-connect` e `zernio-*`. A checagem da empresa deveria vir antes de qualquer outra resposta.
- Causa:
  - `supabase/functions/campaign-dispatcher/index.ts:54` (só `usuarioAtivo`) e `:67-77` (status antes da empresa).
  - `supabase/functions/message-templates/index.ts:42` e `:82` (o `create` sem `ehAdmin`).
- Correção sugerida: `usuarioAtivo(req, admin, { exigirAdmin: true })` na `campaign-dispatcher` e no `create` da `message-templates`, e a checagem `orgId !== campaign.org_id` logo depois de ler a campanha.
- Confiança: confirmado no código.
- Já conhecido: não

### SEG-7 A API pública aceita ids de contato, empresa e negócio de outra empresa
- Gravidade: CORRIGIR
- Onde: a function `api`, nas rotas `POST /deals`, `PATCH /deals/:id`, `POST /contacts` e `POST /activities`.
- Passos: com uma chave `deals:write` da empresa A, `POST /api/deals` com `contact_id` de um contato da empresa B.
- Acontece:
  - O negócio nasce na empresa A, ligado ao contato da B. A function ainda lê o `company_id` desse contato sem filtrar a empresa e copia para o negócio.
  - O gatilho de webhook do negócio monta o envelope com `webhook_negocio_json` e manda para os webhooks da A. Se o envelope traz os dados do contato, a A recebe nome, e-mail e telefone de um contato da B.
  - No sentido contrário, `GET /api/contacts/:id` da B lista os negócios da A ligados ao contato dela, porque lê `deals` pelo `contact_id` sem filtrar a empresa.
  - Exige conhecer o UUID de um contato da outra empresa.
- Deveria: todo id que vem no corpo ser conferido com `.eq("org_id", chave.orgId)` antes de gravar, como a `webhook-inbound` já faz com `deal_id`.
- Causa: `supabase/functions/api/rotas.ts:225` (`contact_id`), `:243-247` (`company_id` e a leitura sem empresa), `:152` e `:292` (`company_id`), `:433-442` (`contact_id` e `deal_id` da atividade) e `:124-127` (`verContato`, sem filtro de empresa).
- Correção sugerida: um `idDaOrg(tabela, id)` que confere a empresa, usado antes de cada insert e update, e o filtro `org_id` em `verContato`.
- Confiança: confirmado no código. O vazamento pelo webhook depende do corpo de `webhook_negocio_json`, que só existe no banco.
- Já conhecido: não

### SEG-8 Webhook de saída e ERP chamam qualquer endereço, inclusive a rede interna, e o "Testar" devolve a resposta
- Gravidade: CORRIGIR
- Onde: Configurações › Integrações › Webhooks, nos formatos FlowCRM e Painel Preditivo (botões "Testar" e "Reenviar"), e Integrações › ERP ("Testar").
- Passos: um admin cadastra um destino com a URL `http://169.254.169.254/latest/meta-data/` (o front aceita `http://`) e clica em "Testar".
- Acontece:
  - A `webhook-dispatcher` faz o POST sem passar pelo `_shared/rede.ts` e devolve na tela os primeiros 500 caracteres da resposta (`resposta: texto`). Eles também ficam em `webhook_deliveries.last_response`.
  - A `erp-outbound` faz o mesmo sem guarda e devolve o erro de rede, o que dá para usar para varrer portas.
  - A receita, o manual e a Evolution passam pela guarda; esses dois caminhos não.
- Deveria: `conferirEndereco` e `conferirDns` antes do `fetch`, com `redirect: "manual"`, como no executor de receitas.
- Causa: `supabase/functions/webhook-dispatcher/index.ts:229` e `:264-280`; `supabase/functions/erp-outbound/index.ts:71-84` e `:98-115`; e `src/hooks/useWebhooks.ts:201`, que aceita `http://`.
- Correção sugerida: as funções de `rede.ts` em `enviar()` e em `deliver()`, e só `https://` no cadastro.
- Confiança: confirmado no código. Só admin chega aqui, e o que a rede da Supabase alcança só se vê ao vivo.
- Já conhecido: não. A varredura de 06/11 tratou só o `server_url` da Evolution.

### SEG-9 A volta do Gmail e do Nylas grava a conta de quem clicou no link para quem começou
- Gravidade: CORRIGIR
- Onde: "Conectar Gmail" (`gmail-auth-url` e `gmail-oauth-callback`) e Configurações › Agenda (`calendar` e `calendar-oauth-callback`).
- Passos:
  1. Um membro pede o link de conexão do Gmail e manda para um colega, como o admin, dizendo "conecta aqui".
  2. O colega autoriza com a conta Google dele.
- Acontece:
  - A volta só confere o `state` assinado e grava os tokens em `email_connections` do membro que começou.
  - A `gmail-sync` do membro passa a puxar a caixa do colega para a tabela `emails`.
  - No Nylas é igual, com a agenda.
  - A `conexao-oauth` já se protege disso (comentário D-14: só a sessão de quem começou finaliza). Essas duas não.
- Deveria: o mesmo desenho da `conexao-oauth`. A volta leva `code` e `state` para a tela, e só a sessão de quem começou troca o code.
- Causa: `supabase/functions/gmail-oauth-callback/index.ts:30` e `:73-88` (`user_id: state.user_id`); `supabase/functions/calendar-oauth-callback/index.ts:27-49`; compare com `supabase/functions/conexao-oauth/index.ts:27-33`.
- Correção sugerida: trocar o code numa ação "finalizar" chamada pela tela, com o login, conferindo `state.user_id === usuario.userId`.
- Confiança: confirmado no código. O ataque precisa de um clique da vítima.
- Já conhecido: não. O D-14 foi tratado só na `conexao-oauth`.

### SEG-10 Texto de fora vai sem escapar para os filtros do banco
- Gravidade: CORRIGIR
- Onde: a function `api`, a `webhook-inbound`, o formulário público (`submit-capture-form`) e a importação (`import-run` e `crm-connect`).
- Passos:
  1. `GET /api/contacts?q=Silva, Ana` ou `GET /api/products?q=kit (2 un)`.
  2. Enviar pela API, pelo webhook de entrada ou pela planilha um contato com `ana_b@x.com` quando já existe `anaxb@x.com`.
- Acontece:
  - No `.or(...)` da API, vírgula e parênteses quebram o filtro: a resposta é 500, com a mensagem do PostgREST. O `*` vira curinga. Tudo fica dentro da empresa da chave, porque o filtro da empresa é separado.
  - No `ilike` do e-mail, `_` e `%` são curingas. `ana_b@x.com` casa `anaxb@x.com`, e a API, o webhook, o formulário e a importação atualizam o contato errado.
  - O front já trata isso (`semCuringa` e a igualdade final em `useContacts.ts:210-217`). A própria `api` tem `literalIlike`, mas só usa nos produtos.
- Deveria: escapar `%`, `_` e `\` em todo `ilike` de texto vindo de fora, conferir a igualdade no fim e tirar `,()*` do termo do `.or()`, como o assistente faz (`termo()` em `_shared/assistente/ferramentas.ts:37`).
- Causa:
  - `.or()`: `supabase/functions/api/rotas.ts:115` e `:451`.
  - `ilike` sem escapar: `api/rotas.ts:67`, `:78`, `:113`, `:155` e `:308`; `webhook-inbound/index.ts:134`, `:147`, `:155` e `:324`; `submit-capture-form/index.ts:155`; `_shared/importar.ts:96`, `:111`, `:137`, `:168`, `:252` e `:278`; `erp-webhook/index.ts:118`.
- Correção sugerida: um `literal()` no `_shared` para todo `ilike` e a mesma limpeza do assistente no `q` da API.
- Confiança: confirmado no código.
- Já conhecido: não

### SEG-11 A `ensure-auth-trigger` responde a qualquer visitante, com a contagem de contas e o erro interno
- Gravidade: DETALHE
- Onde: toda abertura do app (`TriggerHealthCheck` em `src/App.tsx:59-75`), mesmo sem login.
- Passos: um POST para `/functions/v1/ensure-auth-trigger` com a chave pública, sem sessão.
- Acontece:
  - Com o service role, a function roda `garantir_infra_do_projeto` e `ensure_auth_trigger`.
  - Ela devolve `counts.profiles`, `counts.admins`, o estado de `handle_new_user` e a mensagem crua do erro do banco quando falha.
  - Qualquer um faz o banco trabalhar (várias RPCs e contagens) a cada pedido.
- Deveria: devolver só `ok`, sem contagem nem mensagem do banco, e rodar a infra no máximo uma vez por isolate (ou só no `check-user-active` de admin).
- Causa: `supabase/functions/ensure-auth-trigger/index.ts:30-34`, `:44-50`, `:69-106` e `:108-111`.
- Correção sugerida: tirar `counts`, `function` e `message` da resposta e guardar o resultado num cache do isolate.
- Confiança: confirmado no código.
- Já conhecido: em parte. O bloqueio 3 da varredura de 13/11 fala do fluxo dessa function, não do que ela expõe.

### SEG-12 Erro interno do banco volta para quem chamou
- Gravidade: DETALHE
- Onde: o formulário público (anônimo), a API, a `bootstrap-profile` e várias functions de tela.
- Passos: enviar o formulário público de um jeito que o banco recuse, por exemplo com um campo acima do limite da coluna.
- Acontece: a resposta traz o `error.message` do Postgres ou do PostgREST, com nome de constraint e de coluna. No formulário, isso vai para um visitante sem login.
- Deveria: frase fixa para quem chamou e a mensagem só no log, como `usuario.ts` e `limite.ts` já fazem ("Erro sem dado pessoal: só o código").
- Causa: `supabase/functions/submit-capture-form/index.ts:65`, `:162`, `:195` e `:231`; `api/index.ts:70-77` e `api/rotas.ts` (`throw new ErroApi(500, error.message)`); `bootstrap-profile/index.ts:224`; e os `catch` que devolvem `err.message` em cerca de 25 functions (`generate-*`, `campaign-dispatcher`, `import-run`, `calendar`, `crm-connect` e outras).
- Correção sugerida: um `erroPublico(e)` no `_shared` que registra no log e devolve o texto fixo.
- Confiança: confirmado no código.
- Já conhecido: não

### SEG-13 O token de entrada é aceito na URL (`?token=`)
- Gravidade: DETALHE
- Onde: a `erp-webhook`, a `webhook-inbound` e a `evolution-webhook`.
- Passos: `POST /functions/v1/webhook-inbound?token=fcrm_...`.
- Acontece: o token vale como o cabeçalho. Na URL, ele fica no log da plataforma, em proxies e no histórico de quem testa.
- Deveria: só cabeçalho no ERP e no webhook de entrada (o ERP já tem `x-erp-token`). A Evolution precisa do `?token=` por compatibilidade.
- Causa: `supabase/functions/erp-webhook/index.ts:44`, `webhook-inbound/index.ts:490` e `evolution-webhook/index.ts:219`.
- Correção sugerida: aceitar `?token=` só na Evolution e dizer isso em `WEBHOOKS.md`.
- Confiança: confirmado no código.
- Já conhecido: em parte. O `?token=` da Evolution está na varredura de 06/11.

### SEG-14 O download de mídia tem uma guarda própria, mais fraca que a do `rede.ts`
- Gravidade: DETALHE
- Onde: `baixarBinario`, usado pelos webhooks da Meta e do Zernio.
- Passos: só com um payload assinado pelo provedor. É defesa em profundidade.
- Acontece:
  - A guarda não consulta o DNS e segue redirecionamento.
  - Ela aceita IPv4 escrito de outro jeito (`2130706433`) e nomes como `*.nip.io`.
  - O cabeçalho vai junto (o Bearer da Meta ou a chave do Zernio).
- Deveria: `conferirEndereco` e `conferirDns` do `rede.ts`, com `redirect: "manual"`.
- Causa: `supabase/functions/_shared/audio.ts:241-250`.
- Correção sugerida: trocar a regex pelas funções do `rede.ts`.
- Confiança: confirmado no código.
- Já conhecido: não. A varredura de 06/11 criou essa guarda antes do `rede.ts`.

### SEG-15 A mídia do follow-up assina qualquer caminho do bucket, sem conferir a empresa
- Gravidade: DETALHE
- Onde: as cadências de follow-up (`followup-dispatcher`).
- Passos: um admin grava pelo REST `followup_steps.media_path` com o caminho de outra empresa (`<org B>/audio/...`).
- Acontece: o dispatcher assina esse caminho com o service role e manda o link ao contato. Exige adivinhar o caminho, que leva UUIDs.
- Deveria: aceitar só caminho que começa com `<org_id do passo>/`.
- Causa: `supabase/functions/followup-dispatcher/index.ts:125-129`.
- Correção sugerida: `if (!step.media_path.startsWith(`${orgId}/`)) return null`.
- Confiança: confirmado no código.
- Já conhecido: não

### SEG-16 Contrato: duas leituras com `.single()` quebram com 0 linhas, e duas listas dependem só da regra
- Gravidade: DETALHE
- Onde: a ficha da empresa, a memória do lead no contato, Configurações › Equipe e Integrações.
- Passos: abrir `/companies/<id>` de uma empresa apagada, ou um contato mesclado com a memória visível.
- Acontece:
  - `useCompany` e `useClientMemory` usam `.single()`. Com 0 linhas, a consulta dá erro (PGRST116) em vez de "não encontrado".
  - A lista da equipe lê `profiles` e `user_roles` sem filtro de empresa, e `useApiKeysRegistry` lê `api_keys_registry` sem filtro. Quem limita é só a regra.
- Deveria: `.maybeSingle()` com estado vazio, e `.eq("org_id", orgId)` nas listas.
- Causa: `src/hooks/useCompanies.ts:55-59`, `src/hooks/useClientMemory.ts:13`, `src/hooks/useTeamManagement.ts:41-44` e `src/hooks/useApiKeysRegistry.ts:40`.
- Correção sugerida: `.maybeSingle()` e o filtro de empresa.
- Confiança: confirmado no código. O efeito das listas depende das regras (item 04).
- Já conhecido: não

---

## Anexo A. As 70 edge functions

"Membro" é qualquer conta ativa e aprovada da empresa (`usuarioAtivo`). Em todas, a empresa vem do token, da chave ou do registro, nunca do corpo sem prova. A `calcom-webhook` e a `voice-webhook` leem `?org=` e provam com o segredo daquela empresa. A `ai-outreach` lê do corpo, mas só aceita chamada interna. CORS `*` com Bearer, sem cookie, é aceitável (varredura de 06/11, "Transversal"). O `verify_jwt` é o da ressalva já conhecida.

| Function | Quem chama | Como confere | Veredito |
|---|---|---|---|
| ai-outreach | automation-dispatcher | `chamadaInterna` (service role). O `org_id` do corpo só vale por ser interna | ok |
| ai-reply | webhooks de canal | `chamadaInterna`; a empresa vem da conversa | ok |
| analyze-conversation | ai-reply | `chamadaInterna` | ok |
| api | sistemas externos | chave `fcrm_live_` por hash, escopo e cota por minuto | SEG-7, SEG-10, SEG-12 |
| appointment-dispatcher | cron e interna | `cronAutorizado` ou `chamadaInterna` | ok |
| assistente | membro | `usuarioAtivo`; ferramentas com o JWT (RLS); cota por hora | ok (depende das regras) |
| automation-dispatcher | cron | `cronAutorizado` | ok |
| bootstrap-profile | tela do cadastro | `auth.getUser`, só o próprio perfil | ok (o 1º admin já está anotado) |
| calcom-webhook | Cal.com | `?org=` e HMAC `x-cal-signature-256` com o segredo da empresa | ok |
| calendar | membro e interna | `usuarioAtivo` ou `chamadaInterna`; `api_base` da sandbox | SEG-1 |
| calendar-oauth-callback | Nylas | `state` de uso único, 10 min | SEG-1, SEG-9 |
| campaign-dispatcher | tela de admin | `usuarioAtivo` e a empresa da campanha; não exige admin | SEG-6 |
| capture-form-embed | site do cliente | público; slug validado; só devolve JS | ok |
| check-user-active | tela | token opcional; URL do projeto vem do ambiente; `app_url` só de admin | ok |
| conexao | admin, cron e interna | `exigirAdmin`, `cronAutorizado`, `chamadaInterna` | ok (item 10 já conhecido) |
| conexao-oauth | admin e volta do sistema | `exigirAdmin`; estado de uso único preso a quem começou | ok |
| crm-connect | admin | `usuarioAtivo` e `ehAdmin` | ok |
| crm-oauth-callback | Salesforce | `state` de uso único, 15 min | SEG-9 (menor: grava no cofre da empresa) |
| delete-api-key | admin | `exigirAdmin` | ok |
| demo-data | admin | `ehAdmin` | ok |
| diagnose-ai-error | membro (a tela mostra a gerente, diretor e admin) | `usuarioAtivo` e teto de IA; não olha `crm_role` | ok (Anexo B) |
| elevenlabs-voices | membro | `usuarioAtivo`; a chave fica no servidor | ok |
| email-settings | tela de admin | `usuarioAtivo`; não exige admin | SEG-2 |
| ensure-auth-trigger | toda visita | nenhuma (público) | SEG-11 |
| equipe | admin | `exigirAdmin` e alvo da mesma empresa | ok |
| erp-outbound | cron e "Testar" | `cronAutorizado`; o teste exige admin | SEG-5, SEG-8 |
| erp-webhook | ERP | `inbound_token` (cabeçalho ou `?token=`) | SEG-10, SEG-13 |
| evolution-connect | admin | `ehAdmin` e `normalizarServidor` | ok |
| evolution-list-instances | admin | `ehAdmin` e `normalizarServidor` | ok |
| evolution-send-message | membro | conversa da empresa; teto de envio | ok |
| evolution-sync-status | membro | instâncias da empresa | ok |
| evolution-webhook | Evolution | token do webhook, em tempo constante | ok (`?token=` já conhecido) |
| extract-business-profile | onboarding | `usuarioAtivo` e teto; não grava | ok |
| followup-dispatcher | cron | `cronAutorizado` | SEG-15 |
| generate-starter-kit | onboarding e Configurações | `usuarioAtivo` e teto; não grava | ok |
| generate-system-prompt | onboarding e Configurações | `usuarioAtivo` e teto; não grava | ok |
| gmail-auth-url | cada pessoa | `usuarioAtivo`; estado assinado com prazo | SEG-9 |
| gmail-oauth-callback | Google | estado assinado; grava para quem começou | SEG-5, SEG-9 |
| gmail-sync | cada pessoa | `usuarioAtivo`; a própria conexão | ok |
| import-run | tela de admin | `usuarioAtivo` e importação da empresa; não exige admin | ok (Anexo B) |
| improve-text | membro | `usuarioAtivo` e teto | ok |
| integration-sandbox | e2e | token da sessão no caminho | SEG-1 |
| integration-studio | admin | `ehAdmin` e teto por empresa | ok |
| message-templates | tela de admin | `usuarioAtivo`; o `create` não exige admin | SEG-6 |
| meta-send-message | membro | conversa da empresa e teto | ok |
| meta-verify | admin | `ehAdmin` | ok |
| meta-webhook | Meta | GET: verify token; POST: `X-Hub-Signature-256` | ok |
| notification-dispatcher | cron | `cronAutorizado` | ok (usa SEG-2) |
| nps-dispatcher | cron | `cronAutorizado` | ok |
| predict-deal-close | membro | negócio da empresa e teto | ok |
| scheduled-message-dispatcher | cron | `cronAutorizado` | ok |
| send-email | membro | contato e negócio da empresa; teto | SEG-2 |
| send-template-message | membro | conversa da empresa e teto | ok |
| sequence-dispatcher | cron | `cronAutorizado` | SEG-2 |
| store-api-key | admin | admin no núcleo | ok |
| submit-capture-form | visitante | público; isca; teto por IP e por formulário | SEG-10, SEG-12 |
| validate-api-key | membro | `usuarioAtivo` e teto | ok |
| validate-signup | tela do cadastro | público; só aconselha | SEG-3 |
| voice | membro (números e agente: admin) | `usuarioAtivo`; admin conferido depois de gravar `api_base` | SEG-1 |
| voice-call-finalize | voice-webhook | `chamadaInterna` | ok |
| voice-campaign-dispatcher | cron e interna | `cronAutorizado` ou `chamadaInterna` | ok |
| voice-webhook | ElevenLabs | `?org=` e `x-el-webhook-secret` ou HMAC | ok |
| webhook-dispatcher | cron e botões de admin | `cronAutorizado`; admin da empresa | SEG-8 |
| webhook-inbound | sistemas externos | chave `fcrm_` por hash (cabeçalho ou `?token=`) | SEG-10, SEG-13 |
| zernio-connect-channel | admin | `ehAdmin`; volta só para a mesma origem | ok |
| zernio-list-accounts | membro | `usuarioAtivo`; só lista | ok |
| zernio-register-webhook | admin | `ehAdmin` | ok |
| zernio-send-message | membro | conversa da empresa e teto | ok |
| zernio-verify | admin | `ehAdmin` | ok |
| zernio-webhook | Zernio | `X-Zernio-Signature` (HMAC com o segredo da empresa) | ok |

Logs: nenhum `console.*` imprime token, chave ou corpo cru. Segredo interno dos dispatchers: os 9 de cron conferem `cronAutorizado` na primeira linha. Esse segredo depende de `internal_cron_secret()` estar fechada para `anon` e `authenticated` (item 08 da consulta).

## Anexo B. O que a tela esconde e o que só o banco segura

| O que a tela esconde | Onde a tela segura | O que grava no servidor | Quem segura de verdade | Item da consulta |
|---|---|---|---|---|
| Configurações inteiras | `SoAdmin` (`App.tsx:171-172`) | REST direto em `project_config`, `organizations`, `ai_messaging_config`, `messaging_config`, `webhook_endpoints`, `webhook_inbound_keys`, `api_keys`, `erp_integration_configs`, `integration_configs`, `email_settings`, `automations`, `campaigns`, `followup_*`, `email_sequences*`, `email_templates`, `notification_templates`, `sla_configs`, `nps_configs`, `scheduling_policies`, `capture_forms`, `pipelines`, `pipeline_stages`, `channel_accounts`, `evolution_configs`, `meta_configs`, `ai_knowledge_*`, `knowledge_*`; e as RPCs `criar_chave_api`, `criar_chave_webhook`, `desfazer_importacao`, `definir_conta_de_notificacoes`, `reorder_pipeline_stages`, `set_default_pipeline` e `gravar_documento_conhecimento` | a regra de cada tabela e o corpo de cada RPC | 04, 05, 08 |
| Exigir aprovação e restringir domínio | `SoAdmin` | `project_config`, tabela sem empresa: vale para o projeto todo | a regra de UPDATE de `project_config` | 04, 12 |
| Disparar campanha e criar template | `SoAdmin` | `campaign-dispatcher` e `message-templates` aceitam membro | nada (SEG-6) | não precisa |
| Importação | aba só de admin (`SettingsPage.tsx:306`) | `import-run` aceita membro; `imports` pelo REST | a regra de `imports` | 04 |
| Supervisão (tempo real, reatribuir) | `crm_role` gerente ou diretor, ou admin (`EquipeSettings.tsx:19`) | `conversations.assigned_to` e `channel_distribution_configs` pelo REST | a regra, e o `crm_role` não pode ser gravável (SEG-4) | 04, 05 |
| "Reportar resposta" da IA | gerente, diretor ou admin (`MessagePanel.tsx:238`) | `diagnose-ai-error` aceita membro (com teto) | nada | não precisa |
| Editar ou apagar nota da linha do tempo | admin ou autor (`ContactTimeline.tsx:42`) | `activities` pelo REST | a regra de `activities` | acrescentar `activities` ao 04, se quiser |
| Canais que o agente atende | Equipe (`assigned_channels`) | nada no código usa a lista; as functions de envio só olham a empresa | só a regra de `conversations`, se olhar | 04 |
| Conta pendente ou desativada | `ProtectedRoute` | todo o REST | `current_org_id` e as regras | 10, 13 |
| Voz: números e agente | admin na function | `voice_agents` pelo REST, com grants de coluna (`useVoz.ts:73`) | os grants de coluna | 05, 06 |

## Anexo C. Arquivos, tempo real, cron e contrato

- **Arquivos:**
  - `whatsapp-media` usa `<org>/audio|<pasta>/<conversa>/...` (`_shared/audio.ts:187` e `:214`) e `<org>/followup/...` (`useFollowup.ts:153`).
  - `voice-recordings` usa `<org>/<AAAA-MM>/<ligação>.mp3` (`voice-call-finalize/index.ts:81`).
  - `avatars` usa `<usuário>/avatar.ext` e é público (`DIVIDA_TECNICA.md`, item 1, já conhecido).
  - A empresa está no prefixo de todos. A leitura é por URL assinada com o login (`MediaMessage`, `AudioMessage`, `useVoz.ts:109`): vale a regra de `storage.objects` (item 17). Exceção: SEG-15.
- **Tempo real:** são 7 assinaturas, todas com filtro (`org_id`, `conversation_id`, `user_id` ou `id`) e todas removidas no `return` do `useEffect`. O Realtime aplica a regra de leitura de cada linha, então o item 20 confere que as tabelas publicadas têm RLS.
- **Cron:**
  - Os 12 agendamentos chamam as functions com o segredo do cofre (`chamar_function`).
  - O item 19 confere que nenhum comando traz a chave escrita.
  - `executar_dispatcher_agora` aberta para `anon` já é conhecido.
  - As functions de infraestrutura que um visitante dispara pelo servidor: `ensure-auth-trigger` (SEG-11) e `check-user-active`, que grava a URL do projeto a partir do ambiente (ok).
- **Contrato com o banco:**
  - As 102 tabelas e views usadas no código existem no `types.ts`, e as 39 RPCs chamadas também.
  - `tsc` verde no front. Nas functions, todo `select` literal confere com as colunas do `types.ts`.
  - Só `profiles` e `api_keys_registry` têm `org_id` opcional no insert. Os inserts com service role conferidos levam `org_id`.
  - Os buckets não estão no `types.ts`. A criação deles é o bloqueio 4 da varredura de 13/11, já conhecido.
  - Nulos: SEG-16.

---

## Para testar ao vivo

Os passos que gravam algo devem rodar numa cópia de teste. O que muda está dito em cada um.

1. **SEG-5, só leitura.** Rota `/inbox`, com um Gmail conectado. Abra o DevTools › Network e recarregue. Na resposta de `email_connections?select=*`, observe se `access_token` e `refresh_token` aparecem. Em `/settings/integrations` › ERP, faça o mesmo com `erp_integration_configs?select=*` e observe `outbound_auth_config`.
2. **SEG-6, sem enviar nada.** Entre como membro (não admin) numa cópia de teste. No console, com o cliente do app (ou `fetch` com o token da sessão), chame `campaign-dispatcher` com o id de uma campanha já concluída. Observe: a resposta 409 "Campanha já concluída." prova que passou sem checar o papel (o certo seria 403). Depois chame `message-templates` com `{ action: "list" }` e observe que o membro recebe a lista.
3. **SEG-1, só numa cópia de teste: quebra a voz da empresa.**
   1. Como membro, chame `voice` com `{ action: "status", api_base: "<URL do projeto>/functions/v1/integration-sandbox/teste" }`.
   2. Como admin, abra `/voz` e clique em "Sincronizar agente". Observe que falha.
   3. No editor de SQL, `select api_base from voice_agents` mostra o endereço da sandbox. Para desfazer, o Pedro roda `update voice_agents set api_base = null where api_base like '%integration-sandbox%'`.
   4. Ainda como membro, tente `insert` em `integration_sandbox_sessions` (com `org_id` e `label`) e `select("headers")` em `integration_sandbox_captures`. Se os dois respondem, o membro também lê o que vazou.
4. **SEG-3, cópia de teste.** Crie uma conta nova, confirme o e-mail e entre. Ela cai em `/pending-approval`. No console, rode `select("id").limit(1)` em `contacts`. Se voltar linha, a aprovação só existe na tela.
5. **SEG-4, mesma conta pendente.** Rode `update({ is_approved: true }).eq("id", "<id dela>").select("is_approved")` em `profiles`. Se voltar `true`, ela se aprovou sozinha. Para desfazer, o admin rejeita a conta em Configurações › Equipe.
6. **SEG-2, cópia de teste, sem disparar envio.** Como admin, no console, rode `update({ api_base: "https://exemplo.invalid" }).eq("org_id", "<org>").select("api_base")` em `email_settings`. Se voltar a linha, o REST aceita. Volte para `null` na hora e **não** clique em "Enviar teste" com uma chave real.
7. **SEG-8.** Como admin, em `/settings/integrations` › Webhooks, crie um destino com `http://127.0.0.1:1/` e clique em "Testar". Observe se a mensagem diz "Falha de rede" (a chamada saiu para um endereço interno). Apague o destino depois.
8. **SEG-10.** Com uma chave da API `contacts:read`, chame `GET <URL>/functions/v1/api/contacts?q=Silva,%20Ana`. Observe o 500 com "failed to parse logic tree".
9. **SEG-11.** Sem login, faça um POST para `<URL>/functions/v1/ensure-auth-trigger` com a chave pública no `apikey`. Observe `counts.profiles` e `counts.admins` na resposta.

## Dúvidas de produto

1. A chave da API e a chave de webhook continuam valendo depois que quem criou é desativado. Deveriam cair junto?
2. O formulário público completa e sobrescreve `custom_fields` (e o telefone vazio) de um contato que já existe, só pelo e-mail, sem login. É o comportamento desejado, como nos CRMs grandes?
3. `assigned_channels`, os canais do agente, não restringe nada no código. É para restringir as conversas e os envios?
4. Um membro cria campanha de voz e liga pela IA, o que tem custo. É para ser assim?
5. A importação e as functions de IA (gerar prompt e kit, melhorar texto, prever fechamento, diagnosticar) estão abertas a qualquer membro, com teto. Aceitável?
6. A `integration-sandbox` deve existir em produção? Recomendo: só com uma variável de ambiente ligada para o e2e (SEG-1).
7. As regras de pontuação de lead e as metas ficam fora de Configurações. Um membro pode editar? Depende da regra.

## Consulta única para o Pedro

Para rodar no editor de SQL do original e de cada cópia. É um SELECT só: não grava nada, não lê o conteúdo de `vault.*` e, em `auth.users`, só conta. Ela confirma ou derruba SEG-1 a SEG-5 e a lista do Anexo B. O item 23 traz o corpo da `executar_dispatcher_agora`, com qualquer chave escrita nele trocada por `<chave oculta>`.

```sql
select item, resultado from (
select '01 tabelas do public sem RLS' as item,
  coalesce((select string_agg(c.relname::text, ', ' order by c.relname) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relrowsecurity), 'nenhuma') as resultado
union all
select '02 views do public (security_invoker e quem le)',
  coalesce((select string_agg(c.relname || ' (security_invoker=' || coalesce((select split_part(o, '=', 2) from unnest(c.reloptions) as o where o like 'security_invoker=%' limit 1), 'off') || ', anon le=' || has_table_privilege('anon', c.oid, 'select')::text || ', authenticated le=' || has_table_privilege('authenticated', c.oid, 'select')::text || ')', ' | ' order by c.relname) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('v', 'm')), 'nenhuma')
union all
select '03 regras que valem para anon ou public sem olhar o login',
  coalesce((select string_agg(p.schemaname || '.' || p.tablename || '.' || p.policyname || ' [' || p.cmd || '] usando(' || coalesce(p.qual, '-') || ') checa(' || coalesce(p.with_check, '-') || ')', ' | ' order by p.schemaname, p.tablename, p.policyname) from pg_policies p where p.schemaname in ('public', 'storage') and p.roles && array['public', 'anon']::name[] and (coalesce(p.qual, '') || coalesce(p.with_check, '')) !~* '(auth\.uid|auth\.jwt|auth\.role|current_org_id|user_belongs_to_org|org_admin|has_role|admin_ativo_da_org)'), 'nenhuma')
union all
select '04 regra de ' || v.t,
  coalesce((select string_agg(p.policyname || ' [' || p.cmd || ' ' || array_to_string(p.roles, ',') || '] usando(' || coalesce(p.qual, '-') || ') checa(' || coalesce(p.with_check, '-') || ')', ' | ' order by p.cmd, p.policyname) from pg_policies p where p.schemaname = 'public' and p.tablename = v.t), case when to_regclass('public.' || v.t) is null then 'TABELA NAO EXISTE' else 'SEM REGRA (so o service role)' end)
from (values ('profiles'), ('user_roles'), ('organizations'), ('project_config'), ('email_connections'), ('google_oauth_tokens'), ('email_settings'), ('erp_integration_configs'), ('integration_configs'), ('webhook_endpoints'), ('api_keys'), ('evolution_configs'), ('meta_configs'), ('zernio_configs'), ('voice_agents'), ('crm_connections'), ('calendar_integrations'), ('campaigns'), ('integration_sandbox_sessions'), ('integration_sandbox_captures'), ('contacts'), ('conversations')) as v(t)
union all
select '05 colunas sensiveis que authenticated pode gravar (UPDATE)',
  coalesce((select string_agg(c.relname || '.' || a.attname, ', ' order by c.relname, a.attname) from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped where c.relnamespace = 'public'::regnamespace and (c.relname::text, a.attname::text) in (values ('profiles', 'org_id'), ('profiles', 'is_approved'), ('profiles', 'is_active'), ('profiles', 'crm_role'), ('profiles', 'assigned_channels'), ('profiles', 'manager_id'), ('user_roles', 'role'), ('user_roles', 'user_id'), ('email_settings', 'api_base'), ('voice_agents', 'api_base'), ('voice_agents', 'webhook_secret'), ('crm_connections', 'api_base'), ('crm_connections', 'vault_secret_id'), ('calendar_integrations', 'api_base'), ('calendar_integrations', 'grant_id'), ('evolution_configs', 'server_url'), ('evolution_configs', 'api_key'), ('meta_configs', 'access_token'), ('meta_configs', 'app_secret'), ('zernio_configs', 'api_key'), ('zernio_configs', 'profile_id'), ('erp_integration_configs', 'outbound_url'), ('webhook_endpoints', 'url')) and has_column_privilege('authenticated', c.oid, a.attnum, 'UPDATE')), 'nenhuma')
union all
select '06 colunas com segredo que authenticated pode ler (SELECT)',
  coalesce((select string_agg(c.relname || '.' || a.attname, ', ' order by c.relname, a.attname) from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped where c.relnamespace = 'public'::regnamespace and (c.relname::text, a.attname::text) in (values ('email_connections', 'access_token'), ('email_connections', 'refresh_token'), ('google_oauth_tokens', 'access_token'), ('google_oauth_tokens', 'refresh_token'), ('erp_integration_configs', 'outbound_auth_config'), ('erp_integration_configs', 'inbound_token'), ('integration_configs', 'config'), ('voice_agents', 'webhook_secret'), ('evolution_configs', 'api_key'), ('evolution_configs', 'webhook_token'), ('meta_configs', 'access_token'), ('meta_configs', 'app_secret'), ('zernio_configs', 'api_key'), ('zernio_configs', 'webhook_secret'), ('webhook_endpoints', 'secret'), ('integration_sandbox_captures', 'headers'), ('integration_sandbox_captures', 'raw_body'), ('integration_sandbox_sessions', 'token')) and has_column_privilege('authenticated', c.oid, a.attnum, 'SELECT')), 'nenhuma')
union all
select '07 funcoes security definer que anon executa',
  coalesce((select string_agg(distinct p.proname::text, ', ') from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef and has_function_privilege('anon', p.oid, 'execute')), 'nenhuma')
union all
select '08 funcao ' || v.f,
  coalesce((select string_agg(format('anon=%s authenticated=%s definer=%s olha_login=%s olha_org=%s olha_admin=%s', has_function_privilege('anon', p.oid, 'execute'), has_function_privilege('authenticated', p.oid, 'execute'), p.prosecdef, p.prosrc ~* 'auth\.uid', p.prosrc ~* '(current_org_id|user_belongs_to_org|org_admin|eh_da_org|admin_ativo_da_org)', p.prosrc ~* '(has_role|org_admin|admin_ativo_da_org)'), ' / ') from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = v.f), 'nao existe')
from (values ('executar_dispatcher_agora'), ('internal_cron_secret'), ('get_org_api_key'), ('get_org_ai_keys'), ('segredo_conexao_crm'), ('create_secret'), ('vault_update_secret'), ('registrar_url_do_projeto'), ('registrar_app_url'), ('garantir_infra_do_projeto'), ('agendar_dispatcher'), ('chamar_function'), ('ensure_auth_trigger'), ('get_handle_new_user_def'), ('enqueue_webhook_event'), ('enqueue_automations'), ('enqueue_erp_event'), ('create_notification'), ('notify_org_admins'), ('reservar_pedido_de_token'), ('pegar_conexoes_para_sincronizar'), ('consumir_cota_api'), ('apply_lead_score'), ('mover_negocio'), ('webhook_contato_json'), ('webhook_negocio_json'), ('buscar_conhecimento'), ('gravar_documento_conhecimento'), ('confirmar_campo_memoria'), ('desfazer_importacao'), ('criar_chave_api'), ('criar_chave_webhook'), ('definir_conta_de_notificacoes'), ('reorder_pipeline_stages'), ('set_default_pipeline'), ('contas_de_canal'), ('listar_modelos_notificacao'), ('consumir_cota_assistente'), ('escrita_da_sincronizacao'), ('instancia_sem_usuarios')) as v(f)
union all
select '09 security definer sem search_path fixo',
  coalesce((select string_agg(p.proname::text, ', ' order by p.proname) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef and not exists (select 1 from unnest(coalesce(p.proconfig, array[]::text[])) as cfg where cfg like 'search_path=%')), 'nenhuma')
union all
select '10 ' || v.f || ' olha aprovacao e conta ativa',
  coalesce((select string_agg(format('is_approved=%s is_active=%s', pg_get_functiondef(p.oid) ~* 'is_approved', pg_get_functiondef(p.oid) ~* 'is_active'), ' / ') from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = v.f and p.prokind = 'f'), 'nao existe')
from (values ('current_org_id'), ('user_belongs_to_org'), ('org_admin'), ('has_role')) as v(f)
union all
select '11 ' || v.f || ' confere no cadastro',
  coalesce((select string_agg(format('dominio=%s aprovacao=%s grava_org=%s', pg_get_functiondef(p.oid) ~* '(allowed_email_domains|restrict_signup_by_domain)', pg_get_functiondef(p.oid) ~* 'require_account_approval', pg_get_functiondef(p.oid) ~* 'org_id'), ' / ') from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = v.f and p.prokind = 'f'), 'nao existe')
from (values ('handle_new_user'), ('assign_default_org')) as v(f)
union all
select '12 project_config do cadastro',
  coalesce((select string_agg(pc.key || '=' || pc.value, ', ' order by pc.key) from public.project_config pc where pc.key in ('require_account_approval', 'restrict_signup_by_domain', 'allowed_email_domains')), 'VAZIA')
union all
select '13 perfis (so contagem)',
  (select format('total=%s esperando_aprovacao=%s esperando_ja_com_empresa=%s desativados=%s', count(*), count(*) filter (where pr.is_approved is not true), count(*) filter (where pr.is_approved is not true and pr.org_id is not null), count(*) filter (where pr.is_active is false)) from public.profiles pr)
union all
select '14 contas do login (so contagem)',
  (select format('total=%s sem_confirmar=%s', count(*), count(*) filter (where u.email_confirmed_at is null)) from auth.users u)
union all
select '15 gatilhos de ' || v.t,
  coalesce((select string_agg(tg.tgname || ' -> ' || tg.tgfoid::regproc::text, ', ' order by tg.tgname) from pg_trigger tg where tg.tgrelid = to_regclass('public.' || v.t) and not tg.tgisinternal), 'nenhum')
from (values ('profiles'), ('user_roles'), ('email_settings'), ('voice_agents'), ('integration_sandbox_sessions')) as v(t)
union all
select '16 arquivos (buckets)',
  coalesce((select string_agg(b.id || ' (' || case when b.public then 'PUBLICO' else 'privado' end || ', limite=' || coalesce(b.file_size_limit::text, 'sem') || ', tipos=' || coalesce(array_to_string(b.allowed_mime_types, '/'), 'todos') || ')', ', ' order by b.id) from storage.buckets b), 'NENHUM')
union all
select '17 regras dos arquivos (storage.objects)',
  coalesce((select string_agg(p.policyname || ' [' || p.cmd || ' ' || array_to_string(p.roles, ',') || '] usando(' || coalesce(p.qual, '-') || ') checa(' || coalesce(p.with_check, '-') || ')', ' | ' order by p.cmd, p.policyname) from pg_policies p where p.schemaname = 'storage' and p.tablename = 'objects'), 'SEM REGRA')
union all
select '18 cofre (vault) aberto para',
  coalesce((select string_agg(r.rolname || ':' || c.relname, ', ' order by r.rolname, c.relname) from pg_class c cross join (values ('anon'::name), ('authenticated'::name)) as r(rolname) where c.relnamespace = to_regnamespace('vault') and c.relkind in ('r', 'v') and has_table_privilege(r.rolname, c.oid, 'select')), 'ninguem')
union all
select '19 agendamentos com chave escrita no comando',
  (select format('%s de %s', count(*) filter (where j.command ~ 'eyJ[A-Za-z0-9_-]{20,}' or j.command ~* 'service_role'), count(*)) from cron.job j)
union all
select '20 tabelas do tempo real sem RLS',
  coalesce((select string_agg(pt.tablename::text, ', ' order by pt.tablename) from pg_publication_tables pt join pg_namespace n on n.nspname = pt.schemaname join pg_class c on c.relnamespace = n.oid and c.relname = pt.tablename where pt.pubname = 'supabase_realtime' and not c.relrowsecurity), 'nenhuma')
union all
select '21 sandbox de integracao no banco (so contagem)',
  format('sessoes=%s vencidas=%s capturas=%s capturas_com_chave_no_cabecalho=%s', (select count(*) from public.integration_sandbox_sessions), (select count(*) from public.integration_sandbox_sessions s where s.expires_at < now()), (select count(*) from public.integration_sandbox_captures), (select count(*) from public.integration_sandbox_captures cp where cp.headers::jsonb ?| array['authorization', 'apikey', 'xi-api-key', 'x-api-key']))
union all
select '22 enderecos de API trocados e destinos sem https (so contagem)',
  format('email_settings.api_base=%s voice_agents.api_base=%s crm_connections.api_base=%s calendar_integrations.api_base=%s webhooks_sem_https=%s erp_sem_https=%s', (select count(*) from public.email_settings where api_base is not null), (select count(*) from public.voice_agents where api_base is not null), (select count(*) from public.crm_connections where api_base is not null), (select count(*) from public.calendar_integrations where api_base is not null), (select count(*) from public.webhook_endpoints where url !~* '^https://'), (select count(*) from public.erp_integration_configs where outbound_url is not null and outbound_url !~* '^https://'))
union all
select '23 corpo da executar_dispatcher_agora (chaves ocultas)',
  coalesce((select string_agg(regexp_replace(regexp_replace(pg_get_functiondef(p.oid), 'eyJ[A-Za-z0-9._-]{10,}', '<chave oculta>', 'g'), 'sb_(secret|publishable)_[A-Za-z0-9_-]+', '<chave oculta>', 'g'), E'\n\n') from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'executar_dispatcher_agora' and p.prokind = 'f'), 'nao existe')
) as consulta
order by item
```

**Como ler cada linha** (o esperado, quando está tudo certo):
- **01, 09, 18 e 20:** "nenhuma" ou "ninguem".
- **02:** `security_invoker=on`. Se estiver `off` com `authenticated le=true`, a view passa por cima da RLS e mostra dados de todas as empresas.
- **03:** só as regras já conhecidas (o `profiles` sem sessão e o bucket `avatars` público).
- **04:** toda regra olha a empresa (`current_org_id`, `user_belongs_to_org` ou `org_admin`), e as de configuração olham admin. Em `profiles`, o UPDATE do próprio perfil precisa vir junto de uma trava de colunas (05 ou 15). `integration_sandbox_*` sem regra para membro.
- **05 e 06:** "nenhuma". Cada coluna listada é uma porta: 05 com `profiles` confirma SEG-4; 05 com `email_settings.api_base` confirma SEG-2; 06 com `email_connections` confirma SEG-5; 06 com `integration_sandbox_captures` confirma SEG-1 para quem tem a regra.
- **07:** só `instancia_sem_usuarios` (`executar_dispatcher_agora` já é conhecido).
- **08:**
  - `anon=f` em todas, menos `instancia_sem_usuarios`.
  - Da segunda (`internal_cron_secret`) até `webhook_negocio_json`, as que só o servidor usa, com `authenticated=f`.
  - As que o app chama com login, com `olha_login=t` e `olha_org=t`. `buscar_conhecimento` recebe a empresa por parâmetro e precisa de `olha_org=t`.
  - As de configuração (`criar_chave_*`, `desfazer_importacao`, `definir_conta_de_notificacoes`, `reorder_pipeline_stages` e `set_default_pipeline`) com `olha_admin=t`.
- **10:** `is_approved=t` e `is_active=t` em `current_org_id` ou `user_belongs_to_org`. Se der `f`, SEG-3 está confirmado.
- **11:** `dominio=t`, se a restrição de domínio precisa valer de verdade.
- **13:** se `esperando_ja_com_empresa` for maior que 0 e a linha 10 der `f`, essas contas já leem o CRM.
- **16 e 17:** `avatars` público (conhecido) e os outros privados. Toda regra dos arquivos compara o primeiro pedaço do caminho com a empresa (ou com o usuário, no `avatars`).
- **19:** `0 de 12`.
- **21:** `capturas_com_chave_no_cabecalho=0`. Se for maior, já existem segredos guardados na sandbox: apagar as capturas e trocar as chaves.
- **22:** tudo 0. Em produção, `api_base` preenchido é sinal de SEG-1 ou SEG-2 em uso.
- **23:** o corpo da função. Diz se ela já confere o papel de quem chama, o que decide se ela pode ficar só para o admin.

## Resultado da consulta (20/11, 12:38, no original)

O Pedro rodou a consulta no editor de SQL do original. O que ela mostrou:

- **SEG-1 tem um caminho pelo banco.** `calendar_integrations` deixa a pessoa gravar a própria linha (`calendar_integrations_own`), e o `authenticated` grava `api_base` e `grant_id` (05). O `_shared/nylas.ts` usava o `api_base` gravado sem conferir: quem é da equipe e conectou a agenda mandava a chave do Nylas da empresa para um endereço dele. Com o `grant_id`, o mesmo caminho apagava o conector Google da empresa no Nylas ao desconectar (`x/../../connectors/google`). Fechado na PR `fix/seguranca-segredos`: o servidor só usa o `api_base` gravado se for a sandbox (agenda e voz), e todo id que entra no caminho da API passa por `_shared/caminho.ts` (escapado, sem "." nem "..").
- **SEG-3 provável.** `current_org_id` olha a aprovação e a conta ativa; `user_belongs_to_org`, `has_role` e `org_admin` não citam nenhuma das duas (10). Quase todas as regras usam `user_belongs_to_org`. Há 1 conta esperando aprovação e já ligada à empresa (13), porque o `assign_default_org` grava a empresa sem olhar a aprovação (11). Falta o corpo das funções (consulta 2): se `user_belongs_to_org` não passa por `current_org_id`, essa conta já lê o CRM pelo REST.
- **SEG-4 depende de um gatilho.** A pessoa grava o próprio perfil (`Users update own profile`), e o `authenticated` grava `is_approved`, `crm_role`, `org_id`, `is_active`, `manager_id` e `assigned_channels` (05). Existe o gatilho `profiles_prevent_privilege_escalation` (15); a consulta 2 mostra o que ele barra.
- **`executar_dispatcher_agora`: risco baixo.** O corpo recusa quem não é admin (`has_role`), confere a lista de dispatchers e tem `search_path` fixo (23). A migration da PR `fix/seguranca-permissoes` tira o `anon` como tranca a mais.
- **Sem segredo guardado e sem endereço trocado:** a sandbox não tem sessão nem captura (21), nenhum `api_base` está preenchido e nenhum webhook ou ERP está sem https (22).
- **Para a próxima PR de banco:**
  - quem é da equipe lê `voice_agents.webhook_secret` (06 e a regra `voice_agents_read`);
  - a pessoa lê os próprios tokens do Gmail e do Google pelo REST (06), que a tela não pede mais;
  - os 3 buckets não têm limite de tamanho nem de tipo (16), e o `avatars` é público;
  - `Admins read all profiles`, `Admins update all profiles` e `Admins manage roles` olham o papel e não a empresa (04). Numa cópia com uma empresa só, não muda nada.
- **Sem achado:** RLS em todas as tabelas (01), views com `security_invoker` (02), só o `avatars` aberto sem login (03), nenhuma função `security definer` sem `search_path` (09), cofre fechado (18), nenhum agendamento com chave (19) e tempo real sem tabela sem RLS (20).
- **07 lista 61 funções que o `anon` executa.** A maioria é gatilho, que não dá para chamar pela API. As outras estão na consulta 2.

## Resultado da consulta 2 (20/11, 14:00, no original)

- **SEG-3 não se confirma.** `user_belongs_to_org` é `_org_id = current_org_id()`, e `current_org_id` só devolve a empresa com `is_approved` e `is_active`. Conta esperando aprovação ou desativada não lê nem grava nada da empresa pelo REST. O `assign_default_org` grava a empresa em todo perfil novo, mas isso não abre nada. O item 10 da primeira consulta deu `f` porque procurava as palavras no corpo de `user_belongs_to_org`, que chama `current_org_id`.
- **SEG-4 quase todo barrado.** O gatilho `prevent_profile_privilege_escalation` recusa, para quem não é admin, mudança em `crm_role`, `is_approved`, `is_active`, `org_id` e `manager_id`. Sobra `assigned_channels`, que é filtro da tela (a regra das conversas é por empresa): a pessoa troca os próprios canais pelo REST e só muda o que ela mesma vê.
- **Achado novo: `buscar_conhecimento` sem login.** Ela só confere a empresa quando `auth.uid()` não é nulo. Sem login, com a chave pública e o id da empresa, qualquer um lia a base de conhecimento da IA. Fechado pela migration `20261120120000_funcoes_so_com_login` (PR `fix/seguranca-permissoes`): sai do `anon` e do `public`; o app chama logado, e as functions, com o service role.
- **Para depois:**
  - `gravar_documento_conhecimento` aceita qualquer pessoa aprovada da empresa, não só o admin. A tela é de Configurações (só admin). Alinhar o servidor pede trocar o corpo da função, numa migration própria.
  - `has_role` não olha `is_active`: o admin desativado continua admin nas regras que usam só `has_role`. Rejeitar ou desativar bloqueia o login, então vale até o token vencer.
  - `consumir_cota_assistente`, `contas_de_canal`, `criar_chave_*`, `definir_conta_de_notificacoes`, `desfazer_importacao` e `gravar_documento_conhecimento` conferem login e empresa ou papel. `instancia_sem_usuarios` é aberta de propósito (primeiro acesso).
- **Das 61 funções que o `anon` executa (item 07),** só 14 não são gatilho. Fora a `buscar_conhecimento`, nenhuma faz nada sem login.

## Consulta 2 (20/11): o corpo das funções

Também só leitura. Mostra o corpo das funções que decidem quem lê o quê e de toda função `security definer` que o `anon` executa e que não é gatilho. Chave escrita no corpo sai como `<chave oculta>`. A sintaxe foi conferida no PGlite.

```sql
select p.proname as funcao,
  pg_get_function_identity_arguments(p.oid) as argumentos,
  pg_get_function_result(p.oid) as devolve,
  has_function_privilege('anon', p.oid, 'execute') as anon_executa,
  regexp_replace(regexp_replace(pg_get_functiondef(p.oid), 'eyJ[A-Za-z0-9._-]{10,}', '<chave oculta>', 'g'), 'sb_(secret|publishable)_[A-Za-z0-9_-]+', '<chave oculta>', 'g') as corpo
from pg_proc p
where p.pronamespace = 'public'::regnamespace
  and p.prokind = 'f'
  and (
    p.proname in ('user_belongs_to_org', 'current_org_id', 'has_role', 'org_admin', 'assign_default_org', 'prevent_profile_privilege_escalation', 'handle_new_user')
    or (p.prosecdef and has_function_privilege('anon', p.oid, 'execute') and p.prorettype <> 'trigger'::regtype)
  )
order by p.proname, 2
```

acoes_com_efeito: []
