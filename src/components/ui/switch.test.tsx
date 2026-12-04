import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Switch } from "./switch";

// A varredura do hover de 19/11: o interruptor desligado tinha 1,6:1 parado.
describe("Switch", () => {
  it("desligado fica no tom da borda de campo (3,1:1 sobre o branco), e o hover escurece", () => {
    render(<Switch aria-label="Ligar" />);
    const el = screen.getByRole("switch", { name: "Ligar" });
    expect(el).toHaveAttribute("data-state", "unchecked");
    expect(el.className).toContain("data-[state=unchecked]:bg-[color:var(--via-borda-campo)]");
    expect(el.className).toContain("enabled:data-[state=unchecked]:hover:bg-[color:var(--via-tinta-3)]");
    expect(el.className).not.toContain("data-[state=unchecked]:bg-input");
  });
});
