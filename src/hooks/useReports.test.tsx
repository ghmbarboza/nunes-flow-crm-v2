import type { ReactNode } from "react";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useReports, type ReportFilters } from "./useReports";

type Passo = [string, ...unknown[]];
type Pedido = { tabela: string; passos: Passo[] };

const { banco, sessao, lib } = vi.hoisted(() => ({
  sessao: { orgId: "org-1" as string | null },
  banco: {
    /** As linhas de cada leitura: "deals" (criados), "ganhos", "contacts", "conversations". */
    listas: {} as Record<string, unknown[]>,
    /** Erro por leitura. */
    erros: {} as Record<string, string>,
    /** Segura a resposta de uma leitura até o teste liberar. */
    segurar: null as null | Promise<void>,
    pedidos: [] as Pedido[],
  },
  lib: { agoras: [] as Date[], hoje: "2026-11-10" },
}));

vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => sessao.orgId }));

// Duplo da lib: simples e previsível. `montarPainel` devolve o que recebeu.
vi.mock("@/lib/painel", () => ({
  diaDeBrasilia: () => lib.hoje,
  inicioDoDia: (dia: string) => `inicio(${dia})`,
  fimDoDia: (dia: string) => `fim(${dia})`,
  janelaDoPeriodo: (dias: number | null, agora: Date) => {
    lib.agoras.push(agora);
    return { dias, de: dias ? "2026-10-12" : null, ate: "2026-11-10", anteriorDe: dias ? "2026-09-12" : null, anteriorAte: dias ? "2026-10-11" : null, agora };
  },
  montarPainel: (linhas: unknown, dias: number | null, agora: Date) => {
    lib.agoras.push(agora);
    return { linhas, dias, agora };
  },
}));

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
      if (banco.segurar) await banco.segurar;
      const colunas = String(pedido.passos.find((p) => p[0] === "select")?.[1] ?? "");
      const chave = tabela === "deals" && !colunas.includes("stage:") ? "ganhos" : tabela;
      if (banco.erros[chave]) return { data: null, error: { message: banco.erros[chave] } };
      const faixa = pedido.passos.find((p) => p[0] === "range") as [string, number, number];
      const lista = banco.listas[chave] ?? [];
      return { data: lista.slice(faixa[1], faixa[2] + 1), error: null };
    };
    elo.then = (ok: (v: unknown) => unknown, falha?: (e: unknown) => unknown) => responder().then(ok, falha);
    return elo;
  };
  return { supabase: { from } };
});

const FILTRO: ReportFilters = { from: "2026-10-12", to: "2026-11-10", dias: 30 };

function linhas(n: number) {
  return Array.from({ length: n }, (_, i) => ({ id: `l${i}` }));
}
/** As leituras de uma tabela (e, em deals, só as de criados ou só as de ganhos). */
function leituras(tabela: string, quais?: "criados" | "ganhos") {
  return banco.pedidos.filter((p) => {
    if (p.tabela !== tabela) return false;
    if (!quais) return true;
    const ganhos = !String(p.passos.find((x) => x[0] === "select")?.[1]).includes("stage:");
    return quais === "ganhos" ? ganhos : !ganhos;
  });
}
const passo = (p: Pedido, metodo: string) => p.passos.filter((x) => x[0] === metodo);
const temPasso = (p: Pedido, ...args: unknown[]) =>
  p.passos.some((x) => x.length === args.length && x.every((v, i) => v === args[i]));
const faixas = (ps: Pedido[]) => ps.map((p) => passo(p, "range")[0].slice(1));

function montar(opcoes?: { app?: boolean }) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: opcoes?.app
        ? { retry: false, staleTime: Infinity, refetchOnMount: false, refetchOnWindowFocus: false }
        : { retry: false },
    },
  });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  return { queryClient, wrapper };
}

// O dado do hook é o que o duplo de `montarPainel` devolve.
type Duplo = { linhas: { negocios: unknown[]; ganhos: unknown[]; contatos: unknown[]; conversas: unknown[] }; dias: number | null; agora: Date };
const dado = (r: { current: { data: unknown } }) => r.current.data as Duplo;

beforeEach(() => {
  sessao.orgId = "org-1";
  banco.listas = {};
  banco.erros = {};
  banco.segurar = null;
  banco.pedidos = [];
  lib.agoras = [];
  lib.hoje = "2026-11-10";
});

describe("useReports: leitura em páginas", () => {
  it("lê 2.500 contatos em 3 páginas e entrega os 2.500", async () => {
    banco.listas.contacts = linhas(2500);
    const { wrapper } = montar();
    const { result } = renderHook(() => useReports(FILTRO), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(faixas(leituras("contacts"))).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
    expect(dado(result).linhas.contatos).toHaveLength(2500);
  });

  it("com exatamente 1.000 linhas faz uma segunda chamada, que volta vazia, e para", async () => {
    banco.listas.contacts = linhas(1000);
    const { wrapper } = montar();
    const { result } = renderHook(() => useReports(FILTRO), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(faixas(leituras("contacts"))).toEqual([[0, 999], [1000, 1999]]);
    expect(dado(result).linhas.contatos).toHaveLength(1000);
  });
});

describe("useReports: o que cada leitura pede", () => {
  it("ganhos: status won e closed_at entre os limites; criados: created_at", async () => {
    const { wrapper } = montar();
    const { result } = renderHook(() => useReports(FILTRO), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    const [ganhos] = leituras("deals", "ganhos");
    expect(temPasso(ganhos, "eq", "status", "won")).toBe(true);
    expect(temPasso(ganhos, "gte", "closed_at", "inicio(2026-09-12)")).toBe(true);
    expect(temPasso(ganhos, "lte", "closed_at", "fim(2026-11-10)")).toBe(true);
    expect(passo(ganhos, "gte").some((p) => p[1] === "created_at")).toBe(false);
    const [criados] = leituras("deals", "criados");
    expect(temPasso(criados, "gte", "created_at", "inicio(2026-09-12)")).toBe(true);
    expect(temPasso(criados, "lte", "created_at", "fim(2026-11-10)")).toBe(true);
    expect(passo(criados, "eq").some((p) => p[1] === "status")).toBe(false);
    expect(leituras("deals")).toHaveLength(2);
  });

  it("contatos: só os que não foram mesclados", async () => {
    const { wrapper } = montar();
    const { result } = renderHook(() => useReports(FILTRO), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(temPasso(leituras("contacts")[0], "is", "merged_into_id", null)).toBe(true);
    expect(temPasso(leituras("contacts")[0], "gte", "created_at", "inicio(2026-09-12)")).toBe(true);
  });

  it("ownerId entra nas duas leituras de deals e em nenhuma outra; channel só nas conversas", async () => {
    const { wrapper } = montar();
    const { result } = renderHook(() => useReports({ ...FILTRO, ownerId: "u1", channel: "whatsapp" }), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    for (const p of leituras("deals")) expect(temPasso(p, "eq", "owner_id", "u1")).toBe(true);
    for (const t of ["contacts", "conversations"]) {
      for (const p of leituras(t)) expect(passo(p, "eq").some((x) => x[1] === "owner_id")).toBe(false);
    }
    expect(temPasso(leituras("conversations")[0], "eq", "channel", "whatsapp")).toBe(true);
    for (const t of ["deals", "contacts"]) {
      for (const p of leituras(t)) expect(passo(p, "eq").some((x) => x[1] === "channel")).toBe(false);
    }
  });

  it("sem ownerId e sem channel, nenhum dos dois filtros sai", async () => {
    const { wrapper } = montar();
    const { result } = renderHook(() => useReports({ ...FILTRO, ownerId: null, channel: null }), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    for (const p of banco.pedidos) {
      expect(passo(p, "eq").some((x) => x[1] === "owner_id" || x[1] === "channel")).toBe(false);
    }
  });

  it("toda leitura leva org_id e order por id", async () => {
    const { wrapper } = montar();
    const { result } = renderHook(() => useReports(FILTRO), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(banco.pedidos).toHaveLength(4);
    for (const p of banco.pedidos) {
      expect(temPasso(p, "eq", "org_id", "org-1")).toBe(true);
      expect(temPasso(p, "order", "id")).toBe(true);
    }
  });

  it("com dias = 30 o limite de baixo é o começo da janela anterior", async () => {
    const { wrapper } = montar();
    const { result } = renderHook(() => useReports(FILTRO), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    for (const p of banco.pedidos) {
      const campo = p.tabela === "deals" && !String(passo(p, "select")[0][1]).includes("stage:") ? "closed_at" : "created_at";
      expect(temPasso(p, "gte", campo, "inicio(2026-09-12)")).toBe(true);
    }
  });

  it("com dias = null o limite de baixo é o começo dos tempos", async () => {
    const { wrapper } = montar();
    const { result } = renderHook(() => useReports({ ...FILTRO, dias: null }), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    for (const p of banco.pedidos) {
      const gte = passo(p, "gte")[0];
      expect(gte[2]).toBe(new Date(0).toISOString());
      expect(temPasso(p, "lte", gte[1], "fim(2026-11-10)")).toBe(true);
    }
    expect(dado(result).dias).toBeNull();
  });
});

describe("useReports: erro, organização e o agora", () => {
  it("erro numa das leituras vira erro da query", async () => {
    banco.erros.conversations = "falhou a leitura";
    const { wrapper } = montar();
    const { result } = renderHook(() => useReports(FILTRO), { wrapper });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect((result.current.error as Error).message).toBe("falhou a leitura");
  });

  it("sem organização, nenhuma leitura sai", async () => {
    sessao.orgId = null;
    const { wrapper } = montar();
    const { result } = renderHook(() => useReports(FILTRO), { wrapper });
    await new Promise((r) => setTimeout(r, 30));
    expect(banco.pedidos).toHaveLength(0);
    expect(result.current.fetchStatus).toBe("idle");
  });

  it("o mesmo agora chega a janelaDoPeriodo e a montarPainel", async () => {
    const { wrapper } = montar();
    const { result } = renderHook(() => useReports(FILTRO), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(lib.agoras).toHaveLength(2);
    expect(lib.agoras[0]).toBe(lib.agoras[1]);
    expect(dado(result).agora).toBe(lib.agoras[0]);
  });
});

describe("useReports: filtro e visita", () => {
  it("trocar dias mantém o dado anterior como placeholder até o novo chegar", async () => {
    const { wrapper } = montar();
    const { result, rerender } = renderHook(({ f }) => useReports(f), { wrapper, initialProps: { f: FILTRO } });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(dado(result).dias).toBe(30);
    let liberar!: () => void;
    banco.segurar = new Promise<void>((r) => { liberar = r; });
    rerender({ f: { ...FILTRO, dias: 7 } });
    await waitFor(() => expect(result.current.isFetching).toBe(true));
    expect(result.current.isPlaceholderData).toBe(true);
    expect(dado(result).dias).toBe(30);
    liberar();
    await waitFor(() => expect(result.current.isPlaceholderData).toBe(false));
    expect(dado(result).dias).toBe(7);
  });

  it("virou o dia com a tela aberta: a próxima renderização lê as 4 listas de novo", async () => {
    const { wrapper, queryClient } = montar({ app: true });
    const { result, rerender } = renderHook(() => useReports(FILTRO), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    rerender();
    expect(banco.pedidos).toHaveLength(4);
    lib.hoje = "2026-11-11";
    rerender();
    await waitFor(() => expect(banco.pedidos).toHaveLength(8));
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
  });

  it("com o QueryClient do app, montar de novo com o mesmo filtro lê de novo", async () => {
    const { wrapper } = montar({ app: true });
    const primeira = renderHook(() => useReports(FILTRO), { wrapper });
    await waitFor(() => expect(primeira.result.current.isSuccess).toBe(true));
    expect(banco.pedidos).toHaveLength(4);
    primeira.unmount();
    const segunda = renderHook(() => useReports(FILTRO), { wrapper });
    await waitFor(() => expect(banco.pedidos).toHaveLength(8));
    await waitFor(() => expect(segunda.result.current.isFetching).toBe(false));
  });
});
