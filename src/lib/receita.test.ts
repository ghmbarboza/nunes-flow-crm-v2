import { describe, it, expect, vi } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import jsonata from "jsonata";
import {
  type Avaliador, type Dependencias, type Envelope, type Receita, type TracePasso,
  LIMITE_CORPO_GUARDADO, MAX_PASSOS, dataBR, documento, executarEntrega, formatoDaEntrega, hashDaReceita, mascararCorpo, preverEntrega, reconstruirEntrega,
  registrarFuncoes, resolverUrl, telefone, validarReceita,
} from "../../supabase/functions/_shared/receita";

const PASTA_EXEMPLOS = resolve(__dirname, "../../supabase/functions/_shared/receitas/exemplos");
const exemplo = (nome: string): Receita => JSON.parse(readFileSync(resolve(PASTA_EXEMPLOS, nome), "utf8"));

// Igual ao avaliador do Deno (_shared/receitas/avaliador.ts): o contexto entra
// no registro para $now() e $millis() seguirem o `agora` da tentativa.
const avaliar: Avaliador = async (expressao, contexto) => {
  const e = jsonata(expressao);
  registrarFuncoes(e, contexto);
  return await e.evaluate(contexto);
};

interface Chamada { url: string; init: RequestInit; corpo: string | null }

/** fetch falso: devolve as respostas na ordem e guarda cada chamada. */
function fetchFalso(respostas: Array<{ status: number; corpo?: unknown } | Error>) {
  const chamadas: Chamada[] = [];
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    chamadas.push({ url, init, corpo: typeof init.body === "string" ? init.body : null });
    const r = respostas.shift() ?? { status: 200, corpo: {} };
    if (r instanceof Error) throw r;
    const corpo = r.corpo === undefined ? "" : typeof r.corpo === "string" ? r.corpo : JSON.stringify(r.corpo);
    return new Response(corpo, { status: r.status, headers: { "Content-Type": "application/json" } });
  });
  return { fetch, chamadas };
}

function deps(parcial: Partial<Dependencias> & { fetch: Dependencias["fetch"] }): Dependencias {
  return { avaliar, lerSegredo: async () => "chave-secreta", ...parcial };
}

const envelope = (event: string, data: Record<string, unknown>): Envelope => ({
  id: "evt-1", event, org_id: "org-1", occurred_at: "2026-11-05T15:00:00.000Z", source: "flowcrm", data,
});

const receitaBase = (passos: Receita["eventos"][string], extra: Partial<Receita> = {}): Receita => ({
  versao: 1, nome: "teste", base_url: "https://api.exemplo.com",
  auth: { tipo: "api_key", em: "header", nome: "X-Api-Key", segredo: "exemplo" },
  eventos: { "deal.won": passos },
  teste: { evento: "deal.won", data: { deal: { id: "d1" } } },
  ...extra,
});

describe("validação da receita", () => {
  it("aceita os três exemplos do repositório", () => {
    for (const nome of ["webhook-generico.json", "tiny-erp.json", "hubspot.json"]) {
      const r = validarReceita(exemplo(nome));
      expect(r.ok, `${nome}: ${JSON.stringify((r as { erros?: string[] }).erros)}`).toBe(true);
    }
  });

  it("recusa versão desconhecida, header de autenticação e teste sem evento", () => {
    const r = validarReceita({
      versao: 2, nome: "x", auth: { tipo: "nenhuma" },
      eventos: { "deal.won": [{ id: "a", metodo: "POST", url: "https://x.com", headers: { Authorization: "y" } }] },
      teste: { evento: "deal.lost", data: {} },
    });
    expect(r.ok).toBe(false);
    if (r.ok !== false) return;
    expect(r.erros.join("\n")).toMatch(/versao/);
    expect(r.erros.join("\n")).toMatch(/Authorization/);
    expect(r.erros.join("\n")).toMatch(/teste\.evento/);
  });

  it("recusa ids repetidos, tratar inválido e mais de 8 passos", () => {
    const passo = (id: string) => ({ id, metodo: "GET" as const, url: "/x" });
    const muitos = Array.from({ length: MAX_PASSOS + 1 }, (_, i) => passo(`p${i}`));
    const r = validarReceita(receitaBase([passo("a"), passo("a"), { ...passo("b"), tratar: { "404": "ignorar" as unknown as "falhar" } }]));
    expect(r.ok).toBe(false);
    if (r.ok === false) {
      expect(r.erros.join("\n")).toMatch(/repetido/);
      expect(r.erros.join("\n")).toMatch(/tratar\.404/);
    }
    const r2 = validarReceita(receitaBase(muitos));
    expect(r2.ok).toBe(false);
    if (r2.ok === false) expect(r2.erros.join("\n")).toMatch(/no máximo 8/);
  });

  it("exige segredo como nome de serviço, nunca o valor", () => {
    const r = validarReceita(receitaBase([{ id: "a", metodo: "GET", url: "/x" }], { auth: { tipo: "bearer", segredo: "sk-live-ABC123" } }));
    expect(r.ok).toBe(false);
  });
});

describe("funções auxiliares", () => {
  it("telefone, documento e dataBR", () => {
    expect(telefone("(11) 99999-8888")).toBe("5511999998888");
    expect(telefone("5511999998888")).toBe("5511999998888");
    expect(telefone("")).toBeNull();
    expect(documento("12.345.678/0001-95")).toBe("12345678000195");
    expect(dataBR("2026-11-05T02:30:00.000Z")).toBe("04/11/2026"); // 23:30 do dia 4 em São Paulo
  });
});

describe("URL", () => {
  const r = receitaBase([], { base_url: "https://api.exemplo.com/v1/" });
  it("resolve relativa à base_url e recusa http e endereço interno", () => {
    expect(resolverUrl(r, "/contatos")).toMatchObject({ ok: true });
    expect((resolverUrl(r, "contatos") as { url: URL }).url.toString()).toBe("https://api.exemplo.com/v1/contatos");
    expect(resolverUrl(r, "http://api.exemplo.com/x")).toMatchObject({ ok: false });
    expect(resolverUrl(r, "https://192.168.0.10/x")).toMatchObject({ ok: false });
    expect(resolverUrl(r, "https://localhost/x")).toMatchObject({ ok: false });
    expect(resolverUrl(r, "https://10.0.0.1/x", "https://10.0.0.1/functions/v1/integration-sandbox/")).toMatchObject({ ok: false });
    expect(resolverUrl(r, "https://10.0.0.1/functions/v1/integration-sandbox/abc/x", "https://10.0.0.1/functions/v1/integration-sandbox/")).toMatchObject({ ok: true });
  });
});

describe("execução", () => {
  it("entrega o exemplo do Tiny: busca sem resultado, inclui cliente, inclui pedido", async () => {
    const receita = exemplo("tiny-erp.json");
    const { fetch, chamadas } = fetchFalso([
      { status: 200, corpo: { retorno: { status: "Erro", codigo_erro: 20 } } },
      { status: 200, corpo: { retorno: { status: "OK", registros: [{ registro: { id: 777 } }] } } },
      { status: 200, corpo: { retorno: { status: "OK", registros: [{ registro: { id: 900, numero: 42 } }] } } },
    ]);
    const res = await executarEntrega(receita, envelope("deal.won", receita.teste.data), deps({ fetch, lerSegredo: async () => "TOKEN-TINY" }));
    expect(res.ok).toBe(true);
    expect(chamadas).toHaveLength(3);
    // chave em query, mascarada no trace
    expect(chamadas[0].url).toContain("token=TOKEN-TINY");
    expect(res.trace[0].url).toContain("token=***");
    expect(res.trace[0].url).not.toContain("TOKEN-TINY");
    // form-encoded com o JSON do Tiny dentro
    expect(chamadas[1].init.headers).toMatchObject({ "Content-Type": "application/x-www-form-urlencoded" });
    const form = new URLSearchParams(chamadas[1].corpo!);
    expect(JSON.parse(form.get("contato")!).contatos[0].contato.cpf_cnpj).toBe("12345678000195");
    // captura nula não entra em ctx: o passo de incluir rodou e o pedido usou o id capturado
    expect(res.trace[0].captura).toEqual({});
    expect(res.trace[1].captura).toEqual({ cliente_id: 777 });
    const pedido = JSON.parse(new URLSearchParams(chamadas[2].corpo!).get("pedido")!);
    expect(pedido.pedido.cliente.codigo).toBe(777);
    expect(Array.isArray(pedido.pedido.itens)).toBe(true);
    expect(pedido.pedido.data_pedido).toBe("05/11/2026");
    expect(res.trace[2].captura).toEqual({ pedido_id: 900, pedido_numero: 42 });
    // nenhum header de autenticação no trace
    expect(JSON.stringify(res.trace)).not.toMatch(/TOKEN-TINY|Authorization/);
  });

  it("pula o passo de criar quando a busca encontra (quando + captura)", async () => {
    const receita = exemplo("hubspot.json");
    const { fetch, chamadas } = fetchFalso([
      { status: 200, corpo: { access_token: "tok-1" } },
      { status: 200, corpo: { total: 1, results: [{ id: "123" }] } },
      { status: 200, corpo: { id: "123" } },
    ]);
    const lerSegredo = async () => JSON.stringify({ client_id: "cid", client_secret: "csec", refresh_token: "r-1" });
    const res = await executarEntrega(receita, envelope("contact.updated", receita.teste.data), deps({ fetch, lerSegredo }));
    expect(res.ok).toBe(true);
    expect(chamadas[0].url).toBe("https://api.hubapi.com/oauth/v1/token");
    expect(chamadas[0].corpo).toContain("grant_type=refresh_token");
    expect(chamadas[1].init.headers).toMatchObject({ Authorization: "Bearer tok-1" });
    expect(res.trace.map((t) => t.id + (t.pulado ? ":pulado" : ""))).toEqual(["buscar_contato", "criar_contato:pulado", "atualizar_contato"]);
    expect(chamadas[2].init.method).toBe("PATCH");
    expect(chamadas[2].url).toBe("https://api.hubapi.com/crm/v3/objects/contacts/123");
  });

  it("regrava o segredo quando o refresh devolve um refresh_token novo", async () => {
    const receita = exemplo("hubspot.json");
    const { fetch } = fetchFalso([{ status: 200, corpo: { access_token: "tok", refresh_token: "r-2" } }, { status: 200, corpo: { total: 0 } }, { status: 201, corpo: { id: "9" } }]);
    const gravarSegredo = vi.fn(async () => {});
    const lerSegredo = async () => JSON.stringify({ client_id: "cid", client_secret: "csec", refresh_token: "r-1" });
    await executarEntrega(receita, envelope("contact.updated", receita.teste.data), deps({ fetch, lerSegredo, gravarSegredo }));
    expect(gravarSegredo).toHaveBeenCalledWith("hubspot", JSON.stringify({ client_id: "cid", client_secret: "csec", refresh_token: "r-2" }));
  });

  it("5xx e timeout são temporários; 4xx é definitivo; tratar muda a regra", async () => {
    const r = receitaBase([{ id: "a", metodo: "POST", url: "/x", corpo: { ok: true } }]);
    const ev = envelope("deal.won", {});
    const r500 = await executarEntrega(r, ev, deps({ fetch: fetchFalso([{ status: 503, corpo: "fora" }]).fetch }));
    expect(r500).toMatchObject({ ok: false, definitivo: false, status_code: 503 });
    const rTimeout = await executarEntrega(r, ev, deps({ fetch: fetchFalso([new Error("The operation was aborted due to timeout")]).fetch }));
    expect(rTimeout).toMatchObject({ ok: false, definitivo: false, status_code: null });
    expect(rTimeout.erro).toMatch(/não respondeu/);
    const r400 = await executarEntrega(r, ev, deps({ fetch: fetchFalso([{ status: 422, corpo: { erro: "campo" } }]).fetch }));
    expect(r400).toMatchObject({ ok: false, definitivo: true, status_code: 422 });
    const rTratar = receitaBase([{ id: "a", metodo: "POST", url: "/x", tratar: { "409": "sucesso" } }, { id: "b", metodo: "POST", url: "/y" }]);
    const { fetch, chamadas } = fetchFalso([{ status: 409, corpo: { erro: "duplicado" } }]);
    const r409 = await executarEntrega(rTratar, ev, deps({ fetch }));
    expect(r409).toMatchObject({ ok: true, status_code: 409 });
    expect(chamadas).toHaveLength(1); // "sucesso" encerra sem rodar o passo b
  });

  it("segredo ausente é falha definitiva sem nenhuma requisição", async () => {
    const r = receitaBase([{ id: "a", metodo: "POST", url: "/x" }]);
    const { fetch } = fetchFalso([]);
    const res = await executarEntrega(r, envelope("deal.won", {}), deps({ fetch, lerSegredo: async () => null }));
    expect(res).toMatchObject({ ok: false, definitivo: true });
    expect(res.erro).toMatch(/Vault/);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("bloqueia endereço interno e cabeçalho de autenticação no passo", async () => {
    const interno = receitaBase([{ id: "a", metodo: "GET", url: "https://127.0.0.1/admin" }]);
    const { fetch } = fetchFalso([]);
    const res = await executarEntrega(interno, envelope("deal.won", {}), deps({ fetch }));
    expect(res).toMatchObject({ ok: false, definitivo: true });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("monta idempotência, graphql e headers com expressão", async () => {
    const r = receitaBase([{
      id: "gql", metodo: "POST", url: "/graphql", corpo_formato: "graphql", idempotencia: "Idempotency-Key",
      headers: { "X-Evento": "= evento.event" },
      corpo: { query: "mutation($t: String!) { criar(titulo: $t) { id } }", variables: { t: "= evento.data.deal.title" } },
      captura: { id: "= resposta.data.criar.id" },
    }]);
    const { fetch, chamadas } = fetchFalso([{ status: 200, corpo: { data: { criar: { id: "g1" } } } }]);
    const res = await executarEntrega(r, envelope("deal.won", { deal: { title: "Plano" } }), deps({ fetch }));
    expect(res.ok).toBe(true);
    expect(chamadas[0].init.headers).toMatchObject({ "Idempotency-Key": "evt-1-gql", "X-Evento": "deal.won", "X-Api-Key": "chave-secreta", "Content-Type": "application/json" });
    expect(JSON.parse(chamadas[0].corpo!)).toEqual({ query: "mutation($t: String!) { criar(titulo: $t) { id } }", variables: { t: "Plano" } });
    expect(res.trace[0].captura).toEqual({ id: "g1" });
  });

  it("evento sem passos na receita não envia e conta como sucesso", async () => {
    const r = receitaBase([{ id: "a", metodo: "POST", url: "/x" }]);
    const { fetch } = fetchFalso([]);
    const res = await executarEntrega(r, envelope("deal.lost", {}), deps({ fetch }));
    expect(res.ok).toBe(true);
    expect(res.resposta).toMatch(/Não enviado/);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("prévia", () => {
  it("monta as requisições sem enviar e sem ler segredo", async () => {
    const receita = exemplo("tiny-erp.json");
    const fetch = vi.fn();
    const ev = envelope("deal.won", receita.teste.data);
    const previa = await preverEntrega(receita, ev, { avaliar });
    expect(previa.ok).toBe(true);
    if (previa.ok !== true) return;
    expect(previa.autenticacao).toMatch(/"token"/);
    expect(previa.passos.map((p) => p.id)).toEqual(["buscar_cliente", "incluir_cliente", "incluir_pedido"]);
    expect(previa.passos[0].url).toBe("https://api.tiny.com.br/api2/contatos.pesquisa.php");
    expect(previa.passos[0].corpo).toContain("pesquisa=12345678000195");
    expect(JSON.stringify(previa)).not.toMatch(/TOKEN|Authorization/);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("benchmark Gestor ERP (receitas/benchmark/gestor-erp)", () => {
  const PASTA_BENCHMARK = resolve(__dirname, "../../supabase/functions/_shared/receitas/benchmark");
  const receita = (): Receita => JSON.parse(readFileSync(resolve(PASTA_BENCHMARK, "gestor-erp/receita.json"), "utf8"));
  // Envelope como o FlowCRM manda de verdade (WEBHOOKS.md): sem document, sem products.
  const ganho = envelope("deal.won", {
    deal: { id: "d-77", title: "Plano anual", value: 4500, status: "won", stage: { id: "s9", name: "Fechamento" } },
    contact: { id: "c-1", name: "Maria Souza", email: "Maria@Empresa.com.br", whatsapp: "(11) 99999-8888", company: { name: "Empresa X" } },
  });

  it("a receita esperada passa pelo schema", () => {
    const r = validarReceita(receita());
    expect(r.ok, JSON.stringify((r as { erros?: string[] }).erros)).toBe(true);
  });

  it("negócio ganho: busca por e-mail, cadastra o cliente e emite o pedido em reais com idempotência", async () => {
    const { fetch, chamadas } = fetchFalso([
      { status: 200, corpo: { dados: [], total: 0 } },
      { status: 201, corpo: { id: 7001, nome: "Maria Souza" } },
      { status: 201, corpo: { id: 9001, numero: "PED-009001", status: "aberto", total: 4500 } },
    ]);
    const res = await executarEntrega(receita(), ganho, deps({ fetch, lerSegredo: async (s) => (s === "gestor_erp" ? "gst_123" : null) }));
    expect(res.ok, res.erro ?? "").toBe(true);
    expect(res.trace.map((t) => t.id)).toEqual(["buscar_cliente", "criar_cliente", "criar_pedido"]);

    const [busca, cliente, pedido] = chamadas;
    expect(busca.url).toBe("https://api.gestorerp.com.br/v1/clientes?email=Maria%40Empresa.com.br");
    expect((busca.init.headers as Record<string, string>)["X-Api-Key"]).toBe("gst_123");
    expect(JSON.parse(cliente.corpo!)).toEqual({ nome: "Maria Souza", cpf_cnpj: null, email: "Maria@Empresa.com.br", telefone: "5511999998888" });
    expect(JSON.parse(pedido.corpo!)).toEqual({
      cliente_id: 7001, numero_externo: "d-77", data_emissao: "2026-11-05",
      itens: [{ descricao: "Plano anual", quantidade: 1, valor_unitario: 4500 }],
      observacoes: "FlowCRM · negócio d-77 · Plano anual",
    });
    expect((pedido.init.headers as Record<string, string>)["Idempotency-Key"]).toBe("evt-1-criar_pedido");
    expect(res.trace[2].captura).toEqual({ pedido_id: 9001, pedido_numero: "PED-009001" });
  });

  it("cliente já existe e pedido repetido: pula o cadastro e trata o 409 como sucesso, capturando o pedido original", async () => {
    const { fetch, chamadas } = fetchFalso([
      { status: 200, corpo: { dados: [{ id: 4821, nome: "Loja Exemplo Ltda" }], total: 1 } },
      { status: 409, corpo: { erro: "pedido já existe", pedido: { id: 9001, numero: "PED-009001" } } },
    ]);
    const res = await executarEntrega(receita(), ganho, deps({ fetch }));
    expect(res.ok).toBe(true);
    expect(chamadas).toHaveLength(2);
    expect(res.trace[1]).toEqual({ id: "criar_cliente", pulado: true, agora: expect.any(String) });
    expect(res.trace[2]).toMatchObject({ id: "criar_pedido", status: 409, tratamento: "sucesso", captura: { pedido_id: 9001, pedido_numero: "PED-009001" } });
    expect(JSON.parse(chamadas[1].corpo!).cliente_id).toBe(4821);
  });

  it("422 do ERP é falha definitiva com os campos no trace; 500 vai para nova tentativa", async () => {
    const invalido = await executarEntrega(receita(), ganho, deps({ fetch: fetchFalso([
      { status: 200, corpo: { dados: [{ id: 4821 }], total: 1 } },
      { status: 422, corpo: { erro: "campos inválidos", campos: { "itens[0].valor_unitario": "maior que zero (em reais)" } } },
    ]).fetch }));
    expect(invalido).toMatchObject({ ok: false, definitivo: true, status_code: 422 });
    expect(invalido.trace.map((t) => t.id)).toEqual(["buscar_cliente", "criar_cliente", "criar_pedido"]);
    expect(invalido.trace[2]).toMatchObject({ status: 422, tratamento: "falhar" });
    expect(invalido.trace[2].resposta).toContain("valor_unitario");

    const fora = await executarEntrega(receita(), ganho, deps({ fetch: fetchFalso([{ status: 500, corpo: { erro: "sandbox configurada para falhar" } }]).fetch }));
    expect(fora).toMatchObject({ ok: false, definitivo: false, status_code: 500 });
    expect(fora.trace).toHaveLength(1);
  });
});

describe("versão da receita (hashDaReceita)", () => {
  it("é o SHA-256 do JSON canônico: mesma receita com chaves em outra ordem dá o mesmo hash", async () => {
    const h1 = await hashDaReceita({ a: 1, b: { c: 2, d: 3 } });
    const h2 = await hashDaReceita({ b: { d: 3, c: 2 }, a: 1 });
    expect(h1).toMatch(/^[0-9a-f]{64}$/);
    expect(h2).toBe(h1);
    expect(h1).toBe(createHash("sha256").update('{"a":1,"b":{"c":2,"d":3}}').digest("hex"));
  });

  it("muda quando um valor muda, e a ordem dos arrays conta", async () => {
    const base = await hashDaReceita({ a: 1, b: { c: 2, d: 3 } });
    expect(await hashDaReceita({ a: 1, b: { c: 2, d: 4 } })).not.toBe(base);
    expect(await hashDaReceita({ l: [1, 2] })).not.toBe(await hashDaReceita({ l: [2, 1] }));
  });

  it("uma receita de verdade, relida do jsonb com as chaves embaralhadas, mantém o hash", async () => {
    const receita = exemplo("tiny-erp.json");
    const embaralhar = (v: unknown): unknown => Array.isArray(v)
      ? v.map(embaralhar)
      : v && typeof v === "object"
        ? Object.fromEntries(Object.entries(v as Record<string, unknown>).reverse().map(([k, x]) => [k, embaralhar(x)]))
        : v;
    expect(await hashDaReceita(embaralhar(receita))).toBe(await hashDaReceita(receita));
  });
});

describe("máscara do corpo guardado na falha (mascararCorpo)", () => {
  it("mascara e-mail, CPF, CNPJ e telefone, formatados ou não, mantendo a pontuação", () => {
    expect(mascararCorpo("maria@empresa.com")).toBe("m***@empresa.com");
    expect(mascararCorpo("Maria.Souza+crm@empresa.com.br")).toBe("M***@empresa.com.br");
    expect(mascararCorpo("123.456.789-01")).toBe("•••.•••.•••-01");
    expect(mascararCorpo("12345678901")).toBe("•••••••••01");
    expect(mascararCorpo("12.345.678/0001-95")).toBe("••.•••.•••/••••-95");
    expect(mascararCorpo("12345678000195")).toBe("••••••••••••95");
    expect(mascararCorpo("5511999998888")).toBe("•••••••••••88");
    expect(mascararCorpo("(11) 99999-8888")).toBe("(••) •••••-••88");
    expect(mascararCorpo("+55 11 99999-8888")).toBe("+•• •• •••••-••88");
    expect(mascararCorpo("1133334444")).toBe("••••••••44");
  });

  it("mascara dentro de um corpo JSON, sem mexer no resto", () => {
    const corpo = JSON.stringify({
      nome: "Maria Souza", email: "maria@empresa.com", cpf: "123.456.789-01", fone: "5511999998888",
      valor: 1250.9, criado: "2026-11-06T12:34:56.000Z", id: "d-77",
    });
    const m = mascararCorpo(corpo);
    expect(JSON.parse(m)).toEqual({
      nome: "Maria Souza", email: "m***@empresa.com", cpf: "•••.•••.•••-01", fone: "•••••••••••88",
      valor: 1250.9, criado: "2026-11-06T12:34:56.000Z", id: "d-77",
    });
  });

  it("não mascara datas, horas, valores, ids curtos nem UUIDs", () => {
    const intactos = [
      "2026-11-06", "2026-11-06T12:34:56.000Z", "2026-11-06T12:34:56-03:00", "2026-11-06 12:34:56", "06/11/2026", "06/11/2026 12:34",
      "1250.90", "125090", "4500", "R$ 1.250,90", "123456789", "pedido 987654321",
      "123e4567-e89b-12d3-a456-426614174000", "550e8400-e29b-41d4-a716-446655440000", "PED-009001",
      '{"value":4500,"probability":60,"quantity":1}',
    ];
    for (const t of intactos) expect(mascararCorpo(t), t).toBe(t);
  });

  it("mascara antes de cortar e corta em 4096 com o aviso", () => {
    const curto = "x".repeat(100);
    expect(mascararCorpo(curto)).toBe(curto);
    // O CPF atravessa o limite: cortar antes de mascarar deixaria "123456" à mostra.
    const texto = `${"x".repeat(4090)} 12345678901 fim`;
    const m = mascararCorpo(texto);
    expect(m.endsWith(" …(cortado)")).toBe(true);
    expect(m.length).toBe(4096 + " …(cortado)".length);
    expect(m).not.toMatch(/\d/);
    expect(mascararCorpo("a".repeat(20), 10)).toBe(`${"a".repeat(10)} …(cortado)`);
  });

  /** Algum trecho de 6 dígitos seguidos do número original aparece na saída? */
  const vazou = (saida: string, numero: string) => {
    const d = numero.replace(/\D/g, "");
    const so = saida.replace(/\D/g, "");
    for (let i = 0; i + 6 <= d.length; i++) if (so.includes(d.slice(i, i + 6))) return true;
    return false;
  };

  it("pega CPF, CNPJ e telefone depois de quebra de linha, em link, colados por espaço ou barra e grudados em letra", () => {
    const casos: Array<[string, string, string[]]> = [
      ["\\n antes do CPF", JSON.stringify({ obs: "Dados do cliente:\n12345678901" }), ["12345678901"]],
      ["\\n antes do CPF formatado", JSON.stringify({ obs: "Cliente\n123.456.789-01" }), ["12345678901"]],
      ["\\t antes do CPF", JSON.stringify({ obs: "CPF\t12345678901" }), ["12345678901"]],
      ["\\n antes do fone", JSON.stringify({ obs: "Fone:\n(11) 99999-8888" }), ["11999998888"]],
      ["\\n em texto cru", "Segue meu CPF:\\n123.456.789-01", ["12345678901"]],
      ["link do WhatsApp", JSON.stringify({ link: "https://wa.me/5511999998888" }), ["5511999998888"]],
      ["caminho de URL", JSON.stringify({ link: "https://api.x.com/clientes/12345678901" }), ["12345678901"]],
      ["caminho de URL em texto", "GET https://api.x.com/clientes/12345678901?x=1", ["12345678901"]],
      ["CPF e fone por espaço", JSON.stringify({ obs: "Maria 123.456.789-01 (11) 99999-8888" }), ["12345678901", "11999998888"]],
      ["dois fones por espaço", JSON.stringify({ fones: "11999998888 11988887777" }), ["11999998888", "11988887777"]],
      ["dois fones por barra", JSON.stringify({ fones: "11999998888/11988887777" }), ["11999998888", "11988887777"]],
      ["data e fone", JSON.stringify({ obs: "06/11/2026 11999998888" }), ["11999998888"]],
      ["CNPJ e fone", "12.345.678/0001-95 11999998888", ["12345678000195", "11999998888"]],
      ["CPF grudado em letra", JSON.stringify({ obs: "CPF12345678901" }), ["12345678901"]],
      ["fone com ramal", JSON.stringify({ obs: "11999998888x12" }), ["11999998888"]],
      ["CPF número no JSON", '{"cpf":12345678901}', ["12345678901"]],
      ["fone número no JSON", '{"fone":5511999998888}', ["5511999998888"]],
      ["GraphQL inline", JSON.stringify({ query: 'mutation { criar(cpf: "12345678901", fone: "(11) 99999-8888") { id } }', variables: {} }), ["12345678901", "11999998888"]],
      ["form decodificado", "nome=Maria&cpf=123.456.789-01&fone=(11) 99999-8888", ["12345678901", "11999998888"]],
      ["fone com espaços", "+55 (11) 9 9999-8888", ["5511999998888"]],
      ["CPF com espaços", "123 456 789 01", ["12345678901"]],
    ];
    for (const [rotulo, texto, numeros] of casos) {
      const saida = mascararCorpo(texto);
      for (const n of numeros) expect(vazou(saida, n), `${rotulo}: ${saida}`).toBe(false);
    }
    // A pontuação e o texto em volta ficam; só os 2 últimos dígitos de cada número aparecem.
    expect(mascararCorpo("CPF12345678901")).toBe("CPF•••••••••01");
    expect(mascararCorpo("https://wa.me/5511999998888")).toBe("https://wa.me/•••••••••••88");
    expect(mascararCorpo("11999998888/11988887777")).toBe("•••••••••88/•••••••••77");
    expect(mascararCorpo("Maria 123.456.789-01 (11) 99999-8888")).toBe("Maria •••.•••.•••-01 (••) •••••-••88");
    expect(mascararCorpo("06/11/2026 11999998888")).toBe("06/11/2026 •••••••••88");
  });

  it("pega e-mail com acento, codificado (%40), depois de quebra de linha e o JID do WhatsApp", () => {
    expect(mascararCorpo("joão.silva@empresa.com.br")).toBe("j***@empresa.com.br");
    expect(mascararCorpo(JSON.stringify({ link: "https://x.com/?email=maria.souza%40empresa.com" })))
      .toBe(JSON.stringify({ link: "https://x.com/?email=m***%40empresa.com" }));
    expect(mascararCorpo(JSON.stringify({ obs: "Contato:\nmaria.souza@empresa.com" })))
      .toBe(JSON.stringify({ obs: "Contato:\nm***@empresa.com" }));
    expect(mascararCorpo("Contato:\\nmaria.souza@empresa.com")).not.toContain("maria");
    expect(mascararCorpo("MARIA@EMPRESA.COM.BR")).toBe("M***@EMPRESA.COM.BR");
    expect(mascararCorpo("5511999998888@s.whatsapp.net")).toBe("5***@s.whatsapp.net");
    // Sem domínio com ponto não é e-mail.
    expect(mascararCorpo("@usuario e a@b")).toBe("@usuario e a@b");
  });

  it("corpo JSON volta JSON, com os valores de texto mascarados", () => {
    const corpo = JSON.stringify({ contato: { email: "maria@empresa.com", obs: "CPF:\n123.456.789-01" }, lista: ["11999998888", 7, true, null] });
    const m = mascararCorpo(corpo);
    expect(JSON.parse(m)).toEqual({ contato: { email: "m***@empresa.com", obs: "CPF:\n•••.•••.•••-01" }, lista: ["•••••••••88", 7, true, null] });
    // Corpo que só parece JSON é tratado como texto.
    expect(mascararCorpo("{quebrado 12345678901")).toBe("{quebrado •••••••••01");
  });

  it("corpo JSON com muitos itens pequenos não solta dado pessoal depois da janela", () => {
    const muitosObjetos = JSON.stringify({
      itens: Array.from({ length: 480 }, () => ({ q: 0 })),
      cliente: { cpf: "123.456.789-01", email: "maria.souza@empresa.com" },
      fone: 11999998888,
    });
    const muitasListas = JSON.stringify({ a: Array.from({ length: 900 }, () => [0]), cpf: 12345678901, celular: "11988887777" });
    const chaves = JSON.stringify({ itens: Array.from({ length: 700 }, () => ({})), "12345678901": "x" });
    for (const corpo of [muitosObjetos, muitasListas, chaves]) {
      const m = mascararCorpo(corpo);
      expect(m.length).toBeLessThanOrEqual(LIMITE_CORPO_GUARDADO + 20);
      for (const pessoal of ["123.456.789-01", "12345678901", "11999998888", "11988887777", "maria.souza"]) {
        expect(m, `${pessoal} em ${corpo.slice(0, 40)}`).not.toContain(pessoal);
      }
    }
  });

  it("não mascara datas, horas ISO, valores, UUIDs, milissegundos desde 1970 nem valor em reais acima de 1 bilhão", () => {
    const intactos = [
      "2026-11-06T12:34:56.123456Z", "06/11/2026 12:34:56", "12:34:56", "01310-100",
      "12500000.00", "R$ 1.250.000.000,00", '{"valor":123.45678901}', '{"lat":-23.55051999,"lng":-46.63330949}',
      '{"ts":1730900000000}', '{"ts":"1730900000000"}', "1730900000000",
      '{"id":"11999998-8881-4abc-9def-0123456789ab"}', "11999998-8881-4ABC-9DEF-0123456789AB",
      '{"criado":"2026-11-06T12:34:56.000Z","valor":"1.250.000.000,00"}',
    ];
    for (const t of intactos) expect(mascararCorpo(t), t).toBe(t);
  });

  it("é linear: 60 mil caracteres sem @ nem separador levam bem menos de 100 ms", () => {
    const base64url = (n: number) => {
      const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
      let s = "";
      let x = 12345;
      for (let i = 0; i < n; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; s += abc[x % 64]; }
      return s;
    };
    const corpos = [
      "k".repeat(60_000),
      JSON.stringify({ texto: "k".repeat(60_000), fone: "(11) 99999-8888" }),
      JSON.stringify({ anexo: base64url(60_000) }),
      "a.".repeat(30_000),
      `${"1".repeat(60_000)}x`,
      "1 ".repeat(30_000),
      `${"a".repeat(30_000)}@${"b".repeat(30_000)}`,
      "a@".repeat(30_000),
      "x%40".repeat(15_000),
      `${"a".repeat(4300)}%40`.repeat(14),
      JSON.stringify(Array.from({ length: 3000 }, (_, i) => ({ id: i, email: `pessoa${i}@empresa.com`, cpf: "123.456.789-01" }))),
    ];
    for (const corpo of corpos) {
      const t0 = performance.now();
      const m = mascararCorpo(corpo);
      const ms = performance.now() - t0;
      expect(ms, `${corpo.slice(0, 20)}… (${corpo.length}): ${ms.toFixed(1)} ms`).toBeLessThan(100);
      expect(m.length).toBeLessThanOrEqual(4096 + " …(cortado)".length);
    }
    // No JSON grande, o que aparece até o corte está mascarado.
    const grande = mascararCorpo(corpos[corpos.length - 1]);
    expect(grande.endsWith(" …(cortado)")).toBe(true);
    expect(grande).toContain('"email":"p***@empresa.com"');
    expect(grande).not.toMatch(/pessoa\d|123\.456/);
  });

  it("o corte não parte um emoji ao meio", () => {
    const corpo = JSON.stringify({ texto: `${"a ".repeat(2042)}a😀😀 fim` });
    const m = mascararCorpo(corpo);
    const antes = m.slice(0, m.indexOf(" …(cortado)"));
    const ultimo = antes.charCodeAt(antes.length - 1);
    expect(ultimo >= 0xd800 && ultimo <= 0xdbff).toBe(false);
  });
});

describe("trace: agora em todo item, corpo só no passo que falhou", () => {
  const AGORA = "2026-11-06T15:00:00.000Z";
  const relogio = () => new Date(AGORA);
  const contato = { name: "Maria Souza", email: "maria@empresa.com", document: "123.456.789-01", whatsapp: "(11) 99999-8888" };

  it("4xx: o corpo enviado fica mascarado no passo que falhou; os outros só têm agora", async () => {
    const r = receitaBase([
      { id: "talvez", metodo: "POST", url: "/talvez", quando: "= false" },
      { id: "buscar", metodo: "GET", url: "/clientes", query: { email: "= evento.data.contact.email" }, captura: { cliente_id: "= resposta.id" } },
      { id: "criar", metodo: "POST", url: "/pedidos", corpo: { cliente: "= ctx.cliente_id", cpf: "= evento.data.contact.document", email: "= evento.data.contact.email", quando: "= agora" } },
    ]);
    const { fetch, chamadas } = fetchFalso([{ status: 200, corpo: { id: 7 } }, { status: 422, corpo: { erro: "campo" } }]);
    const res = await executarEntrega(r, envelope("deal.won", { contact: contato }), deps({ fetch, agora: relogio }));
    expect(res).toMatchObject({ ok: false, definitivo: true, status_code: 422 });
    expect(res.trace.map((t) => t.id)).toEqual(["talvez", "buscar", "criar"]);
    for (const t of res.trace) expect(t.agora).toBe(AGORA);
    expect(res.trace[0]).toEqual({ id: "talvez", pulado: true, agora: AGORA });
    expect(res.trace[1]).not.toHaveProperty("corpo");
    // Um relógio só: o `agora` das expressões é o do trace.
    expect(JSON.parse(chamadas[1].corpo!).quando).toBe(AGORA);
    expect(JSON.parse(res.trace[2].corpo!)).toEqual({ cliente: 7, cpf: "•••.•••.•••-01", email: "m***@empresa.com", quando: AGORA });
    expect(JSON.stringify(res.trace)).not.toMatch(/maria@|123\.456/);
  });

  it("5xx e timeout guardam o corpo; GET que falha não tem corpo; passo que nem montou também não", async () => {
    const post = receitaBase([{ id: "a", metodo: "POST", url: "/x", corpo: { fone: "= evento.data.contact.whatsapp" } }]);
    const ev = envelope("deal.won", { contact: contato });
    const r503 = await executarEntrega(post, ev, deps({ fetch: fetchFalso([{ status: 503 }]).fetch, agora: relogio }));
    expect(r503.trace[0]).toMatchObject({ status: 503, tratamento: "tentar_depois", agora: AGORA, corpo: '{"fone":"(••) •••••-••88"}' });
    const rTimeout = await executarEntrega(post, ev, deps({ fetch: fetchFalso([new Error("The operation was aborted due to timeout")]).fetch, agora: relogio }));
    expect(rTimeout.trace[0]).toMatchObject({ status: null, corpo: '{"fone":"(••) •••••-••88"}' });

    const get = receitaBase([{ id: "a", metodo: "GET", url: "/x" }]);
    const rGet = await executarEntrega(get, ev, deps({ fetch: fetchFalso([{ status: 500 }]).fetch, agora: relogio }));
    expect(rGet.trace[0]).toMatchObject({ status: 500, agora: AGORA });
    expect(rGet.trace[0]).not.toHaveProperty("corpo");

    const interno = receitaBase([{ id: "a", metodo: "POST", url: "https://127.0.0.1/x", corpo: { a: 1 } }]);
    const rInterno = await executarEntrega(interno, ev, deps({ fetch: fetchFalso([]).fetch, agora: relogio }));
    expect(rInterno.trace).toEqual([{ id: "a", erro: expect.stringMatching(/interno/), agora: AGORA }]);
  });

  it("erro de captura guarda o corpo; sucesso não guarda corpo em nenhum passo", async () => {
    const r = receitaBase([{ id: "a", metodo: "POST", url: "/x", corpo: { email: "= evento.data.contact.email" }, captura: { id: "= $quebrada()" } }]);
    const ev = envelope("deal.won", { contact: contato });
    const rCaptura = await executarEntrega(r, ev, deps({ fetch: fetchFalso([{ status: 200, corpo: { id: 1 } }]).fetch, agora: relogio }));
    expect(rCaptura.ok).toBe(false);
    expect(rCaptura.trace[0]).toMatchObject({ erro: expect.stringMatching(/captura/), corpo: '{"email":"m***@empresa.com"}' });

    const receita = exemplo("tiny-erp.json");
    const ok = await executarEntrega(receita, envelope("deal.won", receita.teste.data), deps({ fetch: fetchFalso([
      { status: 200, corpo: { retorno: { status: "Erro" } } },
      { status: 200, corpo: { retorno: { registros: [{ registro: { id: 1 } }] } } },
      { status: 200, corpo: { retorno: { registros: [{ registro: { id: 2, numero: 3 } }] } } },
    ]).fetch, agora: relogio }));
    expect(ok.ok).toBe(true);
    for (const t of ok.trace) { expect(t.agora).toBe(AGORA); expect(t).not.toHaveProperty("corpo"); }
  });

  it("corpo em form é guardado decodificado, para a máscara pegar e-mail e documento", async () => {
    const receita = exemplo("tiny-erp.json");
    const dados = { ...receita.teste.data, contact: { ...(receita.teste.data.contact as Record<string, unknown>), ...contato } };
    const res = await executarEntrega(receita, envelope("deal.won", dados), deps({ fetch: fetchFalso([
      { status: 200, corpo: { retorno: { status: "Erro" } } },
      { status: 500, corpo: "fora do ar" },
    ]).fetch, agora: relogio }));
    const corpo = res.trace[1].corpo!;
    expect(res.trace[1]).toMatchObject({ id: "incluir_cliente", status: 500 });
    expect(corpo).toMatch(/^formato=json&contato=\{/);
    expect(corpo).toContain('"email":"m***@empresa.com"');
    expect(corpo).toContain('"cpf_cnpj":"•••••••••01"');
    expect(corpo).toContain('"fone":"•••••••••••88"');
    expect(corpo).not.toMatch(/maria@|12345678901|5511999998888|%40/);
  });
});

describe("reconstrução (Ver o que foi enviado)", () => {
  const AGORA = "2026-11-06T15:00:00.000Z";
  const receita = receitaBase([
    { id: "buscar", metodo: "GET", url: "/clientes", query: { email: "= evento.data.contact.email" }, captura: { cliente_id: "= resposta.dados[0].id" } },
    { id: "criar", metodo: "POST", url: "/clientes", quando: "= $not($exists(ctx.cliente_id))", corpo: { nome: "= evento.data.contact.name" } },
    {
      id: "pedido", metodo: "POST", url: "= '/clientes/' & ctx.cliente_id & '/pedidos'", idempotencia: "Idempotency-Key",
      corpo: { cliente_id: "= ctx.cliente_id", emitido_em: "= agora", valor: "= evento.data.deal.value" },
    },
    { id: "nota", metodo: "POST", url: "/notas", corpo: { pedido: "= ctx.pedido_id" } },
  ]);
  const ev = envelope("deal.won", { deal: { id: "d-1", value: 4500 }, contact: { name: "Maria Souza", email: "maria@empresa.com" } });

  it("remonta enviado (com captura e o agora da tentativa), pulado e não enviado, igual ao que saiu", async () => {
    const { fetch, chamadas } = fetchFalso([
      { status: 200, corpo: { dados: [{ id: 4821 }] } },
      { status: 422, corpo: { erro: "valor" } },
    ]);
    const res = await executarEntrega(receita, ev, deps({ fetch, agora: () => new Date(AGORA) }));
    expect(res).toMatchObject({ ok: false, status_code: 422 });
    expect(chamadas).toHaveLength(2);

    const avaliarEspiao = vi.fn(avaliar);
    const r = await reconstruirEntrega(receita, ev, res.trace, { avaliar: avaliarEspiao, agoraPadrao: "2030-01-01T00:00:00.000Z" });
    expect(r.ok).toBe(true);
    if (r.ok !== true) return;
    expect(r.evento).toBe("deal.won");
    expect(r.autenticacao).toMatch(/X-Api-Key/);
    expect(r.passos.map((p) => `${p.id}:${p.situacao}`)).toEqual(["buscar:enviado", "criar:pulado", "pedido:enviado", "nota:nao_enviado"]);

    const [buscar, criar, pedido, nota] = r.passos;
    // Enviado: mesma URL e mesmo corpo que saíram (sem a chave), com a captura do passo anterior e o agora do trace.
    expect(buscar.url).toBe(chamadas[0].url);
    expect(pedido.url).toBe(chamadas[1].url);
    expect(pedido.url).toBe("https://api.exemplo.com/clientes/4821/pedidos");
    expect(pedido.corpo).toBe(chamadas[1].corpo);
    expect(JSON.parse(pedido.corpo!)).toEqual({ cliente_id: 4821, emitido_em: AGORA, valor: 4500 });
    expect(pedido.headers).toMatchObject({ "Idempotency-Key": "evt-1-pedido", "Content-Type": "application/json" });
    expect(pedido.headers).not.toHaveProperty("X-Api-Key");
    expect(JSON.stringify(r)).not.toMatch(/chave-secreta/);
    // Pulado e não enviado: sem URL, headers nem corpo.
    expect(criar).toMatchObject({ situacao: "pulado", url: "", headers: {}, corpo: null, quando: "= $not($exists(ctx.cliente_id))" });
    expect(nota).toMatchObject({ situacao: "nao_enviado", url: "", headers: {}, corpo: null });
    expect(nota.observacao).toBeUndefined();
  });

  it("item só com erro vira não enviado com o erro; trace antigo sem agora usa o agoraPadrao", async () => {
    const trace: TracePasso[] = [
      { id: "buscar", metodo: "GET", url: "https://api.exemplo.com/clientes", status: 200, captura: { cliente_id: 9 } },
      { id: "criar", pulado: true },
      { id: "pedido", erro: 'Header "Authorization" não é permitido no passo "pedido".' },
    ];
    const r = await reconstruirEntrega(receita, ev, trace, { avaliar, agoraPadrao: "2026-11-05T10:00:00.000Z" });
    expect(r.ok).toBe(true);
    if (r.ok !== true) return;
    expect(r.passos.map((p) => p.situacao)).toEqual(["enviado", "pulado", "nao_enviado", "nao_enviado"]);
    expect(r.passos[2].observacao).toMatch(/Authorization/);

    const enviado = await reconstruirEntrega(receita, ev, [
      { id: "buscar", metodo: "GET", status: 200, captura: { cliente_id: 9 } },
      { id: "criar", pulado: true },
      { id: "pedido", metodo: "POST", status: 500 },
    ], { avaliar, agoraPadrao: "2026-11-05T10:00:00.000Z" });
    if (enviado.ok !== true) throw new Error("esperava ok");
    expect(JSON.parse(enviado.passos[2].corpo!)).toEqual({ cliente_id: 9, emitido_em: "2026-11-05T10:00:00.000Z", valor: 4500 });
  });

  it("captura que voltou vazia num passo posterior sai do contexto, como na execução", async () => {
    const r = receitaBase([
      { id: "por_email", metodo: "GET", url: "/clientes", query: { email: "= evento.data.contact.email" }, captura: { cliente_id: "= resposta.id" } },
      { id: "por_doc", metodo: "GET", url: "/clientes", query: { doc: "= evento.data.contact.name" }, captura: { cliente_id: "= resposta.id" } },
      { id: "pedido", metodo: "POST", url: "/pedidos", corpo: { cliente: "= ctx.cliente_id", valor: "= evento.data.deal.value" } },
    ]);
    const { fetch, chamadas } = fetchFalso([{ status: 200, corpo: { id: 7 } }, { status: 200, corpo: {} }, { status: 500, corpo: {} }]);
    const res = await executarEntrega(r, ev, deps({ fetch, agora: () => new Date(AGORA) }));
    expect(JSON.parse(chamadas[2].corpo!)).toEqual({ valor: 4500 });
    // O trace passa pelo jsonb (JSON) antes de voltar para a reconstrução.
    const rec = await reconstruirEntrega(r, ev, JSON.parse(JSON.stringify(res.trace)), { avaliar });
    if (rec.ok !== true) throw new Error("esperava ok");
    expect(rec.passos[2].corpo).toBe(chamadas[2].corpo);
  });

  it("api_key em query: a URL remontada leva o parâmetro da chave mascarado, como o trace", async () => {
    const r = receitaBase([{ id: "a", metodo: "GET", url: "/contatos", query: { formato: "json" } }], {
      auth: { tipo: "api_key", em: "query", nome: "token", segredo: "tiny" },
    });
    const res = await executarEntrega(r, ev, deps({ fetch: fetchFalso([{ status: 500 }]).fetch, agora: () => new Date(AGORA) }));
    const rec = await reconstruirEntrega(r, ev, res.trace, { avaliar });
    if (rec.ok !== true) throw new Error("esperava ok");
    expect(rec.passos[0].url).toBe(res.trace[0].url);
    expect(rec.passos[0].url).toBe("https://api.exemplo.com/contatos?formato=json&token=***");
    expect(JSON.stringify(rec)).not.toContain("chave-secreta");
  });

  it("$now() e $millis() seguem o agora da tentativa, na execução e na reconstrução", async () => {
    const r = receitaBase([{
      id: "a", metodo: "POST", url: "/x",
      corpo: { emitido: "= $now()", dia: "= $substring($now(), 0, 10)", ms: "= $millis()", br: "= $now('[D01]/[M01]/[Y0001]', '-0300')" },
    }]);
    const ENVIO = "2020-01-01T02:00:00.000Z";
    const { fetch, chamadas } = fetchFalso([{ status: 500 }]);
    const res = await executarEntrega(r, ev, deps({ fetch, agora: () => new Date(ENVIO) }));
    expect(JSON.parse(chamadas[0].corpo!)).toEqual({ emitido: ENVIO, dia: "2020-01-01", ms: Date.parse(ENVIO), br: "31/12/2019" });
    const rec = await reconstruirEntrega(r, ev, JSON.parse(JSON.stringify(res.trace)), { avaliar, agoraPadrao: "2030-01-01T00:00:00.000Z" });
    if (rec.ok !== true) throw new Error("esperava ok");
    expect(rec.passos[0].corpo).toBe(chamadas[0].corpo);
  });

  it("o formato da reconstrução sai da entrega, não do destino de hoje", () => {
    const hash = "a".repeat(64);
    // Versão gravada ou trace (mesmo vazio, de receita inválida) = saiu como receita.
    expect(formatoDaEntrega({ recipe_hash: hash, trace: null }, "flowcrm")).toBe("receita");
    expect(formatoDaEntrega({ trace: [{ id: "a" }] }, "painel_preditivo")).toBe("receita");
    expect(formatoDaEntrega({ trace: [] }, "flowcrm")).toBe("receita");
    // Sem nada de receita: o formato de hoje, menos quando hoje é receita (saiu em outro formato antes).
    expect(formatoDaEntrega({ trace: null, recipe_hash: null }, "flowcrm")).toBe("flowcrm");
    expect(formatoDaEntrega({}, "painel_preditivo")).toBe("painel_preditivo");
    expect(formatoDaEntrega({ trace: null }, "receita")).toBeNull();
    // Destino desativado ou apagado na última tentativa: nada saiu, o formato de hoje serve.
    expect(formatoDaEntrega({ trace: null }, "receita", true)).toBe("receita");
  });

  it("evento sem passos na receita e trace vazio", async () => {
    const semPassos = await reconstruirEntrega(receita, envelope("deal.lost", {}), [], { avaliar });
    expect(semPassos).toMatchObject({ ok: false, erro: expect.stringMatching(/deal\.lost/) });
    const vazio = await reconstruirEntrega(receita, ev, [], { avaliar });
    if (vazio.ok !== true) throw new Error("esperava ok");
    expect(vazio.passos.every((p) => p.situacao === "nao_enviado")).toBe(true);
  });
});
