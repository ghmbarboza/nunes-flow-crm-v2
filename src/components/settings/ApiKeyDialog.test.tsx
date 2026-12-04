import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiKeyDialog } from "./ApiKeyDialog";

const m = vi.hoisted(() => ({
  invoke: vi.fn(),
  success: vi.fn(),
  warning: vi.fn(),
  error: vi.fn(),
}));

vi.mock("sonner", () => ({ toast: { success: m.success, warning: m.warning, error: m.error } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: m.invoke } } }));

async function salvar(resposta: unknown) {
  m.invoke.mockResolvedValue({ data: resposta, error: null });
  const onOpenChange = vi.fn();
  const onSaved = vi.fn();
  render(<ApiKeyDialog open onOpenChange={onOpenChange} service="anthropic" onSaved={onSaved} />);
  fireEvent.change(screen.getByLabelText("Chave de API"), { target: { value: "sk-ant-teste" } });
  fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
  await waitFor(() => expect(m.success).toHaveBeenCalledWith("Chave armazenada com segurança"));
  return { onOpenChange, onSaved };
}

beforeEach(() => vi.clearAllMocks());

describe("ApiKeyDialog: guardar", () => {
  it("com aviso na resposta: o toast de salvo e, depois, o de atenção com o texto do aviso", async () => {
    const aviso = "A chave está certa, mas a conta da Anthropic está sem crédito.";
    const { onOpenChange, onSaved } = await salvar({ success: true, conferencia: "sem_saldo", aviso });
    expect(m.warning).toHaveBeenCalledTimes(1);
    expect(m.warning).toHaveBeenCalledWith(aviso);
    expect(m.success.mock.invocationCallOrder[0]).toBeLessThan(m.warning.mock.invocationCallOrder[0]);
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onSaved).toHaveBeenCalled();
  });

  it("sem aviso na resposta: nenhum toast de atenção", async () => {
    await salvar({ success: true, conferencia: "ok" });
    expect(m.warning).not.toHaveBeenCalled();
  });

  it("aviso vazio: nenhum toast de atenção", async () => {
    await salvar({ success: true, aviso: "   " });
    expect(m.warning).not.toHaveBeenCalled();
  });
});

describe("ApiKeyDialog: o aviso de salvo", () => {
  it("a chave nova não avisa sucesso (ela aparece na lista na hora); o aviso de atenção segue", async () => {
    const aviso = "A chave está certa, mas a conta está sem crédito.";
    m.invoke.mockResolvedValue({ data: { success: true, aviso }, error: null });
    const onSaved = vi.fn();
    render(<ApiKeyDialog open onOpenChange={vi.fn()} onSaved={onSaved} />);
    fireEvent.change(screen.getByLabelText("Serviço"), { target: { value: "resend" } });
    fireEvent.change(screen.getByLabelText("Chave de API"), { target: { value: "re_teste" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(m.success).not.toHaveBeenCalled();
    expect(m.warning).toHaveBeenCalledWith(aviso);
  });
});

describe("ApiKeyDialog: a nova chave de um serviço que já está na lista", () => {
  it("troca a de antes e avisa, porque nada muda na tela", async () => {
    m.invoke.mockResolvedValue({ data: { success: true }, error: null });
    const onSaved = vi.fn();
    render(<ApiKeyDialog open onOpenChange={vi.fn()} cadastrados={["resend"]} onSaved={onSaved} />);
    fireEvent.change(screen.getByLabelText("Serviço"), { target: { value: "resend" } });
    fireEvent.change(screen.getByLabelText("Chave de API"), { target: { value: "re_nova" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(m.success).toHaveBeenCalledWith("Chave trocada. A de antes deixou de valer.");
  });
});

describe("ApiKeyDialog: o campo da chave", () => {
  it("é o CampoSenha do kit: \"Mostrar a chave\" alterna para \"Ocultar a chave\"", () => {
    render(<ApiKeyDialog open onOpenChange={vi.fn()} service="anthropic" />);
    const campo = screen.getByLabelText("Chave de API");
    expect(campo).toHaveAttribute("type", "password");
    const olho = screen.getByRole("button", { name: "Mostrar a chave" });
    expect(olho).toHaveTextContent("Mostrar");
    fireEvent.click(olho);
    expect(campo).toHaveAttribute("type", "text");
    expect(screen.getByRole("button", { name: "Ocultar a chave" })).toBeInTheDocument();
  });

  it("alterando, o título traz o nome legível e o nome técnico não aparece", () => {
    render(<ApiKeyDialog open onOpenChange={vi.fn()} service="twilio_account_sid" />);
    const janela = screen.getByRole("dialog", { name: "Alterar a chave: Twilio: Account SID" });
    expect(janela.textContent).not.toMatch(/twilio_account_sid/);
    expect(screen.queryByLabelText("Serviço")).toBeNull();
  });
});

describe("ApiKeyDialog: nova chave", () => {
  it("sem serviço e sem chave, os campos dizem o que falta e nada é enviado", async () => {
    render(<ApiKeyDialog open onOpenChange={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    expect(await screen.findByText("Escolha ou escreva o serviço.")).toBeInTheDocument();
    expect(screen.getByText("Cole a chave.")).toBeInTheDocument();
    expect(screen.getByLabelText("Serviço")).toHaveAttribute("aria-invalid", "true");
    expect(m.invoke).not.toHaveBeenCalled();
  });

  it("a sugestão preenche o serviço", () => {
    render(<ApiKeyDialog open onOpenChange={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Resend" }));
    expect(screen.getByLabelText("Serviço")).toHaveValue("resend");
    expect(screen.getByRole("button", { name: "Resend" })).toHaveAttribute("aria-pressed", "true");
  });

  it("recusada, a chave digitada fica no campo para corrigir sem colar de novo (INT-27)", async () => {
    const recusa = "A Anthropic não reconheceu esta chave.";
    m.invoke.mockResolvedValue({ data: { success: false, error: recusa }, error: null });
    const onOpenChange = vi.fn();
    render(<ApiKeyDialog open onOpenChange={onOpenChange} />);
    fireEvent.change(screen.getByLabelText("Serviço"), { target: { value: "anthropic" } });
    fireEvent.change(screen.getByLabelText("Chave de API"), { target: { value: "sk-ant-errada" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(m.error).toHaveBeenCalledWith(recusa));
    expect(screen.getByLabelText("Chave de API")).toHaveValue("sk-ant-errada");
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("Enter no campo envia a \"Nova chave\": os campos e o \"Salvar\" estão no mesmo formulário", async () => {
    m.invoke.mockResolvedValue({ data: { success: true }, error: null });
    const onOpenChange = vi.fn();
    render(<ApiKeyDialog open onOpenChange={onOpenChange} />);
    fireEvent.change(screen.getByLabelText("Serviço"), { target: { value: "resend" } });
    const chave = screen.getByLabelText("Chave de API");
    fireEvent.change(chave, { target: { value: "re_123" } });
    // No navegador, Enter num campo envia o formulário pelo botão de enviar dele.
    const salvar = screen.getByRole("button", { name: "Salvar" });
    expect(salvar).toHaveAttribute("type", "submit");
    expect((chave as HTMLInputElement).form).toBe((salvar as HTMLButtonElement).form);
    fireEvent.submit((chave as HTMLInputElement).form!);
    await waitFor(() =>
      expect(m.invoke).toHaveBeenCalledWith("store-api-key", { body: { service_name: "resend", api_key: "re_123", label: "resend" } }),
    );
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it("o título do \"Alterar\" usa o nome que a lista mostra, quando ela passa", () => {
    render(<ApiKeyDialog open onOpenChange={vi.fn()} service="conexao_1a2b3c4d" nome="Sistema da empresa: Bling" />);
    expect(screen.getByRole("dialog", { name: "Alterar a chave: Sistema da empresa: Bling" })).toBeInTheDocument();
  });

  it("guardada, a chave sai do campo", async () => {
    m.invoke.mockResolvedValue({ data: { success: true }, error: null });
    render(<ApiKeyDialog open onOpenChange={vi.fn()} service="anthropic" />);
    fireEvent.change(screen.getByLabelText("Chave de API"), { target: { value: "sk-ant-boa" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(m.success).toHaveBeenCalled());
    expect(screen.getByLabelText("Chave de API")).toHaveValue("");
  });
});
