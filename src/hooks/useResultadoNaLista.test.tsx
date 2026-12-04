import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { DURACAO_DO_DESTAQUE, ESPERA_MAXIMA, useResultadoNaLista, type Salvo } from "./useResultadoNaLista";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

type R = { id: string; status: string };
type Props = { todos: R[] | undefined; versao: number; filtro: string };

const aviso = vi.fn((r: R | null) => (r ? `Salvo: ${r.id}` : "Salvo."));

/** `todos` vira um array novo a cada render, como o `data ?? []` de quem chama. */
function usar(inicial: Props) {
  return renderHook(
    ({ todos, versao, filtro }: Props) =>
      useResultadoNaLista<R>({
        todos: todos ? [...todos] : undefined,
        versao,
        visiveis: (todos ?? []).filter((r) => filtro === "todos" || r.status === filtro),
        chave: (r) => r.id,
        avisoSeEscondido: aviso,
      }),
    { initialProps: inicial },
  );
}

const salvo = (id: string, criado: boolean, desde = 100): Salvo => ({ id, criado, desde });

beforeEach(() => {
  vi.useFakeTimers();
  vi.mocked(toast.success).mockClear();
  aviso.mockClear();
});
afterEach(() => vi.useRealTimers());

describe("useResultadoNaLista", () => {
  it("lista que já recarregou depois do salvar (mutação que espera o refetch): decide na hora", () => {
    const { result } = usar({ todos: [{ id: "a", status: "lead" }], versao: 150, filtro: "todos" });
    act(() => result.current.marcar(salvo("a", true)));
    expect(result.current.destaque).toBe("a");
    expect(toast.success).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(DURACAO_DO_DESTAQUE));
    expect(result.current.destaque).toBeNull();
  });

  it("salvo que o filtro esconde: avisa, sem destaque", () => {
    const dados = [{ id: "a", status: "cliente" }];
    const { result } = usar({ todos: dados, versao: 150, filtro: "lead" });
    act(() => result.current.marcar(salvo("a", true)));
    expect(result.current.destaque).toBeNull();
    expect(toast.success).toHaveBeenCalledWith("Salvo: a");
    expect(aviso).toHaveBeenCalledWith(dados[0], salvo("a", true));
  });

  it("editado com array novo a cada render: espera a versão passar do salvar, sem decidir com dado velho", () => {
    const { result, rerender } = usar({ todos: [{ id: "a", status: "lead" }], versao: 50, filtro: "lead" });
    act(() => result.current.marcar(salvo("a", false)));
    rerender({ todos: [{ id: "a", status: "lead" }], versao: 50, filtro: "lead" });
    expect(result.current.destaque).toBeNull();
    expect(toast.success).not.toHaveBeenCalled();
    rerender({ todos: [{ id: "a", status: "cliente" }], versao: 160, filtro: "lead" });
    expect(toast.success).toHaveBeenCalledWith("Salvo: a");
    expect(result.current.destaque).toBeNull();
  });

  it("recarga com dados iguais (a mesma lista) também conta, pela versão", () => {
    const dados = [{ id: "a", status: "lead" }];
    const { result, rerender } = usar({ todos: dados, versao: 50, filtro: "todos" });
    act(() => result.current.marcar(salvo("a", false)));
    rerender({ todos: dados, versao: 170, filtro: "todos" });
    expect(result.current.destaque).toBe("a");
  });

  it("sem recarga: decide em 4 s com o que tem", () => {
    const { result } = usar({ todos: [{ id: "a", status: "lead" }], versao: 50, filtro: "todos" });
    act(() => result.current.marcar(salvo("a", false)));
    act(() => vi.advanceTimersByTime(ESPERA_MAXIMA - 1));
    expect(result.current.destaque).toBeNull();
    act(() => vi.advanceTimersByTime(1));
    expect(result.current.destaque).toBe("a");
  });

  it("salvo que não está nem na lista: avisa assim mesmo", () => {
    const { result } = usar({ todos: [], versao: 150, filtro: "todos" });
    act(() => result.current.marcar(salvo("x", true)));
    expect(aviso).toHaveBeenCalledWith(null, salvo("x", true));
    expect(toast.success).toHaveBeenCalledWith("Salvo.");
  });

  it("dois salvos seguidos: os dois são decididos", () => {
    const { result, rerender } = usar({ todos: [{ id: "a", status: "lead" }, { id: "b", status: "cliente" }], versao: 50, filtro: "lead" });
    act(() => {
      result.current.marcar(salvo("a", false));
      result.current.marcar(salvo("b", false));
    });
    rerender({ todos: [{ id: "a", status: "lead" }, { id: "b", status: "cliente" }], versao: 160, filtro: "lead" });
    expect(result.current.destaque).toBe("a");
    expect(toast.success).toHaveBeenCalledWith("Salvo: b");
  });

  it("o mesmo salvo de novo enquanto brilha: apaga e acende, e o relógio recomeça", () => {
    const { result } = usar({ todos: [{ id: "a", status: "lead" }], versao: 150, filtro: "todos" });
    act(() => result.current.marcar(salvo("a", false)));
    expect(result.current.destaque).toBe("a");
    act(() => vi.advanceTimersByTime(2000));
    act(() => result.current.marcar(salvo("a", false)));
    expect(result.current.destaque).toBeNull();
    act(() => vi.advanceTimersByTime(0));
    expect(result.current.destaque).toBe("a");
    act(() => vi.advanceTimersByTime(DURACAO_DO_DESTAQUE - 1));
    expect(result.current.destaque).toBe("a");
    act(() => vi.advanceTimersByTime(1));
    expect(result.current.destaque).toBeNull();
  });
});
