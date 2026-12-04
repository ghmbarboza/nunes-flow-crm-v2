// Ponto único de chamada de LLM das edge functions.
//
// POR QUE ISSO EXISTE: as três functions de IA (ai-reply, generate-system-prompt,
// diagnose-ai-error) falavam direto com a API da Anthropic e exigiam o secret
// ANTHROPIC_API_KEY, que nunca foi configurado neste projeto — as três
// respondiam 500 e o wizard de setup ficava intransponível no passo 3.
//
// FILA DE PROVEDORES (tenta nesta ordem; se um falha, vai para o próximo):
//   1. Chaves da organização, guardadas no Vault: Anthropic (pedida no
//      onboarding e em Configurações > Integrações), depois OpenAI, depois Gemini.
//   2. ANTHROPIC_API_KEY do projeto   → API da Anthropic direta.
//   3. LOVABLE_API_KEY do projeto     → AI Gateway do Lovable.
// A chave da Lovable é provisionada automaticamente em todo projeto (e em todo
// remix), então o último caminho funciona sem ninguém configurar nada. É a
// rota de reserva: responde por quem não cadastrou chave e por quem cadastrou
// e a chave falhou (sem crédito, no limite, fora do ar). A fila só anda
// enquanto nenhuma ferramenta rodou: recomeçar em outro provedor depois disso
// repetiria a ação (mover negócio, agendar) em nome do cliente.
//
// CONSEQUÊNCIA QUE VALE SABER: o Gateway não serve modelos Claude a este app,
// só Google e OpenAI. Então, sem a chave da Anthropic, a IA do produto não é
// Claude. Os prompts são agnósticos de fornecedor (pedem JSON ou texto puro),
// mas a redação das respostas muda de modelo para modelo.

import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { limiteComFolga, limiteComReserva, PADRAO, SERVICOS_DE_IA, type ProvedorIA, type TarefaIA } from "./modelosDeIA.ts";

// Os provedores, as tarefas, os modelos padrão e a folga do raciocínio moram em
// modelosDeIA.ts (sem Deno, para o vitest ler); quem já importava daqui
// continua importando.
export { limiteComFolga, limiteComReserva, PADRAO, SERVICOS_DE_IA, type ProvedorIA, type TarefaIA };

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";

// Os três falam o formato de chat da OpenAI; muda o endereço e o nome do campo
// de limite de tokens (a OpenAI aposentou max_tokens nos modelos novos).
const COMPATIVEIS: Record<Exclude<ProvedorIA, "anthropic">, { url: string; campoLimite: string }> = {
  gateway: { url: "https://ai.gateway.lovable.dev/v1/chat/completions", campoLimite: "max_tokens" },
  openai: { url: "https://api.openai.com/v1/chat/completions", campoLimite: "max_completion_tokens" },
  gemini: { url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", campoLimite: "max_tokens" },
};

const ENV_DO_MODELO: Record<ProvedorIA, string> = {
  gateway: "AI_GATEWAY_MODEL",
  anthropic: "AI_ANTHROPIC_MODEL",
  openai: "AI_OPENAI_MODEL",
  gemini: "AI_GEMINI_MODEL",
};

export interface MensagemIA {
  role: "user" | "assistant";
  content: string;
}

/**
 * Ferramenta exposta ao modelo (function calling). `parameters` é JSON Schema;
 * cada provedor recebe no seu formato (input_schema na Anthropic, function no
 * Gateway/OpenAI). O loop de execução fica DENTRO de chamarIA: quem chama só
 * fornece o executor e recebe o texto final.
 */
export interface FerramentaIA {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

/** Executa uma ferramenta chamada pelo modelo e devolve o resultado como texto. */
export type ExecutorFerramenta = (
  nome: string,
  args: Record<string, unknown>,
) => Promise<string>;

/** Rodadas máximas de tool-use por chamada — evita loop de ferramenta infinito. */
const MAX_RODADAS_FERRAMENTA = 4;

export interface PedidoIA {
  /** Instrução de sistema. No Gateway vira a primeira mensagem com role "system". */
  system?: string;
  messages: MensagemIA[];
  maxTokens: number;
  tarefa: TarefaIA;
  tools?: FerramentaIA[];
  executarFerramenta?: ExecutorFerramenta;
  /** Obriga o modelo a chamar alguma ferramenta na primeira rodada (antes de responder). */
  exigirFerramenta?: boolean;
  /**
   * Hora absoluta (ms) em que a fila inteira precisa ter acabado. Com ela, cada
   * provedor espera no máximo o que falta, o último também, e a reserva só é
   * tentada se ainda sobrar MIN_PARA_TENTAR_A_RESERVA_MS. Sem ela, nada muda.
   */
  prazoFinalMs?: number;
  /**
   * Organização dona da chamada. Com ela, as chaves próprias cadastradas em
   * Integrações entram na frente da fila; sem ela, só as chaves do projeto.
   */
  organizacao?: { admin: SupabaseClient; orgId: string | null | undefined };
}

export interface RespostaIA {
  texto: string;
  provedor: ProvedorIA;
  modelo: string;
}

/** Um provedor pronto para ser chamado: qual, com que chave e de quem é a chave. */
export interface AlvoIA {
  provedor: ProvedorIA;
  apiKey: string;
  origem: "organizacao" | "projeto";
}

export type ChavesDaOrganizacao = Partial<Record<keyof typeof SERVICOS_DE_IA, string | null>>;

/**
 * Erro de IA com mensagem já pronta para o usuário final.
 *
 * As functions repassam `publico` na resposta HTTP. Sem isso, cada uma
 * inventaria seu próprio texto para "sem créditos" e "muitas requisições", e o
 * usuário veria mensagens diferentes para a mesma causa.
 */
export class ErroIA extends Error {
  constructor(
    readonly status: number,
    readonly publico: string,
    detalhe?: string,
  ) {
    super(detalhe ?? publico);
    this.name = "ErroIA";
  }
}

/**
 * O modelo de um provedor para uma tarefa. Vale, nesta ordem: a variável da
 * tarefa (`AI_ANTHROPIC_MODEL_CHAT`, `..._ESTRUTURADO`, `..._ANALISE`,
 * `..._OTIMIZACAO`), a do provedor (`AI_ANTHROPIC_MODEL`, que troca as três do
 * dia a dia de uma vez) e o padrão.
 *
 * A "otimizacao" não segue a variável do provedor: ela é um botão de custo
 * para o atendimento, e o otimizador existe para usar o modelo forte. Só a
 * variável dele o troca.
 */
export function modeloDaTarefa(provedor: ProvedorIA, tarefa: TarefaIA): string {
  const variavel = ENV_DO_MODELO[provedor];
  return Deno.env.get(`${variavel}_${tarefa.toUpperCase()}`)?.trim()
    || (tarefa === "otimizacao" ? undefined : Deno.env.get(variavel)?.trim())
    || PADRAO[provedor][tarefa];
}

// Quanto do corpo de erro do provedor vai para o log (ele pode citar parte da chave).
const MAX_CORPO_NO_LOG = 300;

// O tempo que um provedor com reserva atrás tem para responder depende da
// tarefa: ver limiteComReserva, em modelosDeIA.ts. O último da fila não tem
// limite, a não ser o prazo final do pedido (PedidoIA.prazoFinalMs).

/**
 * Com prazo final, a reserva só é tentada se sobrar pelo menos isto: menos que
 * um minuto não dá para o modelo forte escrever o prompt inteiro, e a chamada
 * cortada ainda seria cobrada.
 */
export const MIN_PARA_TENTAR_A_RESERVA_MS = 60_000;

/** Traduz falhas do provedor em mensagens que dizem o que fazer a respeito. */
function traduzirFalha(provedor: string, status: number, corpo: string): ErroIA {
  if (status === 429) {
    return new ErroIA(429, "A IA está recebendo muitas requisições agora. Tente de novo em alguns segundos.", corpo);
  }
  if (status === 402) {
    return new ErroIA(402, "Os créditos de IA do projeto acabaram. Recarregue para continuar usando os recursos de IA.", corpo);
  }
  if (status === 401 || status === 403) {
    return new ErroIA(502, "A credencial de IA foi recusada pelo provedor. Verifique a configuração do projeto.", `${provedor} ${status}: ${corpo.slice(0, MAX_CORPO_NO_LOG)}`);
  }
  return new ErroIA(502, "A IA não respondeu como esperado. Tente de novo.", `${provedor} ${status}: ${corpo.slice(0, MAX_CORPO_NO_LOG)}`);
}

async function viaAnthropic(p: PedidoIA, apiKey: string, limiteMs?: number): Promise<RespostaIA> {
  const m = modeloDaTarefa("anthropic", p.tarefa);
  const comFerramentas = !!p.tools?.length && !!p.executarFerramenta;

  // Ao longo do loop de tool-use as mensagens deixam de ser só texto: a
  // resposta do assistente vira blocos (text + tool_use) e o resultado volta
  // como tool_result. Por isso o array interno é de conteúdo livre.
  const messages: Array<{ role: string; content: unknown }> = [...p.messages];

  // Sem temperature, thinking nem output_config: os modelos 5.5 recusam
  // temperature (400), e o padrão de raciocínio de cada modelo serve. Assim o
  // mesmo pedido vale para qualquer modelo que a variável de ambiente escolher.
  const enviar = (obrigarFerramenta: boolean) =>
    fetch(ANTHROPIC_URL, {
      method: "POST",
      ...(limiteMs ? { signal: AbortSignal.timeout(limiteMs) } : {}),
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: m,
        max_tokens: limiteComFolga(p.maxTokens),
        ...(p.system ? { system: p.system } : {}),
        ...(comFerramentas
          ? {
              tools: p.tools!.map((t) => ({
                name: t.name,
                description: t.description,
                input_schema: t.parameters,
              })),
              ...(obrigarFerramenta ? { tool_choice: { type: "any" } } : {}),
            }
          : {}),
        messages,
      }),
    });

  for (let rodada = 0; ; rodada++) {
    const obrigar = comFerramentas && !!p.exigirFerramenta && rodada === 0;
    let resp = await enviar(obrigar);
    if (!resp.ok) {
      const corpo = await resp.text();
      // Sonnet 5.5, Opus 5.5 e a linha Fable recusam ferramenta obrigatória
      // (400 que cita tool_choice). A mesma rodada vai de novo sem obrigar: o
      // prompt de quem chama já diz quando consultar.
      if (!(obrigar && resp.status === 400 && /tool_choice/i.test(corpo))) throw traduzirFalha("anthropic", resp.status, corpo);
      resp = await enviar(false);
      if (!resp.ok) throw traduzirFalha("anthropic", resp.status, await resp.text());
    }

    const payload = await resp.json();
    const blocos: Array<{ type: string; text?: string; id?: string; name?: string; input?: Record<string, unknown> }> =
      payload.content ?? [];
    const motivo = String(payload.stop_reason ?? "");

    const usos = blocos.filter((b) => b.type === "tool_use");
    if (comFerramentas && motivo === "tool_use" && usos.length > 0 && rodada < MAX_RODADAS_FERRAMENTA) {
      // Os blocos voltam inteiros e na ordem em que vieram, os de raciocínio
      // junto: a API recusa (400) a conversa que os corta ou reordena.
      messages.push({ role: "assistant", content: blocos });
      const resultados = [];
      for (const uso of usos) {
        const resultado = await p.executarFerramenta!(uso.name ?? "", uso.input ?? {});
        resultados.push({ type: "tool_result", tool_use_id: uso.id, content: resultado });
      }
      messages.push({ role: "user", content: resultados });
      continue;
    }

    const texto = blocos
      .filter((b) => b.type === "text")
      .map((b) => b.text ?? "")
      .join("");

    // É falha, para a fila tentar o próximo provedor: o modelo recusou; ou a
    // primeira rodada acabou sem texto; ou acabou cortada no limite (o
    // raciocínio conta nele). Resposta cortada não serve: é mensagem pela
    // metade para o cliente, ou JSON que ninguém lê e que faria quem chama
    // repetir o pedido no mesmo provedor, pagando de novo. Depois que uma
    // ferramenta rodou a fila não recomeça, então o texto segue como veio.
    const cortada = motivo === "max_tokens" || motivo === "model_context_window_exceeded";
    if (motivo === "refusal" || (rodada === 0 && (cortada || !texto.trim()))) {
      throw new ErroIA(502, "A IA não respondeu como esperado. Tente de novo.", `anthropic sem resposta útil (stop_reason=${motivo || "desconhecido"})`);
    }
    if (cortada) console.warn(`[ai] anthropic (${m}) parou no limite de tokens depois de usar ferramenta: a resposta pode ter saído cortada`);
    return { texto, provedor: "anthropic", modelo: m };
  }
}

async function viaCompativel(
  p: PedidoIA, provedor: Exclude<ProvedorIA, "anthropic">, apiKey: string, limiteMs?: number,
): Promise<RespostaIA> {
  const m = modeloDaTarefa(provedor, p.tarefa);
  const { url, campoLimite } = COMPATIVEIS[provedor];
  const comFerramentas = !!p.tools?.length && !!p.executarFerramenta;

  // Formato compatível com OpenAI: o system vai como primeira mensagem, não
  // como campo separado.
  const messages: Array<Record<string, unknown>> = p.system
    ? [{ role: "system", content: p.system }, ...p.messages.map((msg) => ({ ...msg }))]
    : p.messages.map((msg) => ({ ...msg }));

  for (let rodada = 0; ; rodada++) {
    const resp = await fetch(url, {
      method: "POST",
      ...(limiteMs ? { signal: AbortSignal.timeout(limiteMs) } : {}),
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: m,
        messages,
        [campoLimite]: p.maxTokens,
        ...(comFerramentas
          ? {
              tools: p.tools!.map((t) => ({
                type: "function",
                function: { name: t.name, description: t.description, parameters: t.parameters },
              })),
              ...(p.exigirFerramenta && rodada === 0 ? { tool_choice: "required" } : {}),
            }
          : {}),
      }),
    });

    if (!resp.ok) throw traduzirFalha(provedor, resp.status, await resp.text());

    const payload = await resp.json();
    const message = payload?.choices?.[0]?.message ?? {};
    const toolCalls: Array<{ id: string; function?: { name?: string; arguments?: string } }> =
      message.tool_calls ?? [];

    if (comFerramentas && toolCalls.length > 0 && rodada < MAX_RODADAS_FERRAMENTA) {
      messages.push(message);
      for (const call of toolCalls) {
        let args: Record<string, unknown> = {};
        try {
          args = JSON.parse(call.function?.arguments ?? "{}");
        } catch {
          // Argumento malformado do modelo: executa com objeto vazio.
        }
        const resultado = await p.executarFerramenta!(call.function?.name ?? "", args);
        messages.push({ role: "tool", tool_call_id: call.id, content: resultado });
      }
      continue;
    }

    return { texto: message.content ?? "", provedor, modelo: m };
  }
}

// Chave com espaço, quebra de linha, acento ou caractere de controle não cabe
// num cabeçalho HTTP: o fetch lança, e a mensagem do erro traz a chave inteira
// (ela iria para o log e para a resposta de quem repassa o erro). Uma chave
// assim nunca funcionaria: ela nem entra na fila.
const CABE_NUM_CABECALHO = /^[\x21-\x7E]+$/;

/** A chave pronta para a fila, ou null quando não há chave ou ela não cabe num cabeçalho. */
function chaveUsavel(valor: string | null | undefined, dona: string): string | null {
  const chave = valor?.trim();
  if (!chave) return null;
  if (!CABE_NUM_CABECALHO.test(chave)) {
    console.error(`[ai] chave ${dona} ignorada: tem espaço, quebra de linha ou outro caractere que uma chave não tem. Cadastre a chave de novo.`);
    return null;
  }
  return chave;
}

/** A mensagem de um erro pode citar o que foi enviado: a chave nunca vai para o log nem para quem repassa o erro. */
function semAChave(texto: string, apiKey: string): string {
  return apiKey ? texto.split(apiKey).join("[chave]") : texto;
}

/** Monta a fila: chaves da organização na ordem de preferência, depois as do projeto. */
export function filaDeProvedores(
  daOrganizacao: ChavesDaOrganizacao,
  doProjeto: { anthropic?: string | null; lovable?: string | null },
): AlvoIA[] {
  const fila: AlvoIA[] = [];
  for (const provedor of Object.keys(SERVICOS_DE_IA) as Array<keyof typeof SERVICOS_DE_IA>) {
    const apiKey = chaveUsavel(daOrganizacao[provedor], `da organização (${provedor})`);
    if (apiKey) fila.push({ provedor, apiKey, origem: "organizacao" });
  }
  const anthropic = chaveUsavel(doProjeto.anthropic, "do projeto (anthropic)");
  if (anthropic) fila.push({ provedor: "anthropic", apiKey: anthropic, origem: "projeto" });
  const lovable = chaveUsavel(doProjeto.lovable, "do projeto (gateway)");
  if (lovable) fila.push({ provedor: "gateway", apiKey: lovable, origem: "projeto" });
  return fila;
}

/** Chaves de IA que a organização cadastrou em Integrações (Vault). */
async function chavesDaOrganizacao(org: PedidoIA["organizacao"]): Promise<ChavesDaOrganizacao> {
  if (!org?.orgId) return {};
  // get_org_ai_keys só devolve chave cadastrada por administrador ativo da
  // organização (ver a migration): quem tem a chave em uso lê as conversas.
  const { data, error } = await org.admin.rpc("get_org_ai_keys", { _org_id: org.orgId });
  if (error) {
    // Segue com as chaves do projeto: o atendimento não para por isso.
    console.error("[ai] falha ao ler as chaves de IA da organização:", error.message);
    return {};
  }
  const linhas = (data ?? []) as Array<{ service_name: string; api_key: string | null }>;
  const chaves: ChavesDaOrganizacao = {};
  for (const [provedor, servico] of Object.entries(SERVICOS_DE_IA)) {
    chaves[provedor as keyof typeof SERVICOS_DE_IA] = linhas.find((l) => l.service_name === servico)?.api_key ?? null;
  }
  return chaves;
}

/**
 * Tenta cada provedor da fila até um responder.
 *
 * Só passa para o próximo se nenhuma ferramenta rodou na tentativa que falhou.
 * Quando todos falham, o erro devolvido é o do primeiro: é o provedor que a
 * pessoa escolheu, e é a mensagem dele que diz o que ela precisa resolver.
 */
export async function chamarComFila(p: PedidoIA, fila: AlvoIA[]): Promise<RespostaIA> {
  if (fila.length === 0) {
    throw new ErroIA(
      500,
      "Nenhum provedor de IA configurado. Cadastre uma chave em Configurações > Integrações ou garanta que LOVABLE_API_KEY esteja disponível no projeto.",
    );
  }

  let primeiroErro: unknown;
  const comPrazo = typeof p.prazoFinalMs === "number" && Number.isFinite(p.prazoFinalMs);
  for (const [posicao, alvo] of fila.entries()) {
    let limiteMs = posicao < fila.length - 1 ? limiteComReserva(p.tarefa) : undefined;
    if (comPrazo) {
      const falta = p.prazoFinalMs! - Date.now();
      // Sem tempo para a reserva responder: fica o erro do primeiro, sem pagar outra chamada.
      if (posicao > 0 && falta < MIN_PARA_TENTAR_A_RESERVA_MS) break;
      // O fetch é cortado no prazo, o do último da fila também.
      limiteMs = Math.max(1, limiteMs === undefined ? falta : Math.min(limiteMs, falta));
    }
    let ferramentaRodou = false;
    const pedido: PedidoIA = p.executarFerramenta
      ? { ...p, executarFerramenta: (nome, args) => { ferramentaRodou = true; return p.executarFerramenta!(nome, args); } }
      : p;
    try {
      return alvo.provedor === "anthropic"
        ? await viaAnthropic(pedido, alvo.apiKey, limiteMs)
        : await viaCompativel(pedido, alvo.provedor, alvo.apiKey, limiteMs);
    } catch (erro) {
      // A mensagem vai para o log e para o erro que sobe: sempre sem a chave.
      const falha = erro instanceof ErroIA
        ? new ErroIA(erro.status, erro.publico, semAChave(erro.message, alvo.apiKey))
        : new ErroIA(502, "A IA não respondeu como esperado. Tente de novo.", semAChave(`${alvo.provedor}: ${erro instanceof Error ? erro.message : String(erro)}`, alvo.apiKey));
      console.error(`[ai] ${alvo.provedor} (chave ${alvo.origem === "organizacao" ? "da organização" : "do projeto"}) falhou: ${falha.message}`);
      if (ferramentaRodou) throw falha;
      // Chave da organização: a mensagem aponta para onde a pessoa resolve, e
      // não para "os créditos do projeto", que não é o que falhou.
      primeiroErro ??= alvo.origem === "organizacao"
        ? new ErroIA(falha.status, `A IA não respondeu com a sua chave (${alvo.provedor}) nem pela reserva. Confira a chave e o saldo no provedor, em Configurações > Integrações.`, falha.message)
        : falha;
    }
  }
  throw primeiroErro;
}

/**
 * Chama o LLM pela fila de provedores disponíveis para a organização.
 *
 * Lança ErroIA — quem chama repassa `.status` e `.publico` na resposta HTTP.
 */
export async function chamarIA(p: PedidoIA): Promise<RespostaIA> {
  const fila = filaDeProvedores(await chavesDaOrganizacao(p.organizacao), {
    anthropic: Deno.env.get("ANTHROPIC_API_KEY"),
    lovable: Deno.env.get("LOVABLE_API_KEY"),
  });
  return await chamarComFila(p, fila);
}

/** Extrai JSON tolerando cercas de código, que vários modelos adicionam sozinhos. */
export function extrairJson(texto: string): Record<string, unknown> | null {
  const limpo = texto.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  try {
    return JSON.parse(limpo);
  } catch {
    const i = limpo.indexOf("{");
    const f = limpo.lastIndexOf("}");
    if (i === -1 || f <= i) return null;
    try {
      return JSON.parse(limpo.slice(i, f + 1));
    } catch {
      return null;
    }
  }
}
