# Receitas de integração (v1 e v2)

Contrato para o FlowCRM entregar eventos a **qualquer ferramenta com API documentada**, sem código novo por destino.
Configuração pela tela: **Configurações > Integrações > Webhooks**, destino com formato **Receita**.

Status: implementado (executor, dispatcher, tela e hard smoke — ver "Onde está cada parte"). O autosserviço com o agente dentro do produto é o **Studio de integração** (STUDIO_INTEGRACAO.md). Na tela ele se chama **Implementação** (`/integracoes/implementacao`; o endereço antigo `/integracoes/studio` leva para o novo). No código e na documentação técnica o nome interno continua Studio (`integration-studio`, `_shared/studio.ts`, `origem = 'studio'`).

**v2 (novembro de 2026):** a mesma receita (`versao: 1`) passa também a **ler** o sistema do cliente (clientes, produtos, estoque), página por página, para a jornada "conectar o sistema da empresa" (sincronização e conferência na function `conexao`). Ganhou ainda a autenticação `corpo`, o token OAuth guardado, `credenciais_em`, `headers_token`, `headers_api`, `limites.por_segundo`, `tratar_resposta`, funções novas e o `motivo` de cada falha. Toda receita v1 continua válida e roda igual.

## Por que

Hoje a saída do CRM tem dois caminhos:

| Caminho | O que faz | O que falta para "qualquer ferramenta" |
|---|---|---|
| `webhook-dispatcher` (WEBHOOKS.md) | Entrega o envelope FlowCRM assinado, com fila, retry (1 min a 12 h), reenvio, Testar e log. Um destino pode trocar o formato (`painel_preditivo`), convertido em `_shared/painelPreditivo.ts`. | Cada formato novo é código. O destino recebe um POST só, no nosso formato ou num formato fixo. |
| `erp-outbound` | Mapeamento plano (campo canônico → campo do ERP) com Bearer, Basic ou chave em header. | Sem retry, sem fila própria, uma URL por organização, um POST por evento, sem buscar antes de criar. |

Uma **receita** é um JSON que descreve autenticação, passos HTTP e mapeamento. O `webhook-dispatcher` executa receitas como um terceiro formato (`receita`), herdando fila, retry, reenvio, Testar e log. Quem escreve a receita é o agente de integrações, a partir da documentação da ferramenta, ou uma pessoa; o schema valida antes de salvar. Receita é dado: dá para revisar, versionar, testar e corrigir em lote. Código gerado por IA e publicado no projeto do cliente, não.

## Onde encaixa

- `webhook_endpoints.format = 'receita'` e nova coluna `recipe jsonb` (validada pelo schema no salvamento).
- `webhook_deliveries.trace jsonb`: o passo a passo da última tentativa (método, URL, status, trecho da resposta, capturas), **sem secrets nem headers de autenticação**.
- `_shared/receita.ts`: executor puro, como `painelPreditivo.ts`, testado no vitest; o `fetch` entra por parâmetro para o teste simular o destino.
- `enviar()` no `webhook-dispatcher` passa a ter três ramos: `flowcrm`, `painel_preditivo`, `receita`.
- Secrets nunca ficam na receita. A receita referencia um **serviço do Vault** (`get_org_api_key(org, serviço)`, o mesmo mecanismo de Resend, Google e ElevenLabs) ou uma **conexão** existente em `crm_connections` (Pipedrive, HubSpot, Kommo, Agendor, RD Station, Salesforce, com o refresh de token que `crm-connect` já faz).
- `erp-outbound` continua como está para quem já usa. Destino novo usa receita.

## Formato da receita

```json
{
  "versao": 1,
  "nome": "Tiny ERP · cliente e pedido",
  "base_url": "https://api.tiny.com.br/api2",
  "auth": { "tipo": "api_key", "em": "query", "nome": "token", "segredo": "tiny" },
  "eventos": {
    "deal.won": [ { "...passo..." : "" } ],
    "contact.updated": [ { "...passo..." : "" } ]
  },
  "teste": { "evento": "deal.won", "data": { "deal": { "...": "" }, "contact": { "...": "" } } },
  "leituras": { "clientes": { "...leitura...": "" } },
  "limites": { "timeout_ms": 10000, "por_segundo": 3 }
}
```

| Campo | Obrigatório | O que é |
|---|---|---|
| `versao` | sim | Sempre `1` nesta versão. O executor recusa versões que não conhece. |
| `nome` | sim | Nome da receita, mostrado na tela e no log. |
| `base_url` | não | Prefixo das URLs relativas dos passos. HTTPS obrigatório. |
| `auth` | sim | Como autenticar (tabela abaixo). `{ "tipo": "nenhuma" }` para destinos sem autenticação. |
| `eventos` | sim | Mapa `evento → lista de passos`. Os eventos assinados pelo destino (`webhook_endpoints.events`) precisam existir aqui; evento sem passos é entregue como "não enviado", igual ao Painel Preditivo com `deal.lost`. Pode ser `{}` quando há `leituras` (sistema que só "vê"). |
| `teste` | com eventos | Evento e `data` de exemplo usados pelos botões Prévia e Testar. Numa receita só de leituras, opcional. |
| `leituras` | não | Mapa `área → leitura` (`clientes`, `produtos`, `estoque`; `pedidos` o tipo já aceita, a tela ainda não mostra). Ver "Leituras". |
| `limites` | não | `timeout_ms` por requisição (padrão 10000, máximo 30000). `por_segundo`: chamadas por segundo que o sistema aceita na mesma conta (0,1 a 50; Bling: 3); a leitura espera `1000 / por_segundo` ms entre as chamadas. |

## Autenticação

| `tipo` | Campos | O que o executor faz |
|---|---|---|
| `nenhuma` | | Nada. Só para destinos que validam por outro meio (assinatura, IP, URL secreta). |
| `api_key` | `em` (`header` ou `query`), `nome`, `segredo`, `prefixo` (opcional) | Lê o segredo no Vault e manda em `nome`, com `prefixo` na frente se houver (`"prefixo": "Token "`). |
| `bearer` | `segredo` | `Authorization: Bearer <segredo>`. |
| `basic` | `segredo` | O segredo guarda `usuario:senha`; vai em `Authorization: Basic`. |
| `oauth2_client_credentials` | `token_url`, `segredo`, `scope` (opcional), extras OAuth | O segredo guarda JSON `{ "client_id", "client_secret" }`. Pede o access token antes do primeiro passo e usa como Bearer. O token vale só nesta entrega (numa leitura, para as páginas da mesma chamada); não é guardado. |
| `oauth2_refresh` | `token_url`, `segredo`, extras OAuth | O segredo guarda JSON `{ "client_id", "client_secret", "refresh_token" }` e, depois da primeira renovação, `access_token` e `expira_em` (ISO). Num sistema do catálogo com "Entrar com o sistema" (o Bling), o segredo tem o mesmo formato: o `client_id` e o `client_secret` são do aplicativo do próprio cliente (ver "Credenciais do aplicativo" abaixo). **Token guardado:** com mais de 5 min de validade, usa o guardado sem pedir token (o Bling bloqueia o IP por 60 min com 20 pedidos de token em 60 s). Senão renova e regrava `{ ...cred, refresh_token: novo ?? antigo, access_token, expira_em: agora + expires_in − 60 s }`. Renovação recusada (400/401): relê o segredo na hora e, se o `refresh_token` ainda for o mesmo, espera ~1,5 s e relê até mais 2 vezes (outra entrega pode ter renovado e ainda não gravado); usa o token novo, ou renova uma vez com o `refresh_token` relido. Se ainda for o mesmo, ver "Freio do pedido de token" abaixo. **401 com o token guardado** (o sistema invalidou antes do `expira_em`): renova à força uma vez e repete o passo (ou a página) uma vez; só um 2º 401 é `chave_recusada`. |
| `conexao` | `connection_id` | Reaproveita as credenciais de uma conexão de `crm_connections`; o adaptador do provedor monta os headers. |
| `corpo` | `segredo`, `campos` | A chave vai **dentro do corpo** de toda requisição (Omie: `app_key` e `app_secret` no JSON; Tiny: `token` no formulário). O segredo guarda um JSON; `campos` é `{ "campo_no_corpo": "chave_no_cofre" }`. Os campos entram **depois** de montar o corpo (a expressão nunca vê a chave), com as pontas sem espaço. Só vale com passos que têm corpo objeto em `json` ou `form` (GET não); o corpo da receita não pode usar um campo da autenticação. Campo que falta no cofre = `receita_invalida`, sem requisição. No trace e na prévia os campos saem como `***`. |

Extras OAuth (`oauth2_client_credentials` e `oauth2_refresh`), para o Bling:

| Campo | O que faz |
|---|---|
| `credenciais_em` | `"corpo"` (padrão): `client_id` e `client_secret` no corpo do pedido de token. `"header"`: no header `Authorization: Basic base64(client_id:client_secret)`, e o corpo leva só `grant_type` e `refresh_token`. |
| `headers_token` | Headers fixos do pedido de token (`{ "enable-jwt": "1" }`). Texto fixo, sem expressão; os headers de autenticação e de destino são recusados (lista abaixo). |
| `headers_api` | Headers fixos de toda chamada da API (não do `/token`). Mesmas regras. |

O `segredo` é o **nome do serviço** no Vault da organização (`get_org_api_key`), cadastrado pela tela de Integrações como os outros. A tela de receita só pede o valor e grava; a receita guarda o nome.

**Freio do pedido de token** (o Bling bloqueia o IP de saída, que é o mesmo para todas as orgs, por 60 min com 20 pedidos de token em 60 s):

- **Marca de recusa no segredo.** A 1ª recusa (400/401 no `/token`, depois das releituras) grava `renovacao_suspeita: { rt: sha256(refresh_token), em }` e devolve `motivo: "outro"`, **não definitivo** (o dispatcher tenta de novo em 1 min). Enquanto a suspeita tem menos de 60 s, nenhuma chamada pede token. Uma 2ª recusa com o mesmo `refresh_token`, mais de 60 s depois, grava `renovacao_recusada: sha256(refresh_token)`: daí em diante é `chave_recusada`, definitiva, **sem chamar o sistema**, até o "Entrar com o {sistema}" gravar um segredo novo (sem as marcas). A marca guarda o resumo SHA-256, nunca o token. A mesma memória fica no isolate, então um cofre que não grava (sem `gravarSegredo`, ou gravação que falhou) também não repete o pedido; sem `gravarSegredo` a recusa é `chave_recusada` na hora.
- **Teto por host.** `Dependencias.reservarPedidoDeToken?: (chave: string) => Promise<boolean>`, chamado antes de todo pedido de renovação (`oauth2_refresh`) com `chave` = host do `token_url` (`api.bling.com.br`). O `oauth2_client_credentials` fica fora do teto: ele não guarda token e pede um a cada chamada, e um teto dividido por todas as orgs recusaria entregas sem chamar o sistema. `false` → `motivo: "pediu_espera"`, `definitivo: false`, sem chamar o sistema. Os chamadores ligam à RPC `reservar_pedido_de_token(_chave, 10, 60)` (10 por 60 s, no banco, porque o dispatcher, a `conexao` e a `conexao-oauth` dividem o IP). Sem a dependência, ou se ela lançar, segue sem teto e registra no log.
- **Token novo que não foi gravado.** `gravarSegredo` lança no erro; o executor tenta mais uma vez e, se falhar de novo, o resultado leva `aviso: "renovacao_nao_gravada"` (em `executarEntrega`, `lerPagina` e `conferir`). A chamada em curso usa o token novo; a próxima pode falhar, porque o sistema já invalidou o `refresh_token` antigo. O dispatcher registra o código no log; a `conexao` grava em `ultimo_erro`: "Não deu para guardar a autorização nova do {sistema}. Entre com o {sistema} de novo em Configurações › Integrações."

O login do usuário (authorization code) não é da receita: na jornada de conexão, a function `conexao-oauth` troca o código e grava `{ client_id, client_secret, refresh_token, access_token, expira_em }` no cofre; daí em diante a receita usa `oauth2_refresh`. Fora dela, o cliente cola o `refresh_token` ou usa uma conexão já feita.

**Credenciais do aplicativo** (achado OAUTH-3, revisto na conexão universal, 11/11/2026). Num sistema que só aceita "Autorizar" (o Bling), o aplicativo é do próprio cliente: o admin cria o aplicativo no sistema, guiado pela tela, e cola o Client ID e o Client Secret na conversa. Os dois ficam no cofre da org (`conexao_<8hex>`), junto com os tokens. Nenhum segredo de projeto entra nisso: não existem mais `BLING_CLIENT_ID` nem `BLING_CLIENT_SECRET`. O `finalizar` da `conexao-oauth` lê as credenciais do cofre, troca o código e grava os cinco campos (`client_id`, `client_secret`, `refresh_token`, `access_token`, `expira_em`), mesclados, sem perder o `client_id` e o `client_secret`. Daí em diante a renovação usa o que está no cofre, como em qualquer `oauth2_refresh`. A receita continua sem poder mandar a chave para outro endereço: o `preparar` da `conexao` só aceita receita com os hosts do cartão do catálogo, ou assinada para a conexão fora dele (STUDIO_INTEGRACAO.md). Desconectar apaga o Client ID e o Secret junto com o acesso; para religar, o cliente cola de novo.

A dependência `Dependencias.credenciaisDoProjeto?: (tokenUrl) => { client_id, client_secret } | null` continua no executor, opcional, mas nenhuma function a liga mais (o `webhook-dispatcher` e a `conexao` deixaram de passar). Sem ela, vale o de sempre: `client_id`, `client_secret` e `refresh_token` no cofre, e nada sai dele. Uma conexão do Bling feita antes de 11/11/2026, com o aplicativo do projeto, só tem os tokens no cofre e deixa de renovar: é preciso conectar de novo, com o aplicativo do cliente.

Os headers `Authorization`, `Cookie`, `Proxy-Authorization`, `Host`, `Forwarded`, `X-Forwarded-Host`, `Content-Length` e `Transfer-Encoding` são recusados em toda receita (`headers_token`, `headers_api`, o nome do `api_key` e os headers dos passos).

**Erro ao ler o cofre** (o banco não respondeu, não "segredo ausente") nunca vira "chave recusada": a falha é `motivo: "outro"` e não definitiva (a entrega tenta de novo). `lerSegredo` devolve `null` só quando o segredo não existe e **lança** quando não deu para ler.

## Passo

```json
{
  "id": "buscar_cliente",
  "metodo": "GET",
  "url": "/contatos.pesquisa.php",
  "query": { "pesquisa": "= $documento(evento.data.contact.document)", "formato": "json" },
  "headers": { "Accept": "application/json" },
  "corpo": { "nome": "= evento.data.contact.name" },
  "corpo_formato": "json",
  "quando": "= $exists(evento.data.contact.document)",
  "captura": { "cliente_id": "= resposta.retorno.contatos[0].contato.id" },
  "tratar": { "404": "continuar" },
  "idempotencia": "Idempotency-Key"
}
```

| Campo | Obrigatório | O que é |
|---|---|---|
| `id` | sim | Nome do passo, único na lista. Aparece no trace e nas capturas. |
| `metodo` | sim | `GET`, `POST`, `PUT`, `PATCH` ou `DELETE`. |
| `url` | sim | Absoluta (HTTPS) ou relativa à `base_url`. Pode ter expressões: `"= '/contacts/' & ctx.contato_id"`. |
| `query` | não | Parâmetros de query. Valores podem ser expressões. |
| `headers` | não | Headers extras. Não podem conter `Authorization` nem o header da chave: autenticação é só pelo bloco `auth`. |
| `corpo` | não | Corpo da requisição como modelo (objeto, lista ou string). Qualquer string que começa com `=` é expressão. |
| `corpo_formato` | não | `json` (padrão), `form` (`application/x-www-form-urlencoded`) ou `graphql` (`corpo` vira `{ "query", "variables" }`). |
| `quando` | não | Expressão booleana. Falsa: o passo é pulado e o trace registra "pulado". |
| `captura` | não | Mapa `nome → expressão` avaliado sobre `resposta` (corpo JSON da resposta) e `status`. Os valores entram em `ctx` para os passos seguintes. Captura que resulta em `null`, vazio ou indefinido **não entra** em `ctx`: assim `$exists(ctx.cliente_id)` responde "não achei" (no JSONata, `$exists(null)` seria verdadeiro). |
| `tratar` | não | O que fazer por status HTTP: `continuar` (segue para o próximo passo), `sucesso` (encerra a entrega como sucesso), `falhar` (encerra como falha definitiva), `tentar_depois` (agenda nova tentativa). Sem `tratar`, vale a regra padrão abaixo. |
| `tratar_resposta` | não | Expressão sobre `resposta` e `status` que devolve um dos quatro tratamentos ou `null`. Decide pelo **corpo** (o sistema que responde 200 com "limite de acessos" vira `tentar_depois`, motivo `pediu_espera`; 200 com erro vira `falhar`, motivo `recusou_dados`). `null` deixa valer `tratar` e a regra padrão. Outro valor, ou erro na expressão, é `receita_invalida`. |
| `idempotencia` | não | Nome do header de idempotência que a ferramenta aceita. O valor é `<id do evento>-<id do passo>`, estável entre tentativas. |

### Expressões

Qualquer string que começa com `=` é avaliada com **JSONata** sobre este contexto:

| Nome | Conteúdo |
|---|---|
| `evento` | O envelope do FlowCRM (`id`, `event`, `org_id`, `occurred_at`, `source`, `data`), igual ao de WEBHOOKS.md. |
| `ctx` | As capturas dos passos anteriores. |
| `agora` | Data e hora da tentativa em ISO 8601. `$now()` e `$millis()` devolvem esse mesmo instante (não a hora em que a expressão roda), então a reconstrução em "Ver o que foi enviado" mostra o que saiu. |
| `resposta`, `status` | Só dentro de `captura` e `tratar_resposta`: corpo (JSON) e status da resposta do passo. |

Funções além das nativas do JSONata (`$exists`, `$string`, `$number`, `$join`, `$map`, `$substring`, `$now`, `$fromMillis`...):

| Função | Resultado |
|---|---|
| `$telefone(v)` | Só dígitos; número brasileiro sem DDI ganha `55` (a mesma regra de `webhook-inbound`). Mais de 13 dígitos (dois números colados, `"(11) 3333-4444 / (11) 99999-8888"`) dá `null`. |
| `$documento(v)` | Só dígitos de CPF ou CNPJ. |
| `$dataBR(v)` | `DD/MM/AAAA` a partir de ISO. |
| `$padrao(v, p)` | `v` se existir e não for vazio; senão `p`. |
| `$centavos(v)` | Valor em reais vira inteiro em centavos. |
| `$dataISO(v)` | `dd/mm/aaaa[ hh:mm[:ss]]` (horário de Brasília) vira ISO com `-03:00` (`"05/11/2026 14:30"` → `"2026-11-05T14:30:00-03:00"`). ISO com fuso (`Z`, `±hh:mm`) passa como está; ISO **sem fuso** é horário de Brasília e ganha `-03:00` (`"2024-01-02 10:00:00"` → `"2024-01-02T10:00:00-03:00"`, `"2024-01-02"` → `"2024-01-02T00:00:00-03:00"`). Data que não existe (`30/02/2024`, `2024-02-30`), vazio e `null` dão `null`. |
| `$semHtml(v)` | Desfaz as entidades HTML numa passada só (o Omie devolve `"ALFA &amp; BETA"`, `&apos;`, `&#124;`). |
| `$numero(v)` | Número de um texto, sem adivinhar: vírgula e ponto juntos, o último é o decimal e o outro separa milhares de 3 em 3 (`"1.234,56"` e `"1,234.56"` → 1234.56); **um sinal só é sempre decimal** (`"1,5"` → 1.5; `"189.90"` → 189.9; `"1.234"` → 1.234, nunca mil e duzentos); vários do mesmo sinal são milhares (`"1.234.567"` → 1234567). `"R$"` e espaços saem. Vazio, `null`, forma fora dessas (`"1.23,4"`, `"1,2,3"`) ou o que não é número dá `null`. Para milhar com um ponto só, a receita usa a vírgula decimal (`"1.234,00"`). |

Expressões não enxergam secrets, variáveis de ambiente nem o banco. Só o que está na tabela acima.

O avaliador guarda cada expressão compilada (um `Map` por texto, `criarAvaliadorComCache`): a leitura avalia o `mapear` de cada item, e compilar a cada vez gastava ~12 vezes mais CPU. O relógio (`$now`, `$millis`) entra a cada avaliação num quadro só dela, então duas avaliações ao mesmo tempo não trocam o `agora`.

Duas pegadinhas do JSONata que a receita precisa respeitar: `$map` sobre uma lista de um item devolve o item solto, então uma lista que precisa continuar lista termina com `[]` (`$map(...)[]`); e `$exists` só responde "não" para o que **não está** no contexto, por isso a regra de captura nula acima.

## Execução de uma entrega

1. O dispatcher reivindica a entrega e carrega o destino. Formato `receita`: valida a receita pelo schema (receita inválida = falha definitiva com o erro no log, nunca uma requisição a mais).
2. Autentica conforme `auth` (lê o Vault, renova token se for o caso).
3. Executa os passos do evento **em ordem**. Para cada um: avalia `quando`; monta URL, query, headers e corpo; envia com o timeout da receita; registra no trace; avalia `captura`; aplica `tratar` ou a regra padrão.
4. Regra padrão por status: `2xx` segue; `429`, `5xx`, timeout e falha de rede são **temporários** (a entrega vai para nova tentativa com o mesmo backoff de hoje: 1 min, 5 min, 30 min, 2 h, 12 h); os demais `4xx` são **definitivos** (a entrega fica `failed` com o status e o começo da resposta). Status fora do padrão só muda com `tratar`.
5. Nova tentativa recomeça do **primeiro passo**. Por isso toda receita que cria registro precisa buscar antes, ou usar `idempotencia`: é o que impede cliente duplicado no segundo envio.
6. Sucesso é o último passo terminar bem, ou um `tratar: sucesso`. A entrega guarda `last_status_code` e `last_response` do último passo e o `trace` completo.
7. O resultado traz o `motivo` da falha (`null` no sucesso; tabela em "Motivos").
8. **Segredo nunca aparece:** todo valor de segredo da autenticação (a chave, o token, o `refresh_token`, o `client_secret`, os campos da auth `corpo`) que aparecer na `url`, no `corpo`, na `resposta`, na captura ou no `erro` do trace e do resultado vira `***`, também codificado num link, num formulário ou dentro de um JSON.

Limites fixos do executor: até 8 passos por evento, resposta lida até 256 KB (pelo stream, em bytes: o resto nem é baixado), 60 s por entrega no total, só HTTPS, e nenhuma requisição para endereço interno, com uma exceção: a `integration-sandbox` deste projeto (`urlLiberada`), para o hard smoke.

**Regras de rede** (`_shared/rede.ts`, as mesmas do manual do Studio):

- `enderecoBloqueado(host)`: nomes de rede interna (`localhost`, sem ponto, `.local`, `.internal`, `.lan`, `.home.arpa`, metadados de nuvem), IPv4 interno (privadas, loopback, `169.254/16`, `100.64/10`, `198.18/15`, documentação, multicast e reservado) e IPv4 escrito de outro jeito (`2130706433`, `0x7f.1`, `127.1`), IPv6 interno inclusive o que embute um IPv4 (`::ffff:a9fe:a9fe`, NAT64, 6to4, Teredo), os DNS curinga (`169.254.169.254.nip.io`, `sslip.io`) e o nome que traz um IPv4 interno escrito dentro (`10-0-0-1.exemplo.com`). Domínio público que começa com `fc` ou `fd` (`fcm.googleapis.com`) passa. `ehEnderecoPrivado` (nome antigo, em `receita.ts`) é o mesmo.
- `conferirEndereco(url)`: https, sem usuário e senha, porta padrão, host não bloqueado.
- `conferirDns(host, resolver)`: consulta A e AAAA e recusa se algum IP for interno. Sem resolvedor, ou se as duas consultas falharem ou passarem de 5 s, passa e registra (o `fetch` falha sozinho se o nome não existir). Sobra a corrida de "DNS rebinding" (o nome muda entre a conferência e o `fetch`): risco aceito.
- No executor: o `resolverUrl` (passos, leituras) e o `token_url` usam o `enderecoBloqueado`; antes de cada chamada, o DNS é conferido por `Dependencias.resolverDns?: (host, tipo: "A" | "AAAA") => Promise<string[]>`, que os chamadores ligam a `Deno.resolveDns` (host conferido fica 60 s na memória do isolate). Todo `fetch` sai com `redirect: "manual"`: o executor segue até 3 redirecionamentos, cada `Location` conferido por `conferirEndereco` e pelo DNS; para outra origem, tira os headers da autenticação, e não segue 307/308 que reenviaria a chave da auth `corpo`. O pedido de token só segue redirecionamento para a mesma origem. Endereço ou redirecionamento recusado é `motivo: "outro"` (definitivo numa entrega): nada sai para lá.

## Leituras (v2)

Uma leitura descreve como listar uma área do sistema do cliente, uma página por chamada. A function `conexao` usa para sincronizar (guardando o estado da página em `sync_estado`) e para conferir a conexão (só lê; nada é gravado no sistema do cliente).

```json
"leituras": {
  "clientes": {
    "passo": { "id": "listar_clientes", "metodo": "GET", "url": "/contatos", "query": { "pagina": "= $string(pagina)", "limite": "100" } },
    "falha": "= resposta.erro.tipo = 'TOKEN_INVALIDO' ? 'chave_recusada'",
    "itens": "= $append([], resposta.data)",
    "mapear": {
      "external_id": "= $string(item.id)",
      "nome": "= $semHtml(item.nome)",
      "telefone": "= $telefone(item.celular)",
      "criado_em": "= $dataISO(item.dataCadastro)"
    },
    "paginacao": { "tipo": "pagina", "inicio": 1, "tamanho": 100, "ultima": "= quantidade < tamanho" },
    "total": "= resposta.total"
  }
}
```

| Campo | Obrigatório | O que é |
|---|---|---|
| `passo` | sim | Um passo como os dos eventos, só `GET` ou `POST` (de pesquisa), sem `quando`, `captura` nem `tratar_resposta`. Expressões sobre `{ pagina, offset, cursor, tamanho, agora }`. Parâmetro `null` não vai na URL (o cursor da primeira página). |
| `falha` | não | Expressão sobre `{ resposta, status, headers, pagina, offset, cursor, tamanho, agora }`, avaliada antes de `itens`, que devolve um motivo, `"vazia"` ou `null`. Para o sistema que responde **200 com erro no corpo** (o Tiny: `retorno.status = "Erro"`). Vale também num status de erro, para dizer o motivo certo (o Omie responde 500 com `faultstring`). **`"vazia"`**: página vazia, fim da leitura **sem erro**, mesmo com status fora de 2xx (o 500 "Não existem registros para a página" do Omie): `{ ok: true, itens: [], proximo: null }`, e a conferência conta 0. Texto que não é um motivo vira `outro`. |
| `itens` | sim | Expressão sobre o mesmo contexto que devolve a lista. `null` é lista vazia; um objeto solto vira lista de 1 item; texto ou número é `receita_invalida`. |
| `mapear` | sim | Campo → expressão sobre `{ item, agora }`. Campos por área abaixo. |
| `paginacao` | não | `tipo` (`pagina`, `offset` ou `cursor`), `inicio` (primeira página, padrão 1, ou primeiro offset, padrão 0), `tamanho` (itens por página, 1 a 1000), `proximo` (só no cursor: expressão que dá o próximo cursor) e `ultima` (expressão que dá `true` na última página). Sem `paginacao`, a leitura tem uma página só. |
| `total` | não | Expressão que dá o número de registros. Texto numérico vira número; o resto, `null`. Erro na expressão dá `null` (não derruba a página). |
| `paginas` | não | Expressão que dá o número de páginas (exige `paginacao` do tipo `pagina` ou `offset` com `tamanho`). A conferência acha o total exato com uma chamada à última página: `(paginas − 1) × tamanho + itens da última`. |

**Contexto de `ultima`, `proximo`, `total` e `paginas`:** `{ resposta, headers, status, pagina, offset, cursor, tamanho, quantidade, agora }` (`headers` com os nomes em minúsculas; `quantidade` = itens da página, antes de descartar).

**Campos de `mapear` por área** (`*` obrigatório):

| Área | Campos |
|---|---|
| `clientes` | `external_id*`, `nome`, `email`, `telefone`, `documento`, `cidade`, `criado_em` |
| `produtos` | `external_id*`, `nome*`, `descricao`, `preco`, `estoque`, `ativo` |
| `estoque` | `external_id*`, `estoque*` (complementar: a sincronização só atualiza o estoque de produtos que já existem) |
| `pedidos` | `external_id*`, `numero`, `cliente_external_id`, `valor`, `situacao`, `criado_em` (entrega 2) |

**Saída normalizada:** texto sem espaço nas pontas e sem caracteres de controle, `""` vira `null`, número vira texto (`external_id` é sempre texto); todo texto é cortado em **500 caracteres** (`external_id` e `cliente_external_id` maiores que isso não são cortados: o item é descartado, para dois ids não ficarem iguais); `preco`, `estoque` e `valor` só número finito (pelas regras do `$numero`); `criado_em` passa pelas regras do `$dataISO` (data que não existe vira `null`; ISO sem fuso ganha `-03:00`); `ativo` booleano (`"S"`, `"A"`, `"Ativo"`, `1` → `true`; `"N"`, `"I"`, `0` → `false`; o resto, `null`). Uma lista de um valor só vale como o valor. Item sem campo obrigatório, ou cujo `mapear` lança erro, é **descartado e contado** (`trace.descartados`), sem derrubar a página.

**Fim da leitura** (o `proximo` volta `null`): `ultima` deu `true`; página vazia; página com menos itens que `tamanho` (`pagina` e `offset`); cursor nulo, vazio ou repetido; página igual à anterior (o sistema ignorou a paginação; os itens repetidos não voltam); receita sem `paginacao`. Erro na expressão de `ultima` ou `proximo` é `receita_invalida`, nunca um laço. O estado (`{ pagina, offset, cursor, assinatura }`) é JSON e vai para o banco; o teto de páginas por chamada (50 na `conexao`) é de quem chama.

**Contratos do executor** (`_shared/receita.ts`):

- `lerPagina(receita, area, estado | null, deps)` → `{ ok: true, itens, proximo, total, paginas, trace, aviso? }` ou `{ ok: false, motivo, erro, trace, aviso? }`. Resposta acima de 256 KB é `receita_invalida` ("diminua o tamanho da página"), nunca lida pela metade. Na página que falhou, o trace leva o trecho da resposta e o corpo enviado sem segredo e com e-mail, documento e telefone mascarados; na que deu certo, só contagens.
- `conferir(receita, areas, deps)` → `{ ok: true, areas: { <área>: { total, pelo_menos?, amostra } }, trace, aviso? }` ou `{ ok: false, motivo, area, erro, trace, aviso? }`. Com `total`, conta por ele; com `paginas`, uma chamada à última página; sem os dois, conta lendo até 10 páginas e, se ainda houver, `total: null` e `pelo_menos`. A contagem é sempre de **itens que o sistema devolveu** (antes de descartar no `mapear`), nos três caminhos, como o `total` do próprio sistema. Espera `1000 / por_segundo` ms entre as chamadas. `amostra: { nome, criado_em, mais_recente }`: `mais_recente: true` só quando leu todas as páginas e escolheu o maior `criado_em` ("O mais recente é…"); senão, um deles ("Um deles é…"). Conta vazia: `total: 0`, `amostra: null`.
- Uma leitura (ou conferência) com o mesmo `deps` reaproveita a autenticação por até 4 min (menos que a margem do token guardado): dez páginas não pedem dez tokens.
- `executarEntrega(receita, envelope, deps)` → `ResultadoReceita` com `aviso?: "renovacao_nao_gravada"` (ver "Freio do pedido de token").

**Risco aceito: leitura que grava, numa receita escrita à mão** (achado D-11). A promessa da conexão é "nada é gravado no sistema dele", mas a leitura aceita `POST` (a pesquisa do Omie e do Tiny é um `POST`), e o validador não distingue um `POST` de pesquisa de um de criação: no Omie a URL é a mesma, só muda o `call`. As leituras das receitas do catálogo foram conferidas uma a uma contra a documentação. Uma receita escrita pela IA do Studio ou colada à mão (pelo editor de Webhooks ou pelo `preparar` da `conexao`) pode pôr numa leitura um `POST` que cria registro, e a sincronização chamaria esse passo a cada página. Fica assim por decisão (revisão final de edge, D-11): quem escreve ou cola a receita é o admin da própria org, sobre o sistema dele. Melhoria registrada para depois: no `analisar`, recusar uma leitura cujo `(url, corpo.call)` seja igual ao de um passo de evento.

## Motivos

Toda falha (entrega, leitura, conferência) diz o motivo numa palavra que a tela traduz para o dono (`motivoDe(status, erroRede)`):

| Motivo | Quando |
|---|---|
| `chave_recusada` | 401 (com token guardado, só depois de renovar e repetir); renovação recusada de novo mais de 60 s depois da 1ª (marca `renovacao_recusada`); segredo ausente no cofre |
| `sem_permissao` | 403 |
| `nao_encontrado` | 404 |
| `demorou` | 408, tempo esgotado, entrega acima de 60 s |
| `pediu_espera` | 429; `tratar_resposta` com `tentar_depois` num 2xx; teto de pedidos de token (`reservarPedidoDeToken` devolveu `false`) |
| `recusou_dados` | 400, 422; `$error` da receita num evento; `falhar` num 2xx |
| `rede` | falha de rede |
| `receita_invalida` | erro de expressão, URL fora das regras, campo da auth `corpo` faltando no cofre, resposta acima de 256 KB numa leitura |
| `outro` | o resto (5xx, resposta que não é JSON numa leitura, `$error` numa leitura, erro ao ler o cofre, endereço ou redirecionamento recusado pelas regras de rede, 1ª recusa de uma renovação de token) |

## Prévia e Testar

- **Prévia** (`action: "preview"`): monta todas as requisições do evento de `teste` **sem enviar** e devolve método, URL, query, headers (sem autenticação) e corpo de cada passo. É o que o cliente e o agente olham antes de ativar.
- **Testar** (`action: "test"`, o botão que já existe): executa a receita com o evento de `teste` **de verdade**, no ambiente do cliente. Cria registro de teste na ferramenta dele; a tela avisa isso antes de disparar. Uma tentativa só, sem fila, como hoje.
- Receita sem `teste` não ativa.

## Versão da receita e "Ver o que foi enviado"

O corpo final de cada envio **não** é guardado por inteiro (LGPD: o `payload` do evento já está na entrega). Em vez disso:

- **Versão da receita.** Antes de validar e executar, o dispatcher calcula `hashDaReceita(recipe)`: SHA-256 do JSON canônico (chaves ordenadas em todos os níveis, arrays na ordem), então a mesma receita relida do `jsonb` dá o mesmo hash. A versão vai uma vez para `webhook_recipe_versions` (uma linha por versão distinta de cada destino, com o `org_id` do destino; só o service role grava, o admin da org lê) e o hash vai em `webhook_deliveries.recipe_hash` junto com o `trace` da tentativa. Receita inválida também tem a versão gravada. Se a versão não ficou gravada (receita acima de 256 KB, erro do banco), o `recipe_hash` da entrega volta a `null`: nunca fica um hash de outra tentativa ao lado do trace novo. Sem a migration `20261106200000_versoes_das_receitas.sql`, a gravação falha, é logada e a entrega segue como antes, sem `recipe_hash` (a execução da function para de tentar a coluna depois da primeira recusa). `20261107010000_versoes_das_receitas_permissoes.sql` deixa o `authenticated` só com `select` na tabela.
- **`agora` no trace.** Todo item do `trace` (inclusive `pulado`) leva o `agora` da tentativa, o mesmo que as expressões viram. Um relógio só por tentativa: é o mesmo instante gravado em `updated_at`.
- **`corpo` no trace.** Só no item do passo que falhou **depois** de a requisição sair (`tentar_depois`, `falhar`, timeout, falha de rede, erro de captura): o corpo enviado com e-mail (`m***@empresa.com`, também com acento e codificado num link como `%40`), CPF, CNPJ e telefone (`•••.•••.•••-01`, só os 2 últimos dígitos à mostra) mascarados, cortado em 4096 caracteres.
  - Corpo JSON é lido e mascarado valor a valor (texto e número), e volta JSON: uma quebra de linha dentro de um texto não esconde o número que vem depois. Corpo em `form` é guardado decodificado (`chave=valor&...`) para a máscara alcançar o `@` e os documentos. O resto é mascarado como texto.
  - O número é pego grudado em letra (`CPF12345678901`), dentro de link e caminho (`wa.me/5511999998888`) e quando vários vêm colados por espaço ou barra (cada grupo de 10 a 14 dígitos vira um número: `11999998888/11988887777`, `Maria 123.456.789-01 (11) 99999-8888`).
  - Ficam como estão: datas e horas ISO, datas BR, valores (`1250.90`, `R$ 1.250.000.000,00`, coordenadas), UUIDs, milissegundos desde 1970 e ids de até 9 dígitos. Ids de 10 a 14 dígitos e segundos desde 1970 são mascarados: não dá para separar de CPF ou telefone fixo.
  - Só a janela que pode aparecer (4096 + 256 caracteres) passa pela máscara, e sem expressão de retrocesso: o custo não cresce com o tamanho do corpo (60 mil caracteres levam poucos milissegundos).
  - GET, passo sem corpo e passo que nem montou não têm o campo.
- **`url` no trace.** Os valores da query passam pela mesma máscara (o Bling pesquisa por e-mail e telefone na query: `pesquisa=m***%40empresa.com`, `telefone=•••••••••••88`); a chave em query continua `***`. A prévia e a reconstrução mostram a URL sem máscara (quem vê é o admin).
- **`action: "reconstruir"`** (`{ action: "reconstruir", delivery_id }`, admin da org): remonta as requisições da última tentativa com a versão usada, o `payload` e as capturas e o `agora` do trace, **sem enviar nada e sem ler o Vault**. Cada passo sai como na prévia (headers sem autenticação, corpo cortado em 2000; chave em query aparece como `token=***`, igual ao trace) com `situacao`: `enviado`, `pulado` ou `nao_enviado` (com o erro em `observacao`, se o passo nem montou). As capturas seguem a execução: a que voltou vazia num passo posterior sai do `ctx`. Resposta: `{ ok: true, exato, formato, evento, autenticacao, passos, trace }` ou `{ ok: false, erro }`.
  - `exato: false` quando a versão usada não foi guardada (entrega anterior ao registro de versões, ou versão não gravada): a reconstrução usa a receita de hoje.
  - O formato sai da entrega, não do destino de hoje: versão gravada ou trace = receita. Destino que virou receita depois de um envio em outro formato dá `{ ok: false }` em vez de remontar no formato errado; o mesmo quando o destino deixou de ser receita e a versão não foi guardada.
  - Última tentativa com "Destino desativado" ou "Destino apagado": um passo `nao_enviado`, sem o trace de tentativas anteriores.
  - Formatos `flowcrm` e `painel_preditivo` não guardam a URL na entrega: a `observacao` avisa que a URL mostrada é a do cadastro de hoje.

## Exemplos

Em `supabase/functions/_shared/receitas/exemplos/`:

| Arquivo | Autenticação | Mostra |
|---|---|---|
| `webhook-generico.json` | nenhuma | Um passo: o envelope inteiro para uma URL (n8n, Make, Zapier, Apps Script). O equivalente ao formato `flowcrm`, agora com header e corpo à escolha. |
| `tiny-erp.json` | `api_key` em query | `deal.won`: buscar cliente por CPF/CNPJ → incluir se não existe → incluir pedido com os produtos do negócio. Três passos, `tratar` e capturas. |
| `hubspot.json` | `oauth2_refresh` | `contact.updated`: buscar por e-mail → criar ou atualizar. `deal.won`: criar negócio e associar ao contato. Dois eventos, `quando` com `ctx`. |

Os exemplos foram escritos a partir das documentações públicas e **precisam ser confirmados contra cada ferramenta no teste**; é exatamente o que o botão Testar faz.

Em `supabase/functions/_shared/receitas/benchmark/` fica o **benchmark do agente**: por ferramenta, a documentação como o cliente entregaria e a receita esperada. O primeiro caso, `gestor-erp/`, é um ERP fictício que existe de verdade na `integration-sandbox` (`/gestor/v1/...`), então a receita roda de ponta a ponta no hard smoke.

## Ferramentas

- `npx vite-node scripts/receita.ts validar <receita.json>` — o mesmo validador do dispatcher, com a lista de erros.
- `npx vite-node scripts/receita.ts previa <receita.json> [evento]` — as requisições do evento de teste, sem enviar nada (igual ao botão da tela).
- Skill `gerar-receita` (`.claude/skills/gerar-receita/SKILL.md`) — o roteiro do agente no Claude Code: documentação da ferramenta + este contrato + o envelope → receita validada, prévia e a lista do que o cliente cadastra na tela.

## O que a v1 não faz

- SOAP, XML e multipart. GraphQL entra porque é JSON sobre HTTP.
- Leitura de pedidos e de outras áreas além de clientes, produtos e estoque (o tipo aceita `pedidos`; a tela ainda não mostra). Importação avulsa continua em `crm-connect`.
- OAuth2 com login do usuário dentro da receita (a jornada de conexão faz pela `conexao-oauth`).
- Entrada da ferramenta para o CRM: já existe (`webhook-inbound`, com chave e idempotência).
- Lógica além de `quando` e `tratar`: laços, ramificações, chamadas em paralelo. Se a integração precisa disso, é um fluxo em n8n ou Make recebendo o webhook genérico.

O agente de integrações precisa **reconhecer** esses casos na documentação e dizer "ainda não suportado, use o webhook genérico", em vez de gerar uma receita que não vai funcionar.

## Onde está cada parte

| Parte | Onde |
|---|---|
| Migração (`webhook_endpoints.recipe`, `webhook_deliveries.trace`, `format` com `receita`) | `supabase/migrations/20261105130000_receitas_v1.sql` — aplicar manualmente no Lovable Cloud antes da primeira receita. |
| Executor e validador | `supabase/functions/_shared/receita.ts` (+ `receitas/avaliador.ts` com o JSONata e o cache das expressões); testes em `src/lib/receita.test.ts` (v1) e `src/lib/receita.v2.test.ts` (leituras, conferência, auth `corpo`, OAuth com token guardado, motivos, segredo fora do trace, cache, freio do token, redirecionamento e DNS). Regras de rede em `_shared/rede.ts` (testes em `src/lib/rede.test.ts`). |
| Versões e reconstrução (`webhook_recipe_versions`, `webhook_deliveries.recipe_hash`) | `supabase/migrations/20261106200000_versoes_das_receitas.sql` e `20261107010000_versoes_das_receitas_permissoes.sql`; `hashDaReceita`, `mascararCorpo`, `reconstruirEntrega` e `formatoDaEntrega` em `_shared/receita.ts`. |
| Dispatcher | `supabase/functions/webhook-dispatcher/index.ts`: ramo `receita`, `action: "preview"`, `action: "test"` com o evento de `teste`, `trace` e `recipe_hash` gravados na entrega, `action: "reconstruir"`. |
| Tela | Configurações → Webhooks → formato **Receita**: editor com exemplos, "Validar e pré-visualizar", segredo no Vault, Testar com confirmação, passo a passo nas entregas (`src/components/settings/WebhooksSettings.tsx`). |
| Hard smoke | `e2e/hard/receitas.spec.ts` contra o Gestor ERP da sandbox: prévia, Testar, Testar de novo (409), evento real, ERP fora do ar (nova tentativa), 422 (falha definitiva), e "Ver o que foi enviado": `recipe_hash` e versão gravada, `corpo` mascarado no passo do 422, `reconstruir` igual ao que a sandbox capturou, 404 fora da org e 401/403 (o 403 de membro e o 404 de outra org precisam de `E2E_MEMBRO_*` e `E2E_OUTRA_ORG_*`). |
| Agente (Fase 0) | Skill `gerar-receita` + `scripts/receita.ts` + benchmark, no Claude Code. |
| Studio (autosserviço; na tela, "Implementação") | `supabase/functions/_shared/studio.ts` + `integration-studio` + `/integracoes/implementacao` (o `/integracoes/studio` redireciona) — ver STUDIO_INTEGRACAO.md. |
