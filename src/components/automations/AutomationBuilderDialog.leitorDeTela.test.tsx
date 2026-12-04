import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Automation } from "@/hooks/useAutomations";

/**
 * O construtor com o Select de verdade (o de teste não passa o `aria-describedby` nem é um
 * botão): a dica do "Pelo número" chega ao leitor de tela pelo gatilho, e o foco do erro
 * cai no gatilho do Select quando é ele o primeiro campo com erro.
 */
const banco = vi.hoisted(() => ({
  salvar: vi.fn(),
  contas: [] as { id: string; label: string }[],
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/hooks/useAutomations", async (original) => ({
  ...(await original<typeof import("@/hooks/useAutomations")>()),
  useSaveAutomation: () => ({ mutateAsync: banco.salvar, isPending: false }),
}));
vi.mock("@/hooks/useEmailTemplates", () => ({ useEmailTemplates: () => ({ data: [{ id: "tpl-1", name: "Boas-vindas" }] }) }));
vi.mock("@/hooks/useEmailSequences", () => ({ useEmailSequences: () => ({ data: [] }) }));
vi.mock("@/hooks/useTags", () => ({ useTags: () => ({ data: [] }) }));
vi.mock("@/hooks/useDeals", () => ({ useStages: () => ({ data: [] }) }));
vi.mock("@/hooks/useCaptureForms", () => ({ useCaptureFormTargets: () => ({ data: { pipelines: [], stages: [] } }) }));
vi.mock("@/hooks/useWhatsAppConfig", () => ({ useWhatsAppSetup: () => ({ data: null }) }));
vi.mock("@/hooks/useChannelAccounts", () => ({
  podeIniciarConversa: () => true,
  rotuloDaConta: (c: { label: string }) => c.label,
  useChannelAccounts: () => ({ data: banco.contas }),
}));
vi.mock("@/hooks/useContactSources", () => ({ rotuloOrigem: (o: string) => o, useContactSources: () => ({ data: [] }) }));

import { AutomationBuilderDialog } from "./AutomationBuilderDialog";

const comAcao = (acao: { type: string; params: Record<string, string> }) =>
  ({
    id: "a-1", name: "Abordagem", description: null, trigger: { type: "contact_created" },
    conditions: [], actions: [acao],
  }) as unknown as Automation;

function abrir(automation: Automation) {
  return render(<AutomationBuilderDialog open onOpenChange={vi.fn()} automation={automation} aoSalvar={vi.fn()} />);
}

const janela = () => screen.getByRole("dialog");

beforeEach(() => {
  banco.salvar = vi.fn().mockResolvedValue(undefined);
  banco.contas = [];
});

describe("'Pelo número': a dica chega ao leitor de tela", () => {
  it("sem número que possa iniciar conversa, o gatilho leva o aria-describedby da dica", () => {
    abrir(comAcao({ type: "send_whatsapp", params: { message: "Oi" } }));
    const gatilho = within(janela()).getByRole("combobox", { name: "Pelo número" });
    expect(gatilho).toHaveAttribute("id", "acao-numero-0");
    expect(gatilho).toHaveAttribute("aria-describedby", "acao-numero-0-dica");
    expect(gatilho).toHaveAccessibleDescription(
      "Nenhum número com papel ativo. Em Configurações › Canais, marque um número como “Responde e prospecta”.",
    );
    // O nome vem do rótulo à vista, não de um aria-label no gatilho.
    expect(gatilho).not.toHaveAttribute("aria-label");
  });

  it("com número, sem dica e sem aria-describedby (nada solto apontando para o vazio)", () => {
    banco.contas = [{ id: "conta-1", label: "Comercial" }];
    abrir(comAcao({ type: "ai_outreach", params: {} }));
    const gatilho = within(janela()).getByRole("combobox", { name: "Pelo número" });
    expect(gatilho).not.toHaveAttribute("aria-describedby");
    expect(document.getElementById("acao-numero-0-dica")).toBeNull();
  });
});

describe("o foco do erro no gatilho do Select", () => {
  it("e-mail sem o modelo: o foco vai ao gatilho do 'Modelo de e-mail', com o erro ligado", async () => {
    abrir(comAcao({ type: "send_email", params: {} }));
    const salvar = within(janela()).getByRole("button", { name: "Salvar" });
    salvar.focus();
    await act(async () => {
      fireEvent.click(salvar);
    });
    expect(banco.salvar).not.toHaveBeenCalled();
    const gatilho = within(janela()).getByRole("combobox", { name: "Modelo de e-mail" });
    await waitFor(() => expect(document.activeElement).toBe(gatilho));
    expect(gatilho).toHaveAttribute("aria-invalid", "true");
    expect(gatilho).toHaveAccessibleDescription("Escolha o modelo de e-mail.");
  });
});
