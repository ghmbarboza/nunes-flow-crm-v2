import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import DemonstrationSettings from "./DemonstrationSettings";

const imports = {
  data: [] as unknown[] | undefined,
  isLoading: false,
  error: null as Error | null,
  // O banco: por padrão, o mesmo que o cache.
  refetch: vi.fn(),
};
const motor = { estado: { fase: "parada" } as { fase: string } };
const demo = { data: false as boolean | undefined, erro: null as Error | null, reler: vi.fn() };
const seed = vi.fn();
const { clear, toast } = vi.hoisted(() => ({
  clear: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock("sonner", () => ({ toast }));
vi.mock("@/hooks/useDemoData", () => ({
  useDemoStatus: () => ({ data: demo.data, isLoading: false, error: demo.erro, refetch: demo.reler }),
  useSeedDemo: () => ({ mutateAsync: seed, isPending: false }),
  useClearDemo: () => ({ mutateAsync: clear, isPending: false }),
}));
vi.mock("@/hooks/useImportacao", () => ({ useImports: () => imports }));
vi.mock("@/hooks/useImportacaoEmSegundoPlano", () => ({ useImportacaoEmSegundoPlano: () => motor }));

const AVISO =
  "Os dados de exemplo são para quem começou do zero. Como você já trouxe os seus, eles ficam desligados para não se misturarem.";

describe("DemonstrationSettings", () => {
  beforeEach(() => {
    imports.data = [];
    imports.isLoading = false;
    imports.error = null;
    imports.refetch.mockReset();
    imports.refetch.mockImplementation(async () => ({ data: imports.data, error: null }));
    motor.estado = { fase: "parada" };
    demo.data = false;
    demo.erro = null;
    seed.mockReset();
    seed.mockResolvedValue({ skipped: false });
    clear.mockReset();
    clear.mockResolvedValue({ ok: true });
    vi.clearAllMocks();
  });

  it("sem importação: popular ligado e sem aviso; popular relê as importações antes", async () => {
    render(<DemonstrationSettings />);
    const popular = screen.getByTestId("demo-seed");
    expect(popular).toBeEnabled();
    expect(screen.queryByTestId("demo-bloqueado")).not.toBeInTheDocument();
    fireEvent.click(popular);
    await waitFor(() => expect(seed).toHaveBeenCalledTimes(1));
    expect(imports.refetch).toHaveBeenCalledTimes(1);
  });

  it("popular confere as importações de novo: se outra aba importou, não popula", async () => {
    imports.refetch.mockResolvedValue({ data: [{ status: "completed", stats: { created: 3 } }], error: null });
    render(<DemonstrationSettings />);
    fireEvent.click(screen.getByTestId("demo-seed"));
    await waitFor(() => expect(imports.refetch).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 0));
    expect(seed).not.toHaveBeenCalled();
  });

  it("popular sem conseguir reler as importações: não popula", async () => {
    imports.refetch.mockResolvedValue({ data: undefined, error: new Error("sem rede") });
    render(<DemonstrationSettings />);
    fireEvent.click(screen.getByTestId("demo-seed"));
    await waitFor(() => expect(imports.refetch).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 0));
    expect(seed).not.toHaveBeenCalled();
  });

  it("com erro ao ler as importações: popular desligado, sem aviso", () => {
    imports.data = undefined;
    imports.error = new Error("sem rede");
    render(<DemonstrationSettings />);
    expect(screen.getByTestId("demo-seed")).toBeDisabled();
    expect(screen.queryByTestId("demo-bloqueado")).not.toBeInTheDocument();
  });

  it("com importação: popular desligado e o aviso", () => {
    imports.data = [{ status: "done", stats: { created: 0, updated: 2 } }];
    render(<DemonstrationSettings />);
    expect(screen.getByTestId("demo-seed")).toBeDisabled();
    expect(screen.getByTestId("demo-bloqueado")).toHaveTextContent(AVISO);
  });

  it("com importação rodando nesta aba: popular desligado e o aviso", () => {
    motor.estado = { fase: "rodando" };
    render(<DemonstrationSettings />);
    expect(screen.getByTestId("demo-seed")).toBeDisabled();
    expect(screen.getByTestId("demo-bloqueado")).toBeInTheDocument();
  });

  it("com importação e exemplo carregado: limpar continua ligado", () => {
    imports.data = [{ status: "done", stats: { created: 4 } }];
    demo.data = true;
    render(<DemonstrationSettings />);
    expect(screen.getByTestId("demo-clear")).toBeEnabled();
  });

  it("enquanto as importações carregam: popular desligado, sem aviso", () => {
    imports.data = undefined;
    imports.isLoading = true;
    render(<DemonstrationSettings />);
    expect(screen.getByTestId("demo-seed")).toBeDisabled();
    expect(screen.queryByTestId("demo-bloqueado")).not.toBeInTheDocument();
  });
  it("popular não deixa aviso solto: o estado da seção muda na hora", async () => {
    render(<DemonstrationSettings />);
    expect(screen.getByTestId("demo-estado")).toHaveTextContent("Sem dados de demonstração");
    fireEvent.click(screen.getByTestId("demo-seed"));
    await waitFor(() => expect(seed).toHaveBeenCalledTimes(1));
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.info).not.toHaveBeenCalled();
  });

  it("limpar pede confirmação com o Confirmar; Voltar não limpa", async () => {
    demo.data = true;
    render(<DemonstrationSettings />);
    expect(screen.getByTestId("demo-estado")).toHaveTextContent("Dados de demonstração carregados");
    fireEvent.click(screen.getByTestId("demo-clear"));
    const pergunta = await screen.findByRole("alertdialog", { name: "Limpar os dados de demonstração?" });
    expect(pergunta).toHaveTextContent("Os seus dados reais ficam como estão.");
    fireEvent.click(within(pergunta).getByRole("button", { name: "Voltar" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(clear).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("demo-clear"));
    fireEvent.click(await screen.findByTestId("demo-clear-confirmar-sim"));
    await waitFor(() => expect(clear).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("limpar que falha avisa e a confirmação fica aberta", async () => {
    demo.data = true;
    clear.mockRejectedValue(new Error("A operação de demonstração falhou."));
    render(<DemonstrationSettings />);
    fireEvent.click(screen.getByTestId("demo-clear"));
    fireEvent.click(await screen.findByTestId("demo-clear-confirmar-sim"));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("A operação de demonstração falhou."));
    expect(screen.getByRole("alertdialog", { name: "Limpar os dados de demonstração?" })).toBeInTheDocument();
  });

  it("é o miolo da seção: sem cartão próprio e sem travessão", () => {
    const { container } = render(<DemonstrationSettings />);
    expect(container.querySelector("[data-recheio], .bg-card")).toBeNull();
    expect(container.textContent).not.toMatch(/[–—]/);
  });

  it("sem conseguir conferir os dados: o erro e Tentar de novo, que confere outra vez", () => {
    demo.erro = new Error("sem rede");
    render(<DemonstrationSettings />);
    expect(screen.getByRole("alert")).toHaveTextContent("Não foi possível verificar os dados de demonstração.");
    // O mesmo texto das outras telas da PR.
    expect(screen.queryByRole("button", { name: "Tentar novamente" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(demo.reler).toHaveBeenCalledTimes(1);
  });
});
