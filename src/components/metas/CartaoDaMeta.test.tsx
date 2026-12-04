import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { MetaComProgresso } from "@/hooks/useSalesGoals";
import { progresso, type Metrica } from "@/lib/metas";
import { CartaoDaMeta } from "./CartaoDaMeta";

/** O cartão da meta: topo, filtros, barra, valores, "Meta batida", ritmo e o "...". */

const HOJE = "2026-11-25"; // 6 dias até o fim de novembro, contando hoje

function meta(extra: Partial<MetaComProgresso> & { realizado?: number | null } = {}): MetaComProgresso {
  const goal_type = (extra.goal_type ?? "revenue") as Metrica;
  const alvo = Number(extra.target_value ?? 50000);
  const realizado = extra.realizado === undefined ? 30000 : extra.realizado;
  return {
    id: "m1",
    org_id: "org-1",
    name: null,
    goal_type,
    assign_type: "team",
    user_id: null,
    target_value: alvo,
    period_kind: "mes",
    period_start: "2026-11-01",
    period_end: "2026-11-30",
    filters: {},
    filtros: {},
    ...extra,
    realizado,
    progresso: progresso(goal_type, alvo, realizado),
  } as unknown as MetaComProgresso;
}

function abrir(
  m: MetaComProgresso,
  extra: { aoEditar?: () => void; aoExcluir?: () => void; responsavel?: string; funisCarregados?: boolean } = {},
) {
  return render(
    <ul>
      <CartaoDaMeta
        meta={m}
        responsavel={extra.responsavel ?? "Time inteiro"}
        nomeDoFunil={(id) => (id === "f1" ? "Vendas" : undefined)}
        funisCarregados={extra.funisCarregados ?? true}
        hoje={HOJE}
        aoEditar={extra.aoEditar ?? vi.fn()}
        aoExcluir={extra.aoExcluir ?? vi.fn()}
      />
    </ul>,
  );
}

const sp = (t: string | null | undefined) => (t ?? "").replace(/\u00a0/g, " ");

describe("CartaoDaMeta: topo e filtros", () => {
  it("é um item de lista com o título em h2, o responsável e o período por extenso", () => {
    abrir(meta());
    const cartao = screen.getByTestId("sales-goal-card");
    expect(cartao.tagName).toBe("LI");
    expect(screen.getByRole("heading", { level: 2, name: "Receita ganha" })).toBeInTheDocument();
    expect(cartao).toHaveAccessibleName("Receita ganha");
    expect(screen.getByText("Time inteiro · novembro de 2026")).toBeInTheDocument();
  });

  it("com nome, a métrica vira selo; e os filtros de funil, origem, valor e tipos de atividade", () => {
    abrir(meta({
      name: "Fechar o ano",
      goal_type: "min_deal_value",
      target_value: 5,
      realizado: 2,
      filtros: { pipeline_id: "f1", origem: "Site", valor_minimo: 10000, tipos_atividade: ["call", "meeting"] },
    }));
    expect(screen.getByRole("heading", { level: 2, name: "Fechar o ano" })).toBeInTheDocument();
    const selos = within(screen.getByRole("list", { name: "Filtros da meta" })).getAllByRole("listitem").map((l) => sp(l.textContent));
    expect(selos).toEqual([
      "Negócios ganhos acima de um valor",
      "Funil Vendas",
      "Origem Site",
      "Acima de R$ 10.000,00",
      "Ligações",
      "Reuniões",
    ]);
  });

  it("o nome igual à métrica (sem espaços nas pontas e sem olhar maiúscula) não repete o título no selo", () => {
    abrir(meta({ name: "  RECEITA ganha ", filtros: { origem: "Site" } }));
    expect(screen.getByRole("heading", { level: 2, name: "RECEITA ganha" })).toBeInTheDocument();
    const selos = within(screen.getByRole("list", { name: "Filtros da meta" })).getAllByRole("listitem").map((l) => sp(l.textContent));
    expect(selos).toEqual(["Origem Site"]);
  });

  it("só o nome igual à métrica: nenhum selo", () => {
    abrir(meta({ name: "Receita ganha" }));
    expect(screen.queryByRole("list", { name: "Filtros da meta" })).toBeNull();
  });

  it("funil que não existe mais: 'Funil removido' só depois de os funis chegarem", () => {
    const { unmount } = abrir(meta({ filtros: { pipeline_id: "f-velho" } }), { funisCarregados: false });
    const selos = () => within(screen.getByRole("list", { name: "Filtros da meta" })).getAllByRole("listitem").map((l) => sp(l.textContent));
    expect(selos()).toEqual(["Funil"]);
    unmount();

    abrir(meta({ filtros: { pipeline_id: "f-velho" } }));
    expect(selos()).toEqual(["Funil removido"]);
  });

  it("a linha do responsável e do período leva a máscara da telemetria (nome de pessoa)", () => {
    abrir(meta({ assign_type: "individual", user_id: "u-ju" }), { responsavel: "Juliana Costa" });
    const linha = screen.getByText("Juliana Costa · novembro de 2026");
    expect(linha.closest("[data-via-mask]")).not.toBeNull();
  });

  it("sem filtros e sem nome, não há lista de selos", () => {
    abrir(meta());
    expect(screen.queryByRole("list", { name: "Filtros da meta" })).toBeNull();
  });
});

describe("CartaoDaMeta: barra e valores", () => {
  it("a barra tem o nome da meta e o percentual", () => {
    abrir(meta());
    const barra = screen.getByRole("progressbar", { name: "Progresso da meta Receita ganha" });
    expect(barra).toHaveAttribute("aria-valuenow", "60");
  });

  it("feito de alvo, com o percentual à direita", () => {
    abrir(meta());
    expect(sp(screen.getByTestId("meta-valores").textContent)).toBe("R$ 30.000,00 de R$ 50.000,00");
    expect(screen.getByText("60%")).toBeInTheDocument();
  });

  it("sem dados: a frase diz e não há percentual", () => {
    abrir(meta({ goal_type: "conversion_rate", target_value: 40, realizado: null }));
    expect(screen.getByTestId("meta-valores")).toHaveTextContent("Sem dados no período · meta 40%");
    expect(screen.queryByText(/^\d+%$/)).toBeNull();
  });

  it("menor é melhor: atual e máximo", () => {
    abrir(meta({ goal_type: "avg_response_time", target_value: 2, realizado: 3 }));
    expect(screen.getByTestId("meta-valores")).toHaveTextContent("Atual 3h · máximo 2h");
  });

  it("meta batida: o selo no lugar do percentual, e sem ritmo", () => {
    abrir(meta({ realizado: 60000 }));
    expect(screen.getByText("Meta batida")).toBeInTheDocument();
    expect(screen.queryByText("100%")).toBeNull();
    expect(screen.queryByTestId("meta-ritmo")).toBeNull();
  });
});

describe("CartaoDaMeta: ritmo", () => {
  it("andando atrás do ritmo: quanto falta, em quantos dias, e o selo areia", () => {
    abrir(meta());
    const ritmo = screen.getByTestId("meta-ritmo");
    expect(sp(ritmo.textContent)).toContain("Faltam R$ 20.000,00 em 6 dias");
    expect(within(ritmo).getByText("Atrás do ritmo")).toHaveAttribute("data-tom", "areia");
  });

  it("andando no ritmo: o selo menta", () => {
    abrir(meta({ realizado: 45000 }));
    expect(within(screen.getByTestId("meta-ritmo")).getByText("No ritmo")).toHaveAttribute("data-tom", "menta");
  });

  it("meta futura: a data de início, sem selo", () => {
    abrir(meta({ period_start: "2026-12-01", period_end: "2026-12-31", realizado: 0 }));
    const ritmo = screen.getByTestId("meta-ritmo");
    expect(ritmo).toHaveTextContent("Começa em 1 de dez.");
    expect(within(ritmo).queryByText(/ritmo/)).toBeNull();
  });

  it("taxa não tem ritmo", () => {
    abrir(meta({ goal_type: "conversion_rate", target_value: 40, realizado: 10 }));
    expect(screen.queryByTestId("meta-ritmo")).toBeNull();
  });
});

describe("CartaoDaMeta: o '...'", () => {
  it("Editar e Excluir chamam quem montou o cartão", async () => {
    const aoEditar = vi.fn();
    const aoExcluir = vi.fn();
    abrir(meta(), { aoEditar, aoExcluir });
    const menu = screen.getByRole("button", { name: "Ações da meta Receita ganha" });
    expect(menu).toHaveAttribute("data-testid", "meta-acoes");

    fireEvent.keyDown(menu, { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Editar" }));
    expect(aoEditar).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(menu, { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Excluir" }));
    expect(aoExcluir).toHaveBeenCalledTimes(1);
  });
});
