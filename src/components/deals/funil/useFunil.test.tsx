import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider, type InfiniteData } from "@tanstack/react-query";
import { useRef, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Deal } from "@/hooks/useDeals";
import { POR_PAGINA, somarTotais, type Cursor, type MudancaAoVivo } from "./quadro";
import {
  ALTURA_MINIMA_DO_QUADRO, ALTURA_MINIMA_NO_CELULAR, ESPERA_DO_AO_VIVO, RESERVA_NO_CELULAR, RESERVA_NO_COMPUTADOR, chaveDaColuna, chaveDosTotais,
  useAlturaDoQuadro, useColunaDoFunil, useFunilAoVivo, useTotaisDoFunil,
} from "./useFunil";

type Chamada = [metodo: string, ...args: unknown[]];
type Consulta = { tabela: string; chamadas: Chamada[] };

const { banco } = vi.hoisted(() => ({
  banco: {
    consultas: [] as Consulta[],
    responder: (() => ({ data: [], error: null })) as (c: Consulta) => { data: unknown; error: unknown },
    aoVivo: null as null | ((payload: unknown) => void),
    situacao: null as null | ((status: string) => void),
    canais: 0,
  },
}));

vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => "org-1" }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (tabela: string) => {
      const consulta: Consulta = { tabela, chamadas: [] };
      banco.consultas.push(consulta);
      const construtor: Record<string, unknown> = {};
      for (const metodo of ["select", "eq", "in", "or", "order", "limit", "range", "abortSignal"]) {
        construtor[metodo] = (...args: unknown[]) => {
          consulta.chamadas.push([metodo, ...args]);
          return construtor;
        };
      }
      construtor.then = (ok: (r: unknown) => unknown, falha?: (e: unknown) => unknown) =>
        Promise.resolve().then(() => banco.responder(consulta)).then(ok, falha);
      return construtor;
    },
    channel: () => {
      const canal = {
        on: (_evento: string, _filtro: unknown, cb: (payload: unknown) => void) => {
          banco.aoVivo = cb;
          return canal;
        },
        subscribe: (cb?: (status: string) => void) => {
          banco.situacao = cb ?? null;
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

const negocio = (n: number, etapa = "e1"): Deal =>
  ({ id: `d${String(n).padStart(3, "0")}`, title: `N${n}`, stage_id: etapa, status: "open", value: 10, created_at: `2026-11-20T10:${String(59 - (n % 60)).padStart(2, "0")}:00+00:00` }) as Deal;

let cliente: QueryClient;
const embrulho = ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>;
const chamou = (c: Consulta, metodo: string, ...args: unknown[]) =>
  c.chamadas.some((x) => x[0] === metodo && JSON.stringify(x.slice(1)) === JSON.stringify(args));

beforeEach(() => {
  banco.consultas = [];
  banco.responder = () => ({ data: [], error: null });
  banco.aoVivo = null;
  banco.situacao = null;
  banco.canais = 0;
  // Como no app: nada fica velho sozinho (staleTime infinito, sem reler ao montar). A nova
  // tentativa das consultas do quadro sai na hora, sem a espera do padrão.
  cliente = new QueryClient({
    defaultOptions: { queries: { retry: false, retryDelay: 0, staleTime: Infinity, refetchOnMount: false } },
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
const temSinal = (c: Consulta) => c.chamadas.some((x) => x[0] === "abortSignal" && x[1] instanceof AbortSignal);

describe("useColunaDoFunil", () => {
  it("a primeira página: os em aberto da etapa, da org, o mais novo em cima, 20 por vez", async () => {
    banco.responder = () => ({ data: Array.from({ length: POR_PAGINA }, (_, i) => negocio(i)), error: null });
    const { result } = renderHook(() => useColunaDoFunil("e1", null), { wrapper: embrulho });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    const [c] = banco.consultas;
    expect(c.tabela).toBe("deals");
    expect(chamou(c, "eq", "org_id", "org-1")).toBe(true);
    expect(chamou(c, "eq", "stage_id", "e1")).toBe(true);
    expect(chamou(c, "eq", "status", "open")).toBe(true);
    expect(c.chamadas.some((x) => x[0] === "eq" && x[1] === "owner_id")).toBe(false);
    expect(chamou(c, "order", "created_at", { ascending: false })).toBe(true);
    expect(chamou(c, "order", "id", { ascending: false })).toBe(true);
    expect(chamou(c, "limit", POR_PAGINA)).toBe(true);
    expect(c.chamadas.some((x) => x[0] === "or")).toBe(false);
    // Cancelável: sair da tela no meio da leitura para a chamada.
    expect(temSinal(c)).toBe(true);
    expect(result.current.hasNextPage).toBe(true);
  });

  it("a página seguinte começa depois do último da anterior (pelo cursor), e a incompleta encerra", async () => {
    const primeira = Array.from({ length: POR_PAGINA }, (_, i) => negocio(i));
    banco.responder = (c) => ({ data: c.chamadas.some((x) => x[0] === "or") ? [negocio(50)] : primeira, error: null });
    const { result } = renderHook(() => useColunaDoFunil("e1", null), { wrapper: embrulho });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    // Lidos antes da mudança: a consulta só avisa das propriedades que alguém já leu (como a tela faz).
    expect(result.current.data?.pages).toHaveLength(1);
    expect(result.current.hasNextPage).toBe(true);
    await act(async () => { await result.current.fetchNextPage(); });
    await waitFor(() => expect(result.current.data?.pages).toHaveLength(2));
    const segunda = banco.consultas[1];
    const ultimo = primeira[POR_PAGINA - 1];
    expect(chamou(segunda, "or", `created_at.lt."${ultimo.created_at}",and(created_at.eq."${ultimo.created_at}",id.lt.${ultimo.id})`)).toBe(true);
    expect(result.current.hasNextPage).toBe(false);
  });

  it("com o filtro de responsável, só os dele; a chave separa as colunas por responsável", async () => {
    const { result } = renderHook(() => useColunaDoFunil("e1", "u2"), { wrapper: embrulho });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(chamou(banco.consultas[0], "eq", "owner_id", "u2")).toBe(true);
    expect(chaveDaColuna("org-1", "e1", "u2")).toEqual(["deals", "org-1", "coluna", "e1", "u2"]);
    expect(chaveDaColuna("org-1", "e1", null)).toEqual(["deals", "org-1", "coluna", "e1", "todos"]);
  });

  it("lê de novo ao montar, mesmo com a coluna no cache (o tempo real não escuta fora da tela)", async () => {
    const primeira = renderHook(() => useColunaDoFunil("e1", null), { wrapper: embrulho });
    await waitFor(() => expect(primeira.result.current.isSuccess).toBe(true));
    primeira.unmount();
    const segunda = renderHook(() => useColunaDoFunil("e1", null), { wrapper: embrulho });
    await waitFor(() => expect(banco.consultas).toHaveLength(2));
    expect(segunda.result.current.isSuccess).toBe(true);
  });

  it("ao sair, a coluna guarda só a primeira página (ao voltar, lê uma página, não todas as que rolou)", async () => {
    banco.responder = (c) => ({
      data: Array.from({ length: POR_PAGINA }, (_, i) => negocio(c.chamadas.some((x) => x[0] === "or") ? 30 + i : i)),
      error: null,
    });
    const { result, unmount } = renderHook(() => useColunaDoFunil("e1", null), { wrapper: embrulho });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.pages).toHaveLength(1);
    await act(async () => { await result.current.fetchNextPage(); });
    await waitFor(() => expect(result.current.data?.pages).toHaveLength(2));
    unmount();
    const guardado = cliente.getQueryData<InfiniteData<Deal[], Cursor>>(chaveDaColuna("org-1", "e1", null));
    expect(guardado?.pages).toHaveLength(1);
    expect(guardado?.pageParams).toEqual([null]);
    expect(guardado?.pages[0][0].id).toBe(negocio(0).id);

    // Ao voltar, uma leitura só (a primeira página), e não duas.
    const antes = banco.consultas.length;
    const volta = renderHook(() => useColunaDoFunil("e1", null), { wrapper: embrulho });
    await waitFor(() => expect(banco.consultas.length).toBe(antes + 1));
    await waitFor(() => expect(volta.result.current.isFetching).toBe(false));
    expect(banco.consultas.length).toBe(antes + 1);
  });

  it("sair no meio da leitura da página seguinte também deixa só a primeira, sem erro", async () => {
    let lidas = 0;
    banco.responder = () => {
      lidas += 1;
      const pagina = { data: Array.from({ length: POR_PAGINA }, (_, i) => negocio(lidas * 20 + i)), error: null };
      // A terceira leitura não chega antes de a pessoa sair da tela.
      if (lidas === 3) return new Promise(() => {}) as unknown as { data: unknown; error: unknown };
      return pagina;
    };
    const { result, unmount } = renderHook(() => useColunaDoFunil("e1", null), { wrapper: embrulho });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.pages).toHaveLength(1);
    expect(result.current.hasNextPage).toBe(true);
    await act(async () => { await result.current.fetchNextPage(); });
    await waitFor(() => expect(result.current.data?.pages).toHaveLength(2));
    act(() => { void result.current.fetchNextPage(); });
    await waitFor(() => expect(lidas).toBe(3));
    unmount();
    const chave = chaveDaColuna("org-1", "e1", null);
    expect(cliente.getQueryData<InfiniteData<Deal[], Cursor>>(chave)?.pages).toHaveLength(1);
    // E sem erro: aparar antes de cancelar deixaria a coluna com o erro do cancelamento ao voltar.
    expect(cliente.getQueryState(chave)?.status).toBe("success");
  });

  it("trocar o responsável no meio do 'Carregando mais' e voltar: a coluna não fica em erro e lê de novo", async () => {
    let lidas = 0;
    let segurar = true;
    banco.responder = (c) => {
      lidas += 1;
      const pagina = { data: Array.from({ length: POR_PAGINA }, (_, i) => negocio(lidas * 20 + i)), error: null };
      // A terceira leitura (a segunda página seguinte) não chega antes da troca.
      if (segurar && lidas === 3 && c.chamadas.some((x) => x[0] === "or")) {
        return new Promise(() => {}) as unknown as { data: unknown; error: unknown };
      }
      return pagina;
    };
    const { result, rerender } = renderHook(({ dono }) => useColunaDoFunil("e1", dono), {
      wrapper: embrulho,
      initialProps: { dono: null as string | null },
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.pages).toHaveLength(1);
    expect(result.current.hasNextPage).toBe(true);
    await act(async () => { await result.current.fetchNextPage(); });
    await waitFor(() => expect(result.current.data?.pages).toHaveLength(2));
    act(() => { void result.current.fetchNextPage(); });
    await waitFor(() => expect(lidas).toBe(3));
    const chave = chaveDaColuna("org-1", "e1", null);
    expect(cliente.getQueryState(chave)?.fetchStatus).toBe("fetching");

    segurar = false;
    rerender({ dono: "u2" });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    // A chave velha: só a primeira página, sem erro, e marcada para ler de novo.
    expect(cliente.getQueryState(chave)?.status).toBe("success");
    expect(cliente.getQueryState(chave)?.isInvalidated).toBe(true);
    expect(cliente.getQueryData<InfiniteData<Deal[], Cursor>>(chave)?.pages).toHaveLength(1);

    const antes = banco.consultas.length;
    rerender({ dono: null });
    await waitFor(() => expect(banco.consultas.length).toBe(antes + 1));
    await waitFor(() => expect(result.current.isFetching).toBe(false));
    expect(result.current.isError).toBe(false);
    expect(result.current.isFetchNextPageError).toBe(false);
    expect(result.current.data?.pages).toHaveLength(1);
  });

  it("trocar o responsável com a coluna marcada (e uma página só): a marca fica, e ela lê de novo ao voltar", async () => {
    const { result, rerender } = renderHook(({ dono }) => useColunaDoFunil("e1", dono), {
      wrapper: embrulho,
      initialProps: { dono: null as string | null },
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    const chave = chaveDaColuna("org-1", "e1", null);
    // Uma mudança marcou a coluna sem ler agora (como o tempo real faz com o que não está à vista).
    await act(async () => { await cliente.invalidateQueries({ queryKey: chave, exact: true, refetchType: "none" }); });
    rerender({ dono: "u2" });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(cliente.getQueryState(chave)?.isInvalidated).toBe(true);
    const antes = banco.consultas.length;
    rerender({ dono: null });
    await waitFor(() => expect(banco.consultas.length).toBe(antes + 1));
  });

  it("erro do banco vira erro da coluna, depois de uma tentativa a mais só", async () => {
    banco.responder = () => ({ data: null, error: { message: "sem permissão" } });
    const { result } = renderHook(() => useColunaDoFunil("e1", null), { wrapper: embrulho });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(banco.consultas).toHaveLength(2);
  });
});

describe("useTotaisDoFunil", () => {
  it("a leitura leve dos em aberto das etapas, em páginas de 1.000, somada por etapa", async () => {
    const pagina1 = Array.from({ length: 1000 }, (_, i) => ({ id: `a${i}`, stage_id: i % 2 ? "e1" : "e2", value: 1 }));
    const pagina2 = [{ id: "b1", stage_id: "e1", value: 5 }];
    banco.responder = (c) => {
      const range = c.chamadas.find((x) => x[0] === "range");
      return { data: range?.[1] === 0 ? pagina1 : pagina2, error: null };
    };
    const { result } = renderHook(() => useTotaisDoFunil(["e1", "e2"], "u1"), { wrapper: embrulho });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(banco.consultas).toHaveLength(2);
    const [c] = banco.consultas;
    expect(chamou(c, "select", "id, stage_id, value")).toBe(true);
    expect(chamou(c, "eq", "status", "open")).toBe(true);
    expect(chamou(c, "in", "stage_id", ["e1", "e2"])).toBe(true);
    expect(chamou(c, "eq", "owner_id", "u1")).toBe(true);
    expect(chamou(c, "order", "id")).toBe(true);
    expect(chamou(banco.consultas[1], "range", 1000, 1999)).toBe(true);
    expect(temSinal(c)).toBe(true);
    expect(result.current.data?.quantos).toBe(1001);
    expect(result.current.data?.porEtapa.get("e1")).toEqual({ quantos: 501, total: 505 });
    expect(chaveDosTotais("org-1", ["e1", "e2"], null)).toEqual(["deals", "org-1", "totais", "e1,e2", "todos"]);
  });

  it("lê de novo ao montar, mesmo com os totais no cache (como as colunas)", async () => {
    const primeira = renderHook(() => useTotaisDoFunil(["e1"], null), { wrapper: embrulho });
    await waitFor(() => expect(primeira.result.current.isSuccess).toBe(true));
    primeira.unmount();
    renderHook(() => useTotaisDoFunil(["e1"], null), { wrapper: embrulho });
    await waitFor(() => expect(banco.consultas).toHaveLength(2));
  });

  it("erro do banco: uma tentativa a mais só, e o erro chega", async () => {
    banco.responder = () => ({ data: null, error: { message: "fora do ar" } });
    const { result } = renderHook(() => useTotaisDoFunil(["e1"], null), { wrapper: embrulho });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(banco.consultas).toHaveLength(2);
  });

  it("sem etapas, não lê", async () => {
    renderHook(() => useTotaisDoFunil([], null), { wrapper: embrulho });
    await act(async () => { await Promise.resolve(); });
    expect(banco.consultas).toHaveLength(0);
  });
});

describe("useFunilAoVivo", () => {
  const chavesInvalidadas = (espiao: ReturnType<typeof vi.spyOn>) =>
    espiao.mock.calls.map(([f]) => f as { queryKey: unknown[]; exact?: boolean; refetchType?: string });
  const colunasLidas = (espiao: ReturnType<typeof vi.spyOn>) =>
    chavesInvalidadas(espiao).map((f) => f.queryKey).filter((k) => k[2] === "coluna");
  const leuOsTotais = (espiao: ReturnType<typeof vi.spyOn>) =>
    chavesInvalidadas(espiao).some((f) => JSON.stringify(f.queryKey) === JSON.stringify(["deals", "org-1", "totais"]));
  const linha = (campos: Partial<Deal>): Partial<Deal> =>
    ({ id: "d1", stage_id: "e1", status: "open", value: 10, owner_id: "u1", title: "A", ...campos });
  // Como o banco manda: com RLS, a linha de antes chega só com o id (mesmo com REPLICA IDENTITY FULL).
  const aoVivo = (tipo: "INSERT" | "UPDATE" | "DELETE", depois: Partial<Deal>) =>
    act(() => banco.aoVivo!({ eventType: tipo, old: tipo === "INSERT" ? {} : { id: depois.id }, new: tipo === "DELETE" ? {} : depois }));
  /** O quadro como a tela deixa o cache: as colunas lidas e os totais. */
  const quadroLido = (colunas: Record<string, Deal[]>, responsavel: string | null = null) => {
    for (const [etapaId, cartoes] of Object.entries(colunas)) {
      cliente.setQueryData<InfiniteData<Deal[], Cursor>>(chaveDaColuna("org-1", etapaId, responsavel), { pages: [cartoes], pageParams: [null] });
    }
    const linhas = Object.values(colunas).flat().map((d) => ({ id: d.id, stage_id: d.stage_id, value: d.value }));
    cliente.setQueryData(chaveDosTotais("org-1", ["e1", "e2", "e3"], responsavel), somarTotais(linhas));
  };

  it("junta as mudanças por um instante e lê cada coluna tocada uma vez, e os totais; avisa o quadro na hora", () => {
    vi.useFakeTimers();
    const aoMudar = vi.fn();
    const invalidar = vi.spyOn(cliente, "invalidateQueries");
    const { unmount } = renderHook(() => useFunilAoVivo(["e1", "e2", "e3"], aoMudar), { wrapper: embrulho });
    expect(banco.canais).toBe(1);
    quadroLido({ e1: [{ ...negocio(1, "e1"), id: "d1" }], e2: [{ ...negocio(2, "e2"), id: "d2" }] });
    aoVivo("UPDATE", linha({ stage_id: "e2" }));
    aoVivo("UPDATE", linha({ id: "d2", stage_id: "e3" }));
    // Na hora: o quadro é avisado, e a Lista só fica marcada (não está na tela).
    expect(aoMudar).toHaveBeenCalledTimes(2);
    expect(aoMudar.mock.calls[0][0]).toEqual<MudancaAoVivo>({ tipo: "UPDATE", antes: { id: "d1" }, depois: linha({ stage_id: "e2" }) });
    expect(chavesInvalidadas(invalidar)).toEqual([
      { queryKey: ["deals", "org-1"], exact: true, refetchType: "none" },
      { queryKey: ["deals", "org-1"], exact: true, refetchType: "none" },
    ]);
    invalidar.mockClear();
    act(() => { vi.advanceTimersByTime(ESPERA_DO_AO_VIVO); });
    // A etapa de antes (e1, e2) vem do que o quadro já leu: a linha de antes não traz.
    expect(chavesInvalidadas(invalidar).map((f) => f.queryKey)).toEqual([
      ["deals", "org-1", "coluna", "e2"],
      ["deals", "org-1", "coluna", "e1"],
      ["deals", "org-1", "coluna", "e3"],
      ["deals", "org-1", "totais"],
    ]);
    unmount();
    expect(banco.canais).toBe(0);
  });

  it("não corta uma leitura em andamento: a coluna que está lendo espera a janela seguinte", async () => {
    vi.useFakeTimers();
    const invalidar = vi.spyOn(cliente, "invalidateQueries");
    renderHook(() => useFunilAoVivo(["e1", "e2", "e3"]), { wrapper: embrulho });
    quadroLido({ e1: [{ ...negocio(1, "e1"), id: "d1" }] });
    // A coluna e1 está lendo (a página seguinte de quem rola).
    let terminar: () => void = () => {};
    void cliente.fetchQuery({
      queryKey: [...chaveDaColuna("org-1", "e1", null), "lendo"],
      queryFn: () => new Promise<string>((r) => { terminar = () => r("ok"); }),
    });
    aoVivo("UPDATE", linha({ title: "B" }));
    act(() => { vi.advanceTimersByTime(ESPERA_DO_AO_VIVO); });
    expect(colunasLidas(invalidar)).toEqual([]);
    await act(async () => { terminar(); await vi.advanceTimersByTimeAsync(0); });
    act(() => { vi.advanceTimersByTime(ESPERA_DO_AO_VIVO); });
    expect(colunasLidas(invalidar)).toEqual([["deals", "org-1", "coluna", "e1"]]);
  });

  it("os totais lendo: esperam a janela seguinte, e são lidos quando a leitura termina", async () => {
    vi.useFakeTimers();
    const invalidar = vi.spyOn(cliente, "invalidateQueries");
    renderHook(() => useFunilAoVivo(["e1", "e2", "e3"]), { wrapper: embrulho });
    quadroLido({ e1: [{ ...negocio(1, "e1"), id: "d1" }] });
    // Os totais estão lendo (uma importação no meio).
    let terminar: () => void = () => {};
    void cliente.fetchQuery({
      queryKey: [...chaveDosTotais("org-1", ["e1", "e2", "e3"], null), "lendo"],
      queryFn: () => new Promise<string>((r) => { terminar = () => r("ok"); }),
    });
    aoVivo("UPDATE", linha({ value: 99 }));
    act(() => { vi.advanceTimersByTime(ESPERA_DO_AO_VIVO); });
    expect(leuOsTotais(invalidar)).toBe(false);
    // A coluna não esperou: só os totais.
    expect(colunasLidas(invalidar)).toEqual([["deals", "org-1", "coluna", "e1"]]);
    act(() => { vi.advanceTimersByTime(ESPERA_DO_AO_VIVO); });
    expect(leuOsTotais(invalidar)).toBe(false);
    await act(async () => { terminar(); await vi.advanceTimersByTimeAsync(0); });
    act(() => { vi.advanceTimersByTime(ESPERA_DO_AO_VIVO); });
    expect(leuOsTotais(invalidar)).toBe(true);
    expect(colunasLidas(invalidar)).toEqual([["deals", "org-1", "coluna", "e1"]]);
  });

  it("o negócio que a coluna ainda não leu: a etapa de antes vem dos totais", () => {
    vi.useFakeTimers();
    const invalidar = vi.spyOn(cliente, "invalidateQueries");
    renderHook(() => useFunilAoVivo(["e1", "e2", "e3"]), { wrapper: embrulho });
    quadroLido({ e1: [{ ...negocio(1, "e1"), id: "d1" }] });
    // d9 está no funil (nos totais), numa página da e3 que ainda não foi lida.
    cliente.setQueryData(chaveDosTotais("org-1", ["e1", "e2", "e3"], null), somarTotais([
      { id: "d1", stage_id: "e1", value: 10 }, { id: "d9", stage_id: "e3", value: 10 },
    ]));
    aoVivo("UPDATE", linha({ id: "d9", stage_id: "e2" }));
    act(() => { vi.advanceTimersByTime(ESPERA_DO_AO_VIVO); });
    expect(colunasLidas(invalidar)).toEqual([["deals", "org-1", "coluna", "e2"], ["deals", "org-1", "coluna", "e3"]]);
  });

  it("mudar só o título lê a coluna de novo, mas não os totais", () => {
    vi.useFakeTimers();
    const invalidar = vi.spyOn(cliente, "invalidateQueries");
    renderHook(() => useFunilAoVivo(["e1", "e2", "e3"]), { wrapper: embrulho });
    quadroLido({ e1: [{ ...negocio(1, "e1"), id: "d1", value: 10 }] });
    aoVivo("UPDATE", linha({ title: "B" }));
    act(() => { vi.advanceTimersByTime(ESPERA_DO_AO_VIVO); });
    expect(colunasLidas(invalidar)).toEqual([["deals", "org-1", "coluna", "e1"]]);
    expect(leuOsTotais(invalidar)).toBe(false);
  });

  it("apagado: a coluna que mostrava o cartão e os totais", () => {
    vi.useFakeTimers();
    const invalidar = vi.spyOn(cliente, "invalidateQueries");
    renderHook(() => useFunilAoVivo(["e1", "e2", "e3"]), { wrapper: embrulho });
    quadroLido({ e2: [{ ...negocio(2, "e2"), id: "d2" }] });
    aoVivo("DELETE", { id: "d2" });
    act(() => { vi.advanceTimersByTime(ESPERA_DO_AO_VIVO); });
    expect(colunasLidas(invalidar)).toEqual([["deals", "org-1", "coluna", "e2"]]);
    expect(leuOsTotais(invalidar)).toBe(true);
  });

  it("com o filtro de responsável, os totais são os do filtro: o negócio de outra pessoa não mexe neles", () => {
    vi.useFakeTimers();
    const invalidar = vi.spyOn(cliente, "invalidateQueries");
    renderHook(() => useFunilAoVivo(["e1", "e2", "e3"], undefined, "u1"), { wrapper: embrulho });
    quadroLido({ e1: [{ ...negocio(1, "e1"), id: "d1", owner_id: "u1" }] }, "u1");
    aoVivo("INSERT", linha({ id: "d7", owner_id: "u2", stage_id: "e2" }));
    act(() => { vi.advanceTimersByTime(ESPERA_DO_AO_VIVO); });
    expect(leuOsTotais(invalidar)).toBe(false);
    invalidar.mockClear();
    // O meu, passado para outra pessoa: sai do quadro e dos totais.
    aoVivo("UPDATE", linha({ owner_id: "u2" }));
    act(() => { vi.advanceTimersByTime(ESPERA_DO_AO_VIVO); });
    expect(colunasLidas(invalidar)).toEqual([["deals", "org-1", "coluna", "e1"]]);
    expect(leuOsTotais(invalidar)).toBe(true);
  });

  it("mudança em outro funil não lê coluna nenhuma (mas marca a Lista e avisa o quadro)", () => {
    vi.useFakeTimers();
    const aoMudar = vi.fn();
    const invalidar = vi.spyOn(cliente, "invalidateQueries");
    renderHook(() => useFunilAoVivo(["e1"], aoMudar), { wrapper: embrulho });
    aoVivo("INSERT", { id: "d9", stage_id: "x1", status: "open" });
    act(() => { vi.advanceTimersByTime(ESPERA_DO_AO_VIVO); });
    expect(chavesInvalidadas(invalidar)).toEqual([{ queryKey: ["deals", "org-1"], exact: true, refetchType: "none" }]);
    expect(aoMudar).toHaveBeenCalledTimes(1);
  });

  it("usa as etapas, o filtro e o aviso mais novos sem assinar o canal de novo", () => {
    vi.useFakeTimers();
    const primeiro = vi.fn();
    const segundo = vi.fn();
    const invalidar = vi.spyOn(cliente, "invalidateQueries");
    const { rerender } = renderHook(({ etapas, aviso }) => useFunilAoVivo(etapas, aviso), {
      wrapper: embrulho,
      initialProps: { etapas: ["e1"], aviso: primeiro },
    });
    rerender({ etapas: ["e9"], aviso: segundo });
    expect(banco.canais).toBe(1);
    aoVivo("INSERT", { id: "d9", stage_id: "e9", status: "open" });
    act(() => { vi.advanceTimersByTime(ESPERA_DO_AO_VIVO); });
    expect(primeiro).not.toHaveBeenCalled();
    expect(segundo).toHaveBeenCalledTimes(1);
    expect(chavesInvalidadas(invalidar).map((f) => f.queryKey)).toContainEqual(["deals", "org-1", "coluna", "e9"]);
  });

  it("a conexão que cai e volta lê o quadro todo de novo; a primeira conexão não", () => {
    const invalidar = vi.spyOn(cliente, "invalidateQueries");
    renderHook(() => useFunilAoVivo(["e1"]), { wrapper: embrulho });
    act(() => banco.situacao!("SUBSCRIBED"));
    expect(invalidar).not.toHaveBeenCalled();
    act(() => banco.situacao!("CHANNEL_ERROR"));
    act(() => banco.situacao!("SUBSCRIBED"));
    expect(chavesInvalidadas(invalidar).map((f) => f.queryKey)).toEqual([
      ["deals", "org-1", "coluna"],
      ["deals", "org-1", "totais"],
      ["deals", "org-1"],
    ]);
  });

  it("sair da tela antes da espera não lê nada depois", () => {
    vi.useFakeTimers();
    const invalidar = vi.spyOn(cliente, "invalidateQueries");
    const { unmount } = renderHook(() => useFunilAoVivo(["e1"]), { wrapper: embrulho });
    aoVivo("UPDATE", linha({ value: 99 }));
    unmount();
    invalidar.mockClear();
    vi.advanceTimersByTime(ESPERA_DO_AO_VIVO * 2);
    expect(invalidar).not.toHaveBeenCalled();
  });
});

describe("useAlturaDoQuadro", () => {
  const celular = (sim: boolean) =>
    vi.spyOn(window, "matchMedia").mockImplementation((consulta: string) => ({ matches: sim, media: consulta }) as MediaQueryList);
  const altura = (el: HTMLElement) => el.style.getPropertyValue("--altura-do-quadro");

  it("do topo do quadro até o fim da tela, menos a folga de baixo, com mínimo", () => {
    celular(false);
    vi.spyOn(window, "innerHeight", "get").mockReturnValue(900);
    const { result } = renderHook(() => {
      const ref = useRef<HTMLDivElement>(document.createElement("div"));
      ref.current.getBoundingClientRect = () => ({ top: 200 }) as DOMRect;
      useAlturaDoQuadro(ref);
      return ref;
    });
    expect(altura(result.current.current)).toBe(`${900 - 200 - RESERVA_NO_COMPUTADOR}px`);

    vi.spyOn(window, "innerHeight", "get").mockReturnValue(500);
    act(() => { window.dispatchEvent(new Event("resize")); });
    expect(altura(result.current.current)).toBe(`${ALTURA_MINIMA_DO_QUADRO}px`);
  });

  it("no celular, a altura mínima é menor (a tela é baixa)", () => {
    celular(true);
    vi.spyOn(window, "innerHeight", "get").mockReturnValue(500);
    const { result } = renderHook(() => {
      const ref = useRef<HTMLDivElement>(document.createElement("div"));
      ref.current.getBoundingClientRect = () => ({ top: 150 }) as DOMRect;
      useAlturaDoQuadro(ref);
      return ref;
    });
    expect(ALTURA_MINIMA_NO_CELULAR).toBeLessThan(ALTURA_MINIMA_DO_QUADRO);
    expect(altura(result.current.current)).toBe(`${ALTURA_MINIMA_NO_CELULAR}px`);
  });

  it("no celular, a folga do dock e do botão da assistente", () => {
    celular(true);
    vi.spyOn(window, "innerHeight", "get").mockReturnValue(1000);
    const { result } = renderHook(() => {
      const ref = useRef<HTMLDivElement>(document.createElement("div"));
      ref.current.getBoundingClientRect = () => ({ top: 150 }) as DOMRect;
      useAlturaDoQuadro(ref);
      return ref;
    });
    expect(altura(result.current.current)).toBe(`${1000 - 150 - RESERVA_NO_CELULAR}px`);
  });

  it("na casca, mede a folga de baixo do conteúdo e desconta a rolagem do <main> e da janela", () => {
    celular(false);
    vi.spyOn(window, "innerHeight", "get").mockReturnValue(900);
    vi.spyOn(window, "scrollY", "get").mockReturnValue(10);
    const main = document.createElement("main");
    const conteudo = document.createElement("div");
    conteudo.style.paddingBottom = "132px"; // com o guia em vídeo acima do botão da assistente
    const quadro = document.createElement("div");
    main.append(conteudo);
    conteudo.append(quadro);
    document.body.append(main);
    main.scrollTop = 90;
    // A tela rolada: o quadro aparece 100 mais acima do que fica com a página no começo.
    quadro.getBoundingClientRect = () => ({ top: 100 }) as DOMRect;
    renderHook(() => useAlturaDoQuadro(useRef<HTMLElement>(quadro)));
    expect(altura(quadro)).toBe(`${900 - (100 + 90 + 10) - 132}px`);
    main.remove();
  });

  it("na casca, mede de novo no quadro seguinte quando o conteúdo muda de altura (um aviso apareceu acima)", () => {
    celular(false);
    vi.spyOn(window, "innerHeight", "get").mockReturnValue(900);
    const avisos: (() => void)[] = [];
    const desligar = vi.fn();
    vi.stubGlobal("ResizeObserver", class {
      constructor(cb: () => void) { avisos.push(cb); }
      observe() {}
      disconnect() { desligar(); }
    });
    // Os quadros de pintura na mão: mudar a altura dentro do aviso faria o navegador reclamar do laço.
    const quadros: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => quadros.push(cb));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    const main = document.createElement("main");
    const conteudo = document.createElement("div");
    const quadro = document.createElement("div");
    main.append(conteudo);
    conteudo.append(quadro);
    document.body.append(main);
    let topo = 200;
    quadro.getBoundingClientRect = () => ({ top: topo }) as DOMRect;
    const { unmount } = renderHook(() => useAlturaDoQuadro(useRef<HTMLElement>(quadro)));
    expect(altura(quadro)).toBe(`${900 - 200 - RESERVA_NO_COMPUTADOR}px`);
    topo = 260;
    act(() => avisos.forEach((cb) => cb()));
    expect(altura(quadro)).toBe(`${900 - 200 - RESERVA_NO_COMPUTADOR}px`);
    act(() => quadros.splice(0).forEach((cb) => cb(0)));
    expect(altura(quadro)).toBe(`${900 - 260 - RESERVA_NO_COMPUTADOR}px`);
    unmount();
    expect(desligar).toHaveBeenCalled();
    main.remove();
    vi.unstubAllGlobals();
  });

  it("mede de novo quando as fontes chegam (o texto acima do quadro muda de altura)", async () => {
    celular(false);
    vi.spyOn(window, "innerHeight", "get").mockReturnValue(900);
    let chegaram: () => void = () => {};
    const ready = new Promise<void>((r) => { chegaram = r; });
    Object.defineProperty(document, "fonts", { value: { ready }, configurable: true });
    const elemento = document.createElement("div");
    let topo = 200;
    elemento.getBoundingClientRect = () => ({ top: topo }) as DOMRect;
    renderHook(() => useAlturaDoQuadro(useRef<HTMLElement>(elemento)));
    expect(altura(elemento)).toBe(`${900 - 200 - RESERVA_NO_COMPUTADOR}px`);
    topo = 230;
    await act(async () => { chegaram(); await ready; });
    expect(altura(elemento)).toBe(`${900 - 230 - RESERVA_NO_COMPUTADOR}px`);
    delete (document as { fonts?: unknown }).fonts;
  });

  it("mede de novo quando a chave muda, e para de ouvir a tela ao sair", () => {
    celular(false);
    vi.spyOn(window, "innerHeight", "get").mockReturnValue(900);
    const elemento = document.createElement("div");
    let topo = 200;
    elemento.getBoundingClientRect = () => ({ top: topo }) as DOMRect;
    const tirar = vi.spyOn(window, "removeEventListener");
    const { rerender, unmount } = renderHook(({ chave }) => useAlturaDoQuadro(useRef<HTMLElement>(elemento), chave), {
      initialProps: { chave: "a" },
    });
    topo = 250;
    rerender({ chave: "b" });
    expect(altura(elemento)).toBe(`${900 - 250 - RESERVA_NO_COMPUTADOR}px`);
    unmount();
    expect(tirar).toHaveBeenCalledWith("resize", expect.any(Function));
    topo = 300;
    window.dispatchEvent(new Event("resize"));
    expect(altura(elemento)).toBe(`${900 - 250 - RESERVA_NO_COMPUTADOR}px`);
  });

  it("as folgas de reserva são as mesmas do conteúdo da casca", () => {
    const css = readFileSync(resolve(__dirname, "../../casca/Casca.module.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(css).toMatch(new RegExp(`\\.casca \\.conteudo \\{\\s*padding: 16px 40px ${RESERVA_NO_COMPUTADOR}px;`));
    const celularCss = css.slice(css.indexOf("@media (max-width: 899px)"));
    expect(celularCss).toMatch(new RegExp(`\\.conteudo \\{\\s*padding: 16px 16px ${RESERVA_NO_CELULAR}px;`));
  });
});
