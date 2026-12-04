import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { ProductImportDialog } from "./ProductImportDialog";

const { banco } = vi.hoisted(() => ({
  banco: {
    porNome: { data: undefined as Map<string, { id: string; name: string }> | undefined, isLoading: false, isError: false },
    ativo: [] as boolean[],
    importar: vi.fn(),
  },
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/ui/select", () => import("@/test/selectDeTeste"));
vi.mock("@/hooks/useProducts", () => ({
  useImportProducts: () => ({ mutateAsync: banco.importar, isPending: false }),
  useProdutosPorNome: (ativo: boolean) => {
    banco.ativo.push(ativo);
    return banco.porNome;
  },
}));

function arquivo(csv: string): File {
  const f = new File([csv], "produtos.csv", { type: "text/csv" });
  // O jsdom daqui não tem Blob.text().
  Object.defineProperty(f, "text", { value: () => Promise.resolve(csv) });
  return f;
}

async function subir(csv: string) {
  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  fireEvent.change(input, { target: { files: [arquivo(csv)] } });
  await screen.findByText("produtos.csv");
}

const existentes = (...nomes: string[]) =>
  new Map(nomes.map((n, i) => [n.toLowerCase(), { id: `p${i}`, name: n }]));

const botao = () => screen.getByTestId("product-import-submit");
const motivoDaLinha = (linha: number) => {
  const celula = screen.getAllByRole("cell").find((c) => c.textContent === String(linha));
  return celula?.nextElementSibling?.textContent;
};

beforeEach(() => {
  banco.porNome = { data: existentes("Plano Pro"), isLoading: false, isError: false };
  banco.ativo = [];
  banco.importar.mockReset().mockResolvedValue({ inserted: 2, puladas: 0 });
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
});

describe("ProductImportDialog: duplicados na prévia", () => {
  it("só lê os nomes com a janela aberta", () => {
    const { rerender } = render(<ProductImportDialog open={false} onOpenChange={() => {}} />);
    rerender(<ProductImportDialog open onOpenChange={() => {}} />);
    expect(banco.ativo[0]).toBe(false);
    expect(banco.ativo.at(-1)).toBe(true);
  });

  it("marca o nome que já existe e o repetido no arquivo, e o botão conta só as que entram", async () => {
    render(<ProductImportDialog open onOpenChange={() => {}} />);
    await subir(["Nome;Preço", "plano pró;10", "Consultoria;20", "  CONSULTORIA ;30", "Mentoria;40"].join("\n"));

    expect(screen.getByText("2 linhas não serão importadas")).toBeInTheDocument();
    expect(screen.getByText(/· 4 linhas$/)).toBeInTheDocument();
    expect(motivoDaLinha(2)).toBe("Já existe um produto com este nome.");
    expect(motivoDaLinha(4)).toBe("Repetido no arquivo, igual à linha 3.");
    expect(botao()).toHaveTextContent("Importar 2 produtos");
    expect(botao()).toBeEnabled();
  });

  it("linha sem nome: motivo sem travessão", async () => {
    render(<ProductImportDialog open onOpenChange={() => {}} />);
    await subir(["Nome;Preço", ";10", "Mentoria;40"].join("\n"));
    expect(motivoDaLinha(2)).toBe("Sem nome. O produto precisa de um nome.");
    expect(botao()).toHaveTextContent("Importar 1 produto");
    // Singular de verdade, sem "linha(s)".
    expect(screen.getByText("1 linha não será importada")).toBeInTheDocument();
    expect(screen.queryByText(/linha\(s\)/)).toBeNull();
  });

  it("importa só as linhas que entram e avisa no fim", async () => {
    banco.importar.mockResolvedValue({ inserted: 1, puladas: 1 });
    const fechar = vi.fn();
    render(<ProductImportDialog open onOpenChange={fechar} />);
    await subir(["Nome;Preço", "Plano Pro;10", "Consultoria;20", "Mentoria;40"].join("\n"));

    fireEvent.click(botao());
    await waitFor(() => expect(toast.success).toHaveBeenCalled());

    const linhas = banco.importar.mock.calls[0][0] as Array<{ name: string }>;
    expect(linhas.map((l) => l.name)).toEqual(["Consultoria", "Mentoria"]);
    // "Já existiam": o que a prévia marcou (Plano Pro) mais o que a mutação achou ao gravar.
    expect(toast.success).toHaveBeenCalledWith("1 produto importado. 2 já existiam.");
    expect(fechar).toHaveBeenCalledWith(false);
  });

  it("no aviso do fim, a linha com problema fica de fora e o repetido já existia", async () => {
    banco.importar.mockResolvedValue({ inserted: 1, puladas: 0 });
    render(<ProductImportDialog open onOpenChange={() => {}} />);
    await subir(["Nome;Preço", "Plano Pro;10", "Consultoria;20", "consultoria;20", "Mentoria;abc"].join("\n"));

    fireEvent.click(botao());
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(toast.success).toHaveBeenCalledWith("1 produto importado. 2 já existiam. 1 linha ficou de fora.");
  });

  it("enquanto os nomes carregam: avisa e não deixa importar", async () => {
    banco.porNome = { data: undefined, isLoading: true, isError: false };
    render(<ProductImportDialog open onOpenChange={() => {}} />);
    await subir(["Nome", "Mentoria"].join("\n"));

    expect(screen.getByText("Conferindo os produtos que já existem…")).toBeInTheDocument();
    expect(botao()).toBeDisabled();
  });

  it("se a leitura falhar: avisa e deixa importar, porque a mutação confere", async () => {
    banco.porNome = { data: undefined, isLoading: false, isError: true };
    render(<ProductImportDialog open onOpenChange={() => {}} />);
    await subir(["Nome", "Plano Pro"].join("\n"));

    expect(
      screen.getByText("Não deu para conferir agora. Os nomes são conferidos de novo na hora de importar."),
    ).toBeInTheDocument();
    expect(screen.queryByText("Conferindo os produtos que já existem…")).toBeNull();
    expect(botao()).toBeEnabled();
    expect(botao()).toHaveTextContent("Importar 1 produto");
  });
});
