import { describe, expect, it } from "vitest";
import { diaDoPrazo, situacaoDoPrazo } from "./prazo";

describe("prazo", () => {
  it("lê o dia direto do texto, também nos prazos antigos à meia-noite UTC", () => {
    expect(diaDoPrazo("2026-11-18T00:00:00+00:00")).toBe("2026-11-18");
    expect(diaDoPrazo(null)).toBeNull();
  });

  it("atrasada só quando pendente e antes de hoje", () => {
    expect(situacaoDoPrazo({ due_date: "2026-11-17T15:00:00Z", completed_at: null }, "2026-11-18")).toBe("atrasada");
    expect(situacaoDoPrazo({ due_date: "2026-11-17T15:00:00Z", completed_at: "2026-11-17T16:00:00Z" }, "2026-11-18")).toBe("no_prazo");
    expect(situacaoDoPrazo({ due_date: "2026-11-18T15:00:00Z", completed_at: null }, "2026-11-18")).toBe("hoje");
    expect(situacaoDoPrazo({ due_date: null, completed_at: null }, "2026-11-18")).toBe("sem_prazo");
  });

  it("data pura e meia-noite UTC em todas as grafias são lidas pelo texto", () => {
    expect(diaDoPrazo("2026-11-18")).toBe("2026-11-18");
    expect(diaDoPrazo("2026-11-18T00:00:00Z")).toBe("2026-11-18");
    expect(diaDoPrazo("2026-11-18T00:00:00.000Z")).toBe("2026-11-18");
    expect(diaDoPrazo("2026-11-18T00:00:00+00")).toBe("2026-11-18");
    expect(diaDoPrazo("2026-11-18T00:00:00+0000")).toBe("2026-11-18");
  });

  it("prazo com hora de verdade é o dia de Brasília", () => {
    // 02:00 UTC do dia 19 é 23:00 do dia 18 em Brasília.
    expect(diaDoPrazo("2026-11-19T02:00:00Z")).toBe("2026-11-18");
    expect(diaDoPrazo("2026-11-19T02:00:00+00:00")).toBe("2026-11-18");
    // O que `dataParaISO` grava (meio-dia) segue no mesmo dia.
    expect(diaDoPrazo("2026-11-18T15:00:00.000Z")).toBe("2026-11-18");
  });

  it("texto que não é data fica sem dia", () => {
    expect(diaDoPrazo("lixo")).toBeNull();
  });
});
