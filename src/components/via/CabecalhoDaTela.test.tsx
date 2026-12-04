import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CabecalhoDaTela } from "./CabecalhoDaTela";

describe("CabecalhoDaTela", () => {
  it("o título é o h1 da tela, com o resumo ao lado, as ações à direita e as ferramentas embaixo", () => {
    render(
      <CabecalhoDaTela titulo="Contatos" resumo="12 contatos" acoes={<button type="button">Novo contato</button>}>
        <input aria-label="Buscar" />
      </CabecalhoDaTela>,
    );
    const cabecalho = screen.getByRole("banner");
    expect(within(cabecalho).getByRole("heading", { level: 1, name: "Contatos" })).toBeInTheDocument();
    expect(within(cabecalho).getByText("12 contatos")).toBeInTheDocument();
    expect(within(cabecalho).getByRole("button", { name: "Novo contato" })).toBeInTheDocument();
    expect(within(cabecalho).getByRole("textbox", { name: "Buscar" })).toBeInTheDocument();
  });

  it("o título leva o testid pedido, para a e2e achar o nome da ficha", () => {
    render(<CabecalhoDaTela titulo="Ana Souza" testIdTitulo="contact-detail-nome" />);
    expect(screen.getByTestId("contact-detail-nome")).toHaveTextContent("Ana Souza");
    expect(screen.getByTestId("contact-detail-nome").tagName).toBe("H1");
  });

  it("sem ferramentas, não sobra linha vazia", () => {
    const { container } = render(<CabecalhoDaTela titulo="Dashboard" />);
    const header = container.querySelector("header") as HTMLElement;
    expect(header.children).toHaveLength(1);
  });

  it("entra na coreografia da tela: a linha do título primeiro, as ferramentas depois", () => {
    const { container } = render(
      <CabecalhoDaTela titulo="Dashboard">
        <span>filtros</span>
      </CabecalhoDaTela>,
    );
    const blocos = container.querySelectorAll("[data-entrada]");
    expect(blocos).toHaveLength(2);
    expect((blocos[0] as HTMLElement).style.getPropertyValue("--via-ordem")).toBe("0");
    expect((blocos[1] as HTMLElement).style.getPropertyValue("--via-ordem")).toBe("1");
  });
});
