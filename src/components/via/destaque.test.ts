import { afterEach, describe, expect, it, vi } from "vitest";
import { CLASSE_DE_DESTAQUE, rolarAteDestaque } from "./destaque";

const original = window.matchMedia;
afterEach(() => {
  window.matchMedia = original;
});

function calmo(ligado: boolean) {
  window.matchMedia = ((consulta: string) => ({
    matches: ligado && consulta === "(prefers-reduced-motion: reduce)",
    media: consulta,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}

describe("rolarAteDestaque", () => {
  it("rola suave até o salvo, só o necessário", () => {
    calmo(false);
    const el = document.createElement("div");
    el.scrollIntoView = vi.fn();
    rolarAteDestaque(el);
    expect(el.scrollIntoView).toHaveBeenCalledWith({ block: "nearest", inline: "nearest", behavior: "smooth" });
  });

  it("sem animação quando a pessoa pede menos movimento", () => {
    calmo(true);
    const el = document.createElement("div");
    el.scrollIntoView = vi.fn();
    rolarAteDestaque(el);
    expect(el.scrollIntoView).toHaveBeenCalledWith({ block: "nearest", inline: "nearest", behavior: "auto" });
  });

  it("sem elemento, não faz nada", () => {
    expect(() => rolarAteDestaque(null)).not.toThrow();
  });

  it("a classe do brilho vem do CSS da Tabela", () => {
    expect(CLASSE_DE_DESTAQUE).toMatch(/destaque/);
  });
});
