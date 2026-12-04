import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Deal } from "@/hooks/useDeals";
import { DealCard } from "./DealCard";

const NEGOCIO = {
  id: "d1", title: "Plano anual", value: 1200, currency: "BRL", status: "open",
  contact: null, company: null, ai_close_probability: null,
} as unknown as Deal;

function montar() {
  render(<DealCard deal={NEGOCIO} onClick={vi.fn()} onDragStart={vi.fn()} onDragEnd={vi.fn()} isDragging={false} />);
  return screen.getByTestId("deal-card");
}

describe("DealCard", () => {
  it("o ícone de arrastar vem depois do título, e o título alinha com o valor", () => {
    const cartao = montar();
    const titulo = screen.getByText("Plano anual");
    const arrastar = screen.getByTestId("deal-card-arrastar");
    expect(titulo.compareDocumentPosition(arrastar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Nada antes do título na linha dele.
    expect(titulo.previousElementSibling).toBeNull();
    expect(cartao).toContainElement(arrastar);
  });

  it("no celular (sem hover), o ícone de arrastar não aparece", () => {
    montar();
    expect(screen.getByTestId("deal-card-arrastar").getAttribute("class")).toContain("[@media(hover:none)]:hidden");
  });

  it("tem o retorno de hover e o anel de foco do kit", () => {
    expect(montar().className).toMatch(/cartao/);
    const css = readFileSync(resolve(__dirname, "DealCard.module.css"), "utf8");
    expect(css).toMatch(/\.cartao:hover \{[^}]*box-shadow: var\(--via-sombra-flutuante\);/);
    expect(css).toMatch(/\.cartao:focus-visible \{[^}]*box-shadow: var\(--via-anel\)/);
  });
});
