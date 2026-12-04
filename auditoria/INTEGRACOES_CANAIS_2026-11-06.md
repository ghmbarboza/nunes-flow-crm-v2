# Auditoria das integrações de canal — Evolution, Meta e Zernio (06/11/2026)

Código das edge functions, hooks e telas conferido contra a documentação oficial de cada provedor e contra o que se espera de segurança (segredos, autenticação das functions, assinatura de webhook, exposição no navegador). Só código e documentação: o banco deste projeto vive no Lovable Cloud e não foi consultado — o que depende dele está em "Não verificável daqui".

Docs usadas: Evolution v2 (`doc.evolution-api.com/v2`: create-instance, instance-connect, fetch-instances, connection-state, webhook/set, send-text, configuration/webhooks, env), Meta (`developers.facebook.com/docs/whatsapp/cloud-api` + `graph-api/webhooks/getting-started` + changelog de versões), Zernio (`docs.zernio.com`: quickstart, webhooks, webhooks/inbox, create/update/get-webhook-settings, accounts/list-accounts, profiles, multi-tenant, connecting-accounts, error-handling, api-keys).

## Resumo

| | Antes | Depois (este PR) |
|---|---|---|
| **Chaves no navegador** | `select("*")` em `evolution_configs`, `meta_configs` e `zernio_configs` levava api_key/webhook_token, access_token/app_secret e api_key/webhook_secret ao cache do app e à aba Network de todo admin | Cliente lista só colunas sem segredo (`COLUNAS_*`); migration revoga o SELECT das colunas de segredo para `authenticated` |
| **Quem pode configurar** | `meta-verify`, `evolution-connect` e `evolution-list-instances` aceitavam qualquer membro logado | Só admin (como já era em `zernio-*`) |
| **Chave validada antes de guardar** | Meta sim; Evolution só se a tela testasse; Zernio gravava e só depois registrava o webhook | Os três validam no provedor antes de gravar; Zernio confere também que o Profile ID pertence à chave (`GET /profiles`) e Meta que o número pertence ao WABA (`GET /{waba}/phone_numbers`) |
| **Webhook da Evolution** | Instância achada pelo NOME (repete entre orgs; `maybeSingle` derrubava as duas); instância desligada seguia recebendo; grupos/status viravam leads | Achada pelo token (header `x-webhook-token` ou `?token=`), 401 uniforme, `is_active` respeitado, só JID `@s.whatsapp.net` |
| **Reentregas** | Nenhum webhook deduplicava: reentrega virava mensagem repetida e resposta repetida da IA | Dedup por `provider_message_id` nos três (`mensagemJaRegistrada`) |
| **200 rápido** | Meta e Evolution baixavam mídia e transcreviam antes de responder | Mensagem gravada em linha; mídia, transcrição, lead score e IA depois do 200 (`EdgeRuntime.waitUntil`) |
| **Status de entrega (Meta)** | `statuses` e `errors` ignorados: enviada ficava "sent" para sempre | sent/delivered/read/failed aplicados sem regredir; erros com `code` no log |
| **Tipos de mensagem (Meta)** | Só texto, botão, lista e áudio; foto/documento/vídeo/figurinha/localização/contato/`unsupported` sumiam | Todos gravados (mídia pelo mesmo caminho do áudio) |
| **Timeouts** | Quase nenhuma chamada a provedor tinha `AbortSignal.timeout` | 10 s controle, 15 s envio, 30 s mídia |
| **SSRF / proxy** | `server_url` aceitava http, IP interno, `/manager`; corpo do servidor refletido na tela; nome da instância interpolado cru na rota | https obrigatório, rede interna recusada, `/manager` removido no servidor, nome validado e codificado, erro mapeado por status (corpo só no log) |
| **Graph API** | `v21.0` em 7 lugares (vence 21/01/2027) | Uma constante (`GRAPH_VERSION`, `GRAPH_API`) em `_shared/canal.ts`, `v24.0` (até 18/02/2028) |
| **Zernio multi-org** | Webhook casado só pela URL: duas orgs na mesma equipe sobrescreviam o secret uma da outra; `_id` depreciado no PUT | Um webhook por profile (`profileIds`, nome `FlowCRM <profile>`), `webhookId` |
| **Zernio conta desligada** | Seguia enviando e recebendo | `is_active` respeitado em `montar` e no webhook |
| **Download de mídia** | Qualquer URL do payload era baixada | Só https público, 30 s, 50 MB |

## Evolution

### Corrigido
- **Admin obrigatório** em `evolution-connect` e `evolution-list-instances` (um membro podia apontar a instância da org para um servidor dele). `evolution-sync-status` segue aberto a membros, mas só para instâncias da própria org.
- **Webhook achado pelo token** (`evolution-webhook`): `x-webhook-token` ou `?token=`, comparação em tempo constante, nome da instância conferido depois; token ausente/errado/desconhecido = o mesmo 401 (sem oráculo de nomes); `is_active=false` → 200 e nada gravado. O `evolution-connect` passa a mandar o token também em `webhook.headers` (servidores que suportam deixam de expor o segredo em logs de URL; o `?token=` segue por compatibilidade) e falha se o servidor gravou `byEvents=true` (quebraria a URL).
- **Dedup** por `key.id` antes de mexer em contador/conversa; **insert conferido** (falha → 500 para reentrega, agora segura).
- **200 antes do trabalho lento**: mensagem gravada em linha; download, transcrição, lead score e IA em `waitUntil`. A janela de agrupamento da IA (8 s) continua valendo.
- **Só conversa 1:1**: `@g.us`, `status@broadcast`, `@newsletter` e `@lid` não viram contato/negócio; `groupsIgnore: true` no create.
- **Endereço e nome**: `normalizarServidor` (https, sem rede interna, sem `/manager`, sem credencial na URL), nome `^[A-Za-z0-9_.-]{1,64}$`, `encodeURIComponent` em toda rota (`_shared/evolution.ts`).
- **QR**: só `base64` é imagem; `code` (string crua do pareamento) não é mais tratado como PNG.
- **Timeouts** em todas as chamadas (controle, envio, mídia); 404 no `connectionState` marca a instância como desconectada com o motivo; 5xx do servidor vira 502; corpo do servidor só no log.
- **Envio**: `content` validado (string, ≤ 4096); enviada-mas-não-gravada devolve 200 com aviso (antes devolvia 500 e o agente reenviava); `base64: false` no webhook (mídia já é baixada pelo endpoint próprio); número da listagem sem `@s.whatsapp.net`.

### Conferido e certo
Header `apikey`; rotas `/instance/create`, `/instance/connect`, `/instance/fetchInstances`, `/instance/connectionState`, `/webhook/set` + `/webhook/find`, `/message/sendText`; corpo do create (`instanceName`, `qrcode`, `integration: WHATSAPP-BAILEYS`); eventos `MESSAGES_UPSERT`/`CONNECTION_UPDATE`/`QRCODE_UPDATED`; só `open`/`close` mudam o estado; `qr_code` limpo ao conectar; token do webhook de 64 hex reaproveitado na reconexão; mídia baixada pelo servidor com a chave e guardada por path (não URL pública); `api_key` nunca volta em resposta; isolamento por org no sync e no envio.

### Fica para depois
- Guardar a chave **de instância** (`hash` do create) para o dia a dia e descartar a global — a doc não confirma que a chave de instância autoriza `/webhook/set` e `/message/sendText`; validar no servidor antes.
- Mover `api_key` para o Vault (o projeto já faz isso para IA/ElevenLabs em `store-api-key`).
- "Desligar" a conta deveria também desligar o webhook no servidor (`/webhook/set` com `enabled:false`).

## Meta (WhatsApp Cloud API)

### Corrigido
- **Admin obrigatório** em `meta-verify`.
- **Número ↔ WABA**: além do `GET /{phone_number_id}`, `GET /{business_account_id}/phone_numbers` precisa listar o número — um Business Account ID errado era aceito e só explodia na hora dos templates. Ids validados como numéricos.
- **Webhook**: dedup por `message.id`; `statuses[]` (sent/delivered/read/failed, sem regredir) e `value.errors[]` tratados; `image`/`document`/`video`/`sticker`/`location`/`contacts`/`interactive.button_reply`/`unsupported` gravados; `is_active` respeitado; `limit(1)` em vez de `maybeSingle` (número repetido em duas orgs não derruba a entrega); 200 antes do trabalho lento.
- **Envio**: `code`/`error_data.details` da Meta no log e na resposta; 131047 (janela de 24 h) e 131026 (número sem WhatsApp) com mensagem própria; `content` validado; enviada-mas-não-gravada → 200 com aviso; timeout.
- **Erros genéricos** nos `catch` (nada interno vai para a tela).
- **Versão**: `GRAPH_VERSION = v24.0` centralizada.

### Conferido e certo
Verificação GET (`hub.mode`, `hub.verify_token` da org, `hub.challenge` em texto, 403 caso contrário); assinatura `X-Hub-Signature-256` = HMAC-SHA256 do corpo BRUTO com o App Secret da instância, tempo constante, nada gravado antes de bater; mídia via `GET /{media_id}` + download com Bearer; `meta-verify` grava só após sucesso e nunca devolve token/secret; `POST /{phone_number_id}/messages` com `messaging_product: "whatsapp"`; `provider_message_id` = `messages[0].id`; org da conversa conferida no envio; janela de 24 h coberta por `send-template-message`.

### Fica para depois
- `whatsappOrg.ts` presume template de notificação com exatamente uma variável e idioma `pt_BR`; usar `listarTemplates` + `corpoMeta` para montar o corpo.
- Índice único em `meta_configs.phone_number_id` (hoje a chave é `org_id + phone_number_id`).
- RLS: escrita em `meta_configs` pelo cliente deveria ficar restrita a `is_active`/`display_name` (credencial só pelo `meta-verify`).

## Zernio

### Corrigido
- **Credenciais validadas de verdade**: Profile ID no formato `ObjectId` (24 hex); `GET /profiles` prova a chave e exige que o profile pertença à equipe (um profile de outra equipe era aceito com lista vazia e gravado como `active`); 400/401/403 (`required_group`)/429 (`Retry-After`) com mensagens próprias.
- **Um webhook por profile** (`profileIds`), nome `FlowCRM <profile>`, `webhookId` no PUT (`_id` é alias depreciado); webhook antigo do CRM sem profile é adotado.
- **Webhook**: org pelo `account.profileId` OU `profiles[0].id` (os dois formatos da doc); dedup por `message.id`; conta desligada ignorada; `limit(1)` no profile; log sem PII (só as chaves do anexo).
- **Conta desligada não envia** (`montar` em `_shared/canal.ts` passa a olhar `is_active` também para Zernio).
- **Envio** com `Idempotency-Key` (UUID por resposta, como a doc pede), `encodeURIComponent` no id da conversa, timeout, erro do Zernio (`error`) sem corpo cru.
- **Só plataformas de inbox** viram conta de canal (`PLATAFORMAS_DE_INBOX`: instagram, facebook, telegram, whatsapp, sms, rcs, twitter, bluesky, reddit, slack, tiktok, imessage); contas só de publicação (LinkedIn, Pinterest, YouTube…) não aparecem em Canais.
- **`redirect_url`** do login só para a origem do próprio app (antes aceitava qualquer URL).
- **Tela**: a aba do login abre no clique (depois do `await` o navegador bloqueava o popup); popup bloqueado cai no redirecionamento da própria aba; config salva cai direto em "canais"; placeholder `sk_…`; tutorial com a URL certa e o passo do Profile ID; function não publicada vira mensagem clara.
- **Download de mídia** (`baixarBinario`, usado por Meta e Zernio): só https público, 30 s, 50 MB — o `webhook_secret` nunca mais chega ao navegador, mas mesmo quem o tivesse não faria a function baixar uma URL interna.

### Conferido e certo
Base `https://zernio.com/api/v1` + `Authorization: Bearer`; `GET /accounts?profileId=`; `GET/POST/PUT /webhooks/settings` com `name/url/secret/events/isActive`; assinatura `X-Zernio-Signature` = HMAC-SHA256 hex do corpo bruto, tempo constante, nada gravado antes; `POST /inbox/conversations/{id}/messages` com `accountId` + `message`; `GET /connect/{platform}?profileId=&redirect_url=` → `authUrl`; `zernio-verify` só grava com chave e webhook aceitos; `novoSecret()` com 244 bits; nenhuma function devolve `api_key`/`webhook_secret`.

### Fica para depois
- Duas verificações simultâneas (duas abas) ainda podem criar dois webhooks (lock por org via RPC).
- Dedup por `id` do EVENTO (`X-Zernio-Event-Id`) para `conversation.started` e status, além do `message.id`.
- A doc não expande `ListedAccount`, `attachments[].payload` nem diz se a `url` de mídia do WhatsApp é absoluta — assumido como hoje.

## Transversal

- **Functions sem usuário** (`*-webhook`) provam a origem sozinhas (token/assinatura) porque a Lovable publica tudo com `verify_jwt=false` (`_shared/seguranca.ts`); as de usuário validam o JWT com `auth.getUser` e, agora, o papel admin onde cabe. CORS `*` com Bearer (sem cookies) é aceitável.
- **Service role** só em `Deno.env` das functions; nunca no cliente.
- **Migration `20261106120000_credenciais_so_no_servidor.sql`**: revoga o SELECT de tabela de `authenticated`/`anon` em `evolution_configs`, `meta_configs`, `zernio_configs` e concede coluna a coluna sem as de segredo. UPDATE/INSERT ficam como estavam. Reverter: `GRANT SELECT ON … TO authenticated`.

## Não verificável daqui (conferir no Lovable Cloud)

1. Policies RLS e grants reais das três tabelas (o repo só tem a migration de receitas); se membro comum lê as linhas, a exposição anterior era **crítica** — aplicar a migration resolve dos dois jeitos.
2. `verify_jwt` de cada function no deploy (os webhooks precisam estar públicos; as demais se protegem sozinhas).
3. Índices únicos: `conversation_messages(org_id, provider_message_id)` (a dedup é por consulta; o índice fecharia a corrida), `evolution_configs(org_id, instance_name)`, `meta_configs.phone_number_id`, `zernio_configs.profile_id`.
4. Expressão default de `meta_configs.webhook_verify_token` (esperado ≥ 128 bits de entropia).
5. Bucket `whatsapp-media` privado (o código usa path + URL assinada, mas o desenho inicial criava `public = true`).

## Depois do deploy (checklist)

- Publicar TODAS as functions tocadas: `evolution-connect`, `evolution-list-instances`, `evolution-sync-status`, `evolution-webhook`, `evolution-send-message`, `meta-verify`, `meta-webhook`, `meta-send-message`, `zernio-verify`, `zernio-register-webhook`, `zernio-list-accounts`, `zernio-connect-channel`, `zernio-send-message`, `zernio-webhook`, `ai-reply`, `campaign-dispatcher`, `followup-dispatcher` e as que importam `_shared/canal.ts`, `_shared/audio.ts`, `_shared/conversa.ts` (o deploy da Lovable publica o conjunto).
- Aplicar a migration e abrir Configurações › Canais: a lista carrega, "Desligar/Religar" funciona (UPDATE continua liberado).
- Evolution: conectar com a chave global → QR → parear; mandar "oi" do celular; mandar foto e áudio; responder pelo inbox. Um servidor `http://` é recusado (se precisar em desenvolvimento: `EVOLUTION_PERMITIR_HTTP=true` nos secrets).
- Meta: verificar com WABA errado (recusa com a mensagem do WhatsApp Manager); com o certo, cadastrar o webhook no painel; mandar texto, foto e documento; conferir que a enviada muda para "delivered/read".
- Zernio: Profile ID de outra equipe é recusado; com o certo, "Verificar e conectar" cria um webhook `FlowCRM <profile>` no painel do Zernio; conectar um canal (a aba abre no clique) e clicar em Atualizar.
- `npm run test:hard` (e2e/hard): os specs de Evolution/Meta/Zernio usam a sandbox e o caminho de erro contra a API real; o de Meta insere `meta_configs` direto — com a migration isso exige `SUPABASE_SERVICE_ROLE_KEY` no ambiente do teste (já é o padrão quando existe).
