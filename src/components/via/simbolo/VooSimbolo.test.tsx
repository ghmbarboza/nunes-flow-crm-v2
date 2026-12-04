import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DURACAO_VOO_MS,
  esperarElemento,
  esperarRolagemParar,
  medirSimbolo,
  movimentoReduzido,
  rolarAteEMedir,
  useVooSimbolo,
  VooSimboloProvider,
  type ControleVoo,
} from "./VooSimbolo";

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

function montar() {
  const ref: { atual: ControleVoo | null } = { atual: null };
  function Espiao() {
    ref.atual = useVooSimbolo();
    return null;
  }
  const tela = render(
    <VooSimboloProvider>
      <Espiao />
    </VooSimboloProvider>,
  );
  const viajante = () => document.querySelector<HTMLElement>("[data-voo-simbolo]");
  return { ref, viajante, ...tela };
}

describe("VooSimbolo com movimento reduzido", () => {
  beforeEach(() => simularMovimentoReduzido(true));
  afterEach(() => {
    Object.defineProperty(window, "matchMedia", { writable: true, configurable: true, value: matchMediaOriginal });
  });

  it("detecta o movimento reduzido", () => {
    expect(movimentoReduzido()).toBe(true);
  });

  it("começa sem viajante e com ativo falso", () => {
    const { ref, viajante } = montar();
    expect(ref.atual?.ativo).toBe(false);
    expect(viajante()).toBeNull();
  });

  it("pousar deixa ativo e põe um viajante só, decorativo, no ponto", () => {
    const { ref, viajante } = montar();
    act(() => ref.atual!.pousar({ x: 100, y: 200, tamanho: 96 }, "carregando"));
    expect(ref.atual!.ativo).toBe(true);
    expect(document.querySelectorAll("[data-voo-simbolo]")).toHaveLength(1);
    const el = viajante()!;
    expect(el).toHaveAttribute("aria-hidden", "true");
    expect(el).toHaveAttribute("data-estado", "carregando");
    expect(el.style.left).toBe("100px");
    expect(el.style.top).toBe("200px");
    expect(el.style.width).toBe("96px");
  });

  it("voar resolve na hora e já deixa o viajante no destino", async () => {
    const { ref, viajante } = montar();
    act(() => ref.atual!.pousar({ x: 10, y: 10, tamanho: 40 }));
    await act(async () => {
      await ref.atual!.voar({ x: 300, y: 400, tamanho: 52 }, { estado: "fala" });
    });
    const el = viajante()!;
    expect(el.style.left).toBe("300px");
    expect(el.style.top).toBe("400px");
    expect(el.style.width).toBe("52px");
    expect(el).toHaveAttribute("data-estado", "fala");
  });

  it("mudarEstado troca o estado do viajante", () => {
    const { ref, viajante } = montar();
    act(() => ref.atual!.pousar({ x: 10, y: 10, tamanho: 40 }, "dormindo"));
    act(() => ref.atual!.mudarEstado("check"));
    expect(viajante()).toHaveAttribute("data-estado", "check");
  });

  it("legenda acompanha o viajante e some com null", () => {
    const { ref } = montar();
    act(() => ref.atual!.pousar({ x: 50, y: 50, tamanho: 40 }));
    act(() => ref.atual!.legenda({ titulo: "Preparando o seu espaço", detalhe: "Só um instante" }));
    const legenda = document.querySelector("[data-voo-legenda]");
    expect(legenda).toHaveTextContent("Preparando o seu espaço");
    expect(legenda).toHaveAttribute("aria-hidden", "true");
    act(() => ref.atual!.legenda(null));
    expect(document.querySelector("[data-voo-legenda]")).toBeNull();
  });

  it("soltar também apaga a legenda: o próximo pouso não mostra a velha", () => {
    const { ref } = montar();
    act(() => ref.atual!.pousar({ x: 50, y: 50, tamanho: 40 }));
    act(() => ref.atual!.legenda({ titulo: "Preparando o seu espaço" }));
    act(() => ref.atual!.soltar({ desvanecer: true }));
    act(() => ref.atual!.pousar({ x: 60, y: 60, tamanho: 40 }));
    expect(document.querySelector("[data-voo-legenda]")).toBeNull();
  });

  it("soltar limpa o viajante e volta ativo a falso (também com desvanecer)", () => {
    const { ref, viajante } = montar();
    act(() => ref.atual!.pousar({ x: 10, y: 10, tamanho: 40 }));
    act(() => ref.atual!.soltar());
    expect(ref.atual!.ativo).toBe(false);
    expect(viajante()).toBeNull();

    act(() => ref.atual!.pousar({ x: 10, y: 10, tamanho: 40 }));
    act(() => ref.atual!.soltar({ desvanecer: true }));
    expect(ref.atual!.ativo).toBe(false);
    expect(viajante()).toBeNull();
  });

  it("sem provedor, o controle não faz nada", async () => {
    const ref: { atual: ControleVoo | null } = { atual: null };
    function Solto() {
      ref.atual = useVooSimbolo();
      return null;
    }
    render(<Solto />);
    expect(ref.atual!.ativo).toBe(false);
    ref.atual!.pousar({ x: 1, y: 1, tamanho: 1 });
    await expect(ref.atual!.voar({ x: 2, y: 2, tamanho: 2 })).resolves.toBeUndefined();
    expect(document.querySelector("[data-voo-simbolo]")).toBeNull();
  });
});

describe("VooSimbolo com movimento normal", () => {
  beforeEach(() => {
    simularMovimentoReduzido(false);
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    Object.defineProperty(window, "matchMedia", { writable: true, configurable: true, value: matchMediaOriginal });
  });

  /** Avança o relógio falso dentro do act (timers, quadros e as promessas que eles soltam). */
  async function avancar(ms: number) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  }

  it("voo normal: pinta a partida, vai ao destino e resolve só ao chegar", async () => {
    const { ref, viajante } = montar();
    act(() => ref.atual!.pousar({ x: 10, y: 20, tamanho: 144 }, "dormindo"));
    let chegou = false;
    act(() => {
      void ref.atual!.voar({ x: 300, y: 400, tamanho: 52 }, { estado: "acordada" }).then(() => {
        chegou = true;
      });
    });
    // Antes dos dois quadros, o viajante continua parado na partida.
    expect(viajante()!.style.left).toBe("10px");
    await avancar(120);
    const el = viajante()!;
    expect(el.style.left).toBe("300px");
    expect(el.style.top).toBe("400px");
    expect(el.style.width).toBe("52px");
    expect(el).toHaveAttribute("data-estado", "acordada");
    expect(el.style.transitionDuration.startsWith(`${DURACAO_VOO_MS}ms`)).toBe(true);
    expect(chegou).toBe(false);
    // O voo começou entre 32 e 100 ms (dois quadros ou o timer de reserva).
    await avancar(DURACAO_VOO_MS - 200);
    expect(chegou).toBe(false);
    await avancar(200);
    expect(chegou).toBe(true);
    expect(ref.atual!.ativo).toBe(true);
  });

  it("soltar no meio do voo resolve o voo e tira o viajante", async () => {
    const { ref, viajante } = montar();
    act(() => ref.atual!.pousar({ x: 10, y: 10, tamanho: 96 }));
    let chegou = false;
    act(() => {
      void ref.atual!.voar({ x: 500, y: 500, tamanho: 52 }).then(() => {
        chegou = true;
      });
    });
    await avancar(300);
    expect(chegou).toBe(false);
    act(() => ref.atual!.soltar());
    await avancar(0);
    expect(chegou).toBe(true);
    expect(viajante()).toBeNull();
    expect(ref.atual!.ativo).toBe(false);
  });

  it("soltar nos dois quadros antes do voo: o voo não traz o símbolo de volta", async () => {
    const { ref, viajante } = montar();
    act(() => ref.atual!.pousar({ x: 10, y: 10, tamanho: 96 }));
    let chegou = false;
    act(() => {
      void ref.atual!.voar({ x: 500, y: 500, tamanho: 52 }).then(() => {
        chegou = true;
      });
    });
    act(() => ref.atual!.soltar());
    await avancar(DURACAO_VOO_MS + 200);
    expect(chegou).toBe(true);
    expect(viajante()).toBeNull();
  });

  it("desvanecer: ativo continua verdadeiro nos 200 ms e símbolo e legenda saem juntos", async () => {
    const { ref, viajante } = montar();
    act(() => ref.atual!.pousar({ x: 10, y: 10, tamanho: 40 }));
    act(() => ref.atual!.legenda({ titulo: "Preparando o seu espaço", detalhe: "Conta de Ana criada" }));
    const classesSimbolo = viajante()!.className.split(" ").length;
    const classesLegenda = document.querySelector("[data-voo-legenda]")!.className.split(" ").length;
    act(() => ref.atual!.soltar({ desvanecer: true }));
    expect(ref.atual!.ativo).toBe(true);
    expect(viajante()).not.toBeNull();
    const legenda = document.querySelector("[data-voo-legenda]")!;
    expect(legenda).not.toBeNull();
    // As duas classes de saída entram no mesmo quadro (símbolo `some`, legenda `sai`).
    expect(viajante()!.className.split(" ").length).toBe(classesSimbolo + 1);
    expect(legenda.className.split(" ").length).toBe(classesLegenda + 1);
    await avancar(150);
    expect(ref.atual!.ativo).toBe(true);
    await avancar(60);
    expect(ref.atual!.ativo).toBe(false);
    expect(viajante()).toBeNull();
    expect(document.querySelector("[data-voo-legenda]")).toBeNull();
    // O próximo pouso não traz a legenda velha.
    act(() => ref.atual!.pousar({ x: 20, y: 20, tamanho: 40 }));
    expect(document.querySelector("[data-voo-legenda]")).toBeNull();
  });

  it("soltar apaga a legenda na hora", () => {
    const { ref } = montar();
    act(() => ref.atual!.pousar({ x: 10, y: 10, tamanho: 40 }));
    act(() => ref.atual!.legenda({ titulo: "Preparando o seu espaço" }));
    act(() => ref.atual!.soltar());
    act(() => ref.atual!.pousar({ x: 20, y: 20, tamanho: 40 }));
    expect(document.querySelector("[data-voo-legenda]")).toBeNull();
  });

  it("voar sem pousar antes não faz nada", async () => {
    const { ref, viajante } = montar();
    let chegou = false;
    act(() => {
      void ref.atual!.voar({ x: 300, y: 300, tamanho: 52 }).then(() => {
        chegou = true;
      });
    });
    await avancar(0);
    expect(chegou).toBe(true);
    expect(viajante()).toBeNull();
    expect(ref.atual!.ativo).toBe(false);
  });

  it("desmontar o provedor no meio do voo não deixa o voo pendurado", async () => {
    const { ref, unmount } = montar();
    act(() => ref.atual!.pousar({ x: 10, y: 10, tamanho: 96 }));
    let chegou = false;
    const voo = ref.atual!;
    act(() => {
      void voo.voar({ x: 500, y: 500, tamanho: 52 }).then(() => {
        chegou = true;
      });
    });
    await avancar(200);
    expect(chegou).toBe(false);
    unmount();
    await avancar(0);
    expect(chegou).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("esperarRolagemParar respeita o limite mesmo sem quadros (aba oculta)", async () => {
    const raf = window.requestAnimationFrame;
    window.requestAnimationFrame = (() => 0) as typeof window.requestAnimationFrame;
    try {
      let pronto = false;
      void esperarRolagemParar(300).then(() => {
        pronto = true;
      });
      await vi.advanceTimersByTimeAsync(200);
      expect(pronto).toBe(false);
      await vi.advanceTimersByTimeAsync(200);
      expect(pronto).toBe(true);
    } finally {
      window.requestAnimationFrame = raf;
    }
  });

  it("o voo segue mesmo sem quadros (aba oculta)", async () => {
    const raf = window.requestAnimationFrame;
    window.requestAnimationFrame = (() => 0) as typeof window.requestAnimationFrame;
    try {
      const { ref, viajante } = montar();
      act(() => ref.atual!.pousar({ x: 10, y: 10, tamanho: 96 }));
      let chegou = false;
      act(() => {
        void ref.atual!.voar({ x: 500, y: 500, tamanho: 52 }).then(() => {
          chegou = true;
        });
      });
      await avancar(120);
      expect(viajante()!.style.left).toBe("500px");
      await avancar(DURACAO_VOO_MS);
      expect(chegou).toBe(true);
    } finally {
      window.requestAnimationFrame = raf;
    }
  });
});

describe("helpers de medida", () => {
  it("não quebram sem elemento", async () => {
    expect(medirSimbolo(null)).toBeNull();
    expect(medirSimbolo(undefined)).toBeNull();
    expect(medirSimbolo("nao-existe")).toBeNull();
    await expect(esperarElemento("nao-existe", 40)).resolves.toBeNull();
    await expect(esperarRolagemParar(40)).resolves.toBeUndefined();
    await expect(rolarAteEMedir("nao-existe")).resolves.toBeNull();
    await expect(rolarAteEMedir(null)).resolves.toBeNull();
  });

  it("medirSimbolo devolve o centro e o lado de um elemento", () => {
    const el = document.createElement("div");
    el.id = "alvo-medida";
    el.getBoundingClientRect = () =>
      ({ left: 20, top: 40, width: 60, height: 60, right: 80, bottom: 100, x: 20, y: 40, toJSON: () => ({}) }) as DOMRect;
    document.body.appendChild(el);
    expect(medirSimbolo("alvo-medida")).toEqual({ x: 50, y: 70, tamanho: 60 });
    el.remove();
  });
});
