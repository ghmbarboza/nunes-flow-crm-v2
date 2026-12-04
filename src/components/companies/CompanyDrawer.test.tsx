import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Company, CompanyContact, CompanyDeal } from "@/hooks/useCompanies";
import { CompanyDrawer } from "./CompanyDrawer";

const { dados } = vi.hoisted(() => ({
  dados: { contatos: [] as unknown[], negocios: [] as unknown[] },
}));

const ACME = {
  id: "c1", name: "Acme", domain: "acme.com.br", website: null, industry: "Varejo", size: "11-50", owner_id: "u1",
} as Company;

vi.mock("@/hooks/useCompanies", () => ({
  useCompany: () => ({ data: ACME, isLoading: false }),
  useCompanyContacts: () => ({ data: dados.contatos, isLoading: false }),
  useCompanyDeals: () => ({ data: dados.negocios, isLoading: false }),
}));
vi.mock("@/hooks/useOrgMembers", () => ({ useOrgMemberNames: () => new Map([["u1", "Bia Rocha"]]) }));
vi.mock("@/components/contacts/ContactStatusBadge", () => ({ ContactStatusBadge: () => <span>Lead</span> }));

beforeEach(() => {
  dados.contatos = [];
  dados.negocios = [];
});

function gaveta() {
  const onEdit = vi.fn();
  const onSelectContact = vi.fn();
  render(<CompanyDrawer companyId="c1" onOpenChange={() => {}} onEdit={onEdit} onSelectContact={onSelectContact} />);
  return { onEdit, onSelectContact };
}

describe("CompanyDrawer", () => {
  it("mostra os dados com 'Responsável' (não 'Owner') e 'Não informado' no que falta", () => {
    gaveta();
    const painel = screen.getByTestId("company-drawer");
    expect(screen.getByRole("heading", { name: "Acme" })).toBeInTheDocument();
    expect(screen.getByText("Responsável")).toBeInTheDocument();
    expect(screen.getByText("Bia Rocha")).toBeInTheDocument();
    expect(screen.getByText("11-50 funcionários")).toBeInTheDocument();
    expect(screen.getByText("Não informado")).toBeInTheDocument();
    expect(painel).not.toHaveTextContent(/owner/i);
    expect(painel.textContent).not.toMatch(/—/);
  });

  it("'Editar' abre a edição da empresa", () => {
    const { onEdit } = gaveta();
    fireEvent.click(screen.getByRole("button", { name: "Editar" }));
    expect(onEdit).toHaveBeenCalledWith(ACME);
  });

  it("sem contatos e sem negócios: o vazio de cada bloco", () => {
    gaveta();
    expect(screen.getByRole("heading", { name: "Nenhum contato ligado" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Nenhum negócio ligado" })).toBeInTheDocument();
  });

  it("contatos e negócios ficam em listas mascaradas, e o contato abre", () => {
    dados.contatos = [
      { id: "k1", first_name: "Ana", last_name: "Souza", email: "ana@acme.com.br", phone: null, title: "Compras", status: "lead" },
    ] as CompanyContact[];
    dados.negocios = [
      { id: "d1", title: "Pedido grande", value: 5000, currency: "BRL", status: "open", close_date: null, stage: { name: "Proposta", color: "#000" } },
    ] as CompanyDeal[];
    const { onSelectContact } = gaveta();

    const ana = screen.getByRole("button", { name: /Ana Souza/ });
    expect(ana).toHaveTextContent("Compras · ana@acme.com.br");
    expect(ana.closest("[data-via-mask]")).not.toBeNull();
    expect(screen.getByText("Pedido grande").closest("[data-via-mask]")).not.toBeNull();
    expect(screen.getByText("Proposta")).toBeInTheDocument();

    fireEvent.click(ana);
    expect(onSelectContact).toHaveBeenCalledWith("k1");
  });

  it("o fundo do item é classe: o hover do contato não perde para um estilo inline", () => {
    dados.contatos = [
      { id: "k1", first_name: "Ana", last_name: "Souza", email: null, phone: null, title: null, status: "lead" },
    ] as CompanyContact[];
    dados.negocios = [
      { id: "d1", title: "Pedido grande", value: 5000, currency: "BRL", status: "open", close_date: null, stage: null },
    ] as CompanyDeal[];
    gaveta();
    const ana = screen.getByRole("button", { name: /Ana Souza/ });
    expect(ana).not.toHaveAttribute("style");
    expect(ana).toHaveClass("bg-[color:var(--via-canvas)]", "hover:bg-accent", "focus-visible:[box-shadow:var(--via-anel)]");
    const negocio = screen.getByText("Pedido grande").closest("li")!;
    expect(negocio).not.toHaveAttribute("style");
    expect(negocio).toHaveClass("bg-[color:var(--via-canvas)]");
  });
});
