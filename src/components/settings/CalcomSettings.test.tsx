// Integrações › Agendamento (Cal.com): os campos do kit, os textos em português (INT-26),
// o "Remover integração" só com o link salvo (INT-27) e a remoção com o Confirmar.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import CalcomSettings from "./CalcomSettings";

const m = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  salvar: vi.fn(),
  refetch: vi.fn(),
  erroNaLeitura: false,
  dado: null as undefined | null | { config: Record<string, unknown>; is_active: boolean },
}));

vi.mock("sonner", () => ({ toast: { success: m.success, error: m.error, warning: vi.fn() } }));
vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => "org-1" }));
vi.mock("@/hooks/useCalcom", async (original) => ({
  ...(await original<typeof import("@/hooks/useCalcom")>()),
  useCalcomConfig: () => ({ data: m.dado, isLoading: false, isError: m.erroNaLeitura, isFetching: false, refetch: m.refetch }),
  useSaveCalcomConfig: () => ({ mutateAsync: m.salvar, isPending: false }),
}));

const SALVO = {
  config: {
    scheduling_link: "https://cal.com/ana/30min",
    create_activity: true,
    link_deal: false,
    notify_agent: true,
    webhook_secret: "segredo-123",
  },
  is_active: true,
};

beforeEach(() => {
  vi.clearAllMocks();
  m.dado = SALVO;
  m.erroNaLeitura = false;
  m.salvar.mockResolvedValue(undefined);
});

describe("Cal.com: a leitura que falha", () => {
  it("mostra o erro com \"Tentar de novo\" no lugar do formulário: nada de salvar o padrão por cima", () => {
    m.dado = undefined;
    m.erroNaLeitura = true;
    render(<CalcomSettings />);
    const erro = screen.getByTestId("error-state");
    expect(within(erro).getByRole("alert")).toHaveTextContent("Não foi possível carregar o agendamento");
    expect(screen.queryByLabelText("Link de agendamento")).toBeNull();
    expect(screen.queryByTestId("calcom-salvar")).toBeNull();
    fireEvent.click(within(erro).getByRole("button", { name: "Tentar de novo" }));
    expect(m.refetch).toHaveBeenCalledTimes(1);
    expect(m.salvar).not.toHaveBeenCalled();
  });

  it("nada salvo ainda (sem erro) é o formulário vazio, para configurar pela primeira vez", () => {
    m.dado = null;
    render(<CalcomSettings />);
    expect(screen.queryByTestId("error-state")).toBeNull();
    expect(screen.getByLabelText("Link de agendamento")).toHaveValue("");
  });

  it("a releitura que falha depois de ler mantém o formulário com o que foi lido", () => {
    m.erroNaLeitura = true;
    render(<CalcomSettings />);
    expect(screen.queryByTestId("error-state")).toBeNull();
    expect(screen.getByLabelText("Link de agendamento")).toHaveValue("https://cal.com/ana/30min");
  });
});

describe("Cal.com: os textos", () => {
  it("sem travessão, sem o caminho em inglês e sem \"Secret\" (INT-26)", () => {
    const { container } = render(<CalcomSettings />);
    const texto = container.textContent ?? "";
    expect(texto).not.toMatch(/[\u2013\u2014\u2192]/);
    expect(texto).not.toMatch(/Settings|Developer|Secret/);
    expect((screen.getByLabelText("Endereço do aviso de agendamento") as HTMLInputElement).value).toContain(
      "/functions/v1/calcom-webhook?org=org-1",
    );
    expect(screen.getByText(/Configurações › Desenvolvedor › Webhooks/)).toBeInTheDocument();
    expect(screen.getByLabelText("Chave secreta do aviso")).toHaveAttribute("data-testid", "calcom-secret");
    expect(screen.getByLabelText("Chave secreta do aviso")).toHaveValue("segredo-123");
    expect(screen.getByLabelText("Notificar o atendente responsável")).toBeInTheDocument();
  });

  it("o link e as escolhas são campos com nome, e o salvar grava o mesmo de sempre", async () => {
    render(<CalcomSettings />);
    const link = screen.getByLabelText("Link de agendamento");
    expect(link).toHaveAttribute("data-testid", "calcom-link");
    fireEvent.change(link, { target: { value: "https://cal.com/ana/60min" } });
    fireEvent.click(screen.getByLabelText("Vincular ao negócio ativo do contato"));
    fireEvent.click(screen.getByTestId("calcom-salvar"));
    await waitFor(() =>
      expect(m.salvar).toHaveBeenCalledWith({ ...SALVO.config, scheduling_link: "https://cal.com/ana/60min", link_deal: true }),
    );
    // Um formulário que só salva: o aviso fica.
    expect(m.success).toHaveBeenCalledWith("Integração de agendamento salva.");
  });
});

describe("Cal.com: remover a integração", () => {
  it("sem link salvo, não aparece, nem com um link digitado (INT-27)", () => {
    m.dado = { config: { ...SALVO.config, scheduling_link: "" }, is_active: true };
    render(<CalcomSettings />);
    expect(screen.queryByTestId("desconectar-calcom")).toBeNull();
    fireEvent.change(screen.getByLabelText("Link de agendamento"), { target: { value: "https://cal.com/novo" } });
    expect(screen.queryByTestId("desconectar-calcom")).toBeNull();
  });

  it("com o link salvo, pergunta sem travessão; confirmar tira só o link, sem aviso de sucesso", async () => {
    render(<CalcomSettings />);
    fireEvent.click(screen.getByTestId("desconectar-calcom"));
    const pergunta = await screen.findByRole("alertdialog", { name: "Remover o agendamento pelo Cal.com?" });
    expect(pergunta.textContent).not.toMatch(/[\u2013\u2014]/);
    expect(pergunta).toHaveTextContent("Para voltar, basta salvar o link de novo.");
    fireEvent.click(within(pergunta).getByRole("button", { name: "Remover integração" }));
    await waitFor(() => expect(m.salvar).toHaveBeenCalledWith({ ...SALVO.config, scheduling_link: "" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(screen.getByLabelText("Link de agendamento")).toHaveValue("");
    expect(m.success).not.toHaveBeenCalled();
  });

  it("a falha avisa e a confirmação fica aberta", async () => {
    m.salvar.mockRejectedValue(new Error("Sem rede."));
    render(<CalcomSettings />);
    fireEvent.click(screen.getByTestId("desconectar-calcom"));
    fireEvent.click(await screen.findByTestId("desconectar-calcom-confirmar-sim"));
    await waitFor(() => expect(m.error).toHaveBeenCalledWith("Sem rede."));
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
  });

  it("\"Remover integração\" tem a mesma altura do \"Salvar agendamento\", ao lado", () => {
    render(<CalcomSettings />);
    const salvar = screen.getByTestId("calcom-salvar");
    expect(salvar).toHaveAttribute("data-tamanho", "padrao");
    expect(screen.getByTestId("desconectar-calcom")).toHaveAttribute("data-tamanho", salvar.getAttribute("data-tamanho")!);
  });
});
