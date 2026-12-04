import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ATRIBUTO_DA_CAMADA } from "./alvos";
import {
  CAMADA_DO_CURSOR, CursorDaAssistente, DURACAO_CURTA_MS, DURACAO_MAX_MS, DURACAO_MIN_MS, FOLGA_DA_BORDA, ONDA_MS,
  type PropsCursorDaAssistente,
} from "./CursorDaAssistente";

/** Um substituto mínimo da Web Animations (o jsdom não tem Element.animate). */
interface AnimacaoFalsa {
  el: Element;
  quadros: Keyframe[];
  opcoes: KeyframeAnimationOptions;
  currentTime: number;
  cancel: ReturnType<typeof vi.fn>;
  finished: Promise<unknown>;
  terminar: () => Promise<void>;
}

let animacoes: AnimacaoFalsa[] = [];
const animateOriginal = (Element.prototype as { animate?: unknown }).animate;

function instalarAnimate() {
  (Element.prototype as unknown as { animate: unknown }).animate = function (
    this: Element, quadros: Keyframe[], opcoes: KeyframeAnimationOptions,
  ) {
    let ok: (v: unknown) => void = () => {};
    const finished = new Promise((r) => {
      ok = r;
    });
    const anim: AnimacaoFalsa = {
      el: this, quadros, opcoes, currentTime: 0, cancel: vi.fn(), finished,
      terminar: async () => {
        ok(anim);
        await act(async () => {
          await Promise.resolve();
        });
      },
    };
    animacoes.push(anim);
    return anim;
  };
}

const ponto = () => screen.getByTestId("cursor-ponto");
const doCursor = () => animacoes.filter((a) => a.el === ponto());

const base: PropsCursorDaAssistente = {
  posicao: null, movimento: 0, legenda: null, clique: 0, celular: false, movimentoReduzido: false,
};

beforeEach(() => {
  animacoes = [];
  instalarAnimate();
});

afterEach(() => {
  vi.useRealTimers();
  if (animateOriginal) (Element.prototype as { animate?: unknown }).animate = animateOriginal;
  else delete (Element.prototype as { animate?: unknown }).animate;
});

describe("CursorDaAssistente: a camada", () => {
  it("fica numa camada fixa própria, acima do brilho, sem pegar clique e fora do leitor de tela", () => {
    render(<div id="app"><CursorDaAssistente {...base} /></div>);
    const camada = screen.getByTestId("cursor-da-assistente");
    expect(camada.parentElement).toBe(document.body);
    expect(camada.style.zIndex).toBe(String(CAMADA_DO_CURSOR));
    expect(camada.style.pointerEvents).toBe("none");
    expect(camada).toHaveAttribute("aria-hidden", "true");
    expect(camada).toHaveAttribute(ATRIBUTO_DA_CAMADA);
  });

  it("no computador a seta, no celular o círculo de toque", () => {
    const { rerender } = render(<CursorDaAssistente {...base} />);
    expect(ponto().querySelector("[data-forma]")).toHaveAttribute("data-forma", "seta");
    expect(ponto().querySelector("svg path")).not.toBeNull();
    rerender(<CursorDaAssistente {...base} celular />);
    expect(ponto().querySelector("[data-forma]")).toHaveAttribute("data-forma", "toque");
    expect(ponto().querySelector("svg")).toBeNull();
  });
});

describe("CursorDaAssistente: o movimento", () => {
  it("sai de casa numa curva só de transform, em menos de 1 s, e chama aoChegar uma vez no fim", async () => {
    const aoChegar = vi.fn();
    const { rerender } = render(<CursorDaAssistente {...base} aoChegar={aoChegar} />);
    rerender(<CursorDaAssistente {...base} aoChegar={aoChegar} posicao={{ x: 200, y: 150 }} movimento={1} />);
    expect(ponto()).toHaveAttribute("data-visivel", "true");
    const [anim] = doCursor();
    expect(anim).toBeDefined();
    expect(anim.quadros.every((q) => Object.keys(q).join() === "transform")).toBe(true);
    // Sai do botão da assistente (centroDoCanto numa janela de 1024 × 768).
    expect(anim.quadros[0].transform).toBe("translate3d(982.0px, 726.0px, 0)");
    expect(anim.quadros[anim.quadros.length - 1].transform).toBe("translate3d(200.0px, 150.0px, 0)");
    // Uma curva: o meio não fica na reta entre a casa e o destino.
    const meio = anim.quadros[Math.floor(anim.quadros.length / 2)].transform as string;
    const [mx, my] = meio.match(/-?[\d.]+/g)!.slice(1, 3).map(Number);
    const naReta = 726 + ((mx - 982) * (150 - 726)) / (200 - 982);
    expect(Math.abs(my - naReta)).toBeGreaterThan(20);
    expect(anim.opcoes.duration).toBeGreaterThanOrEqual(DURACAO_MIN_MS);
    expect(anim.opcoes.duration).toBeLessThanOrEqual(DURACAO_MAX_MS);
    expect(aoChegar).not.toHaveBeenCalled();
    await anim.terminar();
    expect(aoChegar).toHaveBeenCalledTimes(1);
    expect(aoChegar).toHaveBeenCalledWith(1);
    expect(ponto().style.transform).toBe("translate3d(200.0px, 150.0px, 0)");
  });

  it("o movimento interrompido por outro não chama aoChegar", async () => {
    const aoChegar = vi.fn();
    const { rerender } = render(<CursorDaAssistente {...base} aoChegar={aoChegar} />);
    rerender(<CursorDaAssistente {...base} aoChegar={aoChegar} posicao={{ x: 200, y: 150 }} movimento={1} />);
    const [primeira] = doCursor();
    primeira.currentTime = 100;
    rerender(<CursorDaAssistente {...base} aoChegar={aoChegar} posicao={{ x: 600, y: 400 }} movimento={2} />);
    expect(primeira.cancel).toHaveBeenCalled();
    const segunda = doCursor()[1];
    // A segunda sai de onde a primeira estava (no meio do caminho), não do destino velho.
    expect(segunda.quadros[0].transform).not.toBe("translate3d(200.0px, 150.0px, 0)");
    await primeira.terminar();
    expect(aoChegar).not.toHaveBeenCalled();
    await segunda.terminar();
    expect(aoChegar).toHaveBeenCalledTimes(1);
    expect(aoChegar).toHaveBeenCalledWith(2);
  });

  it("com movimento reduzido, salta sem curva e chega na hora", () => {
    const aoChegar = vi.fn();
    const { rerender } = render(<CursorDaAssistente {...base} movimentoReduzido aoChegar={aoChegar} />);
    rerender(<CursorDaAssistente {...base} movimentoReduzido aoChegar={aoChegar} posicao={{ x: 300, y: 200 }} movimento={1} />);
    expect(doCursor()).toHaveLength(0);
    expect(ponto().style.transform).toBe("translate3d(300.0px, 200.0px, 0)");
    expect(aoChegar).toHaveBeenCalledWith(1);
  });

  it("o ajuste curto (quem acompanha a rolagem) anda reto e rápido, e chega", async () => {
    const aoChegar = vi.fn();
    const { rerender } = render(<CursorDaAssistente {...base} aoChegar={aoChegar} />);
    rerender(<CursorDaAssistente {...base} aoChegar={aoChegar} posicao={{ x: 200, y: 150 }} movimento={1} />);
    await doCursor()[0].terminar();
    rerender(<CursorDaAssistente {...base} aoChegar={aoChegar} posicao={{ x: 200, y: 260, curto: true }} movimento={2} />);
    const curto = doCursor()[1];
    expect(curto.opcoes.duration).toBe(DURACAO_CURTA_MS);
    expect(curto.quadros.map((q) => q.transform)).toEqual(["translate3d(200.0px, 150.0px, 0)", "translate3d(200.0px, 260.0px, 0)"]);
    await curto.terminar();
    expect(aoChegar).toHaveBeenLastCalledWith(2);
  });

  it("posição null: volta para casa e some", async () => {
    const aoChegar = vi.fn();
    const { rerender } = render(<CursorDaAssistente {...base} aoChegar={aoChegar} />);
    rerender(<CursorDaAssistente {...base} aoChegar={aoChegar} posicao={{ x: 200, y: 150 }} movimento={1} />);
    await doCursor()[0].terminar();
    rerender(<CursorDaAssistente {...base} aoChegar={aoChegar} posicao={null} movimento={2} />);
    const volta = doCursor()[1];
    expect(volta.quadros[volta.quadros.length - 1].transform).toBe("translate3d(982.0px, 726.0px, 0)");
    expect(ponto()).toHaveAttribute("data-visivel", "true");
    await volta.terminar();
    expect(ponto()).toHaveAttribute("data-visivel", "false");
    expect(aoChegar).toHaveBeenLastCalledWith(2);
  });
});

describe("CursorDaAssistente: a legenda", () => {
  const larguraOriginal = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth");
  const alturaOriginal = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetHeight");
  let largura = 200;
  beforeEach(() => {
    largura = 200;
    Object.defineProperty(HTMLElement.prototype, "offsetWidth", { configurable: true, get: () => largura });
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", { configurable: true, get: () => 30 });
  });
  afterEach(() => {
    if (larguraOriginal) Object.defineProperty(HTMLElement.prototype, "offsetWidth", larguraOriginal);
    if (alturaOriginal) Object.defineProperty(HTMLElement.prototype, "offsetHeight", alturaOriginal);
  });

  // A janela do jsdom: 1024 × 768.
  const props = (x: number, y: number, movimento: number, legenda = "Foi isto?", celular = false) => (
    <CursorDaAssistente {...base} movimentoReduzido celular={celular} legenda={legenda} posicao={{ x, y }} movimento={movimento} />
  );
  const leftNaJanela = (x: number) => x + parseFloat(screen.getByTestId("cursor-legenda").style.left);

  it("cabe na janela: à direita, à esquerda perto da borda, e o left nunca sai das folgas", () => {
    const { rerender } = render(<CursorDaAssistente {...base} />);
    const legenda = screen.getByTestId("cursor-legenda");
    rerender(props(100, 100, 1));
    expect(leftNaJanela(100)).toBe(126);
    rerender(props(900, 100, 2));
    expect(legenda).toHaveAttribute("data-lado", "esquerda");
    expect(leftNaJanela(900)).toBe(690);
    // Virada para a esquerda, sairia pela borda esquerda: fica na folga.
    largura = 900;
    rerender(props(150, 100, 3, "Uma legenda larga"));
    expect(leftNaJanela(150)).toBe(FOLGA_DA_BORDA);
    largura = 1100;
    rerender(props(100, 100, 4, "Um texto bem longo que não cabe na janela"));
    expect(leftNaJanela(100)).toBe(FOLGA_DA_BORDA);
    largura = 600;
    rerender(props(1000, 100, 5, "Outro texto comprido, perto da borda direita"));
    const left = leftNaJanela(1000);
    expect(left).toBeGreaterThanOrEqual(FOLGA_DA_BORDA);
    expect(left + 600).toBeLessThanOrEqual(1024 - FOLGA_DA_BORDA);
  });

  it("perto do pé da tela, a legenda vira para cima", () => {
    const { rerender } = render(<CursorDaAssistente {...base} />);
    const legenda = screen.getByTestId("cursor-legenda");
    rerender(props(100, 100, 1));
    expect(legenda).toHaveAttribute("data-vertical", "baixo");
    expect(legenda.style.top).toBe("22px");
    rerender(props(100, 740, 2));
    expect(legenda).toHaveAttribute("data-vertical", "cima");
    expect(legenda.style.top).toBe("-40px");
  });

  it("no celular, a legenda do Aplicar e do Salvar diz tocar", () => {
    const { rerender } = render(<CursorDaAssistente {...base} />);
    const legenda = screen.getByTestId("cursor-legenda");
    rerender(props(100, 100, 1, "É só clicar para aplicar", true));
    expect(legenda).toHaveTextContent("É só tocar em Aplicar");
    rerender(props(100, 100, 2, "É só clicar para salvar", true));
    expect(legenda).toHaveTextContent("É só tocar em Salvar fato");
    rerender(props(100, 100, 3, "É só clicar para aplicar", false));
    expect(legenda).toHaveTextContent("É só clicar para aplicar");
  });

  it("mostra o texto ao lado do cursor e vira para a esquerda perto da borda direita", () => {
    const { rerender } = render(<CursorDaAssistente {...base} />);
    const legenda = screen.getByTestId("cursor-legenda");
    expect(legenda).toHaveAttribute("data-visivel", "false");
    rerender(<CursorDaAssistente {...base} movimentoReduzido legenda="Foi isto?" posicao={{ x: 100, y: 100 }} movimento={1} />);
    expect(legenda).toHaveTextContent("Foi isto?");
    expect(legenda).toHaveAttribute("data-visivel", "true");
    expect(legenda).toHaveAttribute("data-lado", "direita");
    // 900 + 26 + 200 passa de 1024 − 12: a legenda vai para a esquerda.
    rerender(<CursorDaAssistente {...base} movimentoReduzido legenda="Foi isto?" posicao={{ x: 900, y: 100 }} movimento={2} />);
    expect(legenda).toHaveAttribute("data-lado", "esquerda");
    rerender(<CursorDaAssistente {...base} movimentoReduzido legenda={null} posicao={{ x: 900, y: 100 }} movimento={2} />);
    expect(legenda).toHaveAttribute("data-visivel", "false");
  });
});

describe("CursorDaAssistente: a onda do clique", () => {
  it("cada clique novo mostra a onda ciano, animada só em transform e opacidade", async () => {
    const { rerender } = render(<CursorDaAssistente {...base} movimentoReduzido />);
    rerender(<CursorDaAssistente {...base} movimentoReduzido posicao={{ x: 300, y: 200 }} movimento={1} />);
    rerender(<CursorDaAssistente {...base} movimentoReduzido posicao={{ x: 300, y: 200 }} movimento={1} clique={1} />);
    // Com movimento reduzido, a onda aparece parada.
    expect(document.querySelectorAll("[data-onda]")).toHaveLength(1);
    expect(animacoes.filter((a) => (a.el as HTMLElement).hasAttribute("data-onda"))).toHaveLength(0);

    rerender(<CursorDaAssistente {...base} posicao={{ x: 300, y: 200 }} movimento={1} clique={2} />);
    const ondas = animacoes.filter((a) => (a.el as HTMLElement).hasAttribute("data-onda"));
    expect(ondas).toHaveLength(1);
    expect(ondas[0].opcoes.duration).toBe(ONDA_MS);
    expect(ondas[0].quadros.every((q) => Object.keys(q).sort().join() === "opacity,transform")).toBe(true);
    expect(ondas[0].quadros[0].transform).toContain("translate3d(300.0px, 200.0px, 0)");
  });

  it("com movimento reduzido, a onda sai sozinha depois de ONDA_MS", () => {
    vi.useFakeTimers();
    const { rerender } = render(<CursorDaAssistente {...base} movimentoReduzido />);
    rerender(<CursorDaAssistente {...base} movimentoReduzido posicao={{ x: 10, y: 10 }} movimento={1} />);
    rerender(<CursorDaAssistente {...base} movimentoReduzido posicao={{ x: 10, y: 10 }} movimento={1} clique={1} />);
    expect(document.querySelectorAll("[data-onda]")).toHaveLength(1);
    act(() => {
      vi.advanceTimersByTime(ONDA_MS + 1);
    });
    expect(document.querySelectorAll("[data-onda]")).toHaveLength(0);
  });
});
