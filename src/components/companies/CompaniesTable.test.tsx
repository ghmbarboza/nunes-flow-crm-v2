import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { CONSULTA_DO_CELULAR } from "@/components/via";
import type { Company } from "@/hooks/useCompanies";
import { CompaniesTable } from "./CompaniesTable";

const { banco } = vi.hoisted(() => ({ banco: { excluir: vi.fn() } }));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/hooks/useCompanies", () => ({
  useDeleteCompany: () => ({ mutateAsync: banco.excluir, isPending: false }),
}));
vi.mock("@/hooks/useOrgMembers", () => ({ useOrgMemberNames: () => new Map([["u1", "Bia Rocha"]]) }));

const empresa = (parcial: Partial<Company>): Company =>
  ({
    id: "c1", name: "Acme", domain: null, industry: null, size: null, owner_id: null, website: null,
    ...parcial,
  }) as Company;

const EMPRESAS = [
  empresa({ id: "c1", name: "Acme", domain: "acme.com.br", industry: "Varejo", size: "11-50", owner_id: "u1" }),
  empresa({ id: "c2", name: "Beta" }),
];

function celularLigado(ligado: boolean) {
  window.matchMedia = ((consulta: string) => ({
    matches: ligado && consulta === CONSULTA_DO_CELULAR,
    media: consulta,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}

const original = window.matchMedia;
beforeEach(() => {
  celularLigado(false);
  banco.excluir.mockReset().mockResolvedValue(undefined);
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
});
afterEach(() => {
  window.matchMedia = original;
});

function tabela(props: Partial<Parameters<typeof CompaniesTable>[0]> = {}) {
  const onSelect = vi.fn();
  const onEdit = vi.fn();
  render(
    <CompaniesTable
      companies={EMPRESAS}
      isLoading={false}
      vazio={<p>Sem empresas</p>}
      onSelect={onSelect}
      onEdit={onEdit}
      {...props}
    />,
  );
  return { onSelect, onEdit };
}

/** O menu do Radix abre pelo teclado no jsdom. */
function abrirMenu(nome: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: `Ações para ${nome}` }), { key: "Enter" });
}

describe("CompaniesTable no computador", () => {
  it("mostra nome com o domínio embaixo, setor, tamanho e responsável (não 'Owner')", () => {
    tabela();
    const t = screen.getByRole("table", { name: "Empresas" });
    const titulos = within(t).getAllByRole("columnheader").map((c) => c.textContent);
    expect(titulos).toEqual(["Nome", "Setor", "Tamanho", "Responsável", "Ações"]);
    expect(t).not.toHaveTextContent("Owner");

    const [acme, beta] = screen.getAllByTestId("company-row");
    // O nome é o botão que abre a linha, com o domínio dentro.
    const nome = within(acme).getByRole("button", { name: /^Acme/ });
    expect(nome).toHaveTextContent("Acme");
    expect(nome).toHaveTextContent("acme.com.br");
    expect(acme).toHaveTextContent("Varejo");
    expect(acme).toHaveTextContent("11-50");
    expect(acme).toHaveTextContent("Bia Rocha");
    // Sem dado: nada na tela, "Não informado" para o leitor de tela.
    expect(within(beta).getAllByText("Não informado")).toHaveLength(3);
    expect(within(beta).getAllByText("Não informado")[0]).toHaveClass("sr-only");
  });

  it("a lista de empresas é mascarada para a telemetria", () => {
    tabela();
    expect(screen.getAllByTestId("company-row")[0].closest("[data-via-mask]")).not.toBeNull();
  });

  it("clicar na linha abre a empresa", () => {
    const { onSelect } = tabela();
    fireEvent.click(screen.getByRole("button", { name: "Beta" }));
    expect(onSelect).toHaveBeenCalledWith("c2");
  });

  it("o '...' da linha tem Editar e Excluir", () => {
    const { onEdit, onSelect } = tabela();
    abrirMenu("Acme");
    expect(screen.getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["Editar", "Excluir"]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Editar" }));
    expect(onEdit).toHaveBeenCalledWith(EMPRESAS[0]);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("Excluir pede confirmação, exclui e não dá aviso de sucesso (a linha some)", async () => {
    tabela();
    abrirMenu("Acme");
    fireEvent.click(screen.getByRole("menuitem", { name: "Excluir" }));
    const confirmacao = await screen.findByRole("alertdialog");
    expect(confirmacao).toHaveTextContent('Excluir a empresa "Acme"?');
    expect(confirmacao.textContent).not.toMatch(/—/);
    expect(banco.excluir).not.toHaveBeenCalled();

    fireEvent.click(within(confirmacao).getByRole("button", { name: "Excluir" }));
    await waitFor(() => expect(banco.excluir).toHaveBeenCalledWith("c1"));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("erro ao excluir continua avisando", async () => {
    banco.excluir.mockRejectedValue(new Error("caiu"));
    tabela();
    abrirMenu("Acme");
    fireEvent.click(screen.getByRole("menuitem", { name: "Excluir" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Excluir" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Não foi possível excluir: caiu"));
  });

  it("a empresa salva fica destacada", () => {
    tabela({ destaque: "c2" });
    const [acme, beta] = screen.getAllByTestId("company-row");
    expect(beta.className).toMatch(/linhaDestaque/);
    expect(acme.className).not.toMatch(/linhaDestaque/);
  });

  it("sem empresas mostra o vazio que a página mandou", () => {
    tabela({ companies: [] });
    expect(screen.getByText("Sem empresas")).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
  });
});

describe("CompaniesTable no celular", () => {
  it("vira lista mascarada, com nome, domínio e setor, responsável e o '...'", () => {
    celularLigado(true);
    tabela();
    expect(screen.queryByRole("table")).toBeNull();
    const lista = screen.getByRole("list", { name: "Empresas" });
    expect(lista).toHaveAttribute("data-via-mask");
    const [acme] = within(lista).getAllByTestId("company-row");
    expect(acme.tagName).toBe("LI");
    expect(acme).toHaveTextContent("Acme");
    expect(acme).toHaveTextContent("acme.com.br · Varejo");
    expect(acme).toHaveTextContent("Bia Rocha");
    expect(within(acme).getByRole("button", { name: "Ações para Acme" })).toBeInTheDocument();
  });
});
