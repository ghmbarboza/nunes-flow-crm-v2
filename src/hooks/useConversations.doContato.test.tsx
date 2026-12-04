import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useConversasDoContato } from "./useConversations";

const banco = vi.hoisted(() => ({ chamadas: [] as unknown[][], canais: [] as string[] }));

vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => "org-1" }));
vi.mock("@/integrations/supabase/client", () => {
  const cadeia: unknown = new Proxy({}, {
    get(_alvo, metodo) {
      if (metodo === "then") return (resolver: (r: unknown) => void) => resolver({ data: [{ id: "cv1" }], error: null });
      return (...args: unknown[]) => {
        banco.chamadas.push([metodo, ...args]);
        return cadeia;
      };
    },
  });
  const canal = { on: () => canal, subscribe: () => canal };
  return {
    supabase: {
      from: (tabela: string) => {
        banco.chamadas.push(["from", tabela]);
        return cadeia;
      },
      channel: (nome: string) => {
        banco.canais.push(nome);
        return canal;
      },
      removeChannel: () => undefined,
    },
  };
});

function envolver() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  banco.chamadas.length = 0;
  banco.canais.length = 0;
});

describe("useConversasDoContato", () => {
  it("lê as conversas do contato, da organização, a mais recente primeiro, e escuta as mudanças", async () => {
    const { result } = renderHook(() => useConversasDoContato("c1"), { wrapper: envolver() });
    await waitFor(() => expect(result.current.data).toEqual([{ id: "cv1" }]));
    expect(banco.chamadas).toContainEqual(["from", "conversations"]);
    expect(banco.chamadas).toContainEqual(["eq", "org_id", "org-1"]);
    expect(banco.chamadas).toContainEqual(["eq", "contact_id", "c1"]);
    expect(banco.chamadas).toContainEqual(["order", "last_message_at", { ascending: false, nullsFirst: false }]);
    expect(banco.canais.some((c) => c.startsWith("conversas-do-contato:c1"))).toBe(true);
  });

  it("sem contato, não consulta nem escuta nada", () => {
    const { result } = renderHook(() => useConversasDoContato(null), { wrapper: envolver() });
    expect(result.current.data).toBeUndefined();
    expect(banco.chamadas).toEqual([]);
    expect(banco.canais).toEqual([]);
  });
});
