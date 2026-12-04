import { describe, it, expect } from "vitest";
import { dataCurta, dataParaISO, formatDueDate, quandoComHora, quandoNaLista } from "./format";

describe("prazo de tarefa (data pura, sem erro de fuso)", () => {
  it("o dia escolhido é o dia exibido", () => {
    expect(formatDueDate(dataParaISO("2026-08-18"))).toBe("18/08/2026");
  });

  it("grava longe da borda do dia, para nenhum fuso virar a data", () => {
    // Meia-noite UTC era o valor antigo e é justamente o que quebrava.
    expect(dataParaISO("2026-08-18")).not.toContain("T00:00:00");
  });

  it("lê corretamente os registros antigos, gravados como meia-noite UTC", () => {
    // Era o caso real em produção: exibia 17/08 para uma tarefa do dia 18.
    expect(formatDueDate("2026-08-18T00:00:00+00")).toBe("18/08/2026");
  });

  it("aceita data pura vinda do banco", () => {
    expect(formatDueDate("2026-12-31")).toBe("31/12/2026");
  });

  it("sem prazo mostra travessão", () => {
    expect(formatDueDate(null)).toBe("—");
    expect(formatDueDate(undefined)).toBe("—");
  });

  it("vira o ano sem escorregar de dia", () => {
    expect(formatDueDate(dataParaISO("2027-01-01"))).toBe("01/01/2027");
  });
});

describe("dataCurta", () => {
  it("no ano de hoje, só dia e mês", () => {
    expect(dataCurta("2026-11-12", "2026-11-19")).toBe("12 de nov.");
  });

  it("de outro ano, com o ano", () => {
    expect(dataCurta("2027-01-15", "2026-11-19")).toBe("15 de jan. de 2027");
    expect(dataCurta("2025-11-12T15:00:00Z", "2026-11-19")).toBe("12 de nov. de 2025");
  });

  it("texto só com data é aquele dia, sem voltar pelo UTC", () => {
    expect(dataCurta("2026-11-19", "2026-11-19")).toBe("19 de nov.");
  });

  it("instante às 23h de Brasília fica no dia de Brasília", () => {
    // 02:00 UTC do dia 19 é 23:00 do dia 18 em Brasília.
    expect(dataCurta("2026-11-19T02:00:00Z", "2026-11-19")).toBe("18 de nov.");
    expect(dataCurta(new Date("2026-11-19T02:00:00Z"), "2026-11-19")).toBe("18 de nov.");
  });

  it("a virada do ano é a de Brasília", () => {
    // 01:00 UTC de 1º de janeiro ainda é 31 de dezembro em Brasília.
    expect(dataCurta("2027-01-01T01:00:00Z", "2026-12-31")).toBe("31 de dez.");
  });

  it("texto que não é data fica vazio", () => {
    expect(dataCurta("lixo", "2026-11-19")).toBe("");
  });
});

describe("quandoNaLista e quandoComHora", () => {
  it("hoje mostram só a hora de Brasília", () => {
    expect(quandoNaLista("2026-11-20T13:05:00Z", "2026-11-20")).toBe("10:05");
    expect(quandoComHora("2026-11-20T13:05:00Z", "2026-11-20")).toBe("10:05");
  });

  it("antes, a lista mostra a data curta, e a mensagem, a data com a hora", () => {
    expect(quandoNaLista("2026-11-12T13:05:00Z", "2026-11-20")).toBe("12 de nov.");
    expect(quandoComHora("2026-11-12T13:05:00Z", "2026-11-20")).toBe("12 de nov., 10:05");
    expect(quandoComHora("2025-01-15T13:05:00Z", "2026-11-20")).toBe("15 de jan. de 2025, 10:05");
  });

  it("o dia é o de Brasília: 01:30 em UTC ainda é a véspera aqui", () => {
    expect(quandoComHora("2026-11-21T01:30:00Z", "2026-11-20")).toBe("22:30");
  });

  it("vazio ou inválido vira texto vazio", () => {
    expect(quandoComHora(null)).toBe("");
    expect(quandoComHora("ontem")).toBe("");
    expect(quandoNaLista("ontem")).toBe("");
  });
});
