import type { ReactNode } from "react";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useReports } from "./useReports";

// O hook com a lib de verdade (o outro teste usa um duplo da lib): os limites da
// leitura e as contas saem do mesmo dia de Brasília.

type Passo = [string, ...unknown[]];
type Pedido = { tabela: string; passos: Passo[] };

const { banco } = vi.hoisted(() => ({
  banco: { listas: {} as Record<string, unknown[]>, pedidos: [] as Pedido[] },
}));

vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => "org-1" }));

vi.mock("@/integrations/supabase/client", () => {
  const from = (tabela: string) => {
    const pedido: Pedido = { tabela, passos: [] };
    banco.pedidos.push(pedido);
    const elo: Record<string, unknown> = {};
    for (const metodo of ["select", "eq", "is", "gte", "lte", "order", "range"]) {
      elo[metodo] = (...args: unknown[]) => {
        pedido.passos.push([metodo, ...args]);
        return elo;
      };
    }
    const responder = async () => {
      const colunas = String(pedido.passos.find((p) => p[0] === "select")?.[1] ?? "");
      const chave = tabela === "deals" && !colunas.includes("stage:") ? "ganhos" : tabela;
      const faixa = pedido.passos.find((p) => p[0] === "range") as [string, number, number];
      return { data: (banco.listas[chave] ?? []).slice(faixa[1], faixa[2] + 1), error: null };
    };
    elo.then = (ok: (v: unknown) => unknown, falha?: (e: unknown) => unknown) => responder().then(ok, falha);
    return elo;
  };
  return { supabase: { from } };
});

function wrapper({ children }: { children: ReactNode }) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  // Quarta, 11/11/2026, meio-dia em Brasília. Só o relógio é falso: os timers seguem reais.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-11T15:00:00Z"));
  banco.listas = {};
  banco.pedidos = [];
});
afterEach(() => vi.useRealTimers());

describe("useReports com a lib de verdade", () => {
  it("7 dias: lê desde o começo da janela anterior e conta cada linha no seu dia", async () => {
    banco.listas.contacts = [
      { id: "a", source: "site", created_at: "2026-11-10T15:00:00Z" },
      // 23h30 de 10/11 em Brasília: ainda é dia 10, não 11.
      { id: "b", source: null, created_at: "2026-11-11T02:30:00Z" },
      { id: "c", source: "site", created_at: "2026-11-01T15:00:00Z" },
    ];
    banco.listas.ganhos = [{ id: "g", value: 500, closed_at: "2026-11-09T15:00:00Z" }];
    banco.listas.deals = [
      {
        id: "d", value: 800, probability: 50, status: "open", owner_id: null, contact_id: null,
        created_at: "2026-11-09T15:00:00Z", closed_at: null, stage: { name: "Novo", color: "#0A1F3B", order: 0 },
      },
    ];

    const { result } = renderHook(() => useReports({ from: "", to: "", dias: 7 }), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    // Janela 05 a 11/11; anterior 29/10 a 04/11. A leitura cobre as duas.
    for (const pedido of banco.pedidos) {
      const coluna = pedido.passos.find((p) => p[0] === "gte")?.[1];
      expect(pedido.passos).toContainEqual(["gte", coluna, "2026-10-29T03:00:00.000Z"]);
      expect(pedido.passos).toContainEqual(["lte", coluna, "2026-11-12T02:59:59.999Z"]);
    }

    const data = result.current.data!;
    expect(data.intervalo).toBe("dia");
    expect(data.series.leads.pontos.map((p) => p.inicio)).toEqual([
      "2026-11-05", "2026-11-06", "2026-11-07", "2026-11-08", "2026-11-09", "2026-11-10", "2026-11-11",
    ]);
    expect(data.series.leads.pontos.find((p) => p.inicio === "2026-11-10")?.valor).toBe(2);
    expect(data.series.leads).toMatchObject({ total: 2, anterior: 1 });
    expect(data.series.receita).toMatchObject({ total: 500, anterior: 0 });
    expect(data.deals).toMatchObject({ open: 1, won: 1, wonValue: 500, forecast: 400 });
  });

  it("todo o período: lê desde o começo dos tempos e começa no primeiro dia com dado", async () => {
    banco.listas.conversations = [
      { id: "x", status: "open", channel: null, contact_id: null, created_at: "2026-11-02T15:00:00Z" },
    ];
    const { result } = renderHook(() => useReports({ from: "", to: "", dias: null }), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    for (const pedido of banco.pedidos) {
      expect(pedido.passos.some((p) => p[0] === "gte" && p[2] === "1970-01-01T00:00:00.000Z")).toBe(true);
    }
    const data = result.current.data!;
    expect(data.series.conversas.pontos[0].inicio).toBe("2026-11-02");
    expect(data.series.conversas.pontos).toHaveLength(10);
    expect(data.series.conversas).toMatchObject({ total: 1, anterior: null });
  });
});
