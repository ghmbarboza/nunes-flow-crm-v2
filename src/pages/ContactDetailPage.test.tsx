import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import type { Contact } from "@/hooks/useContacts";
import type { ScoreHistory } from "@/hooks/useLeadScoring";
import ContactDetailPage from "./ContactDetailPage";

const { banco, janelas } = vi.hoisted(() => ({
  banco: {
    contato: null as Contact | null,
    /** Outros contatos, pelo id: para trocar de ficha sem sair da página. */
    outros: {} as Record<string, Contact>,
    criar: vi.fn(),
    /** Liga o cartão de verdade da pontuação (o resto usa o cartão de mentira). */
    pontuacaoDeVerdade: false,
    historico: [] as ScoreHistory[],
  },
  janelas: { editar: false, atividade: false, negocio: false, agendar: false },
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/AppShell", () => ({ AppShell: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock("@/hooks/useContacts", async (original) => ({
  ...(await original<typeof import("@/hooks/useContacts")>()),
  useContact: (id: string | null) => ({
    data: (id && banco.outros[id]) || banco.contato, isLoading: false, error: null, refetch: vi.fn(),
  }),
}));
vi.mock("@/hooks/useActivities", () => ({
  useCreateActivity: () => ({ mutateAsync: banco.criar, isPending: false }),
}));
vi.mock("@/components/contacts/ContactMemoryCard", () => ({ ContactMemoryCard: () => <div data-testid="memoria" /> }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ isAdmin: false }) }));
vi.mock("@/hooks/useLeadScoring", () => ({
  useScoreHistory: () => ({ data: banco.historico, isLoading: false, error: null, refetch: vi.fn() }),
}));
vi.mock("@/components/contacts/PontuacaoDoContato", async (original) => {
  const real = await original<typeof import("@/components/contacts/PontuacaoDoContato")>();
  return {
    PontuacaoDoContato: (p: { contatoId: string; total: number }) =>
      banco.pontuacaoDeVerdade ? (
        <real.PontuacaoDoContato {...p} />
      ) : (
        <div data-testid="cartao-pontuacao">{`${p.contatoId}:${p.total}`}</div>
      ),
  };
});
vi.mock("@/components/contacts/ScheduledMessagesCard", () => ({ ScheduledMessagesCard: () => null }));
vi.mock("@/components/contacts/ContactTimeline", () => ({ ContactTimeline: () => <div data-testid="linha-do-tempo" /> }));
vi.mock("@/components/contacts/ContactFormDialog", () => ({
  ContactFormDialog: (p: { open: boolean; aoSalvar?: unknown }) => {
    janelas.editar = p.open;
    return p.aoSalvar ? <p>com aoSalvar</p> : null;
  },
}));
vi.mock("@/components/activities/ActivityFormDialog", () => ({
  ActivityFormDialog: (p: { open: boolean }) => {
    janelas.atividade = p.open;
    return null;
  },
}));
vi.mock("@/components/deals/DealFormDialog", () => ({
  DealFormDialog: (p: { open: boolean }) => {
    janelas.negocio = p.open;
    return null;
  },
}));
vi.mock("@/components/contacts/ScheduleMessageDialog", () => ({
  ScheduleMessageDialog: (p: { open: boolean }) => {
    janelas.agendar = p.open;
    return null;
  },
}));

const contato = (parcial: Partial<Contact> = {}): Contact =>
  ({
    id: "c1", first_name: "Ana", last_name: "Souza", email: "ana@x.com", phone: "1133334444",
    whatsapp_phone: null, title: null, status: "customer", company_id: "e1",
    company: { id: "e1", name: "Acme" }, source: null, lead_score: 72,
    created_at: "2026-11-12T15:00:00Z", contact_tags: [], ...parcial,
  }) as Contact;

function abrir() {
  render(
    <MemoryRouter initialEntries={["/contacts/c1"]}>
      <Routes>
        <Route path="/contacts/:id" element={<ContactDetailPage />} />
        <Route path="/contacts" element={<p>Lista de contatos</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  banco.contato = contato();
  banco.outros = {};
  banco.pontuacaoDeVerdade = false;
  banco.historico = [];
  banco.criar.mockReset().mockResolvedValue({});
  Object.assign(janelas, { editar: false, atividade: false, negocio: false, agendar: false });
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
});

describe("ContactDetailPage: cabeçalho", () => {
  it("o nome é o título, com a empresa e o status no resumo, e o Editar nas ações", () => {
    abrir();
    const titulo = screen.getByRole("heading", { level: 1 });
    expect(titulo).toHaveTextContent("Ana Souza");
    expect(titulo).toHaveAttribute("data-testid", "contact-detail-nome");
    expect(screen.getByText("Acme · Cliente")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Editar" }));
    expect(janelas.editar).toBe(true);
  });

  it("o nome e os dados de contato ficam mascarados para a telemetria", () => {
    abrir();
    expect(screen.getByRole("heading", { level: 1 }).closest("[data-via-mask]")).not.toBeNull();
    expect(screen.getByTestId("contact-dados")).toHaveAttribute("data-via-mask");
    expect(screen.getByTestId("contact-dados")).toHaveTextContent("ana@x.com");
    expect(screen.getByTestId("contact-dados")).toHaveTextContent("72 pontos");
  });

  it("a pontuação nos dados vem em pontos, com o rótulo só para o leitor de tela", () => {
    abrir();
    const dados = screen.getByTestId("contact-dados");
    expect(screen.getByTestId("contact-dados-pontuacao")).toHaveTextContent("72 pontos");
    const rotulo = within(dados).getByText("Pontuação");
    expect(rotulo.tagName).toBe("DT");
    expect(rotulo).toHaveClass("sr-only");
    expect(dados).not.toHaveTextContent(/Score/);
  });

  it("o cartão da pontuação vem logo depois do \"O que a IA sabe\", com o contato e o total", () => {
    abrir();
    const cartao = screen.getByTestId("cartao-pontuacao");
    expect(cartao).toHaveTextContent("c1:72");
    expect(screen.getByTestId("memoria").nextElementSibling).toBe(cartao);
  });

  it("os botões ficam fora da máscara, para a telemetria ler o rótulo", () => {
    abrir();
    const nomes = ["Editar", "Anotação", "Atividade", "Negócio", "Agendar mensagem"];
    for (const nome of nomes) {
      expect(screen.getByRole("button", { name: nome }).closest("[data-via-mask]")).toBeNull();
    }
    expect(screen.getByText("Acme · Cliente").closest("[data-via-mask]")).not.toBeNull();
  });

  it("no celular, o status vem com o ponto, como na lista", () => {
    abrir();
    const status = within(screen.getByTestId("contact-dados")).getByText("Cliente");
    // O ponto no lugar do ícone: o círculo girando de "andamento" parecia carregando.
    expect(status.querySelector("svg")).toBeNull();
    expect(status.querySelector('[aria-hidden="true"] > span')).not.toBeNull();
  });

  it("as 4 ações são botões de contorno compactos, numa linha que quebra", () => {
    abrir();
    const acoes = screen.getByTestId("contact-acoes");
    expect(acoes.className).toMatch(/flex-wrap/);
    const ids = ["contact-nova-anotacao", "contact-nova-atividade", "contact-novo-negocio", "contact-agendar-mensagem"];
    for (const id of ids) {
      const botao = within(acoes).getByTestId(id);
      expect(botao).toHaveAttribute("data-variante", "contorno");
      expect(botao).toHaveAttribute("data-tamanho", "compacto");
    }
    fireEvent.click(screen.getByTestId("contact-nova-atividade"));
    fireEvent.click(screen.getByTestId("contact-novo-negocio"));
    fireEvent.click(screen.getByTestId("contact-agendar-mensagem"));
    expect(janelas).toMatchObject({ atividade: true, negocio: true, agendar: true });
  });

  it("o \"Contatos\" volta para a lista", () => {
    abrir();
    fireEvent.click(screen.getByRole("link", { name: "Contatos" }));
    expect(screen.getByText("Lista de contatos")).toBeInTheDocument();
  });

  it("sem empresa: diz isso e oferece o vínculo, que abre a edição", () => {
    banco.contato = contato({ company: null, company_id: null, status: "lead" });
    abrir();
    expect(screen.getByText("Sem empresa · Lead")).toBeInTheDocument();
    expect(screen.getByText("Sem empresa vinculada")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Vincular empresa" }));
    expect(janelas.editar).toBe(true);
  });

  it("a edição da ficha segue avisando sozinha (sem aoSalvar)", () => {
    abrir();
    expect(screen.queryByText("com aoSalvar")).toBeNull();
  });

  it("contato que não existe: o texto sem travessão e o caminho de volta", () => {
    banco.contato = null;
    abrir();
    expect(screen.getByText("Contato não encontrado. Ele pode ter sido excluído ou mesclado em outro.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Contatos" })).toHaveAttribute("href", "/contacts");
  });
});

describe("ContactDetailPage: anotação", () => {
  it("salva sem aviso de sucesso (ela aparece no histórico) e fecha o campo", async () => {
    abrir();
    fireEvent.click(screen.getByTestId("contact-nova-anotacao"));
    fireEvent.change(screen.getByTestId("contact-anotacao-texto"), { target: { value: "  Ligar na segunda  " } });
    fireEvent.click(screen.getByTestId("contact-anotacao-salvar"));

    await waitFor(() =>
      expect(banco.criar).toHaveBeenCalledWith({ type: "note", title: "Anotação", body: "Ligar na segunda", contact_id: "c1" }),
    );
    await waitFor(() => expect(screen.queryByTestId("contact-anotacao-texto")).toBeNull());
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("o erro continua avisando e o texto fica para tentar de novo", async () => {
    banco.criar.mockRejectedValue(new Error("caiu"));
    abrir();
    fireEvent.click(screen.getByTestId("contact-nova-anotacao"));
    fireEvent.change(screen.getByTestId("contact-anotacao-texto"), { target: { value: "Ligar" } });
    fireEvent.click(screen.getByTestId("contact-anotacao-salvar"));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("caiu"));
    expect(screen.getByTestId("contact-anotacao-texto")).toHaveValue("Ligar");
  });

  it("o campo tem rótulo, e o salvar não grava texto vazio", () => {
    abrir();
    fireEvent.click(screen.getByTestId("contact-nova-anotacao"));
    expect(screen.getByLabelText("Nova anotação")).toBe(screen.getByTestId("contact-anotacao-texto"));
    fireEvent.click(screen.getByTestId("contact-anotacao-salvar"));
    expect(banco.criar).not.toHaveBeenCalled();
  });
});

/** Troca de ficha pelo endereço, sem sair da rota: a página não é remontada. */
function IrPara({ id }: { id: string }) {
  const navegar = useNavigate();
  return <button type="button" onClick={() => navegar(`/contacts/${id}`)}>{`Ir para ${id}`}</button>;
}

describe("ContactDetailPage: a pontuação ao trocar de ficha", () => {
  it("a lista aberta no \"Ver mais\" não passa para a próxima ficha: ela volta a mostrar 10", () => {
    banco.pontuacaoDeVerdade = true;
    banco.outros = { c2: contato({ id: "c2", first_name: "Bruno", last_name: null, lead_score: 30 }) };
    banco.historico = Array.from({ length: 14 }, (_, i) => ({
      id: `e${i}`, contact_id: "c1", org_id: "o1", is_demo: false, channel: null, points: 5,
      reason: `Regra ${i}`, created_at: "2026-11-24T13:00:00Z",
    }));
    render(
      <MemoryRouter initialEntries={["/contacts/c1"]}>
        <IrPara id="c2" />
        <Routes>
          <Route path="/contacts/:id" element={<ContactDetailPage />} />
        </Routes>
      </MemoryRouter>,
    );
    const itens = () => screen.getAllByTestId("contact-pontuacao-item");
    // A página fica montada: o título é o mesmo nó antes e depois da troca.
    const titulo = screen.getByRole("heading", { level: 1 });
    expect(itens()).toHaveLength(10);
    fireEvent.click(screen.getByRole("button", { name: "Ver mais" }));
    expect(itens()).toHaveLength(14);

    fireEvent.click(screen.getByRole("button", { name: "Ir para c2" }));
    expect(screen.getByRole("heading", { level: 1 })).toBe(titulo);
    expect(titulo).toHaveTextContent("Bruno");
    expect(itens()).toHaveLength(10);
    expect(screen.getByRole("button", { name: "Ver mais" })).toBeInTheDocument();
  });
});
