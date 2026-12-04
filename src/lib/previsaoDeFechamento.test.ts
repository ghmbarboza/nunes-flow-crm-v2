import { describe, expect, it } from "vitest";
import { diaDeBrasilia } from "./painel";
import { erroDaPrevisao, limitesDaPrevisao, mensagemDaPrevisao } from "./previsaoDeFechamento";

const HOJE = "2026-11-13";
const ERRO = "A previsão de fechamento vai de hoje até 31/12/2031.";

describe("limitesDaPrevisao", () => {
  it("vai de hoje até 31/12 de daqui a 5 anos", () => {
    expect(limitesDaPrevisao(HOJE)).toEqual({ min: HOJE, max: "2031-12-31" });
    expect(limitesDaPrevisao(HOJE, null)).toEqual({ min: HOJE, max: "2031-12-31" });
  });

  it("no último dia do ano o limite já conta do ano de hoje", () => {
    expect(limitesDaPrevisao("2026-12-31")).toEqual({ min: "2026-12-31", max: "2031-12-31" });
  });

  it("data gravada no passado abre o mínimo até ela", () => {
    expect(limitesDaPrevisao(HOJE, "2024-03-10")).toEqual({ min: "2024-03-10", max: "2031-12-31" });
  });

  it("data gravada além do limite abre o máximo até ela", () => {
    expect(limitesDaPrevisao(HOJE, "2040-01-01")).toEqual({ min: HOJE, max: "2040-01-01" });
  });

  it("data gravada dentro do limite não muda nada", () => {
    expect(limitesDaPrevisao(HOJE, "2027-06-01")).toEqual({ min: HOJE, max: "2031-12-31" });
  });

  it("data gravada inválida é ignorada", () => {
    expect(limitesDaPrevisao(HOJE, "lixo")).toEqual({ min: HOJE, max: "2031-12-31" });
    expect(limitesDaPrevisao(HOJE, "20266-01-01")).toEqual({ min: HOJE, max: "2031-12-31" });
  });

  it("usa o dia de Brasília, não o de UTC", () => {
    // 01:30 UTC de 01/01 ainda é 31/12 em Brasília.
    const hoje = diaDeBrasilia(new Date("2027-01-01T01:30:00Z"));
    expect(limitesDaPrevisao(hoje)).toEqual({ min: "2026-12-31", max: "2031-12-31" });
  });
});

describe("erroDaPrevisao", () => {
  it("vazio não é erro (a previsão é opcional)", () => {
    expect(erroDaPrevisao("", HOJE)).toBeNull();
    expect(erroDaPrevisao("   ", HOJE)).toBeNull();
  });

  it("aceita de hoje até o limite, contando as pontas", () => {
    expect(erroDaPrevisao(HOJE, HOJE)).toBeNull();
    expect(erroDaPrevisao("2028-05-20", HOJE)).toBeNull();
    expect(erroDaPrevisao("2031-12-31", HOJE)).toBeNull();
  });

  it("recusa ontem e o dia depois do limite", () => {
    expect(erroDaPrevisao("2026-11-12", HOJE)).toBe(ERRO);
    expect(erroDaPrevisao("2032-01-01", HOJE)).toBe(ERRO);
  });

  it("recusa ano com mais de 4 dígitos e data que não existe", () => {
    expect(erroDaPrevisao("20266-01-01", HOJE)).toBe(ERRO);
    expect(erroDaPrevisao("2027-02-30", HOJE)).toBe(ERRO);
    expect(erroDaPrevisao("27-02-10", HOJE)).toBe(ERRO);
    expect(erroDaPrevisao("10/02/2027", HOJE)).toBe(ERRO);
  });

  it("29/02 só existe em ano bissexto", () => {
    expect(erroDaPrevisao("2028-02-29", HOJE)).toBeNull();
    expect(erroDaPrevisao("2027-02-29", HOJE)).toBe(ERRO);
  });

  it("ano abaixo de 100 é conferido como ele mesmo, não como 19xx", () => {
    // Com Date.UTC, 0096 viraria 1996 e a data gravada seria ignorada.
    expect(limitesDaPrevisao(HOJE, "0096-02-29")).toEqual({ min: "0096-02-29", max: "2031-12-31" });
    expect(limitesDaPrevisao(HOJE, "0099-02-29")).toEqual({ min: HOJE, max: "2031-12-31" });
    expect(limitesDaPrevisao(HOJE, "0100-02-29")).toEqual({ min: HOJE, max: "2031-12-31" });
  });

  it("data gravada fora do limite vale se não for trocada", () => {
    expect(erroDaPrevisao("2024-03-10", HOJE, "2024-03-10")).toBeNull();
    expect(erroDaPrevisao("2040-01-01", HOJE, "2040-01-01")).toBeNull();
  });

  it("trocar a data gravada exige o limite de novo", () => {
    expect(erroDaPrevisao("2024-03-11", HOJE, "2024-03-10")).toBe(ERRO);
    expect(erroDaPrevisao("2027-01-10", HOJE, "2024-03-10")).toBeNull();
  });

  it("a mensagem traz o ano do limite", () => {
    expect(erroDaPrevisao("2020-01-01", "2030-06-01")).toBe(
      "A previsão de fechamento vai de hoje até 31/12/2035.",
    );
  });

  it("mensagemDaPrevisao é a mesma do erro", () => {
    expect(mensagemDaPrevisao(HOJE)).toBe(ERRO);
  });
});
