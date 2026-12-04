import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { toast } from "sonner";
import type { EmailTemplate } from "@/hooks/useEmailTemplates";
import type { Salvo } from "@/hooks/useResultadoNaLista";
import EmailTemplatesPage from "./EmailTemplatesPage";

/**
 * A tela de Modelos de e-mail: cabeçalho com a contagem, a tabela que abre a edição, o menu
 * da linha (Editar, Excluir com confirmação), o vazio e o resultado depois de salvar (a linha
 * salva brilha, sem aviso). A tabela é a de verdade; os dados e a janela são de mentira.
 */

type PropsJanela = {
  open: boolean;
  template?: EmailTemplate | null;
  aoSalvar?: (salvo: Salvo) => void;
};

const { estado, janela, excluir } = vi.hoisted(() => ({
  estado: { data: undefined as EmailTemplate[] | undefined, dataUpdatedAt: 0, isLoading: false },
  janela: { props: null as null | PropsJanela },
  excluir: { mutateAsync: vi.fn(), isPending: false },
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/AppShell", () => ({ AppShell: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock("@/components/email/TemplateFormDialog", () => ({
  TemplateFormDialog: (p: PropsJanela) => {
    janela.props = p;
    return <div data-testid="janela" data-aberta={String(p.open)} data-modelo={p.template?.id ?? ""} />;
  },
}));
vi.mock("@/hooks/useEmailTemplates", () => ({
  useEmailTemplates: () => ({ data: estado.data, isLoading: estado.isLoading, error: null, dataUpdatedAt: estado.dataUpdatedAt }),
  useDeleteEmailTemplate: () => excluir,
}));

const modelo = (id: string, name: string, extra: Partial<EmailTemplate> = {}) =>
  ({
    id,
    name,
    subject: `Assunto de ${name}`,
    body_html: "",
    created_at: "2026-11-01T12:00:00Z",
    updated_at: "2026-11-09T12:00:00Z",
    ...extra,
  }) as EmailTemplate;

const BOAS_VINDAS = modelo("t1", "Boas-vindas");
const RETORNO = modelo("t2", "Retorno");

beforeEach(() => {
  estado.data = [BOAS_VINDAS, RETORNO];
  estado.dataUpdatedAt = 100;
  estado.isLoading = false;
  janela.props = null;
  excluir.mutateAsync = vi.fn().mockResolvedValue(undefined);
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
});

const tela = () => (
  <MemoryRouter>
    <EmailTemplatesPage />
  </MemoryRouter>
);
const linha = (nome: string) =>
  screen.getAllByTestId("template-row").find((l) => l.textContent?.includes(nome)) as HTMLElement;

describe("EmailTemplatesPage: cabeçalho e lista", () => {
  it("título, contagem no resumo e 'Novo modelo' que abre a janela vazia", () => {
    render(tela());
    expect(screen.getByRole("heading", { level: 1, name: "Modelos de e-mail" })).toBeInTheDocument();
    expect(screen.getByText("2 modelos")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Novo modelo" }));
    expect(screen.getByTestId("janela")).toHaveAttribute("data-aberta", "true");
    expect(screen.getByTestId("janela")).toHaveAttribute("data-modelo", "");
  });

  it.each([
    [[BOAS_VINDAS], "1 modelo"],
    [[], "Nenhum modelo"],
  ])("contagem: %#", (lista, texto) => {
    estado.data = lista;
    render(tela());
    expect(screen.getByText(texto)).toBeInTheDocument();
  });

  it("cada linha mostra nome, assunto e a data curta; clicar abre a edição", () => {
    render(tela());
    const l = linha("Retorno");
    expect(l).toHaveTextContent("Assunto de Retorno");
    expect(l).toHaveTextContent("9 de nov.");
    fireEvent.click(within(l).getByRole("button", { name: "Retorno" }));
    expect(screen.getByTestId("janela")).toHaveAttribute("data-modelo", "t2");
  });

  it("o menu da linha: 'Editar' abre a edição", async () => {
    render(tela());
    fireEvent.keyDown(screen.getByRole("button", { name: "Ações para Boas-vindas" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Editar" }));
    expect(screen.getByTestId("janela")).toHaveAttribute("data-modelo", "t1");
  });

  it("vazio: o que falta e o 'Novo modelo'", () => {
    estado.data = [];
    render(tela());
    expect(screen.getByRole("heading", { name: "Nenhum modelo ainda" })).toBeInTheDocument();
    const botoes = screen.getAllByRole("button", { name: "Novo modelo" });
    expect(botoes).toHaveLength(2);
    fireEvent.click(botoes[1]);
    expect(screen.getByTestId("janela")).toHaveAttribute("data-aberta", "true");
  });
});

describe("EmailTemplatesPage: excluir", () => {
  async function pedirExclusao() {
    fireEvent.keyDown(screen.getByRole("button", { name: "Ações para Retorno" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Excluir" }));
    return screen.findByRole("alertdialog");
  }

  it("pede confirmação: 'Cancelar' não exclui", async () => {
    render(tela());
    const confirmacao = await pedirExclusao();
    expect(within(confirmacao).getByRole("heading", { name: "Excluir este modelo?" })).toBeInTheDocument();
    fireEvent.click(within(confirmacao).getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(excluir.mutateAsync).not.toHaveBeenCalled();
  });

  it("confirmar exclui, sem aviso de sucesso", async () => {
    render(tela());
    const confirmacao = await pedirExclusao();
    fireEvent.click(within(confirmacao).getByRole("button", { name: "Excluir" }));
    await waitFor(() => expect(excluir.mutateAsync).toHaveBeenCalledWith("t2"));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("erro ao excluir avisa", async () => {
    excluir.mutateAsync = vi.fn().mockRejectedValue(new Error("em uso"));
    render(tela());
    const confirmacao = await pedirExclusao();
    fireEvent.click(within(confirmacao).getByRole("button", { name: "Excluir" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("em uso"));
  });
});

describe("EmailTemplatesPage: depois de salvar", () => {
  it("a página passa o aoSalvar para a janela", () => {
    render(tela());
    expect(janela.props?.aoSalvar).toBeTypeOf("function");
  });

  it("editado: a linha brilha, sem aviso", () => {
    const { rerender } = render(tela());
    act(() => janela.props!.aoSalvar!({ id: "t2", criado: false, desde: 200 }));
    estado.data = [BOAS_VINDAS, { ...RETORNO, subject: "Novo assunto" }];
    estado.dataUpdatedAt = 201;
    act(() => rerender(tela()));
    expect(linha("Retorno").className).toMatch(/linhaDestaque/);
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("criado: quando a lista recarrega com ele, a linha nova brilha, sem aviso", () => {
    const { rerender } = render(tela());
    act(() => janela.props!.aoSalvar!({ id: "t3", criado: true, desde: 200 }));
    // Com os dados de antes, ainda não decide.
    act(() => rerender(tela()));
    expect(toast.success).not.toHaveBeenCalled();

    estado.data = [BOAS_VINDAS, RETORNO, modelo("t3", "Retorno", { created_at: "2026-11-20T12:00:00Z" })];
    estado.dataUpdatedAt = 201;
    act(() => rerender(tela()));
    const linhas = screen.getAllByTestId("template-row");
    expect(linhas.find((l) => l.getAttribute("data-chave") === "t3")!.className).toMatch(/linhaDestaque/);
    expect(linhas.find((l) => l.getAttribute("data-chave") === "t2")!.className).not.toMatch(/linhaDestaque/);
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("criado e fora da lista recarregada: avisa 'Modelo criado.'", () => {
    const { rerender } = render(tela());
    act(() => janela.props!.aoSalvar!({ id: "t9", criado: true, desde: 200 }));
    estado.dataUpdatedAt = 201;
    act(() => rerender(tela()));
    expect(toast.success).toHaveBeenCalledWith("Modelo criado.");
  });
});
