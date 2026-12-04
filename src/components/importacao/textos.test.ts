import { describe, expect, it } from "vitest";
import { ErroComTextoProprio, MotorOcupado, TEXTO_MOTOR_OCUPADO, mensagens, plural, textoDoErroAoComecar } from "./textos";

describe("textoDoErroAoComecar", () => {
  it("erro com texto próprio (e o motor ocupado, que herda dele) vale sozinho", () => {
    expect(textoDoErroAoComecar(new ErroComTextoProprio("Confira as etapas acima."))).toBe("Confira as etapas acima.");
    expect(new MotorOcupado()).toBeInstanceOf(ErroComTextoProprio);
    expect(textoDoErroAoComecar(new MotorOcupado())).toBe(TEXTO_MOTOR_OCUPADO);
  });

  it("os outros erros ganham o prefixo, sem ponto duplo", () => {
    expect(textoDoErroAoComecar(new Error("sem rede."))).toBe("Não deu para começar a importação: sem rede. Tente de novo.");
    expect(textoDoErroAoComecar({ message: "permission denied" })).toBe("Não deu para começar a importação: permission denied. Tente de novo.");
  });
});

describe("as contas", () => {
  it("com o ponto do milhar e o plural certo", () => {
    expect(plural(1, "conversa")).toBe("1 conversa");
    expect(plural(1234, "conversa")).toBe("1.234 conversas");
    expect(mensagens(1)).toBe("1 mensagem");
    expect(mensagens(3870)).toBe("3.870 mensagens");
  });
});
