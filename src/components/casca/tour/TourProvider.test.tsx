import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TourProvider, chaveTourVisto, useTour } from "./TourProvider";

const auth = vi.hoisted(() => ({ user: { id: "u1" } as { id: string } | null }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));

let controle: ReturnType<typeof useTour>;
function Espiao() {
  controle = useTour();
  return <span data-testid="estado">{`${controle.ativo}|${controle.visto}|${controle.origem}|${controle.guia}`}</span>;
}

function montar() {
  return render(
    <TourProvider>
      <Espiao />
    </TourProvider>,
  );
}

beforeEach(() => {
  auth.user = { id: "u1" };
  window.localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("TourProvider", () => {
  it("lê o visto da pessoa no localStorage", () => {
    window.localStorage.setItem(chaveTourVisto("u1"), "1");
    montar();
    expect(screen.getByTestId("estado")).toHaveTextContent("false|true|null|livre");
  });

  it("encerrar grava o visto em via:tour-visto:{userId}", () => {
    montar();
    expect(controle.visto).toBe(false);
    act(() => controle.iniciar());
    expect(screen.getByTestId("estado")).toHaveTextContent("true|false|pedido|livre");
    act(() => controle.encerrar());
    expect(window.localStorage.getItem("via:tour-visto:u1")).toBe("1");
    expect(screen.getByTestId("estado")).toHaveTextContent("false|true|null|livre");
  });

  it("na chegada o guia nasce oculto, aparece e é liberado", () => {
    montar();
    act(() => controle.iniciar({ chegada: true }));
    expect(screen.getByTestId("estado")).toHaveTextContent("true|false|chegada|oculto");
    act(() => controle.revelarGuia());
    expect(controle.guia).toBe("casa");
    act(() => controle.liberarGuia());
    expect(controle.guia).toBe("livre");
  });

  it("sem localStorage não quebra (try/catch)", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("bloqueado");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("bloqueado");
    });
    montar();
    expect(controle.visto).toBe(false);
    act(() => controle.iniciar());
    act(() => controle.encerrar());
    expect(controle.visto).toBe(true);
  });

  it("trocar de conta relê o visto e tira o tour da tela", () => {
    window.localStorage.setItem(chaveTourVisto("u2"), "1");
    const { rerender } = montar();
    act(() => controle.iniciar());
    auth.user = { id: "u2" };
    rerender(
      <TourProvider>
        <Espiao />
      </TourProvider>,
    );
    expect(screen.getByTestId("estado")).toHaveTextContent("false|true|null|livre");
  });
});
