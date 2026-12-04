// deno test supabase/functions/_shared/ai_test.ts
import { assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  chamarComFila, ErroIA, filaDeProvedores, limiteComFolga, MIN_PARA_TENTAR_A_RESERVA_MS, modeloDaTarefa, PADRAO, type AlvoIA, type PedidoIA,
} from "./ai.ts";

const pedido: PedidoIA = { tarefa: "chat", maxTokens: 50, messages: [{ role: "user", content: "oi" }] };

const anthropic: AlvoIA = { provedor: "anthropic", apiKey: "sk-ant-teste", origem: "organizacao" };
const openai: AlvoIA = { provedor: "openai", apiKey: "k-openai", origem: "organizacao" };
const gateway: AlvoIA = { provedor: "gateway", apiKey: "k-lovable", origem: "projeto" };

const respostaOpenAI = (texto: string) =>
  new Response(JSON.stringify({ choices: [{ message: { content: texto } }] }), { status: 200 });

/** O que foi enviado a um provedor: o corpo já lido, os cabeçalhos e se o pedido leva limite de tempo. */
interface Pedido { host: string; corpo: Record<string, unknown>; headers: Record<string, string>; comLimite: boolean }

/**
 * Troca o fetch por respostas combinadas por host. Devolve os hosts chamados,
 * em ordem, e o que cada pedido levou (a função de resposta também recebe o pedido).
 */
function simularFetch(porHost: Record<string, (pedido: Pedido) => Response | Promise<Response>>): { chamados: string[]; pedidos: Pedido[]; desfazer: () => void } {
  const original = globalThis.fetch;
  const chamados: string[] = [];
  const pedidos: Pedido[] = [];
  globalThis.fetch = ((entrada: string | URL | Request, init?: RequestInit) => {
    const host = new URL(entrada instanceof Request ? entrada.url : String(entrada)).host;
    chamados.push(host);
    const pedido: Pedido = {
      host,
      corpo: typeof init?.body === "string" ? JSON.parse(init.body) : {},
      headers: Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v])),
      comLimite: init?.signal instanceof AbortSignal,
    };
    pedidos.push(pedido);
    const responder = porHost[host];
    if (!responder) return Promise.reject(new Error(`host não esperado: ${host}`));
    try {
      return Promise.resolve(responder(pedido));
    } catch (erro) {
      return Promise.reject(erro);
    }
  }) as typeof fetch;
  return { chamados, pedidos, desfazer: () => { globalThis.fetch = original; } };
}

/** Resposta da Anthropic: os blocos de `content` e o motivo da parada. */
const respostaAnthropic = (content: unknown[], stop_reason = "end_turn") =>
  new Response(JSON.stringify({ type: "message", role: "assistant", content, stop_reason }), { status: 200 });

/** Erro no formato da Anthropic: { type: "error", error: { type, message } }. */
const erroAnthropic = (status: number, type: string, message: string) =>
  new Response(JSON.stringify({ type: "error", error: { type, message } }), { status });

const RACIOCINIO = { type: "thinking", thinking: "", signature: "assinatura-de-teste" };

/** Roda com variáveis de ambiente trocadas e devolve tudo ao que era. */
async function comAmbiente<T>(variaveis: Record<string, string>, rodar: () => T | Promise<T>): Promise<T> {
  const antes = Object.fromEntries(Object.keys(variaveis).map((k) => [k, Deno.env.get(k)]));
  for (const [k, v] of Object.entries(variaveis)) Deno.env.set(k, v);
  try {
    return await rodar();
  } finally {
    for (const [k, v] of Object.entries(antes)) {
      if (v === undefined) Deno.env.delete(k);
      else Deno.env.set(k, v);
    }
  }
}

Deno.test("fila: chaves da organização primeiro, Lovable por último", () => {
  const fila = filaDeProvedores(
    { gemini: "g", anthropic: "a", openai: "o" },
    { anthropic: "a-projeto", lovable: "l" },
  );
  assertEquals(fila.map((a) => `${a.provedor}:${a.origem}`), [
    "anthropic:organizacao", "openai:organizacao", "gemini:organizacao", "anthropic:projeto", "gateway:projeto",
  ]);
});

Deno.test("fila: sem chave própria sobra só o que o projeto tem", () => {
  assertEquals(filaDeProvedores({}, { lovable: "l" }).map((a) => a.provedor), ["gateway"]);
  assertEquals(filaDeProvedores({ openai: "  " }, {}), []);
});

Deno.test("cai para o próximo provedor quando o primeiro falha", async () => {
  const sim = simularFetch({
    "api.openai.com": () => new Response("sem saldo", { status: 429 }),
    "ai.gateway.lovable.dev": () => respostaOpenAI("resposta do reserva"),
  });
  try {
    const r = await chamarComFila(pedido, [openai, gateway]);
    assertEquals(r.texto, "resposta do reserva");
    assertEquals(r.provedor, "gateway");
    assertEquals(sim.chamados, ["api.openai.com", "ai.gateway.lovable.dev"]);
  } finally { sim.desfazer(); }
});

Deno.test("cai para o próximo também quando a rede do primeiro falha", async () => {
  const sim = simularFetch({
    "api.openai.com": () => { throw new TypeError("connection reset"); },
    "ai.gateway.lovable.dev": () => respostaOpenAI("ok"),
  });
  try {
    assertEquals((await chamarComFila(pedido, [openai, gateway])).provedor, "gateway");
  } finally { sim.desfazer(); }
});

Deno.test("não usa o reserva quando o primeiro responde", async () => {
  const sim = simularFetch({ "api.openai.com": () => respostaOpenAI("principal") });
  try {
    const r = await chamarComFila(pedido, [openai, gateway]);
    assertEquals(r.provedor, "openai");
    assertEquals(sim.chamados, ["api.openai.com"]);
  } finally { sim.desfazer(); }
});

Deno.test("todos falharam: devolve o erro do primeiro, que é o que a pessoa configurou", async () => {
  const sim = simularFetch({
    "api.openai.com": () => new Response("sem crédito", { status: 402 }),
    "ai.gateway.lovable.dev": () => new Response("fora do ar", { status: 503 }),
  });
  try {
    const erro = await assertRejects(() => chamarComFila(pedido, [openai, gateway]), ErroIA);
    assertEquals(erro.status, 402);
    // A chave que falhou é da organização: a mensagem aponta para Integrações.
    assertEquals(erro.publico.includes("Configurações > Integrações"), true);
    assertEquals(erro.publico.includes("k-openai"), false);
  } finally { sim.desfazer(); }
});

Deno.test("não recomeça em outro provedor depois que uma ferramenta já rodou", async () => {
  let rodada = 0;
  const sim = simularFetch({
    "api.openai.com": () => {
      rodada++;
      if (rodada > 1) return new Response("caiu no meio", { status: 500 });
      return new Response(JSON.stringify({
        choices: [{ message: { tool_calls: [{ id: "c1", function: { name: "mover_negocio", arguments: "{}" } }] } }],
      }), { status: 200 });
    },
    "ai.gateway.lovable.dev": () => respostaOpenAI("não deveria chegar aqui"),
  });
  let execucoes = 0;
  try {
    await assertRejects(() => chamarComFila({
      ...pedido,
      tools: [{ name: "mover_negocio", description: "move", parameters: { type: "object", properties: {} } }],
      executarFerramenta: () => { execucoes++; return Promise.resolve("movido"); },
    }, [openai, gateway]), ErroIA);
    assertEquals(execucoes, 1);
    assertEquals(sim.chamados, ["api.openai.com", "api.openai.com"]);
  } finally { sim.desfazer(); }
});

Deno.test("fila vazia: erro de configuração, sem chamar ninguém", async () => {
  const erro = await assertRejects(() => chamarComFila(pedido, []), ErroIA);
  assertEquals(erro.status, 500);
});

// --- Modelos por tarefa ---------------------------------------------------------------------

Deno.test("Anthropic: o Claude Haiku 5.5 é o modelo das três tarefas do dia a dia, e o Sonnet o da otimização", () => {
  assertEquals(PADRAO.anthropic, { chat: "claude-haiku-5-5", estruturado: "claude-haiku-5-5", analise: "claude-haiku-5-5", otimizacao: "claude-sonnet-5-5" });
  assertEquals(modeloDaTarefa("anthropic", "chat"), "claude-haiku-5-5");
});

Deno.test("nos outros provedores a análise usa o modelo que o estruturado já usava", () => {
  for (const provedor of ["gateway", "openai", "gemini"] as const) {
    assertEquals(PADRAO[provedor].analise, PADRAO[provedor].estruturado);
  }
});

Deno.test("modelo: a variável da tarefa vale mais que a do provedor, que vale mais que o padrão", async () => {
  await comAmbiente({ AI_ANTHROPIC_MODEL: "modelo-do-provedor" }, () => {
    assertEquals(modeloDaTarefa("anthropic", "chat"), "modelo-do-provedor");
    assertEquals(modeloDaTarefa("anthropic", "analise"), "modelo-do-provedor");
    // A variável de um provedor não mexe nos outros.
    assertEquals(modeloDaTarefa("gateway", "chat"), PADRAO.gateway.chat);
  });
  await comAmbiente({ AI_ANTHROPIC_MODEL: "modelo-do-provedor", AI_ANTHROPIC_MODEL_ESTRUTURADO: " claude-sonnet-5-5 " }, () => {
    assertEquals(modeloDaTarefa("anthropic", "estruturado"), "claude-sonnet-5-5");
    assertEquals(modeloDaTarefa("anthropic", "chat"), "modelo-do-provedor");
  });
  // Variável vazia não conta.
  await comAmbiente({ AI_ANTHROPIC_MODEL_CHAT: "  " }, () => {
    assertEquals(modeloDaTarefa("anthropic", "chat"), PADRAO.anthropic.chat);
  });
});

Deno.test("modelo da otimização: a variável do provedor não troca; só a da tarefa", async () => {
  await comAmbiente({ AI_ANTHROPIC_MODEL: "modelo-do-provedor" }, () => {
    assertEquals(modeloDaTarefa("anthropic", "otimizacao"), PADRAO.anthropic.otimizacao);
    // As tarefas do dia a dia continuam seguindo a variável do provedor.
    assertEquals(modeloDaTarefa("anthropic", "chat"), "modelo-do-provedor");
  });
  await comAmbiente({ AI_ANTHROPIC_MODEL: "modelo-do-provedor", AI_ANTHROPIC_MODEL_OTIMIZACAO: "modelo-da-otimizacao" }, () => {
    assertEquals(modeloDaTarefa("anthropic", "otimizacao"), "modelo-da-otimizacao");
  });
});

Deno.test("folga do raciocínio: metade do limite, e nunca menos de 2048", () => {
  assertEquals(limiteComFolga(50), 2098);
  assertEquals(limiteComFolga(1024), 3072);
  assertEquals(limiteComFolga(8000), 12000);
  assertEquals(limiteComFolga(12_000), 18_000);
});

// --- O pedido à Anthropic -------------------------------------------------------------------

Deno.test("Anthropic: o pedido leva o modelo da tarefa, a folga no limite e nada de temperatura", async () => {
  const sim = simularFetch({
    "api.anthropic.com": () => respostaAnthropic([RACIOCINIO, { type: "text", text: "Oi! " }, { type: "text", text: "Posso ajudar?" }]),
  });
  try {
    const r = await chamarComFila({ ...pedido, maxTokens: 1024, system: "Você é a atendente." }, [anthropic, gateway]);
    // O bloco de raciocínio não entra no texto.
    assertEquals(r.texto, "Oi! Posso ajudar?");
    assertEquals(r.provedor, "anthropic");
    assertEquals(r.modelo, "claude-haiku-5-5");
    assertEquals(sim.chamados, ["api.anthropic.com"]);
    const enviado = sim.pedidos[0];
    assertEquals(enviado.headers["x-api-key"], "sk-ant-teste");
    assertEquals(enviado.headers["anthropic-version"], "2023-06-01");
    assertEquals(enviado.corpo.model, "claude-haiku-5-5");
    assertEquals(enviado.corpo.max_tokens, limiteComFolga(1024));
    assertEquals(enviado.corpo.system, "Você é a atendente.");
    assertEquals(enviado.corpo.messages, [{ role: "user", content: "oi" }]);
    for (const proibido of ["temperature", "top_p", "top_k", "thinking", "output_config", "tool_choice"]) {
      assertEquals(proibido in enviado.corpo, false, `o pedido não leva ${proibido}`);
    }
  } finally { sim.desfazer(); }
});

Deno.test("Anthropic: cada tarefa pede o modelo da variável dela; subir as gerações longas não mexe na análise nem nas respostas", async () => {
  const sim = simularFetch({ "api.anthropic.com": () => respostaAnthropic([{ type: "text", text: "{}" }]) });
  try {
    await comAmbiente({ AI_ANTHROPIC_MODEL_ESTRUTURADO: "claude-sonnet-5-5" }, async () => {
      await chamarComFila({ ...pedido, tarefa: "estruturado" }, [anthropic]);
      await chamarComFila({ ...pedido, tarefa: "analise" }, [anthropic]);
      await chamarComFila({ ...pedido, tarefa: "chat" }, [anthropic]);
    });
    assertEquals(sim.pedidos.map((p) => p.corpo.model), ["claude-sonnet-5-5", "claude-haiku-5-5", "claude-haiku-5-5"]);
    await comAmbiente({ AI_ANTHROPIC_MODEL_ANALISE: "modelo-da-analise", AI_ANTHROPIC_MODEL_CHAT: "modelo-das-respostas" }, async () => {
      await chamarComFila({ ...pedido, tarefa: "analise" }, [anthropic]);
      await chamarComFila({ ...pedido, tarefa: "chat" }, [anthropic]);
      await chamarComFila({ ...pedido, tarefa: "estruturado" }, [anthropic]);
    });
    assertEquals(sim.pedidos.slice(3).map((p) => p.corpo.model), ["modelo-da-analise", "modelo-das-respostas", "claude-haiku-5-5"]);
  } finally { sim.desfazer(); }
});

Deno.test("Anthropic com ferramenta: os blocos da resposta voltam inteiros, o raciocínio junto", async () => {
  const blocosDaPrimeira = [RACIOCINIO, { type: "tool_use", id: "t1", name: "buscar_produtos", input: { query: "plano" } }];
  let rodada = 0;
  const sim = simularFetch({
    "api.anthropic.com": () => {
      rodada++;
      return rodada === 1 ? respostaAnthropic(blocosDaPrimeira, "tool_use") : respostaAnthropic([{ type: "text", text: "Temos o plano Pro." }]);
    },
  });
  const chamadas: Array<[string, Record<string, unknown>]> = [];
  try {
    const r = await chamarComFila({
      ...pedido,
      tools: [{ name: "buscar_produtos", description: "busca", parameters: { type: "object", properties: {} } }],
      executarFerramenta: (nome, args) => { chamadas.push([nome, args]); return Promise.resolve("Pro: R$ 99"); },
    }, [anthropic, gateway]);
    assertEquals(r.texto, "Temos o plano Pro.");
    assertEquals(chamadas, [["buscar_produtos", { query: "plano" }]]);
    const mensagens = sim.pedidos[1].corpo.messages as Array<{ role: string; content: unknown }>;
    assertEquals(mensagens[1], { role: "assistant", content: blocosDaPrimeira });
    assertEquals(mensagens[2], { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "Pro: R$ 99" }] });
    // A ferramenta é opcional: nada de tool_choice quando quem chama não obriga.
    assertEquals("tool_choice" in sim.pedidos[0].corpo, false);
    assertEquals((sim.pedidos[0].corpo.tools as unknown[]).length, 1);
  } finally { sim.desfazer(); }
});

Deno.test("Anthropic: ferramenta obrigatória recusada pelo modelo (400) vai de novo sem obrigar", async () => {
  const sim = simularFetch({
    "api.anthropic.com": (p) => {
      if ("tool_choice" in p.corpo) return erroAnthropic(400, "invalid_request_error", 'tool_choice: type "tool" and "any" are not supported for this model.');
      return respostaAnthropic([{ type: "text", text: "respondi sem ser obrigada" }]);
    },
    "ai.gateway.lovable.dev": () => respostaOpenAI("não deveria chegar aqui"),
  });
  try {
    const r = await chamarComFila({
      ...pedido,
      exigirFerramenta: true,
      tools: [{ name: "consultar", description: "consulta", parameters: { type: "object", properties: {} } }],
      executarFerramenta: () => Promise.resolve("ok"),
    }, [anthropic, gateway]);
    assertEquals(r.provedor, "anthropic");
    assertEquals(r.texto, "respondi sem ser obrigada");
    assertEquals(sim.chamados, ["api.anthropic.com", "api.anthropic.com"]);
    assertEquals(sim.pedidos[0].corpo.tool_choice, { type: "any" });
    // As duas idas levam o relógio: a repetição também não pode segurar a resposta.
    assertEquals(sim.pedidos.map((p) => p.comLimite), [true, true]);
  } finally { sim.desfazer(); }
});

Deno.test("Anthropic: a repetição sem obrigar é uma só; se ela também falha, cai na reserva", async () => {
  const sim = simularFetch({
    "api.anthropic.com": (p) =>
      "tool_choice" in p.corpo
        ? erroAnthropic(400, "invalid_request_error", 'tool_choice: type "tool" and "any" are not supported for this model.')
        : erroAnthropic(529, "overloaded_error", "Overloaded"),
    "ai.gateway.lovable.dev": () => respostaOpenAI("reserva"),
  });
  try {
    const r = await chamarComFila({
      ...pedido,
      exigirFerramenta: true,
      tools: [{ name: "consultar", description: "consulta", parameters: { type: "object", properties: {} } }],
      executarFerramenta: () => Promise.resolve("ok"),
    }, [anthropic, gateway]);
    assertEquals(r.provedor, "gateway");
    // Duas idas à Anthropic (com e sem obrigar), nenhuma terceira.
    assertEquals(sim.chamados, ["api.anthropic.com", "api.anthropic.com", "ai.gateway.lovable.dev"]);
  } finally { sim.desfazer(); }
});

Deno.test("Anthropic: outro 400 com ferramenta obrigatória não é repetido, cai na reserva", async () => {
  const sim = simularFetch({
    "api.anthropic.com": () => erroAnthropic(400, "invalid_request_error", "Your credit balance is too low to access the Anthropic API."),
    "ai.gateway.lovable.dev": () => respostaOpenAI("reserva"),
  });
  try {
    const r = await chamarComFila({
      ...pedido,
      exigirFerramenta: true,
      tools: [{ name: "consultar", description: "consulta", parameters: { type: "object", properties: {} } }],
      executarFerramenta: () => Promise.resolve("ok"),
    }, [anthropic, gateway]);
    assertEquals(r.provedor, "gateway");
    assertEquals(sim.chamados, ["api.anthropic.com", "ai.gateway.lovable.dev"]);
  } finally { sim.desfazer(); }
});

// --- A rota de reserva ----------------------------------------------------------------------

Deno.test("sem chave da Anthropic, a resposta sai pela IA da plataforma, sem tentar a Anthropic", async () => {
  const sim = simularFetch({ "ai.gateway.lovable.dev": () => respostaOpenAI("resposta da plataforma") });
  try {
    const fila = filaDeProvedores({}, { lovable: "k-lovable" });
    const r = await chamarComFila(pedido, fila);
    assertEquals(r.texto, "resposta da plataforma");
    assertEquals(r.provedor, "gateway");
    assertEquals(sim.chamados, ["ai.gateway.lovable.dev"]);
    assertEquals(sim.pedidos[0].corpo.model, PADRAO.gateway.chat);
  } finally { sim.desfazer(); }
});

const FALHAS_DA_CHAVE: Array<[string, () => Response]> = [
  ["chave recusada (401)", () => erroAnthropic(401, "authentication_error", "invalid x-api-key")],
  ["conta sem crédito (400)", () => erroAnthropic(400, "invalid_request_error", "Your credit balance is too low to access the Anthropic API.")],
  ["cobrança com problema (402)", () => erroAnthropic(402, "billing_error", "There is an issue with your billing.")],
  ["chave sem acesso ao modelo (403)", () => erroAnthropic(403, "permission_error", "Your API key does not have permission to use the specified resource.")],
  ["conta no limite (429)", () => erroAnthropic(429, "rate_limit_error", "rate limited")],
  ["Anthropic sobrecarregada (529)", () => erroAnthropic(529, "overloaded_error", "Overloaded")],
];

for (const [caso, responder] of FALHAS_DA_CHAVE) {
  Deno.test(`a chave da Anthropic falhou, ${caso}: a resposta sai pela reserva`, async () => {
    const sim = simularFetch({
      "api.anthropic.com": responder,
      "ai.gateway.lovable.dev": () => respostaOpenAI("resposta da reserva"),
    });
    try {
      const r = await chamarComFila(pedido, [anthropic, gateway]);
      assertEquals(r.texto, "resposta da reserva");
      assertEquals(r.provedor, "gateway");
      assertEquals(sim.chamados, ["api.anthropic.com", "ai.gateway.lovable.dev"]);
    } finally { sim.desfazer(); }
  });
}

Deno.test("Anthropic sem texto (o raciocínio gastou o limite): cai na reserva em vez de responder vazio", async () => {
  const sim = simularFetch({
    "api.anthropic.com": () => respostaAnthropic([RACIOCINIO], "max_tokens"),
    "ai.gateway.lovable.dev": () => respostaOpenAI("resposta da reserva"),
  });
  try {
    const r = await chamarComFila(pedido, [anthropic, gateway]);
    assertEquals(r.provedor, "gateway");
    assertEquals(r.texto, "resposta da reserva");
  } finally { sim.desfazer(); }
});

Deno.test("Anthropic terminou sem texto e sem ferramenta (end_turn vazio): cai na reserva", async () => {
  const sim = simularFetch({
    // Não foi cortada: a rodada acabou normalmente, só que sem nada para entregar.
    "api.anthropic.com": () => respostaAnthropic([RACIOCINIO, { type: "text", text: "  \n" }], "end_turn"),
    "ai.gateway.lovable.dev": () => respostaOpenAI("resposta da reserva"),
  });
  try {
    const r = await chamarComFila(pedido, [anthropic, gateway]);
    assertEquals(r.provedor, "gateway");
    assertEquals(sim.chamados, ["api.anthropic.com", "ai.gateway.lovable.dev"]);
  } finally { sim.desfazer(); }
});

Deno.test("a rede da Anthropic caiu: a resposta sai pela reserva", async () => {
  const sim = simularFetch({
    "api.anthropic.com": () => { throw new TypeError("connection reset"); },
    "ai.gateway.lovable.dev": () => respostaOpenAI("resposta da reserva"),
  });
  try {
    const r = await chamarComFila(pedido, [anthropic, gateway]);
    assertEquals(r.provedor, "gateway");
    assertEquals(r.texto, "resposta da reserva");
  } finally { sim.desfazer(); }
});

Deno.test("quem tem reserva atrás tem tempo para responder; o último da fila não tem limite", async () => {
  const sim = simularFetch({
    "api.anthropic.com": () => erroAnthropic(529, "overloaded_error", "Overloaded"),
    "ai.gateway.lovable.dev": () => respostaOpenAI("resposta da reserva"),
  });
  try {
    await chamarComFila(pedido, [anthropic, gateway]);
    // A Anthropic que trava (em vez de errar) não segura a resposta: o pedido leva o relógio.
    assertEquals(sim.pedidos.map((p) => [p.host, p.comLimite]), [["api.anthropic.com", true], ["ai.gateway.lovable.dev", false]]);
  } finally { sim.desfazer(); }
});

/** Troca o AbortSignal.timeout por um espião que anota o prazo e nunca dispara (sem relógio solto no teste). */
function espiarPrazos(): { prazos: number[]; desfazer: () => void } {
  const original = AbortSignal.timeout;
  const prazos: number[] = [];
  AbortSignal.timeout = (ms: number) => {
    prazos.push(ms);
    return new AbortController().signal;
  };
  return { prazos, desfazer: () => { AbortSignal.timeout = original; } };
}

Deno.test("sem prazo final, quem tem reserva atrás espera 90 s na otimização e 45 s no chat, e o último não tem limite", async () => {
  const espiao = espiarPrazos();
  const sim = simularFetch({
    "api.anthropic.com": () => erroAnthropic(529, "overloaded_error", "Overloaded"),
    "ai.gateway.lovable.dev": () => respostaOpenAI("resposta da reserva"),
  });
  try {
    await chamarComFila({ ...pedido, tarefa: "otimizacao" }, [anthropic, gateway]);
    await chamarComFila({ ...pedido, tarefa: "chat" }, [anthropic, gateway]);
    assertEquals(espiao.prazos, [90_000, 45_000]);
    assertEquals(sim.pedidos.map((p) => p.comLimite), [true, false, true, false]);
  } finally {
    espiao.desfazer();
    sim.desfazer();
  }
});

Deno.test("com prazo final, o último da fila recebe o tempo que falta (o fetch é cortado no prazo)", async () => {
  const espiao = espiarPrazos();
  const sim = simularFetch({
    "api.anthropic.com": () => erroAnthropic(529, "overloaded_error", "Overloaded"),
    "ai.gateway.lovable.dev": () => respostaOpenAI("resposta da reserva"),
  });
  try {
    const prazoFinalMs = Date.now() + 100_000;
    const r = await chamarComFila({ ...pedido, tarefa: "otimizacao", prazoFinalMs }, [anthropic, gateway]);
    assertEquals(r.provedor, "gateway");
    // O primeiro espera o menor entre os 90 s e o que falta; o último, o que falta.
    assertEquals(espiao.prazos[0], 90_000);
    assertEquals(espiao.prazos.length, 2);
    if (espiao.prazos[1] > 100_000 || espiao.prazos[1] < 99_000) throw new Error(`o último devia receber o que falta, recebeu ${espiao.prazos[1]}`);
    assertEquals(sim.pedidos.map((p) => p.comLimite), [true, true]);
  } finally {
    espiao.desfazer();
    sim.desfazer();
  }
});

Deno.test("com prazo final, a reserva não é tentada com menos de 60 s: sobe o erro do primeiro", async () => {
  const espiao = espiarPrazos();
  const sim = simularFetch({
    "api.anthropic.com": () => erroAnthropic(529, "overloaded_error", "Overloaded"),
    "ai.gateway.lovable.dev": () => respostaOpenAI("resposta da reserva"),
  });
  try {
    const prazoFinalMs = Date.now() + MIN_PARA_TENTAR_A_RESERVA_MS - 10_000;
    const erro = await assertRejects(() => chamarComFila({ ...pedido, tarefa: "otimizacao", prazoFinalMs }, [anthropic, gateway]), ErroIA);
    assertEquals(sim.chamados, ["api.anthropic.com"]);
    // O primeiro esperou só o que faltava, não os 90 s.
    if (espiao.prazos[0] > 50_000 || espiao.prazos[0] < 49_000) throw new Error(`o primeiro devia esperar o que falta, esperou ${espiao.prazos[0]}`);
    assertEquals(espiao.prazos.length, 1);
    assertEquals(erro.message.includes("anthropic"), true);
  } finally {
    espiao.desfazer();
    sim.desfazer();
  }
});

Deno.test("Anthropic recusou responder (refusal): cai na reserva, mesmo com texto parcial", async () => {
  const sim = simularFetch({
    "api.anthropic.com": () => respostaAnthropic([{ type: "text", text: "Não posso" }], "refusal"),
    "ai.gateway.lovable.dev": () => respostaOpenAI("resposta da reserva"),
  });
  try {
    assertEquals((await chamarComFila(pedido, [anthropic, gateway])).provedor, "gateway");
  } finally { sim.desfazer(); }
});

for (const motivo of ["max_tokens", "model_context_window_exceeded"]) {
  Deno.test(`Anthropic: resposta cortada no limite (${motivo}) na primeira rodada cai na reserva, mesmo com texto`, async () => {
    const sim = simularFetch({
      "api.anthropic.com": () => respostaAnthropic([RACIOCINIO, { type: "text", text: '{"system_prompt": "<role>Começo do' }], motivo),
      "ai.gateway.lovable.dev": () => respostaOpenAI("resposta inteira da reserva"),
    });
    try {
      // Mensagem pela metade para o cliente, ou JSON que ninguém lê: a reserva responde inteira.
      const r = await chamarComFila(pedido, [anthropic, gateway]);
      assertEquals(r.provedor, "gateway");
      assertEquals(r.texto, "resposta inteira da reserva");
      assertEquals(sim.chamados, ["api.anthropic.com", "ai.gateway.lovable.dev"]);
    } finally { sim.desfazer(); }
  });
}

Deno.test("Anthropic: resposta cortada, sem reserva na fila, é erro (quem chama não repete no mesmo provedor achando que veio inteira)", async () => {
  const sim = simularFetch({
    "api.anthropic.com": () => respostaAnthropic([{ type: "text", text: "Começo da resposta" }], "max_tokens"),
  });
  try {
    const erro = await assertRejects(() => chamarComFila(pedido, [{ ...anthropic, origem: "projeto" }]), ErroIA);
    assertEquals(erro.status, 502);
    assertEquals(sim.chamados, ["api.anthropic.com"]);
  } finally { sim.desfazer(); }
});

Deno.test("Anthropic: depois que uma ferramenta rodou, a resposta cortada é entregue como veio (a fila não recomeça)", async () => {
  const { sim, execucoes, comFerramenta } = depoisDaFerramenta(() => respostaAnthropic([{ type: "text", text: "Movi o negócio e" }], "max_tokens"));
  try {
    const r = await chamarComFila(comFerramenta, [anthropic, gateway]);
    assertEquals(r.provedor, "anthropic");
    assertEquals(r.texto, "Movi o negócio e");
    assertEquals(execucoes.total, 1);
    assertEquals(sim.chamados, ["api.anthropic.com", "api.anthropic.com"]);
  } finally { sim.desfazer(); }
});

/** Uma conversa em que a 1ª rodada chama a ferramenta e a 2ª devolve `final`. */
function depoisDaFerramenta(final: () => Response) {
  let rodada = 0;
  const sim = simularFetch({
    "api.anthropic.com": () => {
      rodada++;
      return rodada === 1 ? respostaAnthropic([{ type: "tool_use", id: "t1", name: "mover_negocio", input: {} }], "tool_use") : final();
    },
    "ai.gateway.lovable.dev": () => respostaOpenAI("não deveria chegar aqui"),
  });
  const execucoes = { total: 0 };
  const comFerramenta: PedidoIA = {
    ...pedido,
    tools: [{ name: "mover_negocio", description: "move", parameters: { type: "object", properties: {} } }],
    executarFerramenta: () => { execucoes.total++; return Promise.resolve("movido"); },
  };
  return { sim, execucoes, comFerramenta };
}

Deno.test("Anthropic: texto vazio depois que uma ferramenta rodou volta vazio, sem recomeçar na reserva", async () => {
  const { sim, execucoes, comFerramenta } = depoisDaFerramenta(() => respostaAnthropic([RACIOCINIO], "max_tokens"));
  try {
    // Quem chama decide o que fazer com o vazio; a ação já feita não se repete.
    assertEquals((await chamarComFila(comFerramenta, [anthropic, gateway])).texto, "");
    assertEquals(execucoes.total, 1);
    assertEquals(sim.chamados, ["api.anthropic.com", "api.anthropic.com"]);
  } finally { sim.desfazer(); }
});

Deno.test("Anthropic: recusa depois que uma ferramenta rodou é erro, sem recomeçar na reserva", async () => {
  const { sim, execucoes, comFerramenta } = depoisDaFerramenta(() => respostaAnthropic([], "refusal"));
  try {
    await assertRejects(() => chamarComFila(comFerramenta, [anthropic, gateway]), ErroIA);
    assertEquals(execucoes.total, 1);
    assertEquals(sim.chamados, ["api.anthropic.com", "api.anthropic.com"]);
  } finally { sim.desfazer(); }
});

Deno.test("a chave da Anthropic e a reserva falharam: o erro manda conferir a chave em Integrações, sem mostrá-la", async () => {
  const sim = simularFetch({
    "api.anthropic.com": () => erroAnthropic(401, "authentication_error", "invalid x-api-key"),
    "ai.gateway.lovable.dev": () => new Response("sem crédito", { status: 402 }),
  });
  try {
    const erro = await assertRejects(() => chamarComFila(pedido, [anthropic, gateway]), ErroIA);
    assertEquals(erro.publico.includes("Configurações > Integrações"), true);
    assertEquals(erro.publico.includes("anthropic"), true);
    assertEquals(erro.publico.includes("sk-ant-teste"), false);
  } finally { sim.desfazer(); }
});

// --- A chave nunca vai para o log -----------------------------------------------------------

/** Guarda tudo o que foi para o console enquanto `rodar` corre. */
async function comConsoleGuardado<T>(rodar: () => T | Promise<T>): Promise<{ resultado: T; saidas: string }> {
  const originais = { log: console.log, info: console.info, warn: console.warn, error: console.error, debug: console.debug };
  const linhas: string[] = [];
  for (const nivel of Object.keys(originais) as Array<keyof typeof originais>) {
    console[nivel] = (...args: unknown[]) => { linhas.push(args.map(String).join(" ")); };
  }
  try {
    return { resultado: await rodar(), saidas: linhas.join("\n") };
  } finally {
    Object.assign(console, originais);
  }
}

Deno.test("fila: chave com quebra de linha, espaço ou acento no meio não entra (o fetch lançaria citando a chave)", async () => {
  const ruins = ["sk-ant-parte1\nparte2", "sk-ant com espaço", "sk-ant-ação", "sk-ant-\u0007sino"];
  for (const ruim of ruins) {
    const { resultado, saidas } = await comConsoleGuardado(() =>
      filaDeProvedores({ anthropic: ruim, openai: "k-openai" }, { anthropic: ruim, lovable: "k-lovable" }));
    assertEquals(resultado.map((a) => `${a.provedor}:${a.origem}`), ["openai:organizacao", "gateway:projeto"]);
    // O aviso diz de quem é a chave, e não a mostra.
    assertEquals(saidas.includes("chave da organização (anthropic) ignorada"), true);
    assertEquals(saidas.includes(ruim), false);
    assertEquals(saidas.includes("parte2"), false);
  }
  // Espaço e quebra de linha só nas pontas saem no trim: a chave vale.
  assertEquals(filaDeProvedores({ anthropic: "  sk-ant-teste\n" }, {}).map((a) => a.apiKey), ["sk-ant-teste"]);
});

Deno.test("o erro do fetch que cita a chave não leva a chave para o log nem para o erro que sobe", async () => {
  const sim = simularFetch({
    // O fetch do Deno recusa cabeçalho inválido com uma mensagem que traz o valor inteiro.
    "api.anthropic.com": () => { throw new TypeError('Invalid header value: "sk-ant-teste"'); },
    "ai.gateway.lovable.dev": () => new Response("fora do ar", { status: 503 }),
  });
  try {
    const { resultado: erro, saidas } = await comConsoleGuardado(() =>
      assertRejects(() => chamarComFila(pedido, [anthropic, gateway]), ErroIA));
    assertEquals(saidas.includes("sk-ant-teste"), false);
    assertEquals(saidas.includes("[chave]"), true);
    assertEquals(erro.message.includes("sk-ant-teste"), false);
    assertEquals(erro.publico.includes("sk-ant-teste"), false);
  } finally { sim.desfazer(); }
});

Deno.test("o corpo de erro do provedor que cita a chave também sai do log sem ela", async () => {
  const sim = simularFetch({
    "api.anthropic.com": () => erroAnthropic(401, "authentication_error", "invalid x-api-key: sk-ant-teste"),
    "ai.gateway.lovable.dev": () => respostaOpenAI("reserva"),
  });
  try {
    const { saidas } = await comConsoleGuardado(() => chamarComFila(pedido, [anthropic, gateway]));
    assertEquals(saidas.includes("anthropic (chave da organização) falhou"), true);
    assertEquals(saidas.includes("sk-ant-teste"), false);
  } finally { sim.desfazer(); }
});
