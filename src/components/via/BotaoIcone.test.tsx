import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { bloco, lerCss } from "@/test/css";
import { BotaoIcone } from "./BotaoIcone";

describe("BotaoIcone", () => {
  it("sobre o palco navy, marca o botão para o hover claro do navy (nunca o quadrado claro)", () => {
    const { rerender } = render(<BotaoIcone rotulo="Recolher o menu" variante="discreto" sobrePalco semDica icone={<span />} />);
    const botao = screen.getByRole("button", { name: "Recolher o menu" });
    expect(botao).toHaveAttribute("data-palco");
    expect(botao).toHaveAttribute("data-variante", "discreto");
    rerender(<BotaoIcone rotulo="Recolher o menu" variante="discreto" semDica icone={<span />} />);
    expect(screen.getByRole("button", { name: "Recolher o menu" })).not.toHaveAttribute("data-palco");
  });

  it("o discreto desligado (as setas do Funil) fica sem fundo e com o ícone claro; as outras variantes e o palco seguem iguais", () => {
    const css = lerCss("components/via/BotaoIcone.module.css");
    // O hover do discreto pinta o canvas: o desligado com o mesmo fundo parecia aceso.
    expect(bloco(css, ".botao[data-variante='discreto']:hover:not(:disabled, [aria-busy])")).toContain("background: var(--via-canvas)");
    const discreto = bloco(css, ".botao[data-variante='discreto']:disabled:not([aria-busy])");
    expect(discreto).toContain("background: transparent");
    expect(discreto).toContain("color: var(--via-borda-campo)");
    // Contorno, suave e principal ficam com a regra de todos; o palco, com a dele.
    const todos = bloco(css, ".botao:disabled:not([aria-busy])");
    expect(todos).toContain("background: var(--via-canvas)");
    expect(todos).toContain("color: var(--via-tinta-3)");
    expect(bloco(css, ".botao[data-palco][data-variante]:disabled:not([aria-busy])")).toContain(
      "color: color-mix(in srgb, #ffffff 32%, transparent)",
    );
    render(<BotaoIcone rotulo="Subir a etapa" variante="discreto" disabled semDica icone={<span />} />);
    expect(screen.getByRole("button", { name: "Subir a etapa" })).toBeDisabled();
  });
});
