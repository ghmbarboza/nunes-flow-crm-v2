import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CAMINHOS_VIA, LUGAR_VIA } from "@/components/via/simbolo";
import { Marca } from "./Marca";

describe("Marca", () => {
  it("mostra a assinatura do kit (o arquivo logo.svg)", () => {
    render(<Marca />);
    const img = screen.getByTestId("marca");
    expect(img.tagName).toBe("IMG");
    expect(img).toHaveAttribute("src", "/brand/logo.svg");
    expect(img).toHaveAttribute("alt", "Viver de IA");
  });

  it("se o arquivo não carrega, fica o VIA do kit no quadrado navy, com o nome", () => {
    render(<Marca testId="setup-marca" />);
    fireEvent.error(screen.getByTestId("setup-marca"));
    const reserva = screen.getByTestId("setup-marca");
    expect(reserva.tagName).toBe("DIV");
    expect(reserva).toHaveTextContent("Viver de IA");
    // A letra "V" sozinha saiu: o desenho é o VIA, em caminhos.
    expect(reserva.textContent).toBe("Viver de IA");
    const via = screen.getByTestId("setup-marca-via");
    expect(via.querySelector(":scope > g")).toHaveAttribute("transform", LUGAR_VIA);
    expect([...via.querySelectorAll("path")].map((p) => p.getAttribute("d"))).toEqual([...CAMINHOS_VIA]);
    expect(via).toHaveAttribute("fill", "currentColor");
    expect(via.parentElement).toHaveClass("bg-via-navy", "text-white", "rounded-xl");
    expect(via.parentElement).toHaveAttribute("aria-hidden");
  });
});
