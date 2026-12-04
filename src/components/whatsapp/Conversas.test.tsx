import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { CONSULTA_DO_CELULAR } from "@/components/via";
import { alvoDaMensagem } from "@/lib/assistente/roteiro";
import type { ContaDeCanal } from "@/hooks/useChannelAccounts";
import { quandoNaLista } from "@/lib/format";

/**
 * A tela das Conversas por dentro: a conversa aberta no endereço, a lista com busca,
 * filtro e vazios, o topo da conversa com a ação do momento e o "...", os avisos que
 * saíram e o campo de escrever. Os hooks do banco e as janelas são de mentira.
 */

const ANA = "1b2c3d4e-5f60-4a7b-8c9d-0e1f2a3b4c5d";
const BETO = "2c3d4e5f-6071-4b8c-9d0e-1f2a3b4c5d6e";
const ERRADA = "3d4e5f60-7182-4c9d-8e0f-2a3b4c5d6e7f";

type Conversa = Record<string, unknown> & { id: string };
const conversa = (id: string, nome: string, extra: Record<string, unknown> = {}): Conversa => ({
  id, channel: "whatsapp", status: "ai_active", provider: "evolution", unread_count: 0,
  last_message_at: "2026-11-19T10:00:00Z", last_message_preview: `Oi, sou ${nome}`,
  contact: { id: `ct-${id}`, first_name: nome, last_name: null, avatar_url: null },
  phone_number: "5511999990000", assigned_to: null, tags: [], channel_account_id: null, ...extra,
});
const mensagem = (id: string, conversa: string, extra: Record<string, unknown> = {}) => ({
  id, conversation_id: conversa, direction: "inbound", type: "text", content: `mensagem ${id}`, is_from_ai: false,
  is_internal_note: false, scheduled_message_id: null, sent_at: "2026-11-19T10:00:00Z", created_at: "2026-11-19T10:00:00Z", ...extra,
});

const banco = vi.hoisted(() => ({
  conversas: [] as Conversa[],
  agendadas: [] as unknown[],
  atualizar: null as unknown as ReturnType<typeof vi.fn>,
  cancelar: null as unknown as ReturnType<typeof vi.fn>,
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "u1" }, isAdmin: true, profile: { crm_role: null } }) }));
vi.mock("@/hooks/useConversations", async (original) => ({
  ...(await original<typeof import("@/hooks/useConversations")>()),
  useConversations: () => ({ data: banco.conversas, isLoading: false, error: null }),
  useMessages: (id: string) => ({
    data: [mensagem(`m-${id}`, id), mensagem(id === ANA ? ERRADA : `n-${id}`, id, { direction: "outbound", is_from_ai: true })],
    isLoading: false,
  }),
  useSendMessage: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateConversation: () => ({ mutateAsync: banco.atualizar, isPending: false }),
  useMarkRead: () => ({ mutate: vi.fn() }),
}));
vi.mock("@/hooks/useScheduledMessages", () => ({
  useScheduledMessages: () => ({ data: banco.agendadas }),
  useCancelScheduledMessage: () => ({ mutateAsync: banco.cancelar, isPending: false }),
}));
vi.mock("@/hooks/useSla", () => ({ useSlaConfig: () => ({ data: null }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/components/ui/select", () => import("@/test/selectDeTeste"));
vi.mock("@/components/whatsapp/LinkContactDialog", () => ({ LinkContactDialog: () => null }));
vi.mock("@/components/whatsapp/ReportAIResponseDialog", () => ({ ReportAIResponseDialog: () => null }));
vi.mock("@/components/whatsapp/TransferDialog", () => ({
  TransferDialog: (p: { conversationId: string | null }) =>
    p.conversationId ? <div data-testid="janela-transferir">{p.conversationId}</div> : null,
}));
vi.mock("@/components/whatsapp/SendTemplateDialog", () => ({ SendTemplateDialog: () => null }));
vi.mock("@/components/whatsapp/QuickReplyPicker", () => ({ QuickReplyPicker: () => null }));
vi.mock("@/components/contacts/ScheduleMessageDialog", () => ({ ScheduleMessageDialog: () => null }));

import { Inbox } from "./Inbox";

// matchMedia que avisa quem assina, para trocar de tamanho (o padrão do setup é o computador).
let celular = false;
const ouvintes = new Set<() => void>();
const original = window.matchMedia;

beforeEach(() => {
  celular = false;
  ouvintes.clear();
  window.matchMedia = ((consulta: string) => ({
    get matches() {
      return celular && consulta === CONSULTA_DO_CELULAR;
    },
    media: consulta,
    addEventListener: (_: string, f: () => void) => ouvintes.add(f),
    removeEventListener: (_: string, f: () => void) => ouvintes.delete(f),
  })) as unknown as typeof window.matchMedia;
  banco.conversas = [conversa(ANA, "Ana"), conversa(BETO, "Beto", { status: "human_takeover" })];
  banco.agendadas = [];
  banco.atualizar = vi.fn().mockResolvedValue(undefined);
  banco.cancelar = vi.fn().mockResolvedValue(undefined);
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  window.matchMedia = original;
});

/** O endereço de agora, para conferir o `?conversa=` e o `&mensagem=`. */
function Endereco() {
  const { search } = useLocation();
  return <output data-testid="endereco">{search}</output>;
}

function montar(rota = "/whatsapp", props: { contas?: ContaDeCanal[]; modoFoco?: boolean } = {}) {
  return render(
    <MemoryRouter initialEntries={[rota]}>
      <Inbox {...props} />
      <Endereco />
    </MemoryRouter>,
  );
}

const endereco = () => new URLSearchParams(screen.getByTestId("endereco").textContent ?? "");
const lista = () => screen.getByRole("region", { name: "Conversas" });
const aberta = () => screen.getByRole("region", { name: "Conversa aberta" });
const itemDa = (nome: string) => within(lista()).getByRole("button", { name: new RegExp(nome) });
const campo = () => within(aberta()).getByRole("textbox", { name: "Mensagem" });

describe("Conversas: a conversa aberta fica no endereço", () => {
  it("sem nada aberto, no computador, o lado da conversa convida a escolher", () => {
    montar();
    expect(screen.getByTestId("inbox-empty")).toHaveTextContent("Selecione uma conversa");
    expect(within(lista()).getAllByRole("button", { name: /Ana|Beto/ })).toHaveLength(2);
  });

  it("o link ?conversa= abre a conversa direto", () => {
    montar(`/whatsapp?conversa=${BETO}`);
    expect(screen.queryByTestId("inbox-empty")).toBeNull();
    expect(within(aberta()).getByText("Beto")).toBeInTheDocument();
    expect(itemDa("Beto")).toHaveAttribute("aria-current", "true");
    expect(itemDa("Ana")).not.toHaveAttribute("aria-current");
  });

  it("o &mensagem= chega ao painel: a bolha da mensagem é a que fica à vista", () => {
    montar(`/whatsapp?conversa=${ANA}&mensagem=${ERRADA}`);
    const bolha = document.querySelector(`[data-assistente-alvo="${alvoDaMensagem(ERRADA)}"]`);
    expect(bolha).not.toBeNull();
    expect(vi.mocked(Element.prototype.scrollIntoView).mock.contexts).toContain(bolha);
  });

  it("clicar na lista abre a conversa e põe o id no endereço", () => {
    montar();
    fireEvent.click(itemDa("Ana"));
    expect(endereco().get("conversa")).toBe(ANA);
    expect(within(aberta()).getByText("Ana")).toBeInTheDocument();
  });

  it("trocar de conversa tira o &mensagem= da conversa anterior", () => {
    montar(`/whatsapp?conversa=${ANA}&mensagem=${ERRADA}`);
    fireEvent.click(itemDa("Beto"));
    expect(endereco().get("conversa")).toBe(BETO);
    expect(endereco().has("mensagem")).toBe(false);
  });

  it("clicar na conversa já aberta não muda nada (o cursor da assistente faz isso)", () => {
    montar(`/whatsapp?conversa=${ANA}&mensagem=${ERRADA}`);
    fireEvent.click(itemDa("Ana"));
    expect(endereco().get("conversa")).toBe(ANA);
    expect(endereco().get("mensagem")).toBe(ERRADA);
  });

  it("o rascunho de uma conversa não passa para a outra", () => {
    montar(`/whatsapp?conversa=${ANA}`);
    fireEvent.change(campo(), { target: { value: "Seu pedido saiu hoje" } });
    expect(campo()).toHaveValue("Seu pedido saiu hoje");
    fireEvent.click(itemDa("Beto"));
    expect(within(aberta()).getByText("Beto")).toBeInTheDocument();
    expect(campo()).toHaveValue("");
  });

  it("no celular, abrir mostra só a conversa, com o Voltar para a lista", () => {
    celular = true;
    montar();
    expect(lista()).toBeVisible();
    expect(screen.queryByTestId("inbox-empty")).toBeNull();
    fireEvent.click(itemDa("Ana"));
    // A lista some (o leitor de tela não a acha mais pelo nome): fica só a conversa.
    expect(document.querySelector('section[aria-label="Conversas"]')).not.toBeVisible();
    expect(screen.queryByRole("region", { name: "Conversas" })).toBeNull();
    expect(within(aberta()).getByText("Ana")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Voltar para as conversas" }));
    expect(endereco().has("conversa")).toBe(false);
    expect(lista()).toBeVisible();
  });
});

describe("Conversas: a lista", () => {
  it("o ícone do canal fica na linha do status, fora do avatar (no canto ele cobria as iniciais)", () => {
    banco.conversas = [conversa(ANA, "Ana", { contact: { id: "ct-ana", first_name: "Ana", last_name: "Souza", avatar_url: null } })];
    montar();
    const item = within(lista()).getByRole("button", { name: /Ana Souza/ });
    const avatar = within(item).getByText("AS").parentElement!;
    expect(within(avatar).queryByRole("img", { name: "WhatsApp" })).toBeNull();
    const status = within(item).getByText("IA ativa").closest("span.mt-1, span[class*='mt-1']") as HTMLElement;
    expect(within(status).getByRole("img", { name: "WhatsApp" })).toBeInTheDocument();
  });

  it("a busca filtra e, sem resultado, oferece limpar", () => {
    montar();
    const busca = screen.getByRole("textbox", { name: "Buscar conversas" });
    fireEvent.change(busca, { target: { value: "beto" } });
    expect(within(lista()).queryByRole("button", { name: /Ana/ })).toBeNull();
    expect(itemDa("Beto")).toBeInTheDocument();
    fireEvent.change(busca, { target: { value: "ninguém" } });
    expect(screen.getByText("Nenhuma conversa com esta busca")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));
    expect(busca).toHaveValue("");
    expect(within(lista()).getAllByRole("button", { name: /Ana|Beto/ })).toHaveLength(2);
  });

  it("com canais diferentes, o filtro por canal diz a escolha e filtra", () => {
    banco.conversas = [conversa(ANA, "Ana"), conversa(BETO, "Beto", { channel: "instagram" })];
    montar();
    const filtro = screen.getByTestId("conversas-filtro");
    expect(filtro).toHaveAccessibleName("Filtrar por canal");
    expect(within(filtro).getByRole("option", { name: "Todos os canais" })).toBeInTheDocument();
    fireEvent.change(filtro, { target: { value: "instagram" } });
    expect(within(lista()).queryByRole("button", { name: /Ana/ })).toBeNull();
    expect(itemDa("Beto")).toBeInTheDocument();
  });

  it("com mais de uma conta, o filtro é por número", () => {
    const conta = (id: string, label: string) => ({ id, label, detalhe: null, channel: "whatsapp" }) as unknown as ContaDeCanal;
    banco.conversas = [conversa(ANA, "Ana", { channel_account_id: "c1" }), conversa(BETO, "Beto", { channel_account_id: "c2" })];
    montar("/whatsapp", { contas: [conta("c1", "Comercial"), conta("c2", "Suporte")] });
    const filtro = screen.getByTestId("conversas-filtro");
    expect(filtro).toHaveAccessibleName("Filtrar por número");
    expect(within(filtro).getAllByRole("option").map((o) => o.textContent)).toEqual(["Todos os números", "Comercial", "Suporte"]);
    fireEvent.change(filtro, { target: { value: "c1" } });
    expect(itemDa("Ana")).toBeInTheDocument();
    expect(within(lista()).queryByRole("button", { name: /Beto/ })).toBeNull();
  });

  it("um canal só: sem filtro", () => {
    montar();
    expect(screen.queryByTestId("conversas-filtro")).toBeNull();
  });

  it("sem conversas, o vazio diz o que falta", () => {
    banco.conversas = [];
    montar();
    expect(screen.getByRole("heading", { name: "Nenhuma conversa ainda" })).toBeInTheDocument();
  });

  it("no Modo foco sem conversas suas, o vazio diz por quê, sem travessão", () => {
    montar("/whatsapp", { modoFoco: true });
    expect(screen.getByRole("heading", { name: "Nenhuma conversa sua" })).toBeInTheDocument();
    expect(screen.getByTestId("conversas-vazio").textContent).not.toContain("—");
  });

  it("a data: a hora para hoje e a data curta para os dias passados", () => {
    expect(quandoNaLista("2026-11-20T13:05:00Z", "2026-11-20")).toBe("10:05");
    expect(quandoNaLista("2026-11-12T13:05:00Z", "2026-11-20")).toBe("12 de nov.");
    expect(quandoNaLista("2025-01-15T13:05:00Z", "2026-11-20")).toBe("15 de jan. de 2025");
  });
});

describe("Conversas: o topo da conversa", () => {
  const menu = () => within(aberta()).getByRole("button", { name: "Mais ações da conversa" });
  const abrirMenu = () => fireEvent.keyDown(menu(), { key: "Enter" });

  it("o nome divide a primeira linha só com os botões; o status e o telefone descem para a segunda", () => {
    montar(`/whatsapp?conversa=${ANA}`);
    const painel = aberta();
    const nome = within(painel).getAllByText("Ana").find((el) => el.tagName === "P")!;
    expect(nome.className).toMatch(/row-start-1/);
    expect(nome).not.toHaveTextContent("IA ativa");
    expect(within(painel).getAllByText("IA ativa")[0].closest("[class*='row-start-2']")).not.toBeNull();
    expect(within(painel).getByRole("button", { name: "Assumir" }).closest("[class*='row-start-1']")).not.toBeNull();
  });

  it("no topo, o ... tem o tamanho dos outros botões (o do cabeçalho, não o compacto da linha)", () => {
    montar(`/whatsapp?conversa=${ANA}`);
    expect(menu()).toHaveAttribute("data-tamanho", "padrao");
  });

  it("com a IA atendendo, à vista só o Assumir; Transferir e Encerrar ficam no ...", () => {
    montar(`/whatsapp?conversa=${ANA}`);
    const painel = aberta();
    expect(within(painel).getByRole("button", { name: "Assumir" })).toHaveAttribute("data-via-event", "assumir_conversa");
    expect(within(painel).queryByRole("button", { name: "Devolver para IA" })).toBeNull();
    expect(within(painel).queryByRole("button", { name: "Transferir" })).toBeNull();
    expect(within(painel).queryByRole("button", { name: "Encerrar" })).toBeNull();
    abrirMenu();
    expect(screen.getByRole("menuitem", { name: "Transferir" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Encerrar" })).toBeInTheDocument();
  });

  it("com uma pessoa atendendo, à vista só o Devolver para IA", () => {
    montar(`/whatsapp?conversa=${BETO}`);
    expect(within(aberta()).getByRole("button", { name: "Devolver para IA" })).toHaveAttribute("data-via-event", "devolver_para_ia");
    expect(within(aberta()).queryByRole("button", { name: "Assumir" })).toBeNull();
  });

  it("encerrada: nem ação nem ...", () => {
    banco.conversas = [conversa(ANA, "Ana", { status: "closed" })];
    montar(`/whatsapp?conversa=${ANA}`);
    expect(within(aberta()).queryByRole("button", { name: "Assumir" })).toBeNull();
    expect(within(aberta()).queryByRole("button", { name: "Mais ações da conversa" })).toBeNull();
    expect(within(aberta()).getByRole("button", { name: "Reabrir para responder" })).toBeInTheDocument();
  });

  it("o nome fica na máscara da telemetria, e os botões fora dela", () => {
    banco.conversas = [conversa(ANA, "Ana", { contact: null, channel_contact_name: null, phone_number: "5511988887777" })];
    montar(`/whatsapp?conversa=${ANA}`);
    const telefone = within(aberta()).getAllByText("5511988887777");
    expect(telefone.every((el) => el.closest("[data-via-mask]"))).toBe(true);
    expect(within(aberta()).getByRole("button", { name: "Assumir" }).closest("[data-via-mask]")).toBeNull();
    expect(menu().closest("[data-via-mask]")).toBeNull();
    expect(within(aberta()).getByRole("button", { name: "Vincular contato" }).closest("[data-via-mask]")).toBeNull();
  });

  it("assumir não avisa: o selo e a ação mudam na tela", async () => {
    montar(`/whatsapp?conversa=${ANA}`);
    await act(async () => {
      fireEvent.click(within(aberta()).getByRole("button", { name: "Assumir" }));
    });
    expect(banco.atualizar).toHaveBeenCalledWith({ id: ANA, status: "human_takeover" });
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("devolver para a IA não avisa", async () => {
    montar(`/whatsapp?conversa=${BETO}`);
    await act(async () => {
      fireEvent.click(within(aberta()).getByRole("button", { name: "Devolver para IA" }));
    });
    expect(banco.atualizar).toHaveBeenCalledWith({ id: BETO, status: "ai_active" });
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("encerrar pelo ... não avisa; o erro avisa", async () => {
    montar(`/whatsapp?conversa=${ANA}`);
    abrirMenu();
    await act(async () => {
      fireEvent.click(screen.getByRole("menuitem", { name: "Encerrar" }));
    });
    expect(banco.atualizar).toHaveBeenCalledWith({ id: ANA, status: "closed" });
    expect(toast.success).not.toHaveBeenCalled();

    banco.atualizar.mockRejectedValueOnce(new Error("Sem conexão."));
    await act(async () => {
      fireEvent.click(within(aberta()).getByRole("button", { name: "Assumir" }));
    });
    expect(toast.error).toHaveBeenCalledWith("Sem conexão.");
  });

  it("transferir pelo ... abre a janela da conversa", () => {
    montar(`/whatsapp?conversa=${ANA}`);
    abrirMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: "Transferir" }));
    expect(screen.getByTestId("janela-transferir")).toHaveTextContent(ANA);
  });

  it("cancelar a mensagem agendada não avisa: ela some do fio", async () => {
    banco.agendadas = [{ id: "ag1", status: "pending", scheduled_at: "2026-11-21T12:00:00Z", message: "Lembrete" }];
    montar(`/whatsapp?conversa=${ANA}`);
    await act(async () => {
      fireEvent.click(within(aberta()).getByRole("button", { name: "Cancelar envio" }));
    });
    expect(banco.cancelar).toHaveBeenCalledWith({ id: "ag1", contactId: `ct-${ANA}` });
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe("Conversas: o campo de escrever", () => {
  it("placeholder curto, e a dica das respostas rápidas fora do campo", () => {
    montar(`/whatsapp?conversa=${ANA}`);
    expect(campo()).toHaveAttribute("placeholder", "Escreva uma mensagem");
    expect(campo()).toHaveAccessibleDescription("Digite / para as respostas rápidas");
    expect(within(aberta()).getByRole("button", { name: "Enviar" })).toHaveAttribute("data-via-event", "enviar_mensagem");
  });

  it("a nota interna troca o campo e o botão", () => {
    montar(`/whatsapp?conversa=${ANA}`);
    const nota = within(aberta()).getByRole("button", { name: "Nota interna" });
    expect(nota).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(nota);
    expect(nota).toHaveAttribute("aria-pressed", "true");
    expect(within(aberta()).getByRole("textbox", { name: "Nota interna" })).toHaveAttribute("placeholder", "Escreva uma nota interna");
    expect(within(aberta()).getByRole("button", { name: "Anotar" })).toHaveAttribute("data-via-event", "anotar");
    expect(within(aberta()).queryByText("Digite / para as respostas rápidas")).toBeNull();
  });

  it("no celular, a barra do campo vira ícones com nome", () => {
    celular = true;
    montar(`/whatsapp?conversa=${ANA}`);
    expect(within(aberta()).getByTestId("inbox-agendar-mensagem")).toHaveAccessibleName("Agendar");
    expect(within(aberta()).getByTestId("inbox-agendar-mensagem")).not.toHaveTextContent("Agendar");
    expect(within(aberta()).getByRole("button", { name: "Nota interna" })).toHaveAttribute("aria-pressed", "false");
  });
});
