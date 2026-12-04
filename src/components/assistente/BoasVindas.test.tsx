import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ACOES_DE_ADMIN, ACOES_DE_MEMBRO, BoasVindas, TITULO_DAS_BOAS_VINDAS } from "./BoasVindas";
import { PEDIDO_DO_CONVITE } from "@/lib/assistente/convite";

const rotulos = () => screen.getAllByTestId("assistente-boas-vindas-acao").map((b) => b.textContent);

describe("BoasVindas", () => {
  it("o título combinado, sem travessão", () => {
    render(<BoasVindas admin desabilitado={false} aoEscolher={vi.fn()} />);
    expect(screen.getByRole("heading")).toHaveTextContent("Oi, eu sou sua assistente. Posso fazer isto por você:");
    expect(TITULO_DAS_BOAS_VINDAS).not.toMatch(/—/);
  });

  it("admin: melhorar a IA (o pedido do convite) e a resposta errada", () => {
    render(<BoasVindas admin desabilitado={false} aoEscolher={vi.fn()} />);
    expect(rotulos()).toEqual(["Melhorar minha IA", "Uma resposta da IA saiu errada"]);
    expect(ACOES_DE_ADMIN.map((a) => a.pergunta)).toEqual([PEDIDO_DO_CONVITE, "A IA respondeu errado um cliente"]);
  });

  it("membro: as ações do dia a dia, sem as da IA", () => {
    render(<BoasVindas admin={false} desabilitado={false} aoEscolher={vi.fn()} />);
    expect(rotulos()).toEqual(["Quem está esperando resposta?", "Minhas tarefas de hoje", "Negócios parados há mais de 7 dias"]);
    expect(ACOES_DE_MEMBRO.map((a) => a.pergunta)).toEqual([
      "Quem está esperando resposta?", "Quais são minhas tarefas de hoje?", "Quais negócios estão parados há mais de 7 dias?",
    ]);
    expect(screen.queryByText("Melhorar minha IA")).toBeNull();
  });

  it("o clique manda a pergunta da ação, não o rótulo", () => {
    const aoEscolher = vi.fn();
    render(<BoasVindas admin desabilitado={false} aoEscolher={aoEscolher} />);
    fireEvent.click(screen.getByRole("button", { name: "Uma resposta da IA saiu errada" }));
    expect(aoEscolher).toHaveBeenCalledWith("A IA respondeu errado um cliente");
  });

  it("desabilitado: nenhuma ação manda nada", () => {
    const aoEscolher = vi.fn();
    render(<BoasVindas admin={false} desabilitado aoEscolher={aoEscolher} />);
    for (const b of screen.getAllByTestId("assistente-boas-vindas-acao")) {
      expect(b).toBeDisabled();
      fireEvent.click(b);
    }
    expect(aoEscolher).not.toHaveBeenCalled();
  });
});
