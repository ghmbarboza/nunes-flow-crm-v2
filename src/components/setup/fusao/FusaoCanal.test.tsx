import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DURACAO_FUSAO_MS, FusaoCanal, afastamento } from "./FusaoCanal";

const matchMediaOriginal = window.matchMedia;

function simularMovimentoReduzido(reduzido: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      matches: reduzido && query.includes("prefers-reduced-motion: reduce"),
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });
}

afterEach(() => {
  Object.defineProperty(window, "matchMedia", { writable: true, configurable: true, value: matchMediaOriginal });
  vi.useRealTimers();
});

const origem = { x: 200, y: 300, tamanho: 96 };

describe("FusaoCanal", () => {
  it("com movimento reduzido termina na hora, no ponto do check, sem cena", () => {
    simularMovimentoReduzido(true);
    const onFim = vi.fn();
    render(<FusaoCanal provedor="zernio" origem={origem} onFim={onFim} />);
    expect(onFim).toHaveBeenCalledTimes(1);
    expect(onFim).toHaveBeenCalledWith(origem);
    expect(screen.queryByTestId("fusao")).toBeNull();
  });

  it("com movimento, passa pelas fases e termina aos 2,44 s", () => {
    simularMovimentoReduzido(false);
    vi.useFakeTimers();
    const onFim = vi.fn();
    render(<FusaoCanal provedor="evolution" origem={origem} onFim={onFim} />);
    const cena = screen.getByTestId("fusao");
    expect(cena).toHaveAttribute("data-fase", "check");
    act(() => void vi.advanceTimersByTime(700));
    expect(cena).toHaveAttribute("data-fase", "separa");
    act(() => void vi.advanceTimersByTime(1300));
    expect(cena).toHaveAttribute("data-fase", "acorda");
    expect(onFim).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(DURACAO_FUSAO_MS));
    expect(onFim).toHaveBeenCalledTimes(1);
  });

  it("o afastamento cabe na tela do celular", () => {
    const perto = afastamento({ x: 195, y: 0, tamanho: 96 }, 390);
    expect(perto).toBeGreaterThanOrEqual(96 * 0.3);
    expect(perto).toBeLessThanOrEqual(96 * 0.56);
  });
});
