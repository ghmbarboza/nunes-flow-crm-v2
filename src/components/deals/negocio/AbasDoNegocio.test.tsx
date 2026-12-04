import { useState } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { AbaDoNegocio } from "./resumo";
import { AbasDoNegocio, type PropsAbasDoNegocio } from "./AbasDoNegocio";

const paineis = {
  visao: <p data-testid="painel-visao">visão</p>,
  conversa: <p data-testid="painel-conversa">conversa</p>,
  atividades: <p data-testid="painel-atividades">atividades</p>,
  historico: <p data-testid="painel-historico">histórico</p>,
};

/** As abas com o estado de verdade, como no NegocioCompleto. */
function Abas({ inicial = "visao", pendentes = 0, aoMudar }: {
  inicial?: AbaDoNegocio;
  pendentes?: number;
  aoMudar?: PropsAbasDoNegocio["aoMudar"];
}) {
  const [aba, setAba] = useState<AbaDoNegocio>(inicial);
  return (
    <AbasDoNegocio
      aba={aba}
      aoMudar={(nova) => {
        aoMudar?.(nova);
        setAba(nova);
      }}
      pendentes={pendentes}
      {...paineis}
    />
  );
}

describe("AbasDoNegocio", () => {
  it("só a aba aberta monta", () => {
    render(<Abas />);
    expect(screen.getByTestId("painel-visao")).toBeInTheDocument();
    expect(screen.queryByTestId("painel-conversa")).toBeNull();
    expect(screen.queryByTestId("painel-atividades")).toBeNull();
    expect(screen.queryByTestId("painel-historico")).toBeNull();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Conversa" }));
    expect(screen.getByTestId("painel-conversa")).toBeInTheDocument();
    expect(screen.queryByTestId("painel-visao")).toBeNull();
  });

  it("a contagem de pendentes entra no nome da aba Atividades e some no zero", () => {
    const { rerender } = render(<AbasDoNegocio aba="visao" aoMudar={vi.fn()} pendentes={2} {...paineis} />);
    expect(screen.getByRole("tab", { name: "Atividades 2 pendentes" })).toBeInTheDocument();

    rerender(<AbasDoNegocio aba="visao" aoMudar={vi.fn()} pendentes={1} {...paineis} />);
    expect(screen.getByRole("tab", { name: "Atividades 1 pendente" })).toBeInTheDocument();

    rerender(<AbasDoNegocio aba="visao" aoMudar={vi.fn()} pendentes={0} {...paineis} />);
    expect(screen.getByRole("tab", { name: "Atividades" })).toHaveTextContent(/^Atividades$/);
  });

  it("a seta só move o foco: a Conversa não abre (nem marca como lida) sem o Enter", async () => {
    const aoMudar = vi.fn();
    render(<Abas aoMudar={aoMudar} />);
    const visao = screen.getByRole("tab", { name: "Visão geral" });
    const conversa = screen.getByRole("tab", { name: "Conversa" });
    visao.focus();

    fireEvent.keyDown(visao, { key: "ArrowRight" });
    // O Radix move o foco no tique seguinte.
    await act(() => new Promise((r) => setTimeout(r, 0)));
    // Com a ativação automática, o foco na aba já a abriria.
    expect(conversa).toHaveFocus();
    expect(aoMudar).not.toHaveBeenCalled();
    expect(screen.queryByTestId("painel-conversa")).toBeNull();
    expect(visao).toHaveAttribute("aria-selected", "true");

    fireEvent.keyDown(conversa, { key: "Enter" });
    expect(aoMudar).toHaveBeenCalledWith("conversa");
    expect(screen.getByTestId("painel-conversa")).toBeInTheDocument();
  });
});
