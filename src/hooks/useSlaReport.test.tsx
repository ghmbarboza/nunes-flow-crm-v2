import type { ReactNode } from "react";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useSlaReport } from "./useSlaReport";
import type { ReportFilters } from "./useReports";

const { banco } = vi.hoisted(() => ({ banco: { leituras: [] as string[] } }));

vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => "org-1" }));

// Duplo do supabase: cada leitura fica anotada e volta vazia.
vi.mock("@/integrations/supabase/client", () => {
  const from = (tabela: string) => {
    banco.leituras.push(tabela);
    const elo: Record<string, unknown> = {};
    for (const metodo of ["select", "eq", "gte", "lte"]) elo[metodo] = () => elo;
    elo.then = (ok: (v: unknown) => unknown, falha?: (e: unknown) => unknown) =>
      Promise.resolve({ data: [], error: null }).then(ok, falha);
    return elo;
  };
  return { supabase: { from } };
});

const FILTRO: ReportFilters = { from: "2026-11-05T03:00:00.000Z", to: "2026-11-12T02:59:59.999Z", dias: 7 };

beforeEach(() => {
  banco.leituras = [];
});

describe("useSlaReport", () => {
  it("com o QueryClient do app, montar de novo com o mesmo filtro lê de novo", async () => {
    // O mesmo do App.tsx: sem isto, o SLA mostraria o número da primeira visita do dia.
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnMount: false, refetchOnWindowFocus: false } },
    });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
    const primeira = renderHook(() => useSlaReport(FILTRO), { wrapper });
    await waitFor(() => expect(primeira.result.current.isSuccess).toBe(true));
    expect(banco.leituras).toEqual(["conversations"]);
    primeira.unmount();
    const segunda = renderHook(() => useSlaReport(FILTRO), { wrapper });
    await waitFor(() => expect(banco.leituras).toHaveLength(2));
    await waitFor(() => expect(segunda.result.current.isFetching).toBe(false));
  });
});
