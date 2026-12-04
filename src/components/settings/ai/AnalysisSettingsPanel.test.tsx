import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

// Estáveis como o dado do React Query: um objeto novo a cada render refaria o formulário sem parar.
const dados = vi.hoisted(() => ({ config: { enabled: true, every_messages: 5, min_confidence: 70 }, etapas: [] as unknown[] }));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/hooks/useClientMemory", async (original) => ({
  ...(await original<typeof import("@/hooks/useClientMemory")>()),
  useAnalysisConfig: () => ({ data: dados.config, isLoading: false }),
  useSaveAnalysisConfig: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useStageCriteria: () => ({ data: dados.etapas, isLoading: false }),
  useSaveStageCriteria: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import { AnalysisSettingsPanel } from "./AnalysisSettingsPanel";

describe("AnalysisSettingsPanel", () => {
  it("o nome do interruptor é o texto ao lado dele, sem um aria-label diferente", () => {
    render(<AnalysisSettingsPanel />);
    const interruptor = screen.getByRole("switch", { name: "Analisar as conversas automaticamente" });
    expect(interruptor).toHaveAttribute("data-testid", "analysis-enabled");
    expect(interruptor).not.toHaveAttribute("aria-label");
  });

  it("chama o número da IA pelo nome da ficha: a qualificação da IA, de 0 a 100", () => {
    const { container } = render(<AnalysisSettingsPanel />);
    const texto = container.textContent ?? "";
    expect(texto).toContain("objeções e a qualificação da IA, de 0 a 100.");
    expect(texto).toContain("O contato ganha pontos na primeira vez que a qualificação da IA chega a 70.");
    expect(texto).not.toMatch(/\blead\b/);
    expect(texto).not.toMatch(/\bnota\b/);
  });
});
