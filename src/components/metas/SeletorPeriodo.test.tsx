import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { useState } from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Periodo } from "@/lib/metas";
import { SeletorPeriodo } from "./SeletorPeriodo";

/** O período: o Segmentado com as setas na tela e o campo "Período" na janela. */

vi.mock("@/components/ui/select", () => import("@/test/selectDeTeste"));

const NOVEMBRO: Periodo = { tipo: "mes", inicio: "2026-11-01", fim: "2026-11-30" };
const SEGUNDO_TRIMESTRE: Periodo = { tipo: "trimestre", inicio: "2026-04-01", fim: "2026-06-30" };

// Só o relógio: 24 de novembro de 2026 em Brasília. A troca do tipo parte de hoje.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-24T15:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
});

function Montado({ modo, inicial = NOVEMBRO, aoMudar }: { modo: "tela" | "janela"; inicial?: Periodo; aoMudar?: (p: Periodo) => void }) {
  const [valor, setValor] = useState(inicial);
  return (
    <SeletorPeriodo
      modo={modo}
      valor={valor}
      onChange={(p) => {
        aoMudar?.(p);
        setValor(p);
      }}
      testIdPrefix="p"
    />
  );
}

// O Segmentado entrega a escolha numa transição: espera ela assentar.
const escolher = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el);
  });
};

describe("SeletorPeriodo na tela", () => {
  it("Mês, Trimestre, Semestre, Ano e Datas à vista, sem Semana", () => {
    render(<Montado modo="tela" />);
    const grupo = screen.getByRole("radiogroup", { name: "Tipo de período" });
    expect(within(grupo).getAllByRole("radio").map((r) => r.textContent)).toEqual(["Mês", "Trimestre", "Semestre", "Ano", "Datas"]);
    expect(screen.getByTestId("p-tipo-personalizado")).toHaveTextContent("Datas");
    expect(screen.getByTestId("p-tipo-mes")).toHaveAttribute("aria-checked", "true");
  });

  it("as setas andam entre os períodos, com o rótulo por extenso", () => {
    render(<Montado modo="tela" />);
    expect(screen.getByTestId("p-rotulo")).toHaveTextContent("novembro de 2026");
    fireEvent.click(screen.getByRole("button", { name: "Próximo período" }));
    expect(screen.getByTestId("p-rotulo")).toHaveTextContent("dezembro de 2026");
    fireEvent.click(screen.getByRole("button", { name: "Período anterior" }));
    fireEvent.click(screen.getByRole("button", { name: "Período anterior" }));
    expect(screen.getByTestId("p-rotulo")).toHaveTextContent("outubro de 2026");
  });

  it("trocar o tipo leva ao período de hoje: Mês › Trimestre › Mês volta ao mês de hoje", async () => {
    const aoMudar = vi.fn();
    render(<Montado modo="tela" aoMudar={aoMudar} />);
    await escolher(screen.getByTestId("p-tipo-trimestre"));
    expect(aoMudar).toHaveBeenLastCalledWith({ tipo: "trimestre", inicio: "2026-10-01", fim: "2026-12-31" });
    expect(screen.getByTestId("p-rotulo")).toHaveTextContent("4º trimestre de 2026");
    // Pelo início do trimestre, caía em outubro.
    await escolher(screen.getByTestId("p-tipo-mes"));
    expect(aoMudar).toHaveBeenLastCalledWith({ tipo: "mes", inicio: "2026-11-01", fim: "2026-11-30" });
    expect(screen.getByTestId("p-rotulo")).toHaveTextContent("novembro de 2026");
  });

  it("Ano › Mês volta ao mês de hoje, não a janeiro", async () => {
    render(<Montado modo="tela" />);
    await escolher(screen.getByTestId("p-tipo-ano"));
    expect(screen.getByTestId("p-rotulo")).toHaveTextContent("2026");
    await escolher(screen.getByTestId("p-tipo-mes"));
    expect(screen.getByTestId("p-rotulo")).toHaveTextContent("novembro de 2026");
  });

  it("um trimestre passado › Mês fica no primeiro mês dele", async () => {
    const aoMudar = vi.fn();
    render(<Montado modo="tela" inicial={SEGUNDO_TRIMESTRE} aoMudar={aoMudar} />);
    await escolher(screen.getByTestId("p-tipo-mes"));
    expect(aoMudar).toHaveBeenLastCalledWith({ tipo: "mes", inicio: "2026-04-01", fim: "2026-04-30" });
    expect(screen.getByTestId("p-rotulo")).toHaveTextContent("abril de 2026");
  });

  it("em Datas, Início e Fim no lugar das setas; o fim não fica antes do início", async () => {
    const aoMudar = vi.fn();
    render(<Montado modo="tela" aoMudar={aoMudar} />);
    await escolher(screen.getByTestId("p-tipo-personalizado"));
    expect(screen.queryByRole("button", { name: "Próximo período" })).toBeNull();
    const inicio = screen.getByLabelText("Início");
    const fim = screen.getByLabelText("Fim");
    expect(inicio).toHaveValue("2026-11-01");
    expect(fim).toHaveAttribute("min", "2026-11-01");

    // O início depois do fim leva o fim junto.
    fireEvent.change(inicio, { target: { value: "2026-12-05" } });
    expect(aoMudar).toHaveBeenLastCalledWith({ tipo: "personalizado", inicio: "2026-12-05", fim: "2026-12-05" });

    // Um fim antes do início não entra.
    aoMudar.mockClear();
    fireEvent.change(screen.getByLabelText("Fim"), { target: { value: "2026-12-01" } });
    expect(aoMudar).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Fim"), { target: { value: "2026-12-20" } });
    expect(aoMudar).toHaveBeenLastCalledWith({ tipo: "personalizado", inicio: "2026-12-05", fim: "2026-12-20" });
  });
});

describe("SeletorPeriodo na janela", () => {
  it("o campo Período oferece Semana e Datas, e troca o tipo", () => {
    render(<Montado modo="janela" />);
    const tipo = screen.getByLabelText("Período") as HTMLSelectElement;
    expect(tipo).toHaveAttribute("data-testid", "p-tipo");
    expect([...tipo.options].map((o) => o.textContent)).toEqual(["Semana", "Mês", "Trimestre", "Semestre", "Ano", "Datas"]);
    expect(screen.queryByRole("radiogroup")).toBeNull();

    // A semana de hoje (24 de novembro), não a do dia 1.
    fireEvent.change(tipo, { target: { value: "semana" } });
    expect(screen.getByTestId("p-rotulo")).toHaveTextContent("23 a 29 de nov. de 2026");
    fireEvent.click(screen.getByRole("button", { name: "Próximo período" }));
    expect(screen.getByTestId("p-rotulo")).toHaveTextContent("30 de nov. a 6 de dez. de 2026");
  });

  it("Trimestre › Mês volta ao mês de hoje; um trimestre passado fica no primeiro mês dele", () => {
    const { unmount } = render(<Montado modo="janela" />);
    fireEvent.change(screen.getByLabelText("Período"), { target: { value: "trimestre" } });
    fireEvent.change(screen.getByLabelText("Período"), { target: { value: "mes" } });
    expect(screen.getByTestId("p-rotulo")).toHaveTextContent("novembro de 2026");
    unmount();

    render(<Montado modo="janela" inicial={SEGUNDO_TRIMESTRE} />);
    fireEvent.change(screen.getByLabelText("Período"), { target: { value: "mes" } });
    expect(screen.getByTestId("p-rotulo")).toHaveTextContent("abril de 2026");
  });

  it("em Datas, os dois campos com rótulo à vista", () => {
    render(<Montado modo="janela" />);
    fireEvent.change(screen.getByLabelText("Período"), { target: { value: "personalizado" } });
    expect(screen.getByText("Início")).toBeVisible();
    expect(screen.getByLabelText("Fim")).toHaveValue("2026-11-30");
  });
});

describe("SeletorPeriodo: as datas no celular", () => {
  const css = readFileSync(resolve(__dirname, "Metas.module.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const celular = css.slice(css.indexOf("@media (max-width: 639px)"));

  it("abaixo de 640 px, os dois campos lado a lado na largura toda e o 'até' só para o leitor de tela", async () => {
    expect(css).toContain("@media (max-width: 639px)");
    expect(celular).toMatch(/\.periodo\[data-tipo='personalizado'\] \{\s*flex: 1 1 100%;\s*\}/);
    expect(celular).toMatch(/\.datas\[data-modo='tela'\] \{[^}]*display: grid;[^}]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);[^}]*\}/);
    expect(celular).toMatch(/\.datas\[data-modo='tela'\] > \[data-campo\] \{\s*width: 100%;\s*\}/);
    expect(celular).toMatch(/\.datas\[data-modo='tela'\] > \.ate \{[^}]*position: absolute;[^}]*clip-path: inset\(50%\);[^}]*\}/);

    // O "até" continua na árvore, entre os campos, e o período diz o tipo para a regra acima.
    const { container } = render(<Montado modo="tela" />);
    await escolher(screen.getByTestId("p-tipo-personalizado"));
    const ate = screen.getByText("até");
    expect(ate).not.toHaveAttribute("aria-hidden");
    expect(ate.parentElement).toHaveAttribute("data-modo", "tela");
    expect(container.firstElementChild).toHaveAttribute("data-tipo", "personalizado");
  });
});
