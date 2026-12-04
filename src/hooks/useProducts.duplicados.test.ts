import { createElement, type ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buscarProdutosPorNome, useImportProducts, useProdutoComMesmoNome, useProdutosPorNome } from "./useProducts";

type Passo = [string, ...unknown[]];
interface Pedido {
  tabela: string;
  passos: Passo[];
}

const { banco } = vi.hoisted(() => ({
  banco: {
    pedidos: [] as Pedido[],
    /** Responde cada consulta; recebe o pedido montado até o `await`. */
    responder: (() => ({ data: [], error: null })) as (p: Pedido) => unknown,
  },
}));

vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => "org-1" }));
vi.mock("@/integrations/supabase/client", () => {
  const from = (tabela: string) => {
    const pedido: Pedido = { tabela, passos: [] };
    banco.pedidos.push(pedido);
    const elo: Record<string, unknown> = {};
    for (const metodo of ["select", "eq", "neq", "is", "or", "ilike", "order", "range", "limit", "insert", "maybeSingle"]) {
      elo[metodo] = (...args: unknown[]) => {
        pedido.passos.push([metodo, ...args]);
        return elo;
      };
    }
    elo.then = (ok: (v: unknown) => unknown, falha?: (e: unknown) => unknown) =>
      Promise.resolve(banco.responder(pedido)).then(ok, falha);
    return elo;
  };
  return { supabase: { from } };
});

const tem = (p: Pedido, metodo: string) => p.passos.some(([m]) => m === metodo);
const passo = (p: Pedido, metodo: string) => p.passos.find(([m]) => m === metodo);

/** O banco com estes produtos (id, nome); a leitura em páginas e a da linha inteira. */
function produtos(lista: Array<{ id: string; name: string }>, inserir?: (linhas: unknown[]) => unknown) {
  banco.responder = (p) => {
    if (tem(p, "insert")) {
      const linhas = passo(p, "insert")![1] as unknown[];
      return inserir ? inserir(linhas) : { data: linhas.map((_, i) => ({ id: `novo-${i}` })), error: null };
    }
    if (tem(p, "maybeSingle")) {
      const id = p.passos.find(([m, col]) => m === "eq" && col === "id")?.[2];
      const achado = lista.find((x) => x.id === id);
      return { data: achado ? { ...achado, price: 10, is_active: true } : null, error: null };
    }
    if (tem(p, "range")) {
      const [, de, ate] = passo(p, "range") as [string, number, number];
      return { data: lista.slice(de, ate + 1), error: null };
    }
    return { data: [], error: null };
  };
}

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return createElement(QueryClientProvider, { client }, children);
}

beforeEach(() => {
  banco.pedidos = [];
  produtos([]);
});

describe("buscarProdutosPorNome", () => {
  it("lê em páginas e deixa de fora o dado de demonstração", async () => {
    const muitos = Array.from({ length: 1001 }, (_, i) => ({ id: `p${String(i).padStart(4, "0")}`, name: `Item ${i}` }));
    produtos(muitos);
    const mapa = await buscarProdutosPorNome("org-1");
    expect(mapa.size).toBe(1001);
    expect(mapa.get("item 1000")?.id).toBe("p1000");
    expect(banco.pedidos).toHaveLength(2);
    for (const p of banco.pedidos) {
      expect(p.passos).toContainEqual(["eq", "org_id", "org-1"]);
      expect(p.passos).toContainEqual(["eq", "is_demo", false]);
      expect(p.passos).toContainEqual(["order", "id"]);
    }
  });

  it("chaveia pelo nome normalizado", async () => {
    produtos([{ id: "a", name: "  Plano  Pró " }]);
    const mapa = await buscarProdutosPorNome("org-1");
    expect(mapa.get("plano pro")).toEqual({ id: "a", name: "  Plano  Pró " });
  });
});

describe("useImportProducts", () => {
  it("pula o que já existe no banco e o repetido no lote, e conta as puladas", async () => {
    const inserir = vi.fn((linhas: unknown[]) => ({ data: linhas.map((_, i) => ({ id: `n${i}` })), error: null }));
    produtos([{ id: "a", name: "Plano Pro" }], inserir);
    const { result } = renderHook(() => useImportProducts(), { wrapper });

    let resposta: { inserted: number; puladas: number } | undefined;
    await act(async () => {
      resposta = await result.current.mutateAsync([
        { name: "plano pró" },
        { name: "Consultoria" },
        { name: "  CONSULTORIA " },
        { name: "Mentoria" },
      ]);
    });

    expect(resposta).toEqual({ inserted: 2, puladas: 2 });
    expect(inserir).toHaveBeenCalledTimes(1);
    const gravadas = inserir.mock.calls[0][0] as Array<{ name: string; org_id: string }>;
    expect(gravadas.map((l) => l.name)).toEqual(["Consultoria", "Mentoria"]);
    expect(gravadas.every((l) => l.org_id === "org-1")).toBe(true);
  });

  it("linha sem nome não entra nem conta como já existente", async () => {
    const inserir = vi.fn((linhas: unknown[]) => ({ data: linhas.map((_, i) => ({ id: `n${i}` })), error: null }));
    produtos([], inserir);
    const { result } = renderHook(() => useImportProducts(), { wrapper });

    let resposta: { inserted: number; puladas: number } | undefined;
    await act(async () => {
      resposta = await result.current.mutateAsync([{ name: "   " }, { name: "Mentoria" }]);
    });

    expect(resposta).toEqual({ inserted: 1, puladas: 0 });
    expect((inserir.mock.calls[0][0] as Array<{ name: string }>).map((l) => l.name)).toEqual(["Mentoria"]);
  });

  it("tudo repetido: não chama o insert", async () => {
    const inserir = vi.fn();
    produtos([{ id: "a", name: "Mentoria" }], inserir);
    const { result } = renderHook(() => useImportProducts(), { wrapper });

    let resposta: { inserted: number; puladas: number } | undefined;
    await act(async () => {
      resposta = await result.current.mutateAsync([{ name: "mentoria" }]);
    });

    expect(resposta).toEqual({ inserted: 0, puladas: 1 });
    expect(inserir).not.toHaveBeenCalled();
  });

  it("confere no banco sem contar o dado de demonstração", async () => {
    const { result } = renderHook(() => useImportProducts(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync([{ name: "Mentoria" }]);
    });
    const leitura = banco.pedidos.find((p) => tem(p, "range"))!;
    expect(leitura.passos).toContainEqual(["eq", "is_demo", false]);
  });
});

describe("useProdutoComMesmoNome", () => {
  it("acha pelo nome normalizado e devolve a linha inteira", async () => {
    produtos([{ id: "a", name: "Plano Pró" }]);
    const { result } = renderHook(() => useProdutoComMesmoNome(), { wrapper });

    let achado: unknown;
    await act(async () => {
      achado = await result.current.mutateAsync({ nome: "  plano   PRO " });
    });

    expect(achado).toEqual({ id: "a", name: "Plano Pró", price: 10, is_active: true });
    const linha = banco.pedidos.find((p) => tem(p, "maybeSingle"))!;
    expect(linha.passos).toContainEqual(["select", "*"]);
  });

  it("ignora o próprio produto (excluirId)", async () => {
    produtos([{ id: "a", name: "Plano Pro" }]);
    const { result } = renderHook(() => useProdutoComMesmoNome(), { wrapper });

    let achado: unknown = "não chamou";
    await act(async () => {
      achado = await result.current.mutateAsync({ nome: "plano pro", excluirId: "a" });
    });

    expect(achado).toBeNull();
  });

  it("nome que não existe devolve null", async () => {
    produtos([{ id: "a", name: "Plano Pro" }]);
    const { result } = renderHook(() => useProdutoComMesmoNome(), { wrapper });

    let achado: unknown = "não chamou";
    await act(async () => {
      achado = await result.current.mutateAsync({ nome: "Mentoria" });
    });

    expect(achado).toBeNull();
  });
});

describe("useProdutosPorNome", () => {
  it("só lê os nomes quando a janela pede (ativo)", async () => {
    produtos([{ id: "p1", name: "Plano Pro" }]);
    const { result, rerender } = renderHook(({ ativo }) => useProdutosPorNome(ativo), { wrapper, initialProps: { ativo: false } });
    expect(banco.pedidos).toHaveLength(0);

    rerender({ ativo: true });
    await waitFor(() => expect(result.current.data?.get("plano pro")).toEqual({ id: "p1", name: "Plano Pro" }));
    expect(banco.pedidos.length).toBeGreaterThan(0);
  });
});
