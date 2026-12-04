// deno test supabase/functions/_shared/importar_test.ts
// Regra 5 da importação: negócio da planilha sem ID de origem não duplica.
// node:assert é embutido no Deno: o teste roda sem baixar nada.
import assert from "node:assert/strict";
import { importarLote, novoCtx, somarContas, temImportacaoComDados } from "./importar.ts";

type Linha = Record<string, unknown>;
type Filtro = { op: string; col: string; val: unknown };
type Consulta = { tabela: string; acao: "select" | "insert" | "update" | "upsert"; filtros: Filtro[]; payload?: unknown };

/**
 * O ilike de verdade: o PostgREST troca `*` por `%`; no Postgres, `%` é
 * qualquer trecho, `_` é um caractere e `\` escapa o seguinte.
 */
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

/** Banco de mentira: guarda as linhas por tabela e registra cada consulta. */
class Banco {
  consultas: Consulta[] = [];
  private seq = 0;
  constructor(public tabelas: Record<string, Linha[]>) {}

  private valor(linha: Linha, col: string): unknown {
    // "custom_fields->>external_id": lê dentro do JSON, como o PostgREST.
    const [base, chave] = col.split("->>");
    const v = linha[base];
    return chave === undefined ? v : (v as Record<string, unknown> | null | undefined)?.[chave];
  }

  private casa(linha: Linha, f: Filtro): boolean {
    const v = this.valor(linha, f.col);
    if (f.op === "eq") return v === f.val;
    // Como no Postgres, "<> valor" não casa com nulo.
    if (f.op === "neq") return v != null && v !== f.val;
    if (f.op === "is") return f.val === null ? v == null : v === f.val;
    if (f.op === "not.is") return f.val === null ? v != null : v !== f.val;
    // Busca por telefone (or com like): nenhum contato de teste tem telefone.
    if (f.op === "or") return false;
    if (f.op === "ilike") return typeof v === "string" && casaIlike(String(f.val), v);
    throw new Error(`filtro sem suporte no banco de mentira: ${f.op}`);
  }

  executar(c: Consulta, unico: boolean, ordem: { col: string; asc: boolean }[] = []): { data: unknown; error: null } {
    const tabela = (this.tabelas[c.tabela] ??= []);
    if (c.acao === "insert") {
      const itens = (Array.isArray(c.payload) ? c.payload : [c.payload]) as Linha[];
      const novos = itens.map((p) => ({ id: `${c.tabela}-${++this.seq}`, ...p }));
      tabela.push(...novos);
      return { data: unico ? { id: novos[0].id } : novos, error: null };
    }
    if (c.acao === "upsert") return { data: null, error: null };
    const achadas = tabela.filter((l) => c.filtros.every((f) => this.casa(l, f)));
    // Ordena como o banco (sem valor vai para o fim), para testar o desempate.
    for (const o of [...ordem].reverse()) {
      achadas.sort((a, b) => {
        const va = this.valor(a, o.col), vb = this.valor(b, o.col);
        if (va == null || vb == null) return va == null ? (vb == null ? 0 : 1) : -1;
        const r = String(va) < String(vb) ? -1 : String(va) > String(vb) ? 1 : 0;
        return o.asc ? r : -r;
      });
    }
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
    const ordem: { col: string; asc: boolean }[] = [];
    // deno-lint-ignore no-explicit-any
    const q: any = { // eslint-disable-line @typescript-eslint/no-explicit-any
      select: () => q,
      insert: (p: unknown) => { c.acao = "insert"; c.payload = p; return q; },
      update: (p: unknown) => { c.acao = "update"; c.payload = p; return q; },
      upsert: (p: unknown) => { c.acao = "upsert"; c.payload = p; return q; },
      eq: (col: string, val: unknown) => { c.filtros.push({ op: "eq", col, val }); return q; },
      neq: (col: string, val: unknown) => { c.filtros.push({ op: "neq", col, val }); return q; },
      is: (col: string, val: unknown) => { c.filtros.push({ op: "is", col, val }); return q; },
      not: (col: string, op: string, val: unknown) => { c.filtros.push({ op: `not.${op}`, col, val }); return q; },
      ilike: (col: string, val: unknown) => { c.filtros.push({ op: "ilike", col, val }); return q; },
      or: (val: string) => { c.filtros.push({ op: "or", col: "", val }); return q; },
      order: (col: string, opcoes?: { ascending?: boolean }) => { ordem.push({ col, asc: opcoes?.ascending ?? true }); return q; },
      limit: () => q,
      maybeSingle: () => { unico = true; return q; },
      single: () => { unico = true; return q; },
      then: (ok: (v: unknown) => unknown, falha: (e: unknown) => unknown) => Promise.resolve().then(() => this.executar(c, unico, ordem)).then(ok, falha),
    };
    return q;
  }
}

const ORG = "org-1";
const CONTATO_ANA = { id: "c-ana", org_id: ORG, email: "ana@exemplo.com", merged_into_id: null, custom_fields: {} };
const CONTATO_BIA = { id: "c-bia", org_id: ORG, email: "bia@exemplo.com", merged_into_id: null, custom_fields: {} };

function novoBanco(deals: Linha[]) {
  return new Banco({
    contacts: [{ ...CONTATO_ANA }, { ...CONTATO_BIA }],
    pipelines: [{ id: "p1", org_id: ORG }],
    pipeline_stages: [{ id: "s1", org_id: ORG, name: "Lead", pipeline_id: "p1", win_probability: 10 }],
    deals,
  });
}

async function importar(banco: Banco, linhas: Record<string, string>[], importId = "imp-novo") {
  const ctx = novoCtx(banco as unknown as Parameters<typeof novoCtx>[0], ORG, importId, "deals", {});
  return await importarLote(ctx, linhas.map((data, i) => ({ row_number: i + 1, data })));
}

const negocio = (extra: Linha): Linha => ({ org_id: ORG, title: "Proposta Ana", contact_id: "c-ana", import_id: "imp-velho", custom_fields: {}, ...extra });

Deno.test("mesmo título e mesmo contato de um negócio importado: atualiza, não cria", async () => {
  const banco = novoBanco([negocio({ id: "d-1" })]);
  const r = await importar(banco, [{ title: "  Proposta Ana ", contact_email: "ana@exemplo.com", value: "1500" }]);
  assert.deepEqual(r.results[0], { row_number: 1, status: "updated", entity_type: "deal", entity_id: "d-1" });
  assert.equal(banco.tabelas.deals.length, 1);
  assert.equal(banco.tabelas.deals[0].value, 1500);
  // O negócio continua da importação que o criou: o Desfazer desta não o leva.
  assert.equal(banco.tabelas.deals[0].import_id, "imp-velho");
  // A busca é só por filtros do cliente (eq, neq, is, not), sem texto de filtro com o título.
  const busca = banco.consultas.find((c) => c.tabela === "deals" && c.acao === "select")!;
  assert.deepEqual(busca.filtros, [
    { op: "eq", col: "org_id", val: ORG },
    { op: "eq", col: "title", val: "Proposta Ana" },
    { op: "not.is", col: "import_id", val: null },
    { op: "neq", col: "import_id", val: "imp-novo" },
    { op: "eq", col: "contact_id", val: "c-ana" },
  ]);
});

Deno.test("linha só com o nome do contato, em duas importações: cria e depois acha o mesmo", async () => {
  const banco = novoBanco([]);
  const linha = { title: "Projeto Carla", contact_name: "Carla Souza" };
  const primeira = await importar(banco, [linha], "imp-1");
  assert.equal(primeira.results[0].status, "created");
  const segunda = await importar(banco, [linha], "imp-2");
  // Nada a completar: o mesmo negócio, sem mudar nada.
  assert.equal(segunda.results[0].status, "skipped");
  assert.equal(segunda.results[0].entity_id, primeira.results[0].entity_id);
  assert.equal(banco.tabelas.deals.length, 1);
  // O contato criado pelo nome na 1ª vez é reaproveitado na 2ª.
  assert.equal(banco.tabelas.contacts.filter((c) => c.first_name === "Carla").length, 1);
});

Deno.test("duas linhas iguais no mesmo arquivo: dois negócios", async () => {
  const banco = novoBanco([]);
  const linha = { title: "Proposta Ana", contact_email: "ana@exemplo.com" };
  const r = await importar(banco, [linha, { ...linha }], "imp-1");
  assert.deepEqual(r.results.map((x) => x.status), ["created", "created"]);
  assert.equal(banco.tabelas.deals.length, 2);
});

Deno.test("dois candidatos de importações anteriores: atualiza o mais antigo", async () => {
  const banco = novoBanco([
    negocio({ id: "d-novo", import_id: "imp-2", created_at: "2026-10-02T12:00:00Z" }),
    negocio({ id: "d-antigo", import_id: "imp-1", created_at: "2026-10-01T12:00:00Z" }),
  ]);
  const r = await importar(banco, [{ title: "Proposta Ana", contact_email: "ana@exemplo.com", value: "10" }], "imp-3");
  assert.equal(r.results[0].status, "updated");
  assert.equal(r.results[0].entity_id, "d-antigo");
  assert.equal(banco.tabelas.deals.find((x) => x.id === "d-novo")!.value, undefined);
  assert.equal(banco.tabelas.deals.length, 2);
});

Deno.test("título igual com contato diferente: cria", async () => {
  const banco = novoBanco([negocio({ id: "d-1" })]);
  const r = await importar(banco, [{ title: "Proposta Ana", contact_email: "bia@exemplo.com" }]);
  assert.equal(r.results[0].status, "created");
  assert.equal(banco.tabelas.deals.length, 2);
  assert.equal(banco.tabelas.deals[1].contact_id, "c-bia");
});

Deno.test("negócio feito à mão (sem import_id) com o mesmo título e contato: cria", async () => {
  const banco = novoBanco([negocio({ id: "d-mao", import_id: null })]);
  const r = await importar(banco, [{ title: "Proposta Ana", contact_email: "ana@exemplo.com" }]);
  assert.equal(r.results[0].status, "created");
  assert.equal(banco.tabelas.deals.length, 2);
  assert.equal(banco.tabelas.deals[0].value, undefined, "o negócio feito à mão não muda");
});

Deno.test("os dois sem contato e o mesmo título: acha o mesmo; um com contato e outro sem: cria", async () => {
  const banco = novoBanco([negocio({ id: "d-sem", contact_id: null, title: "Sem dono" })]);
  const igual = await importar(banco, [{ title: "Sem dono" }]);
  assert.equal(igual.results[0].status, "skipped");
  assert.equal(igual.results[0].entity_id, "d-sem");
  const busca = banco.consultas.find((c) => c.tabela === "deals" && c.acao === "select")!;
  assert.deepEqual(busca.filtros.at(-1), { op: "is", col: "contact_id", val: null });

  const comContato = await importar(banco, [{ title: "Sem dono", contact_email: "ana@exemplo.com" }]);
  assert.equal(comContato.results[0].status, "created");
  assert.equal(banco.tabelas.deals.length, 2);
});

Deno.test("título igual em outra organização: cria", async () => {
  const banco = novoBanco([negocio({ id: "d-outra", org_id: "org-2" })]);
  const r = await importar(banco, [{ title: "Proposta Ana", contact_email: "ana@exemplo.com" }]);
  assert.equal(r.results[0].status, "created");
});

Deno.test("subir a mesma planilha duas vezes não duplica os negócios", async () => {
  const banco = novoBanco([]);
  const linhas = [{ title: "Proposta Ana", contact_email: "ana@exemplo.com" }, { title: "Proposta Bia", contact_email: "bia@exemplo.com" }];
  const primeira = await importar(banco, linhas, "imp-1");
  assert.deepEqual(primeira.results.map((x) => x.status), ["created", "created"]);
  const segunda = await importar(banco, linhas, "imp-2");
  assert.deepEqual(segunda.results.map((x) => x.status), ["skipped", "skipped"]);
  assert.equal(banco.tabelas.deals.length, 2);
});

Deno.test("com ID de origem vale a regra de hoje: só o ID decide", async () => {
  // Mesmo título e contato de um negócio importado, mas com outro ID: cria.
  const banco = novoBanco([negocio({ id: "d-1", custom_fields: { external_id: "crm-1" } })]);
  const outro = await importar(banco, [{ external_id: "crm-2", title: "Proposta Ana", contact_email: "ana@exemplo.com" }]);
  assert.equal(outro.results[0].status, "created");
  assert.equal(banco.tabelas.deals.length, 2);
  // A busca por título nem acontece quando a linha tem ID de origem.
  assert.ok(!banco.consultas.some((c) => c.tabela === "deals" && c.filtros.some((f) => f.col === "title")));

  // Mesmo ID: atualiza esse negócio, mesmo com outro título.
  const mesmo = await importar(banco, [{ external_id: "crm-1", title: "Outro título", contact_email: "bia@exemplo.com" }]);
  assert.equal(mesmo.results[0].status, "updated");
  assert.equal(mesmo.results[0].entity_id, "d-1");
  assert.equal(banco.tabelas.deals[0].title, "Outro título");
});

Deno.test("linha sem título: a regra não se aplica e segue o erro de hoje", async () => {
  const banco = novoBanco([negocio({ id: "d-1" })]);
  const r = await importar(banco, [{ contact_email: "ana@exemplo.com" }]);
  assert.equal(r.results[0].status, "error");
  assert.equal(r.results[0].error, "Linha sem título.");
});

// ---- Regra 5 com "completar o vazio" (decisão do Pedro, 09/11) ----------------

const ETAPAS = [
  { id: "s1", org_id: ORG, name: "Lead", pipeline_id: "p1", win_probability: 10 },
  { id: "s2", org_id: ORG, name: "Proposta", pipeline_id: "p1", win_probability: 60 },
];

Deno.test("P1: reimportar só título e e-mail mantém valor, status, etapa e datas; preenche o responsável vazio", async () => {
  const banco = novoBanco([negocio({
    id: "d-1", title: "Plano anual", import_id: "imp-A", value: 9000, currency: "BRL", status: "won", probability: 100,
    stage_id: "s2", closed_at: "2026-10-01T12:00:00Z", owner_id: null, loss_reason_id: null,
  })]);
  banco.tabelas.pipeline_stages = ETAPAS.map((e) => ({ ...e }));
  banco.tabelas.profiles = [{ id: "u-1", org_id: ORG, email: "vendas@exemplo.com" }];
  const r = await importar(banco, [{ title: "Plano anual", contact_email: "ana@exemplo.com", owner_email: "vendas@exemplo.com" }], "imp-B");
  assert.deepEqual(r.results[0], { row_number: 1, status: "updated", entity_type: "deal", entity_id: "d-1" });
  const d = banco.tabelas.deals[0];
  assert.equal(d.value, 9000);
  assert.equal(d.currency, "BRL");
  assert.equal(d.status, "won");
  assert.equal(d.probability, 100);
  assert.equal(d.stage_id, "s2");
  assert.equal(d.closed_at, "2026-10-01T12:00:00Z");
  assert.equal(d.title, "Plano anual");
  assert.equal(d.owner_id, "u-1");
  assert.equal(d.import_id, "imp-A");
  // O update leva só o que estava vazio (e a hora da mudança).
  const update = banco.consultas.find((c) => c.tabela === "deals" && c.acao === "update")!;
  assert.deepEqual(Object.keys(update.payload as object).sort(), ["owner_id", "updated_at"]);
});

Deno.test("P1: a linha com tudo preenche só o vazio e soma só os campos extras que faltam", async () => {
  const banco = novoBanco([negocio({
    id: "d-1", value: 0, currency: null, close_date: null, company_id: null, status: "open", stage_id: "s1",
    custom_fields: { origem: "feira", vazio: "" },
  })]);
  banco.tabelas.pipeline_stages = ETAPAS.map((e) => ({ ...e }));
  // A empresa já existe: completar só liga, nunca cria.
  banco.tabelas.companies = [{ id: "co-acme", org_id: ORG, name: "Acme", custom_fields: {} }];
  const r = await importar(banco, [{
    title: "Proposta Ana", contact_email: "ana@exemplo.com", value: "2.500,00", currency: "USD", close_date: "15/12/2026",
    company: "Acme", stage: "Proposta", status: "ganho", closed_at: "01/11/2026",
    "custom:origem": "site", "custom:vazio": "agora", "custom:novo": "sim",
  }]);
  assert.equal(r.results[0].status, "updated");
  const d = banco.tabelas.deals[0];
  assert.equal(d.value, 2500);
  assert.equal(d.currency, "USD");
  assert.equal(d.close_date, "2026-12-15");
  assert.equal(d.company_id, "co-acme");
  assert.equal(banco.tabelas.companies.length, 1);
  assert.deepEqual(d.custom_fields, { origem: "feira", vazio: "agora", novo: "sim" });
  // Etapa, status e fechamento da planilha não entram num negócio que já existe.
  assert.equal(d.stage_id, "s1");
  assert.equal(d.status, "open");
  assert.equal(d.closed_at, undefined);
  assert.equal(d.import_id, "imp-velho");
});

Deno.test("completar não cria empresa: a que não existe fica de fora, e o Desfazer desta importação não tem o que apagar", async () => {
  const banco = novoBanco([negocio({ id: "d-1", value: 0, company_id: null })]);
  banco.tabelas.companies = [];
  const r = await importar(banco, [{ title: "Proposta Ana", contact_email: "ana@exemplo.com", value: "100", company: "Empresa Nova" }], "imp-2");
  assert.equal(r.results[0].status, "updated");
  assert.equal(banco.tabelas.deals[0].value, 100);
  assert.equal(banco.tabelas.deals[0].company_id, null);
  assert.equal(banco.tabelas.companies.length, 0);
});

Deno.test("nada a preencher: skipped, sem update e com o negócio achado", async () => {
  const banco = novoBanco([negocio({ id: "d-1", value: 300, currency: "BRL", owner_id: "u-1", company_id: "co-1", close_date: "2026-12-01", custom_fields: { a: "1" } })]);
  const r = await importar(banco, [{ title: "Proposta Ana", contact_email: "ana@exemplo.com", value: "999", currency: "USD", "custom:a": "2" }]);
  assert.deepEqual(r.results[0], { row_number: 1, status: "skipped", entity_type: "deal", entity_id: "d-1" });
  assert.equal(r.skipped, 1);
  assert.ok(!banco.consultas.some((c) => c.tabela === "deals" && c.acao === "update"));
  assert.equal(banco.tabelas.deals[0].value, 300);
  assert.deepEqual(banco.tabelas.deals[0].custom_fields, { a: "1" });
});

Deno.test("o import_id do negócio achado não muda, nem quando algo é preenchido", async () => {
  const banco = novoBanco([negocio({ id: "d-1", import_id: "imp-1" })]);
  const r = await importar(banco, [{ title: "Proposta Ana", contact_email: "ana@exemplo.com", value: "50" }], "imp-2");
  assert.equal(r.results[0].status, "updated");
  assert.equal(banco.tabelas.deals[0].import_id, "imp-1");
  const update = banco.consultas.find((c) => c.tabela === "deals" && c.acao === "update")!;
  assert.ok(!("import_id" in (update.payload as object)));
});

Deno.test("P2: homônimo pelo primeiro nome não casa o negócio do outro: cria", async () => {
  const banco = novoBanco([negocio({ id: "d-js", title: "Orçamento", contact_id: "c-js", value: 5000, status: "won" })]);
  banco.tabelas.contacts.push({ id: "c-js", org_id: ORG, first_name: "João", last_name: "Silva", merged_into_id: null, custom_fields: {} });
  const r = await importar(banco, [{ title: "Orçamento", contact_name: "João Souza", value: "300" }]);
  assert.equal(r.results[0].status, "created");
  assert.equal(banco.tabelas.deals.length, 2);
  const velho = banco.tabelas.deals.find((x) => x.id === "d-js")!;
  assert.equal(velho.value, 5000);
  assert.equal(velho.status, "won");
  // Nem a busca do negócio pelo título acontece com contato fraco.
  assert.ok(!banco.consultas.some((c) => c.tabela === "deals" && c.acao === "select" && c.filtros.some((f) => f.col === "title")));
});

Deno.test("P2: o nome inteiro (caixa e espaços à parte) casa o negócio do mesmo contato", async () => {
  const banco = novoBanco([negocio({ id: "d-js", title: "Orçamento", contact_id: "c-js", value: 0 })]);
  banco.tabelas.contacts.push({ id: "c-js", org_id: ORG, first_name: "João", last_name: "Silva", merged_into_id: null, custom_fields: {} });
  const r = await importar(banco, [{ title: "Orçamento", contact_name: "joão   SILVA", value: "300" }]);
  assert.equal(r.results[0].status, "updated");
  assert.equal(r.results[0].entity_id, "d-js");
  assert.equal(banco.tabelas.deals[0].value, 300);
});

Deno.test("P4: e-mail, telefone ou nome que não existem não casam com o negócio sem contato", async () => {
  const linhas: Record<string, string>[] = [
    { title: "Proposta", contact_email: "nova@cliente.com", value: "100" },
    { title: "Proposta", contact_phone: "(11) 98888-7777", value: "100" },
    { title: "Proposta", contact_external_id: "x-9", value: "100" },
    { title: "Proposta", contact_name: "Zélia Nova", value: "100" },
  ];
  for (const linha of linhas) {
    const banco = novoBanco([negocio({ id: "d-x", title: "Proposta", contact_id: null, value: 0 })]);
    const r = await importar(banco, [linha]);
    assert.equal(r.results[0].status, "created", JSON.stringify(linha));
    assert.equal(banco.tabelas.deals.length, 2);
    assert.equal(banco.tabelas.deals[0].value, 0, "o negócio sem contato não muda");
  }
});

// ---- Contas da importação e recusa do exemplo ---------------------------------

Deno.test("somarContas: sem contas no banco, o total é o que já passou", () => {
  assert.deepEqual(somarContas(null, { created: 38, updated: 1, skipped: 0, error: 1 }), { total: 40, created: 38, updated: 1, skipped: 0, error: 1 });
  assert.deepEqual(somarContas("lixo", { created: 1, updated: 0, skipped: 0, error: 0 }), { total: 1, created: 1, updated: 0, skipped: 0, error: 0 });
});

Deno.test("somarContas: servidor e front gravando em série chegam aos mesmos números", () => {
  // Arquivo de 120 linhas em lotes de 50: o servidor soma, o front regrava o acumulado com total = 120.
  const lotes = [
    { created: 50, updated: 0, skipped: 0, error: 0 },
    { created: 40, updated: 5, skipped: 3, error: 2 },
    { created: 20, updated: 0, skipped: 0, error: 0 },
  ];
  let banco: unknown = null;
  const front = { created: 0, updated: 0, skipped: 0, error: 0 };
  lotes.forEach((lote, i) => {
    banco = somarContas(banco, lote);
    front.created += lote.created; front.updated += lote.updated; front.skipped += lote.skipped; front.error += lote.error;
    assert.deepEqual(banco, { total: i === 0 ? 50 : 120, ...front }, `lote ${i + 1}, servidor`);
    // O front grava entre os lotes (não depois do último: o fechamento grava o mesmo).
    if (i < lotes.length - 1) banco = { total: 120, ...front };
  });
  assert.deepEqual(banco, { total: 120, created: 110, updated: 5, skipped: 3, error: 2 });
});

Deno.test("temImportacaoComDados: só importação não desfeita em que algo entrou", () => {
  assert.equal(temImportacaoComDados([]), false);
  assert.equal(temImportacaoComDados([{ status: "undone", stats: { created: 10 } }]), false);
  assert.equal(temImportacaoComDados([{ status: "completed", stats: { created: 0, updated: 0, error: 4 } }]), false);
  assert.equal(temImportacaoComDados([{ status: "processing", stats: null }]), false);
  assert.equal(temImportacaoComDados([{ status: "processing", stats: { created: 40 } }]), true);
  assert.equal(temImportacaoComDados([{ status: "failed", stats: { updated: 2 } }]), true);
  assert.equal(temImportacaoComDados([{ status: "undone", stats: { created: 5 } }, { status: "completed", stats: { updated: 1 } }]), true);
});

// SEG-10: o `_` do e-mail é letra, não curinga.
Deno.test("e-mail com _ não acha o contato parecido (ana_b não é anaxb)", async () => {
  const banco = novoBanco([]);
  banco.tabelas.contacts.push({ id: "c-anaxb", org_id: ORG, email: "anaxb@exemplo.com", merged_into_id: null, custom_fields: {} });
  const r = await importar(banco, [{ title: "Proposta nova", contact_email: "ana_b@exemplo.com" }]);
  assert.equal(r.results[0].status, "created");
  assert.notEqual(banco.tabelas.deals[0].contact_id, "c-anaxb");
  const busca = banco.consultas.find((c) => c.tabela === "contacts" && c.filtros.some((f) => f.op === "ilike"))!;
  assert.deepEqual(busca.filtros.find((f) => f.op === "ilike"), { op: "ilike", col: "email", val: "ana\\_b@exemplo.com" });
});

Deno.test("e-mail igual sem diferença de maiúscula: acha o mesmo contato", async () => {
  const banco = novoBanco([]);
  const r = await importar(banco, [{ title: "Proposta Ana", contact_email: "ANA@Exemplo.com" }]);
  assert.equal(r.results[0].status, "created");
  assert.equal(banco.tabelas.deals[0].contact_id, "c-ana");
});
