import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import type { Contact } from "@/hooks/useContacts";
import { ContactDrawer } from "./ContactDrawer";

const ANA = {
  id: "c1", first_name: "Ana", last_name: "Souza", email: null, phone: "1133334444",
  whatsapp_phone: null, title: null, status: "prospect", company_id: null, company: null,
  source: null, lead_score: 72, created_at: "2026-11-12T15:00:00Z",
  contact_tags: [{ tag: { id: "t1", name: "VIP", color: "#ff0000" } }],
} as unknown as Contact;

vi.mock("@/hooks/useContacts", async (original) => ({
  ...(await original<typeof import("@/hooks/useContacts")>()),
  useContact: () => ({ data: ANA, isLoading: false }),
}));
vi.mock("@/hooks/useTags", () => ({
  useTags: () => ({ data: [] }),
  useSetContactTags: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock("@/hooks/useContactTimeline", () => ({ useContactTimeline: () => ({ data: [], isLoading: false }) }));

function abrir() {
  render(
    <MemoryRouter>
      <ContactDrawer contactId="c1" onOpenChange={vi.fn()} onEdit={vi.fn()} />
    </MemoryRouter>,
  );
}

describe("ContactDrawer", () => {
  it("leva à ficha completa do contato", () => {
    abrir();
    expect(screen.getByTestId("contact-ver-ficha")).toHaveAttribute("href", "/contacts/c1");
  });

  it("a pontuação vem em pontos, sem \"Score\"", () => {
    abrir();
    expect(screen.getByText("72 pontos")).toBeInTheDocument();
    expect(screen.queryByText(/Score/)).toBeNull();
  });

  it("o status vem com o ponto, como na lista, e não com o ícone que parece carregando", () => {
    abrir();
    const status = screen.getByText("Prospect");
    expect(status.querySelector("svg")).toBeNull();
    expect(status.querySelector('[aria-hidden="true"] > span')).not.toBeNull();
  });

  it("diz \"E-mail\" e, no campo vazio, \"Não informado\"", () => {
    abrir();
    const rotulo = screen.getByText("E-mail");
    expect(rotulo.parentElement).toHaveTextContent("Não informado");
  });

  it("a tag tem o ponto com a cor dela e o nome em texto", () => {
    abrir();
    const tag = screen.getByTestId("contact-drawer-tag");
    expect(tag).toHaveTextContent("VIP");
    expect(tag.querySelector("[aria-hidden='true']")).toHaveStyle({ background: "#ff0000" });
  });
});
