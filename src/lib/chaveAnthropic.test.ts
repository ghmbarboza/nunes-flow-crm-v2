// Conferência da chave da Anthropic (supabase/functions/_shared/chaveAnthropic.ts):
// o que cada resposta da Anthropic significa para a chave, e o que nunca vaza.
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AVISO_NAO_CONFERIDA, AVISO_NO_LIMITE, AVISO_SEM_ACESSO, AVISO_SEM_SALDO,
  MSG_ANTHROPIC_INDISPONIVEL, MSG_CHAVE_FORMATO, MSG_CHAVE_RECUSADA, SERVICO_DA_ANTHROPIC,
  conferirChaveAnthropic, situacaoPeloErro,
} from "../../supabase/functions/_shared/chaveAnthropic";
import { SERVICOS_DE_IA } from "../../supabase/functions/_shared/modelosDeIA";

const CHAVE = "sk-ant-teste-0123456789";
const MODELO = "claude-haiku-5-5";

const erro = (status: number, type: string, message: string, details?: Record<string, unknown>) =>
  new Response(JSON.stringify({ type: "error", error: { type, message, ...(details ? { details } : {}) } }), { status });

/** Um fetch de mentira que guarda o que recebeu. */
function falso(responder: () => Response | Promise<Response>) {
  return vi.fn<typeof fetch>(async () => responder());
}

afterEach(() => vi.restoreAllMocks());

describe("conferirChaveAnthropic: o pedido", () => {
  it("é um pedido mínimo de verdade ao modelo das respostas, com a chave no cabeçalho", async () => {
    const fetchFalso = falso(() => new Response(JSON.stringify({ content: [], stop_reason: "max_tokens" }), { status: 200 }));
    const r = await conferirChaveAnthropic(`  ${CHAVE}\n`, { fetch: fetchFalso, modelo: MODELO });
    expect(r).toEqual({ situacao: "ok", guardar: true, texto: "" });
    expect(fetchFalso).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFalso.mock.calls[0];
    expect(url).toBe("https://api.anthropic.com/v1/messages");
    expect(init?.method).toBe("POST");
    // A chave vai sem os espaços das pontas.
    expect((init?.headers as Record<string, string>)["x-api-key"]).toBe(CHAVE);
    expect((init?.headers as Record<string, string>)["anthropic-version"]).toBe("2023-06-01");
    const corpo = JSON.parse(String(init?.body));
    expect(corpo).toEqual({ model: MODELO, max_tokens: 16, messages: [{ role: "user", content: "oi" }] });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it("o serviço é o mesmo nome que a fila de IA lê", () => {
    expect(SERVICO_DA_ANTHROPIC).toBe(SERVICOS_DE_IA.anthropic);
  });
});

describe("conferirChaveAnthropic: o que cada resposta significa", () => {
  const casos: Array<[string, () => Response, string, boolean, string]> = [
    ["401: a Anthropic recusou a chave", () => erro(401, "authentication_error", "invalid x-api-key"), "recusada", false, MSG_CHAVE_RECUSADA],
    ["402: cobrança", () => erro(402, "billing_error", "There's an issue with your billing"), "sem_saldo", true, AVISO_SEM_SALDO],
    ["400 de saldo", () => erro(400, "invalid_request_error", "Your credit balance is too low to access the Anthropic API."), "sem_saldo", true, AVISO_SEM_SALDO],
    ["400 de cobrança", () => erro(400, "invalid_request_error", "There is a billing problem with your organization."), "sem_saldo", true, AVISO_SEM_SALDO],
    ["erro de cobrança por outro status", () => erro(403, "billing_error", "payment required"), "sem_saldo", true, AVISO_SEM_SALDO],
    ["400 do limite de gasto que a pessoa definiu", () => erro(400, "invalid_request_error", "You have reached your specified API usage limits. You will regain access on 2026-12-01."), "sem_saldo", true, AVISO_SEM_SALDO],
    ["429 do teto do plano", () => erro(429, "rate_limit_error", "You have reached your API usage limits", { error_code: "enforced_spend_limit_reached" }), "sem_saldo", true, AVISO_SEM_SALDO],
    ["403: sem permissão", () => erro(403, "permission_error", "Your API key does not have permission to use the specified resource."), "sem_acesso", true, AVISO_SEM_ACESSO],
    ["404: modelo não encontrado para a conta", () => erro(404, "not_found_error", "model: claude-haiku-5-5"), "sem_acesso", true, AVISO_SEM_ACESSO],
    ["429: limite de pedidos", () => erro(429, "rate_limit_error", "rate limited"), "no_limite", true, AVISO_NO_LIMITE],
    ["400 de outra coisa (defeito do nosso pedido)", () => erro(400, "invalid_request_error", "max_tokens: field required"), "nao_conferida", true, AVISO_NAO_CONFERIDA],
    ["413", () => erro(413, "request_too_large", "too large"), "nao_conferida", true, AVISO_NAO_CONFERIDA],
    ["500", () => erro(500, "api_error", "internal"), "indisponivel", false, MSG_ANTHROPIC_INDISPONIVEL],
    ["529: sobrecarregada", () => erro(529, "overloaded_error", "Overloaded"), "indisponivel", false, MSG_ANTHROPIC_INDISPONIVEL],
    ["erro sem JSON", () => new Response("<html>bad gateway</html>", { status: 502 }), "indisponivel", false, MSG_ANTHROPIC_INDISPONIVEL],
  ];

  it.each(casos)("%s", async (_nome, responder, situacao, guardar, texto) => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const r = await conferirChaveAnthropic(CHAVE, { fetch: falso(responder), modelo: MODELO });
    expect(r).toEqual({ situacao, guardar, texto });
  });

  it("rede caída ou tempo esgotado: não deu para conferir, e a chave não é guardada", async () => {
    const semRede = vi.fn<typeof fetch>(async () => { throw new TypeError("connection reset"); });
    expect(await conferirChaveAnthropic(CHAVE, { fetch: semRede, modelo: MODELO }))
      .toEqual({ situacao: "indisponivel", guardar: false, texto: MSG_ANTHROPIC_INDISPONIVEL });

    // O limite de tempo é de verdade: um fetch que só termina quando o sinal aborta.
    const lento = vi.fn<typeof fetch>((_url, init) => new Promise<Response>((_ok, falhar) => {
      init?.signal?.addEventListener("abort", () => falhar(new DOMException("timeout", "TimeoutError")));
    }));
    expect((await conferirChaveAnthropic(CHAVE, { fetch: lento, modelo: MODELO, limiteMs: 20 })).situacao).toBe("indisponivel");
  });

  it("o corpo do erro que não chega dentro do tempo não trava: vale o status", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    // Uma resposta 401 cujo corpo só termina (com erro) quando o relógio aborta.
    const semCorpo = vi.fn<typeof fetch>(async (_url, init) => ({
      ok: false,
      status: 401,
      json: () => new Promise((_ok, falhar) => {
        init?.signal?.addEventListener("abort", () => falhar(new DOMException("timeout", "AbortError")));
      }),
    }) as unknown as Response);
    const inicio = Date.now();
    const r = await conferirChaveAnthropic(CHAVE, { fetch: semCorpo, modelo: MODELO, limiteMs: 30 });
    expect(r.situacao).toBe("recusada");
    expect(Date.now() - inicio).toBeLessThan(2000);
  });

  it("chave fora do formato nem chega à Anthropic", async () => {
    const fetchFalso = falso(() => new Response("{}", { status: 200 }));
    for (const ruim of ["", "   ", "curta", "sk-ant com espaço no meio", "sk-ant-quebra\nde-linha", "sk-ant-acentuação", "x".repeat(401)]) {
      expect(await conferirChaveAnthropic(ruim, { fetch: fetchFalso, modelo: MODELO }))
        .toEqual({ situacao: "recusada", guardar: false, texto: MSG_CHAVE_FORMATO });
    }
    expect(await conferirChaveAnthropic(undefined as unknown as string, { fetch: fetchFalso, modelo: MODELO }))
      .toMatchObject({ situacao: "recusada", guardar: false });
    expect(fetchFalso).not.toHaveBeenCalled();
  });
});

describe("conferirChaveAnthropic: o que nunca vaza", () => {
  it("nem a chave nem a mensagem do erro vão para o console", async () => {
    const saidas: string[] = [];
    for (const nivel of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, nivel).mockImplementation((...args: unknown[]) => { saidas.push(args.map(String).join(" ")); });
    }
    const mensagem = `invalid x-api-key: ${CHAVE.slice(0, 12)}...`;
    await conferirChaveAnthropic(CHAVE, { fetch: falso(() => erro(401, "authentication_error", mensagem)), modelo: MODELO });
    await conferirChaveAnthropic(CHAVE, { fetch: falso(() => erro(400, "tipo com <coisas> estranhas", mensagem)), modelo: MODELO });
    const tudo = saidas.join("\n");
    expect(tudo).not.toContain(CHAVE);
    expect(tudo).not.toContain(CHAVE.slice(0, 12));
    expect(tudo).not.toContain("invalid x-api-key");
    expect(tudo).not.toContain("<coisas>");
    // O que vai: a situação, o status e o tipo (quando tem cara de tipo).
    expect(tudo).toContain("recusada (HTTP 401, authentication_error)");
    expect(tudo).toContain("nao_conferida (HTTP 400, sem tipo)");
  });
});

describe("situacaoPeloErro", () => {
  it("corpo ausente ou estranho não quebra", () => {
    expect(situacaoPeloErro(400, null)).toBe("nao_conferida");
    expect(situacaoPeloErro(429, { error: null })).toBe("no_limite");
    expect(situacaoPeloErro(429, { error: { details: null } })).toBe("no_limite");
    expect(situacaoPeloErro(400, { error: { message: 42 } })).toBe("nao_conferida");
  });
});
