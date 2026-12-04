import { describe, expect, it } from "vitest";
import { bloco, lerCss } from "./css";

describe("o ajudante que lê o CSS nos testes", () => {
  const css = ".raiz .guia {\n  a: 1;\n}\n\n.guia {\n  b: 2;\n}\n\n@media (max-width: 899px) {\n  .ponto {\n    c: 3;\n  }\n}\n";

  it("acha a regra com o seletor no começo da linha, não no meio de outro seletor", () => {
    expect(bloco(css, ".guia")).toMatch(/b: 2;/);
    expect(bloco(css, ".guia")).not.toMatch(/a: 1;/);
    expect(bloco(css, ".raiz .guia")).toMatch(/a: 1;/);
  });

  it("acha a regra com recuo, dentro de um @media", () => {
    expect(bloco(css, ".ponto")).toMatch(/c: 3;/);
  });

  it("sem a regra, falha dizendo qual", () => {
    expect(() => bloco(css, ".oculto")).toThrow("sem a regra .oculto");
    // `.guia` não vale por `.guia:hover` nem por `.guiaGrande`.
    expect(() => bloco(".guia:hover {\n  d: 4;\n}\n.guiaGrande {\n  e: 5;\n}\n", ".guia")).toThrow("sem a regra .guia");
  });

  it("lê a folha a partir de src/, sem os comentários", () => {
    const tour = lerCss("components/casca/tour/Tour.module.css");
    expect(tour).toMatch(/\.guia \{/);
    expect(tour).not.toMatch(/\/\*|\*\//);
  });
});
