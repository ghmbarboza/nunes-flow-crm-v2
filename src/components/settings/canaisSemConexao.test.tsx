import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { AssignedChannelsCell } from "./AssignedChannelsCell";
import { ConnectedChannelsFieldset } from "./ConnectedChannelsFieldset";

// Nenhum canal conectado: os dois seletores apontam para onde se conecta um.
vi.mock("@/hooks/useActiveChannels", () => ({ useActiveChannels: () => ({ channels: [], isLoading: false }) }));

const montar = (ui: React.ReactNode) => render(<MemoryRouter>{ui}</MemoryRouter>);

describe("sem canal conectado, o caminho é Configurações > Canais", () => {
  it("o seletor de canais de quem atende leva para /settings/canais", () => {
    montar(<AssignedChannelsCell channels={[]} onSave={vi.fn()} />);
    fireEvent.click(screen.getByRole("button"));
    const link = screen.getByRole("link", { name: "Conecte em Configurações > Canais" });
    expect(link).toHaveAttribute("href", "/settings/canais");
    expect(link.parentElement!.textContent).not.toMatch(/—|Integrações/);
  });

  it("na lista da equipe, o botão diz de quem são os canais", () => {
    montar(<AssignedChannelsCell channels={[]} onSave={vi.fn()} nome="Ana Souza" />);
    expect(screen.getByRole("button", { name: "Canais de Ana Souza: Todos os canais" })).toBeInTheDocument();
  });

  it("a lista de canais conectados leva para /settings/canais", () => {
    montar(<ConnectedChannelsFieldset legend="Canais" allowed={["whatsapp"]} selected={[]} onToggle={vi.fn()} testIdPrefix="t" />);
    const link = screen.getByRole("link", { name: "Conecte em Configurações > Canais" });
    expect(link).toHaveAttribute("href", "/settings/canais");
    expect(link.parentElement!.textContent).not.toMatch(/—|Integrações/);
  });
});
