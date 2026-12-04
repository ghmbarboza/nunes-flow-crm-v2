import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Contact } from "@/hooks/useContacts";
import { DuplicatesDialog } from "./DuplicatesDialog";

vi.mock("@/components/contacts/MergeContactsDialog", () => ({ MergeContactsDialog: () => null }));

const contato = (id: string, parcial: Partial<Contact>): Contact =>
  ({
    id, first_name: null, last_name: null, email: null, phone: null, whatsapp_phone: null,
    title: null, status: "lead", company_id: null, company: null, source: null, lead_score: 0,
    created_at: "2026-11-12T15:00:00Z", contact_tags: [], ...parcial,
  }) as Contact;

describe("DuplicatesDialog", () => {
  it("contato sem nome aparece como na lista: o e-mail ou \"Sem nome\"", () => {
    render(
      <DuplicatesDialog
        open
        onOpenChange={vi.fn()}
        contacts={[
          contato("c1", { phone: "11999990000", email: "ana@x.com" }),
          contato("c2", { phone: "11999990000" }),
        ]}
      />,
    );
    const par = screen.getByTestId("duplicate-pair");
    expect(par).toHaveTextContent("ana@x.com · Sem nome");
    expect(par).not.toHaveTextContent("(sem nome)");
  });
});
