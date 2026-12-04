import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { CONSULTA_DO_CELULAR } from "@/components/via";
import type { Product } from "@/hooks/useProducts";
import { ProductsTable } from "./ProductsTable";

const { banco } = vi.hoisted(() => ({ banco: { excluir: vi.fn() } }));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/hooks/useProducts", () => ({
  useDeleteProduct: () => ({ mutateAsync: banco.excluir, isPending: false }),
  useProductMetrics: () => ({ data: new Map([["p1", { deals_in_progress: 3, deals_won: 7 }]]) }),
}));

const produto = (parcial: Partial<Product>): Product =>
  ({
    id: "p1", name: "Caneca", description: null, price: 40, currency: "BRL", is_active: true, kind: "product",
    billing: "one_time", unit: null, duration_minutes: null, setup_fee: 0, track_stock: false,
    stock_quantity: null, stock_minimum_alert: null, ...parcial,
  }) as Product;

const ITENS = [
  produto({ id: "p1", name: "Caneca", description: "De cerâmica", track_stock: true, stock_quantity: 2, stock_minimum_alert: 5 }),
  produto({ id: "p2", name: "Consultoria", kind: "service", billing: "hourly", price: 250 }),
  produto({ id: "p3", name: "Plano Pro", kind: "subscription", billing: "monthly", price: 99, is_active: false }),
  produto({ id: "p4", name: "Camiseta", track_stock: true, stock_quantity: 12, stock_minimum_alert: 5 }),
  produto({ id: "p5", name: "Adesivo" }),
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

function tabela(props: Partial<Parameters<typeof ProductsTable>[0]> = {}) {
  const onEdit = vi.fn();
  render(<ProductsTable products={ITENS} isLoading={false} vazio={<p>Sem itens</p>} onEdit={onEdit} {...props} />);
  return { onEdit };
}

const linha = (nome: string) => screen.getAllByTestId("product-row").find((l) => l.textContent?.includes(nome))!;

describe("ProductsTable no computador", () => {
  it("tem as colunas, com o tipo saindo abaixo de 1280 (em negociação e vendidos ficam)", () => {
    tabela();
    const t = screen.getByRole("table", { name: "Produtos e serviços" });
    const titulos = within(t).getAllByRole("columnheader");
    expect(titulos.map((c) => c.textContent)).toEqual([
      "Nome", "Tipo", "Preço", "Estoque", "Em negociação", "Vendidos", "Status", "Ações",
    ]);
    const esconde = titulos.filter((c) => c.getAttribute("data-esconder") === "1280").map((c) => c.textContent);
    // O tipo está na janela do item; as contas de negócio não estão em outro lugar.
    expect(esconde).toEqual(["Tipo"]);
    // Preço, estoque e as contagens são números: à direita.
    expect(titulos.filter((c) => c.hasAttribute("data-numero")).map((c) => c.textContent)).toEqual([
      "Preço", "Estoque", "Em negociação", "Vendidos",
    ]);
  });

  it("nome com a descrição embaixo, tipo, preço com a cobrança, métricas e status", () => {
    tabela();
    const caneca = linha("Caneca");
    const nome = within(caneca).getByRole("button", { name: /^Caneca/ });
    expect(nome).toHaveTextContent("De cerâmica");
    expect(within(caneca).getByTestId("product-kind-cell")).toHaveTextContent("Produto");
    expect(caneca).toHaveTextContent("3");
    expect(caneca).toHaveTextContent("7");
    expect(within(caneca).getByText("Ativo").closest("[data-tom]")).toHaveAttribute("data-tom", "sucesso");

    const plano = linha("Plano Pro");
    expect(within(plano).getByTestId("product-kind-cell")).toHaveTextContent("Assinatura");
    expect(plano).toHaveTextContent(/99,00\/mês/);
    expect(within(plano).getByText("Inativo").closest("[data-tom]")).toHaveAttribute("data-tom", "neutro");

    expect(linha("Consultoria")).toHaveTextContent(/250,00\/h/);
  });

  it("estoque: ilimitado, a quantidade, e o alerta quando fica abaixo do mínimo", () => {
    tabela();
    const baixo = within(linha("Caneca")).getByTestId("product-stock");
    expect(baixo).toHaveAttribute("data-baixo");
    expect(baixo).toHaveAttribute("title", "Abaixo do mínimo (5)");
    expect(baixo).toHaveTextContent("2, abaixo do mínimo de 5");

    const normal = within(linha("Camiseta")).getByTestId("product-stock");
    expect(normal).toHaveTextContent("12");
    expect(normal).not.toHaveAttribute("data-baixo");

    expect(within(linha("Adesivo")).getByTestId("product-stock")).toHaveTextContent("Ilimitado");
    // Serviço não tem estoque: em branco na tela.
    const servico = within(linha("Consultoria")).getByTestId("product-stock");
    expect(servico).toHaveClass("sr-only");
    expect(servico).toHaveTextContent("Não se aplica");
  });

  it("o estoque baixo e o status ficam num flex de bloco, alinhados com o texto da linha", () => {
    tabela();
    // inline-flex se alinha pela base do ícone e sobe uns 3 px; o flex de bloco centra na célula.
    const baixo = within(linha("Caneca")).getByTestId("product-stock");
    expect(baixo).toHaveClass("flex");
    expect(baixo).not.toHaveClass("inline-flex");
    const status = within(linha("Caneca")).getByTestId("product-status");
    expect(status).toHaveClass("flex", "items-center");
    expect(status).toHaveTextContent("Ativo");
  });

  it("não é lista de pessoas: sem máscara", () => {
    tabela();
    expect(document.querySelector("[data-via-mask]")).toBeNull();
  });

  it("clicar na linha abre a edição; o '...' tem Editar e Excluir", () => {
    const { onEdit } = tabela();
    fireEvent.click(within(linha("Consultoria")).getByRole("button", { name: "Consultoria" }));
    expect(onEdit).toHaveBeenCalledWith(ITENS[1]);

    fireEvent.keyDown(screen.getByRole("button", { name: "Ações para Plano Pro" }), { key: "Enter" });
    expect(screen.getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["Editar", "Excluir"]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Editar" }));
    expect(onEdit).toHaveBeenLastCalledWith(ITENS[2]);
  });

  it("Excluir pede confirmação, exclui e não dá aviso de sucesso (a linha some)", async () => {
    tabela();
    fireEvent.keyDown(screen.getByRole("button", { name: "Ações para Caneca" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "Excluir" }));
    const confirmacao = await screen.findByRole("alertdialog");
    expect(confirmacao.textContent).not.toMatch(/—/);
    expect(banco.excluir).not.toHaveBeenCalled();

    fireEvent.click(within(confirmacao).getByRole("button", { name: "Excluir" }));
    await waitFor(() => expect(banco.excluir).toHaveBeenCalledWith("p1"));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("erro ao excluir continua avisando", async () => {
    banco.excluir.mockRejectedValue(new Error("tem negócio"));
    tabela();
    fireEvent.keyDown(screen.getByRole("button", { name: "Ações para Caneca" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "Excluir" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Excluir" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Não foi possível excluir: tem negócio"));
  });

  it("o item salvo fica destacado", () => {
    tabela({ destaque: "p2" });
    expect(linha("Consultoria").className).toMatch(/linhaDestaque/);
    expect(linha("Caneca").className).not.toMatch(/linhaDestaque/);
  });
});

describe("ProductsTable no celular", () => {
  it("vira lista: nome, tipo e preço embaixo, status ao lado e o '...'", () => {
    celularLigado(true);
    tabela();
    expect(screen.queryByRole("table")).toBeNull();
    const lista = screen.getByRole("list", { name: "Produtos e serviços" });
    const plano = within(lista).getAllByTestId("product-row").find((l) => l.textContent?.includes("Plano Pro"))!;
    expect(plano.tagName).toBe("LI");
    expect(plano).toHaveTextContent(/Assinatura · R\$\s99,00\/mês/);
    expect(within(plano).getByText("Inativo")).toBeInTheDocument();
    expect(within(plano).getByRole("button", { name: "Ações para Plano Pro" })).toBeInTheDocument();
  });

  it("o estoque baixo aparece no detalhe, com o ícone de alerta e o texto em navy", () => {
    celularLigado(true);
    tabela();
    const caneca = screen.getAllByTestId("product-row").find((l) => l.textContent?.includes("Caneca"))!;
    expect(caneca).toHaveTextContent(/Produto · R\$\s40,00 · Estoque baixo: 2/);
    const aviso = within(caneca).getByTestId("product-stock-celular");
    const texto = within(aviso).getByText(/Estoque baixo: 2/);
    expect(texto).toHaveStyle({ color: "var(--via-tinta)" });
    // A cor de alerta fica só no ícone.
    const icone = texto.querySelector("svg")!;
    expect(icone).toHaveAttribute("aria-hidden", "true");
    expect(icone.parentElement).toHaveStyle({ color: "var(--via-coral)" });
    // Quem não está baixo não ganha o aviso.
    const camiseta = screen.getAllByTestId("product-row").find((l) => l.textContent?.includes("Camiseta"))!;
    expect(within(camiseta).queryByTestId("product-stock-celular")).toBeNull();
  });
});
