// Configurações > Formulários, o acabamento: a lista na Tabela com o menu da linha, sem o
// "Formulários" repetido sob o título, o construtor com os campos do kit, "Endereço da
// página" e "Código para o site" no lugar de "Slug" e "embed" (INT-26), e excluir com o
// Confirmar. O que é gravado não muda.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CaptureFormsSettings from "./CaptureFormsSettings";
import { separarOpcoes } from "./formularios/textos";

vi.mock("@/components/ui/select", () => import("@/test/selectDeTeste"));

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

const h = vi.hoisted(() => ({
  forms: [] as Record<string, unknown>[],
  carregando: false,
  erro: null as Error | null,
  versao: 1,
  salvar: vi.fn(),
  alternar: vi.fn(),
  excluir: vi.fn(),
  recarregar: vi.fn(),
}));

vi.mock("@/hooks/useCaptureForms", async (original) => ({
  ...(await original<typeof import("@/hooks/useCaptureForms")>()),
  useCaptureForms: () => ({
    data: h.erro ? undefined : h.forms, isLoading: h.carregando, error: h.erro, dataUpdatedAt: h.versao, refetch: h.recarregar,
  }),
  useCaptureFormTargets: () => ({
    data: { pipelines: [{ id: "p1", name: "Vendas", is_default: true }], stages: [{ id: "s1", name: "Novo", pipeline_id: "p1", order: 0 }] },
  }),
  useSaveCaptureForm: () => ({ mutateAsync: h.salvar, isPending: false }),
  useToggleCaptureFormActive: () => ({ mutateAsync: h.alternar, isPending: false }),
  useDeleteCaptureForm: () => ({ mutateAsync: h.excluir, isPending: false }),
}));
vi.mock("@/hooks/useAutomations", () => ({ useAutomations: () => ({ data: [{ id: "a1", name: "Boas-vindas" }] }) }));

const FORM = {
  id: "f1", org_id: "o1", name: "Contato do site", slug: "contato-do-site", is_active: true, submissions_count: 1,
  fields: [
    { key: "name", label: "Nome", type: "text", required: true },
    { key: "email", label: "E-mail", type: "email", required: true },
  ],
  target_pipeline_id: null, target_stage_id: null, automation_id: null, source_default: "site",
  success_message: "Valeu!", redirect_url: null, consent_text: null, theme: {},
};

const montar = () => render(<MemoryRouter><CaptureFormsSettings /></MemoryRouter>);
const abrirMenu = () => fireEvent.keyDown(screen.getByTestId("form-acoes-contato-do-site"), { key: "Enter" });
const PROIBIDO = /slug|embed|URL pública|—|–/i;

beforeEach(() => {
  toast.success.mockClear();
  toast.error.mockClear();
  h.forms = [FORM];
  h.carregando = false;
  h.erro = null;
  h.versao = 1;
  for (const fn of [h.salvar, h.alternar, h.excluir, h.recarregar]) fn.mockReset().mockResolvedValue(undefined);
});

/** A área de transferência do navegador (o jsdom não tem): aceita ou recusa a cópia. */
function areaDeTransferencia(recusa = false) {
  const writeText = vi.fn(async (_texto: string) => {
    if (recusa) throw new Error("negado");
  });
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  return writeText;
}

describe("Formulários: a lista", () => {
  it("a seção começa na lista: o título não repete o 'Formulários' da página e a explicação é o apoio", () => {
    montar();
    expect(screen.queryByText("Formulários", { selector: "p, h2, h3" })).toBeNull();
    const titulo = screen.getByRole("heading", { level: 2 });
    expect(titulo).toHaveTextContent("Seus formulários");
    expect(screen.getByTestId("settings-formularios")).toHaveTextContent("Cada um tem uma página própria e um código para colar no seu site.");
    expect(screen.getByTestId("settings-formularios")).not.toHaveAttribute("data-tom");
  });

  it("uma linha por formulário na Tabela, com o endereço, os envios, o interruptor e o menu", async () => {
    montar();
    const tabela = screen.getByRole("table", { name: "Formulários" });
    const [linha] = within(tabela).getAllByTestId("form-row");
    expect(linha).toHaveTextContent("Contato do site");
    expect(within(linha).getByTestId("form-endereco-contato-do-site")).toHaveTextContent("/f/contato-do-site");
    expect(within(linha).getByTestId("form-envios-contato-do-site")).toHaveTextContent("1 envio");
    expect(within(linha).getByRole("switch", { name: "Formulário Contato do site aceita envios" })).toBeChecked();
    abrirMenu();
    expect(await screen.findByTestId("form-editar")).toHaveTextContent("Editar");
    expect(screen.getByTestId("form-codigo")).toHaveTextContent("Código para o site");
    expect(screen.getByTestId("form-copiar")).toHaveTextContent("Copiar o endereço");
    expect(screen.getByTestId("form-excluir")).toHaveTextContent("Excluir");
  });

  it("sem formulário: o vazio cria o primeiro, e o 'Novo formulário' do topo sai (um botão principal só)", () => {
    h.forms = [];
    montar();
    expect(screen.queryByRole("button", { name: "Novo formulário" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Criar o primeiro formulário" }));
    expect(screen.getByRole("dialog", { name: "Novo formulário" })).toBeInTheDocument();
  });

  it("erro ao carregar é Aviso com Tentar de novo, no estado de erro que os e2e procuram, e não o vazio", () => {
    h.erro = new Error("Falhou");
    montar();
    const erro = screen.getByTestId("error-state");
    expect(within(erro).getByRole("alert")).toHaveTextContent("Não foi possível carregar os formulários");
    expect(screen.queryByText("Nenhum formulário ainda")).toBeNull();
    fireEvent.click(within(erro).getByRole("button", { name: "Tentar de novo" }));
    expect(h.recarregar).toHaveBeenCalledTimes(1);
  });

  it("o interruptor grava na hora, sem aviso de sucesso", async () => {
    montar();
    fireEvent.click(screen.getByRole("switch", { name: "Formulário Contato do site aceita envios" }));
    await waitFor(() => expect(h.alternar).toHaveBeenCalledWith({ id: "f1", is_active: false }));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("nenhum texto com slug, embed ou travessão, nem com as janelas abertas", async () => {
    montar();
    expect(document.body.textContent).not.toMatch(PROIBIDO);
    fireEvent.click(screen.getByRole("button", { name: "Novo formulário" }));
    await screen.findByTestId("form-builder");
    expect(document.body.textContent).not.toMatch(PROIBIDO);
  });
});

describe("Formulários: excluir com o Confirmar", () => {
  it("pergunta com o endereço; Voltar não exclui; o confirmar exclui sem aviso", async () => {
    montar();
    abrirMenu();
    fireEvent.click(await screen.findByTestId("form-excluir"));
    const pergunta = await screen.findByRole("alertdialog", { name: 'Excluir o formulário "Contato do site"?' });
    expect(pergunta).toHaveTextContent("/f/contato-do-site");
    fireEvent.click(within(pergunta).getByRole("button", { name: "Voltar" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(h.excluir).not.toHaveBeenCalled();

    abrirMenu();
    fireEvent.click(await screen.findByTestId("form-excluir"));
    fireEvent.click(await screen.findByTestId("form-delete-dialog-sim"));
    await waitFor(() => expect(h.excluir).toHaveBeenCalledWith("f1"));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("na falha, avisa e a pergunta fica aberta", async () => {
    h.excluir.mockRejectedValue(new Error("Sem permissão"));
    montar();
    abrirMenu();
    fireEvent.click(await screen.findByTestId("form-excluir"));
    fireEvent.click(await screen.findByTestId("form-delete-dialog-sim"));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Sem permissão"));
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
  });
});

describe("Formulários: o construtor", () => {
  it("os campos do kit, com 'Endereço da página' no lugar do slug", async () => {
    montar();
    fireEvent.click(screen.getByRole("button", { name: "Novo formulário" }));
    const janela = await screen.findByTestId("form-builder");
    expect(within(janela).getByLabelText("Nome")).toHaveAttribute("id", "cf-name");
    expect(within(janela).getByLabelText("Endereço da página")).toHaveAttribute("id", "cf-slug");
    // Os Select ganham o nome do rótulo à vista, sem aria-label.
    const tipo = within(janela).getByTestId("campo-tipo-0");
    expect(tipo).toHaveAccessibleName("Tipo");
    expect(tipo).not.toHaveAttribute("aria-label");
    expect(within(janela).getByLabelText("Funil")).toHaveAttribute("id", "cf-funil");
    expect(within(janela).getByLabelText("Mensagem depois do envio").tagName).toBe("TEXTAREA");
    expect(within(janela).getByRole("group", { name: "Campo 1: Nome" })).toBeInTheDocument();
  });

  it("criar grava o mesmo de hoje e não solta aviso: a linha nova brilha", async () => {
    h.salvar.mockImplementation(async () => {
      h.forms = [{ ...FORM, id: "f2", name: "Orçamento", slug: "orcamento", submissions_count: 0 }, FORM];
      h.versao = Date.now() + 1000;
    });
    montar();
    fireEvent.click(screen.getByRole("button", { name: "Novo formulário" }));
    const janela = await screen.findByTestId("form-builder");
    fireEvent.change(within(janela).getByLabelText("Nome"), { target: { value: "Orçamento" } });
    expect(within(janela).getByLabelText("Endereço da página")).toHaveValue("orcamento");
    fireEvent.click(within(janela).getByRole("button", { name: "Adicionar campo" }));
    fireEvent.change(within(janela).getByTestId("campo-tipo-2"), { target: { value: "select" } });
    fireEvent.change(within(janela).getByTestId("campo-opcoes-2"), { target: { value: "Plano mensal, Plano anual" } });
    fireEvent.click(within(janela).getByRole("switch", { name: 'Tornar o campo "Novo campo" obrigatório' }));
    fireEvent.click(within(janela).getByRole("button", { name: "Criar formulário" }));
    await waitFor(() => expect(h.salvar).toHaveBeenCalledWith({
      id: undefined,
      name: "Orçamento",
      slug: "orcamento",
      fields: [
        { key: "name", label: "Nome", type: "text", required: true },
        { key: "email", label: "E-mail", type: "email", required: true },
        { key: "campo_3", label: "Novo campo", type: "select", required: true, options: ["Plano mensal", "Plano anual"] },
      ],
      is_active: true,
      target_pipeline_id: null,
      target_stage_id: null,
      automation_id: null,
      source_default: "capture_form",
      success_message: "",
      redirect_url: "",
      consent_text: "",
      theme: {},
    }));
    await waitFor(() => expect(screen.queryByTestId("form-builder")).toBeNull());
    await waitFor(() => {
      const nova = screen.getAllByTestId("form-row").find((l) => l.getAttribute("data-slug") === "orcamento");
      expect(nova?.className).toMatch(/linhaDestaque/);
    });
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("as opções aceitam vírgula e espaço digitados um a um", async () => {
    montar();
    fireEvent.click(screen.getByRole("button", { name: "Novo formulário" }));
    const janela = await screen.findByTestId("form-builder");
    fireEvent.click(within(janela).getByRole("button", { name: "Adicionar campo" }));
    fireEvent.change(within(janela).getByTestId("campo-tipo-2"), { target: { value: "radio" } });
    const opcoes = within(janela).getByTestId("campo-opcoes-2");
    let texto = "";
    for (const letra of "Plano anual, Plano") {
      texto += letra;
      fireEvent.change(opcoes, { target: { value: texto } });
    }
    expect(opcoes).toHaveValue("Plano anual, Plano");
    expect(separarOpcoes(" a , ,b ")).toEqual(["a", "b"]);
  });

  it("editar abre pela linha e grava o id do formulário", async () => {
    montar();
    fireEvent.click(screen.getByRole("button", { name: "Contato do site" }));
    const janela = await screen.findByRole("dialog", { name: "Editar formulário" });
    fireEvent.click(within(janela).getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(h.salvar).toHaveBeenCalledWith(expect.objectContaining({ id: "f1", slug: "contato-do-site", source_default: "site" })));
  });

  it("sem e-mail nem telefone, não grava e avisa", async () => {
    montar();
    fireEvent.click(screen.getByRole("button", { name: "Novo formulário" }));
    const janela = await screen.findByTestId("form-builder");
    fireEvent.change(within(janela).getByLabelText("Nome"), { target: { value: "X" } });
    fireEvent.click(within(janela).getByRole("button", { name: 'Remover o campo "E-mail"' }));
    fireEvent.click(within(janela).getByRole("button", { name: "Criar formulário" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("O formulário precisa de um campo de nome e de um de e-mail ou telefone."));
    expect(h.salvar).not.toHaveBeenCalled();
  });
});

describe("Formulários: o código para o site", () => {
  it("abre pelo menu, com o script e o iframe e o endereço da página", async () => {
    montar();
    abrirMenu();
    fireEvent.click(await screen.findByTestId("form-codigo"));
    const janela = await screen.findByRole("dialog", { name: "Código para o site" });
    expect(within(janela).getByTestId("embed-script")).toHaveTextContent("capture-form-embed?form=contato-do-site");
    expect(within(janela).getByTestId("embed-iframe")).toHaveTextContent("/f/contato-do-site?embed=1");
    expect(janela).toHaveTextContent("Endereço da página:");
  });

  it("cada Copiar copia o código dele e avisa: nada na tela mostra que copiou", async () => {
    const writeText = areaDeTransferencia();
    montar();
    abrirMenu();
    fireEvent.click(await screen.findByTestId("form-codigo"));
    const janela = await screen.findByRole("dialog", { name: "Código para o site" });
    fireEvent.click(within(janela).getByTestId("embed-copy-script"));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Código copiado."));
    expect(writeText).toHaveBeenLastCalledWith(within(janela).getByTestId("embed-script").textContent);
    fireEvent.click(within(janela).getByTestId("embed-copy-iframe"));
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(2));
    expect(writeText).toHaveBeenLastCalledWith(within(janela).getByTestId("embed-iframe").textContent);
  });

  it("o navegador recusa a cópia do código: avisa para copiar à mão", async () => {
    areaDeTransferencia(true);
    montar();
    abrirMenu();
    fireEvent.click(await screen.findByTestId("form-codigo"));
    fireEvent.click(within(await screen.findByRole("dialog", { name: "Código para o site" })).getByTestId("embed-copy-script"));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Não foi possível copiar. Selecione o texto e copie à mão."));
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe("Formulários: copiar o endereço", () => {
  const ENDERECO = `${window.location.origin}/f/contato-do-site`;

  it("o endereço na linha copia o endereço público e avisa", async () => {
    const writeText = areaDeTransferencia();
    montar();
    fireEvent.click(screen.getByRole("button", { name: "Copiar o endereço /f/contato-do-site" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Endereço copiado."));
    expect(writeText).toHaveBeenCalledWith(ENDERECO);
  });

  it("Copiar o endereço do menu copia o mesmo e avisa", async () => {
    const writeText = areaDeTransferencia();
    montar();
    abrirMenu();
    fireEvent.click(await screen.findByTestId("form-copiar"));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Endereço copiado."));
    expect(writeText).toHaveBeenCalledWith(ENDERECO);
  });

  it("o navegador recusa a cópia do endereço: avisa para copiar à mão, sem o aviso de copiado", async () => {
    areaDeTransferencia(true);
    montar();
    fireEvent.click(screen.getByTestId("form-endereco-contato-do-site"));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Não foi possível copiar. Selecione o texto e copie à mão."));
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe("Formulários no celular", () => {
  const original = window.matchMedia;
  beforeEach(() => {
    window.matchMedia = ((consulta: string) => ({
      matches: consulta === "(max-width: 899px)",
      media: consulta,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
  });
  afterEach(() => {
    window.matchMedia = original;
  });

  it("um formulário por linha, com o endereço e os envios; o interruptor ao lado e editar no menu", async () => {
    montar();
    const lista = screen.getByRole("list", { name: "Formulários" });
    const [item] = within(lista).getAllByTestId("form-row");
    expect(item).toHaveTextContent("/f/contato-do-site");
    expect(within(item).getByTestId("form-envios-contato-do-site")).toHaveTextContent("1 envio");
    expect(within(item).getByRole("switch")).toBeInTheDocument();
    // O item não é um botão: botão dentro de botão não vale.
    expect(within(item).queryByRole("button", { name: /^Contato do site/ })).toBeNull();
    abrirMenu();
    fireEvent.click(await screen.findByTestId("form-editar"));
    expect(await screen.findByRole("dialog", { name: "Editar formulário" })).toBeInTheDocument();
  });
});
