import { afterEach, describe, expect, it } from "vitest";
import { TEXTOS_DO_DITADO, avisoDoErro, cortarNoLimite, juntarTexto, reconhecedorDoNavegador, textoDosResultados } from "./ditado";
import { ReconhecedorFalso, instalarReconhecedorFalso } from "@/test/reconhecedorFalso";

describe("juntarTexto", () => {
  it("põe um espaço entre o que estava escrito e o falado", () => {
    expect(juntarTexto("Oi", "tudo bem")).toBe("Oi tudo bem");
  });

  it("nunca deixa espaço duplo: nem da base, nem do falado", () => {
    expect(juntarTexto("Oi ", " tudo bem")).toBe("Oi tudo bem");
    expect(juntarTexto("Oi   ", "tudo   bem ")).toBe("Oi tudo bem");
  });

  it("depois de uma quebra de linha, sem espaço", () => {
    expect(juntarTexto("Linha 1\n", "linha 2")).toBe("Linha 1\nlinha 2");
  });

  it("falado vazio devolve a base como está", () => {
    expect(juntarTexto("Oi ", "")).toBe("Oi ");
    expect(juntarTexto("Oi", "   ")).toBe("Oi");
  });

  it("base vazia devolve o falado sem espaço nas pontas", () => {
    expect(juntarTexto("", "  tudo bem ")).toBe("tudo bem");
    expect(juntarTexto("  ", "tudo bem")).toBe("tudo bem");
  });

  it.each([",", ".", ";", ":", "!", "?"])("falado que começa com %s cola na base, sem espaço", (p) => {
    expect(juntarTexto("Oi", `${p} tudo`)).toBe(`Oi${p} tudo`);
    expect(juntarTexto("Oi ", p)).toBe(`Oi${p}`);
  });
});

describe("textoDosResultados", () => {
  it("soma a melhor alternativa de todos os trechos", () => {
    const results = [{ length: 1, 0: { transcript: "bom dia" } }, { length: 1, 0: { transcript: " tudo bem" } }];
    expect(textoDosResultados(results)).toBe("bom dia tudo bem");
  });

  it("trecho sem alternativa não quebra", () => {
    expect(textoDosResultados([{ length: 0 }, { length: 1, 0: { transcript: "oi" } }])).toBe("oi");
  });

  const trechos = (...t: string[]) => t.map((transcript) => ({ length: 1, 0: { transcript } }));

  it("o trecho que repete o já dito e continua substitui o somado (Chrome no Android)", () => {
    expect(textoDosResultados(trechos("bom", "bom dia", "bom dia tudo bem"))).toBe("bom dia tudo bem");
  });

  it("o trecho que o somado já traz no fim é pulado (Safari)", () => {
    expect(textoDosResultados(trechos("bom dia tudo", "tudo"))).toBe("bom dia tudo");
    expect(textoDosResultados(trechos("bom dia", "bom dia"))).toBe("bom dia");
  });

  it("compara sem diferença de maiúscula nem de espaço", () => {
    expect(textoDosResultados(trechos("Bom dia", " bom  dia tudo"))).toBe("bom dia tudo");
    expect(textoDosResultados(trechos("bom dia  Tudo", "tudo "))).toBe("bom dia Tudo");
  });

  it("compara palavra inteira: o que só parece repetição emenda", () => {
    expect(textoDosResultados(trechos("bom", "bomba"))).toBe("bom bomba");
    expect(textoDosResultados(trechos("cabana", "ana"))).toBe("cabana ana");
  });
});

describe("cortarNoLimite", () => {
  it("dentro do limite, fica como está", () => {
    expect(cortarNoLimite("Oi tudo", 10)).toBe("Oi tudo");
  });

  it("corta no último espaço antes do limite: a palavra não sai pela metade", () => {
    expect(cortarNoLimite("Oi tudo bem com você", 10)).toBe("Oi tudo");
    expect(cortarNoLimite("Oi tudo bem", 7)).toBe("Oi tudo");
  });

  it("sem espaço, corta no limite", () => {
    expect(cortarNoLimite("abcdefgh", 5)).toBe("abcde");
  });

  it("o corte não entra na base", () => {
    expect(cortarNoLimite("a b\nabcdefgh", 8, 4)).toBe("a b\nabcd");
  });
});

describe("avisoDoErro", () => {
  it("sem permissão pede o microfone", () => {
    expect(avisoDoErro("not-allowed")).toBe(TEXTOS_DO_DITADO.semPermissao);
  });

  it.each(["service-not-allowed", "audio-capture", "network", "language-not-supported"])("%s dá o erro geral", (c) => {
    expect(avisoDoErro(c)).toBe(TEXTOS_DO_DITADO.erro);
  });

  it.each(["no-speech", "aborted"])("%s não avisa", (c) => {
    expect(avisoDoErro(c)).toBeNull();
  });

  it("os textos não têm travessão", () => {
    for (const t of Object.values(TEXTOS_DO_DITADO)) expect(t).not.toMatch(/[—–]/);
  });
});

describe("reconhecedorDoNavegador", () => {
  let tirar: (() => void) | null = null;
  afterEach(() => {
    tirar?.();
    tirar = null;
    delete (document as unknown as Record<string, unknown>).permissionsPolicy;
    delete (document as unknown as Record<string, unknown>).featurePolicy;
  });

  it("sem a API (Firefox), null", () => {
    Object.defineProperty(window, "isSecureContext", { value: true, configurable: true });
    expect(reconhecedorDoNavegador(window)).toBeNull();
    delete (window as unknown as Record<string, unknown>).isSecureContext;
  });

  it("com a API, a classe; também com o prefixo webkit", () => {
    tirar = instalarReconhecedorFalso();
    expect(reconhecedorDoNavegador(window)).toBe(ReconhecedorFalso);
    tirar();
    tirar = instalarReconhecedorFalso({ webkit: true });
    expect(reconhecedorDoNavegador(window)).toBe(ReconhecedorFalso);
  });

  it("fora de contexto seguro (http), null", () => {
    tirar = instalarReconhecedorFalso({ seguro: false });
    expect(reconhecedorDoNavegador(window)).toBeNull();
  });

  it("com o microfone bloqueado na página (iframe sem allow), null", () => {
    tirar = instalarReconhecedorFalso();
    (document as unknown as Record<string, unknown>).permissionsPolicy = { allowsFeature: (f: string) => f !== "microphone" };
    expect(reconhecedorDoNavegador(window)).toBeNull();
  });

  it("vale também a featurePolicy antiga", () => {
    tirar = instalarReconhecedorFalso();
    (document as unknown as Record<string, unknown>).featurePolicy = { allowsFeature: () => false };
    expect(reconhecedorDoNavegador(window)).toBeNull();
  });

  it("com o microfone liberado na página, a classe", () => {
    tirar = instalarReconhecedorFalso();
    (document as unknown as Record<string, unknown>).permissionsPolicy = { allowsFeature: () => true };
    expect(reconhecedorDoNavegador(window)).toBe(ReconhecedorFalso);
  });
});
