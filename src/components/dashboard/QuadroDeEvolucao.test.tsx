import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";
import { montarPainel, type LinhasDoPainel } from "@/lib/painel";
import { QuadroDeEvolucao } from "./QuadroDeEvolucao";
import { valoresDaTendencia } from "./pontas";

// Quarta, 11/11/2026, meio-dia em Brasília.
const AGORA = new Date("2026-11-11T15:00:00Z");
const em = (dia: string) => `${dia}T15:00:00Z`;

function linhas(): LinhasDoPainel {
  const contatos = [
    // janela de 7 dias: 05 a 11/11 (3 contatos); anterior: 29/10 a 04/11 (2)
    ...["2026-11-05", "2026-11-10", "2026-11-11"].map((d, i) => ({ id: `c${i}`, source: "site", created_at: em(d) })),
    ...["2026-10-30", "2026-11-02"].map((d, i) => ({ id: `a${i}`, source: "site", created_at: em(d) })),
  ];
  return {
    contatos,
    negocios: [
      { value: 100, probability: 50, status: "open", owner_id: null, contact_id: null, created_at: em("2026-11-10"), closed_at: null, stage: null },
    ],
    ganhos: [{ value: 1500, closed_at: em("2026-11-09") }],
    conversas: [],
  };
}

const textoDe = (el: HTMLElement) => el.textContent?.replace(/\s+/g, " ").trim();

// O jsdom não tem ResizeObserver, que o gráfico usa para medir a largura.
beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

describe("QuadroDeEvolucao", () => {
  it("os quatro indicadores são abas; leads começa escolhido", () => {
    render(<QuadroDeEvolucao data={montarPainel(linhas(), 7, AGORA)} />);
    const abas = screen.getAllByRole("tab");
    expect(abas.map((a) => a.querySelector("span")?.textContent)).toEqual([
      "Leads novos", "Negócios criados", "Receita ganha", "Conversas",
    ]);
    expect(abas[0]).toHaveAttribute("aria-selected", "true");
    expect(abas[0]).toHaveAttribute("tabindex", "0");
    expect(abas[1]).toHaveAttribute("tabindex", "-1");
    const painel = screen.getByRole("tabpanel");
    expect(abas[0]).toHaveAttribute("aria-controls", painel.id);
    expect(painel).toHaveAttribute("aria-labelledby", abas[0].id);
    expect(within(painel).getByRole("heading", { name: "Evolução dos leads novos" })).toBeInTheDocument();
  });

  it("variação contra o período anterior, com a direção escrita para leitor de tela", () => {
    render(<QuadroDeEvolucao data={montarPainel(linhas(), 7, AGORA)} />);
    // 3 contra 2: subiu 50%.
    expect(textoDe(screen.getByTestId("indicador-leads"))).toContain("subiu 50% vs. 7 dias anteriores");
    // Receita: nada na semana anterior, então não há %.
    const receita = screen.getByTestId("indicador-receita");
    expect(textoDe(receita)).toContain("R$ 1.500");
    expect(textoDe(receita)).toContain("1 negócio ganho");
    expect(textoDe(receita)).toContain("Nada nos 7 dias anteriores");
    expect(textoDe(receita)).not.toContain("%");
  });

  it("em todo o período não há variação", () => {
    render(<QuadroDeEvolucao data={montarPainel(linhas(), null, AGORA)} />);
    expect(textoDe(screen.getByTestId("indicador-leads"))).not.toMatch(/vs\.|Nada nos/);
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Por dia, desde 30 de out.");
  });

  it("clicar e usar as setas troca a métrica do gráfico", () => {
    render(<QuadroDeEvolucao data={montarPainel(linhas(), 7, AGORA)} />);
    fireEvent.click(screen.getByTestId("indicador-receita"));
    expect(screen.getByTestId("indicador-receita")).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("heading", { name: "Evolução da receita ganha" })).toBeInTheDocument();

    fireEvent.keyDown(screen.getByTestId("indicador-receita"), { key: "ArrowRight" });
    expect(screen.getByTestId("indicador-conversas")).toHaveAttribute("aria-selected", "true");
    expect(screen.getByTestId("indicador-conversas")).toHaveFocus();
    fireEvent.keyDown(screen.getByTestId("indicador-conversas"), { key: "ArrowRight" });
    expect(screen.getByTestId("indicador-leads")).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(screen.getByTestId("indicador-leads"), { key: "End" });
    expect(screen.getByTestId("indicador-conversas")).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(screen.getByTestId("indicador-conversas"), { key: "Home" });
    expect(screen.getByTestId("indicador-leads")).toHaveAttribute("aria-selected", "true");
  });

  it("todas as setas trocam de aba, e o tabIndex vai junto (0 na nova, -1 na anterior)", () => {
    render(<QuadroDeEvolucao data={montarPainel(linhas(), 7, AGORA)} />);
    const passos: [string, string, string][] = [
      ["leads", "ArrowLeft", "conversas"],
      ["conversas", "ArrowUp", "receita"],
      ["receita", "ArrowDown", "conversas"],
      ["conversas", "ArrowRight", "leads"],
    ];
    for (const [de, tecla, para] of passos) {
      fireEvent.keyDown(screen.getByTestId(`indicador-${de}`), { key: tecla });
      const nova = screen.getByTestId(`indicador-${para}`);
      expect(nova).toHaveAttribute("aria-selected", "true");
      expect(nova).toHaveAttribute("tabindex", "0");
      expect(nova).toHaveFocus();
      expect(screen.getByTestId(`indicador-${de}`)).toHaveAttribute("tabindex", "-1");
    }
  });

  it("o número de ganhos tem o ponto do milhar", () => {
    const muitos = linhas();
    muitos.ganhos = Array.from({ length: 1284 }, () => ({ value: 10, closed_at: em("2026-11-09") }));
    render(<QuadroDeEvolucao data={montarPainel(muitos, 7, AGORA)} />);
    expect(textoDe(screen.getByTestId("indicador-receita"))).toContain("1.284 negócios ganhos");
  });

  it("a linha pequena deixa de fora o último ponto (em andamento)", () => {
    const data = montarPainel(linhas(), 7, AGORA);
    render(<QuadroDeEvolucao data={data} />);
    const pontos = within(screen.getByTestId("indicador-leads")).getByTestId("linha-pequena").querySelector("polyline");
    // 7 dias: 6 pontos na linha pequena (5/11 a 10/11).
    expect(pontos?.getAttribute("points")?.split(" ")).toHaveLength(6);
  });

  it("com o começo cortado, a linha pequena deixa de fora a primeira e a última ponta", () => {
    // 90 dias: começa numa sexta (14/08), 14 semanas; sobram as 12 do meio, sem juntar.
    const data = montarPainel(linhas(), 90, AGORA);
    expect(data.series.leads.pontos).toHaveLength(14);
    expect(valoresDaTendencia(data.series.leads.pontos, data.intervalo, true)).toEqual(
      data.series.leads.pontos.slice(1, -1).map((p) => p.valor),
    );
    render(<QuadroDeEvolucao data={data} />);
    const pontos = within(screen.getByTestId("indicador-leads")).getByTestId("linha-pequena").querySelector("polyline");
    expect(pontos?.getAttribute("points")?.split(" ")).toHaveLength(12);
  });

  it("a tabela escondida tem um ponto por dia, e o último diz até agora", () => {
    render(<QuadroDeEvolucao data={montarPainel(linhas(), 7, AGORA)} />);
    const linhasDaTabela = within(screen.getByTestId("evolucao-tabela")).getAllByRole("row").slice(1);
    expect(linhasDaTabela).toHaveLength(7);
    const celulas = (i: number) => [...linhasDaTabela[i].querySelectorAll("th, td")].map((c) => c.textContent);
    expect(celulas(0)).toEqual(["qui., 5 de nov.", "1"]);
    expect(celulas(6)).toEqual(["qua., 11 de nov. · até agora", "1"]);
  });

  it("métrica sem nada no período: o texto, sem linha e sem tabela", () => {
    render(<QuadroDeEvolucao data={montarPainel(linhas(), 7, AGORA)} />);
    fireEvent.click(screen.getByTestId("indicador-conversas"));
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Sem conversas no período.");
    expect(screen.queryByTestId("evolucao-tabela")).not.toBeInTheDocument();
  });

  it("um ponto só: o número e o aviso, sem linha", () => {
    const so = { negocios: [], ganhos: [], conversas: [], contatos: [{ id: "x", source: null, created_at: em("2026-11-11") }] };
    render(<QuadroDeEvolucao data={montarPainel(so, null, AGORA)} />);
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Os dados começam hoje. A linha aparece a partir de amanhã.");
  });
});
