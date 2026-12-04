import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { ComposeEmailDialog } from "./ComposeEmailDialog";

const enviar = vi.hoisted(() => ({ mutateAsync: vi.fn(), isPending: false }));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/ui/select", async () => await import("@/test/selectDeTeste"));
vi.mock("@/hooks/useEmails", () => ({ useSendEmail: () => enviar }));
vi.mock("@/hooks/useEmailTemplates", () => ({
  useEmailTemplates: () => ({
    data: [{ id: "m1", name: "Retorno", subject: "Sobre a proposta", body_html: "<p>Oi</p>" }],
  }),
}));

beforeEach(() => {
  enviar.mutateAsync = vi.fn().mockResolvedValue({ ok: true, thread_id: "g42" });
  enviar.isPending = false;
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
});

function preencher() {
  fireEvent.change(screen.getByLabelText("Para"), { target: { value: " ana@cliente.com " } });
  fireEvent.change(screen.getByLabelText("Assunto"), { target: { value: "Proposta" } });
  fireEvent.change(screen.getByLabelText("Mensagem"), { target: { value: "<p>Segue</p>" } });
}

describe("ComposeEmailDialog", () => {
  it("'Novo e-mail' com Para, Modelo, Assunto e Mensagem; rola por dentro no celular", () => {
    render(<ComposeEmailDialog open onOpenChange={() => {}} />);
    expect(screen.getByRole("heading", { name: "Novo e-mail" })).toBeInTheDocument();
    expect(screen.getByLabelText("Para")).toHaveAttribute("type", "email");
    expect(screen.getByRole("combobox", { name: "Modelo" })).toBeInTheDocument();
    expect(screen.getByLabelText("Mensagem").tagName).toBe("TEXTAREA");
    expect(screen.getByTestId("compose-dialog")).toHaveClass("max-h-[90dvh]", "overflow-y-auto");
    expect(document.body.textContent).not.toMatch(/template|email\b/i);
  });

  it("escolher um modelo preenche o assunto e a mensagem", () => {
    render(<ComposeEmailDialog open onOpenChange={() => {}} />);
    fireEvent.change(screen.getByRole("combobox", { name: "Modelo" }), { target: { value: "m1" } });
    expect(screen.getByLabelText("Assunto")).toHaveValue("Sobre a proposta");
    expect(screen.getByLabelText("Mensagem")).toHaveValue("<p>Oi</p>");
  });

  it("com aoEnviar: passa a conversa do enviado, fecha e não avisa", async () => {
    const aoEnviar = vi.fn();
    const fechar = vi.fn();
    render(<ComposeEmailDialog open onOpenChange={fechar} aoEnviar={aoEnviar} />);
    preencher();
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
    await waitFor(() => expect(aoEnviar).toHaveBeenCalledWith("g42"));
    expect(enviar.mutateAsync).toHaveBeenCalledWith(
      expect.objectContaining({ to: "ana@cliente.com", subject: "Proposta", body_html: "<p>Segue</p>" }),
    );
    expect(fechar).toHaveBeenCalledWith(false);
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("com aoEnviar e sem conversa na resposta: passa null", async () => {
    enviar.mutateAsync = vi.fn().mockResolvedValue({ ok: true, thread_id: null });
    const aoEnviar = vi.fn();
    render(<ComposeEmailDialog open onOpenChange={() => {}} aoEnviar={aoEnviar} />);
    preencher();
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
    await waitFor(() => expect(aoEnviar).toHaveBeenCalledWith(null));
  });

  it("sem aoEnviar, avisa 'E-mail enviado.'", async () => {
    render(<ComposeEmailDialog open onOpenChange={() => {}} />);
    preencher();
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("E-mail enviado."));
  });

  it("sem destinatário ou assunto, avisa e não envia", () => {
    render(<ComposeEmailDialog open onOpenChange={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
    expect(toast.error).toHaveBeenCalledWith("Informe o destinatário e o assunto.");
    expect(enviar.mutateAsync).not.toHaveBeenCalled();
  });

  it("erro ao enviar avisa e a janela fica aberta", async () => {
    enviar.mutateAsync = vi.fn().mockRejectedValue(new Error("Gmail recusou"));
    const fechar = vi.fn();
    render(<ComposeEmailDialog open onOpenChange={fechar} aoEnviar={vi.fn()} />);
    preencher();
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Gmail recusou"));
    expect(fechar).not.toHaveBeenCalled();
  });

  it("enquanto envia, o Enviar gira e não envia de novo", () => {
    enviar.isPending = true;
    render(<ComposeEmailDialog open onOpenChange={() => {}} />);
    preencher();
    const botao = screen.getByTestId("compose-enviar");
    expect(botao).toHaveAttribute("aria-busy", "true");
    fireEvent.click(botao);
    expect(enviar.mutateAsync).not.toHaveBeenCalled();
  });
});
