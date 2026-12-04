import { describe, expect, it } from "vitest";
import { caminhoDoItem } from "@/components/settings/catalogo";
import {
  CAMINHO_DAS_REGRAS_DA_PONTUACAO, CAMINHO_DOS_CONTATOS_POR_PONTUACAO, ORDEM_POR_PONTUACAO, motivoNaTela, pontosPorExtenso,
  variacaoDePontos,
} from "./pontuacao";

describe("pontuação", () => {
  it("diz o número em pontos, com singular e milhar", () => {
    expect(pontosPorExtenso(82)).toBe("82 pontos");
    expect(pontosPorExtenso(1)).toBe("1 ponto");
    expect(pontosPorExtenso(-1)).toBe("-1 ponto");
    expect(pontosPorExtenso(0)).toBe("0 pontos");
    expect(pontosPorExtenso(1250)).toBe("1.250 pontos");
  });

  it("a variação leva o sinal de mais só quando soma", () => {
    expect(variacaoDePontos(10)).toBe("+10");
    expect(variacaoDePontos(-5)).toBe("-5");
    expect(variacaoDePontos(0)).toBe("0");
  });

  it("o motivo da IA sai sem 'score'; os outros ficam como estão", () => {
    expect(motivoNaTela("IA qualificou na conversa (score 82)")).toBe("A IA qualificou o contato na conversa (82 de 100)");
    expect(motivoNaTela("Algo (score 70) depois")).toBe("Algo (70 de 100) depois");
    expect(motivoNaTela("Respondeu no WhatsApp")).toBe("Respondeu no WhatsApp");
  });

  it("os endereços: Contatos pela pontuação e as regras em Configurações", () => {
    expect(ORDEM_POR_PONTUACAO).toBe("pontuacao");
    expect(CAMINHO_DOS_CONTATOS_POR_PONTUACAO).toBe("/contacts?ordem=pontuacao");
    // O mesmo endereço do catálogo: se o item mudar de lugar, o link da ficha muda junto.
    expect(CAMINHO_DAS_REGRAS_DA_PONTUACAO).toBe(caminhoDoItem("pontuacao"));
  });
});
