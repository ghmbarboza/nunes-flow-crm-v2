import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ADIAR_CANAL_MS, ESTADO_VAZIO, MAX_APARICOES_DO_CONVITE, PEDIDO_DO_CONVITE, TEXTO_DO_CONVITE,
  adiarConviteDoCanal, aoAceitar, aoDispensar, aoMostrar, chaveDoAdiamentoDoCanal, deveConvidar, deveConvidarCanal, diaDoConvite,
  erpEspera, esquecerAdiamentoDoCanal, gravarConvite, lerAdiamentoDoCanal, lerConvite, textosDoConviteDoCanal,
  type CtxDoConvite, type CtxDoConviteDoCanal, type EstadoDoConvite,
} from "./convite";
import type { PendenciaDoCanal } from "@/lib/channelStatus";

const HOJE = "2026-11-19";
const AMANHA = "2026-11-20";
const DEPOIS = "2026-11-21";

/** O caso que convida: admin novo, tour visto, canto nunca aberto, sem conversa, na casca. */
const ctx = (campos: Partial<CtxDoConvite> = {}): CtxDoConvite => ({
  admin: true, tourVisto: true, cantoVisto: false, jaConversou: false, carregando: false, enviando: false,
  naCasca: true, hoje: HOJE, estado: ESTADO_VAZIO, ...campos,
});
const estado = (campos: Partial<EstadoDoConvite>): EstadoDoConvite => ({ ...ESTADO_VAZIO, ...campos });

afterEach(() => window.localStorage.clear());

describe("textos", () => {
  it("o convite e o pedido são os combinados, sem travessão", () => {
    expect(TEXTO_DO_CONVITE).toBe("Posso deixar sua IA de atendimento mais afiada agora. Quer ver?");
    expect(PEDIDO_DO_CONVITE).toBe("Melhore o prompt do meu agente");
    expect(MAX_APARICOES_DO_CONVITE).toBe(2);
    expect(TEXTO_DO_CONVITE).not.toMatch(/—/);
  });
});

describe("deveConvidar", () => {
  it("convida o admin novo depois do tour", () => {
    expect(deveConvidar(ctx())).toBe(true);
  });

  it.each<[string, Partial<CtxDoConvite>]>([
    ["membro", { admin: false }],
    ["antes do tour", { tourVisto: false }],
    ["com o canto visto", { cantoVisto: true }],
    ["com conversa no assistente", { jaConversou: true }],
    ["com as conversas carregando", { carregando: true }],
    ["com o assistente respondendo", { enviando: true }],
    ["fora da casca", { naCasca: false }],
  ])("não convida %s", (_nome, campos) => {
    expect(deveConvidar(ctx(campos))).toBe(false);
  });

  it("aceito não volta", () => {
    expect(deveConvidar(ctx({ estado: estado({ aparicoes: 1, ultimoDia: HOJE, aceito: true }) }))).toBe(false);
    expect(deveConvidar(ctx({ hoje: AMANHA, estado: estado({ aparicoes: 1, ultimoDia: HOJE, aceito: true }) }))).toBe(false);
  });

  it("no dia do Agora não, não volta; no dia seguinte, sim", () => {
    const dispensado = aoDispensar(aoMostrar(ESTADO_VAZIO, HOJE), HOJE);
    expect(deveConvidar(ctx({ estado: dispensado }))).toBe(false);
    expect(deveConvidar(ctx({ hoje: AMANHA, estado: dispensado }))).toBe(true);
  });

  it("no máximo 2 dias: o segundo dia vale até acabar, o terceiro não vem", () => {
    const segundo = aoMostrar(aoDispensar(aoMostrar(ESTADO_VAZIO, HOJE), HOJE), AMANHA);
    expect(segundo.aparicoes).toBe(2);
    // No mesmo dia da segunda aparição (outra rota, recarregou), segue valendo.
    expect(deveConvidar(ctx({ hoje: AMANHA, estado: segundo }))).toBe(true);
    expect(deveConvidar(ctx({ hoje: DEPOIS, estado: segundo }))).toBe(false);
  });
});

describe("aoMostrar, aoDispensar, aoAceitar e erpEspera", () => {
  it("conta uma aparição por dia", () => {
    const um = aoMostrar(ESTADO_VAZIO, HOJE);
    expect(um).toEqual({ aparicoes: 1, ultimoDia: HOJE, dispensadoEm: null, aceito: false });
    expect(aoMostrar(um, HOJE)).toBe(um);
    expect(aoMostrar(um, AMANHA)).toEqual({ aparicoes: 2, ultimoDia: AMANHA, dispensadoEm: null, aceito: false });
  });

  it("aoDispensar guarda o dia e não mexe no resto", () => {
    const um = aoMostrar(ESTADO_VAZIO, HOJE);
    expect(aoDispensar(um, HOJE)).toEqual({ ...um, dispensadoEm: HOJE });
  });

  it("aoAceitar marca aceito", () => {
    const um = aoMostrar(ESTADO_VAZIO, HOJE);
    expect(aoAceitar(um)).toEqual({ ...um, aceito: true });
  });

  it("os outros convites esperam só no dia em que o do assistente apareceu", () => {
    expect(erpEspera(ESTADO_VAZIO, HOJE)).toBe(false);
    const um = aoMostrar(ESTADO_VAZIO, HOJE);
    expect(erpEspera(um, HOJE)).toBe(true);
    expect(erpEspera(aoAceitar(um), HOJE)).toBe(true);
    expect(erpEspera(um, AMANHA)).toBe(false);
  });
});

describe("diaDoConvite", () => {
  it("usa o dia de Brasília: 22h30 de Brasília ainda é o mesmo dia (já é o seguinte em UTC)", () => {
    // 22h30 de 19/11 em Brasília = 01h30 de 20/11 em UTC.
    const noite = new Date("2026-11-20T01:30:00.000Z");
    expect(noite.toISOString().slice(0, 10)).toBe("2026-11-20");
    expect(diaDoConvite(noite)).toBe("2026-11-19");
  });

  it("à 0h de Brasília já é o dia seguinte", () => {
    expect(diaDoConvite(new Date("2026-11-20T03:00:00.000Z"))).toBe("2026-11-20");
    expect(diaDoConvite(new Date("2026-11-20T02:59:59.999Z"))).toBe("2026-11-19");
  });
});

describe("lerConvite e gravarConvite", () => {
  const CHAVE = "via:convite-assistente:u1";

  it("sem nada guardado, ESTADO_VAZIO", () => {
    expect(lerConvite("u1")).toEqual(ESTADO_VAZIO);
  });

  it("grava e lê de volta, por pessoa", () => {
    const e = aoDispensar(aoMostrar(ESTADO_VAZIO, HOJE), HOJE);
    gravarConvite("u1", e);
    expect(lerConvite("u1")).toEqual(e);
    expect(lerConvite("u2")).toEqual(ESTADO_VAZIO);
  });

  it.each([
    ["JSON quebrado", "{nao"],
    ["lista", "[1,2]"],
    ["número", "3"],
    ["null", "null"],
  ])("valor estranho (%s) vira ESTADO_VAZIO", (_nome, bruto) => {
    window.localStorage.setItem(CHAVE, bruto);
    expect(lerConvite("u1")).toEqual(ESTADO_VAZIO);
  });

  it("campo estranho vira o valor vazio dele, sem levar o resto junto", () => {
    window.localStorage.setItem(CHAVE, JSON.stringify({ aparicoes: -1, ultimoDia: "ontem", dispensadoEm: 5, aceito: "sim" }));
    expect(lerConvite("u1")).toEqual(ESTADO_VAZIO);
    window.localStorage.setItem(CHAVE, JSON.stringify({ aparicoes: 1.5, ultimoDia: HOJE, aceito: true }));
    expect(lerConvite("u1")).toEqual({ aparicoes: 0, ultimoDia: HOJE, dispensadoEm: null, aceito: true });
  });

  it("sem armazenamento, ler dá ESTADO_VAZIO e gravar não quebra", () => {
    const ler = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("bloqueado"); });
    const gravar = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("bloqueado"); });
    try {
      expect(lerConvite("u1")).toEqual(ESTADO_VAZIO);
      expect(() => gravarConvite("u1", aoMostrar(ESTADO_VAZIO, HOJE))).not.toThrow();
    } finally {
      ler.mockRestore();
      gravar.mockRestore();
    }
  });
});

describe("o convite do canal (conectar o WhatsApp)", () => {
  const AGORA = Date.parse("2026-11-26T15:00:00.000Z");
  const ctxCanal = (campos: Partial<CtxDoConviteDoCanal> = {}): CtxDoConviteDoCanal => ({
    admin: true, pronto: true, estado: "nao_conectado", adiadoAte: null, agora: AGORA, aberto: false, ...campos,
  });

  it("“Agora não” vale 1 dia", () => {
    expect(ADIAR_CANAL_MS).toBe(24 * 60 * 60 * 1000);
  });

  it("sem pendência: chama para conectar, com Conectar", () => {
    for (const pendencia of [null, undefined]) {
      expect(textosDoConviteDoCanal(pendencia)).toEqual({
        titulo: "Vamos conectar o WhatsApp?",
        texto: "Sem ele, a sua atendente não recebe mensagens. Leva poucos minutos, e eu te guio em cada passo.",
        rotuloAbrir: "Conectar",
      });
    }
  });

  it.each<[PendenciaDoCanal, string]>([
    [{ tipo: "webhook_meta" }, "Eu guardei onde paramos. Falta só cadastrar o webhook na Meta."],
    [{ tipo: "qr_evolution", configId: "cfg-1" }, "A instância já está no servidor. Falta só ler o QR Code com o celular."],
    [{ tipo: "evolution_caiu", configId: null }, "A instância já está no servidor. Falta só ler o QR Code com o celular."],
    [{ tipo: "zernio_login", plataforma: "whatsapp" }, "A chave da Zernio já está salva. Falta entrar na conta do WhatsApp."],
    [{ tipo: "zernio_sem_canal" }, "A chave da Zernio já está salva. Falta entrar na conta do WhatsApp."],
  ])("com a conexão no meio (%o): o que falta, com Continuar", (pendencia, texto) => {
    const t = textosDoConviteDoCanal(pendencia);
    expect(t).toEqual({ titulo: "Vamos terminar de conectar o WhatsApp?", texto, rotuloAbrir: "Continuar" });
    expect(`${t.titulo} ${t.texto}`).not.toMatch(/—/);
  });

  it("convida o admin com o canal por conectar (sem nada começado ou no meio)", () => {
    expect(deveConvidarCanal(ctxCanal())).toBe(true);
    expect(deveConvidarCanal(ctxCanal({ estado: "aguardando_pareamento" }))).toBe(true);
  });

  it.each<[string, Partial<CtxDoConviteDoCanal>]>([
    ["membro", { admin: false }],
    ["com o status ainda chegando", { pronto: false }],
    ["com o canal conectado", { estado: "conectado" }],
    ["depois do Conectar desta carga", { aberto: true }],
    ["no dia do Agora não", { adiadoAte: AGORA + 1 }],
  ])("não convida %s", (_nome, campos) => {
    expect(deveConvidarCanal(ctxCanal(campos))).toBe(false);
  });

  it("passado o dia do Agora não, volta", () => {
    expect(deveConvidarCanal(ctxCanal({ adiadoAte: AGORA }))).toBe(true);
    expect(deveConvidarCanal(ctxCanal({ adiamentos: 2 }))).toBe(true);
    expect(deveConvidarCanal(ctxCanal({ adiamentos: 3 }))).toBe(false);
    expect(deveConvidarCanal(ctxCanal({ adiadoAte: AGORA - 1 }))).toBe(true);
  });

  it("adiar grava a hora neste aparelho, por organização; esquecer apaga", () => {
    expect(lerAdiamentoDoCanal("org-1")).toBeNull();
    adiarConviteDoCanal("org-1", AGORA);
    expect(window.localStorage.getItem(chaveDoAdiamentoDoCanal("org-1"))).toBe("2026-11-26T15:00:00.000Z");
    expect(lerAdiamentoDoCanal("org-1")).toBe(AGORA);
    expect(lerAdiamentoDoCanal("org-2")).toBeNull();
    esquecerAdiamentoDoCanal("org-1");
    expect(lerAdiamentoDoCanal("org-1")).toBeNull();
  });

  it("valor estranho guardado conta como sem adiamento", () => {
    window.localStorage.setItem(chaveDoAdiamentoDoCanal("org-1"), "ontem");
    expect(lerAdiamentoDoCanal("org-1")).toBeNull();
  });

  it("sem armazenamento, ler dá null e gravar ou apagar não quebra", () => {
    const ler = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("bloqueado"); });
    const gravar = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("bloqueado"); });
    const apagar = vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => { throw new Error("bloqueado"); });
    try {
      expect(lerAdiamentoDoCanal("org-1")).toBeNull();
      expect(() => adiarConviteDoCanal("org-1", AGORA)).not.toThrow();
      expect(() => esquecerAdiamentoDoCanal("org-1")).not.toThrow();
    } finally {
      ler.mockRestore();
      gravar.mockRestore();
      apagar.mockRestore();
    }
  });
});
