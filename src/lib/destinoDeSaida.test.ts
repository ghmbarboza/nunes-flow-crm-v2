// Regra de rede dos destinos de saída (supabase/functions/_shared/destinoDeSaida.ts):
// webhook FlowCRM e Painel, e a URL do ERP (achados SEG-8 e INT-11).
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  ERRO_REDE_INTERNA, chamarDestino, conferirDestino, dentroDaLiberada, erroDeRede, falhaSemResposta, recusadaPelaRede,
  type DepsDestino,
} from "../../supabase/functions/_shared/destinoDeSaida";
import type { ResolverDns } from "../../supabase/functions/_shared/rede";

const SANDBOX = "https://ref.supabase.co/functions/v1/integration-sandbox/";
const publico: ResolverDns = async (_h, tipo) => (tipo === "A" ? ["93.184.216.34"] : []);
const interno: ResolverDns = async (_h, tipo) => (tipo === "A" ? ["10.0.0.7"] : []);

function deps(resposta: Response = new Response("ok", { status: 200 }), resolverDns: ResolverDns | null = publico) {
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => resposta);
  return { fetch, d: { fetch, resolverDns, urlLiberada: SANDBOX } satisfies DepsDestino };
}

describe("chamarDestino: destino recusado não chama a rede", () => {
  it.each([
    ["http://hooks.exemplo.com.br/x", "Só endereço https:// é aceito."],
    ["http://169.254.169.254/latest/meta-data/", "Só endereço https:// é aceito."],
    ["https://169.254.169.254/latest/meta-data/", "Endereço interno não é aceito"],
    ["https://127.0.0.1/", "Endereço interno não é aceito"],
    ["https://localhost/x", "Endereço interno não é aceito"],
    ["https://hooks.exemplo.com.br:8443/x", "porta padrão"],
    ["https://user:senha@hooks.exemplo.com.br/x", "usuário e senha"],
    ["nao é url", "não é válido"],
  ])("%s", async (url, trecho) => {
    const { fetch, d } = deps();
    const r = await chamarDestino(url, { method: "POST" }, d);
    expect(r.tipo).toBe("recusado");
    if (r.tipo !== "recusado") return;
    expect(r.erro).toMatch(/^Destino recusado\. /);
    expect(r.erro).toContain(trecho);
    expect(r.definitivo).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("nome público que o DNS aponta para rede interna: recusa sem mostrar o IP e sem chamar", async () => {
    const { fetch, d } = deps(undefined, interno);
    const r = await chamarDestino("https://hooks.exemplo.com.br/x", { method: "POST" }, d);
    expect(r).toEqual({ tipo: "recusado", erro: ERRO_REDE_INTERNA, definitivo: false });
    expect(JSON.stringify(r)).not.toContain("10.0.0.7");
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("chamarDestino: destino público", () => {
  it("chama com redirect manual e devolve a resposta", async () => {
    const { fetch, d } = deps(new Response("aceito", { status: 202 }));
    const r = await chamarDestino("https://hooks.exemplo.com.br/x", { method: "POST", body: "{}" }, d);
    expect(r.tipo).toBe("resposta");
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("https://hooks.exemplo.com.br/x");
    expect(init).toMatchObject({ method: "POST", body: "{}", redirect: "manual" });
  });

  it("o redirect manual vale mesmo se quem chama pedir para seguir", async () => {
    const { fetch, d } = deps();
    await chamarDestino("https://hooks.exemplo.com.br/x", { method: "POST", redirect: "follow" }, d);
    expect(fetch.mock.calls[0][1]).toMatchObject({ redirect: "manual" });
  });

  it("redirecionamento não é seguido: vira erro com o status, uma chamada só", async () => {
    const resp = new Response(null, { status: 302, headers: { Location: "http://169.254.169.254/latest/meta-data/" } });
    const { fetch, d } = deps(resp);
    const r = await chamarDestino("https://hooks.exemplo.com.br/x", { method: "POST" }, d);
    expect(r.tipo).toBe("redirecionado");
    if (r.tipo !== "redirecionado") return;
    expect(r.status).toBe(302);
    expect(r.erro).toContain("HTTP 302");
    expect(r.erro).not.toContain("169.254");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("sem resolvedor de DNS, o nome público passa (o fetch falha sozinho se não existir)", async () => {
    const { fetch, d } = deps(undefined, null);
    const r = await chamarDestino("https://hooks.exemplo.com.br/x", { method: "POST" }, d);
    expect(r.tipo).toBe("resposta");
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe("sandbox do projeto (e2e)", () => {
  it("a integration-sandbox passa, mesmo se o DNS dela parecer interno", async () => {
    const { fetch, d } = deps(undefined, interno);
    const r = await chamarDestino(`${SANDBOX}tok123/receber`, { method: "POST" }, d);
    expect(r.tipo).toBe("resposta");
    expect(fetch.mock.calls[0][0]).toBe(`${SANDBOX}tok123/receber`);
  });

  it("sair do prefixo com ../ não aproveita a liberação", async () => {
    expect(dentroDaLiberada(`${SANDBOX}../conexao`, SANDBOX)).toBe(false);
    expect(dentroDaLiberada(`${SANDBOX}%2e%2e/conexao`, SANDBOX)).toBe(false);
    expect(dentroDaLiberada(`${SANDBOX}tok/erp/eventos`, SANDBOX)).toBe(true);
    expect(dentroDaLiberada(`${SANDBOX}tok`, undefined)).toBe(false);
    const r = await conferirDestino(`${SANDBOX}../conexao`, { resolverDns: interno, urlLiberada: SANDBOX });
    expect(r.ok).toBe(false);
  });
});

describe("falhaSemResposta: a fila de tentativas do webhook", () => {
  it("http:// recusado pelo texto é definitivo: não volta a tentar 6 vezes", async () => {
    const { d } = deps();
    const chamada = await chamarDestino("http://hooks.exemplo.com.br/x", { method: "POST" }, d);
    if (chamada.tipo === "resposta") throw new Error("devia recusar");
    expect(falhaSemResposta(chamada)).toEqual({
      ok: false, status_code: null, resposta: null, erro: "Destino recusado. Só endereço https:// é aceito.", definitivo: true,
    });
  });

  it("recusa pelo DNS não é definitiva: o DNS pode mudar", async () => {
    const { d } = deps(undefined, interno);
    const chamada = await chamarDestino("https://hooks.exemplo.com.br/x", { method: "POST" }, d);
    if (chamada.tipo === "resposta") throw new Error("devia recusar");
    expect(falhaSemResposta(chamada)).toEqual({
      ok: false, status_code: null, resposta: null, erro: ERRO_REDE_INTERNA, definitivo: false,
    });
  });

  it("redirecionado segue a fila normal, com o status do destino", () => {
    const r = falhaSemResposta({ tipo: "redirecionado", status: 301, erro: "redirecionou" });
    expect(r).toEqual({ ok: false, status_code: 301, resposta: null, erro: "redirecionou", definitivo: false });
  });
});

describe("erroDeRede: o erro cru do runtime não vai para a tela", () => {
  it("falha de rede vira frase em português, sem IP nem porta", () => {
    const cru = new TypeError("error sending request for url (https://10.0.0.7:5432/): Connection refused (os error 111)");
    const erro = erroDeRede(cru, 10_000);
    expect(erro).toBe("Falha de rede ao chamar o destino");
    expect(erro).not.toContain("10.0.0.7");
    expect(erro).not.toContain("refused");
  });

  it("tempo esgotado diz o limite", () => {
    expect(erroDeRede(new DOMException("The signal has been aborted", "TimeoutError"), 10_000)).toBe("O destino não respondeu em 10 s");
    expect(erroDeRede("request timed out", 5_000)).toBe("O destino não respondeu em 5 s");
  });
});

describe("recusadaPelaRede: Ver o que foi enviado", () => {
  it("reconhece as recusas da regra de rede e nada mais", async () => {
    const { d } = deps();
    const chamada = await chamarDestino("https://127.0.0.1/", { method: "POST" }, d);
    if (chamada.tipo !== "recusado") throw new Error("devia recusar");
    expect(recusadaPelaRede(chamada.erro)).toBe(true);
    expect(recusadaPelaRede(ERRO_REDE_INTERNA)).toBe(true);
    expect(recusadaPelaRede("O destino respondeu HTTP 500")).toBe(false);
    expect(recusadaPelaRede("Destino apagado")).toBe(false);
    expect(recusadaPelaRede(null)).toBe(false);
    expect(recusadaPelaRede(undefined)).toBe(false);
  });
});

describe("as functions usam a regra antes do fetch (regressão SEG-8)", () => {
  const codigo = (f: string) => readFileSync(resolve(__dirname, `../../supabase/functions/${f}/index.ts`), "utf8");

  it("webhook-dispatcher: o envio FlowCRM e Painel passa por chamarDestino", () => {
    const fonte = codigo("webhook-dispatcher");
    expect(fonte).toMatch(/import \{ chamarDestino, [^}]*\} from "\.\.\/_shared\/destinoDeSaida\.ts"/);
    expect(fonte).toMatch(/chamarDestino\(destino\.url,/);
    expect(fonte).not.toMatch(/fetch\(destino\.url/);
  });

  it("webhook-dispatcher: recusa e redirecionamento saem por falhaSemResposta, que leva o definitivo", () => {
    const fonte = codigo("webhook-dispatcher");
    expect(fonte).toMatch(/if \(chamada\.tipo !== "resposta"\) return falhaSemResposta\(chamada\);/);
    // processar() só para de tentar quando o resultado diz definitivo.
    expect(fonte).toMatch(/resultado\.definitivo === true/);
  });

  it("webhook-dispatcher: o erro cru do runtime fica no log", () => {
    const fonte = codigo("webhook-dispatcher");
    expect(fonte).toMatch(/erro: erroDeRede\(err, TIMEOUT_MS\)/);
    expect(fonte).not.toMatch(/Falha de rede: \$\{msg/);
  });

  it("webhook-dispatcher: entrega recusada pela regra de rede não aparece como enviada", () => {
    const fonte = codigo("webhook-dispatcher");
    expect(fonte).toMatch(/NAO_SAIU\.includes\(ultimoErro\) \|\| recusadaPelaRede\(ultimoErro\)/);
    expect(fonte).toMatch(/const naoSaiu = nadaSaiu\(entrega\.last_error\);/);
  });

  it("erp-outbound: a URL do ERP passa por chamarDestino", () => {
    const fonte = codigo("erp-outbound");
    expect(fonte).toMatch(/import \{ chamarDestino \} from "\.\.\/_shared\/destinoDeSaida\.ts"/);
    expect(fonte).toMatch(/chamarDestino\(config\.outbound_url!,/);
    expect(fonte).not.toMatch(/fetch\(config\.outbound_url/);
    // Recusa no Testar volta como erro claro (400), sem o "O destino não aceitou".
    expect(fonte).toMatch(/if \(result\.recusado\) return json\(\{ error: result\.error \}, 400\);/);
    expect(fonte).toMatch(/if \(result\.redirecionado\) return json\(\{ error: result\.error \}, 502\);/);
    // O erro cru do runtime não volta para a tela.
    expect(fonte).not.toMatch(/error: err instanceof Error \? err\.message/);
  });
});
