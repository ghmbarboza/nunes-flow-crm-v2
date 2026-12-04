import type { ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useSalesGoals } from "./useSalesGoals";

// A opção `enabled` do useSalesGoals (o Seu dia só lê a meta com o painel aberto).
// Arquivo próprio: este mocka o banco, e o useSalesGoals.test.ts confere só o vocabulário.

const { banco } = vi.hoisted(() => ({
  banco: { orgId: "org-1" as string | null, tabelas: [] as string[] },
}));

vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => banco.orgId }));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from(tabela: string) {
      banco.tabelas.push(tabela);
      const elo: Record<string, unknown> = {
        // Sem metas no período: o hook não lê o resto.
        then: (ok: (v: unknown) => unknown, falha?: (e: unknown) => unknown) =>
          Promise.resolve({ data: [], error: null }).then(ok, falha),
      };
      for (const metodo of ["select", "eq", "lte", "gte", "order"]) elo[metodo] = () => elo;
      return elo;
    },
  },
}));

const NOVEMBRO = { inicio: "2026-11-01", fim: "2026-11-30" };

function montar(queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

const esperar = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });

beforeEach(() => {
  banco.orgId = "org-1";
  banco.tabelas = [];
});

describe("useSalesGoals: a opção enabled", () => {
  it("sem a opção, lê as metas, como na tela de Metas", async () => {
    const { result } = renderHook(() => useSalesGoals(NOVEMBRO), { wrapper: montar() });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(banco.tabelas).toEqual(["sales_goals"]);
  });

  it("com enabled: false, não lê nada", async () => {
    const { result } = renderHook(() => useSalesGoals(NOVEMBRO, { enabled: false }), { wrapper: montar() });
    await esperar();
    expect(banco.tabelas).toEqual([]);
    expect(result.current.fetchStatus).toBe("idle");
    expect(result.current.data).toBeUndefined();
  });

  it("ao ligar, lê", async () => {
    const { result, rerender } = renderHook(({ ligado }) => useSalesGoals(NOVEMBRO, { enabled: ligado }), {
      wrapper: montar(),
      initialProps: { ligado: false },
    });
    await esperar();
    expect(banco.tabelas).toEqual([]);
    rerender({ ligado: true });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(banco.tabelas).toEqual(["sales_goals"]);
  });

  it("com staleTime, religar dentro da validade não relê; sem ele, relê (a tela de Metas)", async () => {
    const ler = async (opcoes: { staleTime?: number }) => {
      banco.tabelas = [];
      const { result, rerender } = renderHook(({ ligado }) => useSalesGoals(NOVEMBRO, { enabled: ligado, ...opcoes }), {
        wrapper: montar(),
        initialProps: { ligado: true },
      });
      await waitFor(() => expect(result.current.isSuccess).toBe(true));
      rerender({ ligado: false });
      await esperar();
      rerender({ ligado: true });
      await esperar();
      return banco.tabelas.length;
    };
    expect(await ler({ staleTime: 60_000 })).toBe(1);
    expect(await ler({})).toBe(2);
  });

  it("com staleTime, outra montagem dentro da validade não relê; sem ele, toda montagem relê (a tela de Metas)", async () => {
    const montarDuasVezes = async (opcoes: { staleTime?: number }) => {
      banco.tabelas = [];
      // Os padrões do App.tsx: quem relê ao montar é o próprio hook.
      const cliente = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnMount: false } } });
      const primeiro = renderHook(() => useSalesGoals(NOVEMBRO, opcoes), { wrapper: montar(cliente) });
      await waitFor(() => expect(primeiro.result.current.isSuccess).toBe(true));
      const segundo = renderHook(() => useSalesGoals(NOVEMBRO, opcoes), { wrapper: montar(cliente) });
      await waitFor(() => expect(segundo.result.current.isSuccess).toBe(true));
      await esperar();
      return banco.tabelas.length;
    };
    expect(await montarDuasVezes({ staleTime: 60_000 })).toBe(1);
    expect(await montarDuasVezes({})).toBe(2);
  });

  it("ligado, mas sem organização, continua sem ler", async () => {
    banco.orgId = null;
    renderHook(() => useSalesGoals(NOVEMBRO, { enabled: true }), { wrapper: montar() });
    await esperar();
    expect(banco.tabelas).toEqual([]);
  });
});
