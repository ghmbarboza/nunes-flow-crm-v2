import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { CONSULTA_DO_CELULAR } from "@/components/via";
import type { Contact } from "@/hooks/useContacts";
import type { Salvo } from "@/hooks/useResultadoNaLista";
import { parseCsv } from "@/lib/csv";
import ContactsPage from "./ContactsPage";

const { banco, janela, csv } = vi.hoisted(() => ({
  banco: { contatos: [] as Contact[], versao: 1 },
  janela: { aoSalvar: null as null | ((s: Salvo) => void), aberta: false },
  csv: { baixar: vi.fn() },
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/AppShell", () => ({ AppShell: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock("@/hooks/useContacts", async (original) => ({
  ...(await original<typeof import("@/hooks/useContacts")>()),
  useContacts: () => ({ data: banco.contatos, isLoading: false, error: null, dataUpdatedAt: banco.versao }),
  useDeleteContact: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("@/components/contacts/ContactFormDialog", () => ({
  ContactFormDialog: (p: { open: boolean; aoSalvar?: (s: Salvo) => void }) => {
    janela.aoSalvar = p.aoSalvar ?? null;
    janela.aberta = p.open;
    return p.open ? <div data-testid="janela-contato" /> : null;
  },
}));
vi.mock("@/components/contacts/ContactDrawer", () => ({ ContactDrawer: () => null }));
vi.mock("@/components/contacts/ContactImportDialog", () => ({ ContactImportDialog: () => null }));
vi.mock("@/components/contacts/DuplicatesDialog", () => ({ DuplicatesDialog: () => null }));
vi.mock("@/components/contacts/GroupsPanel", () => ({
  GroupsPanel: (p: { novoAberto: boolean }) => (
    <div data-testid="painel-grupos">{p.novoAberto ? "janela do grupo novo" : null}</div>
  ),
}));
vi.mock("@/components/contacts/TagsPanel", () => ({ TagsPanel: () => <div data-testid="painel-tags" /> }));
vi.mock("@/components/ui/select", () => import("@/test/selectDeTeste"));
vi.mock("@/lib/csv", async (original) => ({
  ...(await original<typeof import("@/lib/csv")>()),
  downloadCsv: csv.baixar,
}));

const contato = (id: string, first_name: string, status: Contact["status"], parcial: Partial<Contact> = {}): Contact =>
  ({
    id, first_name, last_name: null, email: `${first_name.toLowerCase()}@x.com`, phone: null, whatsapp_phone: null,
    title: null, status, company_id: null, company: null, source: null, lead_score: 10,
    created_at: "2026-11-12T15:00:00Z", contact_tags: [], ...parcial,
  }) as Contact;

const ANA = contato("c1", "Ana", "lead", { company: { id: "e1", name: "Acme" } });
const BIA = contato("c2", "Bia", "lead");
const CAIO = contato("c3", "Caio", "customer");

function abrirEm(url = "/contacts") {
  const router = createMemoryRouter([{ path: "/contacts", element: <ContactsPage /> }], { initialEntries: [url] });
  render(<RouterProvider router={router} />);
  const vista = () => new URLSearchParams(router.state.location.search).get("vista");
  const ordemNaUrl = () => new URLSearchParams(router.state.location.search).get("ordem");
  return { router, vista, ordemNaUrl };
}

const nomes = () => screen.queryAllByTestId("contact-row").map((r) => r.getAttribute("data-contact-name"));
const titulo = () => screen.getByRole("heading", { level: 1 });
const busca = () => screen.getByRole("textbox", { name: "Buscar contatos" });
const status = (nome: RegExp) => screen.getByRole("radio", { name: nome });

function abrirMenu() {
  fireEvent.keyDown(screen.getByTestId("contacts-mais"), { key: "Enter" });
}

beforeEach(() => {
  banco.contatos = [ANA, BIA, CAIO];
  banco.versao = 1;
  janela.aoSalvar = null;
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
  csv.baixar.mockClear();
});

describe("ContactsPage: cabeçalho", () => {
  it("título, contagem, \"Mais ações\" e \"Novo contato\"", () => {
    abrirEm();
    expect(titulo()).toHaveTextContent("Contatos");
    expect(screen.getByText("3 contatos")).toBeInTheDocument();
    expect(screen.getByTestId("contact-new")).toHaveTextContent("Novo contato");
    expect(screen.getByTestId("contacts-mais")).toHaveAccessibleName("Mais ações");
  });

  it("um contato só fica no singular", () => {
    banco.contatos = [ANA];
    abrirEm();
    expect(screen.getByText("1 contato")).toBeInTheDocument();
  });

  it("o \"Mais ações\" tem importar, exportar, duplicatas e, depois do separador, Grupos e Tags", () => {
    abrirEm();
    abrirMenu();
    const menu = screen.getByRole("menu");
    expect(within(menu).getAllByRole("menuitem").map((i) => i.textContent)).toEqual([
      "Importar contatos", "Exportar a lista", "Verificar duplicatas", "Grupos", "Tags",
    ]);
    expect(within(menu).getByRole("separator")).toBeInTheDocument();
    expect(screen.getByTestId("contacts-check-duplicates")).toHaveTextContent("Verificar duplicatas");
  });

  it("o arquivo tem a coluna \"Pontuação\" (e não \"Score\"), com o número de cada contato", () => {
    banco.contatos = [contato("c1", "Ana", "lead", { lead_score: 82 })];
    abrirEm();
    abrirMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: "Exportar a lista" }));
    const [, conteudo] = csv.baixar.mock.calls[0] as [string, string];
    const { headers, rows } = parseCsv(conteudo);
    expect(headers).toContain("Pontuação");
    expect(headers).not.toContain("Score");
    expect(rows[0][headers.indexOf("Pontuação")]).toBe("82");
  });

  it("exportar baixa a lista do filtro com \"E-mail\" e avisa quantos saíram", () => {
    abrirEm();
    fireEvent.click(status(/^Lead/));
    abrirMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: "Exportar a lista" }));
    expect(csv.baixar).toHaveBeenCalledTimes(1);
    const [, conteudo] = csv.baixar.mock.calls[0];
    expect(conteudo).toContain("E-mail");
    expect(conteudo).toContain("Ana");
    expect(conteudo).not.toContain("Caio");
    expect(toast.success).toHaveBeenCalledWith("2 contatos exportados.");
  });
});

describe("ContactsPage: filtros", () => {
  it("o status fica à vista com quantos contatos tem cada um", () => {
    abrirEm();
    const grupo = screen.getByRole("radiogroup", { name: "Filtrar por status" });
    expect(grupo).toHaveAttribute("data-testid", "contact-status");
    expect(within(grupo).getAllByRole("radio").map((r) => r.getAttribute("aria-label"))).toEqual([
      "Todos, 3", "Lead, 2", "Prospect, 0", "Cliente, 1", "Perdido, 0",
    ]);
    expect(status(/^Todos/)).toHaveAttribute("aria-checked", "true");
  });

  it("escolher um status mostra só os contatos dele", () => {
    abrirEm();
    fireEvent.click(status(/^Cliente/));
    expect(nomes()).toEqual(["Caio"]);
  });

  it("a busca acha por nome e por empresa, e a contagem do status não muda", () => {
    abrirEm();
    expect(busca()).toHaveAttribute("data-testid", "contact-search");
    expect(busca()).toHaveAttribute("placeholder", "Nome, e-mail, telefone ou empresa");
    fireEvent.change(busca(), { target: { value: "acme" } });
    expect(nomes()).toEqual(["Ana"]);
    fireEvent.change(busca(), { target: { value: "bia" } });
    expect(nomes()).toEqual(["Bia"]);
    expect(status(/^Todos/)).toHaveAccessibleName("Todos, 3");
  });

  it("sem resultado no filtro, \"Limpar filtros\" limpa a busca e o status", () => {
    abrirEm();
    fireEvent.click(status(/^Cliente/));
    fireEvent.change(busca(), { target: { value: "ana" } });
    expect(nomes()).toEqual([]);
    expect(screen.getByRole("heading", { name: "Nenhum contato com este filtro" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));
    expect(busca()).toHaveValue("");
    expect(status(/^Todos/)).toHaveAttribute("aria-checked", "true");
    expect(nomes()).toEqual(["Ana", "Bia", "Caio"]);
  });
});

describe("ContactsPage: ordem", () => {
  // Como vêm do banco: os mais recentes primeiro.
  const DUDA = contato("c4", "Duda", "lead", { lead_score: 40 });
  const EDU = contato("c5", "Edu", "lead", { lead_score: 90 });
  const ARTUR = contato("c6", "Artur", "lead", { lead_score: 40 });
  const ordenar = () => screen.getByRole("combobox", { name: "Ordenar contatos" });

  beforeEach(() => {
    banco.contatos = [DUDA, EDU, ARTUR];
  });

  it("começa em \"Mais recentes\", a ordem em que os contatos chegam, sem nada no endereço", () => {
    const { ordemNaUrl } = abrirEm();
    expect(ordenar()).toHaveAttribute("data-testid", "contact-ordem");
    expect(ordenar()).toHaveValue("recentes");
    expect(within(ordenar()).getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Mais recentes", "Maior pontuação",
    ]);
    expect(nomes()).toEqual(["Duda", "Edu", "Artur"]);
    expect(ordemNaUrl()).toBeNull();
  });

  it("\"Maior pontuação\" põe a maior primeiro e, no empate, ordena pelo nome", () => {
    abrirEm();
    fireEvent.change(ordenar(), { target: { value: "pontuacao" } });
    expect(nomes()).toEqual(["Edu", "Artur", "Duda"]);
  });

  it("a ordem vai para o endereço sem criar passo no \"voltar\", e o padrão sai dele", () => {
    const { router, ordemNaUrl } = abrirEm();
    fireEvent.change(ordenar(), { target: { value: "pontuacao" } });
    expect(ordemNaUrl()).toBe("pontuacao");
    expect(router.state.historyAction).toBe("REPLACE");

    fireEvent.change(ordenar(), { target: { value: "recentes" } });
    expect(ordemNaUrl()).toBeNull();
    expect(router.state.location.search).toBe("");
    expect(nomes()).toEqual(["Duda", "Edu", "Artur"]);
  });

  it("o endereço ?ordem=pontuacao (o antigo /lead-scoring) já abre ordenado", () => {
    abrirEm("/contacts?ordem=pontuacao");
    expect(ordenar()).toHaveValue("pontuacao");
    expect(nomes()).toEqual(["Edu", "Artur", "Duda"]);
  });

  it("ordem desconhecida no endereço vale \"Mais recentes\"", () => {
    abrirEm("/contacts?ordem=qualquer");
    expect(ordenar()).toHaveValue("recentes");
    expect(nomes()).toEqual(["Duda", "Edu", "Artur"]);
  });

  it("a ordem vale junto com o filtro de status e a busca", () => {
    banco.contatos = [DUDA, EDU, ARTUR, contato("c7", "Bia", "customer", { lead_score: 99 })];
    abrirEm("/contacts?ordem=pontuacao");
    fireEvent.click(status(/^Lead/));
    expect(nomes()).toEqual(["Edu", "Artur", "Duda"]);
    fireEvent.change(busca(), { target: { value: "d" } });
    expect(nomes()).toEqual(["Edu", "Duda"]);
  });

  it("o arquivo exportado sai na ordem da tela", () => {
    abrirEm("/contacts?ordem=pontuacao");
    abrirMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: "Exportar a lista" }));
    const [, conteudo] = csv.baixar.mock.calls[0] as [string, string];
    expect(parseCsv(conteudo).rows.map((r) => r[0])).toEqual(["Edu", "Artur", "Duda"]);
  });

  describe("no celular", () => {
    const original = window.matchMedia;
    beforeEach(() => {
      window.matchMedia = ((consulta: string) => ({
        matches: consulta === CONSULTA_DO_CELULAR,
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

    const item = (nome: string) =>
      screen.getAllByTestId("contact-row").find((r) => r.getAttribute("data-contact-name") === nome) as HTMLElement;

    it("em \"Mais recentes\" o item mostra o e-mail, sem a pontuação", () => {
      abrirEm();
      expect(screen.getByRole("list", { name: "Contatos" })).toBeInTheDocument();
      expect(item("Edu")).toHaveTextContent("edu@x.com");
      expect(item("Edu")).not.toHaveTextContent("pontos");
    });

    it("em \"Maior pontuação\" o item mostra a pontuação depois do e-mail", () => {
      abrirEm();
      fireEvent.change(ordenar(), { target: { value: "pontuacao" } });
      expect(item("Edu")).toHaveTextContent("edu@x.com · 90 pontos");
      expect(item("Duda")).toHaveTextContent("duda@x.com · 40 pontos");
    });
  });

  it("a ordem fica no endereço ao abrir Grupos, e o seletor só aparece na lista", () => {
    const { vista, ordemNaUrl } = abrirEm("/contacts?ordem=pontuacao");
    abrirMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: "Grupos" }));
    expect(vista()).toBe("grupos");
    expect(ordemNaUrl()).toBe("pontuacao");
    expect(screen.queryByRole("combobox", { name: "Ordenar contatos" })).toBeNull();
  });
});

describe("ContactsPage: Grupos e Tags pelo menu", () => {
  it("Grupos abre no lugar da lista, com ?vista=grupos e o \"Voltar para os contatos\"", () => {
    const { vista } = abrirEm();
    abrirMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: "Grupos" }));

    expect(vista()).toBe("grupos");
    expect(titulo()).toHaveTextContent("Grupos de contatos");
    expect(screen.getByTestId("painel-grupos")).toBeInTheDocument();
    expect(screen.queryByText("3 contatos")).toBeNull();
    expect(screen.queryByRole("textbox", { name: "Buscar contatos" })).toBeNull();
    expect(screen.queryAllByTestId("contact-row")).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "Voltar para os contatos" }));
    expect(vista()).toBeNull();
    expect(titulo()).toHaveTextContent("Contatos");
    expect(nomes()).toEqual(["Ana", "Bia", "Caio"]);
  });

  it("o \"Voltar para os contatos\" é um passo para trás: o \"avançar\" do navegador reabre Grupos", async () => {
    const { router, vista } = abrirEm();
    abrirMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: "Grupos" }));
    fireEvent.click(screen.getByRole("button", { name: "Voltar para os contatos" }));
    await waitFor(() => expect(vista()).toBeNull());
    await act(() => router.navigate(1));
    expect(vista()).toBe("grupos");
  });

  it("o \"voltar\" do navegador sai de Tags e volta para a lista, com a busca de antes", async () => {
    const { router, vista } = abrirEm();
    fireEvent.change(busca(), { target: { value: "bia" } });
    abrirMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: "Tags" }));
    expect(vista()).toBe("tags");
    expect(titulo()).toHaveTextContent("Tags");
    expect(screen.getByTestId("painel-tags")).toBeInTheDocument();

    await act(() => router.navigate(-1));
    expect(vista()).toBeNull();
    expect(titulo()).toHaveTextContent("Contatos");
    expect(busca()).toHaveValue("bia");
  });

  it("de Grupos para Tags troca no lugar: um \"voltar\" só já leva à lista", async () => {
    const { router, vista } = abrirEm();
    abrirMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: "Grupos" }));
    abrirMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: "Tags" }));
    expect(vista()).toBe("tags");
    await act(() => router.navigate(-1));
    expect(vista()).toBeNull();
  });

  it("pelo link direto (?vista=tags), o \"Voltar para os contatos\" troca para a lista sem sair da tela", () => {
    const { router, vista } = abrirEm("/contacts?vista=tags");
    expect(titulo()).toHaveTextContent("Tags");
    fireEvent.click(screen.getByRole("button", { name: "Voltar para os contatos" }));
    expect(vista()).toBeNull();
    expect(router.state.location.pathname).toBe("/contacts");
    expect(titulo()).toHaveTextContent("Contatos");
  });

  it("em Grupos, o menu não exporta nem repete a vista: mostra Importar, Duplicatas e Tags", () => {
    abrirEm("/contacts?vista=grupos");
    abrirMenu();
    expect(within(screen.getByRole("menu")).getAllByRole("menuitem").map((i) => i.textContent)).toEqual([
      "Importar contatos", "Verificar duplicatas", "Tags",
    ]);
  });

  it("em Tags, o menu mostra Importar, Duplicatas e Grupos", () => {
    abrirEm("/contacts?vista=tags");
    abrirMenu();
    expect(within(screen.getByRole("menu")).getAllByRole("menuitem").map((i) => i.textContent)).toEqual([
      "Importar contatos", "Verificar duplicatas", "Grupos",
    ]);
  });

  it("em Grupos, a ação do cabeçalho é \"Novo grupo\", e ela abre a janela do painel", () => {
    abrirEm("/contacts?vista=grupos");
    expect(screen.queryByTestId("contact-new")).toBeNull();
    expect(screen.queryByText("janela do grupo novo")).toBeNull();
    fireEvent.click(screen.getByTestId("group-new"));
    expect(screen.getByTestId("group-new")).toHaveTextContent("Novo grupo");
    expect(screen.getByText("janela do grupo novo")).toBeInTheDocument();
  });

  it("em Tags, não há ação principal no cabeçalho", () => {
    abrirEm("/contacts?vista=tags");
    expect(screen.queryByTestId("contact-new")).toBeNull();
    expect(screen.queryByTestId("group-new")).toBeNull();
  });

  it("o \"Voltar para os contatos\" fica acima do título, com o ícone alinhado a ele", () => {
    abrirEm("/contacts?vista=grupos");
    const voltar = screen.getByTestId("contacts-voltar");
    expect(voltar.compareDocumentPosition(titulo()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(voltar.closest("header")).toBeNull();
    expect(voltar.className).toContain("-ml-[var(--via-esp-4)]");
  });

  it("ao voltar pelo botão, o foco vai para a busca", async () => {
    abrirEm();
    abrirMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: "Grupos" }));
    fireEvent.click(screen.getByRole("button", { name: "Voltar para os contatos" }));
    await waitFor(() => expect(busca()).toHaveFocus());
  });

  it("pelo link direto, o voltar também leva o foco à busca", async () => {
    abrirEm("/contacts?vista=tags");
    fireEvent.click(screen.getByRole("button", { name: "Voltar para os contatos" }));
    await waitFor(() => expect(busca()).toHaveFocus());
  });

  it("vista desconhecida no endereço abre a lista", () => {
    abrirEm("/contacts?vista=qualquer");
    expect(titulo()).toHaveTextContent("Contatos");
    expect(nomes()).toEqual(["Ana", "Bia", "Caio"]);
  });
});

describe("ContactsPage: resultado de salvar", () => {
  /** A janela salva antes de a lista recarregar; a recarga traz o contato e a versão nova. */
  function salvar(salvo: Omit<Salvo, "desde">, depois: Contact[]) {
    const desde = 1000;
    banco.contatos = depois;
    banco.versao = desde + 1;
    act(() => janela.aoSalvar!({ ...salvo, desde }));
  }

  it("a janela da lista recebe o aoSalvar (e por isso não avisa sozinha)", () => {
    abrirEm();
    fireEvent.click(screen.getByTestId("contact-new"));
    expect(screen.getByTestId("janela-contato")).toBeInTheDocument();
    expect(janela.aoSalvar).toBeTypeOf("function");
  });

  it("criado e visível: a linha fica destacada, sem aviso", () => {
    abrirEm();
    const novo = contato("c9", "Duda", "lead");
    salvar({ id: "c9", criado: true }, [novo, ANA, BIA, CAIO]);
    const linha = screen.getAllByTestId("contact-row").find((r) => r.getAttribute("data-contact-name") === "Duda")!;
    expect(linha.className).toMatch(/linhaDestaque/);
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("criado e escondido pelo filtro: avisa", () => {
    abrirEm();
    fireEvent.click(status(/^Cliente/));
    salvar({ id: "c9", criado: true }, [contato("c9", "Duda", "lead"), ANA, BIA, CAIO]);
    expect(toast.success).toHaveBeenCalledWith("Contato criado. Ele não aparece com o filtro de agora.");
  });

  it("editado e fora do filtro: avisa que saiu", () => {
    abrirEm();
    fireEvent.change(busca(), { target: { value: "bia" } });
    salvar({ id: "c2", criado: false }, [ANA, contato("c2", "Beatriz", "lead"), CAIO]);
    expect(toast.success).toHaveBeenCalledWith("Contato salvo. Ele saiu do filtro de agora.");
  });

  it("editado e ainda no filtro: destaca, sem aviso", () => {
    abrirEm();
    fireEvent.click(status(/^Lead/));
    salvar({ id: "c2", criado: false }, [ANA, contato("c2", "Bia", "lead", { lead_score: 90 }), CAIO]);
    expect(screen.getAllByTestId("contact-row")[1].className).toMatch(/linhaDestaque/);
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("o salvo que nem veio na lista: o aviso simples", () => {
    abrirEm();
    salvar({ id: "c9", criado: true }, [ANA, BIA, CAIO]);
    expect(toast.success).toHaveBeenCalledWith("Contato criado.");
  });
});
