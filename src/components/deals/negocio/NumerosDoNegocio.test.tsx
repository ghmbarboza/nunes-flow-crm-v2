import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { NumerosDoNegocio } from "./NumerosDoNegocio";
import type { Numero } from "./resumo";

const numeros: Numero[] = [
  { id: "ultimo_contato", rotulo: "Último contato", valor: "Há 5 dias", apoio: "15 de nov.", alerta: true },
  { id: "atrasadas", rotulo: "Atrasadas", valor: "0", apoio: "2 pendentes", alerta: false },
  { id: "na_etapa", rotulo: "Na etapa", valor: "4 dias", apoio: "Negociação", alerta: false },
  { id: "chance", rotulo: "Chance de fechar", valor: "60%", apoio: "pela etapa", alerta: false },
  { id: "origem", rotulo: "Origem", valor: "Indicação", apoio: null, alerta: false },
];

describe("NumerosDoNegocio", () => {
  it("um bloco por número, na ordem, com rótulo, valor e apoio", () => {
    render(<NumerosDoNegocio numeros={numeros} pronto falhou={false} />);
    const faixa = screen.getByTestId("negocio-numeros");
    expect(faixa.tagName).toBe("DL");
    const blocos = Array.from(faixa.children) as HTMLElement[];
    expect(blocos.map((b) => b.getAttribute("data-testid"))).toEqual([
      "numero-ultimo_contato",
      "numero-atrasadas",
      "numero-na_etapa",
      "numero-chance",
      "numero-origem",
    ]);
    const chance = screen.getByTestId("numero-chance");
    expect(within(chance).getByText("Chance de fechar").tagName).toBe("DT");
    expect(within(chance).getByText("60%").tagName).toBe("DD");
    expect(within(chance).getByText("pela etapa")).toBeInTheDocument();
    // Sem apoio, só o valor.
    expect(screen.getByTestId("numero-origem").querySelectorAll("dd")).toHaveLength(1);
  });

  it("data-alerta só no número em alerta", () => {
    render(<NumerosDoNegocio numeros={numeros} pronto falhou={false} />);
    expect(screen.getByTestId("numero-ultimo_contato")).toHaveAttribute("data-alerta");
    expect(screen.getByTestId("numero-atrasadas")).not.toHaveAttribute("data-alerta");
    expect(screen.getByTestId("numero-origem")).not.toHaveAttribute("data-alerta");
  });

  it("o alerta também vem em palavras para o leitor de tela, só no número em alerta", () => {
    render(<NumerosDoNegocio numeros={numeros} pronto falhou={false} />);
    const valor = within(screen.getByTestId("numero-ultimo_contato")).getAllByRole("definition")[0];
    expect(valor).toHaveTextContent("Há 5 dias (atenção)");
    expect(within(valor).getByText("(atenção)")).toHaveClass("sr-only");
    expect(screen.getByTestId("numero-atrasadas")).not.toHaveTextContent("atenção");
    expect(screen.getAllByText("(atenção)")).toHaveLength(1);
  });

  it("a faixa que rola de lado é uma região com nome que entra no Tab", () => {
    render(<NumerosDoNegocio numeros={numeros} pronto falhou={false} />);
    const regiao = screen.getByRole("region", { name: "Números do negócio" });
    expect(regiao).toHaveAttribute("tabindex", "0");
    expect(regiao).toContainElement(screen.getByTestId("negocio-numeros"));
  });

  it("sem pronto: esqueleto no lugar do valor e do apoio, os rótulos ficam", () => {
    render(<NumerosDoNegocio numeros={numeros} pronto={false} falhou={false} />);
    const faixa = screen.getByTestId("negocio-numeros");
    expect(faixa).toHaveAttribute("aria-busy", "true");
    expect(within(faixa).getByText("Último contato")).toBeInTheDocument();
    expect(within(faixa).getByText("Origem")).toBeInTheDocument();
    expect(within(faixa).queryByText("Há 5 dias")).toBeNull();
    expect(within(faixa).queryByText("15 de nov.")).toBeNull();
    expect(within(faixa).queryByText("60%")).toBeNull();
    // O alerta de um valor que ainda não chegou não aparece.
    expect(screen.getByTestId("numero-ultimo_contato")).not.toHaveAttribute("data-alerta");
    for (const bloco of Array.from(faixa.children)) {
      expect(bloco.querySelectorAll("dd [aria-hidden]")).toHaveLength(2);
    }
  });

  it("falhou: uma linha no lugar da faixa, com o mesmo testid", () => {
    render(<NumerosDoNegocio numeros={numeros} pronto falhou />);
    const linha = screen.getByTestId("negocio-numeros");
    expect(linha.tagName).toBe("P");
    expect(linha).toHaveTextContent("Não deu para carregar os números agora.");
    expect(screen.queryByText("Último contato")).toBeNull();
  });
});
