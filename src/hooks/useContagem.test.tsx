import { act, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useContagem } from "./useContagem";

function Numero({ alvo }: { alvo: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const valor = useContagem(alvo, ref, 900);
  return (
    <span ref={ref} data-testid="numero">
      {Math.round(valor)}
    </span>
  );
}

const original = { io: globalThis.IntersectionObserver, mm: window.matchMedia };

afterEach(() => {
  globalThis.IntersectionObserver = original.io;
  window.matchMedia = original.mm;
  vi.useRealTimers();
});

/** Um observador que diz "apareceu" assim que observa. */
function comObservadorVisivel() {
  globalThis.IntersectionObserver = class {
    private cb: IntersectionObserverCallback;
    constructor(cb: IntersectionObserverCallback) {
      this.cb = cb;
    }
    observe(el: Element) {
      this.cb([{ isIntersecting: true, target: el } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
    }
    unobserve() {}
    disconnect() {}
    takeRecords() {
      return [];
    }
  } as unknown as typeof IntersectionObserver;
}

function movimento(reduzido: boolean) {
  window.matchMedia = ((q: string) => ({ matches: reduzido && q.includes("reduce"), media: q })) as typeof window.matchMedia;
}

describe("useContagem", () => {
  it("sem IntersectionObserver (como no jsdom), mostra o número final direto", () => {
    globalThis.IntersectionObserver = undefined as unknown as typeof IntersectionObserver;
    movimento(false);
    const { rerender } = render(<Numero alvo={1500} />);
    expect(screen.getByTestId("numero")).toHaveTextContent("1500");
    rerender(<Numero alvo={42} />);
    expect(screen.getByTestId("numero")).toHaveTextContent("42");
  });

  it("com reduzir movimento, mostra o número final direto", () => {
    comObservadorVisivel();
    movimento(true);
    render(<Numero alvo={300} />);
    expect(screen.getByTestId("numero")).toHaveTextContent("300");
  });

  it("com movimento, conta de zero até o número quando aparece, e do valor velho até o novo", () => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] });
    comObservadorVisivel();
    movimento(false);
    const { rerender } = render(<Numero alvo={1000} />);
    expect(Number(screen.getByTestId("numero").textContent)).toBeLessThan(1000);
    act(() => {
      vi.advanceTimersByTime(300);
    });
    const meio = Number(screen.getByTestId("numero").textContent);
    expect(meio).toBeGreaterThan(0);
    expect(meio).toBeLessThan(1000);
    act(() => {
      vi.advanceTimersByTime(800);
    });
    expect(screen.getByTestId("numero")).toHaveTextContent("1000");
    rerender(<Numero alvo={400} />);
    act(() => {
      vi.advanceTimersByTime(100);
    });
    const descendo = Number(screen.getByTestId("numero").textContent);
    expect(descendo).toBeLessThan(1000);
    expect(descendo).toBeGreaterThan(400);
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByTestId("numero")).toHaveTextContent("400");
  });

  it("se o número nunca aparece na tela, ele espera em zero (e não gasta quadro)", () => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] });
    globalThis.IntersectionObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return [];
      }
    } as unknown as typeof IntersectionObserver;
    movimento(false);
    render(<Numero alvo={700} />);
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(screen.getByTestId("numero")).toHaveTextContent("0");
  });

  it("antes de imprimir, pula para o número final", () => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] });
    comObservadorVisivel();
    movimento(false);
    render(<Numero alvo={900} />);
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(Number(screen.getByTestId("numero").textContent)).toBeLessThan(900);
    act(() => {
      window.dispatchEvent(new Event("beforeprint"));
    });
    expect(screen.getByTestId("numero")).toHaveTextContent("900");
  });

  it("desmontar no meio da contagem para o quadro e o observador", () => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] });
    const desligou = vi.fn();
    globalThis.IntersectionObserver = class {
      private cb: IntersectionObserverCallback;
      constructor(cb: IntersectionObserverCallback) {
        this.cb = cb;
      }
      observe(el: Element) {
        this.cb([{ isIntersecting: true, target: el } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
      }
      unobserve() {}
      disconnect() {
        desligou();
      }
      takeRecords() {
        return [];
      }
    } as unknown as typeof IntersectionObserver;
    movimento(false);
    const cancelar = vi.spyOn(window, "cancelAnimationFrame");
    const { unmount } = render(<Numero alvo={500} />);
    act(() => {
      vi.advanceTimersByTime(100);
    });
    unmount();
    expect(cancelar).toHaveBeenCalled();
    expect(desligou).toHaveBeenCalled();
    cancelar.mockRestore();
  });
});

