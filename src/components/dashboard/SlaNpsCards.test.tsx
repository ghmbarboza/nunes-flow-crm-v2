import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { SlaReport } from "@/hooks/useSlaReport";
import type { NpsReport } from "@/hooks/useNps";
import { NpsCard } from "./NpsCard";
import { SlaCard } from "./SlaCard";

const nomes = new Map([["u1", "Ana"]]);

function sla(): SlaReport {
  return {
    answered: 3400,
    avgFirstResponseMinutes: 12,
    withinRate: 80,
    totalConsidered: 3400,
    byAgent: [{ key: "u1", avgMinutes: 10, count: 1250 }],
    byChannel: [{ key: "whatsapp", avgMinutes: 12, count: 3400 }],
    breaches: [
      { id: "b1", name: "Bia", channel: "whatsapp", created_at: "2026-11-10T15:00:00Z", first_response_minutes: 90, assigned_to: "u1" },
    ],
  };
}

function nps(): NpsReport {
  return {
    nps: 40,
    responses: 1250,
    surveysSent: 3400,
    promoters: 1000,
    passives: 100,
    detractors: 1150,
    byAgent: [{ key: "u1", nps: 40, count: 1250 }],
    byChannel: [{ key: "whatsapp", nps: 40, count: 1250 }],
    comments: [],
  };
}

describe("SlaCard", () => {
  it("contagens com o ponto do milhar", () => {
    render(<SlaCard sla={sla()} nomes={nomes} />);
    const card = screen.getByTestId("sla-report");
    expect(within(card).getByText("1.250")).toBeInTheDocument();
    expect(within(card).getByText("3.400")).toBeInTheDocument();
  });

  it("a tabela de violações rola pelo teclado: região com nome e foco", () => {
    render(<SlaCard sla={sla()} nomes={nomes} />);
    const regiao = screen.getByRole("region", { name: "Conversas que violaram o SLA" });
    expect(regiao).toHaveAttribute("tabindex", "0");
    expect(within(regiao).getByRole("table")).toBeInTheDocument();
  });
});

describe("NpsCard", () => {
  it("respostas, promotores, detratores e contagens com o ponto do milhar", () => {
    render(<NpsCard nps={nps()} nomes={nomes} />);
    const card = screen.getByTestId("nps-report");
    expect(within(card).getByText("1.250/3.400")).toBeInTheDocument();
    expect(within(card).getByText("1.000")).toBeInTheDocument();
    expect(within(card).getByText("1.150")).toBeInTheDocument();
    expect(within(card).getAllByText("1.250 resp.")).toHaveLength(2);
  });
});
