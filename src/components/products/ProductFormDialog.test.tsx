import { useState } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import type { Product } from "@/hooks/useProducts";
import { ProductFormDialog } from "./ProductFormDialog";

const { banco } = vi.hoisted(() => ({
  banco: {
    criar: vi.fn(),
    editar: vi.fn(),
    mesmoNome: vi.fn(),
  },
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/ui/select", () => import("@/test/selectDeTeste"));
vi.mock("@/hooks/useProducts", () => ({
  useCreateProduct: () => ({ mutateAsync: banco.criar, isPending: false }),
  useUpdateProduct: () => ({ mutateAsync: banco.editar, isPending: false }),
  useProdutoComMesmoNome: () => ({ mutateAsync: banco.mesmoNome, isPending: false }),
}));

const produto = (parcial: Partial<Product>): Product =>
  ({
    id: "p1", name: "Plano Pro", description: null, price: 100, is_active: true, kind: "product",
    billing: "one_time", unit: null, duration_minutes: null, setup_fee: 0, track_stock: false,
    stock_quantity: null, stock_minimum_alert: null, ...parcial,
  }) as Product;

const EXISTENTE = produto({ id: "p9", name: "Plano Pró", price: 250, description: "O de verdade" });

const nome = () => screen.getByLabelText("Nome") as HTMLInputElement;
const digitar = (texto: string) => fireEvent.change(nome(), { target: { value: texto } });
const salvar = () => fireEvent.click(screen.getByTestId("product-submit"));

// O Switch do Radix mede o tamanho com ResizeObserver, que o jsdom não tem.
beforeAll(() => {
  if (!globalThis.ResizeObserver) {
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
  }
});

beforeEach(() => {
  banco.criar.mockReset().mockResolvedValue({ id: "novo" });
  banco.editar.mockReset().mockResolvedValue({});
  banco.mesmoNome.mockReset().mockResolvedValue(null);
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
});

describe("ProductFormDialog: nome repetido", () => {
  it("criar com o nome de um produto que existe não grava e mostra o aviso", async () => {
    banco.mesmoNome.mockResolvedValue(EXISTENTE);
    render(<ProductFormDialog open onOpenChange={() => {}} onAbrirExistente={() => {}} />);
    digitar("  plano pro ");
    salvar();

    const aviso = await screen.findByTestId("product-duplicate-alert");
    expect(aviso).toHaveAttribute("role", "alert");
    expect(aviso).toHaveTextContent("Já existe um produto com este nome: Plano Pró.");
    expect(banco.mesmoNome).toHaveBeenCalledWith({ nome: "plano pro", excluirId: undefined });
    expect(banco.criar).not.toHaveBeenCalled();
  });

  it("nome livre grava", async () => {
    const fechar = vi.fn();
    render(<ProductFormDialog open onOpenChange={fechar} />);
    digitar("Mentoria");
    salvar();

    await waitFor(() => expect(banco.criar).toHaveBeenCalled());
    expect(banco.criar.mock.calls[0][0]).toMatchObject({ name: "Mentoria" });
    expect(fechar).toHaveBeenCalledWith(false);
  });

  it("\"Abrir o produto\" chama onAbrirExistente com o produto achado", async () => {
    banco.mesmoNome.mockResolvedValue(EXISTENTE);
    const abrir = vi.fn();
    render(<ProductFormDialog open onOpenChange={() => {}} onAbrirExistente={abrir} />);
    digitar("Plano Pro");
    salvar();

    fireEvent.click(await screen.findByRole("button", { name: "Abrir o produto" }));
    expect(abrir).toHaveBeenCalledWith(EXISTENTE);
  });

  it("sem onAbrirExistente, o aviso vem sem o botão", async () => {
    banco.mesmoNome.mockResolvedValue(EXISTENTE);
    render(<ProductFormDialog open onOpenChange={() => {}} />);
    digitar("Plano Pro");
    salvar();

    await screen.findByTestId("product-duplicate-alert");
    expect(screen.queryByRole("button", { name: "Abrir o produto" })).toBeNull();
  });

  it("a janela troca para a edição do produto aberto, com os dados dele", async () => {
    banco.mesmoNome.mockResolvedValue(EXISTENTE);
    function Pagina() {
      const [editing, setEditing] = useState<Product | null>(null);
      return <ProductFormDialog open onOpenChange={() => {}} product={editing} onAbrirExistente={(p) => setEditing(p)} />;
    }
    render(<Pagina />);
    expect(screen.getByText("Novo item")).toBeInTheDocument();
    digitar("Plano Pro");
    salvar();

    fireEvent.click(await screen.findByRole("button", { name: "Abrir o produto" }));

    await waitFor(() => expect(screen.getByText("Editar item")).toBeInTheDocument());
    expect(nome().value).toBe("Plano Pró");
    expect((screen.getByLabelText("Descrição") as HTMLTextAreaElement).value).toBe("O de verdade");
    expect(screen.queryByTestId("product-duplicate-alert")).toBeNull();
    // O botão do aviso sumiu: o foco vai para o nome do produto aberto, e não se perde na janela.
    await waitFor(() => expect(document.activeElement).toBe(nome()));
  });

  it("o aviso fica perto do botão de salvar e descreve o campo do nome", async () => {
    banco.mesmoNome.mockResolvedValue(EXISTENTE);
    render(<ProductFormDialog open onOpenChange={() => {}} onAbrirExistente={() => {}} />);
    digitar("Plano Pro");
    salvar();

    const aviso = await screen.findByTestId("product-duplicate-alert");
    // Depois do último campo e logo antes do "Criar item": a janela rola, e quem clicou vê o aviso.
    const ativo = screen.getByLabelText("Item ativo");
    expect(ativo.compareDocumentPosition(aviso) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(aviso.compareDocumentPosition(screen.getByTestId("product-submit")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(nome()).toHaveAttribute("aria-invalid", "true");
    expect(nome().getAttribute("aria-describedby")).toBe(aviso.id);
  });

  it("com o aviso, a janela rola até os botões, que o aviso empurrou para baixo", async () => {
    // O jsdom não tem `scrollIntoView`: um espião no lugar, só neste teste.
    const original = Element.prototype.scrollIntoView;
    const rolar = vi.fn();
    Element.prototype.scrollIntoView = rolar;
    try {
      banco.mesmoNome.mockResolvedValue(EXISTENTE);
      render(<ProductFormDialog open onOpenChange={() => {}} onAbrirExistente={() => {}} />);
      digitar("Plano Pro");
      salvar();
      await screen.findByTestId("product-duplicate-alert");
      await waitFor(() => expect(rolar).toHaveBeenCalledWith({ block: "nearest" }));
      // O rodapé inteiro: no celular, o "Cancelar" fica embaixo do "Criar item".
      const rodape = screen.getByTestId("product-submit").parentElement!;
      expect(rodape).toContainElement(screen.getByRole("button", { name: "Cancelar" }));
      expect(rolar.mock.contexts).toContain(rodape);
    } finally {
      if (original) Element.prototype.scrollIntoView = original;
      else Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    }
  });

  it("quando o aviso sai (o nome mudou), a janela não rola de novo: a pessoa está no nome, lá em cima", async () => {
    const original = Element.prototype.scrollIntoView;
    const rolar = vi.fn();
    Element.prototype.scrollIntoView = rolar;
    try {
      banco.mesmoNome.mockResolvedValue(EXISTENTE);
      render(<ProductFormDialog open onOpenChange={() => {}} />);
      digitar("Plano Pro");
      salvar();
      await screen.findByTestId("product-duplicate-alert");
      await waitFor(() => expect(rolar).toHaveBeenCalledTimes(1));
      digitar("Plano Pro 2");
      expect(screen.queryByTestId("product-duplicate-alert")).toBeNull();
      expect(rolar).toHaveBeenCalledTimes(1);
    } finally {
      if (original) Element.prototype.scrollIntoView = original;
      else Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    }
  });

  it("mudar o nome tira o aviso", async () => {
    banco.mesmoNome.mockResolvedValue(EXISTENTE);
    render(<ProductFormDialog open onOpenChange={() => {}} />);
    digitar("Plano Pro");
    salvar();
    await screen.findByTestId("product-duplicate-alert");

    digitar("Plano Pro 2");
    expect(screen.queryByTestId("product-duplicate-alert")).toBeNull();
  });

  it("se a checagem falhar, avisa e não grava", async () => {
    banco.mesmoNome.mockRejectedValue(new Error("caiu"));
    render(<ProductFormDialog open onOpenChange={() => {}} />);
    digitar("Mentoria");
    salvar();

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Não deu para conferir se o produto já existe. Tente de novo."),
    );
    expect(banco.criar).not.toHaveBeenCalled();
  });

  it("editar mantendo o nome, mesmo em outra caixa, não confere e grava", async () => {
    const atual = produto({ id: "p1", name: "Plano Pro" });
    render(<ProductFormDialog open onOpenChange={() => {}} product={atual} />);
    digitar("PLANO  PRÓ");
    salvar();

    await waitFor(() => expect(banco.editar).toHaveBeenCalled());
    expect(banco.mesmoNome).not.toHaveBeenCalled();
    expect(banco.editar.mock.calls[0][0]).toMatchObject({ id: "p1", name: "PLANO  PRÓ" });
  });

  it("editar para o nome de outro confere sem contar o próprio e não grava", async () => {
    banco.mesmoNome.mockResolvedValue(EXISTENTE);
    const atual = produto({ id: "p1", name: "Mentoria" });
    render(<ProductFormDialog open onOpenChange={() => {}} product={atual} />);
    digitar("Plano Pro");
    salvar();

    await screen.findByTestId("product-duplicate-alert");
    expect(banco.mesmoNome).toHaveBeenCalledWith({ nome: "Plano Pro", excluirId: "p1" });
    expect(banco.editar).not.toHaveBeenCalled();
  });
});

describe("ProductFormDialog: aoSalvar", () => {
  // O relógio: 1000 antes de gravar, 5000 depois. O `desde` tem que ser o de antes.
  const ANTES = 1000;
  const DEPOIS = 5000;
  const gravar = (resposta: unknown) => async () => {
    vi.mocked(Date.now).mockReturnValue(DEPOIS);
    return resposta;
  };

  beforeEach(() => {
    vi.spyOn(Date, "now").mockReturnValue(ANTES);
    banco.criar.mockImplementation(gravar({ id: "novo" }));
    banco.editar.mockImplementation(gravar({}));
  });
  afterEach(() => {
    vi.mocked(Date.now).mockRestore();
  });

  it("criar com aoSalvar: chama com o id novo e o relógio de antes de gravar, sem aviso de sucesso", async () => {
    const aoSalvar = vi.fn();
    const fechar = vi.fn();
    render(<ProductFormDialog open onOpenChange={fechar} aoSalvar={aoSalvar} />);
    digitar("Mentoria");
    salvar();

    await waitFor(() => expect(aoSalvar).toHaveBeenCalledWith({ id: "novo", criado: true, desde: ANTES }));
    expect(toast.success).not.toHaveBeenCalled();
    expect(fechar).toHaveBeenCalledWith(false);
  });

  it("editar com aoSalvar: chama com o id do item e criado falso", async () => {
    const aoSalvar = vi.fn();
    render(<ProductFormDialog open onOpenChange={() => {}} product={produto({ id: "p1" })} aoSalvar={aoSalvar} />);
    salvar();

    await waitFor(() => expect(aoSalvar).toHaveBeenCalledWith({ id: "p1", criado: false, desde: ANTES }));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("sem aoSalvar (aberta de outro lugar), avisa como sempre", async () => {
    render(<ProductFormDialog open onOpenChange={() => {}} />);
    digitar("Mentoria");
    salvar();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Item criado."));
  });

  it("nome repetido não grava nem chama aoSalvar", async () => {
    banco.mesmoNome.mockResolvedValue(EXISTENTE);
    const aoSalvar = vi.fn();
    render(<ProductFormDialog open onOpenChange={() => {}} aoSalvar={aoSalvar} />);
    digitar("Plano Pro");
    salvar();
    await screen.findByTestId("product-duplicate-alert");
    expect(aoSalvar).not.toHaveBeenCalled();
  });
});

describe("ProductFormDialog: janela", () => {
  it("a janela rola por dentro: o salvar fica alcançável no celular", () => {
    render(<ProductFormDialog open onOpenChange={() => {}} />);
    expect(screen.getByTestId("product-dialog")).toHaveClass("max-h-[90dvh]", "overflow-y-auto");
  });

  it("chama de item: título, botão de criar e o aviso de salvo", async () => {
    render(<ProductFormDialog open onOpenChange={() => {}} product={produto({ id: "p1" })} />);
    expect(screen.getByText("Editar item")).toBeInTheDocument();
    salvar();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Item salvo."));
  });

  it("no novo, o botão é \"Criar item\"", () => {
    render(<ProductFormDialog open onOpenChange={() => {}} />);
    expect(screen.getByTestId("product-submit")).toHaveTextContent("Criar item");
  });

  it("produto tem Unidade e Taxa em duas colunas; serviço ganha a Duração, em três", () => {
    render(<ProductFormDialog open onOpenChange={() => {}} product={produto({ kind: "product" })} />);
    expect(screen.getByTestId("product-unidade-taxa")).toHaveClass("sm:grid-cols-2");
    expect(screen.queryByLabelText("Duração (min)")).toBeNull();
  });

  it("serviço: Unidade, Duração e Taxa em três colunas", () => {
    render(<ProductFormDialog open onOpenChange={() => {}} product={produto({ kind: "service", billing: "hourly" })} />);
    expect(screen.getByTestId("product-unidade-taxa")).toHaveClass("sm:grid-cols-3");
    expect(screen.getByLabelText("Duração (min)")).toBeInTheDocument();
  });
});
