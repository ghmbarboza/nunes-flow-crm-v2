import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { useSaveEmailTemplate } from "./useEmailTemplates";

const banco = vi.hoisted(() => ({ gravado: [] as Record<string, unknown>[], atualizado: [] as string[] }));

vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => "org-1" }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    from: () => ({
      insert: (linha: Record<string, unknown>) => {
        banco.gravado.push(linha);
        return { select: () => ({ single: async () => ({ data: { id: "novo-1" }, error: null }) }) };
      },
      update: () => ({
        eq: async (_coluna: string, id: string) => {
          banco.atualizado.push(id);
          return { error: null };
        },
      }),
    }),
  },
}));

function envolver() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

describe("useSaveEmailTemplate", () => {
  it("ao criar, devolve o id que o banco gravou (a lista destaca o modelo novo)", async () => {
    const { result } = renderHook(() => useSaveEmailTemplate(), { wrapper: envolver() });
    let salvo: { id: string } | undefined;
    await act(async () => {
      salvo = await result.current.mutateAsync({ name: "Retorno", subject: "Oi", body_html: "<p>Oi</p>" });
    });
    expect(salvo).toEqual({ id: "novo-1" });
    expect(banco.gravado.at(-1)).toMatchObject({ org_id: "org-1", name: "Retorno", created_by: "u1" });
  });

  it("ao editar, devolve o id do modelo editado", async () => {
    const { result } = renderHook(() => useSaveEmailTemplate(), { wrapper: envolver() });
    let salvo: { id: string } | undefined;
    await act(async () => {
      salvo = await result.current.mutateAsync({ id: "t1", name: "Boas-vindas", subject: "Oi", body_html: "" });
    });
    expect(salvo).toEqual({ id: "t1" });
    expect(banco.atualizado.at(-1)).toBe("t1");
  });
});
