import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useComecarImportacao } from "./useComecarImportacao";
import type { EstadoDaImportacao, PlanoDoCrm } from "@/lib/importacaoTipos";

const { motor, demo, ordem } = vi.hoisted(() => {
  const ordem: string[] = [];
  return {
    ordem,
    motor: {
      estado: { fase: "parada" } as EstadoDaImportacao,
      iniciar: vi.fn((): boolean => { ordem.push("iniciar"); return true; }),
      limpar: vi.fn(),
      rodandoAqui: new Set<string>(),
    },
    demo: {
      data: undefined as boolean | undefined,
      refetch: vi.fn(),
      limpar: vi.fn(async () => { ordem.push("limpar-demo"); }),
    },
  };
});

vi.mock("@/hooks/useImportacaoEmSegundoPlano", () => ({ useImportacaoEmSegundoPlano: () => motor }));
vi.mock("@/hooks/useDemoData", () => ({
  useDemoStatus: () => ({ data: demo.data, refetch: demo.refetch }),
  useClearDemo: () => ({ mutateAsync: demo.limpar, isPending: false }),
}));

const PLANO: PlanoDoCrm = {
  tipo: "crm", connectionId: "cx", provedor: "hubspot", nome: "HubSpot", kinds: ["companies", "contacts", "deals"], stageMap: {}, funil: null, totalEsperado: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  ordem.length = 0;
  motor.estado = { fase: "parada" };
  motor.iniciar.mockImplementation(() => { ordem.push("iniciar"); return true; });
  demo.data = false;
  // O banco diz o mesmo que o cache, salvo quando o teste muda.
  demo.refetch.mockImplementation(async () => ({ data: demo.data, error: null }));
  demo.limpar.mockImplementation(async () => { ordem.push("limpar-demo"); });
});

describe("useComecarImportacao", () => {
  it("com o motor rodando, recusa antes de limpar o exemplo", async () => {
    demo.data = true;
    motor.estado = { fase: "rodando", origem: { tipo: "planilha", arquivo: "a.csv" }, feitas: 1, total: 2, importIds: [] };
    const { result } = renderHook(() => useComecarImportacao());
    await expect(result.current.comecar(PLANO)).rejects.toThrow("Já tem uma importação rodando. Espere ela terminar para começar outra.");
    expect(demo.limpar).not.toHaveBeenCalled();
    expect(motor.iniciar).not.toHaveBeenCalled();
  });

  it("com o status do exemplo ainda carregando, espera ler e só então limpa e inicia", async () => {
    demo.data = undefined;
    demo.refetch.mockImplementation(async () => { ordem.push("ler-demo"); return { data: true, error: null }; });
    const { result } = renderHook(() => useComecarImportacao());
    await result.current.comecar(PLANO);
    expect(ordem).toEqual(["ler-demo", "limpar-demo", "iniciar"]);
    expect(motor.iniciar).toHaveBeenCalledWith(PLANO);
  });

  it("sem conseguir ler o status do exemplo, não inicia (nem com o cache carregado)", async () => {
    demo.data = false;
    demo.refetch.mockResolvedValue({ data: undefined, error: { message: "sem rede" } });
    const { result } = renderHook(() => useComecarImportacao());
    await expect(result.current.comecar(PLANO)).rejects.toMatchObject({ message: "sem rede" });
    expect(demo.limpar).not.toHaveBeenCalled();
    expect(motor.iniciar).not.toHaveBeenCalled();
  });

  it("sem exemplo, inicia sem limpar; com exemplo, limpa antes", async () => {
    const { result, rerender } = renderHook(() => useComecarImportacao());
    await result.current.comecar(PLANO);
    expect(ordem).toEqual(["iniciar"]);
    ordem.length = 0;
    demo.data = true;
    rerender();
    await result.current.comecar(PLANO);
    expect(ordem).toEqual(["limpar-demo", "iniciar"]);
  });

  it("lê o status do exemplo de novo mesmo com o cache carregado (outra aba pode ter populado)", async () => {
    demo.data = false;
    demo.refetch.mockImplementation(async () => { ordem.push("ler-demo"); return { data: true, error: null }; });
    const { result } = renderHook(() => useComecarImportacao());
    await result.current.comecar(PLANO);
    expect(ordem).toEqual(["ler-demo", "limpar-demo", "iniciar"]);
  });

  it("cache diz que há exemplo, mas o banco não tem mais: não limpa", async () => {
    demo.data = true;
    demo.refetch.mockResolvedValue({ data: false, error: null });
    const { result } = renderHook(() => useComecarImportacao());
    await result.current.comecar(PLANO);
    expect(ordem).toEqual(["iniciar"]);
  });

  it("devolve o limpar do motor", () => {
    const { result } = renderHook(() => useComecarImportacao());
    result.current.limpar();
    expect(motor.limpar).toHaveBeenCalledTimes(1);
  });
});

describe("useComecarImportacao, com um passo antes de iniciar", () => {
  it("roda depois de limpar o exemplo e antes do motor", async () => {
    demo.data = true;
    const antesDeIniciar = vi.fn(async () => { ordem.push("antes"); });
    const { result } = renderHook(() => useComecarImportacao());
    await result.current.comecar(PLANO, { antesDeIniciar });
    expect(ordem).toEqual(["limpar-demo", "antes", "iniciar"]);
  });

  it("se o passo falha, o motor não começa e o erro sobe", async () => {
    const antesDeIniciar = vi.fn(async () => { throw new Error("funil não gravou"); });
    const { result } = renderHook(() => useComecarImportacao());
    await expect(result.current.comecar(PLANO, { antesDeIniciar })).rejects.toThrow("funil não gravou");
    expect(motor.iniciar).not.toHaveBeenCalled();
  });

  it("com o motor rodando, recusa antes do passo", async () => {
    motor.estado = { fase: "rodando", origem: { tipo: "planilha", arquivo: "a.csv" }, feitas: 1, total: 2, importIds: [] };
    const antesDeIniciar = vi.fn(async () => {});
    const { result } = renderHook(() => useComecarImportacao());
    await expect(result.current.comecar(PLANO, { antesDeIniciar })).rejects.toThrow("Já tem uma importação rodando");
    expect(antesDeIniciar).not.toHaveBeenCalled();
  });
});
