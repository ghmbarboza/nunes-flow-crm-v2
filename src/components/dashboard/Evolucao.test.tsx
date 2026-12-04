import { cloneElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { montarPainel, type LinhasDoPainel, type Ponto } from "@/lib/painel";
import { Dica } from "./Evolucao";
import { comecoCortado } from "./pontas";
import { QuadroDeEvolucao } from "./QuadroDeEvolucao";

// No jsdom o ResponsiveContainer mede 0 e o recharts não desenha: aqui ele passa
// largura e altura fixas, para o SVG existir.
vi.mock("recharts", async (original) => {
  const recharts = await original<typeof import("recharts")>();
  return {
    ...recharts,
    ResponsiveContainer: ({ children }: { children: ReactNode }) => (
      <div style={{ width: 800, height: 260 }}>
        {isValidElement(children) ? cloneElement(children as ReactElement<{ width: number; height: number }>, { width: 800, height: 260 }) : children}
      </div>
    ),
  };
});

// Quarta, 11/11/2026, meio-dia em Brasília.
const AGORA = new Date("2026-11-11T15:00:00Z");
const em = (dia: string) => `${dia}T15:00:00Z`;

/** Um lead em cada dia pedido. */
function comLeads(...dias: string[]): LinhasDoPainel {
  return {
    contatos: dias.map((d, i) => ({ id: `c${i}`, source: "site", created_at: em(d) })),
    negocios: [],
    ganhos: [],
    conversas: [],
  };
}

const matchMediaOriginal = window.matchMedia;
beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  // Movimento reduzido: o recharts desenha sem animação, tudo na hora.
  window.matchMedia = ((query: string) => ({
    ...matchMediaOriginal(query),
    matches: query.includes("prefers-reduced-motion"),
  })) as typeof window.matchMedia;
});
afterAll(() => {
  window.matchMedia = matchMediaOriginal;
});

const grafico = (container: HTMLElement) => container.querySelector<HTMLElement>('[style*="--corte-fim"]');

describe("Evolucao: as pontas tracejadas", () => {
  it("90 dias: a semana do começo (sexta) está cortada; a fatia é um intervalo", () => {
    const data = montarPainel(comLeads("2026-08-14", "2026-11-11"), 90, AGORA);
    const n = data.series.leads.pontos.length;
    expect(comecoCortado(data.series.leads.pontos, data.intervalo, true)).toBe(true);
    const { container } = render(<QuadroDeEvolucao data={data} />);
    const div = grafico(container) as HTMLElement;
    expect(div.style.getPropertyValue("--corte-fim")).toBe(`${100 / (n - 1)}%`);
    expect(div.style.getPropertyValue("--corte-inicio")).toBe(`${100 / (n - 1)}%`);
  });

  it("último ano: o mês do começo (dia 12) está cortado", () => {
    const data = montarPainel(comLeads("2025-11-12", "2026-11-11"), 365, AGORA);
    const n = data.series.leads.pontos.length;
    const { container } = render(<QuadroDeEvolucao data={data} />);
    expect(grafico(container)?.style.getPropertyValue("--corte-inicio")).toBe(`${100 / (n - 1)}%`);
  });

  it("7 dias e todo o período: o começo não está cortado", () => {
    for (const dias of [7, null]) {
      const data = montarPainel(comLeads("2026-11-05", "2026-11-11"), dias, AGORA);
      const n = data.series.leads.pontos.length;
      const { container, unmount } = render(<QuadroDeEvolucao data={data} />);
      expect(grafico(container)?.style.getPropertyValue("--corte-inicio")).toBe("-4px");
      expect(grafico(container)?.style.getPropertyValue("--corte-fim")).toBe(`${100 / (n - 1)}%`);
      unmount();
    }
  });

  it("comecoCortado: semana que começa na segunda, mês no dia 1 e todo o período não cortam", () => {
    const ponto = (inicio: string): Ponto => ({ inicio, fim: inicio, rotulo: "", periodo: "", valor: 1 });
    expect(comecoCortado([ponto("2026-08-17"), ponto("2026-08-24")], "semana", true)).toBe(false);
    expect(comecoCortado([ponto("2026-08-01"), ponto("2026-09-01")], "mes", true)).toBe(false);
    expect(comecoCortado([ponto("2026-08-14"), ponto("2026-08-17")], "semana", false)).toBe(false);
    expect(comecoCortado([ponto("2026-08-14")], "semana", true)).toBe(false);
  });

  it("a legenda diz parcial com o começo cortado e em andamento sem ele", () => {
    const { unmount } = render(<QuadroDeEvolucao data={montarPainel(comLeads("2026-08-14", "2026-11-11"), 90, AGORA)} />);
    expect(screen.getByTestId("legenda-tracejado")).toHaveTextContent(/^parcial$/);
    unmount();
    render(<QuadroDeEvolucao data={montarPainel(comLeads("2026-11-05", "2026-11-11"), 7, AGORA)} />);
    expect(screen.getByTestId("legenda-tracejado")).toHaveTextContent(/^em andamento$/);
  });
});

describe("Evolucao: o desenho", () => {
  it("o SVG é uma imagem com nome; 3 séries com o começo cortado, 2 sem", () => {
    const { container, unmount } = render(
      <QuadroDeEvolucao data={montarPainel(comLeads("2026-08-14", "2026-11-11"), 90, AGORA)} />,
    );
    const svg = screen.getByRole("img");
    expect(svg.tagName.toLowerCase()).toBe("svg");
    expect(svg).toHaveAttribute(
      "aria-label",
      "Evolução dos leads novos. Por semana, nos últimos 90 dias. Os valores estão na tabela a seguir.",
    );
    expect(container.querySelectorAll(".recharts-area")).toHaveLength(3);
    // As três cópias com a mesma junta: a caixa de recorte é a mesma nas três.
    const curvas = [...container.querySelectorAll(".recharts-area-curve")];
    expect(curvas).toHaveLength(3);
    for (const curva of curvas) expect(curva).toHaveAttribute("stroke-linejoin", "round");
    unmount();
    const sem = render(<QuadroDeEvolucao data={montarPainel(comLeads("2026-11-05", "2026-11-11"), 7, AGORA)} />);
    expect(sem.container.querySelectorAll(".recharts-area")).toHaveLength(2);
  });

  it("7 pontos: bolinhas cheias e a última vazada (fundo branco)", () => {
    const { container } = render(<QuadroDeEvolucao data={montarPainel(comLeads("2026-11-05", "2026-11-11"), 7, AGORA)} />);
    const bolinhas = [...container.querySelectorAll(".recharts-area-dots circle")];
    expect(bolinhas).toHaveLength(7);
    expect(bolinhas.slice(0, 6).every((c) => c.getAttribute("fill") === "var(--via-ciano-forte)")).toBe(true);
    expect(bolinhas[6]).toHaveAttribute("fill", "var(--via-white)");
  });

  it("30 pontos: só a última bolinha (vazada)", () => {
    const { container } = render(<QuadroDeEvolucao data={montarPainel(comLeads("2026-10-13", "2026-11-11"), 30, AGORA)} />);
    const bolinhas = [...container.querySelectorAll(".recharts-area-dots circle")];
    expect(bolinhas).toHaveLength(1);
    expect(bolinhas[0]).toHaveAttribute("fill", "var(--via-white)");
  });

  it("todo o período: sem ponto duplo no nome do gráfico e na legenda da tabela", () => {
    render(<QuadroDeEvolucao data={montarPainel(comLeads("2026-10-30", "2026-11-11"), null, AGORA)} />);
    expect(screen.getByRole("img")).toHaveAttribute(
      "aria-label",
      "Evolução dos leads novos. Por dia, desde 30 de out. Os valores estão na tabela a seguir.",
    );
    expect(screen.getByTestId("evolucao-tabela").querySelector("caption")).toHaveTextContent(
      /^Evolução dos leads novos\. Por dia, desde 30 de out\.$/,
    );
  });
});

describe("Evolucao: o painel sem gráfico recebe o foco", () => {
  it("com gráfico, o painel não entra no Tab (o gráfico entra)", () => {
    render(<QuadroDeEvolucao data={montarPainel(comLeads("2026-11-05", "2026-11-11"), 7, AGORA)} />);
    expect(screen.getByRole("tabpanel")).not.toHaveAttribute("tabindex");
  });

  it("tudo zero: tabIndex 0 no painel", () => {
    render(<QuadroDeEvolucao data={montarPainel(comLeads("2026-11-05"), 7, AGORA)} />);
    fireEvent.click(screen.getByTestId("indicador-conversas"));
    expect(screen.getByRole("tabpanel")).toHaveAttribute("tabindex", "0");
  });

  it("um ponto só: tabIndex 0 no painel", () => {
    render(<QuadroDeEvolucao data={montarPainel(comLeads("2026-11-11"), null, AGORA)} />);
    expect(screen.getByRole("tabpanel")).toHaveAttribute("tabindex", "0");
  });
});

describe("Dica", () => {
  const ponto = (valor: number, inicio = "2026-11-10"): Ponto => ({
    inicio, fim: inicio, rotulo: "10 nov", periodo: "ter., 10 de nov.", valor,
  });
  const texto = (el: HTMLElement) => el.textContent?.replace(/\s+/g, " ").trim();

  it("o valor vem antes do período, com a unidade no singular", () => {
    const { container } = render(<Dica active payload={[{ payload: ponto(1) }]} metrica="leads" ultimo="2026-11-11" />);
    const [valor, periodo] = [...(container.firstElementChild?.children ?? [])] as HTMLElement[];
    expect(texto(valor)).toBe("1lead");
    expect(periodo).toHaveTextContent(/^ter\., 10 de nov\.$/);
  });

  it("unidade no plural e moeda sem unidade", () => {
    const plural = render(<Dica active payload={[{ payload: ponto(12) }]} metrica="leads" ultimo="2026-11-11" />);
    expect(texto(plural.container)).toContain("12leads");
    plural.unmount();
    const moeda = render(<Dica active payload={[{ payload: ponto(1500) }]} metrica="receita" ultimo="2026-11-11" />);
    expect(texto(moeda.container)?.replace(/\u00a0/g, " ")).toBe("R$ 1.500ter., 10 de nov.");
  });

  it("até agora só no último ponto", () => {
    const ultimo = render(<Dica active payload={[{ payload: ponto(3, "2026-11-11") }]} metrica="leads" ultimo="2026-11-11" />);
    expect(ultimo.container).toHaveTextContent("ter., 10 de nov. · até agora");
    ultimo.unmount();
    const outro = render(<Dica active payload={[{ payload: ponto(3) }]} metrica="leads" ultimo="2026-11-11" />);
    expect(outro.container).not.toHaveTextContent("até agora");
  });

  it("sem estar ativa, nada", () => {
    const { container } = render(<Dica active={false} payload={[{ payload: ponto(3) }]} metrica="leads" ultimo="2026-11-11" />);
    expect(container).toBeEmptyDOMElement();
  });
});
