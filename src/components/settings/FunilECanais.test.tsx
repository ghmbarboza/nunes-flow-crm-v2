import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import FunilSettings from "./FunilSettings";
import CanaisSettings from "./CanaisSettings";
import type { StatusDoCanal } from "@/lib/channelStatus";

const { marca } = vi.hoisted(() => ({
  marca: (nome: string, padrao = true) => () =>
    padrao ? { default: () => <div data-testid={`parte-${nome}`} /> } : { [nome]: () => <div data-testid={`parte-${nome}`} /> },
}));
vi.mock("@/components/settings/PipelineSettings", marca("pipeline"));
vi.mock("@/components/settings/HistoricoSettings", marca("HistoricoSettings", false));
vi.mock("@/components/settings/NegocioAutomaticoSwitch", marca("NegocioAutomaticoSwitch", false));
vi.mock("@/components/settings/ChannelsSettings", marca("channels"));

const canal = { atual: { estado: "nao_conectado", label: "Não conectado" } as StatusDoCanal };
vi.mock("@/hooks/useChannelStatus", () => ({ useChannelStatus: () => canal.atual }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ isAdmin: true }) }));

beforeEach(() => {
  canal.atual = { estado: "nao_conectado", label: "Não conectado" };
});

describe("Configurações > Funil", () => {
  it("tem as 3 seções que saíram de Automações, na ordem, com título h2 (logo abaixo do h1 da página)", () => {
    render(<FunilSettings />);
    const raiz = screen.getByTestId("settings-funil");
    expect(within(raiz).queryAllByRole("heading", { level: 3 })).toHaveLength(0);
    expect(within(raiz).getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
      "Entrada no funil",
      "Histórico automático",
      "Etapas do funil",
    ]);
    expect(screen.getByTestId("parte-NegocioAutomaticoSwitch")).toBeInTheDocument();
    expect(screen.getByTestId("parte-HistoricoSettings")).toBeInTheDocument();
    expect(screen.getByTestId("parte-pipeline")).toBeInTheDocument();
  });
});

describe("Configurações > Canais", () => {
  it("a linha de estado e a configuração dos canais, sem cartão recolhível", () => {
    canal.atual = {
      estado: "aguardando_pareamento",
      label: "Aguardando pareamento",
      detalhe: "Canal configurado, aguardando pareamento. Finalize em Configurações > Canais.",
    };
    render(
      <MemoryRouter>
        <CanaisSettings />
      </MemoryRouter>,
    );
    const estado = screen.getByTestId("canais-estado");
    expect(estado).toHaveTextContent("Aguardando pareamento");
    // Dentro de Canais, o próximo passo é dito daqui, sem mandar para a própria tela.
    expect(estado).toHaveTextContent("Abra a conta abaixo, em Contas conectadas, e termine a conexão.");
    expect(estado).not.toHaveTextContent("Finalize em Configurações > Canais");
    expect(estado.querySelector("[data-tom]")).toHaveAttribute("data-tom", "atencao");
    expect(screen.getByTestId("parte-channels")).toBeInTheDocument();
    expect(screen.queryByRole("button", { expanded: false })).not.toBeInTheDocument();
  });

  it("conectado: o estado de sucesso, sem detalhe", () => {
    canal.atual = { estado: "conectado", label: "Conectado" };
    render(
      <MemoryRouter>
        <CanaisSettings />
      </MemoryRouter>,
    );
    const estado = screen.getByTestId("canais-estado");
    expect(estado).toHaveTextContent("Conectado");
    expect(estado.querySelector("[data-tom]")).toHaveAttribute("data-tom", "sucesso");
    expect(estado.querySelector("p")).toBeNull();
  });
});
