import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * O "Agendar mensagem" do contato com o `CampoComVariaveis` do kit: o campo é o `AreaTexto`,
 * as variáveis entram no cursor, a prévia usa os dados do contato e o que é agendado é o
 * mesmo de antes (o texto com as variáveis, para o envio trocar).
 */
const banco = vi.hoisted(() => ({ agendar: vi.fn() }));
const avisos = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock("sonner", () => ({ toast: avisos }));
vi.mock("@/hooks/useScheduledMessages", () => ({
  useScheduleMessage: () => ({ mutateAsync: banco.agendar, isPending: false }),
}));
vi.mock("@/hooks/useContacts", () => ({
  useContact: () => ({ data: { id: "c1", first_name: "Ana", last_name: "Souza" } }),
}));

import { ScheduleMessageDialog } from "./ScheduleMessageDialog";

beforeEach(() => {
  banco.agendar = vi.fn().mockResolvedValue(undefined);
  avisos.success.mockReset();
  avisos.error.mockReset();
});

describe("ScheduleMessageDialog: a mensagem no campo do kit", () => {
  it("o campo é o AreaTexto do kit, com o testid de hoje e as variáveis do agendamento", () => {
    render(<ScheduleMessageDialog open onOpenChange={vi.fn()} contactId="c1" />);
    const janela = screen.getByRole("dialog");
    const campo = within(janela).getByLabelText("Mensagem");
    expect(campo.tagName).toBe("TEXTAREA");
    expect(campo).toHaveAttribute("data-testid", "agendar-mensagem");
    expect(campo.closest("[data-campo]")).not.toBeNull();
    const variaveis = within(within(janela).getByRole("group", { name: "Inserir:" })).getAllByRole("button");
    expect(variaveis.map((b) => b.getAttribute("data-testid"))).toEqual([
      "var-contact.first_name", "var-contact.last_name", "var-contact.name",
    ]);
  });

  it("a variável entra no cursor, a prévia usa o contato, e agenda o mesmo texto de antes", async () => {
    const fechar = vi.fn();
    render(<ScheduleMessageDialog open onOpenChange={fechar} contactId="c1" />);
    const janela = screen.getByRole("dialog");
    const campo = within(janela).getByTestId("agendar-mensagem") as HTMLTextAreaElement;
    fireEvent.change(campo, { target: { value: "Olá !" } });
    campo.setSelectionRange(4, 4);
    fireEvent.click(within(janela).getByTestId("var-contact.first_name"));
    expect(campo.value).toBe("Olá {{contact.first_name}}!");
    expect(within(janela).getByTestId("agendar-mensagem-previa")).toHaveTextContent("Olá Ana!");
    expect(within(janela).getByText("Prévia: como o cliente vai receber")).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(within(janela).getByTestId("agendar-confirmar"));
    });
    expect(banco.agendar).toHaveBeenCalledWith(
      expect.objectContaining({ contactId: "c1", message: "Olá {{contact.first_name}}!" }),
    );
    // O aviso fica: a mensagem agendada não aparece na tela de onde a janela abriu.
    expect(avisos.success).toHaveBeenCalledWith("Mensagem agendada.");
    expect(fechar).toHaveBeenCalledWith(false);
  });
});
