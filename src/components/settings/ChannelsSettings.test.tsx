// Configurações › Canais: as três partes num seletor à vista (Segmentado) no
// lugar das abas do Radix, e o link para a IA com retorno no hover.
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { bloco, lerCss } from "@/test/css";
import ChannelsSettings from "./ChannelsSettings";

vi.mock("@/components/settings/ChannelAccountsPanel", () => ({ ChannelAccountsPanel: () => <div data-testid="parte-contas" /> }));
vi.mock("@/components/settings/canais/OutrosCanais", () => ({ OutrosCanais: () => <div data-testid="parte-outros" /> }));
vi.mock("@/components/settings/canais/Distribuicao", () => ({ Distribuicao: () => <div data-testid="parte-distribuicao" /> }));

const abrir = () =>
  render(
    <MemoryRouter>
      <ChannelsSettings />
    </MemoryRouter>,
  );

describe("Configurações › Canais: as partes", () => {
  it("são opções de um Segmentado, sem abas, e abrem em Contas conectadas", () => {
    abrir();
    expect(screen.queryByRole("tab")).toBeNull();
    const grupo = screen.getByRole("radiogroup", { name: "Parte dos canais" });
    expect(grupo).toHaveAttribute("data-testid", "canais-partes");
    expect(screen.getAllByRole("radio").map((r) => r.textContent)).toEqual(["Contas conectadas", "Outros canais", "Distribuição"]);
    expect(screen.getByRole("radio", { name: "Contas conectadas" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("parte-contas")).toBeInTheDocument();
    expect(screen.queryByTestId("parte-distribuicao")).toBeNull();
  });

  it("cada opção tem o seu testid e troca a parte mostrada", () => {
    abrir();
    expect(screen.getByTestId("canais-aba-contas")).toHaveTextContent("Contas conectadas");
    fireEvent.click(screen.getByTestId("canais-aba-distribuicao"));
    expect(screen.getByRole("radio", { name: "Distribuição" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("parte-distribuicao")).toBeInTheDocument();
    expect(screen.queryByTestId("parte-contas")).toBeNull();
    fireEvent.click(screen.getByTestId("canais-aba-outros"));
    expect(screen.getByTestId("parte-outros")).toBeInTheDocument();
  });

  it("o link para a IA vai a /settings/ia e escurece o sublinhado no hover", () => {
    abrir();
    const link = screen.getByRole("link", { name: "Configurações › IA" });
    expect(link).toHaveAttribute("href", "/settings/ia");
    expect(link.className).not.toBe("");
    const css = lerCss("components/settings/canais/Canais.module.css");
    expect(bloco(css, ".link")).toMatch(/color: var\(--via-tinta\)/);
    expect(bloco(css, ".link:hover")).toMatch(/text-decoration-color: var\(--via-tinta\)/);
  });
});
