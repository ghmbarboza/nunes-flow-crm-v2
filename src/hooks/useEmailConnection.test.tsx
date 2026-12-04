// SEG-5 e INT-1: o navegador não lê os tokens do Gmail, e desconectar passa
// pelo servidor (que revoga e apaga os tokens) em vez de só marcar inativa.
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { COLUNAS_EMAIL_CONNECTION, useDisconnectGmail, useEmailConnection } from "./useEmailConnection";

const banco = vi.hoisted(() => ({
  selects: [] as string[],
  updates: [] as unknown[],
  invoke: vi.fn(),
}));

vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => "org-1" }));
vi.mock("@/integrations/supabase/client", () => {
  const consulta = () => {
    const q = {
      eq: () => q,
      maybeSingle: async () => ({ data: { id: "c1", email: "eu@empresa.com", is_active: true }, error: null }),
    };
    return q;
  };
  return {
    supabase: {
      auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
      from: () => ({
        select: (colunas: string) => { banco.selects.push(colunas); return consulta(); },
        update: (campos: unknown) => { banco.updates.push(campos); return { eq: async () => ({ error: null }) }; },
      }),
      functions: { invoke: banco.invoke },
    },
  };
});

function envolver() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  banco.selects = [];
  banco.updates = [];
  banco.invoke.mockReset();
});

describe("useEmailConnection", () => {
  it("pede só as colunas da tela, nunca os tokens", async () => {
    const { result } = renderHook(() => useEmailConnection(), { wrapper: envolver() });
    await waitFor(() => expect(result.current.data).toBeTruthy());
    expect(banco.selects).toEqual([COLUNAS_EMAIL_CONNECTION]);
    expect(COLUNAS_EMAIL_CONNECTION).not.toMatch(/\*|access_token|refresh_token/);
    expect(COLUNAS_EMAIL_CONNECTION).toMatch(/\bid\b/);
    expect(COLUNAS_EMAIL_CONNECTION).toMatch(/\bemail\b/);
  });
});

describe("useDisconnectGmail", () => {
  it("chama a ação do servidor e não grava pelo navegador", async () => {
    banco.invoke.mockResolvedValue({ data: { ok: true, revoked: true }, error: null });
    const { result } = renderHook(() => useDisconnectGmail(), { wrapper: envolver() });
    await act(async () => { await result.current.mutateAsync("c1"); });
    expect(banco.invoke).toHaveBeenCalledWith("email-settings", { body: { action: "desconectar_gmail", id: "c1" } });
    expect(banco.updates).toEqual([]);
  });

  it("erro do servidor chega à tela", async () => {
    banco.invoke.mockResolvedValue({ data: { error: "Conta de e-mail não encontrada." }, error: null });
    const { result } = renderHook(() => useDisconnectGmail(), { wrapper: envolver() });
    await act(async () => {
      await expect(result.current.mutateAsync("c1")).rejects.toThrow("Conta de e-mail não encontrada.");
    });
  });
});
