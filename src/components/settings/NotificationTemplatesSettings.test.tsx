import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import type { NotificationTemplate } from "@/hooks/useNotificationTemplates";
import { classesCampo } from "@/components/via/Campo";
import NotificationTemplatesSettings from "./NotificationTemplatesSettings";

/**
 * Notificações › Modelos: "Salvar modelo" avisa (nada mais na tela muda);
 * "Restaurar padrão" apaga o texto personalizado, então pede confirmação, e não avisa.
 */

const { estado, salvar, restaurar } = vi.hoisted(() => ({
  estado: { modelos: [] as NotificationTemplate[] },
  salvar: { mutateAsync: vi.fn(), isPending: false },
  restaurar: { mutateAsync: vi.fn(), isPending: false },
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/ui/select", () => import("@/test/selectDeTeste"));
vi.mock("@/hooks/useNotificationTemplates", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useNotificationTemplates")>()),
  useNotificationTemplates: () => ({ data: estado.modelos, isLoading: false, error: null }),
  useSaveNotificationTemplate: () => salvar,
  useResetNotificationTemplate: () => restaurar,
}));

const PERSONALIZADO: NotificationTemplate = {
  event_type: "novo_lead",
  personalizado: true,
  title_template: "Lead novo, {{user.first_name}}",
  body_template: "{{body}}",
  email_subject: "{{title}}",
  email_html: "<p>{{body}}</p>",
  whatsapp_text: "{{title}}",
  whatsapp_template_name: null,
} as NotificationTemplate;

beforeEach(() => {
  estado.modelos = [PERSONALIZADO];
  salvar.mutateAsync = vi.fn().mockResolvedValue(undefined);
  restaurar.mutateAsync = vi.fn().mockResolvedValue(undefined);
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
});

describe("NotificationTemplatesSettings", () => {
  it("numa seção do kit, com a prévia preenchida com o exemplo", () => {
    render(<NotificationTemplatesSettings />);
    expect(screen.getByRole("heading", { level: 2, name: "Modelos dos avisos" })).toBeInTheDocument();
    expect(screen.getByTestId("template-preview")).toHaveTextContent("Lead novo, Ana");
    expect(screen.getByLabelText("Título")).toHaveValue("Lead novo, {{user.first_name}}");
    // O seletor do aviso com a caixa dos campos do kit, como os outros Select de formulário.
    expect(screen.getByTestId("template-event")).toHaveClass(classesCampo.gatilho);
  });

  it("salvar avisa", async () => {
    render(<NotificationTemplatesSettings />);
    fireEvent.click(screen.getByTestId("template-save"));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Modelo salvo."));
  });

  it("restaurar pede confirmação; Voltar não restaura", async () => {
    render(<NotificationTemplatesSettings />);
    fireEvent.click(screen.getByTestId("template-reset"));
    const confirmacao = await screen.findByRole("alertdialog");
    expect(within(confirmacao).getByRole("heading", { name: "Restaurar o modelo padrão?" })).toBeInTheDocument();
    expect(confirmacao).toHaveTextContent('O texto personalizado de "Novo lead" sai nos três canais');
    fireEvent.click(within(confirmacao).getByRole("button", { name: "Voltar" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(restaurar.mutateAsync).not.toHaveBeenCalled();
  });

  it("confirmar restaura, sem aviso de sucesso (os campos voltam na tela)", async () => {
    render(<NotificationTemplatesSettings />);
    fireEvent.click(screen.getByTestId("template-reset"));
    const confirmacao = await screen.findByRole("alertdialog");
    fireEvent.click(within(confirmacao).getByRole("button", { name: "Restaurar padrão" }));
    await waitFor(() => expect(restaurar.mutateAsync).toHaveBeenCalledWith("novo_lead"));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("sem inglês nem jargão nos rótulos", () => {
    render(<NotificationTemplatesSettings />);
    const textos = document.body.textContent ?? "";
    expect(textos).not.toMatch(/Template aprovado|Corpo \(HTML|Variáveis:/);
    expect(screen.getByLabelText("Nome do modelo aprovado pela Meta")).toBeInTheDocument();
  });
});
