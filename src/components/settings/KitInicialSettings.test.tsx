import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import KitInicialSettings from "./KitInicialSettings";
import { situacaoDoFollowup } from "./primeiros-passos/followupDoKit";
import { selecionarTudo } from "@/hooks/useStarterKit";

const { gerar, aplicar, toast, estado, followup } = vi.hoisted(() => ({
  gerar: vi.fn(),
  aplicar: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
  estado: { org: { id: "org-1", starter_kit_applied_at: null as string | null } },
  followup: {
    config: { data: null as unknown, isSuccess: true },
    passos: { data: [] as unknown[] | undefined, isSuccess: true },
  },
}));

vi.mock("sonner", () => ({ toast }));
vi.mock("@/hooks/useSetup", () => ({ useOrganization: () => ({ data: estado.org }) }));
vi.mock("@/hooks/useFollowup", () => ({
  useFollowupConfig: () => followup.config,
  useFollowupSteps: () => followup.passos,
}));
vi.mock("@/hooks/useStarterKit", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/hooks/useStarterKit")>();
  return {
    ...real,
    useGenerateStarterKit: () => ({ mutateAsync: gerar, isPending: false }),
    useApplyStarterKit: () => ({ mutateAsync: aplicar, isPending: false }),
  };
});

const KIT = {
  automations: [{ name: "Boas-vindas", description: "", trigger: { type: "x" }, conditions: [], actions: [] }],
  followup: { max_attempts: 3, on_limit_reached: "stop", steps: [{ delay_hours: 24, message: "Oi" }] },
  sequences: [],
  email_templates: [],
  whatsapp_templates: [],
  quick_replies: [{ shortcut: "oi", title: "Oi", content: "Olá!" }],
};

beforeEach(() => {
  vi.clearAllMocks();
  estado.org = { id: "org-1", starter_kit_applied_at: null };
  followup.config = { data: null, isSuccess: true };
  followup.passos = { data: [], isSuccess: true };
  gerar.mockResolvedValue(KIT);
  aplicar.mockResolvedValue({ automations: 1, followup: 1, sequences: 0, email_templates: 0, whatsapp_templates: 0, quick_replies: 0 });
});

describe("KitInicialSettings", () => {
  it("monta o kit só quando pedido, deixa desmarcar e aplica o que ficou", async () => {
    render(<KitInicialSettings />);
    expect(gerar).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("kit-inicial-montar"));
    await screen.findByText("Boas-vindas");
    expect(screen.getByTestId("kit-inicial-aplicar")).toHaveTextContent("Aplicar 3 itens");

    fireEvent.click(screen.getByTestId("kit-item-quick_replies-0"));
    expect(screen.getByTestId("kit-inicial-aplicar")).toHaveTextContent("Aplicar 2 itens");
    fireEvent.click(screen.getByTestId("kit-inicial-aplicar"));
    await waitFor(() => expect(aplicar).toHaveBeenCalledWith({ kit: KIT, selecao: expect.objectContaining({ automations: [0], followup: true, quick_replies: [] }) }));
    expect(toast.success).toHaveBeenCalledWith(expect.stringContaining("2 itens aplicados"));
    // Depois de aplicar volta ao começo, pronto para montar outro.
    await screen.findByTestId("kit-inicial-montar");
  });

  it("falha ao montar fica na tela, e um kit já aplicado é avisado", async () => {
    estado.org = { id: "org-1", starter_kit_applied_at: "2026-11-01T00:00:00Z" };
    gerar.mockRejectedValue(new Error("Sem créditos"));
    render(<KitInicialSettings />);
    expect(screen.getByTestId("kit-inicial")).toHaveTextContent("Um kit já foi aplicado");
    fireEvent.click(screen.getByTestId("kit-inicial-montar"));
    expect(await screen.findByTestId("kit-inicial-erro")).toHaveTextContent("Sem créditos");
  });

  it("Montar de novo que falha mostra o erro junto do kit, e o kit de antes fica", async () => {
    render(<KitInicialSettings />);
    fireEvent.click(screen.getByTestId("kit-inicial-montar"));
    await screen.findByText("Boas-vindas");
    gerar.mockRejectedValueOnce(new Error("Sem créditos"));
    fireEvent.click(screen.getByRole("button", { name: "Montar de novo" }));
    const erro = await screen.findByTestId("kit-inicial-erro");
    expect(within(erro).getByRole("alert")).toHaveTextContent("Sem créditos");
    expect(screen.getByText("Boas-vindas")).toBeInTheDocument();
    expect(screen.getByTestId("kit-inicial-aplicar")).toBeEnabled();
    // Montar de novo que dá certo tira o erro.
    fireEvent.click(screen.getByRole("button", { name: "Montar de novo" }));
    await waitFor(() => expect(screen.queryByTestId("kit-inicial-erro")).toBeNull());
    expect(gerar).toHaveBeenCalledTimes(3);
  });

  it.each([
    ["aplicar", "kit-inicial-aplicar"],
    ["descartar", null],
  ])("depois de %s, o erro do Montar de novo não fica na tela do começo", async (_caso, testId) => {
    render(<KitInicialSettings />);
    fireEvent.click(screen.getByTestId("kit-inicial-montar"));
    await screen.findByText("Boas-vindas");
    gerar.mockRejectedValueOnce(new Error("Sem créditos"));
    fireEvent.click(screen.getByRole("button", { name: "Montar de novo" }));
    await screen.findByTestId("kit-inicial-erro");
    fireEvent.click(testId ? screen.getByTestId(testId) : screen.getByRole("button", { name: "Descartar" }));
    await screen.findByTestId("kit-inicial-montar");
    expect(screen.queryByTestId("kit-inicial-erro")).toBeNull();
  });

  it("aponta para Configurações › Empresa, onde mora o perfil da empresa (Geral não existe mais)", () => {
    render(<KitInicialSettings />);
    const kit = screen.getByTestId("kit-inicial");
    expect(kit).toHaveTextContent("a partir do que está em Configurações › Empresa.");
    expect(kit).not.toHaveTextContent("Geral");
  });
  it("é o miolo da seção, com os nomes em português e sem travessão", async () => {
    const { container } = render(<KitInicialSettings />);
    fireEvent.click(screen.getByTestId("kit-inicial-montar"));
    await screen.findByText("Boas-vindas");
    expect(container.querySelector("[data-recheio], .bg-card")).toBeNull();
    expect(container.textContent).not.toMatch(/[–—]/);
    expect(screen.getByRole("group", { name: "Automações" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Follow-up de WhatsApp" })).toBeInTheDocument();
  });

  it("os nomes dos blocos dizem Modelos, como em Campanhas", async () => {
    const { BLOCO_LABELS } = await import("@/hooks/useStarterKit");
    expect(BLOCO_LABELS.whatsapp_templates).toBe("Modelos de WhatsApp (para aprovação da Meta)");
    expect(Object.values(BLOCO_LABELS).join(" ")).not.toMatch(/template/i);
  });
});

describe("KitInicialSettings: follow-up já montado (CFG-1)", () => {
  it("sem follow-up na organização: o do kit vem marcado e sem aviso", async () => {
    render(<KitInicialSettings />);
    fireEvent.click(screen.getByTestId("kit-inicial-montar"));
    await screen.findByText("Boas-vindas");
    expect(screen.getByTestId("kit-item-followup")).toBeChecked();
    expect(screen.queryByTestId("kit-aviso-followup")).not.toBeInTheDocument();
  });

  it("com follow-up configurado: vem desmarcado; marcado, avisa que substitui e desliga a cadência atual", async () => {
    followup.config = { data: { org_id: "org-1", is_active: true }, isSuccess: true };
    render(<KitInicialSettings />);
    fireEvent.click(screen.getByTestId("kit-inicial-montar"));
    await screen.findByText("Boas-vindas");
    const caixa = screen.getByTestId("kit-item-followup");
    expect(caixa).not.toBeChecked();
    expect(screen.getByTestId("kit-followup-desmarcado")).toHaveTextContent("já tem um follow-up montado");
    expect(screen.getByTestId("kit-inicial-aplicar")).toHaveTextContent("Aplicar 2 itens");
    expect(screen.queryByTestId("kit-aviso-followup")).not.toBeInTheDocument();

    fireEvent.click(caixa);
    expect(caixa).toBeChecked();
    const aviso = screen.getByTestId("kit-aviso-followup");
    expect(within(aviso).getByRole("alert")).toHaveTextContent("Este follow-up substitui o atual.");
    expect(aviso).toHaveTextContent("troca os passos de hoje pelos do kit e desliga a cadência atual");
    expect(screen.getByTestId("kit-inicial-aplicar")).toHaveTextContent("Aplicar 3 itens");

    // O que o kit grava quando marcado não muda.
    fireEvent.click(screen.getByTestId("kit-inicial-aplicar"));
    await waitFor(() => expect(aplicar).toHaveBeenCalledWith({ kit: KIT, selecao: expect.objectContaining({ followup: true }) }));
  });

  it("com passos e sem configuração: também vem desmarcado, e aplica sem ele", async () => {
    followup.passos = { data: [{ id: "p1" }], isSuccess: true };
    render(<KitInicialSettings />);
    fireEvent.click(screen.getByTestId("kit-inicial-montar"));
    await screen.findByText("Boas-vindas");
    expect(screen.getByTestId("kit-item-followup")).not.toBeChecked();
    fireEvent.click(screen.getByTestId("kit-inicial-aplicar"));
    await waitFor(() => expect(aplicar).toHaveBeenCalledWith({ kit: KIT, selecao: expect.objectContaining({ followup: false }) }));
  });

  it("sem conseguir ler o follow-up: vem desmarcado e, marcado, avisa da dúvida", async () => {
    followup.config = { data: undefined, isSuccess: false };
    render(<KitInicialSettings />);
    fireEvent.click(screen.getByTestId("kit-inicial-montar"));
    await screen.findByText("Boas-vindas");
    expect(screen.getByTestId("kit-item-followup")).not.toBeChecked();
    fireEvent.click(screen.getByTestId("kit-item-followup"));
    expect(screen.getByTestId("kit-aviso-followup")).toHaveTextContent("Não deu para conferir se já existe um follow-up.");
  });

  it("a situação do follow-up e a seleção inicial", () => {
    expect(situacaoDoFollowup({ data: null, isSuccess: true }, { data: [], isSuccess: true })).toBe("nao");
    expect(situacaoDoFollowup({ data: { id: "c" }, isSuccess: true }, { data: [], isSuccess: true })).toBe("sim");
    expect(situacaoDoFollowup({ data: null, isSuccess: true }, { data: [{}], isSuccess: true })).toBe("sim");
    expect(situacaoDoFollowup({ data: undefined, isSuccess: false }, { data: [], isSuccess: true })).toBe("nao-sei");
    expect(selecionarTudo(KIT).followup).toBe(true);
    expect(selecionarTudo(KIT, { followupMontado: true }).followup).toBe(false);
    expect(selecionarTudo(KIT, { followupMontado: true }).automations).toEqual([0]);
    expect(selecionarTudo({ ...KIT, followup: null }).followup).toBe(false);
  });
});
