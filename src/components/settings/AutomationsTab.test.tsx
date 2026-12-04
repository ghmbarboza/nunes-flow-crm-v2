import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import AutomationsTab from "./AutomationsTab";

/** Regras e Cadências num seletor à vista, com o `?secao=` de hoje (links antigos, Biblioteca e Ajuda). */
const { marca } = vi.hoisted(() => ({
  marca: (nome: string) => () => ({ default: () => <div data-testid={`parte-${nome}`} /> }),
}));
vi.mock("@/components/settings/AutomationsSettings", marca("regras"));
vi.mock("@/components/settings/SequencesSettings", marca("sequencias"));
vi.mock("@/components/settings/FollowupSettings", marca("followup"));

function Onde() {
  const { pathname, search } = useLocation();
  return <p data-testid="onde">{pathname + search}</p>;
}

function abrir(endereco: string) {
  return render(
    <MemoryRouter initialEntries={[endereco]}>
      <AutomationsTab />
      <Onde />
    </MemoryRouter>,
  );
}

const opcao = (nome: string) => screen.getByRole("radio", { name: nome });

describe("Configurações > Automações: as partes", () => {
  it("Regras e Cadências num seletor à vista, com o testid de hoje em cada opção, sem abas", () => {
    abrir("/settings/automations");
    expect(screen.getByRole("radiogroup", { name: "Parte das automações" })).toBeInTheDocument();
    expect(screen.getAllByTestId("automations-section").map((t) => t.textContent)).toEqual(["Regras", "Cadências"]);
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
    expect(opcao("Regras")).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("parte-regras")).toBeInTheDocument();
    expect(screen.queryByTestId("parte-followup")).not.toBeInTheDocument();
  });

  it("?secao=cadencias abre em Cadências, com as sequências e o follow-up", () => {
    abrir("/settings/automations?secao=cadencias");
    expect(opcao("Cadências")).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("parte-sequencias")).toBeInTheDocument();
    expect(screen.getByTestId("parte-followup")).toBeInTheDocument();
    expect(screen.queryByTestId("parte-regras")).not.toBeInTheDocument();
  });

  it("escolher a parte põe o ?secao= no endereço, sem perder o resto", async () => {
    abrir("/settings/automations?x=1");
    await act(async () => {
      fireEvent.click(opcao("Cadências"));
    });
    expect(screen.getByTestId("onde").textContent).toBe("/settings/automations?x=1&secao=cadencias");
    expect(screen.getByTestId("parte-followup")).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(opcao("Regras"));
    });
    expect(screen.getByTestId("onde").textContent).toBe("/settings/automations?x=1&secao=regras");
    expect(screen.getByTestId("parte-regras")).toBeInTheDocument();
  });

  it("um ?secao= que não existe (o funil antigo) cai em Regras", () => {
    abrir("/settings/automations?secao=funil");
    expect(opcao("Regras")).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("parte-regras")).toBeInTheDocument();
  });
});
