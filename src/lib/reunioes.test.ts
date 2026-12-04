import { describe, expect, it } from "vitest";
import { ESTADO_DA_ACAO, ROTULO_DA_ACAO, acaoPrincipal, jaPassou, outrasAcoes } from "./reunioes";

describe("ações da reunião na Agenda", () => {
  it("à vista: Confirmar na agendada e Realizada na confirmada", () => {
    expect(acaoPrincipal("scheduled", false)).toBe("confirmar");
    expect(acaoPrincipal("confirmed", false)).toBe("realizada");
  });

  it("agendada que já passou não se confirma mais: à vista fica Realizada, e Não veio sobe", () => {
    expect(acaoPrincipal("scheduled", true)).toBe("realizada");
    expect(outrasAcoes("scheduled", true)).toEqual(["nao_veio", "remarcar", "cancelar"]);
    expect(outrasAcoes("confirmed", true)).toEqual(["nao_veio", "remarcar", "cancelar"]);
  });

  it("reunião encerrada não tem ação", () => {
    for (const status of ["completed", "no_show", "cancelled"] as const) {
      for (const passou of [false, true]) {
        expect(acaoPrincipal(status, passou)).toBeNull();
        expect(outrasAcoes(status, passou)).toEqual([]);
      }
    }
  });

  it("o resto vai no '...', sem repetir a ação à vista e com Cancelar por último", () => {
    expect(outrasAcoes("scheduled", false)).toEqual(["remarcar", "realizada", "nao_veio", "cancelar"]);
    expect(outrasAcoes("confirmed", false)).toEqual(["remarcar", "nao_veio", "cancelar"]);
    for (const status of ["scheduled", "confirmed"] as const) {
      for (const passou of [false, true]) {
        const resto = outrasAcoes(status, passou);
        expect(resto).not.toContain(acaoPrincipal(status, passou));
        expect(resto.at(-1)).toBe("cancelar");
      }
    }
  });

  it("jaPassou compara o fim da reunião com agora", () => {
    const agora = new Date("2026-11-19T15:00:00Z");
    expect(jaPassou("2026-11-19T14:59:00Z", agora)).toBe(true);
    expect(jaPassou("2026-11-19T15:30:00Z", agora)).toBe(false);
  });

  it("cada ação tem rótulo, e as que mudam o estado gravam o certo", () => {
    expect(ROTULO_DA_ACAO.nao_veio).toBe("Não veio");
    expect(ESTADO_DA_ACAO).toEqual({ confirmar: "confirmed", realizada: "completed", nao_veio: "no_show", cancelar: "cancelled" });
  });
});
