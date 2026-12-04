import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSendMessage } from "./useConversations";
import { useSendTemplateMessage } from "./useMessageTemplates";

const banco = vi.hoisted(() => ({
  invoke: vi.fn(),
  insert: vi.fn(),
}));

vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => "org-1" }));
vi.mock("@/hooks/useWhatsAppConfig", () => ({ useWhatsAppSetup: () => ({ data: null }) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: { invoke: banco.invoke },
    from: () => ({ insert: banco.insert }),
    auth: { getUser: async () => ({ data: { user: { id: "u-1" } } }) },
  },
}));

function envolver() {
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  return ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

const track = vi.fn();
const MENSAGEM = { conversationId: "c-1", content: "Oi", provider: "evolution" as const };
const MODELO = { conversationId: "c-1", templateName: "boas_vindas", templateLanguage: "pt_BR", params: [] };

beforeEach(() => {
  banco.invoke.mockReset();
  banco.insert.mockReset();
  track.mockReset();
  window.via = { track };
});

afterEach(() => {
  delete window.via;
});

describe("telemetria: mensagem_enviada", () => {
  it.each([
    ["evolution", "evolution-send-message"],
    ["zernio", "zernio-send-message"],
    ["meta_official", "meta-send-message"],
  ] as const)("o envio pelo canal %s que deu certo conta como momento de valor", async (provider, fn) => {
    banco.invoke.mockResolvedValue({ data: { ok: true }, error: null });
    const { result } = renderHook(() => useSendMessage(), { wrapper: envolver() });
    await act(() => result.current.mutateAsync({ ...MENSAGEM, provider }));
    expect(banco.invoke).toHaveBeenCalledWith(fn, expect.anything());
    expect(track).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith("mensagem_enviada", {}, { value: true });
  });

  it("na conversa de demonstração o envio é simulado e não conta, nem com modelo", async () => {
    banco.invoke.mockResolvedValue({ data: { ok: true, simulated: true }, error: null });
    const mensagem = renderHook(() => useSendMessage(), { wrapper: envolver() });
    await act(() => mensagem.result.current.mutateAsync(MENSAGEM));
    const modelo = renderHook(() => useSendTemplateMessage(), { wrapper: envolver() });
    await act(() => modelo.result.current.mutateAsync(MODELO));
    expect(banco.invoke).toHaveBeenCalledTimes(2);
    expect(track).not.toHaveBeenCalled();
  });

  it("a anotação interna não conta", async () => {
    banco.insert.mockResolvedValue({ error: null });
    const { result } = renderHook(() => useSendMessage(), { wrapper: envolver() });
    await act(() => result.current.mutateAsync({ ...MENSAGEM, internalNote: true }));
    expect(banco.insert).toHaveBeenCalledTimes(1);
    expect(track).not.toHaveBeenCalled();
  });

  it("envio que falha, pela function ou pela resposta dela, não conta", async () => {
    const { result } = renderHook(() => useSendMessage(), { wrapper: envolver() });
    banco.invoke.mockResolvedValueOnce({ data: null, error: new Error("fora do ar") });
    await act(async () => {
      await expect(result.current.mutateAsync(MENSAGEM)).rejects.toThrow();
    });
    banco.invoke.mockResolvedValueOnce({ data: { error: "Número inválido" }, error: null });
    await act(async () => {
      await expect(result.current.mutateAsync(MENSAGEM)).rejects.toThrow("Número inválido");
    });
    expect(track).not.toHaveBeenCalled();
  });

  it("o modelo enviado também conta, e o que falha não", async () => {
    const { result } = renderHook(() => useSendTemplateMessage(), { wrapper: envolver() });
    banco.invoke.mockResolvedValueOnce({ data: { error: "Modelo recusado" }, error: null });
    await act(async () => {
      await expect(result.current.mutateAsync(MODELO)).rejects.toThrow("Modelo recusado");
    });
    expect(track).not.toHaveBeenCalled();

    banco.invoke.mockResolvedValueOnce({ data: { ok: true }, error: null });
    await act(() => result.current.mutateAsync(MODELO));
    expect(banco.invoke).toHaveBeenLastCalledWith("send-template-message", expect.anything());
    expect(track).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith("mensagem_enviada", {}, { value: true });
  });
});
