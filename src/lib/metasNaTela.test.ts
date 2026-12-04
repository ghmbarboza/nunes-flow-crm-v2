import { describe, expect, it } from "vitest";
import {
  METRICAS_QUE_SOMAM, formatarValorDaMeta, fraseDoRitmo, ritmoDaMeta, rotuloDoPeriodo, seloDoRitmo,
} from "./metasNaTela";

const NOVEMBRO = { period_start: "2026-11-01", period_end: "2026-11-30" };
const receita = (alvo: number) => ({ goal_type: "revenue", target_value: alvo, ...NOVEMBRO });

describe("formatarValorDaMeta (a saída de antes)", () => {
  it("cada unidade", () => {
    expect(formatarValorDaMeta("moeda", 20000)).toBe("R$\u00a020.000,00");
    expect(formatarValorDaMeta("percentual", 12.34)).toBe("12,3%");
    expect(formatarValorDaMeta("horas", 2.5)).toBe("2,5h");
    expect(formatarValorDaMeta("quantidade", 3.6)).toBe("4");
  });
});

describe("rotuloDoPeriodo", () => {
  it("mês, trimestre, semestre e ano por extenso", () => {
    expect(rotuloDoPeriodo({ tipo: "mes", inicio: "2026-11-01", fim: "2026-11-30" })).toBe("novembro de 2026");
    expect(rotuloDoPeriodo({ tipo: "trimestre", inicio: "2026-10-01", fim: "2026-12-31" })).toBe("4º trimestre de 2026");
    expect(rotuloDoPeriodo({ tipo: "semestre", inicio: "2026-01-01", fim: "2026-06-30" })).toBe("1º semestre de 2026");
    expect(rotuloDoPeriodo({ tipo: "ano", inicio: "2026-01-01", fim: "2026-12-31" })).toBe("2026");
  });

  it("semana e datas livres", () => {
    expect(rotuloDoPeriodo({ tipo: "semana", inicio: "2026-11-23", fim: "2026-11-29" })).toBe("23 a 29 de nov. de 2026");
    expect(rotuloDoPeriodo({ tipo: "personalizado", inicio: "2026-11-28", fim: "2026-12-03" })).toBe("28 de nov. a 3 de dez. de 2026");
    expect(rotuloDoPeriodo({ tipo: "personalizado", inicio: "2026-12-15", fim: "2027-01-10" })).toBe("15 de dez. de 2026 a 10 de jan. de 2027");
    expect(rotuloDoPeriodo({ tipo: "personalizado", inicio: "2026-05-04", fim: "2026-05-04" })).toBe("4 de maio de 2026");
  });
});

describe("ritmoDaMeta", () => {
  it("taxas, ticket médio, tempo de resposta e alvo zero ficam sem ritmo", () => {
    for (const goal_type of ["conversion_rate", "lead_to_deal", "avg_ticket", "avg_response_time"]) {
      expect(ritmoDaMeta({ goal_type, target_value: 50, ...NOVEMBRO }, 10, "2026-11-15")).toEqual({ tipo: "sem-ritmo" });
    }
    expect(ritmoDaMeta(receita(0), 0, "2026-11-15")).toEqual({ tipo: "sem-ritmo" });
    expect(METRICAS_QUE_SOMAM).toContain("activities");
  });

  it("antes do início, a meta é futura", () => {
    expect(ritmoDaMeta(receita(1000), 0, "2026-10-31")).toEqual({ tipo: "futura", comecaEm: "2026-11-01" });
  });

  it("bateu em qualquer dia, inclusive depois do fim", () => {
    expect(ritmoDaMeta(receita(1000), 1000, "2026-11-10")).toEqual({ tipo: "batida" });
    expect(ritmoDaMeta(receita(1000), 1500, "2026-12-05")).toEqual({ tipo: "batida" });
  });

  it("hoje com hora conta só o dia: o último dia ainda é do período", () => {
    expect(ritmoDaMeta(receita(1000), 0, "2026-11-30T10:00:00")).toMatchObject({ tipo: "andando", diasRestantes: 1 });
  });

  it("acabou sem bater: quanto faltou", () => {
    expect(ritmoDaMeta(receita(1000), 400, "2026-12-01")).toEqual({ tipo: "terminou", faltou: 600 });
  });

  it("no primeiro dia, qualquer valor está no ritmo; os dias restantes contam hoje", () => {
    expect(ritmoDaMeta(receita(3000), 0, "2026-11-01")).toEqual({ tipo: "andando", falta: 3000, diasRestantes: 30, noRitmo: true });
    expect(ritmoDaMeta(receita(3000), null, "2026-11-30")).toEqual({ tipo: "andando", falta: 3000, diasRestantes: 1, noRitmo: false });
  });

  it("no ritmo é ter feito a parte do alvo igual à parte do período que passou", () => {
    // Dia 16: passaram 15 de 30 dias, metade. Metade do alvo está no ritmo; um pouco menos, não.
    expect(ritmoDaMeta(receita(3000), 1500, "2026-11-16")).toMatchObject({ noRitmo: true, diasRestantes: 15 });
    expect(ritmoDaMeta(receita(3000), 1499, "2026-11-16")).toMatchObject({ noRitmo: false, falta: 1501 });
  });
});

describe("fraseDoRitmo e seloDoRitmo", () => {
  it("dinheiro e dias", () => {
    const r = ritmoDaMeta(receita(50000), 30000, "2026-11-25");
    expect(fraseDoRitmo(r, "moeda")).toBe("Faltam R$\u00a020.000,00 em 6 dias");
  });

  it("singular para uma unidade, e o último dia diz que é o último", () => {
    expect(fraseDoRitmo({ tipo: "andando", falta: 1, diasRestantes: 2, noRitmo: true }, "quantidade")).toBe("Falta 1 em 2 dias");
    expect(fraseDoRitmo({ tipo: "andando", falta: 3, diasRestantes: 1, noRitmo: false }, "quantidade")).toBe("Último dia: faltam 3");
    expect(fraseDoRitmo({ tipo: "andando", falta: 1, diasRestantes: 1, noRitmo: false }, "quantidade")).toBe("Último dia: falta 1");
  });

  it("a meta futura leva o ano quando ele é outro", () => {
    expect(fraseDoRitmo({ tipo: "futura", comecaEm: "2027-01-01" }, "moeda", "2026-11-24")).toBe("Começa em 1 de jan. de 2027");
    expect(fraseDoRitmo({ tipo: "futura", comecaEm: "2026-12-01" }, "moeda", "2026-11-24")).toBe("Começa em 1 de dez.");
  });

  it("futura, terminou, batida e sem ritmo", () => {
    expect(fraseDoRitmo({ tipo: "futura", comecaEm: "2026-12-01" }, "moeda")).toBe("Começa em 1 de dez.");
    expect(fraseDoRitmo({ tipo: "terminou", faltou: 3 }, "quantidade")).toBe("Faltaram 3");
    expect(fraseDoRitmo({ tipo: "terminou", faltou: 1 }, "quantidade")).toBe("Faltou 1");
    expect(fraseDoRitmo({ tipo: "batida" }, "moeda")).toBeNull();
    expect(fraseDoRitmo({ tipo: "sem-ritmo" }, "percentual")).toBeNull();
  });

  it("o selo só com a meta andando", () => {
    expect(seloDoRitmo({ tipo: "andando", falta: 1, diasRestantes: 3, noRitmo: true })).toEqual({ texto: "No ritmo", tom: "menta" });
    expect(seloDoRitmo({ tipo: "andando", falta: 1, diasRestantes: 3, noRitmo: false })).toEqual({ texto: "Atrás do ritmo", tom: "areia" });
    expect(seloDoRitmo({ tipo: "batida" })).toBeNull();
    expect(seloDoRitmo({ tipo: "futura", comecaEm: "2026-12-01" })).toBeNull();
  });
});
