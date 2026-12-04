import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AssistenteCaixa } from "./AssistenteCaixa";

const abrir = vi.hoisted(() => vi.fn());
vi.mock("@/components/assistente/AssistenteContext", () => ({ useAssistente: () => ({ abrir }) }));

describe("AssistenteCaixa (a assistente na Central de ajuda)", () => {
  it("mostra o mesmo rosto do canto, no lugar do ícone de robô, e fala da assistente no feminino", () => {
    const { container } = render(<AssistenteCaixa />);
    expect(screen.getByTestId("ajuda-rosto")).toBeInTheDocument();
    expect(container.querySelector("svg.lucide-bot")).toBeNull();
    expect(screen.getByRole("heading", { name: "Pergunte à assistente" })).toBeInTheDocument();
    expect(screen.getByText(/^Ela consulta os dados da sua conta/)).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Pergunta para a assistente" })).toBeInTheDocument();
  });

  it("o rosto tem 32 px, com o anel branco do token; o título herda o branco da caixa, no tamanho do texto", () => {
    render(<AssistenteCaixa />);
    const rosto = screen.getByTestId("ajuda-rosto");
    expect(rosto).toHaveStyle({ width: "32px", height: "32px" });
    // O anel destaca o rosto no navy, com o token da marca (não a cor solta).
    expect(rosto).toHaveClass("shadow-[0_0_0_2px_var(--via-branco)]");
    // O h2 global (src/index.css) é navy e tem 2rem: sem estas classes, o título some no navy da caixa.
    const titulo = screen.getByRole("heading", { level: 2, name: "Pergunte à assistente" });
    expect(titulo).toHaveClass("text-inherit");
    expect(titulo).toHaveClass("text-base");
  });

  it("a pergunta abre o painel com o texto", () => {
    render(<AssistenteCaixa />);
    fireEvent.change(screen.getByTestId("ajuda-assistente-input"), { target: { value: "  Como está meu funil?  " } });
    fireEvent.click(screen.getByRole("button", { name: /Perguntar/ }));
    expect(abrir).toHaveBeenCalledWith("Como está meu funil?");
  });
});
