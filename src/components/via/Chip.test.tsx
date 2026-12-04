import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Chip } from "./Chip";

/**
 * O Chip do kit: o filtro de alternância (`aria-pressed`), o total no nome do botão (como o
 * Segmentado diz "Todos, 7") e o `testId` no botão, que os e2e usam para achar cada filtro.
 */
describe("Chip", () => {
  it("com aoClicar é um botão de alternância que avisa o clique", () => {
    const aoClicar = vi.fn();
    render(<Chip rotulo="Seg" selecionado aoClicar={aoClicar} />);
    const botao = screen.getByRole("button", { name: "Seg" });
    expect(botao).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(botao);
    expect(aoClicar).toHaveBeenCalledTimes(1);
  });

  it("o total entra no nome do botão, com o ponto do milhar", () => {
    render(<Chip rotulo="Todos" total={7} aoClicar={vi.fn()} selecionado={false} />);
    const botao = screen.getByRole("button", { name: "Todos, 7" });
    expect(botao).toHaveAttribute("aria-pressed", "false");
    expect(botao).toHaveTextContent("Todos7");

    render(<Chip rotulo="Modelos" total={1234} aoClicar={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Modelos, 1.234" })).toHaveTextContent("1.234");
  });

  it("sem total, o nome é só o rótulo (os usos de hoje não mudam)", () => {
    render(<Chip rotulo="Ter" aoClicar={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Ter" })).not.toHaveAttribute("aria-label");
  });

  it("o testId vai no botão; sem aoClicar, no chip", () => {
    const { rerender } = render(<Chip rotulo="Todos" aoClicar={vi.fn()} testId="filtro-todos" />);
    expect(screen.getByTestId("filtro-todos").tagName).toBe("BUTTON");

    rerender(<Chip rotulo="Aplicado" testId="filtro-aplicado" />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.getByTestId("filtro-aplicado")).toHaveTextContent("Aplicado");
  });

  it("removível: o x tem o nome do filtro e avisa", () => {
    const aoRemover = vi.fn();
    render(<Chip rotulo="exemplo.com" aoRemover={aoRemover} />);
    fireEvent.click(screen.getByRole("button", { name: "Remover exemplo.com" }));
    expect(aoRemover).toHaveBeenCalledTimes(1);
  });
});
