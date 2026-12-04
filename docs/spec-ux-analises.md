# Spec: Análises (Metas e a pontuação dos contatos)

Banho de UX, PR 5 (`feat/ux-analises`, trilha Ajustes, sessão do banho de UX). Perguntas em 24/11, às 18:04; ok do Pedro às 18:17 ("Pode começar"), com as 4 recomendações. Sem migration. As functions `assistente` (o catálogo de telas e a ajuda) e `demo-data` (os dados de exemplo) mudam e precisam ser publicadas.

## Decisões
1. **A tela Lead Scoring sai do menu.** As regras vão para Configurações › Vendas › Pontuação (só administrador, como toda Configurações). O histórico de cada contato vai para a ficha dele. Contatos ganha a ordem "Maior pontuação". O endereço antigo `/lead-scoring` abre `/contacts?ordem=pontuacao`. O grupo Análises do menu fica só com Metas. O modelo do CRM gravado já ignora a área que sai (`lerModelo`).
2. **Só os eventos que pontuam.** O código só chama `apply_lead_score` com `message_received`, `conversation_started` e `ai_qualified`. A janela da regra oferece esses 3. Regra antiga com outro evento aparece com o selo "Ainda não pontua" e pode ser editada (para um evento que pontua) ou excluída. A consulta do item 2 das perguntas confirma no banco: se outro evento pontuar, ele entra na lista.
3. **"Pontuação" em todo lugar**, com o número em pontos ("82 pontos"). Sai "Lead Scoring", "Score", "Nota" e "pts". O número que a IA dá na conversa (cartão "O que a IA sabe") vira "Qualificação da IA: 82".
4. **O cartão da meta diz quanto falta e em quantos dias** ("Faltam R$ 20.000,00 em 6 dias"), com o selo "No ritmo" (menta) ou "Atrás do ritmo" (areia): o feito contra a parte do período que já passou. Vale para as métricas que somam (receita, negócios ganhos, negócios criados, ganhos acima de um valor, novos leads, atividades). Taxas, ticket médio e tempo de resposta ficam sem ritmo.
5. **O resto é o padrão das PRs anteriores:** `Pagina` com `CabecalhoDaTela` (uma ação principal); filtros com `FILTRO`; `Tabela`, `Cartao`, `Selo`, `BarraProgresso`, `EstadoVazio`, `Esqueleto`; erro com `<div data-testid="error-state">`, `Aviso tom="erro"` e "Tentar de novo"; excluir pede `Confirmar` (`src/components/settings/Confirmar.tsx`); janela com o erro no campo; sem aviso de sucesso quando a tela mostra a mudança (o aviso fica só quando o item salvo não aparece com o filtro de agora). Datas pelo dia de Brasília (`diaDeBrasilia`). Textos sem travessão e sem inglês.

## Contratos (fundação)
```ts
// src/hooks/useLeadScoring.ts (saem SCORING_EVENTS e ALL_CHANNELS)
export type EventoQuePontua = "message_received" | "conversation_started" | "ai_qualified";
export interface DefinicaoDoEvento { value: EventoQuePontua; label: string; temCanal: boolean }
export const EVENTOS_QUE_PONTUAM: readonly DefinicaoDoEvento[]; // Mensagem recebida · Conversa nova · A IA qualificou o contato (sem canal)
export const EVENTOS_QUE_NAO_PONTUAM: Readonly<Record<string, string>>; // os 6 antigos, com rótulo
export function eventoPontua(tipo: string): tipo is EventoQuePontua;
export function rotuloDoEvento(tipo: string): string; // desconhecido: "Outro evento"
export function canalDaRegra(evento: string, canal: string | null | undefined): string | null; // o evento sem canal grava null
export const REGRA_REPETIDA: string; // "Já existe uma regra com esse evento e esse canal." (campo Canal)
export const REGRA_REPETIDA_SEM_CANAL: string; // "Já existe uma regra com esse evento." (campo Quando, evento sem canal)
export function regraRepetida(regras, nova: { id?: string; event_type: string; channel: string | null | undefined }): boolean; // a janela confere antes de salvar; null igual a null; a edição não conta a própria regra
// useSaveScoringRule: o evento sem canal grava null sempre (inclusive ao editar sem mandar o canal); o 23505 vira a frase acima.
export function useScoreHistory(contactId: string | null, limite?: number); // padrão 50, mais recente primeiro
// useScoringRules, useSaveScoringRule e useDeleteScoringRule: iguais.

// src/lib/pontuacao.ts
export const ORDEM_POR_PONTUACAO = "pontuacao"; // o valor do parâmetro `ordem` de Contatos
export const CAMINHO_DOS_CONTATOS_POR_PONTUACAO = "/contacts?ordem=pontuacao";
export const CAMINHO_DAS_REGRAS_DA_PONTUACAO = "/settings/pontuacao";
export function pontosPorExtenso(n: number): string; // "82 pontos", "1 ponto", "-1 ponto", "0 pontos", "1.250 pontos"
export function variacaoDePontos(n: number): string; // "+10", "-5", "0"
export function motivoNaTela(motivo: string): string; // "IA qualificou na conversa (score 82)" vira "A IA qualificou o contato na conversa (82 de 100)"

// src/lib/metasNaTela.ts
export function formatarValorDaMeta(unidade: Unidade, valor: number): string; // o formatarValor de hoje, sem mudar a saída
export function rotuloDoPeriodo(p: Periodo): string; // "novembro de 2026", "4º trimestre de 2026", "2º semestre de 2026", "2026", "23 a 29 de nov. de 2026"
export const METRICAS_QUE_SOMAM: readonly Metrica[];
export type RitmoDaMeta =
  | { tipo: "sem-ritmo" } | { tipo: "futura"; comecaEm: string } | { tipo: "batida" }
  | { tipo: "andando"; falta: number; diasRestantes: number; noRitmo: boolean }
  | { tipo: "terminou"; faltou: number };
export function ritmoDaMeta(meta: { goal_type: string; target_value: number; period_start: string; period_end: string }, realizado: number | null, hoje: string): RitmoDaMeta;
export function fraseDoRitmo(ritmo: RitmoDaMeta, unidade: Unidade, hoje?: string): string | null; // "Faltam R$ 20.000,00 em 6 dias", "Último dia: falta 1", "Começa em 1 de dez." (com o ano quando é outro), "Faltaram 3"; null em sem-ritmo e batida
export function seloDoRitmo(ritmo: RitmoDaMeta): { texto: "No ritmo" | "Atrás do ritmo"; tom: "menta" | "areia" } | null; // só andando
```
Ritmo (`hoje` vale só pelo dia): fora de `METRICAS_QUE_SOMAM` → sem-ritmo; antes do início → futura; realizado ≥ alvo → batida; depois do fim → terminou; senão andando, com `diasRestantes = fim − hoje + 1` e `noRitmo = realizado/alvo ≥ (hoje − início)/(fim − início + 1)` (realizado nulo conta 0).

Configurações: item `pontuacao` depois de `importacao` ("Pontuação", "Os pontos que cada contato ganha com mensagens, conversas e a IA.", ícone `Award`, `admin: true`, `largura: "lista"`), no grupo Vendas, em `SettingsPage` (`PontuacaoSettings`, em `src/components/settings/pontuacao/`) e em `telas.ts` (`aba("pontuacao", "Pontuação")`). A fundação também tira a `LeadScoringPage` e põe o redirecionamento de `/lead-scoring` no `App.tsx`.

## Tarefas (aceite sim ou não)
| # | Parte | Arquivos | Aceite |
|---|---|---|---|
| F | Fundação (sessão principal) | os contratos acima, o item do catálogo, o esqueleto de `PontuacaoSettings`, `telas.ts`, a rota `/lead-scoring` e testes | os testes dos contratos passam; um teste falha se `EVENTOS_QUE_PONTUAM` deixar de bater com os `p_event` das functions; tsc verde |
| A | Metas | `SalesGoalsPage`, `src/components/metas/**`, `useSalesGoals.test.ts`, `e2e/metas.spec.ts` | kit em tela e janela; período no `Segmentado` (Mês, Trimestre, Semestre, Ano, Datas) com as setas na tela e `CampoDeEscolha` na janela (com Semana); cartão com "..." (Editar, Excluir), barra, valores e a frase do ritmo; excluir com `Confirmar`; sem aviso de sucesso, salvo quando a meta salva não aparece no período ou no responsável escolhido; o teste antigo do `useSalesGoals` não lê migration |
| B | Regras | `src/components/settings/pontuacao/**` | tabela (Regra, Quando, Canal, Pontos, Ativa) com "..." (Editar, Excluir); janela da regra (nome, quando, canal só para evento com canal, pontos, erro no campo); selo "Ainda não pontua"; vazio, erro e carregando; excluir com `Confirmar`; sem aviso de sucesso |
| C | Contatos e ficha | `ContactsPage`, `ContactsTable`, `ContactDrawer`, `ContactMemoryCard`, `GroupsPanel`, `PontuacaoDoContato` (novo), `ContactDetailPage`, `DadosDoNegocio` e testes | "Ordenar contatos" (Mais recentes, Maior pontuação) no endereço (`ordem`); coluna e CSV "Pontuação"; "82 pontos" na gaveta, na ficha e no negócio; a ficha tem "Pontuação" com o total e "De onde vieram os pontos" (10 mais recentes, "Ver mais" até 50), com "Ver as regras" para o administrador; "Qualificação da IA: 82"; "Pontuação mínima" nos grupos |
| D | Menu e assistente | `areas.ts`, `modeloDoCRM.ts`, miniaturas, testes da casca e do modelo, `e2e/navegacao-telas.spec.ts`, `e2e/setup-wizard.spec.ts`, `_shared/assistente/telas.ts` e `instrucoes.ts`, `_shared/ajuda/guias.ts`, testes da assistente | a área some do menu, do tour, do modelo e das miniaturas; a assistente não oferece mais a tela e manda para Contatos e para Configurações › Pontuação; `deno check` da `assistente` verde |

Paralelo: A, B, C e D depois da fundação revisada, cada uma na sua worktree. Cada parte: vitest dos arquivos dela, tsc e eslint dos tocados; prints em 1280 e 390 na junção.

## Fora do escopo
O cálculo e a leitura das metas (`useSalesGoals`, `_shared/metas.ts`; a leitura em páginas é da trilha Bugs); ligar formulário, reunião e negócio criado à pontuação (PR à parte); o resto do cartão "O que a IA sabe"; Dashboard.

## Ajustes da revisão final
Revisão com 4 revisores (um por área), 4 corretores e a checagem só do corrigido. O que mudou além do plano:
- **Fundação:** `useToggleScoringRule` (o interruptor grava só o `is_active`: o resto e o canal ficam como estão) e `regraPontua` (a regra da IA gravada com canal, só por SQL, aparece com "Ainda não pontua" e o canal gravado; salvar de novo grava sem canal). `regraRepetida` também passa o canal gravado por `canalDaRegra`.
- **Metas:** trocar o tipo de período volta ao período de hoje quando hoje cai no período aberto (antes, Mês › Trimestre › Mês caía em outubro); o aviso de "não aparece" diz só o que não bate ("Ela é de outro período."); o selo da métrica sai quando repete o título; "Funil removido" só depois de os funis carregarem; em Datas, no celular, os dois campos ficam lado a lado; a linha do responsável leva `data-via-mask`.
- **Regras:** pontos de -1.000 a 1.000; no celular, os pontos vêm primeiro e o selo "Ainda não pontua" fica numa linha própria; o campo Pontos não usa o teclado só de números (no iPhone ele não tem o sinal de menos).
- **Contatos e ficha:** depois de "Ver mais", o foco vai para o 11º item; a lista aberta volta a 10 na ficha seguinte; com 50 eventos, "Mostrando os 50 mais recentes."; no celular, a ordem "Maior pontuação" mostra os pontos no item.
- **Assistente e ajuda:** a pontuação foi para o guia de Contatos (o do Dashboard volta a se chamar "Dashboard"); o guia de Metas fala do "..."; o mapa diz como abrir Contatos pela pontuação; um teste prende as duas listas de rotas (a do app tem só `/lead-scoring` a mais, para os links antigos); a varredura do e2e pula os interruptores (eles gravam no banco de verdade); em Configurações › IA, "uma nota de 0 a 100" vira "a qualificação da IA, de 0 a 100".
- **Dados de exemplo:** a `demo-data` grava só os eventos que pontuam, com o canal.
- **Fora do escopo, sem pressa:** os cartões antigos da ficha ("O que a IA sabe" e "Histórico") ainda não são do kit, e o cartão novo da Pontuação destoa deles; o foco depois de excluir uma meta cai no começo da página, como nas outras listas; com mais de 1.000 contatos, "Maior pontuação" ordena só os mais recentes (a leitura sem páginas é da trilha Bugs).
