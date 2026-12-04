import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Contact } from "@/hooks/useContacts";
import { MergeContactsDialog } from "./MergeContactsDialog";
import { ScheduleMessageDialog } from "./ScheduleMessageDialog";

vi.mock("@tanstack/react-query", async (original) => ({
  ...(await original<typeof import("@tanstack/react-query")>()),
  useQuery: () => ({ data: {} }),
}));
vi.mock("@/hooks/useContacts", async (original) => ({
  ...(await original<typeof import("@/hooks/useContacts")>()),
  useMergeContacts: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useContact: () => ({ data: { id: "c1", first_name: "Ana", last_name: null, whatsapp_phone: "5511999990000" } }),
}));
vi.mock("@/hooks/useScheduledMessages", () => ({
  useScheduleMessage: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

const contato = (id: string, parcial: Partial<Contact>): Contact =>
  ({
    id, first_name: null, last_name: null, email: null, phone: null, whatsapp_phone: null,
    title: null, status: "lead", company_id: null, company: null, source: null, lead_score: 0,
    created_at: "2026-11-12T15:00:00Z", contact_tags: [], ...parcial,
  }) as Contact;

describe("MergeContactsDialog", () => {
  it("contato sem nome aparece como na lista, \"Sem nome\"", () => {
    render(
      <MergeContactsDialog
        open
        onOpenChange={vi.fn()}
        pair={{ a: contato("c1", { first_name: "Ana" }), b: contato("c2", {}) }}
      />,
    );
    const janela = screen.getByRole("dialog");
    expect(janela).toHaveTextContent("Sem nome");
    expect(janela).not.toHaveTextContent("(sem nome)");
  });
});

describe("ScheduleMessageDialog", () => {
  it("rola por dentro no celular: o botão de agendar fica alcançável com o teclado aberto", () => {
    render(<ScheduleMessageDialog open onOpenChange={vi.fn()} contactId="c1" />);
    expect(screen.getByRole("dialog")).toHaveClass("max-h-[90dvh]", "overflow-y-auto");
  });
});
