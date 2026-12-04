// deno test supabase/functions/api/rotas_test.ts
// SEG-7 / INT-13 e SEG-10: a API pública só liga e mostra registros da empresa
// da chave, e o texto de fora não vira curinga nem quebra o filtro.
import assert from "node:assert/strict";
import { executarRota, ErroApi, type Chave } from "./rotas.ts";

type Linha = Record<string, unknown>;
type Filtro = { op: string; col: string; val: unknown };
type Consulta = { tabela: string; acao: "select" | "insert" | "update"; filtros: Filtro[]; payload?: unknown; colunas?: string };

/** O ilike de verdade: `*` vira `%` no PostgREST; `%`, `_` e o escape `\`. */
function casaIlike(padrao: string, valor: string): boolean {
  const p = padrao.replace(/\*/g, "%");
  const lit = (c: string) => c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  let re = "";
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (c === "\\" && i + 1 < p.length) re += lit(p[++i]);
    else if (c === "%") re += ".*";
    else if (c === "_") re += ".";
    else re += lit(c);
  }
  return new RegExp(`^${re}$`, "is").test(valor);
}

/** Banco de mentira: filtra por eq, is e ilike e registra cada consulta. */
class Banco {
  consultas: Consulta[] = [];
  private seq = 0;
  constructor(public tabelas: Record<string, Linha[]>) {}

  private casa(l: Linha, f: Filtro): boolean {
    if (f.op === "eq") return l[f.col] === f.val;
    if (f.op === "is") return f.val === null ? l[f.col] == null : l[f.col] === f.val;
    if (f.op === "ilike") return typeof l[f.col] === "string" && casaIlike(String(f.val), l[f.col] as string);
    // O `or` só é registrado: o teste confere o texto do filtro.
    if (f.op === "or") return true;
    throw new Error(`filtro sem suporte: ${f.op}`);
  }

  executar(c: Consulta, unico: boolean) {
    const tabela = (this.tabelas[c.tabela] ??= []);
    if (c.acao === "insert") {
      const nova = { id: `${c.tabela}-${++this.seq}`, ...(c.payload as Linha) };
      tabela.push(nova);
      return { data: { id: nova.id }, error: null };
    }
    const achadas = tabela.filter((l) => c.filtros.every((f) => this.casa(l, f)));
    if (c.acao === "update") {
      for (const l of achadas) Object.assign(l, c.payload);
      return { data: null, error: null };
    }
    return { data: unico ? (achadas[0] ?? null) : achadas, error: null };
  }

  from(tabela: string) {
    const c: Consulta = { tabela, acao: "select", filtros: [] };
    this.consultas.push(c);
    let unico = false;
    const add = (op: string) => (col: string, val: unknown) => { c.filtros.push({ op, col, val }); return q; };
    // deno-lint-ignore no-explicit-any
    const q: any = { // eslint-disable-line @typescript-eslint/no-explicit-any
      select: (colunas?: string) => { c.colunas ??= colunas; return q; },
      insert: (p: unknown) => { c.acao = "insert"; c.payload = p; return q; },
      update: (p: unknown) => { c.acao = "update"; c.payload = p; return q; },
      eq: add("eq"), is: add("is"), ilike: add("ilike"),
      or: (val: string) => { c.filtros.push({ op: "or", col: "", val }); return q; },
      order: () => q,
      limit: () => q,
      maybeSingle: () => { unico = true; return q; },
      single: () => { unico = true; return q; },
      then: (ok: (v: unknown) => unknown, falha: (e: unknown) => unknown) =>
        Promise.resolve().then(() => this.executar(c, unico)).then(ok, falha),
    };
    return q;
  }
}

const ORG_A = "aaaaaaaa-0000-4000-8000-00000000000a";
const ORG_B = "bbbbbbbb-0000-4000-8000-00000000000b";
const CONTATO_A = "11111111-1111-4111-8111-111111111111";
const CONTATO_B = "22222222-2222-4222-8222-222222222222";
const EMPRESA_A = "33333333-3333-4333-8333-333333333333";
const EMPRESA_B = "44444444-4444-4444-8444-444444444444";
const NEGOCIO_A = "55555555-5555-4555-8555-555555555555";
const NEGOCIO_B = "66666666-6666-4666-8666-666666666666";

const CHAVE: Chave = {
  id: "k1", orgId: ORG_A, nome: "teste",
  escopos: ["contacts:read", "contacts:write", "deals:read", "deals:write", "activities:write", "products:read"],
};

function novoBanco() {
  return new Banco({
    organizations: [{ id: ORG_A, business_model: "b2c" }],
    contacts: [
      { id: CONTATO_A, org_id: ORG_A, email: "anaxb@a.com", company_id: EMPRESA_A, merged_into_id: null },
      { id: CONTATO_B, org_id: ORG_B, email: "bia@b.com", company_id: EMPRESA_B, merged_into_id: null },
    ],
    companies: [
      { id: EMPRESA_A, org_id: ORG_A, name: "Empresa A" },
      { id: EMPRESA_B, org_id: ORG_B, name: "Empresa B" },
    ],
    deals: [
      { id: NEGOCIO_A, org_id: ORG_A, contact_id: CONTATO_A, title: "Da A", stage_id: null, status: "open" },
      // O furo antigo: um negócio da B ligado ao contato da A.
      { id: NEGOCIO_B, org_id: ORG_B, contact_id: CONTATO_A, title: "Da B", stage_id: null, status: "open" },
    ],
    activities: [],
    contact_tags: [],
    pipelines: [],
    pipeline_stages: [],
    profiles: [],
  });
}

const rota = (banco: Banco, metodo: string, caminho: string, corpo: Linha = {}, params = "") =>
  executarRota(banco as unknown as Parameters<typeof executarRota>[0], CHAVE, metodo, caminho, new URLSearchParams(params), corpo);

async function recusa(p: Promise<unknown>, status: number): Promise<ErroApi> {
  try {
    await p;
  } catch (e) {
    assert.ok(e instanceof ErroApi, String(e));
    assert.equal(e.status, status);
    return e;
  }
  throw new Error("devia recusar");
}

const insercoes = (banco: Banco, tabela: string) => banco.consultas.filter((c) => c.tabela === tabela && c.acao === "insert");

Deno.test("POST /deals com contact_id de outra empresa: 422, nada gravado", async () => {
  const banco = novoBanco();
  await recusa(rota(banco, "POST", "/deals", { contact_id: CONTATO_B, title: "x" }), 422);
  assert.equal(insercoes(banco, "deals").length, 0);
});

Deno.test("POST /deals com company_id de outra empresa: 422, nada gravado", async () => {
  const banco = novoBanco();
  await recusa(rota(banco, "POST", "/deals", { contact_id: CONTATO_A, company_id: EMPRESA_B }), 422);
  assert.equal(insercoes(banco, "deals").length, 0);
});

Deno.test("POST /deals com ids da própria empresa: grava, e a empresa do contato vem filtrada pela empresa da chave", async () => {
  const banco = novoBanco();
  const r = await rota(banco, "POST", "/deals", { contact_id: CONTATO_A, title: "Novo" });
  assert.equal(r.status, 201);
  const [ins] = insercoes(banco, "deals");
  assert.equal((ins.payload as Linha).contact_id, CONTATO_A);
  assert.equal((ins.payload as Linha).company_id, EMPRESA_A);
  const leitura = banco.consultas.find((c) => c.tabela === "contacts" && c.colunas === "company_id");
  assert.ok(leitura?.filtros.some((f) => f.col === "org_id" && f.val === ORG_A), "a leitura do company_id do contato filtra a empresa");
});

Deno.test("PATCH /deals/:id com company_id de outra empresa: 422, nada muda", async () => {
  const banco = novoBanco();
  await recusa(rota(banco, "PATCH", `/deals/${NEGOCIO_A}`, { company_id: EMPRESA_B }), 422);
  assert.equal(banco.consultas.filter((c) => c.acao === "update").length, 0);
});

Deno.test("POST /contacts com company_id de outra empresa: 422, nada gravado", async () => {
  const banco = novoBanco();
  await recusa(rota(banco, "POST", "/contacts", { email: "novo@a.com", company_id: EMPRESA_B }), 422);
  assert.equal(insercoes(banco, "contacts").length, 0);
});

Deno.test("POST /activities com contact_id ou deal_id de outra empresa: 422, nada gravado", async () => {
  const banco = novoBanco();
  await recusa(rota(banco, "POST", "/activities", { title: "Ligar", contact_id: CONTATO_B }), 422);
  await recusa(rota(banco, "POST", "/activities", { title: "Ligar", deal_id: NEGOCIO_B }), 422);
  await recusa(rota(banco, "POST", "/activities", { title: "Ligar", deal_id: "nao-e-uuid" }), 422);
  assert.equal(insercoes(banco, "activities").length, 0);
  const ok = await rota(banco, "POST", "/activities", { title: "Ligar", deal_id: NEGOCIO_A });
  assert.equal(ok.status, 201);
});

Deno.test("GET /contacts/:id lista só os negócios da empresa da chave", async () => {
  const banco = novoBanco();
  const r = await rota(banco, "GET", `/contacts/${CONTATO_A}`);
  const deals = (r.body as { deals: Linha[] }).deals;
  assert.deepEqual(deals.map((d) => d.id), [NEGOCIO_A]);
});

Deno.test("POST /contacts com e-mail ana_b@a.com não atualiza o contato anaxb@a.com", async () => {
  const banco = novoBanco();
  const r = await rota(banco, "POST", "/contacts", { email: "ana_b@a.com", name: "Ana B" });
  assert.equal(r.status, 201);
  assert.equal((r.body as { created: boolean }).created, true);
  assert.equal(banco.consultas.filter((c) => c.acao === "update").length, 0);
});

Deno.test("GET /contacts?q= com vírgula e parênteses não abre filtro novo no or", async () => {
  const banco = novoBanco();
  await rota(banco, "GET", "/contacts", {}, "q=Silva, Ana (x)*");
  const or = banco.consultas.flatMap((c) => c.filtros).find((f) => f.op === "or");
  assert.equal(or?.val, "first_name.ilike.%Silva Ana x%,last_name.ilike.%Silva Ana x%,email.ilike.%Silva Ana x%");
});

Deno.test("company_id de outra empresa: a frase diz 'Empresa não encontrada'", async () => {
  const banco = novoBanco();
  const e = await recusa(rota(banco, "POST", "/contacts", { email: "novo@a.com", company_id: EMPRESA_B }), 422);
  assert.equal(e.message, `Empresa não encontrada: ${EMPRESA_B}`);
});

Deno.test("GET /contacts?email= com * não lista o contato parecido", async () => {
  const banco = novoBanco();
  const r = await rota(banco, "GET", "/contacts", {}, "email=ana*b@a.com");
  assert.deepEqual((r.body as { contacts: Linha[] }).contacts, []);
  const igual = await rota(banco, "GET", "/contacts", {}, "email=AnaXB@a.com");
  assert.deepEqual((igual.body as { contacts: Linha[] }).contacts.map((c) => c.id), [CONTATO_A]);
});
