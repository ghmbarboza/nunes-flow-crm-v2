import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { toast } from "sonner";
import type { Product } from "@/hooks/useProducts";
import type { Salvo } from "@/hooks/useResultadoNaLista";
import ProductsPage from "./ProductsPage";

/**
 * A tela de Produtos e serviços: cabeçalho, "Mais ações", busca, status à vista, tipo, o
 * vazio e o resultado depois de salvar. A tabela é a de verdade; dados e janelas, de mentira.
 */

const { estado, janela } = vi.hoisted(() => ({
  estado: { data: undefined as Product[] | undefined, dataUpdatedAt: 0 },
  janela: {
    props: null as null | {
      open: boolean;
      product?: Product | null;
      aoSalvar?: (s: Salvo) => void;
      onAbrirExistente?: (p: Product) => void;
    },
  },
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/ui/select", () => import("@/test/selectDeTeste"));
vi.mock("@/components/AppShell", () => ({ AppShell: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock("@/components/products/ProductImportDialog", () => ({
  ProductImportDialog: (p: { open: boolean }) => <div data-testid="importar" data-aberta={String(p.open)} />,
}));
vi.mock("@/components/products/ProductFormDialog", () => ({
  ProductFormDialog: (p: NonNullable<typeof janela.props>) => {
    janela.props = p;
    return <div data-testid="janela" data-aberta={String(p.open)} data-produto={p.product?.id ?? ""} />;
  },
}));
vi.mock("@/hooks/useProducts", () => ({
  useProducts: () => ({ data: estado.data, isLoading: false, error: null, dataUpdatedAt: estado.dataUpdatedAt }),
  useDeleteProduct: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useProductMetrics: () => ({ data: new Map() }),
}));

const item = (id: string, name: string, extra: Partial<Product> = {}) =>
  ({
    id, name, description: null, price: 10, currency: "BRL", is_active: true, kind: "product", billing: "one_time",
    track_stock: false, stock_quantity: null, stock_minimum_alert: null, ...extra,
  }) as Product;

const CANECA = item("p1", "Caneca", { description: "De cerâmica azul" });
const CONSULTORIA = item("p2", "Consultoria", { kind: "service", billing: "hourly" });
const VELHO = item("p3", "Plano velho", { kind: "subscription", is_active: false });

beforeEach(() => {
  estado.data = [CANECA, CONSULTORIA, VELHO];
  estado.dataUpdatedAt = 100;
  janela.props = null;
  vi.mocked(toast.success).mockClear();
});

const nomes = () =>
  screen.queryAllByTestId("product-row").map((l) => within(l).getAllByRole("button")[0].firstChild?.firstChild?.textContent);
const busca = () => screen.getByRole("textbox", { name: "Buscar produtos e serviços" });
const status = () => screen.getByRole("radiogroup", { name: "Filtrar por status" });
const tipo = () => screen.getByTestId("product-kind-filter") as HTMLSelectElement;

function salvarERecarregar(salvo: Salvo, lista: Product[], rerender: () => void) {
  act(() => janela.props!.aoSalvar!(salvo));
  estado.data = lista;
  estado.dataUpdatedAt = salvo.desde + 1;
  act(() => rerender());
}

describe("ProductsPage: cabeçalho", () => {
  it("título 'Produtos e serviços' e a contagem de itens", () => {
    render(<ProductsPage />);
    expect(screen.getByRole("heading", { level: 1, name: "Produtos e serviços" })).toBeInTheDocument();
    expect(screen.getByText("3 itens")).toBeInTheDocument();
  });

  it("um item só: '1 item'", () => {
    estado.data = [CANECA];
    render(<ProductsPage />);
    expect(screen.getByText("1 item")).toBeInTheDocument();
  });

  it("'Mais ações' tem 'Importar produtos', que abre a importação", () => {
    render(<ProductsPage />);
    const mais = screen.getByTestId("products-mais");
    expect(mais).toHaveAccessibleName("Mais ações");
    expect(screen.getByTestId("importar")).toHaveAttribute("data-aberta", "false");
    fireEvent.keyDown(mais, { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "Importar produtos" }));
    expect(screen.getByTestId("importar")).toHaveAttribute("data-aberta", "true");
  });

  it("'Novo item' abre a janela vazia", () => {
    render(<ProductsPage />);
    fireEvent.click(screen.getByTestId("product-new"));
    expect(screen.getByTestId("product-new")).toHaveTextContent("Novo item");
    expect(screen.getByTestId("janela")).toHaveAttribute("data-aberta", "true");
    expect(screen.getByTestId("janela")).toHaveAttribute("data-produto", "");
  });
});

describe("ProductsPage: filtros", () => {
  it("a busca procura no nome e na descrição", () => {
    render(<ProductsPage />);
    expect(busca()).toHaveAttribute("placeholder", "Nome ou descrição");
    fireEvent.change(busca(), { target: { value: "azul" } });
    expect(nomes()).toEqual(["Caneca"]);
  });

  it("o status fica à vista com a contagem, começa em Todos e filtra", () => {
    render(<ProductsPage />);
    const radios = within(status()).getAllByRole("radio");
    expect(radios.map((r) => r.getAttribute("aria-label"))).toEqual(["Todos, 3", "Ativos, 2", "Inativos, 1"]);
    expect(radios[0]).toHaveAttribute("aria-checked", "true");
    expect(nomes()).toHaveLength(3);

    act(() => fireEvent.click(radios[2]));
    expect(nomes()).toEqual(["Plano velho"]);
    act(() => fireEvent.click(radios[1]));
    expect(nomes()).toEqual(["Caneca", "Consultoria"]);
  });

  it("a contagem do status segue a busca e o tipo", () => {
    render(<ProductsPage />);
    fireEvent.change(tipo(), { target: { value: "service" } });
    expect(within(status()).getAllByRole("radio").map((r) => r.getAttribute("aria-label"))).toEqual([
      "Todos, 1", "Ativos, 1", "Inativos, 0",
    ]);
  });

  it("o tipo em lista: Todos os tipos, Produto, Serviço e Assinatura", () => {
    render(<ProductsPage />);
    expect(tipo()).toHaveAccessibleName("Filtrar por tipo");
    expect(Array.from(tipo().options).map((o) => o.text)).toEqual(["Todos os tipos", "Produto", "Serviço", "Assinatura"]);
    fireEvent.change(tipo(), { target: { value: "service" } });
    expect(nomes()).toEqual(["Consultoria"]);
  });
});

describe("ProductsPage: vazio", () => {
  it("sem itens: o que falta, por que importa e o botão de criar", () => {
    estado.data = [];
    render(<ProductsPage />);
    expect(screen.getByRole("heading", { name: "Nenhum produto ou serviço ainda" })).toBeInTheDocument();
    const botoes = screen.getAllByRole("button", { name: "Novo item" });
    expect(botoes).toHaveLength(2);
    fireEvent.click(botoes[1]);
    expect(screen.getByTestId("janela")).toHaveAttribute("data-aberta", "true");
  });

  it("filtro sem resultado: 'Limpar filtros' volta busca, status e tipo ao começo", () => {
    render(<ProductsPage />);
    fireEvent.change(tipo(), { target: { value: "service" } });
    act(() => fireEvent.click(within(status()).getAllByRole("radio")[2]));
    expect(screen.getByRole("heading", { name: "Nenhum item com estes filtros" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));
    expect(tipo().value).toBe("__all__");
    expect(within(status()).getAllByRole("radio")[0]).toHaveAttribute("aria-checked", "true");
    expect(nomes()).toHaveLength(3);
  });
});

describe("ProductsPage: depois de salvar", () => {
  it("a página passa o aoSalvar para a janela, junto do onAbrirExistente", () => {
    render(<ProductsPage />);
    expect(janela.props?.aoSalvar).toBeTypeOf("function");
    expect(janela.props?.onAbrirExistente).toBeTypeOf("function");
    // Abrir o existente troca a janela para a edição dele.
    act(() => janela.props!.onAbrirExistente!(CANECA));
    expect(screen.getByTestId("janela")).toHaveAttribute("data-produto", CANECA.id);
  });

  it("criado e à vista: a linha brilha, sem aviso", () => {
    const { rerender } = render(<ProductsPage />);
    salvarERecarregar({ id: "p4", criado: true, desde: 200 }, [CANECA, CONSULTORIA, VELHO, item("p4", "Bolsa")], () =>
      rerender(<ProductsPage />),
    );
    const linha = screen.getAllByTestId("product-row").find((l) => l.textContent?.includes("Bolsa"))!;
    expect(linha.className).toMatch(/linhaDestaque/);
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("criado e escondido pelo filtro: avisa", () => {
    const { rerender } = render(<ProductsPage />);
    fireEvent.change(tipo(), { target: { value: "service" } });
    salvarERecarregar({ id: "p4", criado: true, desde: 200 }, [CANECA, CONSULTORIA, VELHO, item("p4", "Bolsa")], () =>
      rerender(<ProductsPage />),
    );
    expect(toast.success).toHaveBeenCalledWith("Item criado. Ele não aparece com o filtro de agora.");
  });

  it("editado e fora do filtro: avisa que saiu", () => {
    const { rerender } = render(<ProductsPage />);
    act(() => fireEvent.click(within(status()).getAllByRole("radio")[1]));
    salvarERecarregar({ id: "p1", criado: false, desde: 200 }, [{ ...CANECA, is_active: false }, CONSULTORIA, VELHO], () =>
      rerender(<ProductsPage />),
    );
    expect(toast.success).toHaveBeenCalledWith("Item salvo. Ele saiu do filtro de agora.");
  });

  it("salvo mas fora da lista carregada: o aviso curto", () => {
    const { rerender } = render(<ProductsPage />);
    salvarERecarregar({ id: "p9", criado: false, desde: 200 }, [CANECA, CONSULTORIA, VELHO], () => rerender(<ProductsPage />));
    expect(toast.success).toHaveBeenCalledWith("Item salvo.");
  });
});
