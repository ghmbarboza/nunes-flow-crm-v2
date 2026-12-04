import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import type { TeamMember } from "@/hooks/useTeamManagement";
import TeamSettings from "./TeamSettings";

/**
 * Usuários › Equipe: a lista na Tabela do kit, os papéis em português (o valor
 * gravado não muda), a confirmação antes de desativar e de rejeitar (CFG-6) e o
 * copiar do convite com nome e aviso de falha (CFG-27).
 */

const { equipe } = vi.hoisted(() => ({
  equipe: {
    members: [] as TeamMember[],
    approveMember: { mutate: vi.fn() },
    rejectMember: { mutate: vi.fn() },
    changeRole: { mutate: vi.fn() },
    deactivateMember: { mutate: vi.fn() },
    reactivateMember: { mutate: vi.fn() },
    setAssignedChannels: { mutate: vi.fn() },
  },
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/ui/select", () => import("@/test/selectDeTeste"));
vi.mock("@/hooks/useActiveChannels", () => ({ useActiveChannels: () => ({ channels: ["whatsapp"], isLoading: false }) }));
vi.mock("@/hooks/useTeamManagement", () => ({
  useTeamManagement: () => ({ ...equipe, isLoading: false }),
}));

function pessoa(id: string, full_name: string, extra: Partial<TeamMember> = {}): TeamMember {
  return {
    id, full_name, email: `${id}@empresa.com.br`, phone: null, company: null, avatar_url: null, status: null,
    is_active: true, is_approved: true, org_id: "o1", crm_role: null, manager_id: null, assigned_channels: [],
    created_at: null, updated_at: null, role: "member", ...extra,
  };
}

const ANA = pessoa("ana", "Ana Souza", { role: "admin" });
const BETO = pessoa("beto", "Beto Lima");
const CAIO = pessoa("caio", "Caio Nunes", { is_approved: false, is_active: true });
const DORA = pessoa("dora", "Dora Reis", { is_active: false });

beforeEach(() => {
  equipe.members = [ANA, BETO, CAIO, DORA];
  for (const m of [equipe.approveMember, equipe.rejectMember, equipe.changeRole, equipe.deactivateMember, equipe.reactivateMember]) {
    m.mutate.mockReset();
  }
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
});

const montar = () => render(<MemoryRouter><TeamSettings /></MemoryRouter>);
const linha = (nome: string) =>
  screen.getAllByTestId("usuario-linha").find((l) => l.textContent?.includes(nome)) as HTMLElement;

async function escolherNoMenu(nome: string, item: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: `Ações para ${nome}` }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: item }));
}

describe("TeamSettings: a lista", () => {
  it("mostra as pessoas na Tabela, com a situação de cada uma, e a lista é mascarada para a telemetria", () => {
    montar();
    const tabela = screen.getByRole("table", { name: "Equipe" });
    expect(within(tabela).getAllByTestId("usuario-linha")).toHaveLength(4);
    expect(linha("Caio Nunes")).toHaveTextContent("Pendente");
    expect(linha("Beto Lima")).toHaveTextContent("Ativo");
    expect(linha("Dora Reis")).toHaveTextContent("Inativo");
    expect(tabela.querySelector("tbody")).toHaveAttribute("data-via-mask");
  });

  it("papéis em português; trocar grava o mesmo valor de antes", () => {
    montar();
    const papel = screen.getByRole("combobox", { name: "Papel de Beto Lima" });
    expect(within(papel).getAllByRole("option").map((o) => o.textContent)).toEqual(["Administrador", "Membro"]);
    expect(screen.queryByText(/^(admin|member)$/)).toBeNull();
    fireEvent.change(papel, { target: { value: "admin" } });
    expect(equipe.changeRole.mutate).toHaveBeenCalledWith({ userId: "beto", newRole: "admin" });
  });

  it("o filtro de situação mostra só os pendentes", () => {
    montar();
    fireEvent.click(screen.getByRole("radio", { name: "Pendentes, 1" }));
    return waitFor(() => {
      expect(screen.getAllByTestId("usuario-linha")).toHaveLength(1);
      expect(screen.getByTestId("usuario-linha")).toHaveTextContent("Caio Nunes");
    });
  });

  it("aprovar não pede confirmação", async () => {
    montar();
    await escolherNoMenu("Caio Nunes", "Aprovar");
    expect(equipe.approveMember.mutate).toHaveBeenCalledWith("caio");
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
});

describe("TeamSettings: desativar e rejeitar pedem confirmação (CFG-6)", () => {
  it("Desativar: pergunta, diz o efeito; Voltar não desativa", async () => {
    montar();
    await escolherNoMenu("Beto Lima", "Desativar");
    const confirmacao = await screen.findByRole("alertdialog");
    expect(within(confirmacao).getByRole("heading", { name: "Desativar esta pessoa?" })).toBeInTheDocument();
    expect(confirmacao).toHaveTextContent("Beto Lima perde o acesso na hora");
    fireEvent.click(within(confirmacao).getByRole("button", { name: "Voltar" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(equipe.deactivateMember.mutate).not.toHaveBeenCalled();
  });

  it("Desativar: confirmar desativa", async () => {
    montar();
    await escolherNoMenu("Beto Lima", "Desativar");
    const confirmacao = await screen.findByRole("alertdialog");
    fireEvent.click(within(confirmacao).getByRole("button", { name: "Desativar" }));
    expect(equipe.deactivateMember.mutate).toHaveBeenCalledWith("beto");
  });

  it("Rejeitar: pergunta antes e só rejeita no confirmar", async () => {
    montar();
    await escolherNoMenu("Caio Nunes", "Rejeitar");
    const confirmacao = await screen.findByRole("alertdialog");
    expect(within(confirmacao).getByRole("heading", { name: "Rejeitar este cadastro?" })).toBeInTheDocument();
    expect(confirmacao).toHaveTextContent("Caio Nunes não entra na plataforma");
    expect(equipe.rejectMember.mutate).not.toHaveBeenCalled();
    fireEvent.click(within(confirmacao).getByRole("button", { name: "Rejeitar" }));
    expect(equipe.rejectMember.mutate).toHaveBeenCalledWith("caio");
  });
});

describe("TeamSettings: o convite (CFG-27)", () => {
  const escreverNaAreaDeTransferencia = vi.fn();
  beforeEach(() => {
    escreverNaAreaDeTransferencia.mockReset();
    Object.defineProperty(navigator, "clipboard", { value: { writeText: escreverNaAreaDeTransferencia }, configurable: true });
  });

  it("o botão de copiar tem nome e copia o link", async () => {
    escreverNaAreaDeTransferencia.mockResolvedValue(undefined);
    montar();
    fireEvent.click(screen.getByRole("button", { name: "Convidar pessoa" }));
    expect(await screen.findByLabelText("Link de cadastro")).toHaveValue(`${window.location.origin}/auth`);
    fireEvent.click(screen.getByRole("button", { name: "Copiar o link" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Link copiado"));
    expect(escreverNaAreaDeTransferencia).toHaveBeenCalledWith(`${window.location.origin}/auth`);
  });

  it("avisa quando o navegador recusa a cópia", async () => {
    escreverNaAreaDeTransferencia.mockRejectedValue(new Error("NotAllowedError"));
    montar();
    fireEvent.click(screen.getByRole("button", { name: "Convidar pessoa" }));
    fireEvent.click(await screen.findByRole("button", { name: "Copiar o link" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Não deu para copiar. Selecione o link e copie à mão."));
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe("TeamSettings: o e-mail e o convite", () => {
  it("o e-mail fica sob o nome, na coluna principal, sem coluna própria (que sumia abaixo de 1280)", () => {
    montar();
    const tabela = screen.getByRole("table", { name: "Equipe" });
    expect(within(tabela).queryByRole("columnheader", { name: "E-mail" })).toBeNull();
    const email = within(linha("Beto Lima")).getByTestId("usuario-email");
    expect(email).toHaveTextContent("beto@empresa.com.br");
    // Na mesma célula do nome.
    expect(email.closest("td")).toHaveTextContent("Beto Lima");
  });

  it("'Convidar pessoa' tem o tamanho padrão do botão, não o compacto", () => {
    montar();
    expect(screen.getByRole("button", { name: "Convidar pessoa" })).toHaveAttribute("data-tamanho", "padrao");
  });
});

describe("TeamSettings no celular", () => {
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

  const item = (nome: string) => screen.getAllByTestId("usuario-linha").find((l) => l.textContent?.includes(nome)) as HTMLElement;

  it("os canais viram um botão só de ícone, 'Canais de <nome>', que abre o mesmo seletor; o nome e a situação ficam inteiros", async () => {
    montar();
    const beto = item("Beto Lima");
    const botao = within(beto).getByRole("button", { name: "Canais de Beto Lima" });
    expect(botao).toHaveAttribute("data-testid", "usuario-canais");
    expect(beto).not.toHaveTextContent("Todos os canais");
    expect(beto).toHaveTextContent("Beto Lima");
    expect(beto).toHaveTextContent("Ativo");
    fireEvent.click(botao);
    expect(await screen.findByText("Sem nenhum marcado, atende todos os canais.")).toBeInTheDocument();
  });

  it("o menu da linha troca o papel: 'Tornar administrador' para o membro e 'Tornar membro' para o administrador", async () => {
    montar();
    await escolherNoMenu("Beto Lima", "Tornar administrador");
    expect(equipe.changeRole.mutate).toHaveBeenCalledWith({ userId: "beto", newRole: "admin" });
    await escolherNoMenu("Ana Souza", "Tornar membro");
    expect(equipe.changeRole.mutate).toHaveBeenCalledWith({ userId: "ana", newRole: "member" });
  });

  it("no computador, o menu não traz a troca de papel (ela está na coluna)", async () => {
    window.matchMedia = original;
    montar();
    fireEvent.keyDown(screen.getByRole("button", { name: "Ações para Beto Lima" }), { key: "Enter" });
    await screen.findByRole("menuitem", { name: "Desativar" });
    expect(screen.queryByRole("menuitem", { name: "Tornar administrador" })).toBeNull();
  });
});
