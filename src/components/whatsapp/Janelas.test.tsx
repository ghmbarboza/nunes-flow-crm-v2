import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import type { Conversation } from "@/hooks/useConversations";

/**
 * As janelas das Conversas rolam por dentro no celular: com o teclado aberto numa tela
 * de 390×844, o botão de confirmar continua ao alcance. Os hooks são de mentira.
 */

const mut = { mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false };
vi.mock("@/hooks/useOrgMembers", () => ({ useOrgMembers: () => ({ data: [] }) }));
vi.mock("@/hooks/useConversations", async (original) => ({
  ...(await original<typeof import("@/hooks/useConversations")>()),
  useUpdateConversation: () => mut,
  useLinkConversationContact: () => mut,
}));
vi.mock("@/hooks/useContacts", () => ({ useContacts: () => ({ data: [], isLoading: false }), useCreateContact: () => mut }));
vi.mock("@/hooks/useMessageTemplates", () => ({
  useMessageTemplates: () => ({ data: { templates: [] }, isLoading: false, error: null }),
  useSendTemplateMessage: () => mut,
}));
vi.mock("@/hooks/useAIConfig", () => ({ useAIConfig: () => ({ data: null }), useUpsertAIConfig: () => mut }));
vi.mock("@/hooks/useDiagnoseAI", async (original) => ({
  ...(await original<typeof import("@/hooks/useDiagnoseAI")>()),
  useDiagnoseAIError: () => mut,
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
// O Reportar mostra as categorias só ao admin (quem não é admin lê o aviso).
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ isAdmin: true }) }));

import { TransferDialog } from "./TransferDialog";
import { LinkContactDialog } from "./LinkContactDialog";
import { SendTemplateDialog } from "./SendTemplateDialog";
import { ReportAIResponseDialog } from "./ReportAIResponseDialog";

const conversa = {
  id: "c1", channel: "whatsapp", phone_number: "5511999990000", channel_contact_name: "Ana",
  contact: null, status: "ai_active", provider: "meta_official",
} as unknown as Conversation;

const rolaPorDentro = (testId: string) =>
  expect(screen.getByTestId(testId)).toHaveClass("max-h-[90dvh]", "overflow-y-auto");

describe("janelas das Conversas no celular", () => {
  it("Transferir rola por dentro", () => {
    render(<TransferDialog conversationId="c1" onOpenChange={vi.fn()} />);
    rolaPorDentro("transfer-dialog");
    expect(screen.getByRole("button", { name: "Transferir" })).toBeInTheDocument();
  });

  it("Vincular contato rola por dentro, e a busca tem nome", () => {
    render(<LinkContactDialog conversation={conversa} onOpenChange={vi.fn()} />);
    rolaPorDentro("link-contact-dialog");
    expect(screen.getByRole("textbox", { name: "Buscar contato" })).toHaveAttribute("placeholder", "Nome ou e-mail");
  });

  it("Enviar template rola por dentro", () => {
    render(
      <MemoryRouter>
        <SendTemplateDialog conversation={conversa} onOpenChange={vi.fn()} />
      </MemoryRouter>,
    );
    rolaPorDentro("template-dialog");
  });

  it("Reportar resposta rola por dentro, e a categoria escolhida diz que está marcada", () => {
    render(<ReportAIResponseDialog messageId="m1" onOpenChange={vi.fn()} />);
    rolaPorDentro("report-ai-dialog");
    const marcadas = screen.getAllByTestId("report-category").filter((b) => b.getAttribute("aria-pressed") === "true");
    expect(marcadas).toHaveLength(1);
  });
});
