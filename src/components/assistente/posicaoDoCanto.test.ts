import { afterEach, describe, expect, it } from "vitest";
import { centroDoCanto, pontoDoCanto } from "./posicaoDoCanto";

describe("centroDoCanto", () => {
  it("no computador: 42 px da direita e de baixo (52 px a 16 das bordas)", () => {
    expect(centroDoCanto(1280, 800)).toEqual({ x: 1238, y: 758 });
    expect(centroDoCanto(900, 700)).toEqual({ x: 858, y: 658 });
  });

  it("no celular (até 899 px): à direita, acima do dock (bottom 100)", () => {
    expect(centroDoCanto(390, 844)).toEqual({ x: 348, y: 718 });
    expect(centroDoCanto(899, 1000)).toEqual({ x: 857, y: 874 });
  });
});

describe("pontoDoCanto", () => {
  const original = { largura: window.innerWidth, altura: window.innerHeight };
  afterEach(() => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: original.largura });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: original.altura });
    Object.defineProperty(document.documentElement, "clientWidth", { configurable: true, value: 0 });
  });

  it("mede a janela de agora e devolve o tamanho do botão", () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1440 });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 900 });
    expect(pontoDoCanto()).toEqual({ x: 1398, y: 858, tamanho: 52 });
  });

  it("decide celular pelo mesmo teste do CSS (a janela com a barra), não pela largura sem a barra", () => {
    const original = window.matchMedia;
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 905 });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 700 });
    Object.defineProperty(document.documentElement, "clientWidth", { configurable: true, value: 890 });
    try {
      // 905 com a barra: o CSS diz computador, mesmo com 890 sem a barra
      window.matchMedia = ((q: string) => ({ ...original(q), matches: false })) as typeof window.matchMedia;
      expect(pontoDoCanto().y).toBe(700 - 42);
      window.matchMedia = ((q: string) => ({ ...original(q), matches: q === "(max-width: 899px)" })) as typeof window.matchMedia;
      expect(pontoDoCanto().y).toBe(700 - 126);
    } finally {
      window.matchMedia = original;
    }
  });

  it("usa a largura sem a barra de rolagem quando ela existe", () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 1440 });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 900 });
    Object.defineProperty(document.documentElement, "clientWidth", { configurable: true, value: 1425 });
    expect(pontoDoCanto().x).toBe(1425 - 42);
  });
});
