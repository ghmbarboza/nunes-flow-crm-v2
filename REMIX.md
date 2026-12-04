# Remix do FlowCRM 2.0 para um cliente

Um projeto Lovable por cliente. Guia escrito a partir dos remixes de teste de 15 a 17/09/2026. Validado em 17/09/2026: remix do original já com o `.gitignore` corrigido abriu direto em "Configuração inicial", com a infraestrutura recriada e zero dados de cliente.

## O que o remix da Lovable faz e o que não faz

| Vem no remix | Não vem no remix |
|---|---|
| Código e as 44 edge functions, já publicadas | Dados: nenhum lead, negócio, conversa, usuário ou credencial de cliente |
| Tabelas, funções, triggers, policies e buckets | |
| `.env` regenerado para o backend novo, commitado no primeiro Publicar | |
| A coluna `organizations.crm_model` (o CRM planejado), vazia | O CRM planejado da empresa do original: é dado |
| A coluna `organizations.ajuda` (o contato do "Pedir ajuda"), vazia | O contato que o original gravou: é dado |
| | As conexões com os sistemas da empresa (Bling, Omie, Tiny e outros): são dados. As credenciais delas ficam no cofre do original |

A infraestrutura que a Lovable não copia (agendamentos, segredo interno do cron, endereço do projeto, realtime e biblioteca de modelos) se recria sozinha: a function `ensure-auth-trigger` roda a cada abertura do app e chama `garantir_infra_do_projeto()`, que cria só o que faltar. Basta o app abrir uma vez dentro do editor da Lovable, onde as configurações existem.

No remix de teste 3 isso aconteceu sem nenhuma intervenção: 7 agendamentos respondendo 200, realtime nas 5 tabelas, 16 modelos, o endereço gravado apontando para o próprio remix e zero dados de produção.

O CRM planejado (para que a empresa usa o CRM, o menu e a tela inicial) mora na coluna `organizations.crm_model`. A coluna vem na estrutura do banco que o remix copia; o modelo em si é dado e não vem. A cópia começa sem modelo (menu de sempre, entrada no Dashboard), e o onboarding dela pergunta, no passo "Seu CRM".

O contato do "Pedir ajuda" (o WhatsApp do suporte e o horário) mora na coluna `organizations.ajuda`, criada pela migration `20261111190000_contato_da_ajuda`. Ela só cria essa coluna, com a regra de formato (um objeto pequeno), e o remix copia as duas junto com a estrutura. A cópia começa sem contato e ajusta o dela em Configurações > Geral. Sem ele, vale o padrão do código (`src/lib/ajuda.ts`). Enquanto o padrão estiver sem número, o botão "Falar com o suporte do Flow CRM" não aparece; o "Pedir ajuda" continua, com "Me explica de novo" e a mensagem pronta para o suporte do sistema.

## Passo a passo

1. **Remix** do projeto `[ORIGINAL] Flow CRM 2.0` no workspace, com o nome `viver-de-ia-<cliente>` ou o combinado.
2. **Publicar.** A Lovable regenera o `.env` (endereço e chave pública do backend do projeto novo) e o commita no repositório do remix; o build publicado e o preview passam a apontar para o backend certo. Até 17/09 o `.gitignore` do CRM ignorava o `.env`, então o arquivo nunca entrava no repositório e o app publicado saía sem backend, com a tela "Este projeto ainda não está ligado ao banco de dados". Corrigido no commit `3652553`; a Gestão de RH nunca teve o problema porque não ignora o arquivo.
   Se a tela de aviso aparecer mesmo assim num remix feito antes dessa correção: peça ao agente para trocar `.env` e `.env.*` por `.env.local` e `.env.*.local` no `.gitignore`, adicionar o `.env` ao repositório e publicar.
3. **Abrir o app uma vez** (preview ou publicado). Isso recria a infraestrutura. Para conferir sem abrir, chame a function:
   `curl -X POST https://<ref>.supabase.co/functions/v1/ensure-auth-trigger -d '{}'`
   No projeto pronto a resposta é `{"ok":true,"message":"Tudo pronto."}`. Com `"ok":false`, a frase diz que a configuração precisa de atenção. A resposta não traz detalhe, porque qualquer visitante chama a function: o que foi recriado (linha `infra recriada`) e o erro, se houver, ficam no log da `ensure-auth-trigger` (na Lovable: More › Settings › Logs, tipo "Function edge logs").
   Depois da primeira resposta `ok`, a function não confere mais nada até reiniciar. Se um agendamento ou o gatilho de cadastro for apagado depois, ele volta na próxima vez que ela reiniciar.
4. **Criar a conta do administrador** do cliente pela tela de cadastro. Pelo código, o primeiro usuário vira admin e a organização nasce com o funil padrão (`handle_new_user` + `on_profile_created_assign_org`). Isso ainda não foi conferido num remix: confira no primeiro cliente que o admin entra direto, sem cair em "aguardando aprovação", e que o kanban mostra as etapas.
5. **Nenhum secret de ambiente é obrigatório.** Credenciais do Google, ElevenLabs e outras ficam no Vault por organização, cadastradas pela tela, e o login do Gmail e da agenda volta para o endereço que a cópia grava (passo 7). Nenhuma conexão com sistema da empresa pede segredo de projeto: `BLING_CLIENT_ID` e `BLING_CLIENT_SECRET` não existem mais, e `APP_ORIGENS_PERMITIDAS` não é preciso (a volta do "Entrar com o {sistema}" usa o endereço que a cópia grava, no passo 7). Se `APP_ORIGENS_PERMITIDAS` existir, ela vale no lugar do endereço gravado: não cadastre. As credenciais de cada sistema, inclusive o Client ID e o Client Secret do aplicativo próprio do cliente (o Bling), ficam no cofre do CRM da cópia, cadastradas pela conversa "Conectar meu sistema". A chave da Anthropic também: o onboarding a pede ao administrador (logo depois da apresentação da assistente, antes da conversa), confere e guarda no Vault da organização. Com ela, as respostas saem pelo Claude Haiku 5.5 e o uso é cobrado pela Anthropic, na conta do cliente. Sem ela, ou se ela falhar, a IA usa o gateway da Lovable, que gasta os créditos de IA do workspace do remix. Não cadastre `ANTHROPIC_API_KEY` como secret de ambiente.
   A Lovable manda sozinha, logo depois do remix, uma mensagem "I've remixed this project... Update the value of the secret X" para cada secret que existir no projeto original. Por isso o original não deve ter secret de ambiente: se essa mensagem aparecer, clique em Skip e avise, porque alguém cadastrou um secret no original.
6. **Publicar** o app e, se houver, ligar o domínio do cliente. É a publicação que gera o app com o endereço do banco: no remix de teste 3, o `.env` dentro do ambiente da Lovable já apontava para o backend do próprio remix, e o build feito ali saiu com ele.
   A imagem da prévia do link (`og:image` e `twitter:image` no `index.html`) vem com o endereço do original (`https://adaptable-saas-launchpad.lovable.app/previa-flow-crm.png`): na cópia, ela continua aparecendo enquanto o original estiver no ar. Com o domínio do cliente, troque as duas metas para `https://<domínio do cliente>/previa-flow-crm.png`: WhatsApp, LinkedIn e X só mostram a imagem com o endereço completo.
7. **Abrir o CRM uma vez pelo endereço publicado, como admin** (o domínio do cliente, se houver). Isso grava o endereço do app. O "Entrar com o {sistema}" (o Bling), o Gmail e a agenda voltam só para ele. A prévia do Lovable não grava o endereço: quem tenta conectar o Bling pela prévia recebe o pedido de abrir pelo endereço publicado. Quem conecta o Gmail ou a agenda pela prévia, ou por outro endereço do mesmo app, autoriza e cai numa página que manda abrir o Flow CRM pelo endereço publicado. Se o domínio mudar depois, abra de novo pelo endereço novo.
8. **Contato do "Pedir ajuda"**: em Configurações > Geral, ponha o WhatsApp do suporte (só números, com o código do país e o DDD, por exemplo `5511999998888`) e, se quiser, o horário. Sem o código do país, a tela recusa o número. Sem contato, vale o padrão do código.
9. **Integrações**: seguir o "Checklist do dia da entrega" em `PRONTIDAO_INTEGRACOES.md` (WhatsApp, Meta, Zernio, Cal.com, webhooks). Credenciais do Google, ElevenLabs e demais ficam no Vault por organização, cadastradas pela tela. Os sistemas da empresa (Bling, Omie, Tiny e outros) se conectam pela conversa "Conectar meu sistema", em Configurações > Integrações; o roteiro de conferência está em `TESTE_MANUAL.md`, seção "Conexão universal (remix novo)".

## Primeiro usuário

O primeiro cadastro no projeto novo vira o dono da conta, conferido no banco do remix de teste 3:

- `handle_new_user`: se ainda não existe nenhum perfil, o usuário entra com `is_approved = true` e papel **admin**. Do segundo em diante, papel `member` e aprovação conforme `project_config.require_account_approval`.
- `assign_default_org`: cria a organização (`Minha empresa`) e liga o perfil a ela.
- Triggers da organização: semeiam o funil padrão com as etapas e as regras de pontuação de lead.
- `organizations.setup_completed` nasce `false`, e a conversa de configuração abre em tela cheia para quem é admin (`SetupWizardContext`): duas perguntas respondidas por texto — o negócio (a IA extrai nome, setor, público e tom: `extract-business-profile`) e a atendente; o funil acontece sozinho (`src/components/setup/conversa/roteiro.ts` é o roteiro; `conversa/acoes/` são as partes que fazem algo, também por conversa). A chave de IA e o canal NÃO são conversa: chave de API é formulário, validada antes de guardar — a da Anthropic tem tela própria logo depois da apresentação da assistente, quando a empresa ainda não tem uma (`setup/telas/TelaChave.tsx`, com o cartão `ChaveDaIA.tsx`; a function `store-api-key` testa a chave com um pedido mínimo ao modelo das respostas e só guarda a que a Anthropic aceita), Evolution exige "Testar conexão" antes de criar instância, Meta confere na Graph API (`meta-verify`) e Zernio passou a conferir chave + profile e registrar o webhook antes de gravar (`zernio-verify`, nova; antes a chave ia direto para a tabela). Auditoria completa das três integrações em `auditoria/INTEGRACOES_CANAIS_2026-11-06.md` (chaves fora do navegador, admin obrigatório, dedup de reentregas, timeouts, Graph API v24.0) — em `setup/telas/TelaCanal.tsx`, reusando as telas de cada provedor; a conclusão é tela (`setup/telas/TelaPronto.tsx`); `setup/FluxoSetup.tsx` escolhe a parte pelo progresso salvo. O onboarding é a entrada da plataforma: `pages/SetupPage.tsx` (página inteira, sem a casca do app) e o guard em `ProtectedRoute` (`hooks/useSetupPendente.ts`) levam o admin com `setup_completed = false` para /setup; "Continuar depois" libera o app só na aba (sessionStorage).

Ou seja, o admin não cai em "aguardando aprovação" e o onboarding abre sozinho. Falta só a confirmação pela tela no primeiro cliente.

## Conferência final

Rodar no SQL do projeto do cliente:

```sql
select (select count(*) from cron.job) as crons,                 -- 7
       (select count(*) from library_templates) as modelos,      -- 16
       (select count(*) from pg_publication_tables
         where pubname = 'supabase_realtime') as realtime;       -- 5
```

E, depois de um minuto, `select status_code, content from net._http_response order by created desc limit 5;` deve mostrar só 200.
