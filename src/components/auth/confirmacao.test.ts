import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ resend: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth } }));

import { esperaRestante, esquecerEnvios, LIMITE_REENVIO_MS, reenviarConfirmacao, registrarEnvio } from "./confirmacao";

beforeEach(() => {
  auth.resend.mockReset();
  esquecerEnvios();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("reenviarConfirmacao", () => {
  it("manda o link do cadastro, que volta para este endereço, e marca o envio", async () => {
    auth.resend.mockResolvedValue({ data: {}, error: null });
    expect(await reenviarConfirmacao("ana@empresa.com.br")).toEqual({ ok: true });
    expect(auth.resend).toHaveBeenCalledWith({
      type: "signup",
      email: "ana@empresa.com.br",
      options: { emailRedirectTo: `${window.location.origin}/` },
    });
    expect(esperaRestante("ana@empresa.com.br")).toBe(60);
  });

  it("a recusa por pressa devolve os segundos que faltam, e a espera desta aba termina junto", async () => {
    auth.resend.mockResolvedValue({
      data: {},
      error: { status: 429, code: "over_email_send_rate_limit", message: "For security purposes, you can only request this after 37 seconds." },
    });
    expect(await reenviarConfirmacao("ana@empresa.com.br")).toEqual({ ok: false, segundos: 37 });
    expect(esperaRestante("ana@empresa.com.br")).toBe(37);
  });

  it("uma espera do Auth maior que 60 segundos também vale inteira", async () => {
    auth.resend.mockResolvedValue({ data: {}, error: { message: "you can only request this after 120 seconds" } });
    expect(await reenviarConfirmacao("ana@empresa.com.br")).toEqual({ ok: false, segundos: 120 });
    expect(esperaRestante("ana@empresa.com.br")).toBe(120);
  });

  it("o Auth que responde antes dos 10 segundos não deixa o relógio do limite ligado", async () => {
    const liga = vi.spyOn(globalThis, "setTimeout");
    const desliga = vi.spyOn(globalThis, "clearTimeout");
    try {
      auth.resend.mockResolvedValue({ data: {}, error: null });
      expect(await reenviarConfirmacao("ana@empresa.com.br")).toEqual({ ok: true });
      // O relógio do limite é o de 10 s; outros (o do sessionStorage do jsdom) não contam.
      const indice = liga.mock.calls.findIndex(([, ms]) => ms === LIMITE_REENVIO_MS);
      expect(indice).toBeGreaterThanOrEqual(0);
      expect(desliga).toHaveBeenCalledWith(liga.mock.results[indice].value);
    } finally {
      liga.mockRestore();
      desliga.mockRestore();
    }
  });

  it("o Auth que não responde em 10 segundos vira o aviso de tentar de novo", async () => {
    vi.useFakeTimers();
    auth.resend.mockImplementation(() => new Promise(() => {}));
    const pedido = reenviarConfirmacao("ana@empresa.com.br");
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await pedido).toEqual({ ok: false, erro: "Não deu para enviar um link novo agora. Tente de novo em instantes." });
    expect(esperaRestante("ana@empresa.com.br")).toBe(0);
  });

  it("o erro em inglês vira o texto que diz o que fazer, nunca o texto cru", async () => {
    auth.resend.mockResolvedValue({ data: {}, error: { status: 429, message: "Email rate limit exceeded" } });
    expect(await reenviarConfirmacao("ana@empresa.com.br")).toEqual({
      ok: false,
      erro: "Muitas tentativas em pouco tempo. Espere alguns minutos e tente de novo.",
    });
    auth.resend.mockResolvedValue({ data: {}, error: { status: 500, message: "Internal server error" } });
    expect(await reenviarConfirmacao("ana@empresa.com.br")).toEqual({
      ok: false,
      erro: "Não deu para enviar um link novo agora. Tente de novo em instantes.",
    });
  });

  it("a falha de rede lançada vira o aviso de sem conexão", async () => {
    auth.resend.mockRejectedValue(new TypeError("Failed to fetch"));
    expect(await reenviarConfirmacao("ana@empresa.com.br")).toEqual({
      ok: false,
      erro: "Sem conexão com a internet. Confira a sua rede e tente de novo.",
    });
  });
});

describe("esperaRestante e registrarEnvio", () => {
  it("a memória fica no sessionStorage: recarregar a página não zera a espera", () => {
    registrarEnvio("ana@empresa.com.br");
    const guardado = JSON.parse(window.sessionStorage.getItem("via:confirmacao-envios") ?? "{}");
    expect(typeof guardado["ana@empresa.com.br"]).toBe("number");
  });

  it("sem sessionStorage (bloqueado), a memória desta aba basta", () => {
    const ler = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("bloqueado");
    });
    const gravar = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("bloqueado");
    });
    try {
      registrarEnvio("ana@empresa.com.br");
      expect(esperaRestante("ana@empresa.com.br")).toBe(60);
    } finally {
      ler.mockRestore();
      gravar.mockRestore();
    }
  });

  it("conta 60 segundos desde o último envio a este e-mail, sem diferenciar maiúscula", () => {
    const t = Date.UTC(2026, 10, 16, 13, 0, 0);
    registrarEnvio("Ana@Empresa.com.br ", t);
    expect(esperaRestante("ana@empresa.com.br", t)).toBe(60);
    expect(esperaRestante("ana@empresa.com.br", t + 59_001)).toBe(1);
    expect(esperaRestante("ana@empresa.com.br", t + 60_000)).toBe(0);
    expect(esperaRestante("outra@empresa.com.br", t)).toBe(0);
  });
});
