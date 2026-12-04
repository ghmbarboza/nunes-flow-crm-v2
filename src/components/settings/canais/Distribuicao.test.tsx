// Configurações › Canais › Distribuição: os modos com nome em português e a
// explicação ("Rodízio", não "Round-robin"), o valor gravado de sempre, e as
// regras por canal com os avisos pela regra de Vendas.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { Distribuicao } from "./Distribuicao";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/ui/select", () => import("@/test/selectDeTeste"));

const banco = vi.hoisted(() => ({
  // Estável como o dado do React Query: um objeto novo a cada render reiniciaria o formulário.
  setup: { config: { distribution_mode: "open_queue", offline_timeout_minutes: 7 } },
  regras: [] as unknown[],
  salvarGeral: vi.fn(),
  salvarCanal: vi.fn(),
  remover: vi.fn(),
}));

vi.mock("@/hooks/useWhatsAppConfig", () => ({
  useWhatsAppSetup: () => ({ data: banco.setup, isLoading: false }),
  useSetDistribution: () => ({ mutateAsync: banco.salvarGeral, isPending: false }),
}));
vi.mock("@/hooks/useAgentLoad", () => ({
  useChannelDistribution: () => ({ data: banco.regras, isLoading: false }),
  useSaveChannelDistribution: () => ({ mutateAsync: banco.salvarCanal, isPending: false }),
  useDeleteChannelDistribution: () => ({ mutate: banco.remover, isPending: false }),
}));

const REGRA = {
  id: "r1", org_id: "org-1", channel: "instagram", distribution_mode: "round_robin",
  offline_timeout_minutes: 30, max_conversations_per_agent: 5, created_at: "", updated_at: "",
};

beforeEach(() => {
  banco.regras = [];
  banco.salvarGeral.mockReset().mockResolvedValue(undefined);
  banco.salvarCanal.mockReset().mockResolvedValue(undefined);
  banco.remover.mockReset();
  vi.mocked(toast.success).mockReset();
  vi.mocked(toast.error).mockReset();
});

describe("Distribuição: a regra geral", () => {
  it("os modos são um grupo de rádio com nome e explicação, sem inglês", () => {
    render(<Distribuicao />);
    const grupo = screen.getByRole("radiogroup", { name: "Modo de distribuição" });
    const modos = within(grupo).getAllByTestId("distribution-mode");
    expect(modos.map((m) => m.getAttribute("role"))).toEqual(["radio", "radio", "radio"]);
    expect(modos[1]).toHaveTextContent("Rodízio");
    expect(modos[1]).toHaveTextContent("um de cada vez");
    expect(screen.getByTestId("canais-distribuicao").textContent).not.toMatch(/Round-robin|offline|Timeout/i);
    expect(modos[0]).toHaveAttribute("aria-checked", "true");
  });

  it("Rodízio grava round_robin, com o tempo de hoje, e avisa que salvou (nada na tela mostra)", async () => {
    render(<Distribuicao />);
    fireEvent.click(screen.getAllByTestId("distribution-mode").find((m) => m.textContent?.includes("Rodízio"))!);
    expect(screen.getByRole("radio", { name: /Rodízio/ })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByLabelText("Minutos até redistribuir")).toHaveValue(7);
    fireEvent.click(screen.getByTestId("distribution-save"));
    await waitFor(() =>
      expect(banco.salvarGeral).toHaveBeenCalledWith({ distribution_mode: "round_robin", offline_timeout_minutes: 7 }),
    );
    expect(toast.success).toHaveBeenCalledWith("Distribuição atualizada.");
  });

  it("as setas andam entre os modos", () => {
    render(<Distribuicao />);
    const [fila] = screen.getAllByTestId("distribution-mode");
    fireEvent.keyDown(fila, { key: "ArrowDown" });
    expect(screen.getByRole("radio", { name: /Rodízio/ })).toHaveAttribute("aria-checked", "true");
  });
});

describe("Distribuição: regras por canal", () => {
  it("sem regra: o vazio diz que todos seguem a regra geral", () => {
    render(<Distribuicao />);
    const secao = screen.getByTestId("canais-regras-por-canal");
    expect(within(secao).getByRole("heading", { level: 2, name: "Regras por canal" })).toBeInTheDocument();
    expect(secao).toHaveTextContent("Nenhuma regra por canal");
    expect(secao.textContent).not.toMatch(/Sobrescrita|Máx\/agente/);
  });

  it("a regra nova aparece na lista: grava sem aviso de sucesso", async () => {
    render(<Distribuicao />);
    fireEvent.click(screen.getByTestId("regra-canal-nova"));
    const form = screen.getByTestId("regra-canal-form");
    fireEvent.change(within(form).getByLabelText("Máximo por atendente"), { target: { value: "4" } });
    fireEvent.click(within(form).getByTestId("regra-canal-adicionar"));
    await waitFor(() =>
      expect(banco.salvarCanal).toHaveBeenCalledWith({
        channel: "whatsapp", distribution_mode: "open_queue", offline_timeout_minutes: 30, max_conversations_per_agent: 4,
      }),
    );
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("o número trocado na linha grava ao sair do campo e avisa (o campo não mostra que gravou)", async () => {
    banco.regras = [REGRA];
    render(<Distribuicao />);
    const linha = screen.getByTestId("regra-canal");
    expect(linha).toHaveTextContent("Instagram");
    const maximo = within(linha).getByLabelText("Máximo por atendente");
    fireEvent.change(maximo, { target: { value: "8" } });
    fireEvent.blur(maximo);
    await waitFor(() =>
      expect(banco.salvarCanal).toHaveBeenCalledWith({
        channel: "instagram", distribution_mode: "round_robin", offline_timeout_minutes: 30, max_conversations_per_agent: 8,
      }),
    );
    expect(toast.success).toHaveBeenCalledWith("Distribuição do canal atualizada.");
  });

  it("o modo trocado na linha aparece no seletor: grava sem aviso", async () => {
    banco.regras = [REGRA];
    render(<Distribuicao />);
    fireEvent.change(screen.getByLabelText("Modo de Instagram"), { target: { value: "ai_directed" } });
    await waitFor(() => expect(banco.salvarCanal).toHaveBeenCalledWith(expect.objectContaining({ distribution_mode: "ai_directed" })));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("voltar à regra geral pergunta antes; 'Voltar' não tira a regra", async () => {
    banco.regras = [REGRA];
    render(<Distribuicao />);
    fireEvent.click(screen.getByRole("button", { name: "Voltar Instagram à regra geral" }));
    const pergunta = await screen.findByRole("alertdialog");
    expect(within(pergunta).getByRole("heading", { name: "Voltar o Instagram à regra geral?" })).toBeInTheDocument();
    expect(pergunta).toHaveTextContent("O limite deste canal se perde.");
    expect(banco.remover).not.toHaveBeenCalled();
    fireEvent.click(within(pergunta).getByRole("button", { name: "Voltar" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(banco.remover).not.toHaveBeenCalled();
  });

  it("confirmar tira a regra do canal", async () => {
    banco.regras = [REGRA];
    render(<Distribuicao />);
    fireEvent.click(screen.getByRole("button", { name: "Voltar Instagram à regra geral" }));
    fireEvent.click(await screen.findByRole("button", { name: "Usar a regra geral" }));
    expect(banco.remover).toHaveBeenCalledWith("instagram", expect.anything());
  });
});
