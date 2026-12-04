import { describe, it, expect, vi } from "vitest";
import {
  HTML_SEM_ORIGEM, VALIDADE_ESTADO_MS, conferirEstado, credenciaisDoCofre, enderecoDeVolta, finalizar, gerarState, iniciar, lerVolta,
  origemPermitida, origensAceitas, origensDaLista, processarVolta, servicoDaConexao, trocarCodigo, urlDeAutorizacao, urlDeVolta,
  type EstadoGravado, type FetchLike, type OauthDoSistema, type PortasFinalizar, type PortasIniciar, type PortasVolta,
  type SistemaComOauth,
} from "../../supabase/functions/_shared/conexaoOauth";
import bling from "../../supabase/functions/_shared/sistemas/bling.json";

const ORG = "11111111-1111-4111-8111-111111111111";
const OUTRA_ORG = "22222222-2222-4222-8222-222222222222";
const USER = "33333333-3333-4333-8333-333333333333";
const OUTRO_USER = "44444444-4444-4444-8444-444444444444";
const FERRAMENTA = "abcdef01-2345-4678-9abc-def012345678";
const AGORA = Date.parse("2026-11-06T12:00:00.000Z");
const STATE = "A".repeat(43);
const ORIGEM = "https://meu-crm.lovable.app";

const OAUTH = bling.oauth as unknown as OauthDoSistema;
const BLING: SistemaComOauth = { id: "bling", nome: "Bling", oauth: OAUTH };
// Sem segredo do projeto: só o SUPABASE_URL automático. O endereço do app vem
// da porta appUrl (RPC app_url) e o aplicativo, do cofre da org.
const SUPABASE_URL = "https://abcdefgh.supabase.co";
const VOLTA = `${SUPABASE_URL}/functions/v1/conexao-oauth`;
const ENV: Record<string, string> = { SUPABASE_URL };
const CREDS = { client_id: "cid-123", client_secret: "csecret-xyz" };
const appUrl = async () => ORIGEM;

function fetchFalso(status: number, corpo: unknown) {
  return vi.fn<FetchLike>(async () => ({
    status, ok: status >= 200 && status < 300,
    text: async () => (typeof corpo === "string" ? corpo : JSON.stringify(corpo)),
  }));
}

const TOKENS = { access_token: "AT-segredo", refresh_token: "RT-segredo", expires_in: 21600, token_type: "Bearer" };

describe("origem permitida (app_url gravado, ou a lista opcional)", () => {
  it("sem lista, aceita só a origem igual ao app_url gravado", () => {
    expect(origemPermitida(`${ORIGEM}/integracoes?x=1`, { appUrl: ORIGEM })).toBe(ORIGEM);
    expect(origemPermitida("https://MEU-CRM.Lovable.APP", { appUrl: `${ORIGEM}/` })).toBe(ORIGEM);
    expect(origemPermitida("https://outro.lovable.app", { appUrl: ORIGEM })).toBeNull();
    expect(origemPermitida("https://id-preview--abc.lovable.app", { appUrl: ORIGEM })).toBeNull();
    expect(origemPermitida(`${ORIGEM}.evil.com`, { appUrl: ORIGEM })).toBeNull();
  });

  it("sem app_url (ou com um que não é https limpo), ninguém passa", () => {
    for (const appUrl of ["", null, undefined, "http://meu-crm.lovable.app", "https://evil.com@meu-crm.lovable.app", "lixo"]) {
      expect(origemPermitida(ORIGEM, { appUrl }), String(appUrl)).toBeNull();
      expect(origensAceitas({ appUrl })).toEqual([]);
    }
  });

  it("a lista, quando existe, vence o app_url", () => {
    expect(origensAceitas({ extras: "https://crm.cliente.com.br", appUrl: ORIGEM })).toEqual(["https://crm.cliente.com.br"]);
    expect(origemPermitida(ORIGEM, { extras: "https://crm.cliente.com.br", appUrl: ORIGEM })).toBeNull();
    expect(origemPermitida("https://crm.cliente.com.br", { extras: "https://crm.cliente.com.br", appUrl: ORIGEM })).toBe("https://crm.cliente.com.br");
    // Lista só com itens inválidos vale como sem lista.
    expect(origensAceitas({ extras: " , http://a.com", appUrl: ORIGEM })).toEqual([ORIGEM]);
  });

  const LISTA = { extras: ORIGEM };

  it("aceita a origem exata da lista e normaliza o que vem do app", () => {
    expect(origemPermitida(ORIGEM, LISTA)).toBe(ORIGEM);
    expect(origemPermitida(`${ORIGEM}/integracoes?x=1`, LISTA)).toBe(ORIGEM);
    expect(origemPermitida(`${ORIGEM}/`, LISTA)).toBe(ORIGEM);
    expect(origemPermitida("https://MEU-CRM.Lovable.APP", LISTA)).toBe(ORIGEM);
  });

  it("normaliza a lista: espaços, maiúsculas, barra no fim e caminho", () => {
    const extras = "  HTTPS://Meu-CRM.lovable.app/ ,https://id-preview--abc.lovable.app ,, https://crm.cliente.com.br/qualquer ";
    expect(origensDaLista(extras)).toEqual([ORIGEM, "https://id-preview--abc.lovable.app", "https://crm.cliente.com.br"]);
    expect(origemPermitida(ORIGEM, { extras })).toBe(ORIGEM);
    expect(origemPermitida("https://id-preview--abc.lovable.app", { extras })).toBe("https://id-preview--abc.lovable.app");
    expect(origemPermitida("https://crm.cliente.com.br", { extras })).toBe("https://crm.cliente.com.br");
  });

  it("recusa o app próprio em *.lovable.app com a lista vazia ou com outra origem nela", () => {
    expect(origemPermitida("https://evil.lovable.app")).toBeNull();
    expect(origemPermitida("https://evil.lovable.app", { extras: "" })).toBeNull();
    expect(origemPermitida("https://evil.lovable.app", { extras: "   " })).toBeNull();
    expect(origemPermitida("https://evil.lovable.app", LISTA)).toBeNull();
    expect(origemPermitida("https://abc123.lovableproject.com", LISTA)).toBeNull();
    expect(origemPermitida(ORIGEM)).toBeNull();
  });

  it("recusa o que parece a origem da lista mas não é", () => {
    expect(origemPermitida(`${ORIGEM}.evil.com`, LISTA)).toBeNull();
    expect(origemPermitida("https://x.meu-crm.lovable.app", LISTA)).toBeNull();
    expect(origemPermitida(`${ORIGEM}:8443`, LISTA)).toBeNull();
    expect(origemPermitida("http://meu-crm.lovable.app", { extras: "http://meu-crm.lovable.app" })).toBeNull();
    expect(origemPermitida("https://evil.com/meu-crm.lovable.app", LISTA)).toBeNull();
  });

  it("recusa @, barra invertida e espaço, no pedido e na lista", () => {
    expect(origemPermitida(`https://evil.com@meu-crm.lovable.app`, LISTA)).toBeNull();
    expect(origemPermitida(`${ORIGEM}@evil.com`, LISTA)).toBeNull();
    expect(origemPermitida(`${ORIGEM}\\evil.com`, LISTA)).toBeNull();
    expect(origemPermitida(` ${ORIGEM}`, LISTA)).toBeNull();
    expect(origensDaLista("https://evil.com@meu-crm.lovable.app, https://a\\b.com")).toEqual([]);
  });

  it("localhost só com a variável, e só localhost", () => {
    expect(origemPermitida("http://localhost:8080", LISTA)).toBeNull();
    expect(origemPermitida("http://localhost:8080", { extras: "http://localhost:8080" })).toBeNull();
    expect(origemPermitida("http://localhost:8080", { permitirLocalhost: true })).toBe("http://localhost:8080");
    expect(origemPermitida("http://localhost:8080", { appUrl: "http://localhost:8080" })).toBeNull();
    expect(origemPermitida("http://127.0.0.1:8080", { permitirLocalhost: true })).toBeNull();
    expect(origemPermitida("http://localhost.evil.com:8080", { permitirLocalhost: true })).toBeNull();
  });

  it("recusa o que não é endereço", () => {
    expect(origemPermitida("javascript:alert(1)", LISTA)).toBeNull();
    expect(origemPermitida("//meu-crm.lovable.app", LISTA)).toBeNull();
    expect(origemPermitida(undefined, LISTA)).toBeNull();
    expect(origemPermitida(123, LISTA)).toBeNull();
  });
});

describe("ida: state e URL de autorização", () => {
  it("state tem 43 caracteres seguros para URL e muda a cada vez", () => {
    const a = gerarState();
    const b = gerarState();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(b);
  });

  it("monta a URL do Bling com response_type, client_id, state e redirect_uri (sem scope: valem os do cadastro)", () => {
    const url = new URL(urlDeAutorizacao({ oauth: OAUTH, clientId: "cid-123", state: STATE, redirectUri: VOLTA }));
    expect(`${url.origin}${url.pathname}`).toBe("https://www.bling.com.br/Api/v3/oauth/authorize");
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("client_id")).toBe("cid-123");
    expect(url.searchParams.get("state")).toBe(STATE);
    expect(url.searchParams.get("redirect_uri")).toBe(VOLTA);
    expect(url.searchParams.has("scope")).toBe(false);
    expect(url.searchParams.has("client_secret")).toBe(false);
  });

  it("cartão com escopos manda scope; parâmetros extras só da lista fechada", () => {
    const oauth: OauthDoSistema = {
      authorize_url: "https://contas.exemplo.com/oauth/authorize", token_url: "https://contas.exemplo.com/oauth/token",
      escopos: " contatos.ler produtos.ler ", parametros: { access_type: "offline", prompt: "consent" },
    };
    const url = new URL(urlDeAutorizacao({ oauth, clientId: "cid-123", state: STATE, redirectUri: VOLTA }));
    expect(url.searchParams.get("scope")).toBe("contatos.ler produtos.ler");
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.get("prompt")).toBe("consent");
    expect([...url.searchParams.keys()].sort()).toEqual(["access_type", "client_id", "prompt", "redirect_uri", "response_type", "scope", "state"]);
  });

  it("parâmetros fora da lista e a query do authorize_url nunca trocam state, client_id, redirect_uri nem response_type", () => {
    const oauth = {
      authorize_url: "https://contas.exemplo.com/oauth/authorize?state=do-atacante&redirect_uri=https%3A%2F%2Fevil.com&scope=tudo",
      token_url: "https://contas.exemplo.com/oauth/token",
      parametros: { state: "x", client_id: "y", redirect_uri: "https://evil.com", response_type: "token", access_type: "online", prompt: "none", outro: "z" },
    } as unknown as OauthDoSistema;
    const url = new URL(urlDeAutorizacao({ oauth, clientId: "cid-123", state: STATE, redirectUri: VOLTA }));
    expect(url.searchParams.getAll("state")).toEqual([STATE]);
    expect(url.searchParams.getAll("client_id")).toEqual(["cid-123"]);
    expect(url.searchParams.getAll("redirect_uri")).toEqual([VOLTA]);
    expect(url.searchParams.getAll("response_type")).toEqual(["code"]);
    expect(url.searchParams.has("scope")).toBe(false);
    for (const k of ["access_type", "prompt", "outro"]) expect(url.searchParams.has(k), k).toBe(false);
  });

  it("link de volta = SUPABASE_URL + /functions/v1/conexao-oauth, só https", () => {
    expect(enderecoDeVolta(SUPABASE_URL)).toBe(VOLTA);
    expect(enderecoDeVolta(`${SUPABASE_URL}/`)).toBe(VOLTA);
    for (const ruim of [undefined, null, "", "http://abcdefgh.supabase.co", "https://u:s@abcdefgh.supabase.co", "lixo"]) expect(enderecoDeVolta(ruim), String(ruim)).toBeNull();
  });

  it("credenciais do cofre: só com client_id e client_secret, sem lançar", () => {
    expect(credenciaisDoCofre(JSON.stringify({ client_id: " cid-123 ", client_secret: "csecret-xyz\n", refresh_token: "x" }))).toEqual(CREDS);
    for (const ruim of [null, "", "lixo", "[]", "null", JSON.stringify({ client_id: "a" }), JSON.stringify({ client_id: "a", client_secret: " " }), JSON.stringify({ client_id: 1, client_secret: "b" }), JSON.stringify({ desconectada: true })]) {
      expect(credenciaisDoCofre(ruim), String(ruim)).toBeNull();
    }
  });

  it("serviço do cofre usa os 8 primeiros hex do id", () => {
    expect(servicoDaConexao(FERRAMENTA)).toBe("conexao_abcdef01");
    expect(servicoDaConexao(FERRAMENTA.toUpperCase())).toBe("conexao_abcdef01");
    expect(() => servicoDaConexao("x")).toThrow();
  });
});

function portasIniciar(over: Partial<PortasIniciar> = {}) {
  const gravados: unknown[] = [];
  const apagados: string[] = [];
  const p: PortasIniciar = {
    agoraMs: AGORA,
    env: (n) => ENV[n],
    appUrl,
    lerCredenciaisDoApp: async () => CREDS,
    adminLogado: async () => ({ userId: USER, orgId: ORG }),
    lerConexao: async (id, org) => (id === FERRAMENTA && org === ORG ? { id, org_id: ORG, sistema: "bling" } : null),
    sistemaOauth: (s) => (s === "bling" ? BLING : null),
    apagarEstadosVencidos: async (antes) => { apagados.push(antes); },
    gravarEstado: async (e) => { gravados.push(e); return true; },
    gerarState: () => STATE,
    ...over,
  };
  return { p, gravados, apagados };
}

describe("iniciar", () => {
  it("grava o estado, apaga os vencidos e devolve a URL com o client_id do cofre da org e o link de volta", async () => {
    const lerCredenciaisDoApp = vi.fn(async () => CREDS);
    const { p, gravados, apagados } = portasIniciar({ lerCredenciaisDoApp });
    const r = await iniciar({ ferramenta_id: FERRAMENTA, app_origin: `${ORIGEM}/x` }, p);
    expect(r.status).toBe(200);
    const url = new URL(r.corpo.ok ? r.corpo.url : "https://x");
    expect(url.searchParams.get("state")).toBe(STATE);
    expect(url.searchParams.get("client_id")).toBe("cid-123");
    expect(url.searchParams.get("redirect_uri")).toBe(VOLTA);
    expect(lerCredenciaisDoApp).toHaveBeenCalledWith(ORG, "conexao_abcdef01");
    expect(gravados).toEqual([{ state: STATE, org_id: ORG, ferramenta_id: FERRAMENTA, user_id: USER, app_origin: ORIGEM }]);
    expect(apagados).toEqual([new Date(AGORA - VALIDADE_ESTADO_MS).toISOString()]);
    // O segredo do aplicativo nunca vai na URL, no estado nem na resposta.
    expect(JSON.stringify([r, gravados])).not.toContain("csecret-xyz");
  });

  it("sem Client ID e Client Secret no cofre: sem_aplicativo, sem gravar estado", async () => {
    const { p, gravados } = portasIniciar({ lerCredenciaisDoApp: async () => null });
    const r = await iniciar({ ferramenta_id: FERRAMENTA, app_origin: ORIGEM }, p);
    expect(r.status).toBe(400);
    expect(r.corpo).toMatchObject({ ok: false, motivo: "sem_aplicativo" });
    expect(r.corpo.ok === false ? r.corpo.erro : "").toMatch(/Client ID e o Client Secret.*Bling/);
    expect(gravados).toHaveLength(0);
  });

  it("cofre fora do ar: 500 sem motivo, sem gravar estado", async () => {
    const { p, gravados } = portasIniciar({ lerCredenciaisDoApp: async () => { throw new Error("banco"); } });
    const r = await iniciar({ ferramenta_id: FERRAMENTA, app_origin: ORIGEM }, p);
    expect(r).toMatchObject({ status: 500, corpo: { ok: false } });
    expect(r.corpo).not.toHaveProperty("motivo");
    expect(gravados).toHaveLength(0);
  });

  it("origem diferente do app_url (prévia, outro domínio) ou sem app_url gravado: sem_endereco, sem gravar estado nem ler o cofre", async () => {
    const casos: Array<[string, () => Promise<string>]> = [
      ["https://id-preview--abc.lovable.app", appUrl],
      ["https://crm.outro.com.br", appUrl],
      [ORIGEM, async () => ""],
      [ORIGEM, async () => { throw new Error("rpc"); }],
    ];
    for (const [app_origin, porta] of casos) {
      const lerCredenciaisDoApp = vi.fn(async () => CREDS);
      const { p, gravados } = portasIniciar({ appUrl: porta, lerCredenciaisDoApp });
      const r = await iniciar({ ferramenta_id: FERRAMENTA, app_origin }, p);
      expect(r.status, app_origin).toBe(400);
      expect(r.corpo).toMatchObject({ ok: false, motivo: "sem_endereco" });
      expect(gravados).toHaveLength(0);
      expect(lerCredenciaisDoApp).not.toHaveBeenCalled();
    }
  });

  it("APP_ORIGENS_PERMITIDAS é opcional e, quando existe, vence o app_url", async () => {
    const env = (n: string) => ({ ...ENV, APP_ORIGENS_PERMITIDAS: "https://crm.cliente.com.br" } as Record<string, string>)[n];
    const naLista = portasIniciar({ env });
    expect((await iniciar({ ferramenta_id: FERRAMENTA, app_origin: "https://crm.cliente.com.br" }, naLista.p)).status).toBe(200);
    const foraDaLista = portasIniciar({ env });
    expect((await iniciar({ ferramenta_id: FERRAMENTA, app_origin: ORIGEM }, foraDaLista.p)).corpo).toMatchObject({ motivo: "sem_endereco" });
  });

  it("sem SUPABASE_URL não há link de volta: 500, sem gravar estado", async () => {
    const { p, gravados } = portasIniciar({ env: () => undefined });
    expect((await iniciar({ ferramenta_id: FERRAMENTA, app_origin: ORIGEM }, p)).status).toBe(500);
    expect(gravados).toHaveLength(0);
  });

  it("recusa quem não é admin", async () => {
    const { p, gravados } = portasIniciar({ adminLogado: async () => null });
    const r = await iniciar({ ferramenta_id: FERRAMENTA, app_origin: ORIGEM }, p);
    expect(r.status).toBe(403);
    expect(gravados).toHaveLength(0);
  });

  it("recusa conexão de outra org e origem fora do endereço do app", async () => {
    const outra = portasIniciar({ adminLogado: async () => ({ userId: USER, orgId: OUTRA_ORG }) });
    expect((await iniciar({ ferramenta_id: FERRAMENTA, app_origin: ORIGEM }, outra.p)).status).toBe(404);
    const ruim = portasIniciar();
    expect((await iniciar({ ferramenta_id: FERRAMENTA, app_origin: "https://x.lovable.app.evil.com" }, ruim.p)).status).toBe(400);
    expect(ruim.gravados).toHaveLength(0);
  });

  it("recusa sistema sem oauth", async () => {
    const semOauth = portasIniciar({ lerConexao: async (id) => ({ id, org_id: ORG, sistema: "omie" }) });
    expect((await iniciar({ ferramenta_id: FERRAMENTA, app_origin: ORIGEM }, semOauth.p)).status).toBe(400);
    expect(semOauth.gravados).toHaveLength(0);
  });

  it("app próprio em *.lovable.app: sem_endereco, sem gravar estado", async () => {
    const { p, gravados } = portasIniciar();
    const r = await iniciar({ ferramenta_id: FERRAMENTA, app_origin: "https://evil.lovable.app" }, p);
    expect(r.corpo).toMatchObject({ ok: false, motivo: "sem_endereco" });
    expect(gravados).toHaveLength(0);
  });
});

describe("conferir o estado", () => {
  const estado: EstadoGravado = {
    state: STATE, org_id: ORG, ferramenta_id: FERRAMENTA, user_id: USER, app_origin: ORIGEM,
    created_at: new Date(AGORA - 60_000).toISOString(),
  };
  const conexao = { id: FERRAMENTA, org_id: ORG, sistema: "bling" };

  it("aceita estado novo da mesma org", () => {
    expect(conferirEstado(estado, conexao, AGORA)).toEqual({ ok: true });
  });
  it("recusa estado vencido ou desconhecido", () => {
    const velho = { ...estado, created_at: new Date(AGORA - VALIDADE_ESTADO_MS - 1).toISOString() };
    expect(conferirEstado(velho, conexao, AGORA)).toEqual({ ok: false, motivo: "expirou" });
    expect(conferirEstado(null, conexao, AGORA)).toEqual({ ok: false, motivo: "expirou" });
  });
  it("recusa conexão de outra org", () => {
    expect(conferirEstado(estado, { ...conexao, org_id: OUTRA_ORG }, AGORA)).toEqual({ ok: false, motivo: "outro" });
    expect(conferirEstado(estado, null, AGORA)).toEqual({ ok: false, motivo: "outro" });
  });
  it("lê access_denied como recusa", () => {
    expect(lerVolta(new URLSearchParams("error=access_denied&state=s"))).toEqual({ tipo: "erro", motivo: "recusou", state: "s" });
    expect(lerVolta(new URLSearchParams("error=server_error&state=s"))).toEqual({ tipo: "erro", motivo: "outro", state: "s" });
  });
});

describe("troca do código", () => {
  it("credenciais_em header (Bling): Basic, enable-jwt e o Accept do cartão no header; grant_type, code e redirect_uri no corpo", async () => {
    const f = fetchFalso(200, TOKENS);
    const r = await trocarCodigo({ oauth: OAUTH, clientId: "cid-123", clientSecret: "csecret-xyz", code: "COD-1", redirectUri: VOLTA, agoraMs: AGORA, fetch: f });
    expect(r.ok).toBe(true);
    expect(f).toHaveBeenCalledTimes(1);
    const [url, init] = f.mock.calls[0];
    expect(url).toBe("https://api.bling.com.br/Api/v3/oauth/token");
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toBe(`Basic ${btoa("cid-123:csecret-xyz")}`);
    expect(init.headers["enable-jwt"]).toBe("1");
    expect(init.headers.Accept).toBe("1.0");
    expect(init.headers["Content-Type"]).toBe("application/x-www-form-urlencoded");
    const corpo = new URLSearchParams(init.body);
    expect([...corpo.keys()].sort()).toEqual(["code", "grant_type", "redirect_uri"]);
    expect(corpo.get("grant_type")).toBe("authorization_code");
    expect(corpo.get("code")).toBe("COD-1");
    expect(corpo.get("redirect_uri")).toBe(VOLTA);
    expect(init.body).not.toContain("cid-123");
    expect(init.body).not.toContain("csecret");
  });

  it("credenciais_em corpo (ou sem dizer, como no executor): client_id e client_secret no corpo, sem Basic, Accept padrão", async () => {
    for (const credenciais_em of ["corpo", undefined] as const) {
      const oauth: OauthDoSistema = { authorize_url: "https://contas.exemplo.com/oauth/authorize", token_url: "https://contas.exemplo.com/oauth/token", credenciais_em };
      const f = fetchFalso(200, TOKENS);
      expect((await trocarCodigo({ oauth, clientId: "cid-123", clientSecret: "csecret-xyz", code: "COD-1", redirectUri: VOLTA, agoraMs: AGORA, fetch: f })).ok).toBe(true);
      const [url, init] = f.mock.calls[0];
      expect(url).toBe("https://contas.exemplo.com/oauth/token");
      expect(init.headers).not.toHaveProperty("Authorization");
      expect(init.headers.Accept).toBe("application/json");
      expect(Object.fromEntries(new URLSearchParams(init.body))).toEqual({
        grant_type: "authorization_code", code: "COD-1", redirect_uri: VOLTA, client_id: "cid-123", client_secret: "csecret-xyz",
      });
    }
  });

  it("devolve só os tokens, com expira_em = agora + expires_in - 60 s (o finalizar junta o aplicativo)", async () => {
    const r = await trocarCodigo({ oauth: OAUTH, clientId: "cid-123", clientSecret: "csecret-xyz", code: "C", redirectUri: VOLTA, agoraMs: AGORA, fetch: fetchFalso(200, TOKENS) });
    expect(r).toEqual({
      ok: true,
      segredo: {
        refresh_token: "RT-segredo", access_token: "AT-segredo",
        expira_em: new Date(AGORA + (21600 - 60) * 1000).toISOString(),
      },
    });
    expect(JSON.stringify(r)).not.toMatch(/cid-123|csecret-xyz/);
  });

  it("invalid_grant (código vencido ou já usado) vira expirou, como texto ou como error.type", async () => {
    const base = { oauth: OAUTH, clientId: "a", clientSecret: "b", code: "c", redirectUri: VOLTA, agoraMs: AGORA };
    expect(await trocarCodigo({ ...base, fetch: fetchFalso(400, { error: "invalid_grant" }) })).toEqual({ ok: false, motivo: "expirou" });
    expect(await trocarCodigo({ ...base, fetch: fetchFalso(400, { error: { type: "invalid_grant", description: "x" } }) })).toEqual({ ok: false, motivo: "expirou" });
  });

  it("invalid_grant em maiúsculas (o Bling escreve os códigos assim) também vira expirou", async () => {
    const base = { oauth: OAUTH, clientId: "a", clientSecret: "b", code: "c", redirectUri: VOLTA, agoraMs: AGORA };
    expect(await trocarCodigo({ ...base, fetch: fetchFalso(400, { error: { type: "INVALID_GRANT", description: "x" } }) })).toEqual({ ok: false, motivo: "expirou" });
    expect(await trocarCodigo({ ...base, fetch: fetchFalso(400, { error: "Invalid_Grant" }) })).toEqual({ ok: false, motivo: "expirou" });
  });

  it("400, 401 e 403 sem invalid_grant viram credenciais_recusadas; resposta sem refresh_token, erro de rede e lixo viram outro", async () => {
    const base = { oauth: OAUTH, clientId: "a", clientSecret: "b", code: "c", redirectUri: VOLTA, agoraMs: AGORA };
    expect(await trocarCodigo({ ...base, fetch: fetchFalso(400, { error: "invalid_client" }) })).toEqual({ ok: false, motivo: "credenciais_recusadas" });
    expect(await trocarCodigo({ ...base, fetch: fetchFalso(400, "<html>erro</html>") })).toEqual({ ok: false, motivo: "credenciais_recusadas" });
    expect(await trocarCodigo({ ...base, fetch: fetchFalso(401, "") })).toEqual({ ok: false, motivo: "credenciais_recusadas" });
    expect(await trocarCodigo({ ...base, fetch: fetchFalso(403, "") })).toEqual({ ok: false, motivo: "credenciais_recusadas" });
    expect(await trocarCodigo({ ...base, fetch: fetchFalso(200, { access_token: "x", expires_in: 21600 }) })).toEqual({ ok: false, motivo: "outro" });
    expect(await trocarCodigo({ ...base, fetch: fetchFalso(200, "<html>") })).toEqual({ ok: false, motivo: "outro" });
    expect(await trocarCodigo({ ...base, fetch: fetchFalso(500, "{}") })).toEqual({ ok: false, motivo: "outro" });
    expect(await trocarCodigo({ ...base, fetch: vi.fn<FetchLike>(async () => { throw new Error("rede"); }) })).toEqual({ ok: false, motivo: "outro" });
  });
});

describe("URL de volta", () => {
  it("leva ferramenta_id e oauth_state e oauth_code, ou erro", () => {
    expect(urlDeVolta(ORIGEM, FERRAMENTA, { state: STATE, code: "COD-1" }))
      .toBe(`${ORIGEM}/integracoes/conectar?ferramenta_id=${FERRAMENTA}&oauth_state=${STATE}&oauth_code=COD-1`);
    expect(urlDeVolta(ORIGEM, FERRAMENTA, { erro: "recusou" })).toBe(`${ORIGEM}/integracoes/conectar?ferramenta_id=${FERRAMENTA}&erro=recusou`);
  });

  it("codifica o código na URL", () => {
    const url = new URL(urlDeVolta(ORIGEM, FERRAMENTA, { state: STATE, code: "a&b=c#d" }));
    expect(url.searchParams.get("oauth_code")).toBe("a&b=c#d");
    expect(url.searchParams.get("ferramenta_id")).toBe(FERRAMENTA);
  });
});

// Banco falso: estados e o que foi gravado (para provar que a volta não grava).
function bancoFalso(estadoInicial?: Partial<EstadoGravado>) {
  const estados = new Map<string, EstadoGravado>();
  estados.set(STATE, {
    state: STATE, org_id: ORG, ferramenta_id: FERRAMENTA, user_id: USER, app_origin: ORIGEM,
    created_at: new Date(AGORA - 30_000).toISOString(), ...estadoInicial,
  });
  return {
    estados,
    lerEstado: async (s: string) => (estados.has(s) ? { ...estados.get(s)! } : null),
  };
}

function portasVolta(estadoInicial?: Partial<EstadoGravado>, over: Partial<PortasVolta> = {}) {
  const banco = bancoFalso(estadoInicial);
  const p: PortasVolta = { agoraMs: AGORA, env: (n) => ENV[n], appUrl, lerEstado: banco.lerEstado, ...over };
  return { p, estados: banco.estados };
}

const SEGREDOS = ["AT-segredo", "RT-segredo", "csecret-xyz", "COD-1"];
function semSegredo(texto: string) {
  for (const s of SEGREDOS) expect(texto).not.toContain(s);
}

describe("volta (GET): só lê e redireciona", () => {
  it("leva state e code para o app e não apaga o estado", async () => {
    const { p, estados } = portasVolta();
    const antes = JSON.stringify([...estados]);
    const r = await processarVolta(new URLSearchParams({ code: "COD-1", state: STATE }), p);
    expect(r).toEqual({
      tipo: "redirecionar",
      location: `${ORIGEM}/integracoes/conectar?ferramenta_id=${FERRAMENTA}&oauth_state=${STATE}&oauth_code=COD-1`,
    });
    expect(JSON.stringify([...estados])).toBe(antes);
  });

  it("a porta da volta não tem como gravar, apagar nem trocar o código", () => {
    const { p } = portasVolta();
    expect(Object.keys(p).sort()).toEqual(["agoraMs", "appUrl", "env", "lerEstado"]);
  });

  it("estado vencido volta com erro=expirou, sem o código", async () => {
    const { p, estados } = portasVolta({ created_at: new Date(AGORA - VALIDADE_ESTADO_MS - 1000).toISOString() });
    const r = await processarVolta(new URLSearchParams({ code: "COD-1", state: STATE }), p);
    expect(r).toEqual({ tipo: "redirecionar", location: `${ORIGEM}/integracoes/conectar?ferramenta_id=${FERRAMENTA}&erro=expirou` });
    expect(estados.size).toBe(1);
  });

  it("estado desconhecido ou fora do formato responde a página curta", async () => {
    const { p } = portasVolta();
    const r1 = await processarVolta(new URLSearchParams({ code: "COD-1", state: "B".repeat(43) }), p);
    const r2 = await processarVolta(new URLSearchParams({ code: "COD-1", state: "curto" }), p);
    expect(r1).toEqual({ tipo: "html", status: 400, html: HTML_SEM_ORIGEM });
    expect(r2).toEqual({ tipo: "html", status: 400, html: HTML_SEM_ORIGEM });
    expect(HTML_SEM_ORIGEM).toContain("volte ao Flow CRM");
    expect(HTML_SEM_ORIGEM).not.toMatch(/[—–]/);
    semSegredo(HTML_SEM_ORIGEM);
  });

  it("access_denied volta com erro=recusou; erro do sistema e código ruim com erro=outro", async () => {
    const { p, estados } = portasVolta();
    expect(await processarVolta(new URLSearchParams({ error: "access_denied", state: STATE }), p))
      .toEqual({ tipo: "redirecionar", location: `${ORIGEM}/integracoes/conectar?ferramenta_id=${FERRAMENTA}&erro=recusou` });
    expect(await processarVolta(new URLSearchParams({ error: "server_error", state: STATE }), p))
      .toEqual({ tipo: "redirecionar", location: `${ORIGEM}/integracoes/conectar?ferramenta_id=${FERRAMENTA}&erro=outro` });
    expect(await processarVolta(new URLSearchParams({ code: "com espaço", state: STATE }), p))
      .toEqual({ tipo: "redirecionar", location: `${ORIGEM}/integracoes/conectar?ferramenta_id=${FERRAMENTA}&erro=outro` });
    expect(estados.size).toBe(1);
  });

  it("origem gravada que não é o app_url atual responde a página curta (o código não vai para ela)", async () => {
    for (const app_origin of ["https://x.lovable.app.evil.com", "https://evil.lovable.app"]) {
      const { p } = portasVolta({ app_origin });
      const r = await processarVolta(new URLSearchParams({ code: "COD-1", state: STATE }), p);
      expect(r).toEqual({ tipo: "html", status: 400, html: HTML_SEM_ORIGEM });
    }
    // O app_url mudou (ou sumiu) depois de começar: também não volta com o código.
    for (const atual of [async () => "https://crm.cliente.com.br", async () => "", async () => { throw new Error("rpc"); }]) {
      const mudou = portasVolta({}, { appUrl: atual });
      expect(await processarVolta(new URLSearchParams({ code: "COD-1", state: STATE }), mudou.p))
        .toEqual({ tipo: "html", status: 400, html: HTML_SEM_ORIGEM });
    }
    // A lista opcional vence: com ela, vale a lista.
    const lista = portasVolta({ app_origin: "https://crm.cliente.com.br" }, { env: (n) => ({ ...ENV, APP_ORIGENS_PERMITIDAS: "https://crm.cliente.com.br" } as Record<string, string>)[n] });
    expect(await processarVolta(new URLSearchParams({ code: "COD-1", state: STATE }), lista.p)).toMatchObject({ tipo: "redirecionar" });
  });

  it("a página curta não fala de um sistema só", () => {
    expect(HTML_SEM_ORIGEM).not.toMatch(/Bling|Omie|Tiny/);
  });
});

// Banco falso do finalizar, com o estado de uso único.
function portasFinalizar(over: Partial<PortasFinalizar> = {}, estadoInicial?: Partial<EstadoGravado>) {
  const banco = bancoFalso(estadoInicial);
  const cofre: { orgId: string; userId: string; servico: string; valor: string }[] = [];
  const ligados: Parameters<PortasFinalizar["gravarNaConexao"]>[0][] = [];
  const f = fetchFalso(200, TOKENS);
  const p: PortasFinalizar = {
    agoraMs: AGORA,
    env: (n) => ENV[n],
    fetch: f,
    lerCredenciaisDoApp: async () => CREDS,
    sistemaOauth: (s) => (s === "bling" ? BLING : null),
    adminLogado: async () => ({ userId: USER, orgId: ORG }),
    lerEstado: banco.lerEstado,
    consumirEstado: async ({ state, userId, orgId }) => {
      const e = banco.estados.get(state);
      if (!e || e.user_id !== userId || e.org_id !== orgId) return null;
      banco.estados.delete(state);
      return e;
    },
    lerConexao: async (id, org) => (id === FERRAMENTA && org === ORG ? { id, org_id: ORG, sistema: "bling" } : null),
    gravarNoCofre: async (c) => { cofre.push(c); return true; },
    gravarNaConexao: async (l) => { ligados.push(l); return true; },
    ...over,
  };
  return { p, cofre, ligados, f, estados: banco.estados };
}

const PEDIDO = { state: STATE, code: "COD-1" };

describe("finalizar (sessão do admin que começou)", () => {
  it("mesmo admin: apaga o estado, troca, grava no cofre da org (aplicativo + tokens) e liga a conexão zerando conferida_em", async () => {
    const lerCredenciaisDoApp = vi.fn(async () => CREDS);
    const { p, cofre, ligados, estados, f } = portasFinalizar({ lerCredenciaisDoApp });
    const r = await finalizar(PEDIDO, p);
    expect(r).toEqual({ status: 200, corpo: { ok: true } });
    semSegredo(JSON.stringify(r));
    expect(estados.size).toBe(0);
    expect(f).toHaveBeenCalledTimes(1);
    const [url, init] = f.mock.calls[0];
    expect(url).toBe("https://api.bling.com.br/Api/v3/oauth/token");
    expect(init.headers.Authorization).toBe(`Basic ${btoa("cid-123:csecret-xyz")}`);
    expect(init.headers["enable-jwt"]).toBe("1");
    expect(new URLSearchParams(init.body).get("code")).toBe("COD-1");
    expect(new URLSearchParams(init.body).get("redirect_uri")).toBe(VOLTA);
    expect(lerCredenciaisDoApp).toHaveBeenCalledWith(ORG, "conexao_abcdef01");
    expect(cofre).toHaveLength(1);
    expect(cofre[0]).toMatchObject({ orgId: ORG, userId: USER, servico: "conexao_abcdef01" });
    // Mescla: o aplicativo da empresa continua no cofre junto com os tokens
    // (o executor renova com ele).
    expect(JSON.parse(cofre[0].valor)).toEqual({
      client_id: "cid-123", client_secret: "csecret-xyz",
      refresh_token: "RT-segredo", access_token: "AT-segredo",
      expira_em: new Date(AGORA + 21540 * 1000).toISOString(),
    });
    expect(ligados).toEqual([{ ferramentaId: FERRAMENTA, orgId: ORG, mudancas: { segredo: "conexao_abcdef01", conferida_em: null } }]);
  });

  it("usa o aplicativo que está no cofre na hora de finalizar (outro admin pode ter colado) e grava esse", async () => {
    const novo = { client_id: "cid-novo", client_secret: "csecret-novo" };
    const { p, cofre, f } = portasFinalizar({ lerCredenciaisDoApp: async () => novo });
    expect((await finalizar(PEDIDO, p)).corpo).toEqual({ ok: true });
    expect(f.mock.calls[0][1].headers.Authorization).toBe(`Basic ${btoa("cid-novo:csecret-novo")}`);
    expect(JSON.parse(cofre[0].valor)).toMatchObject(novo);
  });

  it("sem o aplicativo no cofre: sem_aplicativo, sem chamar o sistema; cofre fora do ar: outro", async () => {
    const sem = portasFinalizar({ lerCredenciaisDoApp: async () => null });
    expect(await finalizar(PEDIDO, sem.p)).toEqual({ status: 200, corpo: { ok: false, motivo: "sem_aplicativo" } });
    expect(sem.f).not.toHaveBeenCalled();
    expect(sem.cofre).toHaveLength(0);
    const fora = portasFinalizar({ lerCredenciaisDoApp: async () => { throw new Error("banco csecret-xyz"); } });
    const r = await finalizar(PEDIDO, fora.p);
    expect(r).toEqual({ status: 500, corpo: { ok: false, motivo: "outro" } });
    expect(fora.f).not.toHaveBeenCalled();
  });

  it("sem SUPABASE_URL: outro, sem chamar o sistema", async () => {
    const { p, f } = portasFinalizar({ env: () => undefined });
    expect(await finalizar(PEDIDO, p)).toEqual({ status: 500, corpo: { ok: false, motivo: "outro" } });
    expect(f).not.toHaveBeenCalled();
  });

  it("segredo nunca vai para log, estado ou resposta, em nenhum caminho", async () => {
    const espioes = (["log", "info", "warn", "error", "debug"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    try {
      const respostas: unknown[] = [];
      const ini = portasIniciar();
      respostas.push(await iniciar({ ferramenta_id: FERRAMENTA, app_origin: ORIGEM }, ini.p));
      respostas.push(await iniciar({ ferramenta_id: FERRAMENTA, app_origin: "https://evil.com" }, ini.p));
      for (const fetch of [fetchFalso(200, TOKENS), fetchFalso(400, { error: "AT-segredo RT-segredo csecret-xyz COD-1" }), fetchFalso(500, "csecret-xyz")]) {
        respostas.push(await finalizar(PEDIDO, portasFinalizar({ fetch }).p));
      }
      respostas.push(await finalizar(PEDIDO, portasFinalizar({ lerCredenciaisDoApp: async () => { throw new Error("csecret-xyz"); } }).p));
      const texto = JSON.stringify([respostas, ini.gravados]);
      semSegredo(texto);
      expect(texto).not.toContain("cid-123:");
      for (const e of espioes) for (const chamada of e.mock.calls) semSegredo(JSON.stringify(chamada));
    } finally {
      for (const e of espioes) e.mockRestore();
    }
  });

  it("outro usuário: recusa com outra_pessoa, não troca o código e não gasta o estado", async () => {
    const { p, f, cofre, ligados, estados } = portasFinalizar({ adminLogado: async () => ({ userId: OUTRO_USER, orgId: ORG }) });
    const r = await finalizar(PEDIDO, p);
    expect(r).toEqual({ status: 403, corpo: { ok: false, motivo: "outra_pessoa" } });
    expect(f).not.toHaveBeenCalled();
    expect(cofre).toHaveLength(0);
    expect(ligados).toHaveLength(0);
    expect(estados.size).toBe(1);
  });

  it("sem sessão de admin: recusa com outra_pessoa, sem ler nem trocar", async () => {
    const lerEstado = vi.fn(async () => null);
    const { p, f, estados } = portasFinalizar({ adminLogado: async () => null, lerEstado });
    expect(await finalizar(PEDIDO, p)).toEqual({ status: 403, corpo: { ok: false, motivo: "outra_pessoa" } });
    expect(lerEstado).not.toHaveBeenCalled();
    expect(f).not.toHaveBeenCalled();
    expect(estados.size).toBe(1);
  });

  it("de outra org: recusa, sem trocar", async () => {
    // Mesmo usuário, agora em outra org.
    const mudou = portasFinalizar({ adminLogado: async () => ({ userId: USER, orgId: OUTRA_ORG }) });
    expect(await finalizar(PEDIDO, mudou.p)).toEqual({ status: 403, corpo: { ok: false, motivo: "outro" } });
    expect(mudou.f).not.toHaveBeenCalled();
    expect(mudou.estados.size).toBe(1);
    // Estado gravado para uma conexão que não é da org.
    const conexaoAlheia = portasFinalizar({ lerConexao: async () => null });
    expect(await finalizar(PEDIDO, conexaoAlheia.p)).toEqual({ status: 200, corpo: { ok: false, motivo: "outro" } });
    expect(conexaoAlheia.f).not.toHaveBeenCalled();
    expect(conexaoAlheia.cofre).toHaveLength(0);
  });

  it("estado vencido: expirou, sem trocar", async () => {
    const { p, f, cofre } = portasFinalizar({}, { created_at: new Date(AGORA - VALIDADE_ESTADO_MS - 1).toISOString() });
    expect(await finalizar(PEDIDO, p)).toEqual({ status: 200, corpo: { ok: false, motivo: "expirou" } });
    expect(f).not.toHaveBeenCalled();
    expect(cofre).toHaveLength(0);
  });

  it("estado reusado: a segunda chamada dá expirou e não troca de novo", async () => {
    const { p, f, cofre } = portasFinalizar();
    expect((await finalizar(PEDIDO, p)).corpo).toEqual({ ok: true });
    expect(await finalizar(PEDIDO, p)).toEqual({ status: 200, corpo: { ok: false, motivo: "expirou" } });
    expect(f).toHaveBeenCalledTimes(1);
    expect(cofre).toHaveLength(1);
  });

  it("duas chamadas ao mesmo tempo: só uma troca", async () => {
    const { p, f, cofre } = portasFinalizar();
    const [a, b] = await Promise.all([finalizar(PEDIDO, p), finalizar(PEDIDO, p)]);
    expect([a.corpo.ok, b.corpo.ok].sort()).toEqual([false, true]);
    expect(f).toHaveBeenCalledTimes(1);
    expect(cofre).toHaveLength(1);
  });

  it("código vencido no sistema (invalid_grant): expirou, estado gasto, nada no cofre", async () => {
    const { p, cofre, ligados, estados } = portasFinalizar({ fetch: fetchFalso(400, { error: "invalid_grant" }) });
    const r = await finalizar(PEDIDO, p);
    expect(r).toEqual({ status: 200, corpo: { ok: false, motivo: "expirou" } });
    expect(estados.size).toBe(0);
    expect(cofre).toHaveLength(0);
    expect(ligados).toHaveLength(0);
  });

  it("aplicativo recusado pelo sistema (400/401/403): credenciais_recusadas, estado gasto, nada no cofre e nada vazado", async () => {
    const { p, cofre, ligados, estados } = portasFinalizar({ fetch: fetchFalso(400, { error: { description: "RT-segredo csecret-xyz COD-1" } }) });
    const r = await finalizar(PEDIDO, p);
    expect(r).toEqual({ status: 200, corpo: { ok: false, motivo: "credenciais_recusadas" } });
    semSegredo(JSON.stringify(r));
    expect(estados.size).toBe(0);
    expect(cofre).toHaveLength(0);
    expect(ligados).toHaveLength(0);
  });

  it("pedido sem state ou com código ruim não lê o banco", async () => {
    const lerEstado = vi.fn(async () => null);
    const { p, f } = portasFinalizar({ lerEstado });
    expect(await finalizar({ code: "COD-1" }, p)).toEqual({ status: 400, corpo: { ok: false, motivo: "expirou" } });
    expect(await finalizar({ state: "curto", code: "COD-1" }, p)).toEqual({ status: 400, corpo: { ok: false, motivo: "expirou" } });
    expect(await finalizar({ state: STATE }, p)).toEqual({ status: 400, corpo: { ok: false, motivo: "outro" } });
    expect(await finalizar({ state: STATE, code: "a b" }, p)).toEqual({ status: 400, corpo: { ok: false, motivo: "outro" } });
    expect(lerEstado).not.toHaveBeenCalled();
    expect(f).not.toHaveBeenCalled();
  });

  it("falha no cofre ou ao ligar a conexão vira outro; troca com erro de rede vira outro", async () => {
    const cofreFalha = portasFinalizar({ gravarNoCofre: async () => false });
    expect(await finalizar(PEDIDO, cofreFalha.p)).toEqual({ status: 500, corpo: { ok: false, motivo: "outro" } });
    expect(cofreFalha.ligados).toHaveLength(0);
    const ligarFalha = portasFinalizar({ gravarNaConexao: async () => false });
    expect(await finalizar(PEDIDO, ligarFalha.p)).toEqual({ status: 500, corpo: { ok: false, motivo: "outro" } });
    const rede = portasFinalizar({ fetch: vi.fn<FetchLike>(async () => { throw new Error("rede COD-1"); }) });
    const r = await finalizar(PEDIDO, rede.p);
    expect(r).toEqual({ status: 200, corpo: { ok: false, motivo: "outro" } });
    expect(rede.cofre).toHaveLength(0);
  });

  it("teto por org (E-1): o clique duplo gasta uma vaga só (a 2ª chamada não acha o estado)", async () => {
    const reservas = new Map<string, number>();
    const reservar = vi.fn(async (chave: string) => { reservas.set(chave, (reservas.get(chave) ?? 0) + 1); return true; });
    const { p, f } = portasFinalizar({ reservar });
    const [a, b] = await Promise.all([finalizar(PEDIDO, p), finalizar(PEDIDO, p)]);
    expect([a.corpo.ok, b.corpo.ok].filter(Boolean)).toHaveLength(1);
    expect(f).toHaveBeenCalledTimes(1);
    expect(reservas.get(`finalizar:${ORG}`)).toBe(1);
  });

  it("teto por org (E-1): 30 finalizar seguidos fazem no máximo 3 trocas; a recusa vem depois de gastar o estado", async () => {
    // Teto em memória com a mesma regra da RPC: até `max` por chave na janela.
    const reservas = new Map<string, number>();
    const reservar = vi.fn(async (chave: string, max: number) => {
      const n = reservas.get(chave) ?? 0;
      if (n >= max) return false;
      reservas.set(chave, n + 1);
      return true;
    });
    const { p, f, estados } = portasFinalizar({ reservar });
    const respostas = [];
    for (let i = 0; i < 30; i++) {
      const state = `S${String(i).padStart(2, "0")}${"x".repeat(40)}`;
      estados.set(state, { ...estados.get(STATE)!, state });
      respostas.push(await finalizar({ state, code: "COD-1" }, p));
    }
    expect(f).toHaveBeenCalledTimes(3);
    expect(respostas.filter((r) => r.corpo.ok)).toHaveLength(3);
    expect(respostas.slice(3).every((r) => r.status === 200 && r.corpo.ok === false && r.corpo.motivo === "outro")).toBe(true);
    expect(reservas.get(`finalizar:${ORG}`)).toBe(3);
    // Host do token_url com o teto do executor (10 por 60 s), uma vaga por troca.
    expect(reservar).toHaveBeenCalledWith("api.bling.com.br", 10, 60);
    expect(reservas.get("api.bling.com.br")).toBe(3);
    expect(reservar).toHaveBeenCalledWith(`finalizar:${ORG}`, 3, 600);
    // Todo estado que chegou ao teto foi gasto (uso único): sobra só o original, que ninguém usou.
    expect(estados.size).toBe(1);
  });

  it("teto do sistema cheio: outro, estado gasto, sem trocar; porta que lança segue sem teto", async () => {
    const cheio = portasFinalizar({ reservar: async (chave) => chave.startsWith("finalizar:") });
    expect(await finalizar(PEDIDO, cheio.p)).toEqual({ status: 200, corpo: { ok: false, motivo: "outro" } });
    expect(cheio.f).not.toHaveBeenCalled();
    expect(cheio.cofre).toHaveLength(0);
    const lanca = portasFinalizar({ reservar: async () => { throw new Error("rpc ausente"); } });
    expect((await finalizar(PEDIDO, lanca.p)).corpo).toEqual({ ok: true });
    expect(lanca.f).toHaveBeenCalledTimes(1);
  });

  it("DNS do token_url que aponta para endereço interno: outro, sem trocar; DNS público passa", async () => {
    const interno = portasFinalizar({ resolverDns: async (_h, tipo) => (tipo === "A" ? ["10.0.0.5"] : []) });
    expect(await finalizar(PEDIDO, interno.p)).toEqual({ status: 200, corpo: { ok: false, motivo: "outro" } });
    expect(interno.f).not.toHaveBeenCalled();
    const resolverDns = vi.fn(async (_h: string, tipo: "A" | "AAAA") => (tipo === "A" ? ["200.170.1.10"] : []));
    const publico = portasFinalizar({ resolverDns });
    expect((await finalizar(PEDIDO, publico.p)).corpo).toEqual({ ok: true });
    expect(resolverDns).toHaveBeenCalledWith("api.bling.com.br", "A");
  });
});
