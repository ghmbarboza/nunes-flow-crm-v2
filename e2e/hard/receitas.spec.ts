import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { hashDaReceita, type Receita, type TracePasso } from "../../supabase/functions/_shared/receita";
import { credencial } from "../helpers";
import {
  abrirSandbox, capturas, ctx, esperar, impressao, invocar, Limpeza, MARCADOR, ok, postFunction, rodarDispatcher, uid,
  type Captura, type Ctx, type Sessao,
} from "./ctx";

/**
 * Receitas v1 (RECEITAS.md): o destino de webhook que fala com qualquer API
 * documentada. A receita do benchmark (Gestor ERP, um ERP fictício descrito só
 * em documentação) roda contra o simulador dele na integration-sandbox:
 * prévia sem enviar, Testar de verdade, Testar de novo sem duplicar (409),
 * negócio ganho real virando cliente + pedido, ERP fora do ar (nova tentativa)
 * e erro de validação (falha definitiva). É o cenário 1 do piloto.
 *
 * Depois, "Ver o que foi enviado" (action reconstruir): a versão da receita
 * gravada (recipe_hash + webhook_recipe_versions), o corpo mascarado no passo
 * que falhou, a reconstrução igual ao que a sandbox capturou e o acesso (404
 * para entrega fora da org, 403 para quem não é admin). Precisa da migration
 * 20261106200000_versoes_das_receitas.sql aplicada.
 */

test.describe.configure({ mode: "serial" });
test.skip(!process.env.HARD, "hard smoke: rode com npm run test:hard");

const RECEITA_BENCHMARK: Receita = JSON.parse(
  readFileSync(new URL("../../supabase/functions/_shared/receitas/benchmark/gestor-erp/receita.json", import.meta.url), "utf8"),
);

let c: Ctx;
let sandbox: Sessao;
let receita: Receita;
const limpeza = new Limpeza();
const sufixo = uid().slice(0, 8);
const CHAVE = `gst_e2e_${sufixo}`;
const emailContato = `e2ehard.receita.${sufixo}@exemplo.com`;
let destinoId = "";
let contatoId = "";
/** Entregas guardadas para as conferências de "Ver o que foi enviado". */
let entregaGanho: { id: string; dealId: string } | null = null;
let entrega422: { id: string; dealId: string } | null = null;
/** CPF de mentira no título do negócio do 422: tem que sair mascarado no corpo guardado. */
const CPF_FALSO = "123.456.789-01";

interface Entrega {
  id: string; event: string; status: string; attempts: number; last_status_code: number | null; last_error: string | null;
  last_response: string | null; next_attempt_at: string; payload: { data?: { deal?: { id?: string } } }; trace: TracePasso[] | null;
}

async function entregaDoNegocio(dealId: string): Promise<Entrega | null> {
  const linhas = ok(await c.db.from("webhook_deliveries")
    .select("id, event, status, attempts, last_status_code, last_error, last_response, next_attempt_at, payload, trace")
    .eq("endpoint_id", destinoId).eq("event", "deal.won").order("created_at"), "ler entregas") ?? [];
  return (linhas as Entrega[]).find((e) => e.payload?.data?.deal?.id === dealId) ?? null;
}

async function ganharNegocio(titulo: string, valor: number) {
  const deal = ok(await c.db.from("deals").insert({
    org_id: c.orgId, title: titulo, value: valor, contact_id: contatoId, status: "open",
  }).select("id").single(), "criar negócio");
  ok(await c.db.from("deals").update({ status: "won" }).eq("id", deal.id), "ganhar negócio");
  return deal.id as string;
}

const ids = (trace: TracePasso[] | null | undefined) => (trace ?? []).map((t) => t.id);

test.beforeAll(async () => {
  c = await ctx();
  const existente = ok(await c.db.from("api_keys_registry").select("service_name").eq("org_id", c.orgId).eq("service_name", "gestor_erp").limit(1).maybeSingle(), "chave gestor_erp");
  test.skip(!!existente, "a org já tem a chave gestor_erp: o teste não sobrescreve segredo real");

  sandbox = await abrirSandbox(c, limpeza, "receitas");
  receita = { ...RECEITA_BENCHMARK, base_url: `${sandbox.base}/gestor/v1` };

  // A chave entra pela mesma function da tela (store-api-key) e a receita só conhece o nome do serviço.
  const guardada = await invocar(c, "store-api-key", { service_name: "gestor_erp", api_key: CHAVE, label: `${MARCADOR} · Gestor ERP` });
  if (guardada.status !== 200) throw new Error(`store-api-key gestor_erp: ${guardada.status} ${guardada.texto}`);
  limpeza.add("chave gestor_erp", async () => ok(await c.db.from("api_keys_registry").delete().eq("org_id", c.orgId).eq("service_name", "gestor_erp"), "apagar chave"));

  const contato = ok(await c.db.from("contacts").insert({
    org_id: c.orgId, first_name: `${MARCADOR} Receita`, last_name: "Souza", email: emailContato, whatsapp_phone: "5511999998888",
  }).select("id").single(), "criar contato");
  contatoId = contato.id;
  limpeza.add("contato e negócios da receita", async () => {
    ok(await c.db.from("deals").delete().eq("contact_id", contatoId), "apagar negócios");
    ok(await c.db.from("contacts").delete().eq("id", contatoId), "apagar contato");
  });
});

test.afterAll(async () => {
  await limpeza.rodar();
});

test("prévia: monta as três requisições do evento de teste sem enviar nada e sem ler a chave", async () => {
  const r = await invocar(c, "webhook-dispatcher", { action: "preview", recipe: receita });
  expect(r.status, r.texto).toBe(200);
  expect(r.json?.ok).toBe(true);
  const passos = r.json?.passos as Array<{ id: string; metodo: string; url: string; corpo: string | null; quando: string | null }>;
  expect(passos.map((p) => `${p.metodo} ${p.id}`)).toEqual(["GET buscar_cliente", "POST criar_cliente", "POST criar_pedido"]);
  expect(passos[0].url, "a query só leva o e-mail: sem documento no evento, cpf_cnpj não vai").toBe(`${sandbox.base}/gestor/v1/clientes?email=teste%40flowcrm.exemplo`);
  expect(passos[1].quando).toContain("ctx.cliente_id");
  expect(JSON.parse(passos[2].corpo!)).toMatchObject({
    numero_externo: "teste-1",
    itens: [{ descricao: "Pedido de teste do FlowCRM", quantidade: 1, valor_unitario: 250 }],
  });
  expect(r.texto, "a prévia não lê o Vault").not.toContain(CHAVE);
  expect(await capturas(c, sandbox, "/gestor"), "a prévia não chama o ERP").toHaveLength(0);

  const invalida = await invocar(c, "webhook-dispatcher", { action: "preview", recipe: { ...receita, teste: undefined } });
  expect(invalida.status, "receita inválida é resultado da validação, não erro").toBe(200);
  expect(invalida.json?.ok).toBe(false);
  expect((invalida.json?.erros as string[]).join(" ")).toContain("teste");
});

test("Testar: cria cliente e pedido de teste no ERP com a chave do Vault e guarda o passo a passo", async () => {
  const destino = ok(await c.db.from("webhook_endpoints").insert({
    org_id: c.orgId,
    name: `${MARCADOR} receita Gestor`,
    url: `${sandbox.base}/gestor/v1`,
    events: ["deal.won"],
    format: "receita",
    recipe: receita,
    created_by: c.userId,
  }).select("id").single(), "criar destino");
  destinoId = destino.id;
  limpeza.add("destino da receita", async () => ok(await c.db.from("webhook_endpoints").delete().eq("id", destinoId), "apagar destino"));

  const r = await invocar(c, "webhook-dispatcher", { action: "test", endpoint_id: destinoId });
  expect(r.status, r.texto).toBe(200);
  expect(r.json).toMatchObject({ ok: true, status_code: 201 });
  const trace = r.json?.trace as TracePasso[];
  expect(trace.map((t) => [t.id, t.status])).toEqual([["buscar_cliente", 200], ["criar_cliente", 201], ["criar_pedido", 201]]);
  expect(trace[0].captura, "não achou: captura nula não entra no ctx").toEqual({});
  expect(trace[1].captura).toEqual({ cliente_id: 7001 });
  expect(trace[2].captura).toEqual({ pedido_id: 9001, pedido_numero: "PED-009001" });
  expect(JSON.stringify(trace), "o trace não expõe a chave").not.toContain(CHAVE);

  const chamadas = await capturas(c, sandbox, "/gestor");
  expect(chamadas.map((x) => `${x.method} ${x.path}`)).toEqual(["GET /gestor/v1/clientes", "POST /gestor/v1/clientes", "POST /gestor/v1/pedidos"]);
  for (const x of chamadas) expect(x.headers["x-api-key"], "a chave vem do Vault pelo nome do serviço (a sandbox guarda só a impressão)").toBe(impressao(CHAVE));
  expect(chamadas[0].query).toEqual({ email: "teste@flowcrm.exemplo" });
  expect(chamadas[1].body).toMatchObject({ nome: "Cliente de Teste FlowCRM", email: "teste@flowcrm.exemplo", telefone: "5511999998888" });
  expect(chamadas[2].body).toMatchObject({
    cliente_id: 7001, numero_externo: "teste-1",
    itens: [{ descricao: "Pedido de teste do FlowCRM", quantidade: 1, valor_unitario: 250 }],
  });
  expect(chamadas[2].headers["idempotency-key"]).toMatch(/-criar_pedido$/);

  const entregas = ok(await c.db.from("webhook_deliveries").select("status, last_status_code, trace").eq("endpoint_id", destinoId), "entregas do teste");
  expect(entregas).toHaveLength(1);
  expect(entregas![0]).toMatchObject({ status: "success", last_status_code: 201 });
  expect(ids(entregas![0].trace as TracePasso[]), "o trace fica gravado na entrega").toEqual(["buscar_cliente", "criar_cliente", "criar_pedido"]);
});

test("Testar de novo não duplica: o ERP acha o cliente, responde 409 no pedido e a receita trata como sucesso", async () => {
  const r = await invocar(c, "webhook-dispatcher", { action: "test", endpoint_id: destinoId });
  expect(r.status, r.texto).toBe(200);
  expect(r.json).toMatchObject({ ok: true, status_code: 409 });
  const trace = r.json?.trace as TracePasso[];
  expect(trace[0].captura, "o cliente criado no primeiro teste agora é encontrado").toEqual({ cliente_id: 7001 });
  // Todo item do trace leva o `agora` da tentativa (RECEITAS.md), inclusive o pulado.
  expect(trace[1]).toEqual({ id: "criar_cliente", pulado: true, agora: expect.any(String) });
  expect(trace[2]).toMatchObject({ status: 409, tratamento: "sucesso", captura: { pedido_id: 9001, pedido_numero: "PED-009001" } });

  expect((await capturas(c, sandbox, "/gestor/v1/pedidos")).map((x) => x.response_status)).toEqual([201, 409]);
  expect((await capturas(c, sandbox, "/gestor/v1/clientes")).filter((x) => x.method === "POST"), "nenhum cliente a mais").toHaveLength(1);
});

test("negócio ganho de verdade vira cliente e pedido no ERP, com o trace na entrega", async () => {
  const titulo = `Negócio ${MARCADOR} receita ${sufixo}`;
  const dealId = await ganharNegocio(titulo, 1234.5);

  await rodarDispatcher(c, "webhook-dispatcher");
  const pedido = await esperar("pedido do negócio no ERP", async () =>
    (await capturas(c, sandbox, "/gestor/v1/pedidos")).find((x) => x.body?.numero_externo === dealId),
  { timeout: 45_000, intervalo: 2_000 });
  expect(pedido.response_status).toBe(201);
  expect(pedido.headers["x-api-key"]).toBe(impressao(CHAVE));
  expect(pedido.body).toMatchObject({ cliente_id: 7002, itens: [{ descricao: titulo, quantidade: 1, valor_unitario: 1234.5 }] });
  expect(String(pedido.body?.data_emissao)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(String(pedido.body?.observacoes)).toContain(dealId);

  const cliente = (await capturas(c, sandbox, "/gestor/v1/clientes")).find((x) => x.method === "POST" && x.body?.email === emailContato);
  expect(cliente, "o contato do CRM virou cliente no ERP").toBeTruthy();
  expect(String(cliente!.body?.nome)).toContain("Receita");
  expect(cliente!.body?.telefone).toBe("5511999998888");

  const entrega = await esperar("entrega como success", async () => {
    const e = await entregaDoNegocio(dealId);
    return e?.status === "success" ? e : null;
  });
  expect(entrega).toMatchObject({ attempts: 1, last_status_code: 201 });
  expect((entrega.trace ?? []).map((t) => [t.id, t.status])).toEqual([["buscar_cliente", 200], ["criar_cliente", 201], ["criar_pedido", 201]]);
  expect(entrega.trace![2].captura).toEqual({ pedido_id: 9002, pedido_numero: "PED-009002" });
  entregaGanho = { id: entrega.id, dealId };
});

test("ERP fora do ar: nova tentativa agendada; o reenvio recomeça do primeiro passo e não duplica o cliente", async () => {
  ok(await c.db.from("integration_sandbox_sessions").update({ response_status: 500 }).eq("id", sandbox.id), "derrubar ERP");
  const dealId = await ganharNegocio(`Negócio ${MARCADOR} fora do ar ${sufixo}`, 99.9);
  let falha: Entrega;
  try {
    await rodarDispatcher(c, "webhook-dispatcher");
    falha = await esperar("entrega aguardando nova tentativa", async () => {
      const e = await entregaDoNegocio(dealId);
      return e?.status === "retrying" ? e : null;
    }, { timeout: 45_000, intervalo: 2_000 });
  } finally {
    ok(await c.db.from("integration_sandbox_sessions").update({ response_status: 200 }).eq("id", sandbox.id), "religar ERP");
  }
  expect(falha).toMatchObject({ attempts: 1, last_status_code: 500 });
  expect(falha.last_error).toContain("500");
  expect(falha.trace!.map((t) => [t.id, t.tratamento]), "parou no primeiro passo").toEqual([["buscar_cliente", "tentar_depois"]]);
  expect(new Date(falha.next_attempt_at).getTime() - Date.now(), "segunda tentativa em ~1 minuto").toBeGreaterThan(20_000);

  const r = await invocar(c, "webhook-dispatcher", { action: "redeliver", delivery_id: falha.id });
  expect(r.status, r.texto).toBe(200);
  const depois = (await entregaDoNegocio(dealId))!;
  expect(depois).toMatchObject({ status: "success", last_status_code: 201 });
  expect(depois.trace!.map((t) => t.id), "o reenvio recomeça do passo 1 com trace novo").toEqual(["buscar_cliente", "criar_cliente", "criar_pedido"]);
  expect(depois.trace![0].captura, "buscar antes de criar: o cliente do teste anterior é reaproveitado").toEqual({ cliente_id: 7002 });
  expect(depois.trace![1]).toEqual({ id: "criar_cliente", pulado: true, agora: expect.any(String) });
  expect(depois.trace![2].captura).toMatchObject({ pedido_id: 9003 });

  const buscas = (await capturas(c, sandbox, "/gestor/v1/clientes")).filter((x) => x.method === "GET" && x.query.email === emailContato);
  expect(buscas.map((x) => x.response_status)).toEqual([200, 500, 200]);
});

test("erro de validação do ERP (422) é falha definitiva: sem nova tentativa, com a resposta no trace", async () => {
  // O título leva um CPF e um e-mail de mentira: vão no corpo do pedido e precisam sair mascarados no trace.
  const dealId = await ganharNegocio(`Negócio ${MARCADOR} sem valor ${sufixo} · cpf ${CPF_FALSO} · ${emailContato}`, 0);
  await rodarDispatcher(c, "webhook-dispatcher");
  const entrega = await esperar("entrega como failed", async () => {
    const e = await entregaDoNegocio(dealId);
    return e?.status === "failed" ? e : null;
  }, { timeout: 45_000, intervalo: 2_000 });
  expect(entrega).toMatchObject({ attempts: 1, last_status_code: 422 });
  expect(entrega.last_error).toContain("422");
  expect(entrega.last_response, "o motivo do ERP fica na entrega").toContain("valor_unitario");
  expect(entrega.trace!.map((t) => t.id)).toEqual(["buscar_cliente", "criar_cliente", "criar_pedido"]);
  expect(entrega.trace![2]).toMatchObject({ status: 422, tratamento: "falhar" });
  expect(new Date(entrega.next_attempt_at).getTime(), "4xx não agenda nova tentativa").toBeLessThanOrEqual(Date.now() + 5_000);
  entrega422 = { id: entrega.id, dealId };
});

// ---- "Ver o que foi enviado" -------------------------------------------------

/** URL remontada x requisição que a sandbox recebeu: mesmo caminho e mesma query. */
function mesmaRequisicao(url: string, captura: Captura) {
  const u = new URL(url);
  expect(u.pathname.endsWith(captura.path), `${u.pathname} termina em ${captura.path}`).toBe(true);
  expect(Object.fromEntries(u.searchParams)).toEqual(captura.query ?? {});
}

interface PassoReconstruido { id: string; metodo: string; url: string; headers: Record<string, string>; corpo: string | null; situacao: string }

test("versão da receita: a entrega guarda o recipe_hash e a versão fica em webhook_recipe_versions", async () => {
  expect(entregaGanho, "depende do teste do negócio ganho").toBeTruthy();
  const linha = ok(await c.db.from("webhook_deliveries").select("recipe_hash").eq("id", entregaGanho!.id).single(), "recipe_hash da entrega");
  const hash = (linha as { recipe_hash: string | null }).recipe_hash;
  expect(hash, "64 hex minúsculas").toMatch(/^[0-9a-f]{64}$/);
  expect(hash, "o mesmo hash que o executor calcula para a receita do destino").toBe(await hashDaReceita(receita));

  const versoes = ok(await c.db.from("webhook_recipe_versions").select("hash, recipe, org_id").eq("endpoint_id", destinoId), "versões do destino");
  expect(versoes, "uma linha por versão distinta: todos os envios usaram a mesma receita").toHaveLength(1);
  expect(versoes![0]).toMatchObject({ hash, org_id: c.orgId });
  expect(versoes![0].recipe).toEqual(receita);
  const doTeste = ok(await c.db.from("webhook_deliveries").select("recipe_hash").eq("endpoint_id", destinoId).not("recipe_hash", "is", null), "entregas com versão");
  expect(new Set((doTeste ?? []).map((x) => (x as { recipe_hash: string }).recipe_hash)), "Testar, fila e reenvio gravam a mesma versão").toEqual(new Set([hash]));
});

test("passo que falhou guarda o corpo enviado, com CPF e e-mail mascarados", async () => {
  expect(entrega422, "depende do teste do 422").toBeTruthy();
  const linha = ok(await c.db.from("webhook_deliveries").select("trace").eq("id", entrega422!.id).single(), "trace do 422");
  const trace = (linha as { trace: TracePasso[] }).trace;
  expect(trace[0]).not.toHaveProperty("corpo");
  expect(trace[1]).toEqual({ id: "criar_cliente", pulado: true, agora: expect.any(String) });
  const corpo = trace[2].corpo!;
  expect(corpo, "só o passo que falhou leva o corpo").toBeTruthy();
  expect(corpo).not.toContain(CPF_FALSO);
  expect(corpo).not.toContain(emailContato);
  expect(corpo).toContain("•••.•••.•••-01");
  expect(corpo).toContain(`${emailContato[0]}***@exemplo.com`);

  // Tirando a máscara, é o corpo que a sandbox recebeu (JSON continua JSON).
  const pedido = (await capturas(c, sandbox, "/gestor/v1/pedidos")).find((x) => x.body?.numero_externo === entrega422!.dealId);
  expect(pedido?.response_status).toBe(422);
  const guardado = JSON.parse(corpo) as Record<string, unknown>;
  expect(guardado).toMatchObject({ cliente_id: pedido!.body!.cliente_id, numero_externo: entrega422!.dealId, data_emissao: pedido!.body!.data_emissao });
});

test("reconstruir remonta o que a sandbox capturou, sem a chave: negócio ganho e 422", async () => {
  for (const alvo of [entregaGanho, entrega422]) {
    expect(alvo, "depende dos testes do negócio ganho e do 422").toBeTruthy();
    const r = await invocar(c, "webhook-dispatcher", { action: "reconstruir", delivery_id: alvo!.id });
    expect(r.status, r.texto).toBe(200);
    expect(r.json).toMatchObject({ ok: true, exato: true, formato: "receita", evento: "deal.won" });
    expect(String(r.json?.autenticacao)).toContain("gestor_erp");
    expect(r.texto, "a reconstrução não lê o Vault").not.toContain(CHAVE);
    const passos = r.json?.passos as PassoReconstruido[];
    for (const p of passos) expect(Object.keys(p.headers).map((h) => h.toLowerCase())).not.toContain("x-api-key");

    const chamadas = await capturas(c, sandbox, "/gestor/v1");
    const pedido = chamadas.find((x) => x.method === "POST" && x.path.endsWith("/pedidos") && x.body?.numero_externo === alvo!.dealId)!;
    expect(pedido, "a sandbox recebeu o pedido deste negócio").toBeTruthy();
    // A busca deste negócio: a última GET com o e-mail do contato antes do pedido.
    const busca = chamadas.filter((x) => x.method === "GET" && x.query.email === emailContato && x.created_at <= pedido.created_at).pop()!;

    if (alvo === entregaGanho) {
      expect(passos.map((p) => `${p.id}:${p.situacao}`)).toEqual(["buscar_cliente:enviado", "criar_cliente:enviado", "criar_pedido:enviado"]);
      const cliente = chamadas.find((x) => x.method === "POST" && x.path.endsWith("/clientes") && x.body?.email === emailContato)!;
      mesmaRequisicao(passos[1].url, cliente);
      expect(JSON.parse(passos[1].corpo!)).toEqual(cliente.body);
    } else {
      expect(passos.map((p) => `${p.id}:${p.situacao}`)).toEqual(["buscar_cliente:enviado", "criar_cliente:pulado", "criar_pedido:enviado"]);
      expect(passos[1]).toMatchObject({ url: "", corpo: null });
    }
    mesmaRequisicao(passos[0].url, busca);
    expect(passos[0].corpo, "GET sem corpo").toBeNull();
    mesmaRequisicao(passos[2].url, pedido);
    expect(JSON.parse(passos[2].corpo!), "o corpo remontado é o que saiu (com o cliente capturado e o agora da tentativa)").toEqual(pedido.body);
    expect(passos[2].headers["Idempotency-Key"]).toBe(pedido.headers["idempotency-key"]);
  }
});

/** Chama a function com a sessão de outra conta (env), ou null se a conta não foi configurada. */
async function invocarComo(prefixo: string, body: object) {
  const email = credencial(`${prefixo}_EMAIL`);
  const senha = credencial(`${prefixo}_PASSWORD`);
  if (!email || !senha) return null;
  const db = createClient(c.url, c.anonKey, { auth: { persistSession: false } });
  const { data, error } = await db.auth.signInWithPassword({ email, password: senha });
  if (error || !data.session) throw new Error(`login ${prefixo}: ${error?.message}`);
  try {
    return await postFunction(c, "webhook-dispatcher", body, { Authorization: `Bearer ${data.session.access_token}`, apikey: c.anonKey });
  } finally {
    await db.auth.signOut();
  }
}

test("reconstruir: entrega que não é da org dá 404 e sem login dá 401", async () => {
  expect(entregaGanho).toBeTruthy();
  const inexistente = await invocar(c, "webhook-dispatcher", { action: "reconstruir", delivery_id: randomUUID() });
  expect(inexistente.status, inexistente.texto).toBe(404);
  expect(inexistente.json?.error).toBe("Entrega não encontrada.");

  const semLogin = await postFunction(c, "webhook-dispatcher", { action: "reconstruir", delivery_id: entregaGanho!.id }, { apikey: c.anonKey });
  expect(semLogin.status, semLogin.texto).toBe(401);
  expect(semLogin.texto).not.toContain(emailContato);
});

test("reconstruir: admin de outra org pedindo esta entrega dá 404", async () => {
  test.skip(!credencial("E2E_OUTRA_ORG_EMAIL") || !credencial("E2E_OUTRA_ORG_PASSWORD"), "precisa de E2E_OUTRA_ORG_EMAIL e E2E_OUTRA_ORG_PASSWORD (admin de outra org)");
  expect(entregaGanho).toBeTruthy();
  const outra = (await invocarComo("E2E_OUTRA_ORG", { action: "reconstruir", delivery_id: entregaGanho!.id }))!;
  expect(outra.status, outra.texto).toBe(404);
  expect(outra.texto).not.toContain(emailContato);
});

test("reconstruir: membro da org que não é admin dá 403", async () => {
  test.skip(!credencial("E2E_MEMBRO_EMAIL") || !credencial("E2E_MEMBRO_PASSWORD"), "precisa de E2E_MEMBRO_EMAIL e E2E_MEMBRO_PASSWORD (usuário da mesma org sem papel de admin)");
  expect(entregaGanho).toBeTruthy();
  const membro = (await invocarComo("E2E_MEMBRO", { action: "reconstruir", delivery_id: entregaGanho!.id }))!;
  expect(membro.status, membro.texto).toBe(403);
  expect(membro.texto).not.toContain(emailContato);
});
