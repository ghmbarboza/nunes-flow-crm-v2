import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { chaveDaColuna, chaveDosTotais } from "@/components/deals/funil/useFunil";
import { ESPERA_DO_MOVIMENTO, chavesDosNegocios, useDeals, useMoveDealStage, type Deal } from "./useDeals";

type Chamada = [metodo: string, ...args: unknown[]];
const { banco } = vi.hoisted(() => ({
  banco: {
    consultas: [] as Chamada[][],
    canais: 0,
    tamanhos: [1000, 3] as number[],
    aoVivo: null as null | (() => void),
    falharAoMover: false,
    /** Segura a resposta do UPDATE até quem chama soltar. */
    segurarOMover: false,
    soltarOMover: [] as (() => void)[],
    /** O UPDATE do movimento não responde (só desiste pelo sinal). */
    pendurarAoMover: false,
  },
}));

vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => "org-1" }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => {
      const chamadas: Chamada[] = [];
      banco.consultas.push(chamadas);
      const construtor: Record<string, unknown> = {};
      for (const metodo of ["select", "eq", "order", "range", "update", "abortSignal"]) {
        construtor[metodo] = (...args: unknown[]) => {
          chamadas.push([metodo, ...args]);
          return construtor;
        };
      }
      construtor.then = (ok: (r: unknown) => unknown, falha?: (e: unknown) => unknown) =>
        Promise.resolve()
          .then(() => {
            if (chamadas.some((c) => c[0] === "update")) {
              const sinal = chamadas.find((c) => c[0] === "abortSignal")?.[1] as AbortSignal | undefined;
              if (banco.pendurarAoMover && sinal) {
                return new Promise((pronto) =>
                  sinal.addEventListener("abort", () => pronto({ data: null, error: { message: "AbortError" } })),
                );
              }
              const resposta = { data: null, error: banco.falharAoMover ? { message: "sem permissão" } : null };
              if (!banco.segurarOMover) return resposta;
              return new Promise((pronto) => banco.soltarOMover.push(() => pronto(resposta)));
            }
            const pagina = banco.consultas.filter((c) => c.some((x) => x[0] === "range")).indexOf(chamadas);
            const n = banco.tamanhos[pagina] ?? 0;
            return { data: Array.from({ length: n }, (_, i) => ({ id: `p${pagina}-${i}` })), error: null };
          })
          .then(ok, falha);
      return construtor;
    },
    channel: () => {
      const canal = {
        on: (_evento: string, _filtro: unknown, cb: () => void) => {
          banco.aoVivo = cb;
          return canal;
        },
        subscribe: () => {
          banco.canais += 1;
          return canal;
        },
      };
      return canal;
    },
    removeChannel: () => {
      banco.canais -= 1;
      return Promise.resolve();
    },
  },
}));

let cliente: QueryClient;
const embrulho = ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>;
const LISTA = ["deals", "org-1"];

beforeEach(() => {
  banco.consultas = [];
  banco.canais = 0;
  banco.tamanhos = [1000, 3];
  banco.aoVivo = null;
  banco.falharAoMover = false;
  banco.pendurarAoMover = false;
  banco.segurarOMover = false;
  banco.soltarOMover = [];
  // Como no app: nada fica velho sozinho (staleTime infinito, sem reler ao montar).
  cliente = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnMount: false } } });
});

describe("useDeals", () => {
  it("lê todos os negócios em páginas de 1.000 (a Lista não corta mais em 1.000)", async () => {
    const { result } = renderHook(() => useDeals(), { wrapper: embrulho });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toHaveLength(1003);
    expect(banco.consultas).toHaveLength(2);
    expect(banco.consultas[0]).toContainEqual(["range", 0, 999]);
    expect(banco.consultas[1]).toContainEqual(["range", 1000, 1999]);
    // Ordem estável: sem ela, uma página repetiria ou pularia negócios.
    expect(banco.consultas[0]).toContainEqual(["order", "created_at", { ascending: false }]);
    expect(banco.consultas[0]).toContainEqual(["order", "id", { ascending: false }]);
    // Cancelável: sair da tela para as páginas que faltam.
    expect(banco.consultas[0].some((c) => c[0] === "abortSignal" && c[1] instanceof AbortSignal)).toBe(true);
    expect(banco.canais).toBe(1);
  });

  it("inativo (o Kanban na tela): nem lê nem assina o tempo real", async () => {
    const { result } = renderHook(() => useDeals({ ativo: false }), { wrapper: embrulho });
    await act(async () => { await Promise.resolve(); });
    expect(banco.consultas).toHaveLength(0);
    expect(banco.canais).toBe(0);
    expect(result.current.data).toBeUndefined();
  });

  it("a mudança ao vivo lê de novo só a Lista, e não as colunas do quadro", async () => {
    const { result } = renderHook(() => useDeals(), { wrapper: embrulho });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    const invalidar = vi.spyOn(cliente, "invalidateQueries");
    act(() => { banco.aoVivo!(); });
    expect(invalidar.mock.calls.map(([f]) => f)).toEqual([{ queryKey: LISTA, exact: true }]);
  });

  it("do quadro para a Lista: lê de novo se algo mudou enquanto ela estava fora", async () => {
    cliente.setQueryData(LISTA, [{ id: "velho" }]);
    const { result, rerender } = renderHook(({ ativo }) => useDeals({ ativo }), {
      wrapper: embrulho,
      initialProps: { ativo: false },
    });
    // Com o quadro na tela, o tempo real dele só marca a Lista.
    await act(async () => {
      await cliente.invalidateQueries({ queryKey: LISTA, exact: true, refetchType: "none" });
    });
    expect(banco.consultas).toHaveLength(0);
    rerender({ ativo: true });
    await waitFor(() => expect(result.current.data).toHaveLength(1003));
    expect(banco.canais).toBe(1);
    // E da Lista de volta para o quadro: o canal da Lista sai.
    rerender({ ativo: false });
    expect(banco.canais).toBe(0);
  });

  it("o canal sai e a Lista fica marcada: ao voltar, lê de novo (o que mudou no meio não chegou)", async () => {
    const { result, rerender } = renderHook(({ ativo }) => useDeals({ ativo }), {
      wrapper: embrulho,
      initialProps: { ativo: true },
    });
    await waitFor(() => expect(result.current.data).toHaveLength(1003));
    expect(banco.consultas).toHaveLength(2);
    rerender({ ativo: false });
    expect(cliente.getQueryState(LISTA)?.isInvalidated).toBe(true);
    // Fora da tela, não lê.
    await act(async () => { await Promise.resolve(); });
    expect(banco.consultas).toHaveLength(2);
    rerender({ ativo: true });
    await waitFor(() => expect(banco.consultas.length).toBeGreaterThan(2));
  });

  it("a janela de tarefa fechada e aberta de novo lê os negócios de novo", async () => {
    const janela = renderHook(({ aberta }) => useDeals({ ativo: aberta }), {
      wrapper: embrulho,
      initialProps: { aberta: true },
    });
    await waitFor(() => expect(janela.result.current.data).toHaveLength(1003));
    janela.rerender({ aberta: false });
    janela.rerender({ aberta: true });
    await waitFor(() => expect(banco.consultas.length).toBeGreaterThan(2));
    // E a tela que sai também marca: a Lista aberta do zero depois lê de novo.
    janela.unmount();
    expect(cliente.getQueryState(LISTA)?.isInvalidated).toBe(true);
  });
});

describe("useDeals ao montar", () => {
  it("abrir a Lista do zero lê de novo se o quadro a marcou, e não lê se nada mudou", async () => {
    cliente.setQueryData(LISTA, [{ id: "velho" }]);
    const sem = renderHook(() => useDeals(), { wrapper: embrulho });
    await act(async () => { await Promise.resolve(); });
    expect(banco.consultas).toHaveLength(0);
    expect(sem.result.current.data).toEqual([{ id: "velho" }]);
    sem.unmount();
    // O tempo real do quadro marcou a Lista enquanto ela estava fora da tela.
    await act(async () => {
      await cliente.invalidateQueries({ queryKey: LISTA, exact: true, refetchType: "none" });
    });
    const com = renderHook(() => useDeals(), { wrapper: embrulho });
    await waitFor(() => expect(com.result.current.data).toHaveLength(1003));
  });
});

describe("useDeals: os canais da Lista", () => {
  it("a janela de tarefa que fecha com a Lista na tela não marca a Lista; o último canal que sai marca", async () => {
    const lista = renderHook(() => useDeals(), { wrapper: embrulho });
    await waitFor(() => expect(lista.result.current.isSuccess).toBe(true));
    const janela = renderHook(() => useDeals(), { wrapper: embrulho });
    expect(banco.canais).toBe(2);
    janela.unmount();
    // A Lista continua escutando: nada a marcar (marcar faria a janela reler tudo ao abrir de novo).
    expect(cliente.getQueryState(LISTA)?.isInvalidated).toBe(false);
    lista.unmount();
    expect(cliente.getQueryState(LISTA)?.isInvalidated).toBe(true);
  });
});

describe("useMoveDealStage", () => {
  it("o servidor que não responde: desiste em 15 s, e a fila segue para o movimento seguinte", async () => {
    vi.useFakeTimers();
    try {
      banco.pendurarAoMover = true;
      const { result } = renderHook(() => useMoveDealStage(), { wrapper: embrulho });
      let erro: unknown = null;
      let primeiro!: Promise<unknown>;
      act(() => {
        primeiro = result.current.mutateAsync({ id: "d1", stageId: "e2" }).catch((e) => { erro = e; });
      });
      await act(async () => { await vi.advanceTimersByTimeAsync(ESPERA_DO_MOVIMENTO); });
      await act(async () => { await primeiro; });
      expect((erro as Error)?.message).toBe("o servidor demorou para responder");
      banco.pendurarAoMover = false;
      let segundo!: Promise<unknown>;
      act(() => { segundo = result.current.mutateAsync({ id: "d1", stageId: "e3" }); });
      await act(async () => { await vi.advanceTimersByTimeAsync(0); await segundo; });
      expect(banco.consultas.filter((c) => c.some((x) => x[0] === "update"))).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("dois movimentos seguidos vão em fila: o segundo só sai depois de o primeiro responder", async () => {
    banco.segurarOMover = true;
    const movimentos = () => banco.consultas.filter((c) => c.some((x) => x[0] === "update"));
    const { result } = renderHook(() => useMoveDealStage(), { wrapper: embrulho });
    let primeiro!: Promise<void>;
    let segundo!: Promise<void>;
    act(() => {
      primeiro = result.current.mutateAsync({ id: "d1", stageId: "e2", deEtapa: "e1" });
      segundo = result.current.mutateAsync({ id: "d1", stageId: "e3", deEtapa: "e2" });
    });
    await waitFor(() => expect(movimentos()).toHaveLength(1));
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(movimentos()).toHaveLength(1);
    expect(movimentos()[0]).toContainEqual(["eq", "id", "d1"]);
    expect(movimentos()[0].find((x) => x[0] === "update")?.[1]).toMatchObject({ stage_id: "e2" });

    await act(async () => { banco.soltarOMover.shift()!(); await primeiro; });
    await waitFor(() => expect(movimentos()).toHaveLength(2));
    expect(movimentos()[1].find((x) => x[0] === "update")?.[1]).toMatchObject({ stage_id: "e3" });
    await act(async () => { banco.soltarOMover.shift()!(); await segundo; });
  });

  it("sem a lista lida, mover não cria uma lista vazia (a Lista abriria sem nenhum negócio)", async () => {
    const { result } = renderHook(() => useMoveDealStage(), { wrapper: embrulho });
    await act(async () => { await result.current.mutateAsync({ id: "d1", stageId: "e2" }); });
    expect(cliente.getQueryData(LISTA)).toBeUndefined();
  });

  it("com a lista lida, o cartão muda de etapa na hora", async () => {
    cliente.setQueryData<Deal[]>(LISTA, [{ id: "d1", stage_id: "e1", probability: 10 } as Deal]);
    const { result } = renderHook(() => useMoveDealStage(), { wrapper: embrulho });
    await act(async () => { await result.current.mutateAsync({ id: "d1", stageId: "e2", probability: 60 }); });
    // Sem ninguém na tela lendo a lista, a invalidação do fim não lê de novo: fica o que a mudança gravou.
    expect(cliente.getQueryData<Deal[]>(LISTA)?.[0]).toMatchObject({ stage_id: "e2", probability: 60 });
  });

  it("o servidor recusou: a lista volta ao que era", async () => {
    banco.falharAoMover = true;
    cliente.setQueryData<Deal[]>(LISTA, [{ id: "d1", stage_id: "e1", probability: 10 } as Deal]);
    const { result } = renderHook(() => useMoveDealStage(), { wrapper: embrulho });
    await act(async () => {
      await expect(result.current.mutateAsync({ id: "d1", stageId: "e2", probability: 60 })).rejects.toBeTruthy();
    });
    expect(cliente.getQueryData<Deal[]>(LISTA)?.[0]).toMatchObject({ stage_id: "e1", probability: 10 });
  });

  it("não cancela a leitura de uma coluna (a página seguinte de quem está rolando)", async () => {
    let terminar: (v: string) => void = () => {};
    const leitura = cliente.fetchQuery({
      queryKey: chaveDaColuna("org-1", "e1", null),
      queryFn: () => new Promise<string>((r) => { terminar = r; }),
    });
    const { result } = renderHook(() => useMoveDealStage(), { wrapper: embrulho });
    await act(async () => { await result.current.mutateAsync({ id: "d1", stageId: "e2", deEtapa: "e1" }); });
    terminar("página 2");
    await expect(leitura).resolves.toBe("página 2");
  });

  it("no fim, lê de novo só a Lista, o detalhe, a coluna de onde saiu, a de destino e os totais", async () => {
    const invalidar = vi.spyOn(cliente, "invalidateQueries");
    const { result } = renderHook(() => useMoveDealStage(), { wrapper: embrulho });
    await act(async () => { await result.current.mutateAsync({ id: "d1", stageId: "e2", deEtapa: "e1" }); });
    expect(invalidar.mock.calls.map(([f]) => f)).toEqual([
      { queryKey: LISTA, exact: true },
      { queryKey: ["deal", "d1"] },
      { queryKey: ["deals", "org-1", "coluna", "e1"] },
      { queryKey: ["deals", "org-1", "coluna", "e2"] },
      { queryKey: ["deals", "org-1", "totais"] },
    ]);
    // As chaves que o quadro usa ficam debaixo desses prefixos.
    expect(chaveDaColuna("org-1", "e1", "u1").slice(0, 4)).toEqual(chavesDosNegocios.colunasDaEtapa("org-1", "e1"));
    expect(chaveDosTotais("org-1", ["e1", "e2"], null).slice(0, 3)).toEqual(chavesDosNegocios.totais("org-1"));
  });

  it("sem saber a etapa de onde saiu (fora do quadro), marca todas as colunas", async () => {
    const invalidar = vi.spyOn(cliente, "invalidateQueries");
    const { result } = renderHook(() => useMoveDealStage(), { wrapper: embrulho });
    await act(async () => { await result.current.mutateAsync({ id: "d1", stageId: "e2" }); });
    expect(invalidar.mock.calls.map(([f]) => f)).toContainEqual({ queryKey: ["deals", "org-1", "coluna"] });
  });
});
