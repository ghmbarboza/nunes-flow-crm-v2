import type { ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fecharModelo, montarModelo, type ModeloDoCRM } from "@/lib/modeloDoCRM";
import {
  ESPERA_DO_MODELO_MS,
  MSG_MODELO_NAO_GUARDOU,
  MSG_MODELO_SEM_INTERNET,
  MSG_MODELO_SEM_ORGANIZACAO,
  MSG_MODELO_SO_ADMIN,
  textoDoErroAoGuardarModelo,
  useFunilAtual,
  useGuardarModeloDoCRM,
  useModeloDoCRM,
} from "./useModeloDoCRM";

const { banco, sessao } = vi.hoisted(() => ({
  sessao: {
    orgId: "org-1" as string | null,
    org: { data: undefined as unknown, isLoading: false as boolean | undefined, failureCount: 0 as number | undefined },
  },
  banco: {
    /** O que cada tabela responde; uma função recebe o que foi pedido. */
    respostas: {} as Record<string, unknown>,
    pedidos: [] as Array<{ tabela: string; passos: Array<[string, ...unknown[]]> }>,
  },
}));

vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => sessao.orgId }));
vi.mock("@/hooks/useSetup", () => ({ useOrganization: () => sessao.org }));
vi.mock("@/integrations/supabase/client", () => {
  const from = (tabela: string) => {
    const pedido = { tabela, passos: [] as Array<[string, ...unknown[]]> };
    banco.pedidos.push(pedido);
    const responder = () => {
      const r = banco.respostas[tabela];
      return Promise.resolve(typeof r === "function" ? (r as (p: typeof pedido) => unknown)(pedido) : (r ?? { data: null, error: null }));
    };
    const elo: Record<string, unknown> = {};
    for (const metodo of ["select", "update", "eq", "order", "limit"]) {
      elo[metodo] = (...args: unknown[]) => {
        pedido.passos.push([metodo, ...args]);
        return elo;
      };
    }
    elo.maybeSingle = () => {
      pedido.passos.push(["maybeSingle"]);
      return responder();
    };
    elo.then = (ok: (v: unknown) => unknown, falha?: (e: unknown) => unknown) => responder().then(ok, falha);
    return elo;
  };
  return { supabase: { from } };
});

const MODELO: ModeloDoCRM = fecharModelo(
  { objetivos: ["vender"], principal: "vender", texto_livre: "", ...montarModelo(["vender"], "vender") },
  "u1",
  new Date("2026-11-10T18:00:00.000Z"),
);

function montar() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  return { queryClient, wrapper };
}

beforeEach(() => {
  sessao.orgId = "org-1";
  sessao.org = { data: undefined, isLoading: false, failureCount: 0 };
  banco.respostas = {};
  banco.pedidos = [];
});

describe("useModeloDoCRM", () => {
  it("sem a coluna (ou vazia), não há modelo", () => {
    sessao.org = { data: { id: "org-1", name: "Clínica" }, isLoading: false, failureCount: 0 };
    const { wrapper } = montar();
    expect(renderHook(() => useModeloDoCRM(), { wrapper }).result.current).toEqual({ modelo: null, carregando: false });
    sessao.org = { data: { id: "org-1", crm_model: null }, isLoading: false, failureCount: 0 };
    expect(renderHook(() => useModeloDoCRM(), { wrapper }).result.current.modelo).toBeNull();
  });

  it("lê o modelo gravado, e o que não é modelo vira null", () => {
    const { wrapper } = montar();
    sessao.org = { data: { id: "org-1", crm_model: MODELO }, isLoading: false, failureCount: 0 };
    expect(renderHook(() => useModeloDoCRM(), { wrapper }).result.current.modelo).toEqual(MODELO);
    sessao.org = { data: { id: "org-1", crm_model: { versao: 9 } }, isLoading: false, failureCount: 0 };
    expect(renderHook(() => useModeloDoCRM(), { wrapper }).result.current.modelo).toBeNull();
  });

  it("avisa enquanto a organização carrega; uma leitura sem `isLoading` (parada) não é espera", () => {
    const { wrapper } = montar();
    sessao.org = { data: undefined, isLoading: true, failureCount: 0 };
    expect(renderHook(() => useModeloDoCRM(), { wrapper }).result.current).toEqual({ modelo: null, carregando: true });
    sessao.org = { data: undefined, isLoading: undefined, failureCount: undefined };
    expect(renderHook(() => useModeloDoCRM(), { wrapper }).result.current.carregando).toBe(false);
  });

  it("a espera tem teto: leitura lenta deixa de ser espera, e o modelo entra quando chega", () => {
    vi.useFakeTimers();
    try {
      const { wrapper } = montar();
      sessao.org = { data: undefined, isLoading: true, failureCount: 0 };
      const { result, rerender } = renderHook(() => useModeloDoCRM(), { wrapper });
      expect(result.current.carregando).toBe(true);
      act(() => {
        vi.advanceTimersByTime(ESPERA_DO_MODELO_MS - 1);
      });
      expect(result.current.carregando).toBe(true);
      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(result.current).toEqual({ modelo: null, carregando: false });

      sessao.org = { data: { id: "org-1", crm_model: MODELO }, isLoading: false, failureCount: 0 };
      rerender();
      expect(result.current).toEqual({ modelo: MODELO, carregando: false });
    } finally {
      vi.useRealTimers();
    }
  });

  it("uma leitura nova, depois do teto, espera de novo", () => {
    vi.useFakeTimers();
    try {
      const { wrapper } = montar();
      sessao.org = { data: undefined, isLoading: true, failureCount: 0 };
      const { result, rerender } = renderHook(() => useModeloDoCRM(), { wrapper });
      act(() => {
        vi.advanceTimersByTime(ESPERA_DO_MODELO_MS);
      });
      expect(result.current.carregando).toBe(false);
      sessao.org = { data: null, isLoading: false, failureCount: 0 };
      rerender();
      sessao.org = { data: undefined, isLoading: true, failureCount: 0 };
      rerender();
      expect(result.current.carregando).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("o teto é um só para todos: quem monta no meio da espera conta do mesmo começo, e quem monta depois não espera", () => {
    vi.useFakeTimers();
    try {
      const { wrapper } = montar();
      sessao.org = { data: undefined, isLoading: true, failureCount: 0 };
      const primeiro = renderHook(() => useModeloDoCRM(), { wrapper });
      act(() => {
        vi.advanceTimersByTime(ESPERA_DO_MODELO_MS - 500);
      });
      // Monta faltando meio segundo: espera só o que falta.
      const segundo = renderHook(() => useModeloDoCRM(), { wrapper });
      expect(segundo.result.current.carregando).toBe(true);
      act(() => {
        vi.advanceTimersByTime(500);
      });
      expect(primeiro.result.current.carregando).toBe(false);
      expect(segundo.result.current.carregando).toBe(false);
      // Monta depois do teto (a folha "Mais" aberta mais tarde): já nasce sem esperar.
      const vistos: boolean[] = [];
      renderHook(
        () => {
          const { carregando } = useModeloDoCRM();
          vistos.push(carregando);
        },
        { wrapper },
      );
      expect(vistos).not.toContain(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("quando todos desmontam no meio da espera, a próxima conta do zero", () => {
    vi.useFakeTimers();
    try {
      const { wrapper } = montar();
      sessao.org = { data: undefined, isLoading: true, failureCount: 0 };
      const primeiro = renderHook(() => useModeloDoCRM(), { wrapper });
      act(() => {
        vi.advanceTimersByTime(ESPERA_DO_MODELO_MS - 1);
      });
      primeiro.unmount();
      const depois = renderHook(() => useModeloDoCRM(), { wrapper });
      act(() => {
        vi.advanceTimersByTime(ESPERA_DO_MODELO_MS - 1);
      });
      expect(depois.result.current.carregando).toBe(true);
      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(depois.result.current.carregando).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a espera de uma organização não conta para outra", () => {
    vi.useFakeTimers();
    try {
      const { wrapper } = montar();
      sessao.org = { data: undefined, isLoading: true, failureCount: 0 };
      const daPrimeira = renderHook(() => useModeloDoCRM(), { wrapper });
      act(() => {
        vi.advanceTimersByTime(ESPERA_DO_MODELO_MS);
      });
      expect(daPrimeira.result.current.carregando).toBe(false);
      sessao.orgId = "org-2";
      expect(renderHook(() => useModeloDoCRM(), { wrapper }).result.current.carregando).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a primeira falha da leitura acaba com a espera, mesmo com novas tentativas em curso", () => {
    const { wrapper } = montar();
    sessao.org = { data: undefined, isLoading: true, failureCount: 1 };
    expect(renderHook(() => useModeloDoCRM(), { wrapper }).result.current).toEqual({ modelo: null, carregando: false });
  });
});

describe("textoDoErroAoGuardarModelo", () => {
  it("falha de rede manda conferir a internet", () => {
    for (const erro of [
      new TypeError("Failed to fetch"),
      { message: "TypeError: Failed to fetch", code: "" },
      { message: "TypeError: NetworkError when attempting to fetch resource." },
      new Error("TypeError: Load failed"),
      "Network request failed",
    ]) {
      expect(textoDoErroAoGuardarModelo(erro)).toBe(MSG_MODELO_SEM_INTERNET);
    }
  });

  it("sem conexão, qualquer falha é de rede", () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    try {
      expect(textoDoErroAoGuardarModelo(new Error("qualquer coisa"))).toBe(MSG_MODELO_SEM_INTERNET);
    } finally {
      online.mockRestore();
    }
  });

  it("erro do banco não culpa a internet", () => {
    for (const erro of [
      { message: "Could not find the 'crm_model' column of 'organizations' in the schema cache", code: "PGRST204" },
      new Error('new row for relation "organizations" violates check constraint'),
      { message: "permission denied for table organizations", code: "42501" },
      new Error("Organização não carregada."),
      null,
      undefined,
      {},
    ]) {
      expect(textoDoErroAoGuardarModelo(erro)).toBe(MSG_MODELO_NAO_GUARDOU);
    }
  });

  it("as mensagens do próprio hook vão como são", () => {
    expect(textoDoErroAoGuardarModelo(new Error(MSG_MODELO_SO_ADMIN))).toBe(MSG_MODELO_SO_ADMIN);
    expect(textoDoErroAoGuardarModelo(new Error(MSG_MODELO_SEM_ORGANIZACAO))).toBe(MSG_MODELO_SEM_ORGANIZACAO);
  });

  it("os textos não têm travessão", () => {
    for (const texto of [MSG_MODELO_SEM_INTERNET, MSG_MODELO_NAO_GUARDOU, MSG_MODELO_SO_ADMIN]) expect(texto).not.toMatch(/[—–]/);
  });
});

describe("useGuardarModeloDoCRM", () => {
  it("grava o modelo na organização da pessoa, pede a linha de volta e põe o modelo no cache", async () => {
    banco.respostas.organizations = { data: [{ id: "org-1" }], error: null };
    const { wrapper, queryClient } = montar();
    queryClient.setQueryData(["organization", "org-1"], { id: "org-1", name: "Clínica" });
    const invalidar = vi.spyOn(queryClient, "invalidateQueries");
    const { result } = renderHook(() => useGuardarModeloDoCRM(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync(MODELO);
    });

    const [pedido] = banco.pedidos;
    expect(pedido.tabela).toBe("organizations");
    expect(pedido.passos.map(([m]) => m)).toEqual(["update", "eq", "select"]);
    expect(pedido.passos[0][1]).toMatchObject({ crm_model: MODELO });
    expect(Object.keys(pedido.passos[0][1] as object).sort()).toEqual(["crm_model", "updated_at"]);
    expect(pedido.passos[1]).toEqual(["eq", "id", "org-1"]);
    expect(pedido.passos[2]).toEqual(["select", "id"]);
    expect(queryClient.getQueryData(["organization", "org-1"])).toEqual({ id: "org-1", name: "Clínica", crm_model: MODELO });
    expect(invalidar).toHaveBeenCalledWith({ queryKey: ["organization", "org-1"] });
  });

  it("zero linhas atingidas (a regra de acesso barrou) é falha, e o cache não muda", async () => {
    banco.respostas.organizations = { data: [], error: null };
    const { wrapper, queryClient } = montar();
    queryClient.setQueryData(["organization", "org-1"], { id: "org-1" });
    const { result } = renderHook(() => useGuardarModeloDoCRM(), { wrapper });

    await act(async () => {
      await expect(result.current.mutateAsync(MODELO)).rejects.toThrow(MSG_MODELO_SO_ADMIN);
    });
    expect(queryClient.getQueryData(["organization", "org-1"])).toEqual({ id: "org-1" });
  });

  it("erro do banco sobe como Error, com a mensagem dele", async () => {
    banco.respostas.organizations = { data: null, error: { message: "Could not find the 'crm_model' column" } };
    const { wrapper } = montar();
    const { result } = renderHook(() => useGuardarModeloDoCRM(), { wrapper });
    await act(async () => {
      await expect(result.current.mutateAsync(MODELO)).rejects.toThrow("Could not find the 'crm_model' column");
    });
  });

  it("sem organização carregada, nem chama o banco", async () => {
    sessao.orgId = null;
    const { wrapper } = montar();
    const { result } = renderHook(() => useGuardarModeloDoCRM(), { wrapper });
    await act(async () => {
      await expect(result.current.mutateAsync(MODELO)).rejects.toThrow(MSG_MODELO_SEM_ORGANIZACAO);
    });
    expect(banco.pedidos).toHaveLength(0);
  });
});

describe("useFunilAtual", () => {
  it("lê os negócios e as etapas do funil padrão, na ordem", async () => {
    banco.respostas.deals = { count: 3, error: null };
    banco.respostas.pipelines = { data: { id: "funil-1" }, error: null };
    banco.respostas.pipeline_stages = { data: [{ name: "Lead" }, { name: "Proposta" }], error: null };
    const { wrapper } = montar();
    const { result } = renderHook(() => useFunilAtual(), { wrapper });

    expect(result.current.carregando).toBe(true);
    await waitFor(() => expect(result.current.carregando).toBe(false));
    expect(result.current).toMatchObject({ etapas: ["Lead", "Proposta"], negocios: 3, erro: false });

    const etapas = banco.pedidos.find((p) => p.tabela === "pipeline_stages")!;
    expect(etapas.passos).toEqual([
      ["select", "name"],
      ["eq", "pipeline_id", "funil-1"],
      ["order", "order"],
    ]);
    const funil = banco.pedidos.find((p) => p.tabela === "pipelines")!;
    expect(funil.passos).toContainEqual(["eq", "org_id", "org-1"]);
    expect(funil.passos).toContainEqual(["order", "is_default", { ascending: false }]);
  });

  it("empresa sem funil: nenhuma etapa, sem erro", async () => {
    banco.respostas.deals = { count: 0, error: null };
    banco.respostas.pipelines = { data: null, error: null };
    const { wrapper } = montar();
    const { result } = renderHook(() => useFunilAtual(), { wrapper });
    await waitFor(() => expect(result.current.carregando).toBe(false));
    expect(result.current).toMatchObject({ etapas: [], negocios: 0, erro: false });
    expect(banco.pedidos.some((p) => p.tabela === "pipeline_stages")).toBe(false);
  });

  it("com dado antigo no cache, espera a leitura nova antes de dizer que leu", async () => {
    banco.respostas.deals = { count: 5, error: null };
    banco.respostas.pipelines = { data: { id: "funil-1" }, error: null };
    banco.respostas.pipeline_stages = { data: [{ name: "Novo" }], error: null };
    const { wrapper, queryClient } = montar();
    // O que uma visita anterior deixou: sem negócios.
    queryClient.setQueryData(["pipeline-stages", "org-1", "funil-atual"], { etapas: ["Velho"], negocios: 0 });
    const { result } = renderHook(() => useFunilAtual(), { wrapper });

    expect(result.current.carregando).toBe(true);
    await waitFor(() => expect(result.current.carregando).toBe(false));
    expect(result.current).toMatchObject({ etapas: ["Novo"], negocios: 5 });
  });

  it("leitura com erro: avisa, e `reler` tenta de novo", async () => {
    banco.respostas.deals = { count: null, error: { message: "sem rede" } };
    banco.respostas.pipelines = { data: null, error: null };
    const { wrapper } = montar();
    const { result } = renderHook(() => useFunilAtual(), { wrapper });
    await waitFor(() => expect(result.current.erro).toBe(true), { timeout: 4000 });
    expect(result.current.carregando).toBe(false);

    banco.respostas.deals = { count: 1, error: null };
    act(() => result.current.reler());
    await waitFor(() => expect(result.current.erro).toBe(false));
    expect(result.current.negocios).toBe(1);
  });

  it("durante a releitura depois de um erro, espera: não diz “sem negócios” sem a resposta na mão", async () => {
    banco.respostas.deals = { count: null, error: { message: "sem rede" } };
    banco.respostas.pipelines = { data: null, error: null };
    const { wrapper } = montar();
    const { result } = renderHook(() => useFunilAtual(), { wrapper });
    await waitFor(() => expect(result.current.erro).toBe(true), { timeout: 4000 });

    // A releitura fica segura no "servidor": o que o hook diz no meio do caminho?
    let soltar: (v: unknown) => void = () => {};
    banco.respostas.deals = () => new Promise((ok) => { soltar = ok; });
    banco.respostas.pipelines = { data: { id: "funil-1" }, error: null };
    banco.respostas.pipeline_stages = { data: [{ name: "Lead" }], error: null };
    act(() => result.current.reler());
    await waitFor(() => expect(result.current.erro).toBe(false));
    expect(result.current).toMatchObject({ carregando: true, negocios: 0, etapas: [] });

    await act(async () => {
      soltar({ count: 4, error: null });
      await new Promise((r) => setTimeout(r, 20));
    });
    await waitFor(() => expect(result.current.carregando).toBe(false));
    expect(result.current).toMatchObject({ etapas: ["Lead"], negocios: 4, erro: false });
  });

  it("quem aplica o funil invalida `pipeline-stages`: a leitura do funil vai junto", async () => {
    banco.respostas.deals = { count: 0, error: null };
    banco.respostas.pipelines = { data: { id: "funil-1" }, error: null };
    banco.respostas.pipeline_stages = { data: [{ name: "Velha" }], error: null };
    const { wrapper, queryClient } = montar();
    const { result } = renderHook(() => useFunilAtual(), { wrapper });
    await waitFor(() => expect(result.current.etapas).toEqual(["Velha"]));

    banco.respostas.pipeline_stages = { data: [{ name: "Nova" }], error: null };
    // O mesmo pedido que `useApplyPipeline` faz ao terminar (src/hooks/useSetup.ts).
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: ["pipeline-stages"] });
    });
    await waitFor(() => expect(result.current.etapas).toEqual(["Nova"]));
  });

  it("voltar o foco à janela não relê: o funil não muda no meio da edição", async () => {
    banco.respostas.deals = { count: 0, error: null };
    banco.respostas.pipelines = { data: { id: "funil-1" }, error: null };
    banco.respostas.pipeline_stages = { data: [{ name: "Lead" }], error: null };
    const { wrapper } = montar();
    const { result } = renderHook(() => useFunilAtual(), { wrapper });
    await waitFor(() => expect(result.current.carregando).toBe(false));
    const pedidos = banco.pedidos.length;

    banco.respostas.deals = { count: 9, error: null };
    await act(async () => {
      window.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("focus"));
      window.dispatchEvent(new Event("online"));
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(banco.pedidos.length).toBe(pedidos);
    expect(result.current.negocios).toBe(0);
  });

  it("sem organização, não lê nem fica esperando", () => {
    sessao.orgId = null;
    const { wrapper } = montar();
    const { result } = renderHook(() => useFunilAtual(), { wrapper });
    expect(result.current).toMatchObject({ etapas: [], negocios: 0, carregando: false, erro: false });
    expect(banco.pedidos).toHaveLength(0);
  });
});
