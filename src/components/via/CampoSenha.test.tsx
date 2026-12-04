import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CampoSenha } from "./CampoSenha";

describe("CampoSenha", () => {
  it("alterna entre Mostrar e Ocultar e troca o tipo do campo", () => {
    render(<CampoSenha id="senha" rotulo="Senha" />);
    const campo = screen.getByLabelText("Senha");
    expect(campo).toHaveAttribute("type", "password");

    const mostrar = screen.getByRole("button", { name: "Mostrar senha" });
    expect(mostrar).toHaveTextContent("Mostrar");
    expect(mostrar).toHaveAttribute("aria-controls", "senha");

    fireEvent.click(mostrar);
    expect(campo).toHaveAttribute("type", "text");
    const ocultar = screen.getByRole("button", { name: "Ocultar senha" });
    expect(ocultar).toHaveTextContent("Ocultar");

    fireEvent.click(ocultar);
    expect(campo).toHaveAttribute("type", "password");
    expect(screen.getByRole("button", { name: "Mostrar senha" })).toBeInTheDocument();
  });

  it("aceita rótulos próprios (chave de API)", () => {
    render(<CampoSenha id="chave" rotulo="Chave" rotuloMostrar="Mostrar chave" rotuloOcultar="Ocultar chave" />);
    fireEvent.click(screen.getByRole("button", { name: "Mostrar chave" }));
    expect(screen.getByRole("button", { name: "Ocultar chave" })).toBeInTheDocument();
  });

  it("liga o erro ao campo", () => {
    render(<CampoSenha id="senha2" rotulo="Senha" erro="Use pelo menos 6 caracteres." />);
    const campo = screen.getByLabelText("Senha");
    expect(campo).toHaveAttribute("aria-invalid", "true");
    expect(campo).toHaveAttribute("aria-describedby", "senha2-erro");
    expect(screen.getByText("Use pelo menos 6 caracteres.")).toBeInTheDocument();
  });
});
