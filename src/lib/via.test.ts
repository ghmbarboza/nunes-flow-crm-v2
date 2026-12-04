import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// O client do Supabase de mentira: cada teste diz o que o import dinâmico devolve. O getter
// lê o valor da hora (o mock fica em cache entre os testes), e lançar nele faz o papel do
// client que falha ao iniciar.
let clienteDoTeste: unknown = { supabaseUrl: "https://abcdefghijklmnopqrst.supabase.co" };
let importFalha = false;
vi.mock("@/integrations/supabase/client", () => ({
  get supabase() {
    if (importFalha) throw new Error("sem backend");
    return clienteDoTeste;
  },
}));

async function carregarVia() {
  vi.resetModules();
  return import("./via");
}

beforeEach(() => {
  clienteDoTeste = { supabaseUrl: "https://abcdefghijklmnopqrst.supabase.co" };
  importFalha = false;
  delete window.via;
});

afterEach(() => {
  delete window.via;
});

describe("viaValor", () => {
  it("manda o momento de valor para a telemetria, marcado como valor", async () => {
    const track = vi.fn();
    window.via = { track };
    const { viaValor } = await carregarVia();
    viaValor("mensagem_enviada");
    expect(track).toHaveBeenCalledWith("mensagem_enviada", {}, { value: true });
    viaValor("outro", { canal: "meta" });
    expect(track).toHaveBeenLastCalledWith("outro", { canal: "meta" }, { value: true });
  });

  it("sem o script da telemetria, não faz nada e não quebra", async () => {
    const { viaValor } = await carregarVia();
    expect(() => viaValor("mensagem_enviada")).not.toThrow();
  });

  it("se a telemetria lançar erro, o app segue", async () => {
    window.via = {
      track: () => {
        throw new Error("telemetria quebrada");
      },
    };
    const { viaValor } = await carregarVia();
    expect(() => viaValor("mensagem_enviada")).not.toThrow();
  });
});

describe("informarBackend", () => {
  it("com o script no ar, informa a URL do backend (nunca a chave)", async () => {
    const setInstance = vi.fn();
    window.via = { setInstance };
    clienteDoTeste = { supabaseUrl: "https://abcdefghijklmnopqrst.supabase.co", supabaseKey: "chave-secreta" };
    const { informarBackend } = await carregarVia();
    informarBackend();
    await vi.waitFor(() => expect(setInstance).toHaveBeenCalledWith("https://abcdefghijklmnopqrst.supabase.co"));
    expect(setInstance).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(setInstance.mock.calls)).not.toContain("chave-secreta");
  });

  it("antes de o script carregar, deixa o pedido na fila dele", async () => {
    const { informarBackend } = await carregarVia();
    informarBackend();
    await vi.waitFor(() =>
      expect(window.via?.q).toEqual([["setInstance", "https://abcdefghijklmnopqrst.supabase.co"]]),
    );
  });

  it("sem `supabaseUrl`, usa a URL do PostgREST", async () => {
    const setInstance = vi.fn();
    window.via = { setInstance };
    clienteDoTeste = { rest: { url: "https://abcdefghijklmnopqrst.supabase.co/rest/v1" } };
    const { informarBackend } = await carregarVia();
    informarBackend();
    await vi.waitFor(() =>
      expect(setInstance).toHaveBeenCalledWith("https://abcdefghijklmnopqrst.supabase.co/rest/v1"),
    );
  });

  it("se o client não carregar, ou não tiver URL, não informa nada e não quebra", async () => {
    const setInstance = vi.fn();
    window.via = { setInstance };
    importFalha = true;
    // Espera o import e o `.then` dele terminarem, para o "não chamou" valer.
    const assentar = async () => {
      await vi.dynamicImportSettled();
      await new Promise((r) => setTimeout(r, 0));
    };
    let via = await carregarVia();
    expect(() => via.informarBackend()).not.toThrow();
    await assentar();

    importFalha = false;
    clienteDoTeste = {};
    via = await carregarVia();
    via.informarBackend();
    await assentar();
    expect(setInstance).not.toHaveBeenCalled();
  });
});
