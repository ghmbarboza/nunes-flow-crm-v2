import { describe, expect, it } from "vitest";
import { clipCheio, clipOlho, clipSimbolo, FOLGA_DISCO, insetBalao, ladoDoDisco, ladoMinimoQuadrado, RAIO_QUADRADO } from "./movimento";

/** O canto do cartão (centrado) está dentro do quadrado arredondado com a folga? */
function cabe(L: number, w: number, h: number, folga = FOLGA_DISCO / 2) {
  const a = w / 2;
  const b = h / 2;
  if (a > L / 2 - folga + 0.01 || b > L / 2 - folga + 0.01) return false;
  const c = L / 2 - RAIO_QUADRADO * L;
  if (a <= c || b <= c) return true;
  return Math.hypot(a - c, b - c) <= RAIO_QUADRADO * L - folga + 0.01;
}

describe("o quadrado gigante do palco", () => {
  it("o lado mínimo guarda o cartão inteiro, com a folga, mesmo nos cantos arredondados", () => {
    for (const [w, h] of [
      [424, 560],
      [358, 640],
      [424, 420],
      [300, 900],
    ]) {
      const L = ladoMinimoQuadrado({ largura: w, altura: h });
      expect(cabe(L, w, h)).toBe(true);
      expect(cabe(L - 4, w, h)).toBe(false);
    }
  });

  it("no computador o quadrado é 86% da altura; no celular passa da largura", () => {
    const pc = ladoDoDisco({ largura: 1440, altura: 900 }, { largura: 424, altura: 560 }, { larguraRef: 0, alturaRef: 0 });
    expect(pc.lado).toBe(774);
    const cel = ladoDoDisco({ largura: 390, altura: 844 }, { largura: 358, altura: 600 }, { larguraRef: 0, alturaRef: 0 });
    expect(cel.lado).toBeGreaterThan(390);
    expect(cel.lado).toBeLessThanOrEqual(780);
    // O teclado abre (a altura cai com a mesma largura): o quadrado não encolhe.
    const teclado = ladoDoDisco({ largura: 390, altura: 500 }, { largura: 358, altura: 600 }, cel);
    expect(teclado.lado).toBe(cel.lado);
  });

  it("em tela larga o cartão encolhe até o símbolo: um quadrado de 96 px no centro dele, com o raio de 30%", () => {
    // Um cartão de 424 x 520: sobram 164 de cada lado e 212 em cima e embaixo.
    expect(clipSimbolo({ width: 424, height: 520 })).toBe("inset(212.0px 164.0px 212.0px 164.0px round 28.8px 28.8px 28.8px 28.8px)");
    // Outro lado, outro raio: sempre 30% dele.
    expect(clipSimbolo({ width: 400, height: 400 }, 200)).toBe("inset(100.0px 100.0px 100.0px 100.0px round 60.0px 60.0px 60.0px 60.0px)");
  });

  it("o cartão aberto é o balão: três cantos de painel e o de baixo à esquerda apertado", () => {
    expect(clipCheio()).toBe("inset(0.0px 0.0px 0.0px 0.0px round 28.0px 28.0px 28.0px 8.0px)");
    expect(insetBalao(1, 2, 3, -4, [10, 10, 10, 2])).toBe("inset(1.0px 2.0px 3.0px 0.0px round 10.0px 10.0px 10.0px 2.0px)");
  });

  it("o balão pequeno fica em cima do olho fechado do quadrado", () => {
    // Cartão 400×400 centrado num quadrado de 800: o olho vai de 28,5% a 71,5% (x) e 50,5% a 65,5% (y).
    const clip = clipOlho({ width: 400, height: 400 }, 800);
    expect(clip).toBe("inset(204.0px 28.0px 76.0px 28.0px round 60.0px 60.0px 60.0px 17.1px)");
  });
});
