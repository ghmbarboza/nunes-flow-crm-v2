# Varredura de bugs, área ENTRADA E PRIMEIRA EXPERIÊNCIA (20/11/2026)

Repositório `/home/claude/remix-of-remix-flow-crm-crm-plug-and-play`, `main` em `ff809e5`. Só leitura. Sem `node_modules` nesta máquina (o `npm ci` falhou), então nenhum vitest, tsc ou eslint rodou: tudo abaixo vem da leitura do código.

**Lido:**
- Telas: `/auth` (Entrar, Criar conta, Esqueceu a senha, "Confira seu e-mail"), `/auth/reset-password`, `/pending-approval`, `/setup` (barra de etapas, despertar, conversa nas duas partes, Seu CRM, Seus dados, Canal, preparo, "Voltar", "Continuar depois"), `/` (Inicio), a casca na chegada (Chegada, tour, menu da conta, convite do canto, boas-vindas), o aviso do onboarding no Dashboard e o cartão "Refazer os primeiros passos".
- Código: `src/App.tsx` (rotas e `TriggerHealthCheck`), `src/main.tsx`, `src/contexts/*`, `src/types/auth.ts`, `src/pages/{Auth,ResetPassword,PendingApproval,Setup}Page.tsx`, `src/components/auth/*` (menos o detalhe de animação do `PalcoConta` e do `FunilVivo`), `src/components/setup/**` (FluxoSetup, fase, chegada, BarraEtapas, conversa/useConversa, acoes/negocio e atendente, comum, servicos, TelaModelo, TelaDados, TelaCanal nas gravações, EtapaPreparando na conclusão), `src/components/casca/{Inicio,Chegada,CascaLayout,MenuDaConta}.tsx`, `casca/tour/*`, `assistente/{ConviteDoCanto,BoasVindas,posicaoDoCanto}` e o trecho do canto em `AssistentePainel.tsx`, `dashboard/AvisoDoOnboarding.tsx`, `settings/OnboardingSettings.tsx`, os hooks `useAuth`, `useSetup`, `useSetupChecklist`, `useSetupPendente`, `useOnboarding`, `usePrimeiroAcesso`, `useModeloDoCRM`, `useDemoData`, `useStarterKit`, `useOrgId`, e `src/lib/{confirmacaoEmail,sessaoRecusada,staleChunk,modeloDoCRM}.ts`, `src/lib/assistente/convite.ts`, `src/integrations/supabase/{client,functionRetry401,functionError}.ts`, `src/components/ErrorBoundary.tsx`, `public/sw.js`.
- Functions: `bootstrap-profile`, `check-user-active`, `ensure-auth-trigger`, `validate-signup`, `equipe` (index e núcleo), `demo-data` (entrada e semeadura), `generate-starter-kit`, `extract-business-profile`, `generate-system-prompt` (só a entrada e a org) e `_shared/usuario.ts`.

**Ficou de fora:** medir a tela (390 px e 1280 px) e o console, que só se vê com o app aberto (vai em "Para testar ao vivo"); o corpo de `handle_new_user`, `assign_default_org` e `garantir_infra_do_projeto`, que só existe no banco; o `PlanejadorDoCRM` por dentro; o despertar e o `ChaveNaConversa` por dentro; o comportamento exato do `auth-js` 2.110 (o pacote não está instalado aqui).

---

## Respostas às 4 perguntas

**1. A primeira conta e as seguintes chegam ao Dashboard sem travar?**
Com o gatilho `handle_new_user` no banco, sim: a primeira conta vai de Criar conta a `/setup` (ou ao cartão "Confira seu e-mail" e, depois do link, a `/` → `/setup`), e as seguintes vão ao Dashboard ou a "aguardando aprovação" quando a cópia exige aprovação. Pontos onde trava:
- "Aguardando aprovação" sem saída real: a conta sem perfil que entra pelo Entrar ("Verificar de novo" nunca muda; só "Sair"). Já conhecido (auditoria, bloqueio 3). A mesma conta, vinda do link de confirmação, entra na plataforma sem organização (ENT-2, novo).
- Carregando sem fim: "Abrindo o onboarding…" quando o progresso não lê nem cria (ENT-6), inclusive para o admin recém-criado sem `org_id`, que o Criar conta leva direto a `/setup`.
- O guard, a `/` e a chegada têm teto de 4 s: não prendem.

**2. O que a pessoa vê:**
- Link de confirmação vencido ou já usado: o Entrar comum, sem aviso (ENT-12, já conhecido). Link de senha nova vencido: "Este link não vale mais", certo, menos com outra sessão aberta no navegador (ENT-18).
- Senha errada: "E-mail ou senha não conferem. Confira os dois e tente de novo.", com o foco na senha e o quadrado tremendo (só no celular; a dúvida de tela larga já está no ESTADO, item 11).
- E-mail não confirmado: o cartão "Confira seu e-mail", que já reenvia o link (no máximo um a cada 60 s por aba) e tem "Reenviar o link". Criar conta com e-mail já confirmado mostra o mesmo cartão sem mandar nada (ENT-3).
- Sessão vencida: chamada de function com 401 renova e repete sozinha; se o check periódico vê o token recusado, aparece "Sua sessão terminou. Entre de novo."; se o refresh token morreu no boot ou na renovação, volta ao Entrar sem aviso (ENT-4).
- Conta desativada no meio do uso: em até 5 min (ou ao voltar à aba) a pessoa cai no Entrar sem nenhuma frase (ENT-4). No próximo Entrar: "Esta conta está bloqueada. Fale com quem administra o Flow CRM."
- Aba aberta há dias com a versão velha: no Chrome e no Safari a tela lazy que falha recarrega uma vez sozinha; no Firefox, não, e aparece "Algo deu errado" com o erro em inglês (ENT-9). Os dados ficam velhos (cache com `staleTime: Infinity`, sem releitura no foco), e mudança de papel ou de aprovação só vale depois de recarregar.

**3. Recarregar ou fechar no meio do onboarding:**
- Retoma pela fase certa: `faseInicial` lê `setup_progress`, e cada resposta da conversa grava na hora. Perde-se o texto digitado e ainda não enviado (esperado) e a transcrição (a conversa reabre com "bem-vindo de volta").
- Perde o que foi digitado: a descrição do negócio, se a gravação falha (ENT-7); a atendente gerada e ainda não aprovada (gera de novo, gastando IA); as mudanças do "Seu CRM" antes do "Aprovar" (provável, o planejador guarda só em memória).
- Importação em andamento: o navegador pergunta antes de fechar; a etapa "dados" já foi gravada antes do motor começar; a importação cortada fica pela metade (já conhecido, ESTADO "Para depois" 9).
- Grava duas vezes: as dúvidas frequentes e as objeções da atendente (ENT-5); o perfil da atendente no "tentar de novo" (já conhecido, ESTADO linha 46); o kit inicial aplicado de novo depois de falhar no meio (ENT-13).

**4. Tour, convite e avisos se sobrepõem?**
Pelo código, a coordenação está certa: o convite do canto só aparece depois do tour visto e com o botão do canto à vista; o botão do canto some enquanto o tour, o símbolo em voo ou a chegada ocupam o canto; o painel da assistente fecha quando o tour começa; os avisos (sonner) ficam no alto, no meio; no `/setup`, no `/auth` e no `/pending-approval` não há assistente. O que só se vê na tela já está anotado: o balão do tour cobrindo parte do cartão no celular (ESTADO "Para depois" 8) e o aviso do canto cobrindo o botão do guia em vídeo (ESTADO "Para depois" 14). O resto vai em "Para testar ao vivo" (itens 9 a 11).

---

## Achados

### ENT-1 A restrição de domínio do cadastro só vale na tela
- Gravidade: BLOQUEIA
- Onde: `/auth`, Criar conta; Configurações › Segurança, "restringir domínio"
- Passos: com "restringir cadastro por domínio" ligado e "exigir aprovação" desligado, alguém chama o cadastro do Auth direto (a chave pública está no bundle), com um e-mail de fora.
- Acontece / Deveria: a conta nasce e, sem aprovação exigida, entra aprovada na empresa, com acesso aos dados do CRM. Deveria ser recusada no servidor.
- Causa: o domínio só é conferido em `validate-signup`, que o navegador chama antes do `signUp` (`src/contexts/AuthContext.tsx:185-187`); o `supabase.auth.signUp` da linha 190 não depende dele. A function que "espelha o `handle_new_user`" (`supabase/functions/bootstrap-profile/index.ts:9-10, 91-99`) decide a aprovação só por `require_account_approval`, sem olhar o domínio. Nenhuma migration do repositório lê `allowed_email_domains`.
- Correção sugerida: conferir o domínio dentro do `handle_new_user` (ou num hook de cadastro do Auth) e, fora do domínio, nascer sem aprovação e inativo.
- Confiança: provável (falta ler o corpo de `handle_new_user` no banco: `select pg_get_functiondef('public.handle_new_user()'::regprocedure)`)
- Já conhecido: não

### ENT-2 Conta sem perfil entra na plataforma sem organização
- Gravidade: BLOQUEIA
- Onde: a `ProtectedRoute` de todas as rotas internas; `/` e `/setup`
- Passos: cópia sem o gatilho de perfil (ou com ele quebrado), confirmação de e-mail ligada. A pessoa cria a conta e abre o link do e-mail.
- Acontece / Deveria: o link abre `/` já com sessão; o perfil não existe, a guarda deixa passar e a pessoa cai no Dashboard sem `org_id`: listas vazias, todo salvar diz "Organização não carregada", nada de onboarding. Se em vez disso ela usa o Entrar, cai em "aguardando aprovação" para sempre. O mesmo estado leva a dois lugares, e nenhum resolve. Deveria chamar o `bootstrap-profile` quando o perfil falta (no link e no Entrar) e, se ainda faltar, mostrar uma tela com o que fazer.
- Causa: `src/components/auth/ProtectedRoute.tsx:58-59` só barra com `profile` presente: `if (profile && !isActive) ...` e `if (profile && !isApproved && !allowUnapproved) ...`; com `profile === null` e `profileSettled`, segue para `children`. O `bootstrap-profile` só roda no `signUp` com sessão (`AuthContext.tsx:207-217`).
- Correção sugerida: com `profileSettled && !profile`, chamar `bootstrap-profile` uma vez e recarregar o perfil; sem sucesso, uma tela própria ("Sua conta não terminou de ser criada") com "Tentar de novo" e "Sair".
- Confiança: confirmado no código
- Já conhecido: em parte (auditoria `REMIX_2026-11-13.md`, bloqueio 3, descreve o "aguardando aprovação" pelo Entrar; a entrada sem organização pelo link e pela guarda não está lá)

### ENT-3 Criar conta com e-mail já cadastrado mostra "Confira seu e-mail" e nada chega
- Gravidade: CORRIGIR
- Onde: `/auth`, Criar conta, cartão "Confira seu e-mail"
- Passos: confirmação de e-mail ligada. Criar conta com um e-mail que já tem conta confirmada.
- Acontece / Deveria: o Auth não devolve erro (devolve um usuário sem `identities`, para não revelar o cadastro) e não manda e-mail. A tela diz "Enviamos um link de confirmação para…" e a pessoa espera um e-mail que não vem; "Reenviar o link" também não resolve. Deveria dizer "Este e-mail já tem uma conta. Entre com ele." com o botão Entrar (o `ERRO_EMAIL_JA_CADASTRADO` já existe).
- Causa: `src/contexts/AuthContext.tsx:190-221` só olha `error` e `session`; nada lê `signUpData.user.identities` (nenhuma ocorrência de `identities` em `src/`). `SignupForm.tsx:165-171` então abre o cartão.
- Correção sugerida: `if (signUpData.user && signUpData.user.identities?.length === 0) return { error: "already registered" }`, que o `traduzirErroConta` já leva ao texto certo.
- Confiança: confirmado no código (o comportamento do Auth é o documentado; ver o item 1 de "Para testar ao vivo")
- Já conhecido: não

### ENT-4 Conta desativada ou rejeitada no meio do uso cai no Entrar sem aviso (e a sessão vencida também)
- Gravidade: CORRIGIR
- Onde: qualquer tela interna e `/pending-approval`; o destino é `/auth`
- Passos: um admin desativa (ou rejeita) a pessoa com a aba dela aberta. Esperar até 5 min ou trocar de aba e voltar. Para a sessão vencida: abrir o app com o refresh token já revogado.
- Acontece / Deveria: a tela troca para o Entrar, sem nenhuma frase. A pessoa acha que caiu ou que errou algo e tenta entrar de novo. Deveria ver "Sua conta foi desativada. Fale com quem administra o Flow CRM." (ou "Sua sessão terminou. Entre de novo.").
- Causa: `src/contexts/AuthContext.tsx:42-45` faz `signOut()` e `return`, sem toast (o toast só existe no ramo `unauthenticated`, linhas 48-53); `ProtectedRoute.tsx:25-27` e `:58` também saem calados. O texto "Sua conta foi desativada." só existe no `signIn` (`AuthContext.tsx:175-177`). No refresh token morto o `onAuthStateChange` entrega `null` e a guarda leva a `/auth` sem dizer nada.
- Correção sugerida: guardar o motivo (ex.: `sessionStorage` "via:saida" = "desativada" | "sessao") antes do `signOut` e o `/auth` mostrar o `Aviso` correspondente uma vez.
- Confiança: confirmado no código (a parte do refresh token morto é provável: depende do evento que o `auth-js` emite)
- Já conhecido: não

### ENT-5 Reescrever a atendente duplica as dúvidas frequentes e as objeções
- Gravidade: CORRIGIR
- Onde: `/setup`, passo "Atendente" (pelo "Voltar", pelo "Refazer os primeiros passos" ou no "Tentar de novo" depois de uma falha)
- Passos: com a atendente já gravada, voltar ao passo Atendente, responder "Quero ajustar", pedir uma mudança e aprovar. Ou: na primeira vez, a gravação das objeções falha e a pessoa escolhe "Tentar de novo".
- Acontece / Deveria: cada reescrita insere um conjunto novo de FAQs e objeções por cima dos que já estavam (a base de conhecimento fica com perguntas repetidas, e a IA de atendimento lê todas). No "Tentar de novo", as FAQs que já tinham entrado entram de novo. Deveria trocar as que vieram do setup ou pular as que já existem.
- Causa: `src/components/setup/conversa/acoes/atendente.ts:202-212` grava o perfil, depois `importarFaqs(faqs)` e `importarObjecoes(objecoes)` dentro do mesmo `comTentativas`; `blocos = null` (linha 334) faz gerar FAQs novas a cada ajuste. `src/hooks/useAIConfig.ts:211-214` e `:283-286` fazem `insert` puro, sem conferir repetição.
- Correção sugerida: deduplicar pela pergunta (e pela objeção) antes do insert, e separar o perfil, as FAQs e as objeções em tentativas próprias.
- Confiança: confirmado no código
- Já conhecido: em parte (ESTADO, linha 46, fala só do perfil gravado de novo, numa versão igual)

### ENT-6 "Abrindo o onboarding…" sem fim quando o progresso não carrega
- Gravidade: CORRIGIR
- Onde: `/setup`, antes da primeira fase
- Passos: abrir `/setup` com a rede caindo, ou com uma regra de acesso que recuse `setup_progress`; ou criar a primeira conta numa cópia em que o perfil nasce sem `org_id` (o Criar conta navega direto para `/setup`).
- Acontece / Deveria: depois das 3 tentativas do React Query, a tela fica para sempre em "Abrindo o onboarding…", sem erro nem "Tentar de novo". Sem `org_id`, a consulta nem roda e fica igual. Deveria mostrar o erro com "Tentar de novo" (e, sem organização, dizer isso).
- Causa: `src/components/setup/FluxoSetup.tsx:100-112`: `if (fase || isLoading || progresso === undefined) return;` não lê `error` nem o caso `enabled: false`; o `espera` (linhas 197-203) é o único retorno. `useSetupProgress` (`src/hooks/useSetup.ts:216-234`) fica desligada com `orgId` nulo.
- Correção sugerida: tirar `isError` e `!orgId` do `useSetupProgress` e mostrar o aviso com `refetch()`.
- Confiança: confirmado no código
- Já conhecido: não

### ENT-7 Falha ao gravar o negócio perde o texto e pula a etapa
- Gravidade: CORRIGIR
- Onde: `/setup`, passo "Seu negócio", a resposta longa sobre a empresa
- Passos: escrever a descrição do negócio (até 1.500 caracteres) e enviar com a rede instável.
- Acontece / Deveria: a conversa diz "Não consegui gravar (…). Vamos seguir; dá para completar em Configurações › Geral." e marca "empresa", "voce" e "publico" como puladas. O texto digitado some, sem "tentar de novo". Nas outras perguntas a conversa pergunta de novo com o texto guardado (`useConversa.ts:374-378`). Deveria oferecer "Tentar de novo" com o texto de volta no campo.
- Causa: `src/components/setup/conversa/acoes/negocio.ts:111-117`: no `catch` do `s.gravar(patch)` fala e devolve `{ pulou: true, etapasTambem: ["voce", "publico"] }`.
- Correção sugerida: usar `comTentativas` em volta do `gravar` e, ao desistir, pular só "empresa".
- Confiança: confirmado no código
- Já conhecido: não

### ENT-8 "Sair" sem rede não sai e não avisa
- Gravidade: CORRIGIR
- Onde: menu da conta (pé do menu e topo do celular), "Sair"; `/pending-approval`, "Sair"
- Passos: desligar a rede (ou com o Auth fora) e tocar em "Sair".
- Acontece / Deveria: o `auth-js` devolve o erro do `/logout` e mantém a sessão local; o menu navega para `/auth`, o `/auth` vê a sessão e manda de volta para `/`. A pessoa continua dentro, sem saber. Num computador compartilhado isso é sério. Deveria sair localmente de qualquer jeito.
- Causa: `src/contexts/AuthContext.tsx:233` faz `await supabase.auth.signOut()` e ignora o `{ error }`; `src/components/casca/MenuDaConta.tsx:33-39` navega em seguida.
- Correção sugerida: se o `signOut()` devolver erro, repetir com `{ scope: "local" }`.
- Confiança: provável (o `auth-js` 2.110 só tira a sessão local quando o erro é 401, 403 ou 404; conferir no item 4 de "Para testar ao vivo")
- Já conhecido: não

### ENT-9 Aba velha no Firefox: a tela não recarrega e mostra o erro em inglês
- Gravidade: CORRIGIR
- Onde: qualquer rota lazy (Dashboard, `/setup`…), depois de uma publicação
- Passos: no Firefox, deixar a aba aberta, publicar uma versão nova e abrir outra tela.
- Acontece / Deveria: o Firefox diz "error loading dynamically imported module"; o app não reconhece, não recarrega e mostra "Algo deu errado em Dashboard" com a mensagem crua em inglês num bloco de código. Deveria recarregar uma vez, como no Chrome e no Safari.
- Causa: `src/lib/staleChunk.ts:16-19` só tem "Failed to fetch dynamically imported module" (Chrome) e "Importing a module script failed" (Safari). `src/components/ErrorBoundary.tsx:70` mostra `error.message` para qualquer erro. O falho de CSS de chunk ("Unable to preload CSS", do Vite) também não está na lista.
- Correção sugerida: acrescentar "error loading dynamically imported module" e "Unable to preload CSS", ouvir `vite:preloadError` em `main.tsx`, e tirar a mensagem crua da tela (só no console).
- Confiança: confirmado no código
- Já conhecido: não

### ENT-10 Sair e entrar com outra conta na mesma aba mostra dados da conta anterior
- Gravidade: CORRIGIR
- Onde: o `QueryClient` do app (`src/App.tsx:48-57`)
- Passos: a pessoa A entra, abre Configurações › Integrações (ou o Inbox), sai; a pessoa B entra na mesma aba, sem recarregar.
- Acontece / Deveria: o cache continua com `staleTime: Infinity` e `refetchOnMount: false`, e nada o limpa ao sair. As consultas por empresa que dependem de quem está logado mostram o dado de A para B. Exemplo: `["email-connection", orgId]` (`src/hooks/useEmailConnection.ts:12-22`) filtra por `user_id`, mas a chave só tem a empresa: B vê "Gmail conectado" com a conta de A. Também `["team-members"]` não tem nem a empresa. Deveria começar do zero a cada troca de pessoa.
- Causa: não há `queryClient.clear()` em lugar nenhum (`grep` em `src/`); o `AuthContext` só zera perfil e papel (`AuthContext.tsx:92-93`).
- Correção sugerida: no `applySession`, quando o id do usuário muda (inclusive para `null`), chamar `queryClient.clear()`.
- Confiança: confirmado no código (quais dados aparecem depende das regras de acesso de cada tabela)
- Já conhecido: não

### ENT-11 `ensure-auth-trigger` roda para qualquer visitante e conta quantas pessoas e admins existem
- Gravidade: CORRIGIR
- Onde: `TriggerHealthCheck` em `src/App.tsx:59-77`, montado para todas as rotas (até `/f/:slug`, o formulário público); `supabase/functions/ensure-auth-trigger/index.ts`
- Passos: abrir qualquer página do app sem login (ou chamar a function com a chave pública).
- Acontece / Deveria: a function não confere quem chama, roda `garantir_infra_do_projeto` e `ensure_auth_trigger` com a chave de serviço a cada aba nova, e devolve `counts.profiles`, `counts.admins` e o texto cru do erro do banco (`message: RPC ... failed: <erro>`). Deveria responder só `ok` e rodar a infra uma vez (ou só para admin).
- Causa: `ensure-auth-trigger/index.ts:11-112` sem nenhuma checagem de usuário; linhas 33, 46-49 e 99-102 devolvem o erro e as contagens. A linha 2 usa `import ... from "npm:@supabase/supabase-js@2/cors"`, contra a regra do `CLAUDE.md` ("nada de import de npm puro") e diferente das outras 69 functions.
- Correção sugerida: tirar `counts` e o texto do erro da resposta (só no log), aceitar só sem nada a fazer ou com admin, e trocar o import pelo `corsHeaders` local.
- Confiança: confirmado no código
- Já conhecido: em parte (a ordem das RPCs e o `auth_trigger_checked` gravado na falha estão no bloqueio 3 da auditoria; a exposição e o import, não)

### ENT-12 Link de confirmação vencido ou já usado cai no Entrar sem aviso
- Gravidade: CORRIGIR
- Onde: o retorno do link do e-mail em `/`
- Passos: abrir um link de confirmação vencido ou já usado.
- Acontece / Deveria: `/#error=access_denied&error_code=otp_expired…` vai para `/auth` e a guarda descarta o hash: a pessoa vê o Entrar comum. Deveria ver "Este link já foi usado ou venceu…" com "Reenviar o link".
- Causa: `src/App.tsx:98` + `ProtectedRoute.tsx:50` (`<Navigate to="/auth" replace />` sem o hash); nenhum código lê `error_code` (grep).
- Correção sugerida: a da auditoria (ler o hash em `main.tsx` e passar ao `/auth`). O "Reenviar o link" já existe no cartão (PR #38).
- Confiança: confirmado no código
- Já conhecido: sim (`auditoria/REMIX_2026-11-13.md`, "Ressalvas", "Retorno do link de confirmação"; a parte do reenvio já foi resolvida)

### ENT-13 Kit inicial que falha no meio duplica o que já entrou ao aplicar de novo
- Gravidade: CORRIGIR
- Onde: Configurações › Primeiros passos › Kit inicial, "Aplicar N itens"
- Passos: montar o kit, aplicar com a rede caindo no meio (ex.: depois das automações, antes das sequências), ver o erro e tocar em "Aplicar" de novo.
- Acontece / Deveria: o primeiro envio já gravou parte (automações, modelos) e não marcou `starter_kit_applied_at`; o segundo grava tudo de novo, e as automações e os modelos ficam repetidos, sem aviso de "já aplicado". O toast de erro pode mostrar a mensagem crua do banco (quando o erro chega como `Error`). Deveria lembrar o que entrou e aplicar só o resto.
- Causa: `src/hooks/useStarterKit.ts:74-145`, inserts um a um sem transação nem marca de progresso; `starter_kit_applied_at` só no fim (linha 144). `KitInicialSettings.tsx:57-58` mostra `e.message`.
- Correção sugerida: tirar do kit em memória cada item que gravou (ou fazer a aplicação numa function com transação) e traduzir o erro.
- Confiança: confirmado no código
- Já conhecido: não

### ENT-14 O aviso "Confirme o e-mail. Depois, um administrador libera a sua entrada." quase nunca aparece
- Gravidade: DETALHE
- Onde: `/auth`, Criar conta, cartão "Confira seu e-mail"
- Passos: cópia com confirmação de e-mail e aprovação ligadas; criar uma conta que não é a primeira.
- Acontece / Deveria: o cartão não diz que a conta também espera um admin, e a pessoa só descobre depois do link. Deveria dizer os dois passos.
- Causa: `AuthContext.tsx:203-206` lê `profiles` logo depois do `signUp`, sem sessão; com a regra de acesso fechada para anônimo, `prof` vem nulo, `isApproved` fica `undefined` e `SignupForm.tsx:169` passa `precisaAprovacao: false`. Se a leitura der certo sem sessão, o problema é outro: `profiles` aberto para anônimo (o ESTADO, linha 36, já pede para conferir essa regra).
- Correção sugerida: o `validate-signup` devolver `requerAprovacao` (ele já lê `project_config`) e o cartão usar isso.
- Confiança: provável (depende da regra de acesso de `profiles` para anônimo)
- Já conhecido: em parte (ESTADO, linha 36, só a leitura de `profiles` sem sessão)

### ENT-15 Erros crus, em inglês ou técnicos, na conversa do onboarding e nas functions da entrada
- Gravidade: DETALHE
- Onde: `/setup`, conversa ("Não consegui salvar (…)", "Não deu certo: …", "Não consegui escrever a atendente agora: …"); Kit inicial (toast); respostas das functions
- Passos: qualquer falha do banco ou de function no meio da conversa (ex.: regra de acesso recusando).
- Acontece / Deveria: a frase leva o texto do erro como veio, por exemplo "Não consegui salvar (new row violates row-level security policy for table "organizations"). Vamos tentar de novo?". Deveria dizer o que houve em português e o que fazer.
- Causa: `src/components/setup/conversa/acoes/comum.ts:13-17` (`mensagemDe` devolve o `message` cru) usado em `useConversa.ts:377, 418, 432, 440`, `acoes/comum.ts:40`, `acoes/atendente.ts:263, 273`, `acoes/negocio.ts:115`. Nas functions: `bootstrap-profile/index.ts:111` e `:125` e `extract-business-profile/index.ts:126` devolvem `err.message`/`profErr.message`; `ensure-auth-trigger` (ENT-11).
- Correção sugerida: passar o erro por um tradutor curto (rede, sessão, permissão, genérico) antes de falar; nas functions, a frase fixa na resposta e o detalhe no log, como já faz a `demo-data`.
- Confiança: confirmado no código
- Já conhecido: não

### ENT-16 Travessões em textos da tela da entrada
- Gravidade: DETALHE
- Onde e causa:
  - Ajuda › "Sua conta hoje", vindo do checklist do setup: `src/hooks/useSetupChecklist.ts:61, 63, 76, 84` ("IA em rascunho, sem instruções salvas — finalize…").
  - A conversa do onboarding e outras telas, quando uma function dá 401 ou 404: `src/integrations/supabase/functionError.ts:3-4` ("…entre de novo para continuar — nada do que você preencheu foi perdido.") e `:44` ("…publicada neste projeto — publique…").
  - Configurações › Primeiros passos › Extras: `src/pages/SettingsPage.tsx:337, 341`.
  - Nome dos modelos de e-mail do kit: `src/hooks/useStarterKit.ts:108` (`${s.name} — etapa ${j + 1}`).
  - Exemplo do tom "Consultivo": `src/hooks/useSetup.ts:130` (se ainda aparece em alguma tela).
- Acontece / Deveria: a regra do projeto é sem travessão.
- Correção sugerida: trocar por ponto, dois-pontos ou vírgula.
- Confiança: confirmado no código
- Já conhecido: não

### ENT-17 `useOnboarding` (tabela `onboarding_progress`) é código morto
- Gravidade: DETALHE
- Onde: `src/hooks/useOnboarding.ts`
- Acontece / Deveria: só aparece num `vi.mock` de `DashboardPage.test.tsx:17`; o próprio `OnboardingSettings.tsx:12-14` diz que a tabela é "morta". Ele ainda cria linha em `onboarding_progress` se alguém o montar.
- Correção sugerida: apagar o hook e o mock.
- Confiança: confirmado no código
- Já conhecido: não

### ENT-18 Link de senha nova vencido, com outra sessão aberta, troca a senha da conta aberta
- Gravidade: DETALHE
- Onde: `/auth/reset-password`
- Passos: com uma conta já logada no navegador, abrir um link de senha nova vencido ou já usado (ou de outra conta).
- Acontece / Deveria: em vez de "Este link não vale mais", a tela abre "Crie uma senha nova" e grava a senha da conta que estava aberta. Deveria exigir o sinal do link (o hash de recuperação ou o evento `PASSWORD_RECOVERY`).
- Causa: `src/pages/ResetPasswordPage.tsx:58-61`: `if (data.session) setStatus("ready")` aceita qualquer sessão.
- Correção sugerida: liberar só com `isRecoveryHash` ou o evento `PASSWORD_RECOVERY`; com hash de erro (`error_code`), "Este link não vale mais".
- Confiança: confirmado no código
- Já conhecido: não

---

## Para testar ao vivo

1. **ENT-3.** Cópia com confirmação ligada. `/auth` › Criar conta com um e-mail já confirmado. Observar: o cartão "Confira seu e-mail" aparece? Chega algum e-mail? Na aba Rede, a resposta do `/auth/v1/signup` traz `identities: []`?
2. **ENT-2.** Numa cópia de teste sem o gatilho `on_auth_user_created`: criar conta, abrir o link do e-mail. Observar onde cai (Dashboard sem dados?) e o "Organização não carregada" ao salvar um contato. Depois, sair e usar o Entrar: cai em "aguardando aprovação"?
3. **ENT-4.** Conta membro logada numa aba; noutra, o admin desativa em Configurações › Equipe. Na aba do membro, trocar de aba e voltar (depois de 1 min). Observar: alguma frase no `/auth`? Entrar de novo mostra "Esta conta está bloqueada…"?
4. **ENT-8.** Logado, DevTools › Rede › Offline, menu da conta › Sair. Observar se volta para dentro da plataforma. Repetir em `/pending-approval` › Sair.
5. **ENT-9.** No Firefox: abrir o app, publicar uma versão nova (ou, no build local, apagar um `assets/*.js` de uma página) e abrir essa página. Observar a tela "Algo deu errado" e a mensagem. No Chrome, repetir apagando só o `.css` da página: recarrega ou mostra o erro?
6. **ENT-10.** Entrar como A, conectar o Gmail (ou só abrir Configurações › Integrações), sair pelo menu e entrar como B na mesma aba. Observar o cartão do Gmail e a lista de Equipe.
7. **ENT-6.** Admin com setup pendente: DevTools › Rede bloqueando `rest/v1/setup_progress`, abrir `/setup`. Esperar 15 s. Observar se sai de "Abrindo o onboarding…".
8. **ENT-5.** Concluir o onboarding; em Configurações › IA, contar as dúvidas frequentes. Barra do `/setup` › Voltar até "Atendente" › "Quero ajustar" › "mais formal" › "parece bom". Contar de novo.
9. **Tour no celular (390 × 844):** conta nova, terminar o onboarding até a chegada. Em cada parada, observar se o balão cobre o item do dock apontado, o botão do canto ou o aviso do onboarding; e se "Pular tour" e "Próximo" ficam inteiros na tela.
10. **Convite do canto no celular:** depois do tour, esperar o convite "Posso deixar sua IA de atendimento mais afiada agora. Quer ver?". Observar se ele cobre o último item do dock ou um botão no pé da tela (ex.: Negócios › Lista, a última linha).
11. **Avisos sobre o tour:** com o tour na última parada (balão no alto, no meio), provocar um aviso (ex.: copiar um link). Observar se o aviso cobre o "Começar a usar".
12. **Criar conta com rede lenta:** DevTools › Slow 3G, bloquear `functions/v1/validate-signup`. Observar se o botão fica em "Criando sua conta" para sempre, sem como cancelar (o rodapé fica `inert`).
13. **ENT-18.** Logado como A, abrir um link de senha nova já usado. Observar se aparece "Crie uma senha nova".
14. **Console no primeiro acesso:** abrir `/auth` numa aba anônima e ver se aparece "[Auth Setup] Trigger check failed" e a resposta do `ensure-auth-trigger` com `counts` (ENT-11).

## Dúvidas de produto

1. **Cadastro com e-mail já existente (ENT-3):** dizer "Este e-mail já tem uma conta" revela que o e-mail está cadastrado. Recomendo dizer, porque a plataforma é de uma empresa só e o ganho para quem se cadastra é maior. Alternativa: um texto neutro no cartão ("Se este e-mail já tem conta, entre com ele.").
2. **Domínio restrito com aprovação desligada (ENT-1):** fora do domínio, a conta deve ser recusada ou nascer esperando aprovação?
3. **"Continuar depois" vale só por aba** (`sessionStorage`): uma aba nova (um link do e-mail, por exemplo) volta para o onboarding. É o desejado?
4. **"Refazer os primeiros passos"** termina na chegada da plataforma, mas o tour não volta para quem já viu. Deve voltar? (Que o Refazer não limpe perfil, canal, chave e contatos já está no ESTADO, "Para depois" 9.)
5. **Membro desativado no meio do uso:** a checagem é a cada 5 min. Basta, ou o servidor deve encerrar na hora (o `equipe` já bloqueia o login; o token continua valendo até 1 h no PostgREST)?

acoes_com_efeito: []
