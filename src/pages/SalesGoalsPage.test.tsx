import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { toast } from "sonner";
import type { MetaComProgresso } from "@/hooks/useSalesGoals";
import { progresso, type Metrica, type Periodo } from "@/lib/metas";
import SalesGoalsPage from "./SalesGoalsPage";

/**
 * A tela de Metas: cabeçalho com a contagem, o período e o responsável, a grade de
 * cartões, os vazios, o erro com "Tentar de novo" e a exclusão com confirmação. Os cartões
 * são os de verdade; dados e a janela da meta, de mentira.
 */

const { estado, janela } = vi.hoisted(() => ({
  estado: {
    data: undefined as MetaComProgresso[] | undefined,
    isLoading: false,
    error: null as Error | null,
    refetch: vi.fn(),
    excluir: vi.fn(),
    periodos: [] as { inicio: string; fim: string }[],
  },
  janela: { props: null as null | { meta: MetaComProgresso | null; periodoDaTela: Periodo; responsavelDaTela: string } },
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/ui/select", () => import("@/test/selectDeTeste"));
vi.mock("@/components/AppShell", () => ({ AppShell: ({ children }: { children: ReactNode }) => <div>{children}</div> }));
vi.mock("@/components/metas/MetaFormDialog", () => ({
  MetaFormDialog: (p: NonNullable<typeof janela.props>) => {
    janela.props = p;
    return <div data-testid="janela" data-meta={p.meta?.id ?? ""} />;
  },
}));
vi.mock("@/hooks/useSalesGoals", () => ({
  ASSIGN_INDIVIDUAL: "individual",
  ASSIGN_TEAM: "team",
  useSalesGoals: (p: { inicio: string; fim: string }) => {
    estado.periodos.push({ inicio: p.inicio, fim: p.fim });
    return { data: estado.data, isLoading: estado.isLoading, error: estado.error, refetch: estado.refetch };
  },
  useDeleteSalesGoal: () => ({ mutateAsync: estado.excluir, isPending: false }),
}));
vi.mock("@/hooks/useOrgMembers", () => {
  const membros = [{ id: "u-ana", full_name: "Ana" }, { id: "u-bia", full_name: "Bia" }];
  return {
    useOrgMembers: () => ({ data: membros }),
    useOrgMemberNames: () => new Map(membros.map((m) => [m.id, m.full_name])),
  };
});
vi.mock("@/hooks/usePipelines", () => ({ usePipelines: () => ({ data: [] }) }));

function meta(id: string, extra: Record<string, unknown> = {}): MetaComProgresso {
  const goal_type = (extra.goal_type ?? "revenue") as Metrica;
  const alvo = Number(extra.target_value ?? 50000);
  const realizado = (extra.realizado === undefined ? 30000 : extra.realizado) as number | null;
  return {
    id, org_id: "org-1", name: null, goal_type, assign_type: "team", user_id: null, target_value: alvo,
    period_kind: "mes", period_start: "2026-11-01", period_end: "2026-11-30", filters: {}, filtros: {},
    ...extra, realizado, progresso: progresso(goal_type, alvo, realizado),
  } as unknown as MetaComProgresso;
}

const RECEITA = meta("m1");
const DA_ANA = meta("m2", { name: "Ligações da Ana", goal_type: "activities", target_value: 10, realizado: 12, assign_type: "individual", user_id: "u-ana" });
const TAXA = meta("m3", { goal_type: "conversion_rate", target_value: 40, realizado: 20 });

beforeEach(() => {
  // Só o relógio: 25 de novembro de 2026, meio-dia em Brasília.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-25T15:00:00Z"));
  estado.data = [RECEITA, DA_ANA, TAXA];
  estado.isLoading = false;
  estado.error = null;
  estado.refetch.mockReset();
  estado.excluir.mockReset().mockResolvedValue(undefined);
  estado.periodos = [];
  janela.props = null;
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
});

afterEach(() => {
  vi.useRealTimers();
});

const titulos = () => screen.queryAllByTestId("sales-goal-card").map((c) => within(c).getByRole("heading", { level: 2 }).textContent);
const responsavel = () => screen.getByLabelText("Filtrar por responsável") as HTMLSelectElement;

describe("SalesGoalsPage: cabeçalho e lista", () => {
  it("título, a contagem das metas com as batidas e a grade de cartões", () => {
    render(<SalesGoalsPage />);
    expect(screen.getByRole("heading", { level: 1, name: "Metas" })).toBeInTheDocument();
    expect(screen.getByText("3 metas · 1 batida")).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Metas" })).toBeInTheDocument();
    expect(titulos()).toEqual(["Receita ganha", "Ligações da Ana", "Taxa de ganho"]);
  });

  it("começa no mês de hoje (Brasília) e as setas trocam o período lido", () => {
    render(<SalesGoalsPage />);
    expect(screen.getByTestId("metas-periodo-rotulo")).toHaveTextContent("novembro de 2026");
    expect(estado.periodos.at(-1)).toEqual({ inicio: "2026-11-01", fim: "2026-11-30" });
    fireEvent.click(screen.getByRole("button", { name: "Próximo período" }));
    expect(estado.periodos.at(-1)).toEqual({ inicio: "2026-12-01", fim: "2026-12-31" });
  });

  it("01:00 de 1º de dezembro em UTC ainda é 30 de novembro em Brasília: o mês e o último dia", () => {
    vi.setSystemTime(new Date("2026-12-01T01:00:00Z"));
    render(<SalesGoalsPage />);
    expect(screen.getByTestId("metas-periodo-rotulo")).toHaveTextContent("novembro de 2026");
    expect(estado.periodos.at(-1)).toEqual({ inicio: "2026-11-01", fim: "2026-11-30" });
    const ritmo = within(screen.getAllByTestId("sales-goal-card")[0]).getByTestId("meta-ritmo");
    expect(ritmo.textContent?.replace(/\u00a0/g, " ")).toContain("Último dia: faltam R$ 20.000,00");
  });

  it("a frase e o selo do ritmo aparecem no cartão", () => {
    render(<SalesGoalsPage />);
    const ritmo = within(screen.getAllByTestId("sales-goal-card")[0]).getByTestId("meta-ritmo");
    expect(ritmo.textContent?.replace(/\u00a0/g, " ")).toContain("Faltam R$ 20.000,00 em 6 dias");
    expect(within(ritmo).getByText("Atrás do ritmo")).toBeInTheDocument();
  });

  it("'Nova meta' abre a janela com o período e o responsável da tela", () => {
    render(<SalesGoalsPage />);
    fireEvent.change(responsavel(), { target: { value: "u-ana" } });
    fireEvent.click(screen.getByTestId("meta-nova"));
    expect(screen.getByTestId("meta-nova")).toHaveTextContent("Nova meta");
    expect(screen.getByTestId("janela")).toHaveAttribute("data-meta", "");
    expect(janela.props!.periodoDaTela).toEqual({ tipo: "mes", inicio: "2026-11-01", fim: "2026-11-30" });
    expect(janela.props!.responsavelDaTela).toBe("u-ana");
  });

  it("Editar no '...' abre a janela com a meta", async () => {
    render(<SalesGoalsPage />);
    fireEvent.keyDown(screen.getByRole("button", { name: "Ações da meta Taxa de ganho" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Editar" }));
    expect(screen.getByTestId("janela")).toHaveAttribute("data-meta", "m3");
  });
});

describe("SalesGoalsPage: filtro de responsável", () => {
  it("as opções e o filtro: uma pessoa e as metas do time", () => {
    render(<SalesGoalsPage />);
    expect(responsavel()).toHaveAttribute("data-testid", "metas-responsavel");
    expect([...responsavel().options].map((o) => o.textContent)).toEqual(["Todos os responsáveis", "Metas do time", "Ana", "Bia"]);

    fireEvent.change(responsavel(), { target: { value: "u-ana" } });
    expect(titulos()).toEqual(["Ligações da Ana"]);
    expect(screen.getByText("1 meta · 1 batida")).toBeInTheDocument();

    fireEvent.change(responsavel(), { target: { value: "team" } });
    expect(titulos()).toEqual(["Receita ganha", "Taxa de ganho"]);
    expect(screen.getByText("2 metas")).toBeInTheDocument();
  });
});

describe("SalesGoalsPage: vazios, carregando e erro", () => {
  it("sem metas no período: o vazio com 'Criar meta', sem contagem", () => {
    estado.data = [];
    render(<SalesGoalsPage />);
    expect(screen.getByRole("heading", { level: 2, name: "Nenhuma meta neste período" })).toBeInTheDocument();
    expect(screen.getByText("Crie metas de receita, negócios, leads ou atividades, para uma pessoa ou para o time.")).toBeInTheDocument();
    expect(screen.queryByText(/\d+ metas?/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Criar meta" }));
    expect(screen.getByTestId("janela")).toHaveAttribute("data-meta", "");
  });

  it("o responsável esconde as metas do período: o vazio filtrado volta para todos", () => {
    render(<SalesGoalsPage />);
    fireEvent.change(responsavel(), { target: { value: "u-bia" } });
    expect(screen.getByRole("heading", { level: 2, name: "Nenhuma meta deste responsável no período." })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Criar meta" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Ver todos os responsáveis" }));
    expect(responsavel()).toHaveValue("__todos__");
    expect(titulos()).toHaveLength(3);
  });

  it("carregando: o osso no lugar dos cartões", () => {
    estado.data = undefined;
    estado.isLoading = true;
    render(<SalesGoalsPage />);
    expect(screen.getByRole("status", { name: "Carregando as metas" })).toBeInTheDocument();
    expect(screen.queryByTestId("sales-goal-card")).toBeNull();
  });

  it("erro ao carregar: o aviso com 'Tentar de novo', que relê", () => {
    estado.data = undefined;
    estado.error = new Error("Sem conexão.");
    render(<SalesGoalsPage />);
    const erro = screen.getByTestId("error-state");
    expect(within(erro).getByText("Não foi possível carregar as metas")).toBeInTheDocument();
    fireEvent.click(within(erro).getByRole("button", { name: "Tentar de novo" }));
    expect(estado.refetch).toHaveBeenCalledTimes(1);
  });
});

describe("SalesGoalsPage: excluir", () => {
  async function pedirExclusao(titulo: string) {
    fireEvent.keyDown(screen.getByRole("button", { name: `Ações da meta ${titulo}` }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Excluir" }));
    return screen.findByTestId("meta-excluir-confirmar");
  }

  it("pede confirmação, exclui e não mostra aviso de sucesso", async () => {
    render(<SalesGoalsPage />);
    const confirmacao = await pedirExclusao("Receita ganha");
    expect(within(confirmacao).getByText('Excluir a meta "Receita ganha"?')).toBeInTheDocument();
    expect(within(confirmacao).getByText(/A meta sai da lista\. Os negócios, contatos e atividades usados na conta continuam como estão\./)).toBeInTheDocument();
    expect(estado.excluir).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.click(screen.getByTestId("meta-excluir-confirmar-sim"));
    });
    expect(estado.excluir).toHaveBeenCalledWith("m1");
    await waitFor(() => expect(screen.queryByTestId("meta-excluir-confirmar")).toBeNull());
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("erro ao excluir: avisa e a confirmação fica aberta", async () => {
    estado.excluir.mockRejectedValue(new Error("Sem permissão."));
    render(<SalesGoalsPage />);
    await pedirExclusao("Ligações da Ana");
    await act(async () => {
      fireEvent.click(screen.getByTestId("meta-excluir-confirmar-sim"));
    });
    expect(toast.error).toHaveBeenCalledWith("Sem permissão.");
    expect(screen.getByTestId("meta-excluir-confirmar")).toBeInTheDocument();
  });
});
