import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  abrirConexaoPelosPrimeirosPassos, conexaoVeioDosPrimeirosPassos, consumirVoltaDoSistema, esquecerPrimeirosPassos, temVoltaDoSistema,
  voltarAosPrimeirosPassos, voltouDaConversa,
} from "./voltaDaConexao";

const ORG = "org-1";

describe("ida e volta entre os Primeiros passos e a conversa de conexão", () => {
  beforeEach(() => window.sessionStorage.clear());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("sem ter aberto pelo onboarding, nada vale", () => {
    expect(conexaoVeioDosPrimeirosPassos(ORG)).toBe(false);
    expect(consumirVoltaDoSistema(ORG)).toBe(false);
  });

  it("abrir marca a ida; voltar com conexão faz a etapa seguir, uma vez só", () => {
    abrirConexaoPelosPrimeirosPassos(ORG);
    expect(conexaoVeioDosPrimeirosPassos(ORG)).toBe(true);
    // Recarregar a conversa (ou voltar do login do sistema) não apaga a ida.
    expect(conexaoVeioDosPrimeirosPassos(ORG)).toBe(true);
    voltarAosPrimeirosPassos(ORG, true);
    expect(conexaoVeioDosPrimeirosPassos(ORG)).toBe(false);
    // Olhar não gasta a volta; ler, sim.
    expect(temVoltaDoSistema(ORG)).toBe(true);
    expect(temVoltaDoSistema(ORG)).toBe(true);
    expect(temVoltaDoSistema("org-2")).toBe(false);
    expect(consumirVoltaDoSistema(ORG)).toBe(true);
    expect(temVoltaDoSistema(ORG)).toBe(false);
    expect(consumirVoltaDoSistema(ORG)).toBe(false);
  });

  it("voltar sem conexão não fecha a etapa", () => {
    abrirConexaoPelosPrimeirosPassos(ORG);
    voltarAosPrimeirosPassos(ORG, false);
    expect(conexaoVeioDosPrimeirosPassos(ORG)).toBe(false);
    expect(temVoltaDoSistema(ORG)).toBe(false);
    expect(consumirVoltaDoSistema(ORG)).toBe(false);
  });

  it("a volta fica à vista, com ou sem conexão, até a etapa abrir", () => {
    expect(voltouDaConversa(ORG)).toBe(false);
    abrirConexaoPelosPrimeirosPassos(ORG);
    expect(voltouDaConversa(ORG)).toBe(false);
    voltarAosPrimeirosPassos(ORG, false);
    expect(voltouDaConversa(ORG)).toBe(true);
    expect(voltouDaConversa("org-2")).toBe(false);
    consumirVoltaDoSistema(ORG);
    expect(voltouDaConversa(ORG)).toBe(false);
    abrirConexaoPelosPrimeirosPassos(ORG);
    voltarAosPrimeirosPassos(ORG, true);
    expect(voltouDaConversa(ORG)).toBe(true);
    expect(consumirVoltaDoSistema(ORG)).toBe(true);
    expect(voltouDaConversa(ORG)).toBe(false);
  });

  it("abrir de novo apaga uma volta antiga que ninguém leu", () => {
    abrirConexaoPelosPrimeirosPassos(ORG);
    voltarAosPrimeirosPassos(ORG, true);
    abrirConexaoPelosPrimeirosPassos(ORG);
    voltarAosPrimeirosPassos(ORG, false);
    expect(consumirVoltaDoSistema(ORG)).toBe(false);
  });

  it("a marca de uma empresa não vale para outra na mesma aba", () => {
    abrirConexaoPelosPrimeirosPassos(ORG);
    expect(conexaoVeioDosPrimeirosPassos("org-2")).toBe(false);
    voltarAosPrimeirosPassos(ORG, true);
    // A outra empresa abre "Seus dados": a etapa não fecha, e a marca velha some.
    expect(consumirVoltaDoSistema("org-2")).toBe(false);
    expect(consumirVoltaDoSistema(ORG)).toBe(false);
  });

  it("sem empresa (perfil ainda carregando) nada é gravado nem lido", () => {
    abrirConexaoPelosPrimeirosPassos(null);
    expect(conexaoVeioDosPrimeirosPassos(null)).toBe(false);
    expect(window.sessionStorage.length).toBe(0);
    abrirConexaoPelosPrimeirosPassos(ORG);
    expect(conexaoVeioDosPrimeirosPassos(undefined)).toBe(false);
  });

  it("a marca vence em 30 minutos", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-09T12:00:00Z"));
    abrirConexaoPelosPrimeirosPassos(ORG);
    vi.setSystemTime(new Date("2026-11-09T12:29:00Z"));
    expect(conexaoVeioDosPrimeirosPassos(ORG)).toBe(true);
    voltarAosPrimeirosPassos(ORG, true);
    vi.setSystemTime(new Date("2026-11-09T13:00:00Z"));
    expect(consumirVoltaDoSistema(ORG)).toBe(false);
    // Ida vencida também não vale.
    abrirConexaoPelosPrimeirosPassos(ORG);
    vi.setSystemTime(new Date("2026-11-09T13:31:00Z"));
    expect(conexaoVeioDosPrimeirosPassos(ORG)).toBe(false);
  });

  it("voltar para \"Seus dados\" sem passar pela saída da conversa apaga a ida", () => {
    abrirConexaoPelosPrimeirosPassos(ORG);
    // O botão Voltar do navegador devolveu a pessoa ao /setup: a etapa abre e limpa tudo.
    expect(consumirVoltaDoSistema(ORG)).toBe(false);
    expect(conexaoVeioDosPrimeirosPassos(ORG)).toBe(false);
  });

  it("abrir a conversa por outro caminho esquece a ida", () => {
    abrirConexaoPelosPrimeirosPassos(ORG);
    esquecerPrimeirosPassos();
    expect(conexaoVeioDosPrimeirosPassos(ORG)).toBe(false);
    expect(consumirVoltaDoSistema(ORG)).toBe(false);
  });

  it("marca estragada ou no formato antigo não vale", () => {
    window.sessionStorage.setItem("via:conectar-pelos-primeiros-passos", "1");
    window.sessionStorage.setItem("via:dados-do-sistema", "{não é json");
    expect(conexaoVeioDosPrimeirosPassos(ORG)).toBe(false);
    expect(consumirVoltaDoSistema(ORG)).toBe(false);
  });

  it("sem sessionStorage (ele lança), nada quebra e nada vale", () => {
    const erro = () => { throw new Error("bloqueado"); };
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(erro);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(erro);
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(erro);
    expect(() => abrirConexaoPelosPrimeirosPassos(ORG)).not.toThrow();
    expect(conexaoVeioDosPrimeirosPassos(ORG)).toBe(false);
    expect(() => voltarAosPrimeirosPassos(ORG, true)).not.toThrow();
    expect(consumirVoltaDoSistema(ORG)).toBe(false);
    expect(() => esquecerPrimeirosPassos()).not.toThrow();
  });
});
