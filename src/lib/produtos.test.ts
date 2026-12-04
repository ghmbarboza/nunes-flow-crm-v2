import { describe, expect, it } from "vitest";
import { avisoDaImportacao, chaveDoNome, escondeEmpresa, exigeEmpresa, resumoValores } from "./produtos";

describe("resumo de valores por cobrança", () => {
  it("separa avulso, mensal, anual e por hora", () => {
    const r = resumoValores([
      { quantity: 2, unit_price: 100 },
      { quantity: 1, unit_price: 90, billing: "monthly" },
      { quantity: 1, unit_price: 1200, billing: "yearly" },
      { quantity: 10, unit_price: 150, billing: "hourly" },
    ]);
    expect(r.avulso).toBe(200);
    expect(r.mensal).toBeCloseTo(190);
    expect(r.anual).toBeCloseTo(90 * 12 + 1200);
    expect(r.porHora).toBe(1500);
  });

  it("lista vazia zera tudo", () => {
    expect(resumoValores([])).toEqual({ avulso: 0, mensal: 0, anual: 0, porHora: 0 });
  });

  it("regras de empresa por modelo de negócio", () => {
    expect(escondeEmpresa("b2c")).toBe(true);
    expect(escondeEmpresa("b2b2c")).toBe(false);
    expect(escondeEmpresa("mixed")).toBe(false);
    expect(escondeEmpresa(null)).toBe(false);
  });

  it("empresa obrigatória em tudo que não é B2C", () => {
    expect(exigeEmpresa("b2b")).toBe(true);
    expect(exigeEmpresa("mixed")).toBe(true);
    expect(exigeEmpresa("b2b2c")).toBe(true);
    // Org que ainda não escolheu o modelo também pede empresa.
    expect(exigeEmpresa(null)).toBe(true);
    expect(exigeEmpresa(undefined)).toBe(true);
    expect(exigeEmpresa("")).toBe(true);
    expect(exigeEmpresa("b2c")).toBe(false);
  });
});

describe("chaveDoNome", () => {
  it("não diferencia maiúscula", () => {
    expect(chaveDoNome("PLANO PRO")).toBe(chaveDoNome("plano pro"));
  });

  it("não diferencia acento", () => {
    expect(chaveDoNome("Plano Pró")).toBe("plano pro");
    expect(chaveDoNome("Sessão de Coaching")).toBe("sessao de coaching");
  });

  it("junta espaço duplo e apara começo e fim", () => {
    expect(chaveDoNome("  Plano  Pró ")).toBe("plano pro");
    expect(chaveDoNome("Plano\t\nPro")).toBe("plano pro");
  });

  it("nomes diferentes continuam diferentes", () => {
    expect(chaveDoNome("Plano Pro")).not.toBe(chaveDoNome("Plano Pro 2"));
  });

  it("só espaço vira vazio", () => {
    expect(chaveDoNome("   ")).toBe("");
  });
});

describe("avisoDaImportacao", () => {
  it("só os importados", () => {
    expect(avisoDaImportacao(3, 0, 0)).toBe("3 produtos importados.");
    expect(avisoDaImportacao(1, 0, 0)).toBe("1 produto importado.");
  });

  it("soma os que já existiam e as linhas de fora", () => {
    expect(avisoDaImportacao(2, 1, 3)).toBe("2 produtos importados. 1 já existia. 3 linhas ficaram de fora.");
    expect(avisoDaImportacao(0, 2, 1)).toBe("0 produtos importados. 2 já existiam. 1 linha ficou de fora.");
  });
});
