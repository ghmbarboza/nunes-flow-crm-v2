import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import type { AgentLoadRow } from "@/hooks/useAgentLoad";
import { AgentLoadPanel } from "./AgentLoadPanel";

/**
 * Usuários › Atendimento agora: a carga de cada pessoa na Tabela do kit; tocar
 * numa pessoa abre as conversas dela; passar a conversa não avisa (ela sai da
 * lista na hora), e o erro avisa.
 */

const { estado, passar } = vi.hoisted(() => ({
  estado: { linhas: [] as AgentLoadRow[], conversas: [] as unknown[] },
  passar: vi.fn(),
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/ui/select", () => import("@/test/selectDeTeste"));
vi.mock("@/hooks/useAgentLoad", () => ({
  useAgentLoad: () => ({ data: { rows: estado.linhas, channels: ["whatsapp"] }, isLoading: false, error: null }),
  useAgentLoadRealtime: () => undefined,
  useAgentConversations: (id: string | null) => ({ data: id ? estado.conversas : [], isLoading: false }),
  useReassignConversation: () => ({ mutateAsync: passar }),
}));

const ANA: AgentLoadRow = { agentId: "ana", agentName: "Ana Souza", byChannel: { whatsapp: 3 }, total: 3, unread: 1, atCapacity: ["whatsapp"] };
const BETO: AgentLoadRow = { agentId: "beto", agentName: "Beto Lima", byChannel: {}, total: 0, unread: 0, atCapacity: [] };

beforeEach(() => {
  estado.linhas = [ANA, BETO];
  estado.conversas = [
    { id: "c1", channel: "whatsapp", phone_number: "+5548999990000", unread_count: 0, last_message_preview: "Oi", last_message_at: null, contact: { first_name: "Carla" } },
  ];
  passar.mockReset();
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
});

describe("AgentLoadPanel", () => {
  it("mostra a carga de cada pessoa na Tabela, com o selo de lotado", () => {
    render(<AgentLoadPanel />);
    expect(screen.getByRole("heading", { level: 2, name: "Atendimento agora" })).toBeInTheDocument();
    const tabela = screen.getByRole("table", { name: "Atendimento agora" });
    expect(within(tabela).getAllByTestId("atendimento-linha")).toHaveLength(2);
    expect(within(tabela).getAllByTestId("atendimento-linha")[0]).toHaveTextContent("Lotado");
  });

  it("tocar numa pessoa abre as conversas; passar não avisa sucesso", async () => {
    passar.mockResolvedValue(undefined);
    render(<AgentLoadPanel />);
    fireEvent.click(screen.getByRole("button", { name: /Ana Souza/ }));
    const janela = await screen.findByRole("dialog");
    expect(within(janela).getByRole("heading", { name: "Conversas de Ana Souza" })).toBeInTheDocument();
    fireEvent.change(within(janela).getByRole("combobox", { name: "Passar a conversa com Carla" }), { target: { value: "beto" } });
    await waitFor(() => expect(passar).toHaveBeenCalledWith({ conversationId: "c1", agentId: "beto" }));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("erro ao passar a conversa avisa", async () => {
    passar.mockRejectedValue(new Error("Sem permissão"));
    render(<AgentLoadPanel />);
    fireEvent.click(screen.getByRole("button", { name: /Ana Souza/ }));
    const janela = await screen.findByRole("dialog");
    fireEvent.change(within(janela).getByRole("combobox", { name: "Passar a conversa com Carla" }), { target: { value: "__queue__" } });
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Sem permissão"));
  });

  it("sem ninguém ativo: o vazio diz o que falta", () => {
    estado.linhas = [];
    render(<AgentLoadPanel />);
    expect(screen.getByRole("heading", { name: "Ninguém ativo na equipe" })).toBeInTheDocument();
  });
});

describe("AgentLoadPanel: a máscara e os textos", () => {
  it("a lista de pessoas é mascarada para a telemetria", () => {
    render(<AgentLoadPanel />);
    const tabela = screen.getByRole("table", { name: "Atendimento agora" });
    expect(tabela.querySelector("tbody")).toHaveAttribute("data-via-mask");
  });

  it("o apoio diz 'Escolha uma pessoa' (vale no computador e no celular)", () => {
    render(<AgentLoadPanel />);
    expect(screen.getByText(/Escolha uma pessoa para ver as conversas/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Toque numa pessoa/);
  });

  describe("no celular", () => {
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

    it("1 não lida no singular, 2 no plural; a lista do celular também é mascarada", () => {
      estado.linhas = [ANA, { ...BETO, byChannel: { whatsapp: 2 }, total: 2, unread: 2 }];
      const { container } = render(<AgentLoadPanel />);
      const [ana, beto] = screen.getAllByTestId("atendimento-linha");
      expect(ana).toHaveTextContent("1 não lida");
      expect(ana).not.toHaveTextContent("1 não lidas");
      expect(beto).toHaveTextContent("2 não lidas");
      expect(container.querySelector("ul[data-via-mask]")).not.toBeNull();
    });
  });
});
