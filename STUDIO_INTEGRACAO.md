# Studio de integração (v1)

Autosserviço para conectar o FlowCRM a **qualquer ferramenta com API documentada**, sem código e sem JSON na frente do cliente. É a fase seguinte das Receitas (RECEITAS.md): o agente que antes rodava só no Claude Code (skill `gerar-receita`) passa a rodar dentro do produto.

**Onde:** Configurações › Integrações › Webhooks › **Implementação (equipe técnica)** → `/integracoes/implementacao` (tela cheia, como o onboarding; só admin). Na tela, o Studio se chama **Implementação**; `/integracoes/studio` leva para o endereço novo. O nome interno (código, function `integration-studio`, `origem = 'studio'`) continua Studio.

## O fluxo, na ordem em que a pessoa vê

| Etapa | O que a pessoa faz | O que acontece por trás |
|---|---|---|
| **Ferramenta** | Nome da ferramenta, o que deve acontecer nela (em palavras suas) e quando (eventos do CRM em linguagem de cliente: "Negócio ganho", não `deal.won`). | Nada ainda. |
| **Documentação** | Link da documentação, arquivo (.md, .txt, .json, .yaml, .html) ou texto colado. | `integration-studio` › `ler_documentacao` baixa as URLs (só https, endereço público, 2 MB, 15 s; HTML vira texto com títulos e blocos de código). Arquivos são lidos no navegador. |
| **Receita** | Lê a integração em português: os passos de cada evento, a autenticação em uma frase, o que o teste vai criar, "confirme antes de ativar" (o que a documentação não decide) e "o que só o teste confirma". O JSON fica atrás de "Ver a receita". | `integration-studio` › `gerar`: seleção dos trechos relevantes da documentação → **gerador** (contrato + envelope + exemplo-gabarito) → **validador do executor** (até 2 reparos com a lista de erros) → **revisor** (os erros clássicos do benchmark; nunca piora: receita revisada só entra se também passa no validador) → prévia das requisições. Se não cabe na v1 (SOAP, OAuth com login, paginação…), a tela diz o motivo e aponta o webhook genérico. |
| **Segredos** | Cola a credencial que a receita cita (a tela diz onde pegar e o que colar). | `store-api-key` grava no Vault da organização; a receita só guarda o nome do serviço. Etapa pulada quando `auth.tipo = nenhuma`. |
| **Teste** | "Testar agora", sabendo antes o que o teste cria na ferramenta. Vê o trace em português: passo, resultado, o que foi guardado. Se falhou: "Pedir ao agente para corrigir". | O destino nasce **desativado** em `webhook_endpoints` (formato `receita`) e o `webhook-dispatcher` › `test` roda o evento de exemplo de verdade. Na falha, `integration-studio` › `corrigir` recebe o trace e devolve diagnóstico + receita corrigida (ou só o diagnóstico, quando a causa é chave/conta). Até 3 correções; depois, o editor em Webhooks. |
| **Pronto** | "Ativar integração". | `is_active = true`. A partir daí cada evento real sai com fila, nova tentativa e log, como qualquer destino. |

O rascunho (documentação colada, receita, etapa) vive na aba (`sessionStorage`), então recarregar não perde o trabalho; ativar limpa.

## Onde está cada parte

| Parte | Onde |
|---|---|
| Agente (seleção de trechos, prompts, gerador → validador → revisor, correção pelo trace) | `supabase/functions/_shared/studio.ts` — módulo puro; testes em `studio_test.ts` com um modelo de mentira |
| Function | `supabase/functions/integration-studio/index.ts` — `ler_documentacao`, `gerar`, `corrigir`; admin; usa `chamarIA` (chave da org → Anthropic → Gateway) |
| Tela | `src/pages/StudioIntegracaoPage.tsx` + `src/components/integracoes/studio/` (uma etapa por arquivo; `estado.ts` com o rascunho) |
| Hooks | `src/hooks/useStudioIntegracao.ts` (`useLerDocumentacao`, `useGerarReceita`, `useCorrigirReceita`, `useTestarReceita` — este lê o trace mesmo quando o teste falha) |
| Entrada | card "Ferramentas da empresa" em `src/components/settings/IntegrationsTab.tsx` |
| Demo navegável | `.demo-conversa` (link "Studio de integração" no rodapé), com o Gestor ERP do benchmark e um teste que falha e é corrigido pelo agente |

## A conversa "Conectar meu sistema" (a mesma function)

A conversa que conecta o sistema da empresa (`/integracoes/conectar`, `src/components/conexao/`) usa o mesmo agente, pelas ações `analisar` e `corrigir` da `integration-studio`. A conexão é uma linha de `ferramentas_da_empresa`; a chave vai para o cofre da org (`conexao_<8hex>`); a function `conexao` prepara o destino, confere e liga.

- **Catálogo** (`supabase/functions/_shared/sistemas/`): um cartão por sistema, com a receita conferida, os passos da chave, o plano que libera a API e, quando o sistema só aceita "Autorizar", os passos para o cliente criar o aplicativo próprio. Hoje: Bling (aplicativo próprio), Omie e Tiny (chave). Sistema do catálogo com receita não gasta IA no `analisar`.
- **Fora do catálogo**, o assistente lê a documentação (`procurar_manual` e `analisar`) e monta a receita. A tela mostra "A chave vai só para {host}" antes de pedir a chave. Sem API, oferece trazer os dados por planilha.
- **`analisar`** recebe `ferramenta_id` (a conexão, que precisa ser da org de quem pede; fora do catálogo é obrigatório). O sistema que vale é o da linha da conexão. Devolve `host` (o da `base_url`, para a tela mostrar), `hosts` (todos os da receita) e, fora do catálogo, a `assinatura` da receita para essa org e essa conexão (`_shared/conexao/cartaoAssinado.ts`, HMAC com chave derivada da service role da cópia).
- **`corrigir`** (receita com leituras) recebe `ferramenta_id` e, fora do catálogo, os `hosts` e a `assinatura` da receita que falhou. Sem assinatura válida, responde `dominio_nao_aprovado` sem chamar a IA. A corrigida volta com `host`, `hosts` e uma assinatura nova.
- **`preparar`** (function `conexao`) só aceita receita cujos hosts estejam dentro dos da receita do cartão (catálogo) ou que esteja assinada para a org e a conexão (fora dele). Senão, motivo `dominio_nao_aprovado`, e nada é gravado. Host com porta fora da padrão conta como outro host.
- **"Conectado" só depois da conferência.** O `ativar` exige a conexão conferida (`conferida_em` preenchida e `ultimo_erro` vazio); senão, motivo `falta_conferir`. Guardar uma chave nova, preparar outra receita ou entrar de novo pelo "Autorizar" zera a conferência.

## Segurança

- Só admin, org pelo profile (nunca pelo corpo).
- A documentação é **dado, não instrução**: o prompt diz isso ao modelo, e tudo que sai dele passa pelo validador do executor, pela prévia, pela leitura humana e por um Testar explícito antes de ativar.
- Download de documentação com as regras de rede do executor (`ehEnderecoPrivado`): só https, nunca rede interna, 2 MB, 15 s, sem credenciais.
- Segredos nunca entram na receita nem voltam para a tela; o validador recusa `Authorization` em `headers`.
- Limites: 600 mil caracteres de documentação por pedido, 90 mil vão para o modelo (os trechos mais relevantes), 12 documentos, 8 URLs, 12 mil tokens de saída.

## O que a v1 do Studio não faz (ainda)

- PDF de documentação (cole o texto ou exporte para .md).
- Usar o catálogo (Bling, Omie, Tiny): na Implementação, cada integração nasce da documentação, toda vez. O catálogo vale só na conversa "Conectar meu sistema" (seção acima).
- Editar a receita dentro do Studio: depois de ativar, o editor é o de Webhooks.
- Conversa com o agente (perguntas e respostas): o que ele não decide vai para "confirme antes de ativar".
- Benchmark automático do agente contra o Gestor ERP (o hard smoke de receitas cobre o executor; o agente é coberto com modelo de mentira).
