import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PLATAFORMAS_DE_ATENDIMENTO, contaZernioConectada, lerRetornoZernio, nomeDaPlataforma } from "./conexaoZernio";

describe("lerRetornoZernio — a query string que o Zernio devolve na redirect_url", () => {
  it("sucesso: connected=<plataforma>, com username e accountId", () => {
    const r = lerRetornoZernio(new URLSearchParams(
      "connected=whatsapp&profileId=66a1f0c2a4b9d3e8f1a2b3c4&accountId=66b2e19d8c3f5a7e9d0b1c2d&username=Cl%C3%ADnica+Sorriso&request_id=r1&stage=callback",
    ));
    expect(r).toEqual({ ok: true, platform: "whatsapp", username: "Clínica Sorriso", accountId: "66b2e19d8c3f5a7e9d0b1c2d" });
  });

  it("recusa: error + platform, com a explicação e se dá para tentar de novo", () => {
    const r = lerRetornoZernio(new URLSearchParams(
      "error=oauth_denied&platform=instagram&error_message=Voc%C3%AA+cancelou+a+autoriza%C3%A7%C3%A3o&is_user_fixable=true&request_id=r2&stage=authorize",
    ));
    expect(r).toEqual({ ok: false, platform: "instagram", erro: "oauth_denied", mensagem: "Você cancelou a autorização", corrigivel: true });
  });

  it("sem parâmetros do Zernio, não há resultado", () => {
    expect(lerRetornoZernio(new URLSearchParams(""))).toBeNull();
    expect(lerRetornoZernio(new URLSearchParams("foo=bar"))).toBeNull();
  });

  it("o nome do canal é o que a pessoa conhece", () => {
    expect(nomeDaPlataforma("whatsapp")).toBe("WhatsApp");
    expect(nomeDaPlataforma("twitter")).toBe("X (Twitter)");
    expect(nomeDaPlataforma("pinterest")).toBe("Pinterest");
    expect(nomeDaPlataforma("")).toBe("o canal");
  });
});

describe("canal de atendimento do Zernio", () => {
  it("a lista da tela é a mesma do servidor (PLATAFORMAS_DE_INBOX)", () => {
    // Lê o texto (o módulo do servidor importa tipos do esm.sh, que o tsc do app não resolve).
    const fonte = readFileSync("supabase/functions/_shared/canal.ts", "utf8");
    const lista = /PLATAFORMAS_DE_INBOX = new Set\(\[([^\]]*)\]\)/.exec(fonte)?.[1] ?? "";
    const doServidor = [...lista.matchAll(/"([a-z]+)"/g)].map((m) => m[1]).sort();
    expect(doServidor.length).toBeGreaterThan(5);
    expect([...PLATAFORMAS_DE_ATENDIMENTO].sort()).toEqual(doServidor);
  });

  it("conectada = plataforma de inbox, ativa e sem pedido de reconexão", () => {
    const c = (platform: string, isActive = true, needsReconnection = false) => ({ platform, isActive, needsReconnection });
    expect(contaZernioConectada(c("whatsapp"))).toBe(true);
    expect(contaZernioConectada(c("telegram"))).toBe(true);
    expect(contaZernioConectada(c("linkedin"))).toBe(false);
    expect(contaZernioConectada(c("youtube"))).toBe(false);
    expect(contaZernioConectada(c("whatsapp", false))).toBe(false);
    expect(contaZernioConectada(c("whatsapp", true, true))).toBe(false);
  });
});
