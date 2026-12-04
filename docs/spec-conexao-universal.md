# Spec: conexão universal (PR A)

Pedido do Pedro em 11/11: uma lógica de conexão que funcione para qualquer CRM ou ERP, com a cópia 100% do cliente. Branch `feat/conexao-universal`, de `origin/main` 4123777.

## Decisões (do Pedro, 11/11)
1. A cópia é 100% do cliente. Nenhuma conexão depende de segredo de projeto nem de servidor da Viver de IA. Credenciais ficam no cofre do CRM do cliente (Vault da cópia, por org).
2. Três caminhos por sistema: chave guiada (o padrão), aplicativo próprio (sistema que só aceita "Autorizar") e planilha (sem API ou plano sem API).
3. Um cartão por sistema. Fora do catálogo, o assistente monta o cartão pela documentação e mostra ao admin antes de pedir a chave. A chave só vai para o domínio do sistema. Sem API, oferece a planilha.
4. Quem cria o aplicativo é o próprio admin, guiado pela tela, com "Pedir ajuda".
5. "Pedir ajuda" abre o WhatsApp do suporte, com número ajustável em cada cópia e mensagem com sistema, passo e erro. Nunca a chave.
6. Toda conexão testa uma leitura antes de mostrar "Conectado".
7. 1ª leva de cartões conferidos: Omie, Bling, Conta Azul, RD Station CRM, Tiny, Kommo, Pipedrive, Ploomes, Agendor e HubSpot.

## Premissas (da sessão)
- Duas PRs. **PR A (esta spec):** o motor, as telas, a ajuda e os cartões que já existem (o Bling vira aplicativo próprio; Omie e Tiny seguem por chave). Os outros sistemas por chave já conectam pelo assistente. **PR B:** os 7 cartões novos, o endereço da conta (subdomínio da Kommo), a Conta Azul e o aplicativo próprio fora do catálogo.
- O nome interno do modo continua `"autorizacao"` (= aplicativo próprio + Autorizar), para não mexer no que já funciona.
- A volta do "Autorizar" aceita a origem igual ao `app_url` que a cópia grava (RPC `app_url`). `APP_ORIGENS_PERMITIDAS`, se existir, vence (opcional, não exigida).
- Risco aceito: um admin consegue forjar o `app_url` (header Origin). O código que volta só serve com o client_secret da própria org, que está no cofre, e só a sessão de quem começou finaliza.
- Desconectar apaga Client ID e Secret junto com o acesso: para religar, o cliente cola de novo.
- Ficam fora: webhooks, PKCE, medir onde a conexão trava, e mexer no Studio da equipe (Implementação).
- Contato da ajuda: constante no código (o da Viver de IA, vazio até o Pedro passar o número) + coluna nova `organizations.ajuda`, que a cópia ajusta em Configurações > Geral.

## Contratos

### Cartão (`supabase/functions/_shared/sistemas/catalogo.ts`)
```ts
interface CampoDaChave { nome: string; rotulo: string; onde_achar?: string }
interface ChaveDoSistema {
  modo: "chave" | "autorizacao";       // autorizacao = aplicativo próprio do cliente + Autorizar
  nome_no_sistema: string; passos: string[]; campos?: CampoDaChave[];
  plano?: string;                      // ex.: "A API do Bling só funciona a partir do plano ..."
}
interface AplicativoDoSistema { onde_criar: string; passos: string[] }   // obrigatório no modo autorizacao
interface OauthDoSistema {
  authorize_url: string; token_url: string; escopos?: string;
  credenciais_em?: "header" | "corpo"; headers_token?: Record<string, string>; headers_api?: Record<string, string>;
  parametros?: { access_type?: "offline"; prompt?: "consent" };
}
```
- Sem `segredos_do_projeto`. Modo `autorizacao` exige `oauth` (https) e `aplicativo.passos`. Os campos do aplicativo são sempre `client_id` e `client_secret`.
- Saem `credenciaisDoProjetoNoCatalogo`, `credenciaisDoProjeto` (sistemas/index.ts) e as ligações em `conexao/index.ts:133` e `webhook-dispatcher/index.ts:159`. O executor mantém a dependência opcional.
- `bling.json`: modo autorizacao com `aplicativo` (passos para criar o aplicativo privado na Central de Extensões > Área do Integrador), `plano`, `Accept: "1.0"` dentro de `headers_token` (sai do código).

### Motor do "Autorizar" (`_shared/conexaoOauth.ts`, `conexao-oauth/index.ts`)
- Nova porta `lerCredenciaisDoApp(orgId, servico): Promise<{ client_id: string; client_secret: string } | null>` (lê `conexao_<8hex>` por `get_org_api_key`). Nova porta `appUrl(): Promise<string>` (RPC `app_url`, validada como em `enderecoApp.ts`). `enderecoDeVolta` = `${SUPABASE_URL}/functions/v1/conexao-oauth`.
- `iniciar`: sem credenciais → motivo `sem_aplicativo`. Origem: `pedido.app_origin` igual ao `app_url` (ou na lista opcional; localhost só com `PERMITIR_LOCALHOST=1`), senão motivo `sem_endereco`, sem gravar estado. URL com `response_type`, `client_id`, `state`, `redirect_uri`, `scope` (se houver) e `parametros` (só os da lista fechada; nunca sobrescrevem os outros).
- Volta (GET): confere `estado.app_origin` contra o `app_url` atual (ou a lista).
- `finalizar`: troca o código com `redirect_uri`, `credenciais_em` e `headers_token` do cartão. Na troca, `invalid_grant` (código vencido ou já usado) → motivo `expirou` (basta entrar de novo); o resto de 400, 401 e 403 → `credenciais_recusadas` (conferir Client ID, Secret e link de volta). Decidido na revisão R1. Grava no cofre `{ client_id, client_secret, refresh_token, access_token, expira_em }` (mesclado; nada se perde). Zera `conferida_em` da conexão.
- Nada de segredo em log, estado, URL, trace ou resposta.

### Guarda do domínio (`_shared/conexao/cartaoAssinado.ts`, novo e puro)
```ts
export function hostsDaReceita(receita: unknown): string[]            // base_url, token_url e URLs fixas dos passos
export async function assinarCartao(segredo: string, d: DadosDoCartao): Promise<string>
export async function conferirCartao(segredo: string, d: DadosDoCartao, assinatura: string): Promise<boolean>
type DadosDoCartao = { org_id: string; ferramenta_id: string; hosts: string[]; receita: unknown }
```
- HMAC-SHA256 com chave derivada da `SUPABASE_SERVICE_ROLE_KEY` e do rótulo `flow-crm/cartao/v1` (existe em toda cópia; não é segredo nosso). Comparação em tempo constante.
- `integration-studio` `analisar` e `corrigir` (fora do catálogo) recebem `ferramenta_id` e devolvem `host`, `hosts` e `assinatura`. Com `ferramenta_id`, o sistema que vale é o da linha da conexão (o mesmo que o `preparar` lê).
- Host com porta fora da padrão conta como outro host (`api.x.com:8443` não é `api.x.com`).
- `conexao preparar`: sistema do catálogo → hosts da receita contidos nos da receita do cartão; fora do catálogo → assinatura válida para a org e a conexão, e hosts contidos nos assinados. Senão motivo `dominio_nao_aprovado` e nada gravado.
- `conexao ativar`: exige `conferida_em` não nula e `ultimo_erro` nulo, senão motivo `falta_conferir`.
- `store-api-key` com serviço `conexao_<8hex>`: zera `conferida_em` da conexão.
- O front guarda `assinatura` e `hosts` na `jornada` (não é segredo) e manda ao `preparar`.

### Ajuda
- Migration `supabase/migrations/20261111190000_contato_da_ajuda.sql` (pronta): `organizations.ajuda jsonb`, objeto de até 1.000 bytes.
- `src/lib/ajuda.ts`: `contatoDaAjuda(ajudaDaOrg: unknown): ContatoDaAjuda` (o da org se válido, senão a constante) e o hook `useContatoDaAjuda()`. Até o `types.ts` ter a coluna: cliente sem tipo só nesse arquivo, anotado em `DIVIDA_TECNICA.md`.
- Configurações > Geral: "WhatsApp do suporte" (só dígitos, de 12 a 15, com o código do país e o DDD) e "Horário" (opcional), só admin. Grava com `.select('id')`; 0 linhas é erro.

### Tela (conversa de conexão)
- Modo autorizacao: fala → `plano` do cartão → guia com `aplicativo.passos` → cartão do link de volta com "Copiar link" ("Link copiado." para o leitor de tela) → "O Client ID e o Client Secret vão só para {host}" → Client ID e Client Secret no compositor secreto, um por vez (laço do `pedirChave`) → `guardarChave` com o JSON → botão "Entrar com o {sistema}" → volta → `conferir` → fim.
- Modo chave: fala → `plano` → guia "Como pegar a chave" → "A chave vai só para {host}" → os campos, um por vez.
- O `plano` vem antes do guia (o dono confere o plano antes de criar a chave ou o aplicativo). O domínio vem logo antes do primeiro campo.
- Cada campo com `onde_achar` no cartão (ou na análise) ganha, logo depois do pedido dele, a fala curta "Onde fica: {onde_achar}".
- Retomada no modo autorizacao com o aplicativo já guardado: "Paramos no aplicativo do {sistema}." e não pede os campos de novo. Ela oferece "Entrar com o {sistema}" e "Colar o aplicativo de novo". Se ele já tinha ido à tela do sistema (`autorizando`), diz antes: "Se o {sistema} mostrou um erro na tela dele, toque em “Colar o aplicativo de novo”...". O sistema que mostra o erro na tela dele não volta com o motivo, e só entrar de novo repetiria o erro sem fim. "Colar o aplicativo de novo" (ou o pedido escrito, como "quero colar o aplicativo de novo") marca `appGuardado: false`, mostra o link de volta, pede os dois campos e volta ao botão "Entrar". "Me explica de novo", no passo do aplicativo, mostra a explicação, o guia e o cartão do link de volta.
- No modo autorizacao, do passo 4 em diante, a "Mensagem pronta para o suporte do {sistema}" pede ajuda para criar o aplicativo privado e as permissões ("escopos"), não uma chave.
- Planilha: nos erros `sem_permissao`, `sistema_nao_deixa`, `nao_cabe`, `sem_manual` (o texto não é manual de API; a fala do manual ilegível ganha "Se o {sistema} não tiver esse manual, os seus clientes também podem vir por planilha.") e quando a análise não traz receita, botão "Trazer por planilha" → `/settings/importacao?secao=arquivo`. Escrever "planilha" no cartão vale como o botão só em texto curto (até 60 caracteres): um manual colado que cita planilha é lido como manual. Aberta pelos Primeiros passos, a conversa volta para a etapa "Seus dados", onde "Trazer meus dados" abre já na planilha.
- `ConectarSistemaPage` passa `contato` de `useContatoDaAjuda()`. "Falar com uma pessoa da Viver de IA" vira "Falar com o suporte do Flow CRM" (no menu e nos cartões de erro), para não confundir com "o suporte do {sistema}".
- Falas para os motivos novos: `sem_aplicativo`, `sem_endereco`, `credenciais_recusadas`, `dominio_nao_aprovado`, `falta_conferir`.
- `sem_permissao` no modo autorizacao: a fala manda abrir o aplicativo que o cliente criou no sistema, marcar as permissões (os "escopos") da área, salvar e tocar em "Entrar com o {sistema}" (a tela de autorizar do sistema não deixa escolher).

## Tarefas
| # | Etapa | O quê | Arquivos principais | Aceite (sim ou não) |
|---|---|---|---|---|
| F1 | Fundação | Cartão novo e motor do Autorizar sem segredo de projeto | catalogo.ts, sistemas/index.ts, bling.json, omie.json, tiny.json, conexaoOauth.ts, conexao-oauth/index.ts, conexao/index.ts (só a linha do executor), webhook-dispatcher/index.ts (só a ligação), testes sistemas, conexaoOauth, receita.v2 | Nenhum `segredos_do_projeto`, `BLING_CLIENT_` fora de comentário histórico; `APP_ORIGENS_PERMITIDAS` só como lista opcional. Testes novos verdes: sem credenciais → `sem_aplicativo`; origem diferente do app_url → `sem_endereco`; URL com `redirect_uri` e `scope`; troca com `credenciais_em` corpo e header; `finalizar` mescla sem perder client_id/secret e zera `conferida_em`; segredo nunca em log, estado ou resposta. vitest dos tocados e tsc verdes. |
| F2 | Fundação | Guarda do domínio e "Conectado" só depois de conferir | cartaoAssinado.ts (novo), studio.ts, integration-studio/index.ts, conexao/acoes.ts, conexao/index.ts (preparar, ativar), store-api-key/nucleo.ts, servicos.ts, jornada.ts e useJornadaConexao.ts (só passar ferramenta_id, guardar e mandar a assinatura), testes | `preparar` recusa host fora do cartão e assinatura de outra org ou conexão; aceita a receita assinada; `ativar` sem conferir → `falta_conferir`; `store-api-key` zera `conferida_em`; vitest dos tocados e tsc verdes. |
| F3 | Fundação | Migration da ajuda | supabase/migrations/20261111190000_contato_da_ajuda.sql | Feita pela sessão principal. |
| R1 | Revisão | 1 revisor lê F1+F2+F3 contra esta spec | nenhum | Lista de problemas com arquivo:linha. |
| C1 | Construção | Conversa: aplicativo próprio, domínio, plano, planilha e falas novas | useJornadaConexao.ts, jornada.ts, textos.ts, servicos.ts, servicos.falso.ts, conversa/* se precisar, ConversaConexao.test.tsx, servicos.test.ts | Testes novos verdes: Bling ponta a ponta com volta; domínio e plano antes da chave; "Trazer por planilha" leva a `/settings/importacao?secao=arquivo`; cada motivo novo tem fala. Prints em 1280 e 390 do passo do aplicativo e da oferta da planilha. |
| C2 | Construção | Ajuda configurável | src/lib/ajuda.ts, hook novo, GeneralSettings.tsx, ConectarSistemaPage.tsx, FaixaDoPasso.tsx, testes | Sem número na org vale a constante; com número, o link wa.me usa o da org; campo só para admin; número inválido recusado na tela; grava com `.select('id')`. Prints em 1280 e 390. |
| C3 | Construção | Documentos | REMIX.md, RECEITAS.md, STUDIO_INTEGRACAO.md, TESTE_MANUAL.md, DIVIDA_TECNICA.md | REMIX.md sem segredo de projeto para conexão; roteiro do remix com Bling, Omie, Pipedrive pelo assistente, planilha e "Pedir ajuda". |
| V | Revisão final | Revisores de servidor e segurança, front e documentos; corretor; checagem | nenhum | vitest, tsc, eslint dos tocados e build verdes. |

## Execução
- F1 e F2 em paralelo, cada um na sua worktree (`/tmp/wt-cu-f1`, `/tmp/wt-cu-f2`), saindo de `feat/conexao-universal`. Trecho comum: `conexao/index.ts` (F1 só tira a ligação do executor; F2 mexe em preparar e ativar). A sessão principal junta.
- R1 depois de juntar. C1, C2 e C3 em paralelo depois do R1, cada um na sua worktree; não dividem arquivo (`textos.ts` é só do C1).
- Da sessão principal: juntar, verificar, prints, `ESTADO.md`, PR (só com o OK do Pedro) e a mensagem da migration para o agente do Lovable (depois do merge).
