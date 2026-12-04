import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { abrirNoTopoOuNaAncora, seguirAAncora } from "./rolagem";

// O conteúdo que chega depois da abertura: a seção da âncora ainda não existe (a IA mostra
// o esqueleto antes) ou desce quando o que está acima carrega (a equipe, acima da segurança).
let main: HTMLElement;
let rolou: ReturnType<typeof vi.fn>;
const original = Element.prototype.scrollIntoView;

/** Deixa o MutationObserver do jsdom avisar (ele avisa numa microtarefa). */
const mudancas = () => new Promise<void>((r) => setTimeout(r, 0));

function secao(id: string) {
  const el = document.createElement("section");
  el.id = id;
  return el;
}

beforeEach(() => {
  main = document.createElement("main");
  main.id = "conteudo";
  document.body.appendChild(main);
  rolou = vi.fn();
  Element.prototype.scrollIntoView = rolou;
});
afterEach(() => {
  main.remove();
  Element.prototype.scrollIntoView = original;
  vi.useRealTimers();
});

describe("a âncora espera o conteúdo", () => {
  it("a seção que aparece depois (o esqueleto antes): abre no topo e rola até ela quando chega", async () => {
    main.scrollTop = 300;
    const parar = abrirNoTopoOuNaAncora("#voz-da-agente");
    expect(main.scrollTop).toBe(0);
    expect(rolou).not.toHaveBeenCalled();
    const voz = secao("voz-da-agente");
    main.appendChild(voz);
    await mudancas();
    expect(rolou).toHaveBeenCalled();
    expect(rolou.mock.contexts.at(-1)).toBe(voz);
    parar();
  });

  it("a seção que desce quando a lista acima carrega: rola de novo até ela", async () => {
    const seguranca = secao("seguranca");
    main.appendChild(seguranca);
    const parar = abrirNoTopoOuNaAncora("#seguranca");
    expect(rolou).toHaveBeenCalledTimes(1);
    main.insertBefore(document.createElement("ul"), seguranca);
    await mudancas();
    expect(rolou).toHaveBeenCalledTimes(2);
    expect(rolou.mock.contexts.at(-1)).toBe(seguranca);
    parar();
  });

  it.each(["wheel", "touchstart", "pointerdown", "keydown"])("para quando a pessoa age (%s)", async (gesto) => {
    const parar = seguirAAncora("#seguranca");
    window.dispatchEvent(new Event(gesto));
    main.appendChild(secao("seguranca"));
    await mudancas();
    expect(rolou).not.toHaveBeenCalled();
    parar();
  });

  it("para no teto (uns 2 s)", async () => {
    vi.useFakeTimers();
    const parar = seguirAAncora("#seguranca", 2000);
    vi.advanceTimersByTime(2000);
    vi.useRealTimers();
    main.appendChild(secao("seguranca"));
    await mudancas();
    expect(rolou).not.toHaveBeenCalled();
    parar();
  });

  it("parada pela página (saiu do item, outra âncora): o conteúdo que chega depois não rola", async () => {
    const parar = seguirAAncora("#seguranca");
    parar();
    main.appendChild(secao("seguranca"));
    await mudancas();
    expect(rolou).not.toHaveBeenCalled();
  });

  it("sem âncora: o topo, e nada a seguir", async () => {
    main.scrollTop = 120;
    abrirNoTopoOuNaAncora("");
    expect(main.scrollTop).toBe(0);
    main.appendChild(secao("seguranca"));
    await mudancas();
    expect(rolou).not.toHaveBeenCalled();
  });
});
