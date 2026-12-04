import { act, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import type { Product } from "@/hooks/useProducts";
import ProductsPage from "./ProductsPage";

/**
 * A página liga o "Abrir o produto" do aviso de nome repetido: a janela troca para a edição do
 * produto que já existe. A janela e a tabela têm testes próprios: aqui, só a ligação.
 */

const { janela } = vi.hoisted(() => ({
  janela: { props: null as null | { open: boolean; product?: Product | null; onAbrirExistente?: (p: Product) => void } },
}));

vi.mock("@/components/AppShell", () => ({ AppShell: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock("@/components/products/ProductsTable", () => ({ ProductsTable: () => <div data-testid="tabela" /> }));
vi.mock("@/components/products/ProductImportDialog", () => ({ ProductImportDialog: () => null }));
vi.mock("@/components/products/ProductFormDialog", () => ({
  ProductFormDialog: (p: { open: boolean; product?: Product | null; onAbrirExistente?: (p: Product) => void }) => {
    janela.props = p;
    return <div data-testid="janela" data-produto={p.product?.id ?? ""} />;
  },
}));
vi.mock("@/hooks/useProducts", () => ({ useProducts: () => ({ data: [], isLoading: false, error: null }) }));

describe("ProductsPage", () => {
  it("“Abrir o produto” troca a janela para a edição do produto que já existe", () => {
    render(<ProductsPage />);
    expect(janela.props?.onAbrirExistente).toBeTypeOf("function");
    expect(screen.getByTestId("janela")).toHaveAttribute("data-produto", "");

    act(() => janela.props!.onAbrirExistente!({ id: "p9", name: "Plano Pró" } as Product));
    expect(screen.getByTestId("janela")).toHaveAttribute("data-produto", "p9");
  });
});
