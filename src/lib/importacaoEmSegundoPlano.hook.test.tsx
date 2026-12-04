import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PlanoDaPlanilha, PlanoDoCrm } from "./importacaoTipos";
import { useImportacaoEmSegundoPlano } from "@/hooks/useImportacaoEmSegundoPlano";

// Um supabase de mentira: a linha de `imports`, a import-run e o crm-connect.
const banco = vi.hoisted(() => ({
  inserts: [] as Record<string, unknown>[],
  updates: [] as { patch: Record<string, unknown>; id: unknown }[],
  invokes: [] as { nome: string; body: Record<string, unknown> }[],
  quebrarImportRun: false,
  tudoComErro: false,
  tudoJaEstava: false,
}));
const supabaseFalso = vi.hoisted(() => ({
  from: () => ({
    insert: (row: Record<string, unknown>) => {
      banco.inserts.push(row);
      return { select: () => ({ single: async () => ({ data: { id: `imp${banco.inserts.length}` }, error: null }) }) };
    },
    update: (patch: Record<string, unknown>) => ({
      eq: async (_c: string, id: unknown) => {
        banco.updates.push({ patch, id });
        return { error: null };
      },
    }),
  }),
  functions: {
    invoke: async (nome: string, { body }: { body: Record<string, unknown> }) => {
      banco.invokes.push({ nome, body });
      if (nome === "import-run") {
        if (banco.quebrarImportRun) return { data: { error: "A importação já foi encerrada." }, error: null };
        const linhas = (body.rows as unknown[]).length;
        if (banco.tudoComErro) return { data: { created: 0, updated: 0, skipped: 0, error: linhas, results: [] }, error: null };
        if (banco.tudoJaEstava) return { data: { created: 0, updated: 0, skipped: linhas, error: 0, results: [] }, error: null };
        return { data: { created: linhas, updated: 0, skipped: 0, error: 0, results: [] }, error: null };
      }
      return {
        data: {
          import_id: `sync-${body.kind}`, next_cursor: null, row_offset: 2, done: true, total: 2,
          created: banco.tudoComErro ? 1 : 2, updated: 0, error: banco.tudoComErro ? 1 : 0,
        },
        error: null,
      };
    },
  },
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: supabaseFalso }));
const sessao = vi.hoisted(() => ({ orgId: "org1", userId: "u1" }));
vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => sessao.orgId }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: sessao.userId } }) }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

const planilha = (linhas: number): PlanoDaPlanilha => ({
  tipo: "planilha", kind: "contacts", source: "csv", fileName: "clientes.csv", headers: ["Nome"],
  rows: Array.from({ length: linhas }, (_, i) => [`P${i}`]), lineNumbers: [], mapping: { 0: "name" }, stages: {}, funil: null,
});
const crm: PlanoDoCrm = {
  tipo: "crm", connectionId: "cx1", provedor: "pipedrive", nome: "Pipedrive", kinds: ["companies", "contacts"], stageMap: {}, funil: null, totalEsperado: 4,
};

// O Painel (`reports`) e as etiquetas (`tags`) também mudam com a importação.
const LISTAS_DO_FIM = ["imports", "contacts", "companies", "deals", "activities", "crm-connections", "reports", "tags"];

/** Simula fechar ou recarregar a aba: true se a aba pediu confirmação. */
function fecharAba() {
  const e = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(e);
  return e.defaultPrevented;
}

// O motor é um só por aba (do módulo): cada teste espera a rodada dele terminar.
function montar() {
  const queryClient = new QueryClient();
  const invalidar = vi.spyOn(queryClient, "invalidateQueries");
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  const dois = renderHook(() => [useImportacaoEmSegundoPlano(), useImportacaoEmSegundoPlano()] as const, { wrapper });
  return { ...dois, invalidar };
}

beforeEach(() => {
  banco.inserts = [];
  banco.updates = [];
  banco.invokes = [];
  banco.quebrarImportRun = false;
  banco.tudoComErro = false;
  banco.tudoJaEstava = false;
  sessao.orgId = "org1";
  sessao.userId = "u1";
  toast.success.mockReset();
  toast.error.mockReset();
  toast.warning.mockReset();
  toast.info.mockReset();
});

/** Segura a import-run e o crm-connect até soltar. */
function segurarAsFunctions() {
  let soltar: () => void = () => {};
  const segurar = new Promise<void>((r) => (soltar = r));
  const original = supabaseFalso.functions.invoke;
  const espera = vi.spyOn(supabaseFalso.functions, "invoke").mockImplementation(async (...args: Parameters<typeof original>) => {
    await segurar;
    return original(...args);
  });
  return {
    soltar: () => {
      soltar();
    },
    restaurar: () => espera.mockRestore(),
  };
}

describe("useImportacaoEmSegundoPlano", () => {
  it("planilha: cria com a sessão do iniciar, roda, atualiza as listas e avisa uma vez", async () => {
    const { result, invalidar } = montar();
    let comecou = false;
    act(() => {
      comecou = result.current[0].iniciar(planilha(60));
    });
    expect(comecou).toBe(true);
    expect(result.current[1].estado.fase).toBe("rodando");
    // Um segundo iniciar, de outra tela da mesma aba, é recusado.
    let segundo = true;
    act(() => {
      segundo = result.current[1].iniciar(crm);
    });
    expect(segundo).toBe(false);

    await waitFor(() => expect(result.current[0].estado.fase).toBe("concluida"));
    expect(banco.inserts[0]).toMatchObject({ org_id: "org1", created_by: "u1", kind: "contacts", status: "pending", file_name: "clientes.csv" });
    expect(banco.invokes.filter((i) => i.nome === "import-run")).toHaveLength(2);
    // Depois do 1º lote, só as contas (sem status); no fim, o fechamento.
    expect(banco.updates[0]).toEqual({ id: "imp1", patch: { stats: { total: 60, created: 50, updated: 0, skipped: 0, error: 0 } } });
    expect(banco.updates.at(-1)?.patch).toMatchObject({ status: "completed" });

    expect(toast.success).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledWith("Seus dados terminaram de chegar: 60 contatos.");
    const chaves = invalidar.mock.calls.map(([f]) => (f as { queryKey: unknown[] }).queryKey);
    expect(chaves).toEqual(
      LISTAS_DO_FIM.map((k) => [k, "org1"]),
    );
    expect(result.current[0].rodandoAqui.size).toBe(0);

    act(() => result.current[0].limpar());
    expect(result.current[1].estado).toEqual({ fase: "parada" });
  });

  it("CRM: os tipos na ordem do plano e o aviso com a contagem", async () => {
    const { result } = montar();
    act(() => {
      result.current[0].iniciar(crm);
    });
    await waitFor(() => expect(result.current[0].estado.fase).not.toBe("rodando"));
    // Terminou: o Histórico já não conta nada desta aba como rodando.
    expect(result.current[0].rodandoAqui.size).toBe(0);
    expect(banco.invokes.map((i) => i.body.kind)).toEqual(["companies", "contacts"]);
    expect(toast.success).toHaveBeenCalledWith("Seus dados terminaram de chegar: 2 contatos e 2 empresas.");
  });

  it("enquanto roda, rodandoAqui é o conjunto dos import ids", async () => {
    const functions = segurarAsFunctions();
    const { result } = montar();
    act(() => {
      result.current[0].iniciar(planilha(10));
    });
    await waitFor(() => expect(result.current[0].rodandoAqui.has("imp1")).toBe(true));
    functions.soltar();
    await waitFor(() => expect(result.current[0].estado.fase).toBe("concluida"));
    functions.restaurar();
  });

  it("enquanto roda, fechar ou recarregar a aba pede confirmação; ao terminar, não pede mais", async () => {
    expect(fecharAba()).toBe(false);
    const functions = segurarAsFunctions();
    const { result } = montar();
    act(() => {
      result.current[0].iniciar(planilha(10));
    });
    expect(fecharAba()).toBe(true);
    functions.soltar();
    await waitFor(() => expect(result.current[0].estado.fase).toBe("concluida"));
    expect(fecharAba()).toBe(false);
    functions.restaurar();

    // Também sai quando a rodada falha.
    banco.quebrarImportRun = true;
    act(() => {
      result.current[0].iniciar(planilha(10));
    });
    expect(fecharAba()).toBe(true);
    await waitFor(() => expect(result.current[0].estado.fase).toBe("falhou"));
    expect(fecharAba()).toBe(false);
  });

  it("a tela que chamou sai no meio da rodada: o aviso e as invalidações saem mesmo assim", async () => {
    const functions = segurarAsFunctions();
    const { result, unmount, invalidar } = montar();
    act(() => {
      result.current[0].iniciar(planilha(10));
    });
    await waitFor(() => expect(result.current[0].rodandoAqui.has("imp1")).toBe(true));
    unmount();
    functions.soltar();
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    expect(toast.success).toHaveBeenCalledWith("Seus dados terminaram de chegar: 10 contatos.");
    const chaves = invalidar.mock.calls.map(([f]) => (f as { queryKey: unknown[] }).queryKey);
    expect(chaves).toEqual(
      LISTAS_DO_FIM.map((k) => [k, "org1"]),
    );
    expect(banco.updates.at(-1)?.patch).toMatchObject({ status: "completed" });
    functions.restaurar();
  });

  it("CRM: a contagem de erros na resposta boa (número) não é falha (a planilha está no teste de nada entrou)", async () => {
    banco.tudoComErro = true;
    const { result } = montar();
    act(() => {
      result.current[0].iniciar(crm);
    });
    await waitFor(() => expect(result.current[0].estado.fase).toBe("concluida"));
    expect(toast.success).toHaveBeenCalledWith(
      "Seus dados terminaram de chegar: 1 contato e 1 empresa. 2 registros com erro: veja em Configurações › Importação › Histórico.",
    );
  });

  it("nada entrou: sem erros é atenção (warning); com erros é erro; nunca sucesso", async () => {
    const vazia = montar();
    act(() => {
      vazia.result.current[0].iniciar(planilha(0));
    });
    await waitFor(() => expect(toast.warning).toHaveBeenCalledTimes(1));
    expect(toast.warning).toHaveBeenCalledWith("Nada entrou: não havia registros para trazer.");

    banco.tudoComErro = true;
    const comErro = montar();
    act(() => {
      comErro.result.current[0].iniciar(planilha(4));
    });
    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    expect(toast.error).toHaveBeenCalledWith("Nada entrou: 4 linhas com erro. Veja o motivo em Configurações › Importação › Histórico.");
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.warning).toHaveBeenCalledTimes(1);
  });

  it("tudo já estava aqui: informação, não alerta nem sucesso", async () => {
    banco.tudoJaEstava = true;
    const { result } = montar();
    act(() => {
      result.current[0].iniciar(planilha(3));
    });
    await waitFor(() => expect(toast.info).toHaveBeenCalledTimes(1));
    expect(toast.info).toHaveBeenCalledWith("Nada novo entrou: as 3 linhas já estavam aqui.");
    expect(toast.warning).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("falha: toast de erro com a mensagem, uma vez", async () => {
    banco.quebrarImportRun = true;
    const { result } = montar();
    act(() => {
      result.current[0].iniciar(planilha(10));
    });
    await waitFor(() => expect(result.current[0].estado.fase).toBe("falhou"));
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith(
      "A importação parou no meio: A importação já foi encerrada. Veja o que entrou em Configurações › Importação › Histórico.",
    );
    expect(banco.updates.at(-1)?.patch).toMatchObject({ status: "failed", error_report: "A importação já foi encerrada." });
    // A falha não regrava as contas (nem com null): o servidor e os lotes já gravaram.
    expect(banco.updates.at(-1)?.patch).not.toHaveProperty("stats");
    expect(toast.success).not.toHaveBeenCalled();
  });
});
