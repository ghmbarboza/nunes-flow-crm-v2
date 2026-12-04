import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { bloco, lerCss } from "@/test/css";
import { Campo } from "./Campo";

describe("Campo", () => {
  it("rótulo ligado ao campo, e a dica como descrição", () => {
    render(<Campo id="fone" rotulo="Telefone" dica="Com o DDD." />);
    expect(screen.getByLabelText("Telefone")).toHaveAccessibleDescription("Com o DDD.");
  });

  it("esticado pela grade (o vizinho tem dica), o campo não cresce: o conteúdo fica no alto", () => {
    expect(bloco(lerCss("components/via/Campo.module.css"), ".campo")).toContain("align-content: start");
  });
});

describe("classesCampo.gatilho (o SelectTrigger de formulário)", () => {
  const css = () => lerCss("components/via/Campo.module.css");

  it("tem a caixa do campo: altura, borda, canto, fundo, letra e recuo", () => {
    const regra = bloco(css(), ".gatilho.gatilho");
    for (const d of [
      "height: var(--via-controle-campo)",
      "border: 1px solid var(--via-borda-campo)",
      "border-radius: var(--via-r-controle)",
      "background: var(--via-branco)",
      "color: var(--via-tinta)",
      "font-size: var(--via-fs-campo)",
      "padding: 0 var(--via-esp-4) 0 var(--via-esp-5)",
      "text-align: left",
    ]) {
      expect(regra, d).toContain(d);
    }
    // O mesmo recuo e a mesma borda da caixa do Campo.
    expect(bloco(css(), ".caixa")).toContain("padding: 0 var(--via-esp-5)");
    expect(bloco(css(), ".caixa")).toContain("border: 1px solid var(--via-borda-campo)");
  });

  it("o texto escolhido fica à esquerda, numa linha, cortado com reticências", () => {
    const regra = bloco(css(), ".gatilho.gatilho > span");
    for (const d of ["text-align: left", "white-space: nowrap", "text-overflow: ellipsis", "overflow: hidden", "min-width: 0"]) {
      expect(regra, d).toContain(d);
    }
  });

  it("vai exportada no kit", async () => {
    const { classesCampo } = await import("./Campo");
    expect(classesCampo.gatilho).toBeTruthy();
  });
});
