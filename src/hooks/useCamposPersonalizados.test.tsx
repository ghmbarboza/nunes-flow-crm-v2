import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useDefinicoesDeCampos } from "./useCamposPersonalizados";

const banco = vi.hoisted(() => ({ chamadas: [] as unknown[][], org: "org-1" as string | null }));

vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => banco.org }));
vi.mock("@/integrations/supabase/client", () => {
  const cadeia: unknown = new Proxy(
    {},
    {
      get(_alvo, metodo) {
        if (metodo === "then") {
          return (resolver: (r: unknown) => void) => resolver({ data: [{ id: "d1", field_key: "origem" }], error: null });
        }
        return (...args: unknown[]) => {
          banco.chamadas.push([metodo, ...args]);
          return cadeia;
        };
      },
    },
  );
  return {
    supabase: {
      from: (tabela: string) => {
        banco.chamadas.push(["from", tabela]);
        return cadeia;
      },
    },
  };
});

function envolver() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  banco.chamadas.length = 0;
  banco.org = "org-1";
});

describe("useDefinicoesDeCampos", () => {
  it("lê as definições da organização e da entidade, na ordem da configuração", async () => {
    const { result } = renderHook(() => useDefinicoesDeCampos("deal"), { wrapper: envolver() });
    await waitFor(() => expect(result.current.data).toEqual([{ id: "d1", field_key: "origem" }]));
    expect(banco.chamadas).toContainEqual(["from", "custom_field_definitions"]);
    expect(banco.chamadas).toContainEqual(["eq", "org_id", "org-1"]);
    expect(banco.chamadas).toContainEqual(["eq", "entity_type", "deal"]);
    expect(banco.chamadas).toContainEqual(["order", "field_order", { ascending: true }]);
  });

  it("filtra pela entidade pedida", async () => {
    const { result } = renderHook(() => useDefinicoesDeCampos("contact"), { wrapper: envolver() });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(banco.chamadas).toContainEqual(["eq", "entity_type", "contact"]);
    expect(banco.chamadas).not.toContainEqual(["eq", "entity_type", "deal"]);
  });

  it("sem organização, não consulta nada", () => {
    banco.org = null;
    const { result } = renderHook(() => useDefinicoesDeCampos("deal"), { wrapper: envolver() });
    expect(result.current.data).toBeUndefined();
    expect(result.current.fetchStatus).toBe("idle");
    expect(banco.chamadas).toEqual([]);
  });
});
