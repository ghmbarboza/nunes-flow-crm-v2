// SEG-1: a integration-sandbox nunca grava o valor de um segredo nas capturas
// (supabase/functions/integration-sandbox/mascara.ts).
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  cabecalhoSecreto, chaveSecreta, mascararCabecalhos, mascararCorpo, mascararCorpoCru, mascararParametros, impressao,
} from "../../supabase/functions/integration-sandbox/mascara";

/** A conta do helper do e2e (e2e/hard/ctx.ts), feita aqui de novo para provar que bate. */
const conta = (v: string) => "oculto:" + createHash("sha256").update(v).digest("hex").slice(0, 16);

describe("impressao", () => {
  it("é oculto: mais os 16 primeiros hex do SHA-256, igual à conta do e2e", async () => {
    expect(await impressao("chave-sandbox")).toBe(conta("chave-sandbox"));
    expect(await impressao("chave-sandbox")).toMatch(/^oculto:[0-9a-f]{16}$/);
    expect(await impressao("a")).not.toBe(await impressao("b"));
  });
});

describe("mascararCabecalhos", () => {
  it("troca o valor de todo cabeçalho de segredo pela impressão", async () => {
    const segredos = {
      authorization: "Bearer re_chave", apikey: "chave-sandbox", "x-api-key": "gestor", "xi-api-key": "el",
      cookie: "sb=1", "x-webhook-secret": "s3", "x-access-token": "t", "x-el-webhook-secret": "w", "X-Custom-Key": "k",
    };
    const saida = await mascararCabecalhos(segredos);
    for (const [nome, valor] of Object.entries(segredos)) expect(saida[nome]).toBe(conta(valor));
    expect(JSON.stringify(saida)).not.toMatch(/re_chave|chave-sandbox|gestor|sb=1|s3/);
  });

  it("deixa os cabeçalhos comuns e o idempotency-key como vieram", async () => {
    const comuns = { "content-type": "application/json", "x-flowcrm-signature": "sha256=abc", "idempotency-key": "id-1-criar_pedido", "x-solucao": "e2e" };
    expect(await mascararCabecalhos(comuns)).toEqual(comuns);
    expect(cabecalhoSecreto("Idempotency-Key")).toBe(false);
    expect(cabecalhoSecreto("Authorization")).toBe(true);
  });
});

describe("mascararCorpo", () => {
  it("mascara client_secret, password, senha e api_key em qualquer nível", async () => {
    const corpo = {
      grant_type: "authorization_code", client_secret: "nylas-key-e2e", code: "abc",
      conta: { password: "p4ss", senha: "s3nha", outro: [{ api_key: "zk" }] },
    };
    const saida = await mascararCorpo(corpo) as typeof corpo;
    expect(saida.client_secret).toBe(conta("nylas-key-e2e"));
    expect(saida.conta.password).toBe(conta("p4ss"));
    expect(saida.conta.senha).toBe(conta("s3nha"));
    expect(saida.conta.outro[0].api_key).toBe(conta("zk"));
    expect(saida.grant_type).toBe("authorization_code");
    expect(saida.code).toBe("abc");
    expect(JSON.stringify(saida)).not.toMatch(/nylas-key-e2e|p4ss|s3nha|"zk"/);
  });

  it("não mexe em corpo sem segredo nem em null", async () => {
    const corpo = { nome: "Cliente", itens: [1, 2], vazio: null };
    expect(await mascararCorpo(corpo)).toEqual(corpo);
    expect(await mascararCorpo(null)).toBeNull();
  });
});

describe("chaves de token (revisão da PR 1)", () => {
  it("o token do Twilio no corpo JSON não fica legível", async () => {
    const raw = '{"sid":"AC123","token":"twilio-token-e2e"}';
    const corpo = JSON.parse(raw);
    expect(await mascararCorpo(corpo)).toEqual({ sid: "AC123", token: conta("twilio-token-e2e") });
    expect(await mascararCorpoCru(raw, corpo, "application/json")).not.toContain("twilio-token-e2e");
  });

  it("cada chave de token é mascarada no corpo, em qualquer caixa", async () => {
    for (const chave of ["token", "access_token", "refresh_token", "api_token", "apikey", "auth_token", "Access_Token"]) {
      expect(chaveSecreta(chave), chave).toBe(true);
      expect(await mascararCorpo({ [chave]: "v" }), chave).toEqual({ [chave]: conta("v") });
    }
  });

  it("o token do Pipedrive e do RD Station na query não fica legível", async () => {
    expect(await mascararParametros({ api_token: "pd-1", start: "0" })).toEqual({ api_token: conta("pd-1"), start: "0" });
    expect(await mascararParametros({ token: "rd-1" })).toEqual({ token: conta("rd-1") });
  });

  it("o refresh do Salesforce no formulário não fica legível", async () => {
    const saida = await mascararCorpoCru("grant_type=refresh_token&refresh_token=sf-refresh-e2e&client_id=x", null, "application/x-www-form-urlencoded");
    expect(saida).not.toContain("sf-refresh-e2e");
    expect(new URLSearchParams(saida).get("refresh_token")).toBe(conta("sf-refresh-e2e"));
    expect(new URLSearchParams(saida).get("grant_type")).toBe("refresh_token");
  });

  it("secret sozinho e max_tokens não são mascarados (o e2e da voz lê o webhook.secret)", async () => {
    const corpo = { platform_settings: { webhook: { secret: "s" } }, max_tokens: 400 };
    expect(await mascararCorpo(corpo)).toEqual(corpo);
  });
});

describe("mascararParametros", () => {
  it("mascara api_key na query e deixa o resto", async () => {
    expect(await mascararParametros({ api_key: "k1", email: "a@b.com" })).toEqual({ api_key: conta("k1"), email: "a@b.com" });
  });
});

describe("mascararCorpoCru", () => {
  it("JSON sem segredo fica byte a byte (o e2e confere o HMAC sobre ele)", async () => {
    const raw = '{"event":"contact.created", "id": 1}';
    expect(await mascararCorpoCru(raw, JSON.parse(raw), "application/json")).toBe(raw);
  });

  it("JSON com segredo volta reescrito sem o valor", async () => {
    const raw = '{"client_secret":"nylas-key-e2e","code":"abc"}';
    const saida = await mascararCorpoCru(raw, JSON.parse(raw), "application/json");
    expect(saida).not.toContain("nylas-key-e2e");
    expect(JSON.parse(saida)).toEqual({ client_secret: conta("nylas-key-e2e"), code: "abc" });
  });

  it("formulário mascara os campos secretos", async () => {
    const saida = await mascararCorpoCru("client_secret=xyz&code=abc", null, "application/x-www-form-urlencoded");
    expect(new URLSearchParams(saida).get("client_secret")).toBe(conta("xyz"));
    expect(new URLSearchParams(saida).get("code")).toBe("abc");
  });

  it("texto solto com nome de segredo não é guardado", async () => {
    expect(await mascararCorpoCru("password: 123", null, "text/plain")).toBe("oculto:corpo");
    expect(await mascararCorpoCru("olá", null, "text/plain")).toBe("olá");
    expect(await mascararCorpoCru("", null, null)).toBe("");
  });
});
