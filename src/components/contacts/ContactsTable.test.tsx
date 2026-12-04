import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { CONSULTA_DO_CELULAR } from "@/components/via";
import type { Contact } from "@/hooks/useContacts";
import { ContactsTable } from "./ContactsTable";

const { excluir } = vi.hoisted(() => ({ excluir: vi.fn() }));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/hooks/useContacts", async (original) => ({
  ...(await original<typeof import("@/hooks/useContacts")>()),
  useDeleteContact: () => ({ mutateAsync: excluir, isPending: false }),
}));

const tag = (id: string, name: string, color = "#123456") => ({ tag: { id, name, color } });

const contato = (parcial: Partial<Contact>): Contact =>
  ({
    id: "c1",
    first_name: "Ana",
    last_name: "Souza",
    email: "ana@empresa.com",
    phone: "11 3333-4444",
    whatsapp_phone: null,
    title: null,
    status: "lead",
    company_id: null,
    company: null,
    source: null,
    lead_score: 40,
    created_at: "2026-11-12T15:00:00Z",
    contact_tags: [],
    ...parcial,
  }) as Contact;

const ANA = contato({
  company: { id: "e1", name: "Acme" },
  contact_tags: [tag("t1", "VIP", "#ff0000"), tag("t2", "Retomar"), tag("t3", "Evento"), tag("t4", "Indicação")],
});
const BRUNO = contato({
  id: "c2", first_name: "Bruno", last_name: null, email: null, phone: null, whatsapp_phone: "5511999990000",
  status: "customer", lead_score: 150, created_at: "2026-01-03T02:00:00Z",
});

function montar(props: Partial<Parameters<typeof ContactsTable>[0]> = {}) {
  const fns = { onSelect: vi.fn(), onEdit: vi.fn(), onCreate: vi.fn(), onClearFilters: vi.fn() };
  render(<ContactsTable contacts={[ANA, BRUNO]} isLoading={false} isFiltered={false} {...fns} {...props} />);
  return fns;
}

const linhaDe = (nome: string) =>
  screen.getAllByTestId("contact-row").find((el) => el.getAttribute("data-contact-name") === nome) as HTMLElement;

/** O menu do Radix abre pelo teclado no jsdom. */
const abrirMenu = (linha: HTMLElement) => fireEvent.keyDown(within(linha).getByTestId("contact-row-actions"), { key: "Enter" });

function celularLigado(ligado: boolean) {
  window.matchMedia = ((consulta: string) => ({
    matches: ligado && consulta === CONSULTA_DO_CELULAR,
    media: consulta,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

const original = window.matchMedia;
beforeEach(() => {
  celularLigado(false);
  excluir.mockReset().mockResolvedValue(undefined);
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
});
afterEach(() => {
  window.matchMedia = original;
});

describe("ContactsTable no computador", () => {
  it("tem as colunas na ordem, e a data de criação sai abaixo de 1440", () => {
    montar();
    const titulos = screen.getAllByRole("columnheader").map((th) => th.textContent);
    expect(titulos).toEqual(["Contato", "Telefone", "Empresa", "Status", "Pontuação", "Tags", "Criado em", "Ações"]);
    expect(screen.getByRole("columnheader", { name: "Criado em" })).toHaveAttribute("data-esconder", "1440");
    expect(screen.getByRole("columnheader", { name: "Pontuação" })).toHaveAttribute("data-numero");
    expect(screen.queryByRole("columnheader", { name: "Score" })).toBeNull();
  });

  it("a linha tem o testid, o nome no atributo, a pessoa com e-mail, o telefone, a empresa e o status", () => {
    montar();
    const ana = linhaDe("Ana Souza");
    expect(ana).toHaveAttribute("data-testid", "contact-row");
    const pessoa = ana.querySelector("[data-coluna='pessoa']") as HTMLElement;
    expect(pessoa).toHaveTextContent("Ana Souza");
    expect(pessoa).toHaveTextContent("ana@empresa.com");
    // O avatar fica decorativo: o nome já está escrito ao lado.
    expect(pessoa.querySelector("[aria-hidden='true']")).toHaveTextContent("AS");
    expect(ana.querySelector("[data-coluna='telefone']")).toHaveTextContent("11 3333-4444");
    expect(ana.querySelector("[data-coluna='empresa']")).toHaveTextContent("Acme");
    expect(ana.querySelector("[data-coluna='status']")).toHaveTextContent("Lead");
    expect(ana.querySelector("[data-coluna='criado']")).toHaveTextContent("12 de nov.");
  });

  it("sem telefone usa o WhatsApp; o status de cliente é sucesso; a data é a de Brasília", () => {
    montar();
    const bruno = linhaDe("Bruno");
    expect(bruno.querySelector("[data-coluna='telefone']")).toHaveTextContent("5511999990000");
    expect(bruno.querySelector("[data-coluna='status'] [data-tom]")).toHaveAttribute("data-tom", "sucesso");
    // 02:00 UTC do dia 3 ainda é dia 2 em Brasília.
    expect(bruno.querySelector("[data-coluna='criado']")).toHaveTextContent("2 de jan.");
  });

  it("a pontuação tem o número e a barra, que não passa de 100%", () => {
    montar();
    const pontuacao = (nome: string) => linhaDe(nome).querySelector("[data-coluna='pontuacao']") as HTMLElement;
    expect(pontuacao("Ana Souza")).toHaveTextContent("40");
    expect(pontuacao("Ana Souza").querySelector("[style]")).toHaveStyle({ width: "40%" });
    expect(pontuacao("Bruno")).toHaveTextContent("150");
    expect(pontuacao("Bruno").querySelector("[style]")).toHaveStyle({ width: "100%" });
  });

  it("mostra até duas tags, com o ponto da cor e o nome, e o resto em \"+N\"", () => {
    montar();
    const tags = linhaDe("Ana Souza").querySelector("[data-coluna='tags']") as HTMLElement;
    const vistas = within(tags).getAllByTestId("contact-tag");
    expect(vistas.map((t) => t.textContent)).toEqual(["VIP", "Retomar"]);
    expect(vistas[0].querySelector("[aria-hidden='true']")).toHaveStyle({ background: "#ff0000" });
    expect(tags).toHaveTextContent("+2");
    // O leitor de tela ouve "mais 2 tags", não "+2".
    expect(within(tags).getByText("+2")).toHaveAttribute("aria-hidden", "true");
    expect(within(tags).getByText("mais 2 tags")).toHaveClass("sr-only");
    expect(linhaDe("Bruno").querySelector("[data-coluna='tags']")).toBeEmptyDOMElement();
  });

  it("clicar na linha ou no nome abre o contato", () => {
    const { onSelect } = montar();
    fireEvent.click(screen.getByRole("button", { name: /^Bruno/ }));
    expect(onSelect).toHaveBeenCalledWith("c2");
    fireEvent.click(linhaDe("Ana Souza").querySelector("[data-coluna='empresa']") as HTMLElement);
    expect(onSelect).toHaveBeenLastCalledWith("c1");
  });

  it("a lista leva a máscara da telemetria", () => {
    montar();
    expect(linhaDe("Ana Souza").closest("tbody")).toHaveAttribute("data-via-mask");
  });

  it("a linha salva fica destacada", () => {
    montar({ destaque: "c2" });
    expect(linhaDe("Bruno").className).toMatch(/linhaDestaque/);
    expect(linhaDe("Ana Souza").className).not.toMatch(/linhaDestaque/);
  });
});

describe("ContactsTable: ações da linha", () => {
  it("o menu da linha tem o nome da pessoa e o Editar abre a edição", () => {
    const { onEdit, onSelect } = montar();
    const gatilho = within(linhaDe("Ana Souza")).getByTestId("contact-row-actions");
    expect(gatilho).toHaveAccessibleName("Ações para Ana Souza");
    abrirMenu(linhaDe("Ana Souza"));
    fireEvent.click(screen.getByTestId("contact-action-edit"));
    expect(onEdit).toHaveBeenCalledWith(ANA);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("Excluir pede confirmação e exclui sem aviso de sucesso", async () => {
    montar();
    abrirMenu(linhaDe("Bruno"));
    fireEvent.click(screen.getByTestId("contact-action-delete"));
    expect(screen.getByRole("alertdialog")).toHaveTextContent("Excluir este contato?");
    expect(excluir).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("confirm-delete"));
    await waitFor(() => expect(excluir).toHaveBeenCalledWith("c2"));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("o erro ao excluir continua avisando", async () => {
    excluir.mockRejectedValue(new Error("sem permissão"));
    montar();
    abrirMenu(linhaDe("Bruno"));
    fireEvent.click(screen.getByTestId("contact-action-delete"));
    fireEvent.click(screen.getByTestId("confirm-delete"));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Não foi possível excluir: sem permissão"));
  });
});

describe("ContactsTable vazia", () => {
  it("sem filtro: diz o que falta, por que importa e oferece criar", () => {
    const { onCreate } = montar({ contacts: [] });
    expect(screen.getByRole("heading", { name: "Nenhum contato ainda" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Criar o primeiro contato" }));
    expect(onCreate).toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Limpar filtros" })).toBeNull();
  });

  it("com filtro: diz que é o filtro e oferece limpar", () => {
    const { onClearFilters } = montar({ contacts: [], isFiltered: true });
    expect(screen.getByRole("heading", { name: "Nenhum contato com este filtro" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Criar o primeiro contato" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));
    expect(onClearFilters).toHaveBeenCalled();
  });

  it("carregando: o esqueleto, sem o vazio", () => {
    montar({ contacts: [], isLoading: true });
    expect(screen.getByRole("status")).toHaveTextContent("Carregando contatos");
    expect(screen.queryByRole("heading", { name: "Nenhum contato ainda" })).toBeNull();
  });
});

describe("ContactsTable no celular", () => {
  it("vira lista: avatar, nome, e-mail (ou telefone) e o status ao lado, com os mesmos testids e a máscara", () => {
    celularLigado(true);
    const { onSelect } = montar();
    expect(screen.queryByRole("table")).toBeNull();
    const lista = screen.getByRole("list", { name: "Contatos" });
    expect(lista).toHaveAttribute("data-via-mask");

    const ana = linhaDe("Ana Souza");
    expect(ana.tagName).toBe("LI");
    expect(ana).toHaveTextContent("ana@empresa.com");
    expect(ana).toHaveTextContent("Lead");
    expect(ana).not.toHaveTextContent("Acme");
    expect(linhaDe("Bruno")).toHaveTextContent("5511999990000");
    expect(within(ana).getByTestId("contact-row-actions")).toBeInTheDocument();

    fireEvent.click(within(linhaDe("Bruno")).getByRole("button", { name: /^Bruno/ }));
    expect(onSelect).toHaveBeenCalledWith("c2");
  });

  it("em \"Mais recentes\" o item fica como está: sem a pontuação", () => {
    celularLigado(true);
    montar();
    expect(linhaDe("Ana Souza")).not.toHaveTextContent("pontos");
    expect(linhaDe("Bruno")).not.toHaveTextContent("pontos");
  });

  it("na ordem por pontuação, o detalhe mostra os pontos depois do e-mail, ou no lugar dele", () => {
    celularLigado(true);
    montar({ porPontuacao: true });
    expect(linhaDe("Ana Souza")).toHaveTextContent("ana@empresa.com · 40 pontos");
    // Sem e-mail, os pontos ficam no lugar dele (o telefone sai).
    const bruno = linhaDe("Bruno");
    expect(bruno).toHaveTextContent("150 pontos");
    expect(bruno).not.toHaveTextContent("5511999990000");
    expect(bruno).not.toHaveTextContent("·");
  });
});
