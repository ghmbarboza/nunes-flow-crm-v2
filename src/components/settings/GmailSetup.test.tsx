// Integrações › E-mail › Gmail: os campos do kit, o endereço de volta com o "Copiar" que avisa
// quando o navegador nega (INT-27), os textos sem travessão (INT-26) e o desconectar com o Confirmar.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GmailSetup } from "./GmailSetup";

const m = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  warning: vi.fn(),
  desconectar: vi.fn(),
  conectar: vi.fn(),
  chaves: { google_client_id: true, google_client_secret: true } as Record<string, boolean>,
}));

vi.mock("sonner", () => ({ toast: { success: m.success, error: m.error, warning: m.warning } }));
vi.mock("@/hooks/useOrgApiKey", () => ({
  useOrgApiKey: (servico: string) => ({ data: m.chaves[servico] }),
  useSaveOrgApiKey: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("@/hooks/useEmailConnection", () => ({
  useConnectGmail: () => ({ mutate: m.conectar, isPending: false }),
  useDisconnectGmail: () => ({ mutateAsync: m.desconectar, isPending: false }),
  useEmailConnection: () => ({ data: { id: "conexao-1", email: "ana@exemplo.com" } }),
}));

const clipboardOriginal = navigator.clipboard;

function usarClipboard(writeText: (t: string) => Promise<void>) {
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
}

beforeEach(() => {
  vi.clearAllMocks();
  m.chaves = { google_client_id: true, google_client_secret: true };
});

afterEach(() => {
  Object.defineProperty(navigator, "clipboard", { value: clipboardOriginal, configurable: true });
});

describe("Gmail: o endereço de retorno", () => {
  it("sem travessão: o rótulo é curto e a dica diz onde colar", () => {
    const { container } = render(<GmailSetup conectado={false} />);
    const campo = screen.getByLabelText("Endereço de retorno");
    expect((campo as HTMLInputElement).value).toContain("/functions/v1/gmail-oauth-callback");
    expect(campo).toHaveAttribute("readonly");
    expect(screen.getByText(/Cole este endereço no Google Cloud Console/)).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/[\u2013\u2014]/);
  });

  it("copiar avisa que copiou", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    usarClipboard(writeText);
    render(<GmailSetup conectado={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Copiar endereço de retorno" }));
    await waitFor(() => expect(m.success).toHaveBeenCalledWith("Endereço copiado. Cole no Google Cloud Console."));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("gmail-oauth-callback"));
  });

  it("o navegador nega: avisa para copiar à mão, sem erro solto (INT-27)", async () => {
    usarClipboard(vi.fn().mockRejectedValue(new Error("NotAllowedError")));
    render(<GmailSetup conectado={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Copiar endereço de retorno" }));
    await waitFor(() => expect(m.error).toHaveBeenCalledWith("Não foi possível copiar. Selecione o texto e copie à mão."));
    expect(m.success).not.toHaveBeenCalled();
  });
});

describe("Gmail: os campos", () => {
  it("Client ID e Client Secret são campos do kit, com os testid de sempre e a dica de salvo", () => {
    render(<GmailSetup conectado={false} />);
    expect(screen.getByLabelText("Client ID")).toHaveAttribute("data-testid", "gmail-client-id");
    const secret = screen.getByLabelText("Client Secret");
    expect(secret).toHaveAttribute("data-testid", "gmail-client-secret");
    expect(secret).toHaveAttribute("type", "password");
    expect(screen.getAllByText("Salvo. Deixe vazio para manter.")).toHaveLength(2);
    expect(screen.getByTestId("gmail-salvar-credenciais")).toBeDisabled();
    expect(screen.getByTestId("gmail-conectar")).not.toBeDisabled();
  });

  it("sem as duas credenciais, conectar fica travado e a nota diz por quê", () => {
    m.chaves = { google_client_id: true };
    render(<GmailSetup conectado={false} />);
    expect(screen.getByTestId("gmail-conectar")).toBeDisabled();
    expect(screen.getByText("Cadastre as duas credenciais para liberar a conexão da conta.")).toBeInTheDocument();
  });
});

describe("Gmail: desconectar", () => {
  it("a consequência não tem travessão; confirmar desconecta sem aviso de sucesso (a tela muda)", async () => {
    m.desconectar.mockResolvedValue(undefined);
    render(<GmailSetup conectado />);
    fireEvent.click(screen.getByTestId("desconectar-gmail"));
    const pergunta = await screen.findByRole("alertdialog", { name: "Desconectar a conta do Gmail?" });
    expect(pergunta).toHaveTextContent("as credenciais ficam salvas. Reconectar é um clique.");
    expect(pergunta.textContent).not.toMatch(/[\u2013\u2014]/);
    fireEvent.click(within(pergunta).getByRole("button", { name: "Desconectar conta" }));
    await waitFor(() => expect(m.desconectar).toHaveBeenCalledWith("conexao-1"));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(m.success).not.toHaveBeenCalled();
  });

  it("a falha avisa e a confirmação fica aberta", async () => {
    m.desconectar.mockRejectedValue(new Error("Sem rede."));
    render(<GmailSetup conectado />);
    fireEvent.click(screen.getByTestId("desconectar-gmail"));
    fireEvent.click(await screen.findByTestId("desconectar-gmail-confirmar-sim"));
    await waitFor(() => expect(m.error).toHaveBeenCalledWith("Sem rede."));
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
  });
});
