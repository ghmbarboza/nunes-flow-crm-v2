import type { ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { FunctionsFetchError, FunctionsHttpError, FunctionsRelayError } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  AVISO_NAO_CONFERIDA, MSG_CHAVE_DEMOROU, MSG_CHAVE_NAO_GUARDOU, MSG_CHAVE_SEM_REDE, MSG_CHAVE_SESSAO_EXPIROU,
} from "@/lib/chaveDaIA";
import { useGuardarChaveDaIA, useTemChaveDaIA } from "./useChaveDaIA";

const { invoke, linhas } = vi.hoisted(() => ({
  invoke: vi.fn(),
  linhas: { valor: [] as Array<{ service_name: string; is_active: boolean | null }>, filtros: [] as Array<[string, unknown]> },
}));

vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => "org-1" }));
vi.mock("@/integrations/supabase/client", () => {
  const consulta: Record<string, unknown> = {
    select: () => consulta,
    eq: (coluna: string, valor: unknown) => { linhas.filtros.push([coluna, valor]); return consulta; },
    then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: linhas.valor, error: null }).then(ok),
  };
  return { supabase: { functions: { invoke }, from: () => consulta } };
});

const CHAVE = "sk-ant-teste-0123456789";

function montar() {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidar = vi.spyOn(cliente, "invalidateQueries");
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>;
  return { cliente, invalidar, wrapper };
}

beforeEach(() => {
  vi.clearAllMocks();
  linhas.valor = [];
  linhas.filtros = [];
});

describe("useGuardarChaveDaIA", () => {
  it("manda a chave sem os espaços das pontas à store-api-key, como serviço anthropic, e devolve a conferência", async () => {
    invoke.mockResolvedValue({ data: { success: true, conferencia: "ok" }, error: null });
    const { wrapper, invalidar } = montar();
    const { result } = renderHook(() => useGuardarChaveDaIA(), { wrapper });

    let guardada: unknown;
    await act(async () => { guardada = await result.current.guardar(`  ${CHAVE}\n`); });

    expect(guardada).toEqual({ conferencia: "ok", aviso: null });
    expect(invoke).toHaveBeenCalledTimes(1);
    // Com limite: um pedido pendurado não deixa a pessoa sem saída.
    expect(invoke).toHaveBeenCalledWith("store-api-key", {
      body: { service_name: "anthropic", api_key: CHAVE, label: "anthropic" },
      timeout: 30000,
    });
    // Quem mostra a chave relê: o onboarding, o cartão de Integrações e a lista de chaves.
    expect(invalidar.mock.calls.map(([f]) => f?.queryKey)).toEqual([["org-api-key", "org-1"], ["org-api-keys-lote", "org-1"], ["api-keys-registry"]]);
    expect(result.current.guardando).toBe(false);
  });

  it("enquanto confere, `guardando` fica ligado", async () => {
    let soltar: (v: unknown) => void = () => {};
    invoke.mockReturnValue(new Promise((ok) => { soltar = ok; }));
    const { wrapper } = montar();
    const { result } = renderHook(() => useGuardarChaveDaIA(), { wrapper });

    let pedido: Promise<unknown> = Promise.resolve();
    act(() => { pedido = result.current.guardar(CHAVE); });
    await waitFor(() => expect(result.current.guardando).toBe(true));
    await act(async () => { soltar({ data: { success: true, conferencia: "ok" }, error: null }); await pedido; });
    expect(result.current.guardando).toBe(false);
  });

  it("guardada com ressalva: devolve o aviso do servidor", async () => {
    invoke.mockResolvedValue({ data: { success: true, conferencia: "sem_saldo", aviso: "A chave está certa, mas a conta está sem crédito." }, error: null });
    const { wrapper } = montar();
    const { result } = renderHook(() => useGuardarChaveDaIA(), { wrapper });
    let guardada: unknown;
    await act(async () => { guardada = await result.current.guardar(CHAVE); });
    expect(guardada).toEqual({ conferencia: "sem_saldo", aviso: "A chave está certa, mas a conta está sem crédito." });
  });

  it("function antiga (resposta sem conferência): guardada, mas não conferida", async () => {
    invoke.mockResolvedValue({ data: { success: true }, error: null });
    const { wrapper } = montar();
    const { result } = renderHook(() => useGuardarChaveDaIA(), { wrapper });
    let guardada: unknown;
    await act(async () => { guardada = await result.current.guardar(CHAVE); });
    expect(guardada).toEqual({ conferencia: "nao_conferida", aviso: AVISO_NAO_CONFERIDA });
  });

  it("chave recusada (422): rejeita com o texto do servidor, e nada é invalidado", async () => {
    const recusa = "A Anthropic não reconheceu esta chave. A chave não foi guardada.";
    invoke.mockResolvedValue({
      data: null,
      error: new FunctionsHttpError(new Response(JSON.stringify({ error: recusa, motivo: "chave_recusada" }), { status: 422 })),
    });
    const { wrapper, invalidar } = montar();
    const { result } = renderHook(() => useGuardarChaveDaIA(), { wrapper });

    let erro: unknown;
    await act(async () => { erro = await result.current.guardar(CHAVE).catch((e) => e); });
    expect(erro).toBeInstanceOf(Error);
    expect((erro as Error).message).toBe(recusa);
    expect(invalidar).not.toHaveBeenCalled();
    expect(result.current.guardando).toBe(false);
  });

  it("resposta 200 sem sucesso: rejeita com o erro do corpo, ou com o texto padrão", async () => {
    const { wrapper } = montar();
    const { result } = renderHook(() => useGuardarChaveDaIA(), { wrapper });

    invoke.mockResolvedValueOnce({ data: { error: "Só administradores guardam as chaves da empresa." }, error: null });
    let erro: unknown;
    await act(async () => { erro = await result.current.guardar(CHAVE).catch((e) => e); });
    expect((erro as Error).message).toBe("Só administradores guardam as chaves da empresa.");

    invoke.mockResolvedValueOnce({ data: null, error: null });
    await act(async () => { erro = await result.current.guardar(CHAVE).catch((e) => e); });
    expect((erro as Error).message).toBe(MSG_CHAVE_NAO_GUARDOU);

    invoke.mockResolvedValueOnce({ data: { success: false, error: "   " }, error: null });
    await act(async () => { erro = await result.current.guardar(CHAVE).catch((e) => e); });
    expect((erro as Error).message).toBe(MSG_CHAVE_NAO_GUARDOU);
  });

  describe("o texto de cada falha, e quando as telas releem (não deu para saber se a chave foi guardada)", () => {
    const RELEITURAS = [["org-api-key", "org-1"], ["org-api-keys-lote", "org-1"], ["api-keys-registry"]];
    const relidas = (invalidar: { mock: { calls: unknown[][] } }) =>
      invalidar.mock.calls.map(([f]) => (f as { queryKey?: unknown } | undefined)?.queryKey);

    const http = (status: number, corpo: unknown) =>
      new FunctionsHttpError(new Response(typeof corpo === "string" ? corpo : JSON.stringify(corpo), { status }));

    async function falhar(error: unknown) {
      invoke.mockResolvedValue({ data: null, error });
      const { wrapper, invalidar } = montar();
      const { result } = renderHook(() => useGuardarChaveDaIA(), { wrapper });
      let erro: unknown;
      await act(async () => { erro = await result.current.guardar(CHAVE).catch((e) => e); });
      expect(erro).toBeInstanceOf(Error);
      expect(result.current.guardando).toBe(false);
      return { mensagem: (erro as Error).message, invalidar };
    }

    it("401: a sessão expirou, e diz que a chave não foi guardada", async () => {
      const { mensagem, invalidar } = await falhar(http(401, { error: "Não autorizado" }));
      expect(mensagem).toBe(MSG_CHAVE_SESSAO_EXPIROU);
      expect(invalidar).not.toHaveBeenCalled();
    });

    it("422 com `error` e `motivo`: o texto do servidor", async () => {
      const recusa = "A Anthropic não reconheceu esta chave. A chave não foi guardada.";
      const { mensagem, invalidar } = await falhar(http(422, { error: recusa, motivo: "chave_recusada" }));
      expect(mensagem).toBe(recusa);
      expect(invalidar).not.toHaveBeenCalled();
    });

    it("503 `anthropic_indisponivel`: o texto do servidor", async () => {
      const fora = "Não deu para conferir a chave com a Anthropic agora. Tente de novo em alguns instantes. A chave não foi guardada.";
      const { mensagem, invalidar } = await falhar(http(503, { error: fora, motivo: "anthropic_indisponivel" }));
      expect(mensagem).toBe(fora);
      expect(invalidar).not.toHaveBeenCalled();
    });

    it("500 do runtime, com `code` e `message` em inglês: o texto genérico, sem o inglês, e as telas releem", async () => {
      const { mensagem, invalidar } = await falhar(
        http(500, { code: "BOOT_ERROR", message: "Function failed to start (please check logs)" }),
      );
      expect(mensagem).toBe(MSG_CHAVE_NAO_GUARDOU);
      expect(mensagem).not.toContain("Function failed");
      expect(relidas(invalidar)).toEqual(RELEITURAS);
    });

    it("corpo ilegível: o texto genérico", async () => {
      const { mensagem } = await falhar(http(502, "<html>Bad Gateway</html>"));
      expect(mensagem).toBe(MSG_CHAVE_NAO_GUARDOU);
    });

    it("erro do relay: o texto genérico, sem pedir para conferir a internet, e as telas releem", async () => {
      const { mensagem, invalidar } = await falhar(new FunctionsRelayError(new Response("{}", { status: 502 })));
      expect(mensagem).toBe(MSG_CHAVE_NAO_GUARDOU);
      expect(relidas(invalidar)).toEqual(RELEITURAS);
    });

    it("a rede falhou: o texto da conexão, e as telas releem (o pedido pode ter chegado)", async () => {
      const { mensagem, invalidar } = await falhar(new FunctionsFetchError(new TypeError("Failed to fetch")));
      expect(mensagem).toBe(MSG_CHAVE_SEM_REDE);
      expect(relidas(invalidar)).toEqual(RELEITURAS);
    });

    it("tempo esgotado: o texto da demora, e as telas releem (a chave pode ter sido guardada)", async () => {
      const aborto = new DOMException("signal is aborted without reason", "AbortError");
      const { mensagem, invalidar } = await falhar(new FunctionsFetchError(aborto));
      expect(mensagem).toBe(MSG_CHAVE_DEMOROU);
      expect(relidas(invalidar)).toEqual(RELEITURAS);
    });

    it("tempo esgotado pelo `TimeoutError`: o mesmo texto da demora", async () => {
      const { mensagem } = await falhar(new FunctionsFetchError(new DOMException("timeout", "TimeoutError")));
      expect(mensagem).toBe(MSG_CHAVE_DEMOROU);
    });

    it("tempo esgotado com a resposta já chegando (o aborto vem cru, sem o embrulho): o texto da demora, e as telas releem", async () => {
      const { mensagem, invalidar } = await falhar(new DOMException("signal is aborted without reason", "AbortError"));
      expect(mensagem).toBe(MSG_CHAVE_DEMOROU);
      expect(relidas(invalidar)).toEqual(RELEITURAS);
    });

    it("erro desconhecido: o texto genérico, e as telas releem", async () => {
      const { mensagem, invalidar } = await falhar(new TypeError("Failed to parse body"));
      expect(mensagem).toBe(MSG_CHAVE_NAO_GUARDOU);
      expect(mensagem).not.toContain("Failed");
      expect(relidas(invalidar)).toEqual(RELEITURAS);
    });
  });

  it("chave vazia nem sai do navegador", async () => {
    const { wrapper } = montar();
    const { result } = renderHook(() => useGuardarChaveDaIA(), { wrapper });
    let erro: unknown;
    await act(async () => { erro = await result.current.guardar("   ").catch((e) => e); });
    expect((erro as Error).message).toBe("Cole a chave antes de guardar.");
    expect(invoke).not.toHaveBeenCalled();
  });

  it("a chave não fica guardada no cache do React Query", async () => {
    invoke.mockResolvedValue({ data: { success: true, conferencia: "ok" }, error: null });
    const { wrapper, cliente } = montar();
    const { result } = renderHook(() => useGuardarChaveDaIA(), { wrapper });
    await act(async () => { await result.current.guardar(CHAVE); });
    const guardado = JSON.stringify([cliente.getMutationCache().getAll().map((m) => m.state), cliente.getQueryCache().getAll().map((q) => q.state)]);
    expect(guardado).not.toContain(CHAVE);
  });
});

describe("useTemChaveDaIA", () => {
  it("lê o registro da chave anthropic da empresa: ativa conta, desligada não", async () => {
    linhas.valor = [{ service_name: "anthropic", is_active: false }, { service_name: "anthropic", is_active: true }];
    const { wrapper } = montar();
    const { result } = renderHook(() => useTemChaveDaIA(), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toBe(true);
    expect(linhas.filtros).toEqual([["org_id", "org-1"], ["service_name", "anthropic"]]);
  });

  it("sem registro ativo: não tem chave", async () => {
    linhas.valor = [{ service_name: "anthropic", is_active: false }];
    const { wrapper } = montar();
    const { result } = renderHook(() => useTemChaveDaIA(), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toBe(false);
  });
});
