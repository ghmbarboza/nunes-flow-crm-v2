import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { CLASSE_DE_DESTAQUE } from "@/components/via";
import AgendaPage from "./AgendaPage";

// Quinta, 19/11, 10h em Brasília: a semana na tela vai de 16 a 22 de novembro.
const AGORA = new Date("2026-11-19T13:00:00Z");

const banco = vi.hoisted(() => ({
  estado: { data: [] as unknown[], dataUpdatedAt: 0 },
  salvar: vi.fn(),
  mudar: vi.fn(),
  janelas: [] as string[][],
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/AppShell", () => ({ AppShell: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock("@/components/ui/select", () => import("@/test/selectDeTeste"));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "eu" }, profile: { org_id: "org-1" } }) }));
vi.mock("@/hooks/useOrgMembers", () => ({
  useOrgMembers: () => ({ data: [] }),
  useOrgMemberNames: () => new Map([["eu", "Pedro"]]),
}));
vi.mock("@/hooks/useAgenda", async (original) => {
  const real = await original<typeof import("@/hooks/useAgenda")>();
  return {
    ...real,
    useAppointments: (inicio: string, fim: string) => {
      banco.janelas.push([inicio, fim]);
      return { ...banco.estado, isLoading: false, error: null };
    },
    useContactOptions: () => ({ data: [] }),
    useSaveAppointment: () => ({ mutateAsync: banco.salvar, isPending: false }),
    useSetAppointmentStatus: () => ({ mutateAsync: banco.mudar, isPending: false, variables: undefined }),
  };
});

function reuniao(id: string, titulo: string, inicio: string, status = "scheduled") {
  const fim = new Date(new Date(inicio).getTime() + 30 * 60_000).toISOString();
  return {
    id, title: titulo, starts_at: inicio, ends_at: fim, status, source: "manual",
    owner_id: "eu", contact_id: null, deal_id: null, description: null, location: null,
    reminder_sent_at: null, calendar_sync_status: null, calendar_sync_error: null, contacts: null, meeting_url: null,
  };
}

const BASE = [
  reuniao("marcada", "Apresentação", "2026-11-20T13:00:00Z"),
  reuniao("confirmada", "Demonstração", "2026-11-20T15:00:00Z", "confirmed"),
  reuniao("passou", "Diagnóstico", "2026-11-18T13:00:00Z"),
  reuniao("feita", "Fechamento", "2026-11-17T13:00:00Z", "completed"),
  // 23h de 19/11 em Brasília (já 20/11 em UTC): fica na quinta.
  reuniao("noite", "Conversa tarde", "2026-11-20T02:00:00Z"),
];

const tela = () => (
  <MemoryRouter>
    <AgendaPage />
  </MemoryRouter>
);
const item = (id: string) => screen.getByTestId(`agenda-item-${id}`);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AGORA);
  banco.estado = { data: [...BASE], dataUpdatedAt: AGORA.getTime() - 60_000 };
  banco.janelas = [];
  banco.salvar.mockReset();
  banco.mudar.mockReset().mockResolvedValue(undefined);
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
});
afterEach(() => vi.useRealTimers());

describe("AgendaPage: cabeçalho e semana", () => {
  it("título, contagem da semana sem as canceladas, e a semana de Brasília", () => {
    banco.estado.data = [...BASE, reuniao("cancelada", "Sem efeito", "2026-11-21T13:00:00Z", "cancelled")];
    render(tela());
    expect(screen.getByRole("heading", { level: 1, name: "Agenda" })).toBeInTheDocument();
    expect(screen.getByText("5 reuniões nesta semana")).toBeInTheDocument();
    expect(screen.getByTestId("agenda-week")).toHaveTextContent("16 de nov. a 22 de nov.");
    expect(banco.janelas[0]).toEqual(["2026-11-16T03:00:00.000Z", "2026-11-23T03:00:00.000Z"]);
    expect(screen.getByRole("link", { name: /Configurar agenda/ })).toHaveAttribute("href", "/settings/agenda");
  });

  it("uma reunião no singular; nenhuma, com o vazio", () => {
    banco.estado.data = [BASE[0]];
    const { unmount } = render(tela());
    expect(screen.getByText("1 reunião nesta semana")).toBeInTheDocument();
    unmount();
    banco.estado.data = [];
    render(tela());
    expect(screen.getByText("Nenhuma reunião nesta semana")).toBeInTheDocument();
  });

  it("as setas andam uma semana", () => {
    render(tela());
    fireEvent.click(screen.getByRole("button", { name: "Próxima semana" }));
    expect(screen.getByTestId("agenda-week")).toHaveTextContent("23 de nov. a 29 de nov.");
    fireEvent.click(screen.getByRole("button", { name: "Hoje" }));
    expect(screen.getByTestId("agenda-week")).toHaveTextContent("16 de nov. a 22 de nov.");
  });

  it("a seta \"Semana anterior\" volta uma semana e pede a semana certa", () => {
    render(tela());
    fireEvent.click(screen.getByRole("button", { name: "Semana anterior" }));
    expect(screen.getByTestId("agenda-week")).toHaveTextContent("9 de nov. a 15 de nov.");
    expect(banco.janelas.at(-1)).toEqual(["2026-11-09T03:00:00.000Z", "2026-11-16T03:00:00.000Z"]);
  });

  it("o \"Hoje\" tem a altura das setas (não é compacto)", () => {
    render(tela());
    expect(screen.getByRole("button", { name: "Hoje" })).not.toHaveAttribute("data-tamanho", "compacto");
  });

  it("o dia em caixa de frase, agrupado pelo dia de Brasília", () => {
    render(tela());
    expect(screen.getByRole("heading", { level: 2, name: "Sexta-feira, 20 de novembro" })).toBeInTheDocument();
    const quinta = screen.getByTestId("agenda-dia-2026-11-19");
    expect(within(quinta).getByRole("heading", { level: 2 })).toHaveTextContent(/^Quinta-feira, 19 de novembro$/);
    expect(within(quinta).getByText("Conversa tarde")).toBeInTheDocument();
    expect(item("noite")).toHaveTextContent("23:00 às 23:30");
  });
});

describe("AgendaPage: a próxima ação e o resto no menu", () => {
  const menu = (id: string) => {
    fireEvent.keyDown(within(item(id)).getByTestId("agenda-mais"), { key: "Enter" });
    return screen.getAllByRole("menuitem").map((m) => m.textContent);
  };

  it("marcada no futuro: Confirmar à vista; o resto no menu", () => {
    render(tela());
    expect(within(item("marcada")).getByRole("button", { name: "Confirmar" })).toBeInTheDocument();
    expect(item("marcada")).toHaveTextContent("Marcada");
    expect(menu("marcada")).toEqual(["Remarcar", "Realizada", "Não veio", "Cancelar"]);
  });

  it("confirmada: Realizada à vista", () => {
    render(tela());
    expect(within(item("confirmada")).getByRole("button", { name: "Realizada" })).toBeInTheDocument();
    expect(item("confirmada")).toHaveTextContent("Confirmada");
    expect(menu("confirmada")).toEqual(["Remarcar", "Não veio", "Cancelar"]);
  });

  it("marcada que já passou: Realizada à vista e Não veio primeiro no menu", () => {
    render(tela());
    expect(within(item("passou")).getByRole("button", { name: "Realizada" })).toBeInTheDocument();
    expect(within(item("passou")).queryByRole("button", { name: "Confirmar" })).toBeNull();
    expect(menu("passou")).toEqual(["Não veio", "Remarcar", "Cancelar"]);
  });

  it("encerrada: só o estado, sem ação nem menu", () => {
    render(tela());
    expect(item("feita")).toHaveTextContent("Realizada");
    expect(within(item("feita")).queryByRole("button")).toBeNull();
  });

  it("a ação à vista grava o estado, sem aviso de sucesso", async () => {
    render(tela());
    fireEvent.click(within(item("marcada")).getByRole("button", { name: "Confirmar" }));
    await waitFor(() => expect(banco.mudar).toHaveBeenCalledWith({ id: "marcada", status: "confirmed" }));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("erro ao mudar o estado continua avisando", async () => {
    banco.mudar.mockRejectedValue(new Error("Sem conexão."));
    render(tela());
    fireEvent.click(within(item("marcada")).getByRole("button", { name: "Confirmar" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Sem conexão."));
  });

  it("Cancelar pede confirmação antes de gravar", async () => {
    render(tela());
    menu("marcada");
    fireEvent.click(screen.getByTestId("agenda-cancel"));
    const confirmacao = screen.getByRole("alertdialog", { name: "Cancelar esta reunião?" });
    expect(banco.mudar).not.toHaveBeenCalled();
    expect(within(confirmacao).getByRole("button", { name: "Voltar" })).toBeInTheDocument();
    fireEvent.click(within(confirmacao).getByTestId("agenda-cancel-confirmar"));
    await waitFor(() => expect(banco.mudar).toHaveBeenCalledWith({ id: "marcada", status: "cancelled" }));
  });

  it("Voltar não cancela", () => {
    render(tela());
    menu("marcada");
    fireEvent.click(screen.getByTestId("agenda-cancel"));
    fireEvent.click(screen.getByRole("button", { name: "Voltar" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(banco.mudar).not.toHaveBeenCalled();
  });

  it("Remarcar abre a janela com os dados da reunião, o início no horário de Brasília e a duração", () => {
    render(tela());
    menu("confirmada");
    fireEvent.click(screen.getByRole("menuitem", { name: "Remarcar" }));
    const janela = screen.getByTestId("agenda-dialog");
    expect(within(janela).getByRole("heading", { name: "Remarcar reunião" })).toBeInTheDocument();
    expect(within(janela).getByTestId("agenda-title")).toHaveValue("Demonstração");
    // 15:00 UTC é meio-dia em Brasília, seja qual for o fuso do navegador.
    expect(within(janela).getByTestId("agenda-start")).toHaveValue("2026-11-20T12:00");
    expect(within(janela).getByLabelText("Duração (min)")).toHaveValue(30);
  });

  it("remarcar grava o início lido como hora de Brasília", async () => {
    banco.salvar.mockResolvedValue(BASE[1]);
    render(tela());
    menu("confirmada");
    fireEvent.click(screen.getByRole("menuitem", { name: "Remarcar" }));
    fireEvent.change(screen.getByTestId("agenda-start"), { target: { value: "2026-11-25T14:30" } });
    fireEvent.click(screen.getByTestId("agenda-save"));
    await waitFor(() =>
      expect(banco.salvar).toHaveBeenCalledWith(expect.objectContaining({ starts_at: "2026-11-25T17:30:00.000Z", duration_minutes: 30 })),
    );
  });
});

describe("AgendaPage: o fuso do navegador", () => {
  it("noutro fuso, o início diz que é a hora de Brasília", () => {
    const fuso = vi.spyOn(Date.prototype, "getTimezoneOffset").mockReturnValue(0);
    try {
      render(tela());
      fireEvent.click(screen.getByTestId("agenda-new"));
      expect(screen.getByTestId("agenda-start-fuso")).toHaveTextContent("No horário de Brasília.");
      expect(screen.getByTestId("agenda-start")).toHaveAccessibleDescription("No horário de Brasília.");
    } finally {
      fuso.mockRestore();
    }
  });

  it("em Brasília, sem a dica", () => {
    const fuso = vi.spyOn(Date.prototype, "getTimezoneOffset").mockReturnValue(180);
    try {
      render(tela());
      fireEvent.click(screen.getByTestId("agenda-new"));
      expect(screen.queryByTestId("agenda-start-fuso")).toBeNull();
    } finally {
      fuso.mockRestore();
    }
  });
});

describe("AgendaPage: a linha", () => {
  it("o canto arredondado só vem com o destaque", () => {
    render(tela());
    expect(item("marcada").className).not.toMatch(/rounded/);
  });

  it("no celular, o \"...\" fica no canto de cima da reunião, e a hora deixa espaço para ele", () => {
    render(tela());
    expect(item("marcada")).toHaveClass("relative");
    const lugar = within(item("marcada")).getByTestId("agenda-mais-lugar");
    expect(lugar).toHaveClass("absolute", "right-2", "top-2", "sm:static");
    expect(within(item("marcada")).getByText(/às/)).toHaveClass("pr-10", "sm:pr-0");
  });

  it("o Estado vem primeiro no lado, com largura mínima, para ficar numa coluna só", () => {
    render(tela());
    for (const id of ["marcada", "feita"]) {
      const lado = within(item(id)).getByTestId("agenda-item-lado");
      expect(lado).toHaveClass("sm:min-w-[24rem]");
      expect(lado.firstElementChild).toHaveClass("min-w-[8.5rem]");
    }
  });

  it("com a tela aberta, a reunião que termina troca a ação à vista no minuto seguinte", () => {
    // Este teste também precisa do relógio de 1 minuto: troca o relógio falso só de data.
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    vi.setSystemTime(AGORA);
    // Das 9h50 às 10h20 em Brasília: às 10h ainda não terminou.
    banco.estado.data = [reuniao("agora", "Em curso", "2026-11-19T12:50:00Z")];
    render(tela());
    expect(within(item("agora")).getByRole("button", { name: "Confirmar" })).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(21 * 60_000));
    expect(within(item("agora")).getByRole("button", { name: "Realizada" })).toBeInTheDocument();
    expect(within(item("agora")).queryByRole("button", { name: "Confirmar" })).toBeNull();
  });
});

describe("AgendaPage: ao salvar na janela", () => {
  async function marcar(inicio: string) {
    const r = render(tela());
    const salva = reuniao("nova", "Reunião nova", inicio);
    banco.salvar.mockResolvedValue(salva);
    fireEvent.click(screen.getByTestId("agenda-new"));
    fireEvent.change(screen.getByTestId("agenda-title"), { target: { value: "Reunião nova" } });
    fireEvent.click(screen.getByTestId("agenda-save"));
    await waitFor(() => expect(banco.salvar).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByTestId("agenda-dialog")).toBeNull());
    return { r, salva };
  }

  it("na semana da tela: a reunião acende na lista, sem aviso", async () => {
    const { r, salva } = await marcar("2026-11-21T13:00:00Z");
    banco.estado = { data: [...BASE, salva], dataUpdatedAt: AGORA.getTime() + 1000 };
    act(() => r.rerender(tela()));
    expect(item("nova").className).toContain(CLASSE_DE_DESTAQUE);
    expect(item("marcada").className).not.toContain(CLASSE_DE_DESTAQUE);
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("fora da semana: avisa o dia", async () => {
    const { r } = await marcar("2026-11-26T13:00:00Z");
    banco.estado = { data: [...BASE], dataUpdatedAt: AGORA.getTime() + 1000 };
    act(() => r.rerender(tela()));
    expect(toast.success).toHaveBeenCalledWith("Reunião marcada para quinta-feira, 26 de novembro.");
  });

  it("o botão de salvar segue com a marca da telemetria", () => {
    render(tela());
    fireEvent.click(screen.getByTestId("agenda-new"));
    expect(screen.getByTestId("agenda-save")).toHaveAttribute("data-via-event", "salvar_compromisso");
  });
});
