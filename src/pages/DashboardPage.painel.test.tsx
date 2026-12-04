import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { montarPainel, type LinhasDoPainel, type ReportData } from "@/lib/painel";
import DashboardPage from "./DashboardPage";

// O painel com dados: o quadro da evolução no topo e os cartões embaixo.

const relatorio = {
  data: undefined as ReportData | undefined,
  error: null as Error | null,
  isPlaceholderData: false,
};
const filtrosVistos: unknown[] = [];
const filtrosDoNps: unknown[] = [];

vi.mock("@/components/AppShell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ profile: { full_name: "Ana" }, role: "admin" }) }));
vi.mock("@/hooks/useOrgMembers", () => ({ useOrgMembers: () => ({ data: [] }), useOrgMemberNames: () => new Map() }));
vi.mock("@/hooks/useActiveChannels", () => ({ useActiveChannels: () => ({ channels: [] }) }));
vi.mock("@/hooks/useSlaReport", () => ({
  useSlaReport: (f: unknown) => {
    filtrosVistos.push(f);
    return { data: undefined };
  },
}));
const previsaoDaIA = { data: undefined as { weighted: number; covered: number; open: number } | undefined };
vi.mock("@/hooks/useDealPrediction", () => ({ useAiForecast: () => previsaoDaIA }));
const baixar = vi.fn();
vi.mock("@/lib/csv", async (orig) => ({ ...(await orig<typeof import("@/lib/csv")>()), downloadCsv: (...a: unknown[]) => baixar(...a) }));
vi.mock("@/hooks/useNps", () => ({
  useNpsReport: (f: unknown) => {
    filtrosDoNps.push(f);
    return { data: undefined };
  },
}));
// O Select do Radix não abre no jsdom: um <select> nativo com o mesmo aria-label.
vi.mock("@/components/ui/select", () => import("@/test/selectDeTeste"));
vi.mock("@/hooks/useReports", () => ({ useReports: () => relatorio }));
vi.mock("@/hooks/useImportacao", () => ({ useImports: () => ({ data: [], isLoading: false, error: null }) }));
vi.mock("@/hooks/useImportacaoEmSegundoPlano", () => ({ useImportacaoEmSegundoPlano: () => ({ estado: { fase: "parada" } }) }));

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

const AGORA = new Date("2026-11-11T15:00:00Z");
const em = (dia: string) => `${dia}T15:00:00Z`;

function dados(): ReportData {
  const etapa = (name: string, order: number) => ({ name, color: "#0A1F3B", order });
  const negocio = (dia: string, stage: ReturnType<typeof etapa>, status = "open", value = 1000) => ({
    value, probability: 50, status, owner_id: null, contact_id: "c1", created_at: em(dia), closed_at: null, stage,
  });
  const linhas: LinhasDoPainel = {
    contatos: [
      { id: "c1", source: "whatsapp", created_at: em("2026-11-10") },
      { id: "c2", source: "site", created_at: em("2026-11-09") },
      { id: "c3", source: null, created_at: em("2026-11-08") },
    ],
    negocios: [
      negocio("2026-11-10", etapa("Proposta", 2)),
      negocio("2026-11-10", etapa("Novo", 0)),
      negocio("2026-11-09", etapa("Novo", 0), "lost"),
    ],
    ganhos: [{ value: 2500, closed_at: em("2026-11-10") }],
    conversas: [
      { status: "ai_active", channel: "whatsapp", contact_id: "c1", created_at: em("2026-11-10") },
      { status: "closed", channel: "whatsapp", contact_id: "c2", created_at: em("2026-11-09") },
    ],
  };
  return montarPainel(linhas, 30, AGORA);
}

function renderizar() {
  return render(
    <MemoryRouter>
      <DashboardPage />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  previsaoDaIA.data = undefined;
  baixar.mockClear();
  relatorio.data = dados();
  relatorio.error = null;
  relatorio.isPlaceholderData = false;
  filtrosVistos.length = 0;
  filtrosDoNps.length = 0;
});

afterEach(() => {
  vi.useRealTimers();
});

type Janela = { from: string; to: string; dias: number | null };
const ultimo = (lista: unknown[]) => lista[lista.length - 1] as Janela;

describe("DashboardPage: o painel com dados", () => {
  it("o quadro da evolução vem no topo, com os quatro indicadores", () => {
    renderizar();
    const quadro = screen.getByTestId("quadro-evolucao");
    expect(within(quadro).getAllByRole("tab")).toHaveLength(4);
    expect(within(quadro).getByTestId("indicador-leads")).toHaveTextContent("3");
    expect(within(quadro).getByTestId("indicador-receita")).toHaveTextContent("1 negócio ganho");
  });

  it("negócios abertos e a previsão pelo funil ficam no cartão das etapas; as etapas na ordem do funil", () => {
    renderizar();
    const lista = screen.getByRole("list", { name: "Negócios por etapa" });
    const cartao = lista.closest("section") as HTMLElement;
    expect(within(cartao).getByRole("heading", { name: "Negócios por etapa" })).toBeInTheDocument();
    expect(within(cartao).getByText("Negócios abertos").nextSibling).toHaveTextContent("2");
    // Como a previsão é contada fica na dica do (i), não num parágrafo do cartão.
    expect(within(cartao).getByText("Previsão pelo funil")).toBeInTheDocument();
    expect(within(cartao).getByRole("button", { name: "Como é contado: Previsão pelo funil" })).toBeInTheDocument();
    // O (i) fica fora do título: o nome do h2 é só o título.
    expect(within(cartao).getByRole("heading", { level: 2 })).toHaveAccessibleName("Negócios por etapa");
    const itens = within(lista).getAllByRole("listitem");
    // O Intl põe espaço sem quebra depois do "R$".
    expect(itens.map((i) => i.querySelector(".sr-only")?.textContent?.replace(/\u00a0/g, " "))).toEqual([
      "Novo: 2 negócios, R$ 2.000, 66,7% do total",
      "Proposta: 1 negócio, R$ 1.000, 33,3% do total",
    ]);
  });

  it("o atendimento não repete o total de conversas (ele está no topo)", () => {
    renderizar();
    const atendimento = screen.getByTestId("painel-atendimento");
    expect(within(atendimento).queryByText("Conversas")).not.toBeInTheDocument();
    expect(within(atendimento).getByText("Em aberto")).toBeInTheDocument();
    expect(within(atendimento).getByText("Encerradas")).toBeInTheDocument();
  });

  it("leads por origem: canal com o nome certo e Sem origem", () => {
    renderizar();
    const lista = screen.getByRole("list", { name: "Leads por origem" });
    const nomes = within(lista).getAllByRole("listitem").map((i) => i.querySelector(".sr-only")?.textContent?.split(":")[0]);
    expect(nomes).toEqual(["Sem origem", "Site", "WhatsApp"]);
  });

  it("trocando o filtro, o quadro anterior fica mais claro e avisa que está atualizando", () => {
    relatorio.isPlaceholderData = true;
    renderizar();
    const conteudo = screen.getByTestId("painel-conteudo");
    expect(conteudo).toHaveAttribute("aria-busy", "true");
    expect(conteudo.style.opacity).toBe("0.55");
    expect(screen.getByRole("status")).toHaveTextContent("Atualizando…");
  });

  it("erro sem dado: só o aviso, sem esqueleto", () => {
    relatorio.data = undefined;
    relatorio.error = new Error("falhou");
    renderizar();
    expect(screen.getByText("Não foi possível carregar o painel")).toBeInTheDocument();
    expect(screen.queryByTestId("painel-carregando")).not.toBeInTheDocument();
  });

  it("carregando pela primeira vez: o esqueleto do quadro", () => {
    relatorio.data = undefined;
    renderizar();
    expect(screen.getByTestId("painel-carregando")).toBeInTheDocument();
  });

  it("o período fica à vista: cinco opções, Tudo escolhido, e só a escolhida entra no Tab", () => {
    renderizar();
    const periodo = screen.getByRole("radiogroup", { name: "Período" });
    const opcoes = within(periodo).getAllByRole("radio");
    expect(opcoes.map((o) => o.textContent)).toEqual(["Tudo", "7 dias", "30 dias", "90 dias", "12 meses"]);
    expect(within(periodo).getByRole("radio", { name: "Tudo" })).toHaveAttribute("aria-checked", "true");
    expect(opcoes.filter((o) => o.tabIndex === 0)).toHaveLength(1);
    fireEvent.click(within(periodo).getByRole("radio", { name: "90 dias" }));
    expect(within(periodo).getByRole("radio", { name: "90 dias" })).toHaveAttribute("aria-checked", "true");
    expect(ultimo(filtrosVistos).dias).toBe(90);
  });

  it("SLA e NPS recebem a mesma janela do painel: o dia inteiro de Brasília", () => {
    renderizar();
    const filtro = filtrosVistos[0] as { from: string; to: string; dias: number | null };
    expect(filtro.dias).toBeNull();
    expect(filtro.from).toBe("1970-01-01T00:00:00.000Z");
    // Fim do dia de hoje em Brasília: 23:59:59.999 de -03:00.
    expect(filtro.to).toMatch(/T02:59:59\.999Z$/);
    expect(filtrosDoNps[0]).toBe(filtrosVistos[0]);
  });

  it("com 7 dias, SLA e NPS contam de 00:00 de 05/11 ao fim de 11/11 em Brasília", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(AGORA);
    renderizar();
    fireEvent.click(screen.getByRole("radio", { name: "7 dias" }));
    for (const filtro of [ultimo(filtrosVistos), ultimo(filtrosDoNps)]) {
      expect(filtro.dias).toBe(7);
      expect(filtro.from).toBe("2026-11-05T03:00:00.000Z");
      expect(filtro.to).toBe("2026-11-12T02:59:59.999Z");
    }
  });

  it("virou o dia com a tela aberta: SLA e NPS passam para a janela de hoje", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(AGORA);
    const { rerender } = renderizar();
    fireEvent.click(screen.getByRole("radio", { name: "7 dias" }));
    expect(ultimo(filtrosVistos).to).toBe("2026-11-12T02:59:59.999Z");
    // 12/11, 01:00 em Brasília.
    vi.setSystemTime(new Date("2026-11-12T04:00:00Z"));
    rerender(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );
    for (const filtro of [ultimo(filtrosVistos), ultimo(filtrosDoNps)]) {
      expect(filtro.from).toBe("2026-11-06T03:00:00.000Z");
      expect(filtro.to).toBe("2026-11-13T02:59:59.999Z");
    }
  });

  it("placeholder zerado de outro filtro em Tudo: o quadro esmaecido, não o painel vazio", () => {
    // Voltando de "7 dias" (zerado) para "Tudo" sem cache: o dado é o de 7 dias.
    relatorio.data = montarPainel({ negocios: [], ganhos: [], contatos: [], conversas: [] }, 7, AGORA);
    relatorio.isPlaceholderData = true;
    renderizar();
    expect(screen.getByTestId("painel-conteudo")).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByText("Ainda não há dados por aqui")).not.toBeInTheDocument();
    expect(screen.getByTestId("painel-filtros")).toBeInTheDocument();
  });

  it("erro com dado: o aviso aparece e o quadro continua", () => {
    relatorio.error = new Error("falhou");
    renderizar();
    expect(screen.getByText("Não foi possível carregar o painel")).toBeInTheDocument();
    expect(screen.getByTestId("quadro-evolucao")).toBeInTheDocument();
  });

  it("com período escolhido, os abertos dizem que são dos negócios criados no período", () => {
    renderizar();
    const cartao = screen.getByRole("list", { name: "Negócios por etapa" }).closest("section") as HTMLElement;
    expect(within(cartao).getByText("Dos negócios criados no período.")).toBeInTheDocument();
  });

  it("em Tudo, sem a linha do recorte", () => {
    relatorio.data = montarPainel(
      { ...{ negocios: [], ganhos: [], conversas: [] }, contatos: [{ id: "c1", source: "site", created_at: em("2026-11-10") }] },
      null,
      AGORA,
    );
    relatorio.data.deals.byStage = [{ stage: "Novo", color: "#0A1F3B", count: 1, value: 100, pct: 100 }];
    renderizar();
    expect(screen.getByText("Negócios abertos")).toBeInTheDocument();
    expect(screen.queryByText("Dos negócios criados no período.")).not.toBeInTheDocument();
  });

  it("a taxa do melhor canal fica na cor do texto, com peso 600 (sem verde)", () => {
    const data = dados();
    data.conversion = {
      byChannel: [
        { channel: "whatsapp", conversations: 10, deals: 3, rate: 30 },
        { channel: "instagram", conversations: 5, deals: 0, rate: 0 },
      ],
      bestChannel: "whatsapp",
    };
    relatorio.data = data;
    renderizar();
    const melhor = screen.getByText("30%");
    expect(melhor).toHaveClass("font-semibold");
    // O jsdom descarta var() em style.color: a cor não dá para conferir aqui, o peso sim.
    expect(melhor).not.toHaveClass("font-medium");
    expect(screen.getByText("0%")).not.toHaveClass("font-semibold");
  });

  it("com previsão da IA, o cartão mostra o terceiro número e explica a conta, com a concordância certa", async () => {
    previsaoDaIA.data = { weighted: 4321, covered: 1, open: 3 };
    renderizar();
    const ia = screen.getByTestId("ai-forecast");
    expect(ia).toHaveTextContent("Previsão da IA");
    expect(ia.parentElement).toHaveAttribute("data-tres");
    fireEvent.click(within(ia).getByRole("button", { name: "Como é contado: Previsão da IA" }));
    expect(await screen.findByText(/1 de 3 negócios abertos já tem previsão\./)).toBeInTheDocument();
  });

  it("os filtros de responsável e canal começam em Toda a equipe e Todos os canais", () => {
    renderizar();
    expect(screen.getByLabelText("Filtrar por responsável")).toHaveValue("__all__");
    expect(within(screen.getByLabelText("Filtrar por responsável")).getByRole("option", { name: "Toda a equipe" })).toBeInTheDocument();
  });

  it("Exportar: a planilha baixa os negócios por etapa; com o dado do filtro anterior na tela, fica desligada", async () => {
    const { unmount } = renderizar();
    fireEvent.keyDown(screen.getByRole("button", { name: "Exportar" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Negócios por etapa (CSV)" }));
    expect(baixar).toHaveBeenCalledTimes(1);
    expect(baixar.mock.calls[0][0]).toBe("relatorio-deals-por-etapa.csv");
    unmount();
    relatorio.isPlaceholderData = true;
    renderizar();
    fireEvent.keyDown(screen.getByRole("button", { name: "Exportar" }), { key: "Enter" });
    expect(await screen.findByRole("menuitem", { name: "Negócios por etapa (CSV)" })).toHaveAttribute("data-disabled");
  });

  it("Imprimir espera o menu fechar antes de abrir a impressão", async () => {
    const imprimir = vi.spyOn(window, "print").mockImplementation(() => {});
    try {
      renderizar();
      fireEvent.keyDown(screen.getByRole("button", { name: "Exportar" }), { key: "Enter" });
      fireEvent.click(await screen.findByRole("menuitem", { name: "Imprimir ou salvar em PDF" }));
      expect(imprimir).not.toHaveBeenCalled();
      await waitFor(() => expect(imprimir).toHaveBeenCalledTimes(1));
    } finally {
      imprimir.mockRestore();
    }
  });

  it("os filtros e o Exportar não vão para a impressão", () => {
    renderizar();
    expect(screen.getByTestId("painel-filtros")).toHaveAttribute("data-sem-impressao");
    expect(screen.getByRole("button", { name: "Exportar" })).toHaveAttribute("data-sem-impressao");
  });
});

