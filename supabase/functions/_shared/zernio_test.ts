// deno test supabase/functions/_shared/zernio_test.ts
import { assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { extrairLista, registrarWebhook, verificarCredenciais, type Buscar } from "./zernio.ts";

type Opcoes = { method?: string; headers?: Record<string, string>; body?: string };

/** Um fetch de mentira: responde pela URL + método e guarda o que recebeu. */
function fetchFalso(respostas: Record<string, () => Response>) {
  const chamadas: { url: string; init: Opcoes }[] = [];
  const buscar = ((entrada: string | URL | Request, init?: Opcoes) => {
    const url = String(entrada);
    chamadas.push({ url, init: init ?? {} });
    const chave = `${init?.method ?? "GET"} ${url.split("?")[0]}`;
    const r = respostas[chave];
    if (!r) throw new Error(`sem resposta para ${chave}`);
    return Promise.resolve(r());
  }) as unknown as Buscar;
  return { buscar, chamadas };
}

const json = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });

const PERFIL = "64f1a2b3c4d5e6f7a8b9c0d1";
const PROFILES = "GET https://zernio.com/api/v1/profiles";
const ACCOUNTS = "GET https://zernio.com/api/v1/accounts";

Deno.test("credenciais: Profile ID fora do formato nem chega ao Zernio", async () => {
  const { buscar, chamadas } = fetchFalso({});
  const r = await verificarCredenciais(buscar, "sk_ok", "perfil-1");
  assertEquals(r.ok, false);
  if (!r.ok) assertStringIncludes(r.erro, "24 caracteres");
  assertEquals(chamadas.length, 0);
});

Deno.test("credenciais: chave recusada é erro de credencial, com a dica do painel", async () => {
  const { buscar, chamadas } = fetchFalso({ [PROFILES]: () => json({ error: "unauthorized" }, 401) });
  const r = await verificarCredenciais(buscar, "sk_errada", PERFIL);
  assertEquals(r.ok, false);
  if (!r.ok) {
    assertStringIncludes(r.erro, "recusou a API Key");
    assertEquals(r.status, 400);
  }
  // A chave vai no header, nunca na URL.
  assertEquals(chamadas[0].init.headers?.Authorization, "Bearer sk_errada");
});

Deno.test("credenciais: chave restrita sem o grupo e limite de chamadas têm mensagens próprias", async () => {
  const restrita = fetchFalso({ [PROFILES]: () => json({ error: "forbidden", type: "permission_error", required_group: "accounts" }, 403) });
  const r1 = await verificarCredenciais(restrita.buscar, "zrk_x", PERFIL);
  assertEquals(r1.ok, false);
  if (!r1.ok) assertStringIncludes(r1.erro, '"accounts"');

  const limite = fetchFalso({ [PROFILES]: () => new Response("{}", { status: 429, headers: { "Retry-After": "30" } }) });
  const r2 = await verificarCredenciais(limite.buscar, "sk_ok", PERFIL);
  assertEquals(r2.ok, false);
  if (!r2.ok) { assertEquals(r2.status, 429); assertStringIncludes(r2.erro, "30 s"); }
});

Deno.test("credenciais: profile de outra equipe é recusado antes de gravar qualquer coisa", async () => {
  const { buscar, chamadas } = fetchFalso({ [PROFILES]: () => json({ profiles: [{ _id: "aaaaaaaaaaaaaaaaaaaaaaaa" }] }) });
  const r = await verificarCredenciais(buscar, "sk_ok", PERFIL);
  assertEquals(r.ok, false);
  if (!r.ok) assertStringIncludes(r.erro, "não pertence");
  assertEquals(chamadas.length, 1);
});

Deno.test("credenciais aceitas: profile da equipe, e devolve quantas contas ele tem", async () => {
  const { buscar, chamadas } = fetchFalso({
    [PROFILES]: () => json({ profiles: [{ _id: PERFIL }] }),
    [ACCOUNTS]: () => json({ accounts: [{ _id: "a" }, { _id: "b" }] }),
  });
  const r = await verificarCredenciais(buscar, "sk_ok", PERFIL);
  assertEquals(r, { ok: true, contas: 2 });
  assertStringIncludes(chamadas[1].url, `profileId=${PERFIL}`);
});

Deno.test("credenciais: servidor fora vira 502, sem mensagem de credencial", async () => {
  const fora = fetchFalso({ [PROFILES]: () => json({}, 503) });
  const r = await verificarCredenciais(fora.buscar, "sk_ok", PERFIL);
  assertEquals(r.ok, false);
  if (!r.ok) assertEquals(r.status, 502);
});

const URL_CRM = "https://x.supabase.co/functions/v1/zernio-webhook";
const WEBHOOKS = "https://zernio.com/api/v1/webhooks/settings";

Deno.test("webhook: sem um nosso para o profile, cria (POST) limitado ao profile, com eventos e secret", async () => {
  const { buscar, chamadas } = fetchFalso({
    [`GET ${WEBHOOKS}`]: () => json({ webhooks: [{ _id: "w-outro", url: "https://outro.exemplo/hook" }] }),
    [`POST ${WEBHOOKS}`]: () => json({ ok: true }),
  });
  const r = await registrarWebhook(buscar, { api_key: "sk_ok", url: URL_CRM, secret: "s3cr3t", profile_id: PERFIL });
  assertEquals(r, { ok: true, atualizado: false });
  const corpo = JSON.parse(String(chamadas[1].init.body));
  assertEquals(corpo.url, URL_CRM);
  assertEquals(corpo.secret, "s3cr3t");
  assertEquals(corpo.profileIds, [PERFIL]);
  assertEquals(corpo.events.includes("message.received"), true);
  assertEquals(corpo.webhookId, undefined);
});

Deno.test("webhook: a mesma URL para OUTRO profile (outra org do CRM na mesma equipe) não é sobrescrita — cria um novo", async () => {
  const { buscar, chamadas } = fetchFalso({
    [`GET ${WEBHOOKS}`]: () => json({ webhooks: [{ _id: "w-1", url: URL_CRM, profileIds: ["aaaaaaaaaaaaaaaaaaaaaaaa"] }] }),
    [`POST ${WEBHOOKS}`]: () => json({ ok: true }),
  });
  const r = await registrarWebhook(buscar, { api_key: "sk_ok", url: URL_CRM, secret: "s", profile_id: PERFIL });
  assertEquals(r, { ok: true, atualizado: false });
  assertEquals(chamadas[1].init.method, "POST");
});

Deno.test("webhook: já existe um do profile (ou um antigo sem profile), atualiza (PUT) por webhookId", async () => {
  const { buscar, chamadas } = fetchFalso({
    [`GET ${WEBHOOKS}`]: () => json([{ id: "w-1", url: URL_CRM, profileIds: [PERFIL] }]),
    [`PUT ${WEBHOOKS}`]: () => json({ ok: true }),
  });
  const r = await registrarWebhook(buscar, { api_key: "sk_ok", url: URL_CRM, secret: "s", profile_id: PERFIL });
  assertEquals(r, { ok: true, atualizado: true });
  assertEquals(JSON.parse(String(chamadas[1].init.body)).webhookId, "w-1");

  const antigo = fetchFalso({
    [`GET ${WEBHOOKS}`]: () => json([{ _id: "w-velho", url: URL_CRM }]),
    [`PUT ${WEBHOOKS}`]: () => json({ ok: true }),
  });
  const r2 = await registrarWebhook(antigo.buscar, { api_key: "sk_ok", url: URL_CRM, secret: "s", profile_id: PERFIL });
  assertEquals(r2, { ok: true, atualizado: true });
  assertEquals(JSON.parse(String(antigo.chamadas[1].init.body)).webhookId, "w-velho");
});

Deno.test("webhook recusado pelo Zernio vira erro de entrada, sem repetir o corpo do servidor", async () => {
  const { buscar } = fetchFalso({
    [`GET ${WEBHOOKS}`]: () => json([]),
    [`POST ${WEBHOOKS}`]: () => json({ error: "url must be https", type: "invalid_request" }, 400),
  });
  const r = await registrarWebhook(buscar, { api_key: "sk_ok", url: "http://x/hook", secret: "s", profile_id: PERFIL });
  assertEquals(r.ok, false);
  if (!r.ok) { assertEquals(r.status, 400); assertStringIncludes(r.erro, "url must be https"); }
});

Deno.test("a listagem de webhooks pode vir em três formatos", () => {
  assertEquals(extrairLista([{ id: "a" }]).length, 1);
  assertEquals(extrairLista({ webhooks: [{ id: "a" }, { id: "b" }] }).length, 2);
  assertEquals(extrairLista({ data: [{ id: "a" }] }).length, 1);
  assertEquals(extrairLista(null).length, 0);
});
