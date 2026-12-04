import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SourceProfilesPanel } from "./SourceProfilesPanel";

/** IA › Origens: o formulário do perfil por origem. */

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/hooks/useAISourceProfiles", () => ({
  useAISourceProfiles: () => ({ data: [], isLoading: false, error: null }),
  useDeleteAISourceProfile: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useSaveAISourceProfile: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("@/hooks/useDeals", () => ({ useStages: () => ({ data: [] }) }));
vi.mock("@/hooks/useContactSources", () => ({ rotuloOrigem: (s: string) => s, useContactSources: () => ({ data: [] }) }));

describe("SourceProfilesPanel: o formulário", () => {
  it("o nome de cada escolha é o rótulo à vista (quem usa comando de voz acha pelo que lê)", () => {
    render(<SourceProfilesPanel />);
    fireEvent.click(screen.getByText("Criar primeiro perfil"));
    const janela = screen.getByRole("dialog");
    const modo = within(janela).getByRole("combobox", { name: "Como a IA age no funil" });
    const etapa = within(janela).getByRole("combobox", { name: "Etapa inicial do negócio" });
    expect(modo).toHaveAttribute("id", "sp-modo");
    expect(etapa).toHaveAttribute("id", "sp-etapa");
    expect(modo).not.toHaveAttribute("aria-label");
    expect(etapa).not.toHaveAttribute("aria-label");
  });
});
