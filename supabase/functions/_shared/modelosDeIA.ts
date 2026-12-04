// Os provedores de IA, as tarefas e o modelo padrão de cada um, sem Deno e sem
// import remoto: o ai.ts (que chama os provedores) lê daqui, e o vitest confere
// que a tela anuncia o mesmo modelo que o servidor usa (src/lib/chaveDaIA.test.ts).

export type ProvedorIA = "anthropic" | "openai" | "gemini" | "gateway";

// Nome do serviço no Vault (api_keys_registry.service_name) de cada chave que a
// organização pode cadastrar. A ordem aqui é a ordem de preferência.
export const SERVICOS_DE_IA = {
  anthropic: "anthropic",
  openai: "openai",
  gemini: "gemini",
} as const;

// "chat" = resposta curta para cliente, prioriza latência.
// "estruturado" = geração longa em JSON/XML, prioriza fidelidade ao formato.
// "analise" = leitura automática que devolve um JSON curto: a análise de cada
// conversa, a classificação de cada ligação e a previsão de fechamento (que
// roda ao abrir um negócio). Roda sozinha, sem ninguém clicar: o volume cresce
// com os leads, então prioriza custo. Fica separada do "estruturado" para
// subir este de modelo sem encarecer cada conversa.
// "otimizacao" = o otimizador do prompt da IA, pedido pelo assistente do CRM.
// Reescreve o prompt inteiro de uma vez e roda em segundo plano, com o painel
// mostrando o progresso: prioriza qualidade, com o modelo mais forte de cada
// provedor e mais tempo para responder (limiteComReserva).
export type TarefaIA = "chat" | "estruturado" | "analise" | "otimizacao";

// Modelos padrão por provedor e tarefa. Todos sobrescrevíveis por env para
// trocar de modelo sem redeploy de código (ver `modeloDaTarefa`, em ai.ts).
//
// ANTHROPIC: Claude Haiku 5.5 nas três tarefas. É o modelo das respostas aos
// clientes (decisão de 10/11/2026: o mais barato da linha, e o mais rápido).
// Fica também nas gerações longas porque um provedor que não é o último da
// fila tem 45 s para responder (LIMITE_COM_RESERVA_MS, em ai.ts) e a geração do
// prompt do agente faz 2 a 3 chamadas de até 8 mil tokens: um modelo mais
// lento estouraria o tempo, a reserva responderia de qualquer jeito e o pedido
// cortado ainda seria cobrado. Para subir de modelo, sem publicar, as tarefas
// do "estruturado" (prompt do agente, kit, Studio, perfil do negócio e
// diagnóstico, todas disparadas por um clique):
// AI_ANTHROPIC_MODEL_ESTRUTURADO=claude-sonnet-5-5.
//
// POR QUE `estruturado` no Gateway NÃO é o gemini-2.5-pro: medido em produção,
// a geração do system prompt no passo 3 do wizard levava 56,0s e 63,2s com o
// pro, contra 18,5s a 29,0s com o flash. Um minuto de espera no meio do
// onboarding é inaceitável, e a comparação das saídas não justificou o custo:
// os dois entregaram os 8 blocos completos, 4 FAQs e 3 objeções, com a mesma
// estrutura XML. O flash foi validado antes de virar default.
//
// Se a fidelidade ao formato passar a falhar em algum setor, o caminho é
// `AI_GATEWAY_MODEL=google/gemini-2.5-pro`, que reverte sem redeploy. Foi
// exatamente assim que esta troca entrou, antes de ser fixada aqui.
//
// Nos outros provedores a "analise" usa o mesmo modelo que o "estruturado"
// usava quando as duas eram uma tarefa só: nada muda para quem já tem chave.
//
// A "otimizacao" usa o modelo mais forte de cada provedor (Sonnet no lugar do
// Haiku, Pro no lugar do Flash). O minuto que o Pro leva, medido acima, aqui
// não pesa: a geração roda em segundo plano, com o progresso no painel.
export const PADRAO: Record<ProvedorIA, Record<TarefaIA, string>> = {
  gateway: { chat: "google/gemini-2.5-flash", estruturado: "google/gemini-2.5-flash", analise: "google/gemini-2.5-flash", otimizacao: "google/gemini-2.5-pro" },
  anthropic: { chat: "claude-haiku-5-5", estruturado: "claude-haiku-5-5", analise: "claude-haiku-5-5", otimizacao: "claude-sonnet-5-5" },
  openai: { chat: "gpt-4.1-mini", estruturado: "gpt-4.1", analise: "gpt-4.1", otimizacao: "gpt-4.1" },
  gemini: { chat: "gemini-2.5-flash", estruturado: "gemini-2.5-flash", analise: "gemini-2.5-flash", otimizacao: "gemini-2.5-pro" },
};

// Tempo que um provedor tem para responder quando ainda existe outro na fila.
// Sem isso, um provedor que trava (em vez de errar) consumiria o tempo todo da
// function e a reserva nunca seria tentada. O último da fila só tem limite
// quando quem chama passa um prazo final (prazoFinalMs, em ai.ts).
// A "otimizacao" escreve o prompt inteiro com o modelo forte (cerca de 1
// minuto, às vezes mais): com 45 s ela seria cortada sempre e paga duas vezes.
// Fica em 90 s porque o pedido inteiro tem um prazo total
// (PRAZO_TOTAL_DO_PEDIDO_MS, em assistente/proposta.ts), que a fila recebe
// como prazoFinalMs: ele corta também o último da fila, e a reserva só é
// tentada se ainda sobrar 1 minuto (quando o primeiro errou rápido).
const LIMITE_COM_RESERVA_MS = 45_000;
const LIMITE_COM_RESERVA_POR_TAREFA: Partial<Record<TarefaIA, number>> = { otimizacao: 90_000 };

/** Quanto um provedor que tem reserva atrás espera a resposta, nesta tarefa. */
export function limiteComReserva(tarefa: TarefaIA): number {
  return LIMITE_COM_RESERVA_POR_TAREFA[tarefa] ?? LIMITE_COM_RESERVA_MS;
}

// Os modelos 5.5 da Anthropic raciocinam por padrão, e o raciocínio conta no
// mesmo max_tokens da resposta: com o limite justo, ele gastaria tudo antes de
// sair qualquer texto. Quem chama continua dizendo quanto espera de resposta
// (`maxTokens`), e o pedido leva uma folga por cima, para o raciocínio. O
// max_tokens é só um teto: a cobrança é pelo que sair.
const FOLGA_MINIMA_DE_RACIOCINIO = 2048;

/** O `max_tokens` enviado à Anthropic: o da resposta mais a folga do raciocínio. */
export function limiteComFolga(maxTokens: number): number {
  return maxTokens + Math.max(FOLGA_MINIMA_DE_RACIOCINIO, Math.ceil(maxTokens / 2));
}
