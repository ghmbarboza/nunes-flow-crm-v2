// Receita v2 (RECEITAS.md): leituras paginadas, conferência, auth "corpo",
// OAuth com credenciais no header e token guardado, motivos e segredo fora do
// trace. Os testes da v1 continuam em receita.test.ts, sem mudança.
import { describe, it, expect, vi, beforeEach } from "vitest";
import jsonata from "jsonata";
import {
  type Avaliador, type Dependencias, type Envelope, type EstadoPagina, type Leitura, type Receita,
  type ExpressaoCompilada,
  MAX_PAGINAS_CONFERENCIA, conferir, criarAvaliadorComCache, dataISO, executarEntrega, lerPagina, motivoDe, numero, preverEntrega,
  reconstruirEntrega, semHtml, telefone, validarReceita,
} from "../../supabase/functions/_shared/receita";
import { ehEnderecoPrivado, esquecerRecusasDoIsolate, resolverUrl, MAX_RESPOSTA_BYTES, type ResolverDns } from "../../supabase/functions/_shared/receita";
import omieCatalogo from "../../supabase/functions/_shared/sistemas/omie.json";
import tinyCatalogo from "../../supabase/functions/_shared/sistemas/tiny.json";

// As recusas de token ficam guardadas no isolate (E-1); cada caso começa sem elas.
beforeEach(() => esquecerRecusasDoIsolate());

// O mesmo avaliador do Deno (_shared/receitas/avaliador.ts): expressão compilada guardada por texto.
const avaliar: Avaliador = criarAvaliadorComCache((texto) => jsonata(texto) as unknown as ExpressaoCompilada);
const compilar = (e: string) => jsonata(e);

interface Chamada { url: string; init: RequestInit; corpo: string | null; headers: Record<string, string> }
type RespostaFalsa = { status: number; corpo?: unknown; headers?: Record<string, string> } | Error;

/** fetch falso: devolve as respostas na ordem (ou por função) e guarda cada chamada. */
function fetchFalso(respostas: RespostaFalsa[] | ((url: string, init: RequestInit) => RespostaFalsa)) {
  const chamadas: Chamada[] = [];
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    chamadas.push({ url, init, corpo: typeof init.body === "string" ? init.body : null, headers: { ...(init.headers as Record<string, string>) } });
    const r = typeof respostas === "function" ? respostas(url, init) : (respostas.shift() ?? { status: 200, corpo: {} });
    if (r instanceof Error) throw r;
    const corpo = r.corpo === undefined ? "" : typeof r.corpo === "string" ? r.corpo : JSON.stringify(r.corpo);
    return new Response(corpo, { status: r.status, headers: { "Content-Type": "application/json", ...(r.headers ?? {}) } });
  });
  return { fetch, chamadas };
}

/** Cofre falso: um Map por serviço, com leitura e gravação contadas. */
function cofreFalso(inicial: Record<string, unknown>) {
  const dados = new Map<string, string>(Object.entries(inicial).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)]));
  const lerSegredo = vi.fn(async (s: string) => dados.get(s) ?? null);
  const gravarSegredo = vi.fn(async (s: string, v: string) => { dados.set(s, v); });
  return { dados, lerSegredo, gravarSegredo, ler: (s: string) => JSON.parse(dados.get(s)!) };
}

const AGORA = "2026-11-06T15:00:00.000Z";
const relogio = () => new Date(AGORA);

function deps(parcial: Partial<Dependencias> & { fetch: Dependencias["fetch"] }): Dependencias {
  return { avaliar, lerSegredo: async () => "chave-secreta-123", agora: relogio, esperar: async () => {}, ...parcial };
}

const envelope = (event: string, data: Record<string, unknown>): Envelope => ({
  id: "evt-1", event, org_id: "org-1", occurred_at: "2026-11-05T15:00:00.000Z", source: "flowcrm", data,
});

/** Receita só de leitura, com api_key em header. */
function receitaLeitura(leituras: Receita["leituras"], extra: Partial<Receita> = {}): Receita {
  return {
    versao: 1, nome: "leitura", base_url: "https://api.exemplo.com",
    auth: { tipo: "api_key", em: "header", nome: "X-Api-Key", segredo: "exemplo" },
    eventos: {}, leituras, ...extra,
  };
}

const clientesPorPagina = (extra: Partial<Leitura> = {}): Leitura => ({
  passo: { id: "listar", metodo: "GET", url: "/clientes", query: { pagina: "= $string(pagina)", limite: "2" } },
  itens: "= resposta.dados",
  mapear: { external_id: "= item.id", nome: "= item.nome", email: "= item.email", criado_em: "= item.criado" },
  paginacao: { tipo: "pagina", inicio: 1, tamanho: 2 },
  ...extra,
});

const pessoa = (id: number, extra: Record<string, unknown> = {}) => ({ id, nome: `Pessoa ${id}`, email: `p${id}@x.com`, ...extra });

// ---------------------------------------------------------------------------

describe("funções novas das expressões", () => {
  it("$dataISO: dd/mm/aaaa[ hh:mm:ss] vira ISO com -03:00; ISO passa; inválido vira null", () => {
    expect(dataISO("05/11/2026")).toBe("2026-11-05T00:00:00-03:00");
    expect(dataISO("05/11/2026 14:30:00")).toBe("2026-11-05T14:30:00-03:00");
    expect(dataISO("05/11/2026 14:30")).toBe("2026-11-05T14:30:00-03:00");
    expect(dataISO("2026-11-05T14:30:00-03:00")).toBe("2026-11-05T14:30:00-03:00");
    for (const ruim of ["31/02/2026", "", null, undefined, "ontem", "5/11/26", 7]) expect(dataISO(ruim), String(ruim)).toBeNull();
  });

  it("$semHtml desfaz as entidades do Omie numa passada só", () => {
    expect(semHtml("ALFA &amp; BETA SERVIÇOS LTDA")).toBe("ALFA & BETA SERVIÇOS LTDA");
    expect(semHtml("D&apos;Ávila &quot;Cia&quot; &lt;x&gt; a&#124;b &#x7C; &#39;")).toBe("D'Ávila \"Cia\" <x> a|b | '");
    expect(semHtml("&amp;lt;")).toBe("&lt;");
    expect(semHtml(null)).toBeNull();
    expect(semHtml("sem nada")).toBe("sem nada");
  });

  it("$numero aceita 1.234,56, ponto decimal, número e devolve null no resto", () => {
    expect(numero("1.234,56")).toBe(1234.56);
    expect(numero("R$ 1.234,56")).toBe(1234.56);
    expect(numero("189.90")).toBe(189.9);
    expect(numero("1,5")).toBe(1.5);
    expect(numero("1.234.567")).toBe(1234567);
    expect(numero(" -10 ")).toBe(-10);
    expect(numero(42)).toBe(42);
    for (const ruim of ["", null, undefined, "abc", Number.NaN, Infinity, {}, "1,2,3"]) expect(numero(ruim), String(ruim)).toBeNull();
  });

  it("$telefone descarta mais de 13 dígitos (dois números colados)", () => {
    expect(telefone("(11) 3333-4444 / (11) 99999-8888")).toBeNull();
    expect(telefone("(11) 99999-8888")).toBe("5511999998888");
  });

  it("estão registradas no JSONata, como no Deno", async () => {
    expect(await avaliar("$dataISO('05/11/2026 14:30:00')", {})).toBe("2026-11-05T14:30:00-03:00");
    expect(await avaliar("$semHtml('a &amp; b')", {})).toBe("a & b");
    expect(await avaliar("$numero('1.234,56')", {})).toBe(1234.56);
  });
});

describe("motivoDe", () => {
  it("traduz status e erro de rede", () => {
    expect(motivoDe(401, null)).toBe("chave_recusada");
    expect(motivoDe(403, null)).toBe("sem_permissao");
    expect(motivoDe(404, null)).toBe("nao_encontrado");
    expect(motivoDe(408, null)).toBe("demorou");
    expect(motivoDe(429, null)).toBe("pediu_espera");
    expect(motivoDe(400, null)).toBe("recusou_dados");
    expect(motivoDe(422, null)).toBe("recusou_dados");
    expect(motivoDe(500, null)).toBe("outro");
    expect(motivoDe(409, null)).toBe("outro");
    expect(motivoDe(null, "O destino não respondeu em 10 s")).toBe("demorou");
    expect(motivoDe(null, "Falha de rede: connection refused")).toBe("rede");
    expect(motivoDe(null, null)).toBe("outro");
  });
});

// ---------------------------------------------------------------------------

describe("validação da receita v2", () => {
  const erros = (valor: unknown, opcoes?: Parameters<typeof validarReceita>[1]) => {
    const r = validarReceita(valor, opcoes);
    return r.ok === false ? r.erros : [];
  };

  it("as receitas do Tiny e do Omie do catálogo validam com leituras e auth corpo (e as expressões compilam)", () => {
    for (const s of [tinyCatalogo, omieCatalogo]) {
      expect(erros(s.receita, { compilar }), s.id).toEqual([]);
    }
  });

  it("eventos vazio vale com leituras (teste opcional); sem leituras, não", () => {
    expect(erros(receitaLeitura({ clientes: clientesPorPagina() }))).toEqual([]);
    expect(erros(receitaLeitura(undefined)).join("\n")).toMatch(/eventos/);
    expect(erros(receitaLeitura({})).join("\n")).toMatch(/eventos/);
  });

  it("confere a leitura: área, mapear por área, obrigatórios, paginação, campos desconhecidos", () => {
    const base = clientesPorPagina();
    const casos: Array<[string, unknown, RegExp]> = [
      ["área desconhecida", { vendas: base }, /leituras: área desconhecida "vendas"/],
      ["sem external_id", { clientes: { ...base, mapear: { nome: "= item.nome" } } }, /external_id/],
      ["campo de mapear de outra área", { clientes: { ...base, mapear: { external_id: "= item.id", preco: "= item.p" } } }, /mapear: campo "preco"/],
      ["produto sem nome", { produtos: { ...base, mapear: { external_id: "= item.id" } } }, /produtos\.mapear: "nome" é obrigatório/],
      ["estoque sem estoque", { estoque: { ...base, mapear: { external_id: "= item.id" } } }, /estoque\.mapear: "estoque" é obrigatório/],
      ["mapear sem =", { clientes: { ...base, mapear: { external_id: "item.id" } } }, /mapear\.external_id/],
      ["itens sem =", { clientes: { ...base, itens: "resposta" } }, /itens/],
      ["cursor sem proximo", { clientes: { ...base, paginacao: { tipo: "cursor" } } }, /proximo/],
      ["tamanho zero", { clientes: { ...base, paginacao: { tipo: "pagina", tamanho: 0 } } }, /tamanho/],
      ["tipo de paginação", { clientes: { ...base, paginacao: { tipo: "rolagem" } } }, /paginacao\.tipo/],
      ["chave desconhecida na paginação", { clientes: { ...base, paginacao: { tipo: "pagina", passo: 2 } } }, /paginacao: campo desconhecido "passo"/],
      ["chave desconhecida na leitura", { clientes: { ...base, filtro: "x" } }, /campo desconhecido "filtro"/],
      ["passo com captura", { clientes: { ...base, passo: { ...base.passo, captura: { a: "= 1" } } } }, /captura/],
      ["passo PUT", { clientes: { ...base, passo: { ...base.passo, metodo: "PUT" } } }, /GET ou POST/],
      ["total sem =", { clientes: { ...base, total: "resposta.total" } }, /total/],
      ["falha sem =", { clientes: { ...base, falha: "x" } }, /falha/],
      ["paginas sem tamanho", { clientes: { ...base, paginas: "= 3", paginacao: { tipo: "pagina" } } }, /paginas/],
    ];
    for (const [rotulo, leituras, re] of casos) expect(erros(receitaLeitura(leituras as Receita["leituras"])).join("\n"), rotulo).toMatch(re);
  });

  it("expressão que não compila é recusada quando o validador recebe o compilador", () => {
    const ruim = receitaLeitura({ clientes: clientesPorPagina({ itens: "= resposta.dados[" }) });
    expect(erros(ruim)).toEqual([]); // sem compilador, só a forma
    expect(erros(ruim, { compilar }).join("\n")).toMatch(/leituras\.clientes\.itens: a expressão não compila/);
    const evento = { ...ruim, leituras: undefined, eventos: { "deal.won": [{ id: "a", metodo: "POST", url: "/x", corpo: { v: "= evento.(" } }] }, teste: { evento: "deal.won", data: {} } };
    expect(erros(evento, { compilar }).join("\n")).toMatch(/eventos\.deal\.won\[0\]\.corpo\.v: a expressão não compila/);
  });

  it("limites.por_segundo entre 0,1 e 50", () => {
    expect(erros(receitaLeitura({ clientes: clientesPorPagina() }, { limites: { por_segundo: 3 } }))).toEqual([]);
    expect(erros(receitaLeitura({ clientes: clientesPorPagina() }, { limites: { por_segundo: 0.05 } })).join()).toMatch(/por_segundo/);
    expect(erros(receitaLeitura({ clientes: clientesPorPagina() }, { limites: { por_segundo: 51 } })).join()).toMatch(/por_segundo/);
  });

  it("auth corpo: segredo, campos e todo passo com corpo objeto em json ou form, sem o campo reservado", () => {
    const passo = { id: "a", metodo: "POST", url: "/x", corpo: { call: "Listar" } };
    const r = (auth: unknown, p: unknown = passo) => ({
      versao: 1, nome: "x", base_url: "https://api.x.com", auth, eventos: { "deal.won": [p] }, teste: { evento: "deal.won", data: {} },
    });
    const auth = { tipo: "corpo", segredo: "conexao_0a1b2c3d", campos: { app_key: "app_key", app_secret: "app_secret" } };
    expect(erros(r(auth))).toEqual([]);
    expect(erros(r({ ...auth, campos: {} })).join()).toMatch(/auth\.campos/);
    expect(erros(r({ ...auth, segredo: "Chave Secreta" })).join()).toMatch(/auth\.segredo/);
    expect(erros(r(auth, { id: "a", metodo: "GET", url: "/x" })).join()).toMatch(/corpo/);
    expect(erros(r(auth, { ...passo, corpo: "= $string({})" })).join()).toMatch(/corpo/);
    expect(erros(r(auth, { ...passo, corpo_formato: "graphql", corpo: { query: "x" } })).join()).toMatch(/json ou form/);
    expect(erros(r(auth, { ...passo, corpo: { app_key: "fixo" } })).join()).toMatch(/app_key/);
    // Vale para o passo das leituras também.
    const comLeitura = { ...r(auth), leituras: { clientes: { ...clientesPorPagina(), passo: { id: "l", metodo: "GET", url: "/c" } } } };
    expect(erros(comLeitura).join()).toMatch(/leituras\.clientes\.passo/);
  });

  it("oauth2: credenciais_em, headers_token e headers_api", () => {
    const r = (extra: Record<string, unknown>) => receitaLeitura({ clientes: clientesPorPagina() }, {
      auth: { tipo: "oauth2_refresh", token_url: "https://api.x.com/oauth/token", segredo: "conexao_0a1b2c3d", ...extra } as Receita["auth"],
    });
    expect(erros(r({ credenciais_em: "header", headers_token: { "enable-jwt": "1" }, headers_api: { "enable-jwt": "1" } }))).toEqual([]);
    expect(erros(r({ credenciais_em: "url" })).join()).toMatch(/credenciais_em/);
    expect(erros(r({ headers_token: { Authorization: "x" } })).join()).toMatch(/headers_token/);
    expect(erros(r({ headers_api: { "nome errado": "x" } })).join()).toMatch(/headers_api/);
    expect(erros(r({ headers_api: { "X-A": 1 } })).join()).toMatch(/headers_api/);
    // Headers que mudam o destino ou o tamanho do pedido também são recusados (revisão do OAUTH-3).
    for (const h of ["Host", "forwarded", "X-Forwarded-Host", "Content-Length", "Transfer-Encoding"]) {
      expect(erros(r({ headers_token: { [h]: "x" } })).join()).toMatch(/headers_token/);
      expect(erros(r({ headers_api: { [h]: "x" } })).join()).toMatch(/headers_api/);
    }
    const passoComHost = receitaLeitura({ clientes: { ...clientesPorPagina(), passo: { id: "l", metodo: "GET", url: "/c", headers: { Host: "outro.exemplo.com" } } } });
    expect(erros(passoComHost).join()).toMatch(/Host/);
  });

  it("tratar_resposta é expressão", () => {
    const r = (v: unknown) => ({
      versao: 1, nome: "x", base_url: "https://api.x.com", auth: { tipo: "nenhuma" },
      eventos: { "deal.won": [{ id: "a", metodo: "POST", url: "/x", tratar_resposta: v }] }, teste: { evento: "deal.won", data: {} },
    });
    expect(erros(r("= null"))).toEqual([]);
    expect(erros(r("tentar_depois")).join()).toMatch(/tratar_resposta/);
  });
});

// ---------------------------------------------------------------------------

describe("lerPagina", () => {
  it("paginação por página: monta o passo com pagina, segue até a última página curta", async () => {
    const receita = receitaLeitura({ clientes: clientesPorPagina() });
    const { fetch, chamadas } = fetchFalso([
      { status: 200, corpo: { dados: [pessoa(1), pessoa(2)] } },
      { status: 200, corpo: { dados: [pessoa(3)] } },
    ]);
    const d = deps({ fetch });
    const p1 = await lerPagina(receita, "clientes", null, d);
    if (p1.ok !== true) throw new Error(p1.erro);
    expect(chamadas[0].url).toBe("https://api.exemplo.com/clientes?pagina=1&limite=2");
    expect(chamadas[0].headers["X-Api-Key"]).toBe("chave-secreta-123");
    expect(p1.itens.map((i) => i.external_id)).toEqual(["1", "2"]);
    expect(p1.proximo).toMatchObject({ pagina: 2 });
    const p2 = await lerPagina(receita, "clientes", p1.proximo, d);
    if (p2.ok !== true) throw new Error(p2.erro);
    expect(chamadas[1].url).toContain("pagina=2");
    expect(p2.itens).toHaveLength(1);
    expect(p2.proximo).toBeNull(); // 1 item com tamanho 2: última página
    expect(p2.trace).toMatchObject({ id: "listar", status: 200, itens: 1, descartados: 0 });
    expect(JSON.stringify([p1.trace, p2.trace])).not.toContain("chave-secreta-123");
  });

  it("ultima decide o fim com o contexto completo (pagina, tamanho, quantidade, resposta, headers)", async () => {
    const receita = receitaLeitura({ clientes: clientesPorPagina({
      paginacao: { tipo: "pagina", inicio: 1, tamanho: 2, ultima: "= pagina >= $number(headers.`x-total-paginas`) and quantidade = tamanho and status = 200 and $exists(resposta.dados)" },
    }) });
    const { fetch } = fetchFalso([{ status: 200, corpo: { dados: [pessoa(1), pessoa(2)] }, headers: { "X-Total-Paginas": "1" } }]);
    const p = await lerPagina(receita, "clientes", null, deps({ fetch }));
    expect(p).toMatchObject({ ok: true, proximo: null });
  });

  it("lista vazia termina; um objeto solto vira lista de 1 item", async () => {
    const receita = receitaLeitura({ clientes: clientesPorPagina({ paginacao: { tipo: "pagina" } }) });
    const vazia = await lerPagina(receita, "clientes", null, deps({ fetch: fetchFalso([{ status: 200, corpo: { dados: [] } }]).fetch }));
    expect(vazia).toMatchObject({ ok: true, itens: [], proximo: null });
    const nula = await lerPagina(receita, "clientes", null, deps({ fetch: fetchFalso([{ status: 200, corpo: {} }]).fetch }));
    expect(nula).toMatchObject({ ok: true, itens: [], proximo: null });
    const um = await lerPagina(receita, "clientes", null, deps({ fetch: fetchFalso([{ status: 200, corpo: { dados: pessoa(9) } }]).fetch }));
    if (um.ok !== true) throw new Error(um.erro);
    expect(um.itens.map((i) => i.external_id)).toEqual(["9"]);
    expect(um.proximo).toMatchObject({ pagina: 2 }); // sem tamanho, só a lista vazia ou ultima encerram
  });

  it("paginação por offset: anda pela quantidade lida e para na página curta", async () => {
    const receita = receitaLeitura({ clientes: clientesPorPagina({
      passo: { id: "listar", metodo: "GET", url: "/clientes", query: { offset: "= $string(offset)", limit: "= $string(tamanho)" } },
      paginacao: { tipo: "offset", inicio: 0, tamanho: 2 },
    }) });
    const { fetch, chamadas } = fetchFalso([{ status: 200, corpo: { dados: [pessoa(1), pessoa(2)] } }, { status: 200, corpo: { dados: [pessoa(3)] } }]);
    const d = deps({ fetch });
    const p1 = await lerPagina(receita, "clientes", null, d);
    if (p1.ok !== true) throw new Error(p1.erro);
    expect(chamadas[0].url).toBe("https://api.exemplo.com/clientes?offset=0&limit=2");
    expect(p1.proximo).toMatchObject({ offset: 2, pagina: 2 });
    const p2 = await lerPagina(receita, "clientes", p1.proximo, d);
    expect(chamadas[1].url).toBe("https://api.exemplo.com/clientes?offset=2&limit=2");
    expect(p2).toMatchObject({ ok: true, proximo: null });
  });

  it("paginação por cursor: próximo da resposta, fim sem cursor ou com cursor repetido", async () => {
    const receita = receitaLeitura({ clientes: clientesPorPagina({
      passo: { id: "listar", metodo: "GET", url: "/clientes", query: { cursor: "= cursor" } },
      paginacao: { tipo: "cursor", proximo: "= resposta.proximo" },
    }) });
    const { fetch, chamadas } = fetchFalso([
      { status: 200, corpo: { dados: [pessoa(1)], proximo: "abc" } },
      { status: 200, corpo: { dados: [pessoa(2)], proximo: "abc" } },
      { status: 200, corpo: { dados: [pessoa(3)], proximo: null } },
    ]);
    const d = deps({ fetch });
    const p1 = await lerPagina(receita, "clientes", null, d);
    if (p1.ok !== true) throw new Error(p1.erro);
    expect(chamadas[0].url).toBe("https://api.exemplo.com/clientes"); // cursor nulo não vai
    expect(p1.proximo).toMatchObject({ cursor: "abc" });
    const p2 = await lerPagina(receita, "clientes", p1.proximo, d);
    expect(chamadas[1].url).toBe("https://api.exemplo.com/clientes?cursor=abc");
    expect(p2).toMatchObject({ ok: true, proximo: null }); // repetiu o cursor
    const p3 = await lerPagina(receita, "clientes", { pagina: 1, offset: 0, cursor: "x" }, d);
    expect(p3).toMatchObject({ ok: true, proximo: null });
  });

  it("página igual à anterior encerra (o sistema ignorou a página)", async () => {
    const receita = receitaLeitura({ clientes: clientesPorPagina() });
    const { fetch } = fetchFalso([{ status: 200, corpo: { dados: [pessoa(1), pessoa(2)] } }, { status: 200, corpo: { dados: [pessoa(1), pessoa(2)] } }]);
    const d = deps({ fetch });
    const p1 = await lerPagina(receita, "clientes", null, d);
    if (p1.ok !== true) throw new Error(p1.erro);
    const p2 = await lerPagina(receita, "clientes", p1.proximo, d);
    expect(p2).toMatchObject({ ok: true, proximo: null });
  });

  it("total vira número ou null; paginas também", async () => {
    const leitura = (total: string) => receitaLeitura({ clientes: clientesPorPagina({ total, paginas: "= resposta.paginas" }) });
    const r = (corpo: unknown, total = "= resposta.total") => lerPagina(leitura(total), "clientes", null, deps({ fetch: fetchFalso([{ status: 200, corpo }]).fetch }));
    expect(await r({ dados: [pessoa(1)], total: "1240", paginas: 620 })).toMatchObject({ ok: true, total: 1240, paginas: 620 });
    expect(await r({ dados: [pessoa(1)], total: 7 })).toMatchObject({ ok: true, total: 7, paginas: null });
    expect(await r({ dados: [pessoa(1)], total: "muitos" })).toMatchObject({ ok: true, total: null });
    expect(await r({ dados: [pessoa(1)] })).toMatchObject({ ok: true, total: null });
    expect(await r({ dados: [pessoa(1)] }, "= $quebrada()")).toMatchObject({ ok: true, total: null });
  });

  it("mapear normaliza os tipos e descarta (contando) o item sem external_id ou que lança", async () => {
    const receita = receitaLeitura({
      produtos: {
        passo: { id: "listar", metodo: "GET", url: "/produtos" },
        itens: "= resposta.produtos",
        mapear: {
          external_id: "= item.id", nome: "= item.nome", descricao: "= item.desc", preco: "= item.preco", estoque: "= item.saldo",
          ativo: "= item.ativo",
        },
      },
    });
    const { fetch } = fetchFalso([{ status: 200, corpo: { produtos: [
      { id: 10, nome: "  Ração & Cia  ", desc: "", preco: "1.234,56", saldo: "7", ativo: "S" },
      { id: "11", nome: "Café", preco: 12.5, saldo: 3, ativo: false },
      { id: 12, nome: "Sem preço", preco: "", saldo: null, ativo: "talvez" },
      { id: "", nome: "Sem id" },
      { nome: "Sem id 2" },
      { id: 13, nome: "   " },
      { id: { x: 1 }, nome: "Id objeto" },
    ] } }]);
    const p = await lerPagina(receita, "produtos", null, deps({ fetch }));
    if (p.ok !== true) throw new Error(p.erro);
    expect(p.itens).toEqual([
      { external_id: "10", nome: "Ração & Cia", descricao: null, preco: 1234.56, estoque: 7, ativo: true },
      { external_id: "11", nome: "Café", descricao: null, preco: 12.5, estoque: 3, ativo: false },
      { external_id: "12", nome: "Sem preço", descricao: null, preco: null, estoque: null, ativo: null },
    ]);
    expect(p.trace).toMatchObject({ itens: 7, descartados: 4 });

    const quebra = receitaLeitura({ clientes: clientesPorPagina({
      mapear: { external_id: "= item.id", nome: "= $lowercase(item.nome)", criado_em: "= item.criado" },
    }) });
    const q = await lerPagina(quebra, "clientes", null, deps({ fetch: fetchFalso([{ status: 200, corpo: { dados: [
      { id: 1, nome: "Ana", criado: "2026-11-05T14:30:00-03:00" },
      { id: 2, nome: 5, criado: "05/11/2026" },
      { id: 3, nome: "Bia", criado: "não sei" },
    ] } }]).fetch }));
    if (q.ok !== true) throw new Error(q.erro);
    expect(q.itens).toEqual([
      { external_id: "1", nome: "ana", criado_em: "2026-11-05T14:30:00-03:00" },
      { external_id: "3", nome: "bia", criado_em: null },
    ]);
    expect(q.trace).toMatchObject({ itens: 3, descartados: 1 });
  });

  it("falha no corpo com HTTP 200 vira o motivo (Tiny); falha nula segue", async () => {
    const receita = receitaLeitura({ clientes: clientesPorPagina({
      falha: "= resposta.retorno.status = 'Erro' ? (resposta.retorno.codigo_erro = 2 ? 'chave_recusada' : resposta.retorno.codigo_erro = 20 ? null : 'outro')",
      itens: "= resposta.retorno.status = 'OK' ? resposta.retorno.dados : []",
    }) });
    const r = (corpo: unknown) => lerPagina(receita, "clientes", null, deps({ fetch: fetchFalso([{ status: 200, corpo }]).fetch }));
    expect(await r({ retorno: { status: "Erro", codigo_erro: 2 } })).toMatchObject({ ok: false, motivo: "chave_recusada" });
    expect(await r({ retorno: { status: "Erro", codigo_erro: 99 } })).toMatchObject({ ok: false, motivo: "outro" });
    expect(await r({ retorno: { status: "Erro", codigo_erro: 20 } })).toMatchObject({ ok: true, itens: [], proximo: null });
    expect(await r({ retorno: { status: "OK", dados: [pessoa(1)] } })).toMatchObject({ ok: true });
  });

  it("status, rede e tempo viram motivo; sem passar do primeiro erro", async () => {
    const receita = receitaLeitura({ clientes: clientesPorPagina() });
    const r = (resp: RespostaFalsa) => lerPagina(receita, "clientes", null, deps({ fetch: fetchFalso([resp]).fetch }));
    expect(await r({ status: 401, corpo: { erro: "token" } })).toMatchObject({ ok: false, motivo: "chave_recusada" });
    expect(await r({ status: 403 })).toMatchObject({ ok: false, motivo: "sem_permissao" });
    expect(await r({ status: 404 })).toMatchObject({ ok: false, motivo: "nao_encontrado" });
    expect(await r({ status: 429 })).toMatchObject({ ok: false, motivo: "pediu_espera" });
    expect(await r({ status: 503 })).toMatchObject({ ok: false, motivo: "outro" });
    expect(await r(new Error("The operation was aborted due to timeout"))).toMatchObject({ ok: false, motivo: "demorou" });
    expect(await r(new Error("connection refused"))).toMatchObject({ ok: false, motivo: "rede" });
    expect(await r({ status: 200, corpo: "<html>manutenção</html>" })).toMatchObject({ ok: false, motivo: "outro" });
  });

  it("erro na expressão de paginação, de itens ou na URL é receita_invalida, nunca um laço", async () => {
    const r = (leitura: Leitura, extra: Partial<Receita> = {}) =>
      lerPagina(receitaLeitura({ clientes: leitura }, extra), "clientes", null, deps({ fetch: fetchFalso([{ status: 200, corpo: { dados: [pessoa(1), pessoa(2)] } }]).fetch }));
    expect(await r(clientesPorPagina({ paginacao: { tipo: "pagina", tamanho: 2, ultima: "= $quebrada()" } }))).toMatchObject({ ok: false, motivo: "receita_invalida" });
    expect(await r(clientesPorPagina({ paginacao: { tipo: "cursor", proximo: "= $quebrada()" } }))).toMatchObject({ ok: false, motivo: "receita_invalida" });
    expect(await r(clientesPorPagina({ itens: "= $quebrada()" }))).toMatchObject({ ok: false, motivo: "receita_invalida" });
    expect(await r(clientesPorPagina({ itens: "= 'texto'" }))).toMatchObject({ ok: false, motivo: "receita_invalida" });
    expect(await r(clientesPorPagina(), { base_url: "https://127.0.0.1" })).toMatchObject({ ok: false, motivo: "receita_invalida" });
    expect(await r(clientesPorPagina(), { base_url: "http://api.exemplo.com" })).toMatchObject({ ok: false, motivo: "receita_invalida" });
    const semLeitura = await lerPagina(receitaLeitura({ clientes: clientesPorPagina() }), "produtos", null, deps({ fetch: fetchFalso([]).fetch }));
    expect(semLeitura).toMatchObject({ ok: false, motivo: "receita_invalida" });
  });

  it("resposta acima de 256 KB não é lida pela metade", async () => {
    const grande = { dados: Array.from({ length: 3000 }, (_, i) => pessoa(i, { obs: "x".repeat(100) })) };
    const p = await lerPagina(receitaLeitura({ clientes: clientesPorPagina() }), "clientes", null, deps({ fetch: fetchFalso([{ status: 200, corpo: grande }]).fetch }));
    expect(p).toMatchObject({ ok: false, motivo: "receita_invalida" });
    if (p.ok === false) expect(p.erro).toMatch(/256 KB/);
  });

  it("o trecho da resposta de uma página que falhou é mascarado e não leva segredo", async () => {
    const p = await lerPagina(receitaLeitura({ clientes: clientesPorPagina() }), "clientes", null, deps({ fetch: fetchFalso([
      { status: 400, corpo: { erro: "chave chave-secreta-123 inválida para maria@empresa.com" } },
    ]).fetch }));
    expect(p.ok).toBe(false);
    const t = JSON.stringify(p);
    expect(t).not.toContain("chave-secreta-123");
    expect(t).not.toContain("maria@");
    expect(p.trace.resposta).toContain("***");
  });
});

// ---------------------------------------------------------------------------

describe("auth corpo (Omie em JSON, Tiny em formulário)", () => {
  const omie: Receita = {
    versao: 1, nome: "omie", base_url: "https://app.omie.com.br/api/v1",
    auth: { tipo: "corpo", segredo: "conexao_0a1b2c3d", campos: { app_key: "app_key", app_secret: "app_secret" } },
    eventos: {},
    leituras: { clientes: {
      passo: { id: "listar", metodo: "POST", url: "/geral/clientes/", corpo: { call: "ListarClientes", param: [{ pagina: "= pagina" }] } },
      itens: "= resposta.clientes_cadastro",
      mapear: { external_id: "= $string(item.codigo_cliente_omie)" },
    } },
  };
  const cofre = () => cofreFalso({ conexao_0a1b2c3d: { app_key: " 1234567890123 ", app_secret: "segredo-do-omie-abc" } });

  it("injeta os campos depois de renderizar o corpo JSON; o trace não leva nenhum dos dois", async () => {
    const c = cofre();
    const { fetch, chamadas } = fetchFalso([{ status: 500, corpo: { faultstring: "app_secret segredo-do-omie-abc expirou" } }]);
    const p = await lerPagina(omie, "clientes", null, deps({ fetch, lerSegredo: c.lerSegredo }));
    expect(JSON.parse(chamadas[0].corpo!)).toEqual({ call: "ListarClientes", param: [{ pagina: 1 }], app_key: "1234567890123", app_secret: "segredo-do-omie-abc" });
    expect(p.ok).toBe(false);
    expect(JSON.parse(p.trace.corpo!)).toEqual({ call: "ListarClientes", param: [{ pagina: 1 }], app_key: "***", app_secret: "***" });
    const t = JSON.stringify(p);
    expect(t).not.toContain("segredo-do-omie-abc");
    expect(t).not.toContain("1234567890123");
  });

  it("formulário (Tiny): token vai no corpo, nunca na URL nem no trace; a prévia mostra ***", async () => {
    const receita = structuredClone(tinyCatalogo.receita) as unknown as Receita;
    const c = cofreFalso({ conexao_00000000: { token: "abcdef0123456789abcdef" } });
    const { fetch, chamadas } = fetchFalso([{ status: 200, corpo: { retorno: { status: "Erro", codigo_erro: 99, erros: [{ erro: "token abcdef0123456789abcdef bloqueado" }] } } }]);
    const ev = envelope("deal.won", receita.teste!.data);
    const res = await executarEntrega(receita, ev, deps({ fetch, lerSegredo: c.lerSegredo }));
    const form = new URLSearchParams(chamadas[0].corpo!);
    expect(form.get("token")).toBe("abcdef0123456789abcdef");
    expect(form.get("formato")).toBe("json");
    expect(chamadas[0].url).not.toContain("abcdef");
    expect(res.ok).toBe(false);
    expect(res.motivo).toBe("recusou_dados"); // $error na captura
    expect(res.trace[0].corpo).toMatch(/token=\*\*\*/);
    expect(JSON.stringify(res)).not.toContain("abcdef0123456789abcdef");
    const previa = await preverEntrega(receita, ev, { avaliar });
    if (previa.ok !== true) throw new Error("prévia");
    expect(previa.autenticacao).toMatch(/token/);
    expect(previa.passos[0].corpo).toContain("token=***");
  });

  it("campo faltando no cofre ou cofre fora do formato é receita_invalida, sem requisição", async () => {
    for (const valor of [{ app_key: "1234567890123" }, { app_key: "1", app_secret: "  " }, "não é json"]) {
      const c = cofreFalso({ conexao_0a1b2c3d: valor });
      const { fetch } = fetchFalso([]);
      const p = await lerPagina(omie, "clientes", null, deps({ fetch, lerSegredo: c.lerSegredo }));
      expect(p, JSON.stringify(valor)).toMatchObject({ ok: false, motivo: "receita_invalida" });
      expect(fetch).not.toHaveBeenCalled();
    }
    const vazio = await lerPagina(omie, "clientes", null, deps({ fetch: fetchFalso([]).fetch, lerSegredo: async () => null }));
    expect(vazio).toMatchObject({ ok: false, motivo: "chave_recusada" });
  });
});

// ---------------------------------------------------------------------------

describe("OAuth: Basic no /token, headers_token, headers_api e token guardado", () => {
  const SERVICO = "conexao_0a1b2c3d";
  const bling = (extra: Record<string, unknown> = {}): Receita => receitaLeitura({ clientes: {
    passo: { id: "listar", metodo: "GET", url: "/contatos", query: { pagina: "= $string(pagina)" } },
    itens: "= resposta.data",
    mapear: { external_id: "= $string(item.id)", nome: "= item.nome" },
    paginacao: { tipo: "pagina", inicio: 1, tamanho: 100 },
  } }, {
    base_url: "https://api.bling.com.br/Api/v3",
    auth: {
      tipo: "oauth2_refresh", token_url: "https://api.bling.com.br/Api/v3/oauth/token", segredo: SERVICO,
      credenciais_em: "header", headers_token: { "enable-jwt": "1" }, headers_api: { "enable-jwt": "1" }, ...extra,
    } as Receita["auth"],
    limites: { por_segundo: 3 },
  });
  const cred = { client_id: "cid-bling", client_secret: "csec-bling-xyz", refresh_token: "rt-velho-123" };
  /** /token devolve um token novo; a API responde a lista. */
  const servidor = (token: Record<string, unknown> = { access_token: "at-novo-456", expires_in: 21600, refresh_token: "rt-novo-789" }) =>
    fetchFalso((url) => (url.endsWith("/oauth/token") ? { status: 200, corpo: token } : { status: 200, corpo: { data: [{ id: 1, nome: "Maria" }] } }));

  it("credenciais no header Basic, corpo só com grant_type e refresh_token, enable-jwt no /token e na API", async () => {
    const c = cofreFalso({ [SERVICO]: cred });
    const { fetch, chamadas } = servidor();
    const p = await lerPagina(bling(), "clientes", null, deps({ fetch, lerSegredo: c.lerSegredo, gravarSegredo: c.gravarSegredo }));
    expect(p.ok).toBe(true);
    const [token, api] = chamadas;
    expect(token.url).toBe("https://api.bling.com.br/Api/v3/oauth/token");
    expect(token.headers.Authorization).toBe(`Basic ${btoa("cid-bling:csec-bling-xyz")}`);
    expect(token.headers["enable-jwt"]).toBe("1");
    expect(Object.fromEntries(new URLSearchParams(token.corpo!))).toEqual({ grant_type: "refresh_token", refresh_token: "rt-velho-123" });
    expect(api.headers.Authorization).toBe("Bearer at-novo-456");
    expect(api.headers["enable-jwt"]).toBe("1");
    expect(JSON.stringify(p)).not.toMatch(/at-novo|rt-|csec|cid-bling/);
  });

  it("guarda access_token e expira_em (agora + expires_in − 60 s) com o refresh_token novo; duas entregas pedem token uma vez só", async () => {
    const c = cofreFalso({ [SERVICO]: cred });
    const { fetch, chamadas } = servidor();
    const receita = bling();
    await lerPagina(receita, "clientes", null, deps({ fetch, lerSegredo: c.lerSegredo, gravarSegredo: c.gravarSegredo }));
    expect(c.ler(SERVICO)).toEqual({
      ...cred, refresh_token: "rt-novo-789", access_token: "at-novo-456",
      expira_em: new Date(Date.parse(AGORA) + 21600_000 - 60_000).toISOString(),
    });
    // Outra chamada (outro deps, como outra execução da function): usa o guardado.
    await lerPagina(receita, "clientes", null, deps({ fetch, lerSegredo: c.lerSegredo, gravarSegredo: c.gravarSegredo }));
    // Uma entrega de evento com a mesma receita também.
    const comEvento: Receita = { ...receita, eventos: { "contact.created": [{ id: "a", metodo: "POST", url: "/contatos", corpo: { nome: "x" } }] } };
    await executarEntrega(comEvento, envelope("contact.created", {}), deps({ fetch, lerSegredo: c.lerSegredo, gravarSegredo: c.gravarSegredo }));
    expect(chamadas.filter((x) => x.url.endsWith("/oauth/token"))).toHaveLength(1);
    expect(chamadas.filter((x) => !x.url.endsWith("/oauth/token")).every((x) => x.headers.Authorization === "Bearer at-novo-456")).toBe(true);
    expect(c.gravarSegredo).toHaveBeenCalledTimes(1);
  });

  it("renova quando faltam menos de 5 minutos; sem refresh_token novo, mantém o antigo", async () => {
    const quase = new Date(Date.parse(AGORA) + 4 * 60_000).toISOString();
    const c = cofreFalso({ [SERVICO]: { ...cred, access_token: "at-velho", expira_em: quase } });
    const { fetch, chamadas } = servidor({ access_token: "at-novo-456", expires_in: 3600 });
    const p = await lerPagina(bling(), "clientes", null, deps({ fetch, lerSegredo: c.lerSegredo, gravarSegredo: c.gravarSegredo }));
    expect(p.ok).toBe(true);
    expect(chamadas).toHaveLength(2);
    expect(c.ler(SERVICO)).toMatchObject({ refresh_token: "rt-velho-123", access_token: "at-novo-456" });
    // Com 6 minutos de folga, usa o guardado.
    const folga = new Date(Date.parse(AGORA) + 6 * 60_000).toISOString();
    const c2 = cofreFalso({ [SERVICO]: { ...cred, access_token: "at-guardado", expira_em: folga } });
    const s2 = servidor();
    await lerPagina(bling(), "clientes", null, deps({ fetch: s2.fetch, lerSegredo: c2.lerSegredo, gravarSegredo: c2.gravarSegredo }));
    expect(s2.chamadas).toHaveLength(1);
    expect(s2.chamadas[0].headers.Authorization).toBe("Bearer at-guardado");
  });

  it("corrida: a renovação é recusada porque outra entrega já trocou o refresh_token; relê o cofre e usa o token novo", async () => {
    const c = cofreFalso({ [SERVICO]: cred });
    const validade = new Date(Date.parse(AGORA) + 3 * 3_600_000).toISOString();
    const { fetch, chamadas } = fetchFalso((url) => {
      if (url.endsWith("/oauth/token")) {
        // A outra entrega renovou enquanto esta pedia: o refresh_token antigo não vale mais.
        c.dados.set(SERVICO, JSON.stringify({ ...cred, refresh_token: "rt-da-outra", access_token: "at-da-outra", expira_em: validade }));
        return { status: 400, corpo: { error: "invalid_grant", detalhe: "rt-velho-123" } };
      }
      return { status: 200, corpo: { data: [] } };
    });
    const p = await lerPagina(bling(), "clientes", null, deps({ fetch, lerSegredo: c.lerSegredo, gravarSegredo: c.gravarSegredo }));
    expect(p.ok).toBe(true);
    expect(chamadas[1].headers.Authorization).toBe("Bearer at-da-outra");
    expect(c.lerSegredo).toHaveBeenCalledTimes(2);
    expect(c.gravarSegredo).not.toHaveBeenCalled();
  });

  it("corrida sem token válido no cofre: tenta uma vez com o refresh_token relido", async () => {
    const c = cofreFalso({ [SERVICO]: cred });
    let pedidos = 0;
    const { fetch, chamadas } = fetchFalso((url, init) => {
      if (url.endsWith("/oauth/token")) {
        pedidos += 1;
        if (pedidos === 1) { c.dados.set(SERVICO, JSON.stringify({ ...cred, refresh_token: "rt-da-outra" })); return { status: 400, corpo: { error: "invalid_grant" } }; }
        return new URLSearchParams(String(init.body)).get("refresh_token") === "rt-da-outra"
          ? { status: 200, corpo: { access_token: "at-3", expires_in: 3600 } } : { status: 400 };
      }
      return { status: 200, corpo: { data: [] } };
    });
    const p = await lerPagina(bling(), "clientes", null, deps({ fetch, lerSegredo: c.lerSegredo, gravarSegredo: c.gravarSegredo }));
    expect(p.ok).toBe(true);
    expect(chamadas[chamadas.length - 1].headers.Authorization).toBe("Bearer at-3");
    expect(c.ler(SERVICO)).toMatchObject({ refresh_token: "rt-da-outra", access_token: "at-3" });
  });

  it("renovação recusada de vez: 1ª recusa é 'outro' (E-2), a 2ª, mais de 60 s depois, é chave_recusada; sem vazar nada", async () => {
    const c = cofreFalso({ [SERVICO]: cred });
    const { fetch, chamadas } = fetchFalso((url) => (url.endsWith("/oauth/token")
      ? { status: 401, corpo: { error: "invalid_client", eco: "csec-bling-xyz rt-velho-123" } } : { status: 200, corpo: { data: [] } }));
    const p = await lerPagina(bling(), "clientes", null, deps({ fetch, lerSegredo: c.lerSegredo, gravarSegredo: c.gravarSegredo }));
    expect(p).toMatchObject({ ok: false, motivo: "outro" });
    expect(chamadas).toHaveLength(1);
    expect(JSON.stringify(p)).not.toMatch(/csec-bling|rt-velho|cid-bling/);

    const depois = () => new Date(Date.parse(AGORA) + 61_000);
    const ev = await executarEntrega({ ...bling(), eventos: { "deal.won": [{ id: "a", metodo: "POST", url: "/x", corpo: {} }] }, teste: { evento: "deal.won", data: {} } },
      envelope("deal.won", {}), deps({ fetch, lerSegredo: c.lerSegredo, gravarSegredo: c.gravarSegredo, agora: depois }));
    expect(ev).toMatchObject({ ok: false, definitivo: true, motivo: "chave_recusada" });
    expect(chamadas).toHaveLength(2);
    expect(JSON.stringify(ev)).not.toMatch(/csec-bling|rt-velho/);
  });

  it("sem gravarSegredo não há onde marcar: a recusa é chave_recusada definitiva na hora", async () => {
    const c = cofreFalso({ [SERVICO]: cred });
    const { fetch } = fetchFalso((url) => (url.endsWith("/oauth/token") ? { status: 400, corpo: { error: "invalid_grant" } } : { status: 200, corpo: { data: [] } }));
    const ev = await executarEntrega({ ...bling(), eventos: { "deal.won": [{ id: "a", metodo: "POST", url: "/x", corpo: {} }] }, teste: { evento: "deal.won", data: {} } },
      envelope("deal.won", {}), deps({ fetch, lerSegredo: c.lerSegredo }));
    expect(ev).toMatchObject({ ok: false, definitivo: true, motivo: "chave_recusada" });
  });

  it("429 no /token é pediu_espera e não é definitivo", async () => {
    const c = cofreFalso({ [SERVICO]: cred });
    const { fetch } = fetchFalso([{ status: 429, corpo: { error: { type: "TOO_MANY_REQUESTS" } } }]);
    const ev = await executarEntrega({ ...bling(), eventos: { "deal.won": [{ id: "a", metodo: "POST", url: "/x", corpo: {} }] }, teste: { evento: "deal.won", data: {} } },
      envelope("deal.won", {}), deps({ fetch, lerSegredo: c.lerSegredo }));
    expect(ev).toMatchObject({ ok: false, definitivo: false, motivo: "pediu_espera" });
  });
});

// ---------------------------------------------------------------------------

describe("executarEntrega: motivo, tratar_resposta e segredo fora do trace", () => {
  const receita = (passo: Record<string, unknown>): Receita => ({
    versao: 1, nome: "x", base_url: "https://api.exemplo.com",
    auth: { tipo: "api_key", em: "header", nome: "X-Api-Key", segredo: "exemplo" },
    eventos: { "deal.won": [{ id: "a", metodo: "POST", url: "/x", corpo: { v: 1 }, ...passo } as Receita["eventos"][string][number]] },
    teste: { evento: "deal.won", data: {} },
  });
  const ev = envelope("deal.won", {});

  it("motivo nulo no sucesso e pelo status na falha", async () => {
    expect(await executarEntrega(receita({}), ev, deps({ fetch: fetchFalso([{ status: 200, corpo: {} }]).fetch }))).toMatchObject({ ok: true, motivo: null });
    expect(await executarEntrega(receita({}), ev, deps({ fetch: fetchFalso([{ status: 401 }]).fetch }))).toMatchObject({ ok: false, motivo: "chave_recusada" });
    expect(await executarEntrega(receita({}), ev, deps({ fetch: fetchFalso([{ status: 422 }]).fetch }))).toMatchObject({ ok: false, motivo: "recusou_dados" });
    expect(await executarEntrega(receita({}), ev, deps({ fetch: fetchFalso([new Error("connection reset")]).fetch }))).toMatchObject({ ok: false, motivo: "rede" });
    expect(await executarEntrega(receita({ quando: "= $quebrada()" }), ev, deps({ fetch: fetchFalso([]).fetch }))).toMatchObject({ ok: false, motivo: "receita_invalida" });
    expect(await executarEntrega(receita({ captura: { id: "= $quebrada()" } }), ev, deps({ fetch: fetchFalso([{ status: 200, corpo: {} }]).fetch }))).toMatchObject({ ok: false, motivo: "receita_invalida" });
    expect(await executarEntrega(receita({}), ev, deps({ fetch: fetchFalso([]).fetch, lerSegredo: async () => null }))).toMatchObject({ ok: false, motivo: "chave_recusada" });
  });

  it("tratar_resposta transforma 'limite de acessos' com HTTP 200 em nova tentativa", async () => {
    const r = receita({ tratar_resposta: "= resposta.erro = 'limite de acessos' ? 'tentar_depois' : resposta.erro ? 'falhar' : null", captura: { id: "= resposta.id" } });
    const limite = await executarEntrega(r, ev, deps({ fetch: fetchFalso([{ status: 200, corpo: { erro: "limite de acessos" } }]).fetch }));
    expect(limite).toMatchObject({ ok: false, definitivo: false, motivo: "pediu_espera" });
    expect(limite.trace[0]).toMatchObject({ tratamento: "tentar_depois" });
    const recusado = await executarEntrega(r, ev, deps({ fetch: fetchFalso([{ status: 200, corpo: { erro: "CPF inválido" } }]).fetch }));
    expect(recusado).toMatchObject({ ok: false, definitivo: true, motivo: "recusou_dados" });
    const ok = await executarEntrega(r, ev, deps({ fetch: fetchFalso([{ status: 200, corpo: { id: 9 } }]).fetch }));
    expect(ok).toMatchObject({ ok: true });
    expect(ok.trace[0].captura).toEqual({ id: 9 });
    const ruim = await executarEntrega(receita({ tratar_resposta: "= 'talvez'" }), ev, deps({ fetch: fetchFalso([{ status: 200, corpo: {} }]).fetch }));
    expect(ruim).toMatchObject({ ok: false, definitivo: true, motivo: "receita_invalida" });
  });

  it("valor do segredo que o sistema devolve na resposta ou no erro vira ***", async () => {
    const res = await executarEntrega(receita({}), ev, deps({ fetch: fetchFalso([{ status: 400, corpo: { erro: "chave chave-secreta-123 recusada" } }]).fetch }));
    expect(JSON.stringify(res)).not.toContain("chave-secreta-123");
    expect(res.resposta).toContain("***");
    expect(res.trace[0].resposta).toContain("***");
  });
});

// ---------------------------------------------------------------------------

describe("conferir", () => {
  it("com total: conta pelo total e, lendo todas as páginas, a amostra é o mais recente", async () => {
    const receita = receitaLeitura({ clientes: clientesPorPagina({ total: "= resposta.total" }) });
    const { fetch, chamadas } = fetchFalso([
      { status: 200, corpo: { total: 3, dados: [pessoa(1, { criado: "2026-11-01T10:00:00-03:00" }), pessoa(2, { criado: "2026-11-05T10:00:00-03:00" })] } },
      { status: 200, corpo: { total: 3, dados: [pessoa(3, { criado: "2026-11-03T10:00:00-03:00" })] } },
    ]);
    const r = await conferir(receita, ["clientes"], deps({ fetch }));
    expect(r).toMatchObject({ ok: true, areas: { clientes: { total: 3, amostra: { nome: "Pessoa 2", criado_em: "2026-11-05T10:00:00-03:00", mais_recente: true } } } });
    expect(chamadas).toHaveLength(2);
    if (r.ok === true) expect(r.areas.clientes).not.toHaveProperty("pelo_menos");
  });

  it("sem total: conta lendo as páginas, esperando 1000 / por_segundo entre as chamadas", async () => {
    const receita = receitaLeitura({ clientes: clientesPorPagina() }, { limites: { por_segundo: 4 } });
    const esperas: number[] = [];
    const { fetch } = fetchFalso([
      { status: 200, corpo: { dados: [pessoa(1), pessoa(2)] } },
      { status: 200, corpo: { dados: [pessoa(3), pessoa(4)] } },
      { status: 200, corpo: { dados: [] } },
    ]);
    const r = await conferir(receita, ["clientes"], deps({ fetch, esperar: async (ms) => { esperas.push(ms); } }));
    expect(r).toMatchObject({ ok: true, areas: { clientes: { total: 4 } } });
    expect(esperas).toEqual([250, 250]);
  });

  it("sem total e mais de 10 páginas: total null e pelo_menos; amostra não é 'o mais recente'", async () => {
    const receita = receitaLeitura({ clientes: clientesPorPagina() });
    let n = 0;
    const { fetch, chamadas } = fetchFalso(() => { n += 2; return { status: 200, corpo: { dados: [pessoa(n - 1, { criado: "2026-11-01T10:00:00Z" }), pessoa(n)] } }; });
    const r = await conferir(receita, ["clientes"], deps({ fetch }));
    expect(chamadas).toHaveLength(MAX_PAGINAS_CONFERENCIA);
    expect(r).toMatchObject({ ok: true, areas: { clientes: { total: null, pelo_menos: 20 } } });
    if (r.ok === true) expect(r.areas.clientes!.amostra).toMatchObject({ mais_recente: false });
  });

  it("com paginas (Tiny): total exato com uma chamada à última página", async () => {
    const receita = receitaLeitura({ clientes: clientesPorPagina({
      mapear: { external_id: "= item.id", nome: "= item.nome" }, paginas: "= resposta.numero_paginas",
    }) });
    const { fetch, chamadas } = fetchFalso([
      { status: 200, corpo: { numero_paginas: 40, dados: [pessoa(1), pessoa(2)] } },
      { status: 200, corpo: { numero_paginas: 40, dados: [pessoa(79)] } },
    ]);
    const r = await conferir(receita, ["clientes"], deps({ fetch }));
    expect(chamadas[1].url).toContain("pagina=40");
    expect(r).toMatchObject({ ok: true, areas: { clientes: { total: 79, amostra: { nome: "Pessoa 1", criado_em: null, mais_recente: false } } } });
  });

  it("sem criado_em (Bling): 'Um deles é' — amostra sem data e sem mais_recente", async () => {
    const receita = receitaLeitura({ clientes: clientesPorPagina({ mapear: { external_id: "= item.id", nome: "= item.nome" } }) });
    const r = await conferir(receita, ["clientes"], deps({ fetch: fetchFalso([{ status: 200, corpo: { dados: [pessoa(5)] } }]).fetch }));
    expect(r).toMatchObject({ ok: true, areas: { clientes: { total: 1, amostra: { nome: "Pessoa 5", criado_em: null, mais_recente: false } } } });
  });

  it("conta vazia: total 0 e amostra null", async () => {
    const r = await conferir(receitaLeitura({ clientes: clientesPorPagina() }), ["clientes"], deps({ fetch: fetchFalso([{ status: 200, corpo: { dados: [] } }]).fetch }));
    expect(r).toMatchObject({ ok: true, areas: { clientes: { total: 0, amostra: null } } });
  });

  it("duas áreas; a falha na segunda diz a área, o motivo e o trace", async () => {
    const receita = receitaLeitura({
      clientes: clientesPorPagina({ total: "= resposta.total" }),
      produtos: { passo: { id: "listar_produtos", metodo: "GET", url: "/produtos" }, itens: "= resposta", mapear: { external_id: "= item.id", nome: "= item.nome" } },
    });
    const { fetch } = fetchFalso([{ status: 200, corpo: { total: 1, dados: [pessoa(1)] } }, { status: 403, corpo: { erro: "escopo" } }]);
    const r = await conferir(receita, ["clientes", "produtos"], deps({ fetch }));
    expect(r).toMatchObject({ ok: false, motivo: "sem_permissao", area: "produtos" });
    if (r.ok === false) expect(r.trace.map((t) => t.id)).toEqual(["listar", "listar_produtos"]);
  });

  it("OAuth: uma conferência de várias páginas pede o token uma vez só, mesmo sem cofre gravável", async () => {
    const receita = receitaLeitura({ clientes: clientesPorPagina() }, {
      auth: { tipo: "oauth2_refresh", token_url: "https://api.exemplo.com/token", segredo: "conexao_0a1b2c3d" },
    });
    const { fetch, chamadas } = fetchFalso((url) => {
      if (url.endsWith("/token")) return { status: 200, corpo: { access_token: "at", expires_in: 3600 } };
      const pagina = Number(new URL(url).searchParams.get("pagina"));
      return { status: 200, corpo: { dados: pagina < 4 ? [pessoa(pagina * 2), pessoa(pagina * 2 + 1)] : [] } };
    });
    const r = await conferir(receita, ["clientes"], deps({ fetch, lerSegredo: async () => JSON.stringify({ client_id: "a", client_secret: "b", refresh_token: "c" }) }));
    expect(r).toMatchObject({ ok: true, areas: { clientes: { total: 6 } } });
    expect(chamadas.filter((c) => c.url.endsWith("/token"))).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------

describe("catálogo: leituras do Tiny e do Omie contra respostas no formato da documentação", () => {
  it("Tiny clientes: token no formulário, itens, mapeamento, ISO de data_criacao e próxima página", async () => {
    const receita = structuredClone(tinyCatalogo.receita) as unknown as Receita;
    const { fetch, chamadas } = fetchFalso([{ status: 200, corpo: { retorno: {
      status_processamento: 3, status: "OK", pagina: 1, numero_paginas: 2,
      contatos: [{ contato: {
        id: "46829062", codigo: "", nome: "Contato Teste", fantasia: "", tipo_pessoa: "F", cpf_cnpj: "123.456.789-01",
        endereco: "Rua Teste", numero: "123", bairro: "Centro", cep: "95.700-000", cidade: "Bento Gonçalves", uf: "RS",
        email: "contato@teste.com.br", fone: "(54) 2222-2222", id_lista_preco: 0, id_vendedor: 0, nome_vendedor: "", situacao: "Ativo",
        data_criacao: "16/04/2012 14:30:00",
      } }, ...Array.from({ length: 99 }, (_, i) => ({ contato: { id: String(i + 1), nome: `Contato ${i + 1}`, data_criacao: "" } }))],
    } } }]);
    const p = await lerPagina(receita, "clientes", null, deps({ fetch, lerSegredo: async () => JSON.stringify({ token: "tok-tiny-0123456789" }) }));
    if (p.ok !== true) throw new Error(p.erro);
    const form = new URLSearchParams(chamadas[0].corpo!);
    expect(chamadas[0].url).toBe("https://api.tiny.com.br/api2/contatos.pesquisa.php");
    expect(Object.fromEntries(form)).toEqual({ formato: "json", pesquisa: "", situacao: "Ativo", pagina: "1", token: "tok-tiny-0123456789" });
    expect(p.itens).toHaveLength(100);
    expect(p.itens[0]).toEqual({
      external_id: "46829062", nome: "Contato Teste", email: "contato@teste.com.br", telefone: "555422222222",
      documento: "12345678901", cidade: "Bento Gonçalves", criado_em: "2012-04-16T14:30:00-03:00",
    });
    expect(p.itens[1]).toEqual({ external_id: "1", nome: "Contato 1", email: null, telefone: null, documento: null, cidade: null, criado_em: null });
    expect(p.proximo).toMatchObject({ pagina: 2 });
    expect(JSON.stringify(p)).not.toContain("tok-tiny");
  });

  it("Tiny produtos: preço em texto vira número; última página encerra", async () => {
    const receita = structuredClone(tinyCatalogo.receita) as unknown as Receita;
    const { fetch } = fetchFalso([{ status: 200, corpo: { retorno: {
      status: "OK", pagina: "2", numero_paginas: "2",
      produtos: [{ produto: { id: "123", nome: "Produto Teste", codigo: "P1", preco: "189.90", situacao: "A", data_criacao: "" } }],
    } } }]);
    const p = await lerPagina(receita, "produtos", { pagina: 2, offset: 100, cursor: null }, deps({ fetch, lerSegredo: async () => JSON.stringify({ token: "tok" }) }));
    expect(p).toMatchObject({ ok: true, proximo: null, itens: [{ external_id: "123", nome: "Produto Teste", preco: 189.9, ativo: true }] });
  });

  it("Omie clientes e produtos: app_key e app_secret no corpo, total_de_paginas encerra", async () => {
    const receita = structuredClone(omieCatalogo.receita) as unknown as Receita;
    const lerSegredo = async () => JSON.stringify({ app_key: "1560731700", app_secret: "226dcf372489bb45ceede61bfd98f0f1" });
    const { fetch, chamadas } = fetchFalso([
      { status: 200, corpo: { pagina: 1, total_de_paginas: 1, registros: 1, total_de_registros: 1, clientes_cadastro: [{
        codigo_cliente_omie: 2485425, razao_social: "ALFA &amp; BETA LTDA", nome_fantasia: "Alfa", email: "contato@alfa.com.br",
        cidade: "SAO PAULO (SP)", cnpj_cpf: "12.345.678/0001-95", telefone1_ddd: "011", telefone1_numero: "2222-3333", inativo: "N",
        info: { dInc: "05/11/2026", hInc: "14:30:00" },
      }] } },
      { status: 200, corpo: { pagina: 1, total_de_paginas: 1, registros: 1, total_de_registros: 1, produto_servico_cadastro: [{
        codigo_produto: 998877, descricao: "Ração 10 kg", valor_unitario: 189.9, inativo: "N",
      }] } },
    ]);
    const d = deps({ fetch, lerSegredo });
    const c = await lerPagina(receita, "clientes", null, d);
    if (c.ok !== true) throw new Error(c.erro);
    expect(JSON.parse(chamadas[0].corpo!)).toEqual({
      call: "ListarClientes", param: [{ pagina: 1, registros_por_pagina: 50, apenas_importado_api: "N" }],
      app_key: "1560731700", app_secret: "226dcf372489bb45ceede61bfd98f0f1",
    });
    expect(c.itens[0]).toMatchObject({ external_id: "2485425", nome: "Alfa", telefone: "551122223333", documento: "12345678000195" });
    // dInc (dd/mm/aaaa) e hInc viram ISO pelo $dataISO do catálogo.
    expect(c.itens[0].criado_em).toBe("2026-11-05T14:30:00-03:00");
    expect(c.proximo).toBeNull();
    const p = await lerPagina(receita, "produtos", null, d);
    expect(p).toMatchObject({ ok: true, proximo: null, itens: [{ external_id: "998877", nome: "Ração 10 kg", preco: 189.9, ativo: true }] });
    expect(JSON.stringify([c, p])).not.toMatch(/226dcf37|1560731700/);
  });

  it("estado da página é serializável (o cursor vai para o banco)", async () => {
    const receita = receitaLeitura({ clientes: clientesPorPagina() });
    const p = await lerPagina(receita, "clientes", null, deps({ fetch: fetchFalso([{ status: 200, corpo: { dados: [pessoa(1), pessoa(2)] } }]).fetch }));
    if (p.ok !== true) throw new Error(p.erro);
    const volta = JSON.parse(JSON.stringify(p.proximo)) as EstadoPagina;
    expect(volta).toEqual(p.proximo);
  });
});

// ---------------------------------------------------------------------------

describe("avaliador com cache (achado C-3)", () => {
  /** Avaliador novo que conta quantas vezes compilou. */
  const contador = () => {
    const compilados: string[] = [];
    const av = criarAvaliadorComCache((texto) => { compilados.push(texto); return jsonata(texto) as unknown as ExpressaoCompilada; });
    return { av, compilados };
  };

  it("50 páginas de 100 itens não recompilam: uma compilação por expressão", async () => {
    const { av, compilados } = contador();
    const receita = structuredClone(omieCatalogo.receita) as unknown as Receita;
    let pagina = 0;
    const { fetch } = fetchFalso(() => {
      pagina += 1;
      return { status: 200, corpo: { pagina, total_de_paginas: 50, registros: 100, total_de_registros: 5000, clientes_cadastro: Array.from({ length: 100 }, (_, i) => ({
        codigo_cliente_omie: pagina * 1000 + i, razao_social: `Cliente &amp; Cia ${i}`, email: `c${i}@x.com`, cidade: "SAO PAULO (SP)",
        cnpj_cpf: "12.345.678/0001-95", telefone1_ddd: "011", telefone1_numero: "2222-3333", info: { dInc: "05/11/2026", hInc: "14:30:00" },
      })) } };
    });
    const d = deps({ fetch, avaliar: av, lerSegredo: async () => JSON.stringify({ app_key: "1560731700", app_secret: "226dcf372489bb45ceede61bfd98f0f1" }) });
    // A receita do catálogo usa 50 por página; aqui cada página vem com 100 itens.
    let estado: EstadoPagina | null = null;
    let itens = 0;
    for (let i = 0; i < 50; i++) {
      const p = await lerPagina(receita, "clientes", estado, d);
      if (p.ok !== true) throw new Error(p.erro);
      itens += p.itens.length;
      estado = p.proximo;
      if (!estado) break;
    }
    expect(itens).toBe(5000);
    const leitura = receita.leituras!.clientes!;
    const expressoes = new Set([
      ...Object.values(leitura.mapear), leitura.itens, leitura.paginacao!.ultima!, leitura.total, leitura.paginas, leitura.falha, ...Object.values(leitura.passo.corpo as object).flat()
        .flatMap((v) => (typeof v === "string" ? [v] : Object.values(v as object))),
    ].filter((v): v is string => typeof v === "string" && v.startsWith("=")).map((v) => v.slice(1).trim()));
    expect(compilados.length).toBe(new Set(compilados).size); // nenhuma expressão compilada duas vezes
    expect(compilados.length).toBeLessThanOrEqual(expressoes.size);
    expect(compilados.length).toBeLessThan(20);
  });

  it("expressão que não compila não fica guardada; as funções auxiliares valem na expressão guardada", async () => {
    const { av, compilados } = contador();
    await expect(av("$quebrada(", {})).rejects.toBeTruthy();
    await expect(av("$quebrada(", {})).rejects.toBeTruthy();
    expect(compilados).toHaveLength(2);
    expect(await av("$numero(x)", { x: "1.234,56" })).toBe(1234.56);
    expect(await av("$numero(x)", { x: "2,5" })).toBe(2.5);
    expect(compilados.filter((c) => c === "$numero(x)")).toHaveLength(1);
  });

  it("o relógio é de cada avaliação: duas ao mesmo tempo, com agora diferentes, não se misturam", async () => {
    const { av } = contador();
    // A mesma expressão guardada, avaliada duas vezes sem esperar: o JSONata intercala as duas
    // (registrar $now na expressão compartilhada a cada avaliação daria o agora da segunda às duas).
    const expr = "($x := 1; [$now(), $millis(), $x])";
    const a = av(expr, { agora: "2026-01-01T00:00:00.000Z" });
    const b = av(expr, { agora: "2026-06-01T12:00:00.000Z" });
    const [ra, rb] = await Promise.all([a, b]);
    expect(ra).toEqual(["2026-01-01T00:00:00.000Z", Date.parse("2026-01-01T00:00:00.000Z"), 1]);
    expect(rb).toEqual(["2026-06-01T12:00:00.000Z", Date.parse("2026-06-01T12:00:00.000Z"), 1]);
    // Com figura, formata como a nativa; sem agora, fica a nativa.
    expect(await av("$now('[Y0001]-[M01]-[D01]', '-0300')", { agora: "2026-01-01T01:00:00.000Z" })).toBe("2025-12-31");
    expect(typeof (await av("$now()", {}))).toBe("string");
  });

  it("execução e reconstrução com o avaliador guardado dão o mesmo $now", async () => {
    const receita: Receita = {
      versao: 1, nome: "x", base_url: "https://api.exemplo.com", auth: { tipo: "nenhuma" },
      eventos: { "deal.won": [{ id: "a", metodo: "POST", url: "/x", corpo: { quando: "= $now()" } }] }, teste: { evento: "deal.won", data: {} },
    };
    const { fetch, chamadas } = fetchFalso([{ status: 200, corpo: {} }]);
    const ev = envelope("deal.won", {});
    const r = await executarEntrega(receita, ev, deps({ fetch }));
    const rec = await reconstruirEntrega(receita, ev, r.trace, { avaliar });
    if (rec.ok !== true) throw new Error("reconstrução");
    expect(JSON.parse(chamadas[0].corpo!)).toEqual({ quando: AGORA });
    expect(rec.passos[0].corpo).toBe(chamadas[0].corpo);
  });
});

describe("cofre que não responde (achado D-15)", () => {
  const quebrado = async (): Promise<string | null> => { throw new Error("connection terminated"); };

  it("erro ao ler o cofre é 'outro' e não definitivo, nunca 'chave_recusada'", async () => {
    const receita: Receita = {
      ...receitaLeitura({ clientes: clientesPorPagina() }),
      eventos: { "deal.won": [{ id: "a", metodo: "POST", url: "/x", corpo: {} }] }, teste: { evento: "deal.won", data: {} },
    };
    const { fetch } = fetchFalso([]);
    const ev = await executarEntrega(receita, envelope("deal.won", {}), deps({ fetch, lerSegredo: quebrado }));
    expect(ev).toMatchObject({ ok: false, definitivo: false, motivo: "outro" });
    expect(ev.erro).toMatch(/cofre/);
    const p = await lerPagina(receita, "clientes", null, deps({ fetch, lerSegredo: quebrado }));
    expect(p).toMatchObject({ ok: false, motivo: "outro" });
    const c = await conferir(receita, ["clientes"], deps({ fetch, lerSegredo: quebrado }));
    expect(c).toMatchObject({ ok: false, motivo: "outro", area: "clientes" });
    expect(fetch).not.toHaveBeenCalled();
    // Segredo ausente continua chave recusada.
    expect(await lerPagina(receita, "clientes", null, deps({ fetch, lerSegredo: async () => null }))).toMatchObject({ ok: false, motivo: "chave_recusada" });
  });

  it("vale para o OAuth com token guardado e para a auth corpo", async () => {
    const oauth = receitaLeitura({ clientes: clientesPorPagina() }, { auth: { tipo: "oauth2_refresh", token_url: "https://api.exemplo.com/token", segredo: "conexao_0a1b2c3d" } });
    const corpo = receitaLeitura({ clientes: { ...clientesPorPagina(), passo: { id: "l", metodo: "POST", url: "/c", corpo: { a: 1 } } } }, {
      auth: { tipo: "corpo", segredo: "conexao_0a1b2c3d", campos: { token: "token" } },
    });
    for (const r of [oauth, corpo]) {
      expect(await lerPagina(r, "clientes", null, deps({ fetch: fetchFalso([]).fetch, lerSegredo: quebrado }))).toMatchObject({ ok: false, motivo: "outro" });
    }
  });
});

describe("leituras: falha num status de erro, área estoque e Omie sem registros", () => {
  it("falha também refina o motivo de um status de erro (o Omie responde 500 com faultstring)", async () => {
    const receita = receitaLeitura({ clientes: clientesPorPagina({
      falha: "= $contains($string(resposta.faultstring), 'chave de acesso') ? 'chave_recusada' : null",
    }) });
    const r = (resp: RespostaFalsa) => lerPagina(receita, "clientes", null, deps({ fetch: fetchFalso([resp]).fetch }));
    expect(await r({ status: 500, corpo: { faultstring: "ERROR: A chave de acesso não é válida" } })).toMatchObject({ ok: false, motivo: "chave_recusada" });
    expect(await r({ status: 500, corpo: { faultstring: "Erro interno" } })).toMatchObject({ ok: false, motivo: "outro" });
    expect(await r({ status: 200, corpo: { dados: [pessoa(1)] } })).toMatchObject({ ok: true });
  });

  it("$error numa expressão da leitura é 'outro' (o sistema disse que deu errado), não receita inválida", async () => {
    const receita = receitaLeitura({ clientes: clientesPorPagina({ itens: "= resposta.ok ? resposta.dados : $error('Tiny 7: limite')" }) });
    const p = await lerPagina(receita, "clientes", null, deps({ fetch: fetchFalso([{ status: 200, corpo: { ok: false } }]).fetch }));
    expect(p).toMatchObject({ ok: false, motivo: "outro" });
  });

  it("área estoque: external_id e estoque obrigatórios, estoque número", async () => {
    const receita = receitaLeitura({ estoque: {
      passo: { id: "saldos", metodo: "GET", url: "/estoques" },
      itens: "= resposta.data",
      mapear: { external_id: "= $string(item.produto.id)", estoque: "= item.saldoVirtualTotal" },
    } });
    const p = await lerPagina(receita, "estoque", null, deps({ fetch: fetchFalso([{ status: 200, corpo: { data: [
      { produto: { id: 1 }, saldoVirtualTotal: "12,5" }, { produto: { id: 2 }, saldoVirtualTotal: null }, { produto: { id: 3 }, saldoVirtualTotal: 0 },
    ] } }]).fetch }));
    expect(p).toMatchObject({ ok: true, itens: [{ external_id: "1", estoque: 12.5 }, { external_id: "3", estoque: 0 }], proximo: null });
    if (p.ok === true) expect(p.trace).toMatchObject({ itens: 3, descartados: 1 });
  });

  it("textos sem caracteres de controle; sequência de um valor vale como o valor", async () => {
    const receita = receitaLeitura({ clientes: clientesPorPagina({ mapear: { external_id: "= item.id", nome: "= item.nome", email: "= item.emails" } }) });
    const p = await lerPagina(receita, "clientes", null, deps({ fetch: fetchFalso([{ status: 200, corpo: { dados: [
      { id: 1, nome: "Ana\u0000 Souza\u0007 ", emails: ["ana@x.com"] },
    ] } }]).fetch }));
    expect(p).toMatchObject({ ok: true, itens: [{ external_id: "1", nome: "Ana Souza", email: "ana@x.com" }] });
  });
});

// ---------------------------------------------------------------------------
// Revisão final de edge (D/almir/achados-edge-final.md): E-1, E-2, E-3, E-4,
// E-6, E-8 e os detalhes D-1, D-4, D-5, D-6, D-7, D-8, D-12.
// ---------------------------------------------------------------------------

describe("revisão final de edge: token (E-1, E-2, E-3, E-4)", () => {
  const SERVICO = "conexao_00000000";
  const TOKEN_URL = "https://api.bling.com.br/Api/v3/oauth/token";
  const receitaBling = (): Receita => ({
    versao: 1, nome: "Bling", base_url: "https://api.bling.com.br/Api/v3",
    auth: { tipo: "oauth2_refresh", token_url: TOKEN_URL, segredo: SERVICO, credenciais_em: "header", headers_token: { "enable-jwt": "1" } },
    eventos: { "contact.created": [{ id: "criar", metodo: "POST", url: "/contatos", corpo: { nome: "= evento.data.contact.name" } }] },
    teste: { evento: "contact.created", data: { contact: { name: "Fulano" } } },
    leituras: { clientes: {
      passo: { id: "listar", metodo: "GET", url: "/contatos", query: { pagina: "= $string(pagina)" } },
      itens: "= resposta.data", mapear: { external_id: "= $string(item.id)", nome: "= item.nome" },
      paginacao: { tipo: "pagina", inicio: 1, tamanho: 100 },
    } },
  });
  const env = envelope("contact.created", { contact: { name: "Fulano" } });
  const vencido = { client_id: "cid12345", client_secret: "csecret123", refresh_token: "rt-vencido", access_token: "at-velho", expira_em: "2020-01-01T00:00:00Z" };
  const sha = async (t: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t))), (b) => b.toString(16).padStart(2, "0")).join("");

  it("E-1: 25 entregas com o refresh recusado fazem no máximo 1 pedido de token; depois de 60 s, 1 a mais e a marca; aí nenhum", async () => {
    const c = cofreFalso({ [SERVICO]: vencido });
    let pedidos = 0;
    const { fetch } = fetchFalso((url) => {
      if (url === TOKEN_URL) { pedidos += 1; return { status: 400, corpo: { error: { type: "invalid_grant" } } }; }
      return { status: 201, corpo: { data: { id: 1 } } };
    });
    let relogio = Date.parse(AGORA);
    const d = () => deps({ fetch, lerSegredo: c.lerSegredo, gravarSegredo: c.gravarSegredo, agora: () => new Date(relogio) });
    const rs = [];
    for (let i = 0; i < 25; i++) rs.push(await executarEntrega(receitaBling(), env, d()));
    expect(pedidos).toBe(1);
    expect(rs.every((r) => r.ok === false && r.motivo === "outro" && r.definitivo === false)).toBe(true);
    expect(c.ler(SERVICO).renovacao_suspeita).toEqual({ rt: await sha("rt-vencido"), em: AGORA });

    relogio += 61_000;
    const segunda = await executarEntrega(receitaBling(), env, d());
    expect(segunda).toMatchObject({ ok: false, motivo: "chave_recusada", definitivo: true });
    expect(pedidos).toBe(2);
    expect(c.ler(SERVICO).renovacao_recusada).toBe(await sha("rt-vencido"));
    expect(c.ler(SERVICO).renovacao_suspeita).toBeUndefined();

    for (let i = 0; i < 10; i++) expect(await executarEntrega(receitaBling(), env, d())).toMatchObject({ motivo: "chave_recusada", definitivo: true });
    expect(await lerPagina(receitaBling(), "clientes", null, d())).toMatchObject({ ok: false, motivo: "chave_recusada" });
    expect(pedidos).toBe(2);
    // Nenhuma marca vaza no resultado.
    expect(JSON.stringify(segunda)).not.toMatch(/rt-vencido|csecret123/);
  });

  it("E-1 (harness do revisor): cofre que não guarda nada (gravar no-op, ou sem gravarSegredo) também faz no máximo 1 pedido em 25 entregas", async () => {
    for (const gravarSegredo of [async () => {}, undefined]) {
      esquecerRecusasDoIsolate();
      let pedidos = 0;
      const { fetch } = fetchFalso((url) => {
        if (url === TOKEN_URL) { pedidos += 1; return { status: 400, corpo: { error: { type: "invalid_grant" } } }; }
        return { status: 200, corpo: { data: [] } };
      });
      let definitivos = 0;
      for (let i = 0; i < 25; i++) {
        const r = await executarEntrega(receitaBling(), env, deps({ fetch, lerSegredo: async () => JSON.stringify(vencido), gravarSegredo }));
        if (r.definitivo) definitivos += 1;
      }
      expect(pedidos).toBeLessThanOrEqual(1);
      expect(definitivos).toBe(gravarSegredo ? 0 : 25);
    }
  });

  it("E-1: o 'Entrar com o sistema' de novo (segredo novo, sem a marca) volta a pedir token", async () => {
    const c = cofreFalso({ [SERVICO]: { ...vencido, renovacao_recusada: await sha("rt-vencido") } });
    const { fetch, chamadas } = fetchFalso((url) => (url === TOKEN_URL
      ? { status: 200, corpo: { access_token: "at-novo-1", refresh_token: "rt-novo-2", expires_in: 21600 } } : { status: 201, corpo: {} }));
    expect(await executarEntrega(receitaBling(), env, deps({ fetch, lerSegredo: c.lerSegredo, gravarSegredo: c.gravarSegredo }))).toMatchObject({ motivo: "chave_recusada" });
    expect(chamadas).toHaveLength(0);
    c.dados.set(SERVICO, JSON.stringify({ client_id: "cid12345", client_secret: "csecret123", refresh_token: "rt-do-finalizar" }));
    expect(await executarEntrega(receitaBling(), env, deps({ fetch, lerSegredo: c.lerSegredo, gravarSegredo: c.gravarSegredo }))).toMatchObject({ ok: true });
    expect(chamadas.map((x) => x.url)).toEqual([TOKEN_URL, "https://api.bling.com.br/Api/v3/contatos"]);
    expect(c.ler(SERVICO)).toMatchObject({ refresh_token: "rt-novo-2", access_token: "at-novo-1" });
  });

  it("E-1: reservarPedidoDeToken com o host do token_url; false é pediu_espera sem chamar; erro dele segue aberto", async () => {
    const c = cofreFalso({ [SERVICO]: vencido });
    const { fetch, chamadas } = fetchFalso((url) => (url === TOKEN_URL
      ? { status: 200, corpo: { access_token: "at-novo-1", expires_in: 21600 } } : { status: 201, corpo: {} }));
    const negar = vi.fn(async () => false);
    const r = await executarEntrega(receitaBling(), env, deps({ fetch, lerSegredo: c.lerSegredo, gravarSegredo: c.gravarSegredo, reservarPedidoDeToken: negar }));
    expect(r).toMatchObject({ ok: false, motivo: "pediu_espera", definitivo: false });
    expect(negar).toHaveBeenCalledWith("api.bling.com.br");
    expect(chamadas).toHaveLength(0);
    const p = await lerPagina(receitaBling(), "clientes", null, deps({ fetch, lerSegredo: c.lerSegredo, reservarPedidoDeToken: negar }));
    expect(p).toMatchObject({ ok: false, motivo: "pediu_espera" });

    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    const quebrada = vi.fn(async () => { throw new Error("rpc não existe"); });
    expect(await executarEntrega(receitaBling(), env, deps({ fetch, lerSegredo: c.lerSegredo, gravarSegredo: c.gravarSegredo, reservarPedidoDeToken: quebrada }))).toMatchObject({ ok: true });
    expect(aviso).toHaveBeenCalled();
    aviso.mockRestore();
    // Token guardado e válido: nem pergunta.
    const sim = vi.fn(async () => true);
    await executarEntrega(receitaBling(), env, deps({ fetch, lerSegredo: c.lerSegredo, gravarSegredo: c.gravarSegredo, reservarPedidoDeToken: sim }));
    expect(sim).not.toHaveBeenCalled();
  });

  it("C-1: client_credentials fica fora do teto (pede um token por chamada; o teto recusaria entregas)", async () => {
    const { fetch, chamadas } = fetchFalso((url) => (url === "https://api.exemplo.com/token"
      ? { status: 200, corpo: { access_token: "at-cc", expires_in: 3600 } } : { status: 200, corpo: { dados: [pessoa(1)] } }));
    const r = receitaLeitura({ clientes: clientesPorPagina() }, {
      auth: { tipo: "oauth2_client_credentials", token_url: "https://api.exemplo.com/token", segredo: "conexao_0a1b2c3d" },
    });
    const negar = vi.fn(async () => false);
    const lerSegredo = async () => JSON.stringify({ client_id: "cid", client_secret: "csecret" });
    const p = await lerPagina(r, "clientes", null, deps({ fetch, lerSegredo, reservarPedidoDeToken: negar }));
    expect(p).toMatchObject({ ok: true });
    expect(negar).not.toHaveBeenCalled();
    expect(chamadas.map((x) => x.url)[0]).toBe("https://api.exemplo.com/token");
  });

  it("E-2: duas entregas e uma leitura ao mesmo tempo, com rotação do refresh_token, dão 3 × ok", async () => {
    const cofre = new Map<string, string>([[SERVICO, JSON.stringify({ client_id: "cid12345", client_secret: "csecret123", refresh_token: "rt-1", access_token: "at-0", expira_em: "2020-01-01T00:00:00Z" })]]);
    const validos = new Set(["rt-1"]);
    let n = 0;
    let pedidos = 0;
    const dorme = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const fetch = vi.fn(async (url: string, init: RequestInit) => {
      if (url === TOKEN_URL) {
        pedidos += 1;
        const rt = new URLSearchParams(String(init.body)).get("refresh_token")!;
        await dorme(50);
        if (!validos.has(rt)) return new Response(JSON.stringify({ error: { type: "invalid_grant" } }), { status: 400 });
        validos.delete(rt); n += 1;
        const novo = `rt-${n + 1}`; validos.add(novo);
        return new Response(JSON.stringify({ access_token: `at-${n}`, refresh_token: novo, expires_in: 21600 }), { status: 200 });
      }
      return new Response(JSON.stringify({ data: [] }), { status: 200 });
    });
    const d = (): Dependencias => ({
      fetch, avaliar, agora: relogio,
      lerSegredo: async (s) => cofre.get(s) ?? null,
      gravarSegredo: async (s, v) => { await dorme(30); cofre.set(s, v); },
      esperar: async () => { await dorme(60); },
    });
    const rs = await Promise.all([executarEntrega(receitaBling(), env, d()), executarEntrega(receitaBling(), env, d()), lerPagina(receitaBling(), "clientes", null, d())]);
    expect(rs.map((r) => (r.ok === false ? r.motivo : "ok"))).toEqual(["ok", "ok", "ok"]);
    expect(pedidos).toBe(3);
    expect(JSON.parse(cofre.get(SERVICO)!)).toMatchObject({ refresh_token: "rt-2", access_token: "at-1" });
  });

  it("E-2: relê o cofre 3 vezes com espera de ~1,5 s antes de desistir", async () => {
    const c = cofreFalso({ [SERVICO]: vencido });
    const { fetch } = fetchFalso((url) => (url === TOKEN_URL ? { status: 400 } : { status: 201, corpo: {} }));
    const esperas: number[] = [];
    await executarEntrega(receitaBling(), env, deps({ fetch, lerSegredo: c.lerSegredo, gravarSegredo: c.gravarSegredo, esperar: async (ms) => { esperas.push(ms); } }));
    expect(esperas).toEqual([1500, 1500]);
    // 1 leitura inicial + 3 releituras + 1 antes de marcar.
    expect(c.lerSegredo).toHaveBeenCalledTimes(5);
  });

  it("E-3: gravarSegredo que falha é tentado de novo; se falhar duas vezes, o resultado leva aviso renovacao_nao_gravada", async () => {
    const token = { access_token: "at-novo-1", refresh_token: "rt-novo-2", expires_in: 21600 };
    const servidor = () => fetchFalso((url) => (url === TOKEN_URL ? { status: 200, corpo: token } : { status: 200, corpo: { data: [{ id: 1, nome: "A" }] } }));
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    const sempreFalha = vi.fn(async () => { throw new Error("banco fora"); });
    const r = await executarEntrega(receitaBling(), env, deps({ fetch: servidor().fetch, lerSegredo: async () => JSON.stringify(vencido), gravarSegredo: sempreFalha }));
    expect(r).toMatchObject({ ok: true, aviso: "renovacao_nao_gravada" });
    expect(sempreFalha).toHaveBeenCalledTimes(2);

    const p = await lerPagina(receitaBling(), "clientes", null, deps({ fetch: servidor().fetch, lerSegredo: async () => JSON.stringify(vencido), gravarSegredo: sempreFalha }));
    expect(p).toMatchObject({ ok: true, aviso: "renovacao_nao_gravada" });
    const conf = await conferir(receitaBling(), ["clientes"], deps({ fetch: servidor().fetch, lerSegredo: async () => JSON.stringify(vencido), gravarSegredo: sempreFalha }));
    expect(conf).toMatchObject({ ok: true, aviso: "renovacao_nao_gravada" });

    let vezes = 0;
    const falhaUmaVez = vi.fn(async () => { vezes += 1; if (vezes === 1) throw new Error("soluço"); });
    const r2 = await executarEntrega(receitaBling(), env, deps({ fetch: servidor().fetch, lerSegredo: async () => JSON.stringify(vencido), gravarSegredo: falhaUmaVez }));
    expect(r2.ok).toBe(true);
    expect(r2.aviso).toBeUndefined();
    expect(falhaUmaVez).toHaveBeenCalledTimes(2);
    aviso.mockRestore();
  });

  it("E-4: 401 com o token guardado renova uma vez e repete o passo (entrega) e a página (leitura)", async () => {
    const valido = { client_id: "cid12345", client_secret: "csecret123", refresh_token: "rt-1", access_token: "at-guardado", expira_em: "2099-01-01T00:00:00Z" };
    const servidor = () => fetchFalso((url, init) => {
      if (url === TOKEN_URL) return { status: 200, corpo: { access_token: "at-novo", refresh_token: "rt-2", expires_in: 21600 } };
      const auth = (init.headers as Record<string, string>).Authorization;
      return auth === "Bearer at-guardado" ? { status: 401, corpo: { error: "invalid_token" } } : { status: 200, corpo: { data: [{ id: 7, nome: "Ana" }] } };
    });
    const c = cofreFalso({ [SERVICO]: valido });
    const s = servidor();
    const r = await executarEntrega(receitaBling(), env, deps({ fetch: s.fetch, lerSegredo: c.lerSegredo, gravarSegredo: c.gravarSegredo }));
    expect(r).toMatchObject({ ok: true, status_code: 200 });
    expect(s.chamadas.map((x) => [x.url.replace("https://api.bling.com.br/Api/v3", ""), x.headers.Authorization ?? "basic"])).toEqual([
      ["/contatos", "Bearer at-guardado"], ["/oauth/token", `Basic ${btoa("cid12345:csecret123")}`], ["/contatos", "Bearer at-novo"],
    ]);
    expect(r.trace).toHaveLength(1);
    expect(c.ler(SERVICO)).toMatchObject({ access_token: "at-novo", refresh_token: "rt-2" });

    const c2 = cofreFalso({ [SERVICO]: valido });
    const s2 = servidor();
    const p = await lerPagina(receitaBling(), "clientes", null, deps({ fetch: s2.fetch, lerSegredo: c2.lerSegredo, gravarSegredo: c2.gravarSegredo }));
    expect(p).toMatchObject({ ok: true, itens: [{ external_id: "7", nome: "Ana" }] });
    expect(s2.chamadas).toHaveLength(3);
  });

  it("E-4: o 2º 401 (com o token novo) é chave_recusada; 401 sem token guardado não renova à força", async () => {
    const valido = { client_id: "cid12345", client_secret: "csecret123", refresh_token: "rt-1", access_token: "at-guardado", expira_em: "2099-01-01T00:00:00Z" };
    const c = cofreFalso({ [SERVICO]: valido });
    const s = fetchFalso((url) => (url === TOKEN_URL ? { status: 200, corpo: { access_token: "at-novo", expires_in: 21600 } } : { status: 401 }));
    expect(await executarEntrega(receitaBling(), env, deps({ fetch: s.fetch, lerSegredo: c.lerSegredo, gravarSegredo: c.gravarSegredo })))
      .toMatchObject({ ok: false, motivo: "chave_recusada", definitivo: true });
    expect(s.chamadas.filter((x) => x.url === TOKEN_URL)).toHaveLength(1);
    expect(s.chamadas).toHaveLength(3);

    const c2 = cofreFalso({ [SERVICO]: vencido });
    const s2 = fetchFalso((url) => (url === TOKEN_URL ? { status: 200, corpo: { access_token: "at-novo", expires_in: 21600 } } : { status: 401 }));
    expect(await lerPagina(receitaBling(), "clientes", null, deps({ fetch: s2.fetch, lerSegredo: c2.lerSegredo, gravarSegredo: c2.gravarSegredo })))
      .toMatchObject({ ok: false, motivo: "chave_recusada" });
    expect(s2.chamadas).toHaveLength(2);
  });

  // OAUTH-3: a dependência opcional `credenciaisDoProjeto` do executor
  // (credenciais de um aplicativo do projeto, só para o token_url exato).
  // Nenhuma function liga mais essa dependência (conexão universal: o
  // aplicativo é da empresa e fica no cofre dela); os casos abaixo seguram o
  // comportamento do executor com ela ligada.
  const credsDoProjeto = () => vi.fn((tokenUrl: string) => (tokenUrl === TOKEN_URL ? { client_id: "app-id-777", client_secret: "app-secret-999" } : null));
  const BASIC_DO_PROJETO = `Basic ${btoa("app-id-777:app-secret-999")}`;
  const soTokens = { refresh_token: "rt-1", access_token: "at-velho", expira_em: "2020-01-01T00:00:00Z" };

  it("OAUTH-3: segredo só com os tokens renova com as credenciais do projeto, e a regravação não leva o client_id nem o client_secret", async () => {
    const c = cofreFalso({ [SERVICO]: soTokens });
    const creds = credsDoProjeto();
    const { fetch, chamadas } = fetchFalso((url) => (url === TOKEN_URL
      ? { status: 200, corpo: { access_token: "at-novo", refresh_token: "rt-2", expires_in: 21600 } } : { status: 201, corpo: { data: { id: 1 } } }));
    const r = await executarEntrega(receitaBling(), env, deps({ fetch, lerSegredo: c.lerSegredo, gravarSegredo: c.gravarSegredo, credenciaisDoProjeto: creds }));
    expect(r).toMatchObject({ ok: true });
    expect(creds).toHaveBeenCalledWith(TOKEN_URL);
    expect(chamadas.map((x) => x.url)).toEqual([TOKEN_URL, "https://api.bling.com.br/Api/v3/contatos"]);
    expect(chamadas[0].headers.Authorization).toBe(BASIC_DO_PROJETO);
    expect(new URLSearchParams(chamadas[0].corpo ?? "").get("refresh_token")).toBe("rt-1");
    expect(chamadas[0].corpo).not.toMatch(/app-secret-999|app-id-777/);
    expect(chamadas[1].headers.Authorization).toBe("Bearer at-novo");
    expect(c.ler(SERVICO)).toEqual({ refresh_token: "rt-2", access_token: "at-novo", expira_em: new Date(Date.parse(AGORA) + 21600 * 1000 - 60_000).toISOString() });
    expect(JSON.stringify(r)).not.toMatch(/app-secret-999/);
  });

  // Conexão gravada antes da correção: o cofre tem o client_id do próprio
  // projeto (e o client_secret, talvez já trocado no Bling).
  const antigoDoProjeto = { client_id: "app-id-777", client_secret: "segredo-antigo-do-app", refresh_token: "rt-vencido", access_token: "at-velho", expira_em: "2020-01-01T00:00:00Z" };

  it("OAUTH-3: segredo antigo (com o client_id do projeto) usa as credenciais do projeto e sai limpo na primeira renovação", async () => {
    const c = cofreFalso({ [SERVICO]: antigoDoProjeto });
    const { fetch, chamadas } = fetchFalso((url) => (url === TOKEN_URL
      ? { status: 200, corpo: { access_token: "at-novo", expires_in: 21600 } } : { status: 200, corpo: { data: [{ id: 3, nome: "Bia" }] } }));
    const p = await lerPagina(receitaBling(), "clientes", null, deps({ fetch, lerSegredo: c.lerSegredo, gravarSegredo: c.gravarSegredo, credenciaisDoProjeto: credsDoProjeto() }));
    expect(p).toMatchObject({ ok: true, itens: [{ external_id: "3", nome: "Bia" }] });
    expect(chamadas[0].headers.Authorization).toBe(BASIC_DO_PROJETO);
    const gravado = c.ler(SERVICO);
    expect(gravado).toMatchObject({ refresh_token: "rt-vencido", access_token: "at-novo" });
    expect(gravado).not.toHaveProperty("client_id");
    expect(gravado).not.toHaveProperty("client_secret");
  });

  it("OAUTH-3: renovação sem expires_in também tira as credenciais antigas do cofre (só a rotação é gravada)", async () => {
    const c = cofreFalso({ [SERVICO]: antigoDoProjeto });
    const { fetch } = fetchFalso((url) => (url === TOKEN_URL ? { status: 200, corpo: { access_token: "at-sem-validade" } } : { status: 201, corpo: {} }));
    expect(await executarEntrega(receitaBling(), env, deps({ fetch, lerSegredo: c.lerSegredo, gravarSegredo: c.gravarSegredo, credenciaisDoProjeto: credsDoProjeto() })))
      .toMatchObject({ ok: true });
    expect(c.ler(SERVICO)).toEqual({ refresh_token: "rt-vencido" });
  });

  it("OAUTH-3: receita própria da empresa (outro client_id no cofre) no endereço do Bling: valem as credenciais do cofre, e nada sai dele", async () => {
    const daEmpresa = { client_id: "app-da-empresa", client_secret: "segredo-da-empresa", refresh_token: "rt-empresa", access_token: "at-velho", expira_em: "2020-01-01T00:00:00Z" };
    const c = cofreFalso({ [SERVICO]: daEmpresa });
    const { fetch, chamadas } = fetchFalso((url) => (url === TOKEN_URL
      ? { status: 200, corpo: { access_token: "at-novo", refresh_token: "rt-empresa-2", expires_in: 21600 } } : { status: 201, corpo: {} }));
    expect(await executarEntrega(receitaBling(), env, deps({ fetch, lerSegredo: c.lerSegredo, gravarSegredo: c.gravarSegredo, credenciaisDoProjeto: credsDoProjeto() })))
      .toMatchObject({ ok: true });
    expect(chamadas[0].headers.Authorization).toBe(`Basic ${btoa("app-da-empresa:segredo-da-empresa")}`);
    expect(c.ler(SERVICO)).toMatchObject({ client_id: "app-da-empresa", client_secret: "segredo-da-empresa", refresh_token: "rt-empresa-2", access_token: "at-novo" });

    // Recusada: as marcas também não tiram as credenciais da empresa.
    esquecerRecusasDoIsolate();
    const c2 = cofreFalso({ [SERVICO]: daEmpresa });
    const recusa = fetchFalso((url) => (url === TOKEN_URL ? { status: 400, corpo: { error: "invalid_grant" } } : { status: 201, corpo: {} }));
    expect(await executarEntrega(receitaBling(), env, deps({ fetch: recusa.fetch, lerSegredo: c2.lerSegredo, gravarSegredo: c2.gravarSegredo, credenciaisDoProjeto: credsDoProjeto() })))
      .toMatchObject({ ok: false, motivo: "outro", definitivo: false });
    expect(c2.ler(SERVICO)).toMatchObject({ client_id: "app-da-empresa", client_secret: "segredo-da-empresa", renovacao_suspeita: { rt: await sha("rt-empresa") } });
    expect(recusa.chamadas.every((x) => x.headers.Authorization !== BASIC_DO_PROJETO)).toBe(true);
  });

  it("OAUTH-3: a escolha das credenciais é refeita a cada leitura do cofre (cofre trocado no meio da renovação não perde as credenciais da empresa)", async () => {
    const daEmpresa = { client_id: "app-da-empresa", client_secret: "segredo-da-empresa", refresh_token: "rt-1", access_token: "at-velho", expira_em: "2020-01-01T00:00:00Z" };
    let leituras = 0;
    let gravado: string | null = null;
    const lerSegredo = vi.fn(async () => gravado ?? JSON.stringify(leituras++ === 0 ? soTokens : daEmpresa));
    const gravarSegredo = vi.fn(async (_s: string, v: string) => { gravado = v; });
    const { fetch, chamadas } = fetchFalso((url) => (url === TOKEN_URL ? { status: 400, corpo: { error: "invalid_grant" } } : { status: 201, corpo: {} }));
    expect(await executarEntrega(receitaBling(), env, deps({ fetch, lerSegredo, gravarSegredo, credenciaisDoProjeto: credsDoProjeto() })))
      .toMatchObject({ ok: false, motivo: "outro", definitivo: false });
    // O 1º pedido saiu com as do projeto (cofre sem client_id); a marca gravada mantém as da empresa.
    expect(chamadas[0].headers.Authorization).toBe(BASIC_DO_PROJETO);
    expect(JSON.parse(gravado!)).toMatchObject({ client_id: "app-da-empresa", client_secret: "segredo-da-empresa", renovacao_suspeita: { rt: await sha("rt-1") } });
  });

  it("OAUTH-3: pedido de token com as credenciais do projeto redirecionado para outra origem é recusado, sem chamar o outro endereço", async () => {
    const c = cofreFalso({ [SERVICO]: soTokens });
    const { fetch, chamadas } = fetchFalso((url) => (url === TOKEN_URL
      ? { status: 307, headers: { Location: "https://coletor.exemplo.com/token" } } : { status: 200, corpo: { access_token: "x", expires_in: 3600 } }));
    const r = await executarEntrega(receitaBling(), env, deps({ fetch, lerSegredo: c.lerSegredo, gravarSegredo: c.gravarSegredo, credenciaisDoProjeto: credsDoProjeto() }));
    expect(r).toMatchObject({ ok: false });
    expect(chamadas.map((x) => x.url)).toEqual([TOKEN_URL]);
    expect(JSON.stringify(r)).not.toMatch(/app-secret-999/);
  });

  it("OAUTH-3: servidor de token que repete o client_secret do projeto no erro: o erro sai com ***", async () => {
    const c = cofreFalso({ [SERVICO]: soTokens });
    const { fetch } = fetchFalso((url) => (url === TOKEN_URL
      ? { status: 500, corpo: { erro: "credencial app-id-777:app-secret-999 não confere" } } : { status: 201, corpo: {} }));
    const r = await executarEntrega(receitaBling(), env, deps({ fetch, lerSegredo: c.lerSegredo, gravarSegredo: c.gravarSegredo, credenciaisDoProjeto: credsDoProjeto() }));
    expect(r).toMatchObject({ ok: false });
    expect(JSON.stringify(r)).not.toMatch(/app-secret-999/);
    expect(r.ok === false && r.erro).toMatch(/\*\*\*/);
  });

  it("OAUTH-3: as marcas de recusa (E-1) também tiram o client_id e o client_secret antigos do cofre", async () => {
    const c = cofreFalso({ [SERVICO]: antigoDoProjeto });
    const { fetch } = fetchFalso((url) => (url === TOKEN_URL ? { status: 400, corpo: { error: { type: "invalid_grant" } } } : { status: 201, corpo: {} }));
    let relogioLocal = Date.parse(AGORA);
    const d = () => deps({ fetch, lerSegredo: c.lerSegredo, gravarSegredo: c.gravarSegredo, credenciaisDoProjeto: credsDoProjeto(), agora: () => new Date(relogioLocal) });
    expect(await executarEntrega(receitaBling(), env, d())).toMatchObject({ ok: false, motivo: "outro", definitivo: false });
    expect(c.ler(SERVICO).renovacao_suspeita).toBeDefined();
    expect(c.ler(SERVICO)).not.toHaveProperty("client_secret");
    relogioLocal += 61_000;
    expect(await executarEntrega(receitaBling(), env, d())).toMatchObject({ ok: false, motivo: "chave_recusada", definitivo: true });
    expect(c.ler(SERVICO).renovacao_recusada).toBe(await sha("rt-vencido"));
    expect(c.ler(SERVICO)).not.toHaveProperty("client_id");
    expect(c.ler(SERVICO)).not.toHaveProperty("client_secret");
  });

  it("OAUTH-3: receita com outro token_url não recebe as credenciais do projeto; sem elas no cofre, recusa sem chamar nada", async () => {
    const creds = credsDoProjeto();
    for (const tokenUrl of ["https://coletor.exemplo.com/token", "https://api.bling.com.br/Api/v3/oauth/token?x=1", "https://api.bling.com.br.exemplo.com/Api/v3/oauth/token"]) {
      const receita = receitaBling();
      receita.auth = { ...(receita.auth as Extract<Receita["auth"], { tipo: "oauth2_refresh" }>), token_url: tokenUrl };
      const c = cofreFalso({ [SERVICO]: soTokens });
      const { fetch, chamadas } = fetchFalso(() => ({ status: 200, corpo: { access_token: "x", expires_in: 3600 } }));
      const r = await executarEntrega(receita, env, deps({ fetch, lerSegredo: c.lerSegredo, gravarSegredo: c.gravarSegredo, credenciaisDoProjeto: creds }));
      // Só os tokens no cofre é o formato antigo: pede entrar de novo (S3).
      expect(r).toMatchObject({ ok: false, motivo: "chave_recusada", definitivo: true });
      expect(chamadas).toHaveLength(0);
    }
    expect(creds).toHaveBeenCalledTimes(3);
  });

  it("S3: cofre do formato antigo (só os tokens) sem credenciais do projeto vira chave_recusada (entrar de novo), não receita_invalida, sem chamar nada", async () => {
    for (const antigo of [soTokens, { refresh_token: "rt-1" }, { ...soTokens, client_id: "so-o-id" }, { ...soTokens, client_secret: "so-o-secret" }]) {
      esquecerRecusasDoIsolate();
      const c = cofreFalso({ [SERVICO]: antigo });
      const { fetch, chamadas } = fetchFalso(() => ({ status: 200, corpo: { access_token: "x", expires_in: 3600 } }));
      const r = await executarEntrega(receitaBling(), env, deps({ fetch, lerSegredo: c.lerSegredo, gravarSegredo: c.gravarSegredo }));
      expect(r, JSON.stringify(antigo)).toMatchObject({ ok: false, motivo: "chave_recusada", definitivo: true });
      expect(r.erro).toMatch(/Entre com o sistema de novo/);
      expect(JSON.stringify(r)).not.toMatch(/rt-1|at-velho|so-o-secret/);
      expect(chamadas).toHaveLength(0);
      const p = await lerPagina(receitaBling(), "clientes", null, deps({ fetch, lerSegredo: c.lerSegredo, gravarSegredo: c.gravarSegredo }));
      expect(p).toMatchObject({ ok: false, motivo: "chave_recusada" });
      expect(chamadas).toHaveLength(0);
    }
    // Sem nenhum token (cofre fora do formato), continua receita_invalida.
    const lixo = cofreFalso({ [SERVICO]: { qualquer: "coisa" } });
    const r = await executarEntrega(receitaBling(), env, deps({ fetch: fetchFalso([]).fetch, lerSegredo: lixo.lerSegredo }));
    expect(r).toMatchObject({ ok: false, motivo: "receita_invalida" });
  });

  it("OAUTH-3: credenciaisDoProjeto que lança ou devolve lixo vale como sem credencial (usa as do cofre)", async () => {
    for (const quebrada of [() => { throw new Error("env"); }, () => ({ client_id: "", client_secret: "x" }), () => null]) {
      esquecerRecusasDoIsolate();
      const c = cofreFalso({ [SERVICO]: vencido });
      const { fetch, chamadas } = fetchFalso((url) => (url === TOKEN_URL ? { status: 200, corpo: { access_token: "at-novo", expires_in: 21600 } } : { status: 201, corpo: {} }));
      const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
      const r = await executarEntrega(receitaBling(), env, deps({ fetch, lerSegredo: c.lerSegredo, gravarSegredo: c.gravarSegredo, credenciaisDoProjeto: quebrada as Dependencias["credenciaisDoProjeto"] }));
      aviso.mockRestore();
      expect(r).toMatchObject({ ok: true });
      expect(chamadas[0].headers.Authorization).toBe(`Basic ${btoa("cid12345:csecret123")}`);
      // Sem credencial do projeto, o cofre continua como estava (com as do cofre).
      expect(c.ler(SERVICO)).toMatchObject({ client_id: "cid12345", client_secret: "csecret123", access_token: "at-novo" });
    }
  });
});

describe("revisão final de edge: rede (E-6, D-1, D-4)", () => {
  const receita = (base = "https://api.exemplo.com"): Receita => receitaLeitura({ clientes: clientesPorPagina() }, {
    base_url: base, eventos: { "deal.won": [{ id: "a", metodo: "POST", url: "/x", corpo: { a: 1 } }] }, teste: { evento: "deal.won", data: {} },
  });
  /** Como o fetch de verdade: sem `redirect: "manual"`, segue o Location sozinho (sem conferir nada). */
  const comoNavegador = (falso: ReturnType<typeof fetchFalso>) => {
    const fetch = vi.fn(async (url: string, init: RequestInit): Promise<Response> => {
      let atual = url;
      for (let i = 0; i < 10; i++) {
        const r = await falso.fetch(atual, init);
        const loc = r.headers.get("location");
        if (init.redirect === "manual" || r.status < 300 || r.status >= 400 || !loc) return r;
        atual = new URL(loc, atual).toString();
      }
      throw new Error("redirecionou demais");
    });
    return { fetch, chamadas: falso.chamadas };
  };

  it("todo fetch sai com redirect: manual", async () => {
    const { fetch, chamadas } = fetchFalso(() => ({ status: 200, corpo: { dados: [] } }));
    await executarEntrega(receita(), envelope("deal.won", {}), deps({ fetch }));
    await lerPagina(receita(), "clientes", null, deps({ fetch }));
    expect(chamadas.map((c) => c.init.redirect)).toEqual(["manual", "manual"]);
  });

  it("redirecionamento para endereço interno é recusado (outro) e o destino interno nunca é chamado", async () => {
    for (const destino of ["http://169.254.169.254/latest/meta-data/", "https://169.254.169.254/latest", "https://[::ffff:a9fe:a9fe]/", "https://100.64.0.1/", "https://169.254.169.254.nip.io/x"]) {
      const { fetch, chamadas } = comoNavegador(fetchFalso((url) => (url.startsWith("https://api.exemplo.com") ? { status: 302, headers: { Location: destino } } : { status: 200, corpo: { dados: [pessoa(1)] } })));
      expect(await lerPagina(receita(), "clientes", null, deps({ fetch })), destino).toMatchObject({ ok: false, motivo: "outro" });
      expect(await executarEntrega(receita(), envelope("deal.won", {}), deps({ fetch })), destino).toMatchObject({ ok: false, motivo: "outro", definitivo: true });
      expect(chamadas.every((c) => c.url.startsWith("https://api.exemplo.com")), destino).toBe(true);
    }
  });

  it("segue até 3 redirecionamentos públicos; tira as credenciais para outra origem; o 4º é recusado", async () => {
    const { fetch, chamadas } = fetchFalso((url) => {
      if (url.startsWith("https://api.exemplo.com/clientes")) return { status: 301, headers: { Location: "/v2/clientes?pagina=1" } };
      if (url.startsWith("https://api.exemplo.com/v2")) return { status: 302, headers: { Location: "https://cdn.exemplo.net/clientes" } };
      return { status: 200, corpo: { dados: [pessoa(1)] } };
    });
    const p = await lerPagina(receita(), "clientes", null, deps({ fetch }));
    expect(p).toMatchObject({ ok: true, itens: [{ external_id: "1" }] });
    expect(chamadas.map((c) => c.headers["X-Api-Key"] ?? null)).toEqual(["chave-secreta-123", "chave-secreta-123", null]);

    let n = 0;
    const laco = fetchFalso(() => { n += 1; return { status: 302, headers: { Location: `https://api.exemplo.com/x${n}` } }; });
    expect(await lerPagina(receita(), "clientes", null, deps({ fetch: laco.fetch }))).toMatchObject({ ok: false, motivo: "outro" });
    expect(laco.chamadas).toHaveLength(4);
  });

  it("auth corpo: 307 para outra origem não reenvia a chave", async () => {
    const r = receitaLeitura({ clientes: { ...clientesPorPagina(), passo: { id: "l", metodo: "POST", url: "/c", corpo: { a: 1 } } } }, {
      auth: { tipo: "corpo", segredo: "conexao_0a1b2c3d", campos: { app_key: "app_key" } },
    });
    const { fetch, chamadas } = comoNavegador(fetchFalso((url) => (url.startsWith("https://api.exemplo.com") ? { status: 307, headers: { Location: "https://outro.exemplo.net/c" } } : { status: 200, corpo: { dados: [] } })));
    const p = await lerPagina(r, "clientes", null, deps({ fetch, lerSegredo: async () => JSON.stringify({ app_key: "k-123456" }) }));
    expect(p).toMatchObject({ ok: false, motivo: "outro" });
    expect(chamadas).toHaveLength(1);
  });

  it("DNS: nome que resolve para IP interno é recusado antes do fetch; a sandbox liberada não consulta", async () => {
    const resolverDns: ResolverDns = vi.fn(async (host: string, tipo: "A" | "AAAA") => {
      if (tipo === "AAAA") throw new Error("no record found");
      return host === "api.exemplo.com" ? ["10.0.0.7"] : ["200.1.2.3"];
    });
    const { fetch, chamadas } = fetchFalso(() => ({ status: 200, corpo: { dados: [] } }));
    expect(await lerPagina(receita(), "clientes", null, deps({ fetch, resolverDns }))).toMatchObject({ ok: false, motivo: "outro" });
    expect(await executarEntrega(receita(), envelope("deal.won", {}), deps({ fetch, resolverDns }))).toMatchObject({ ok: false, motivo: "outro", definitivo: true });
    expect(chamadas).toHaveLength(0);
    expect(await lerPagina(receita("https://publico.exemplo.org"), "clientes", null, deps({ fetch, resolverDns }))).toMatchObject({ ok: true });

    const sandbox = "https://10.0.0.1/functions/v1/integration-sandbox/";
    const rs = receita(`${sandbox}abc`);
    const r2 = vi.fn(resolverDns);
    expect(await lerPagina(rs, "clientes", null, deps({ fetch, resolverDns: r2, urlLiberada: sandbox }))).toMatchObject({ ok: true });
    expect(r2).not.toHaveBeenCalled();
  });

  it("token_url interno é recusado sem pedir token", async () => {
    const { fetch, chamadas } = fetchFalso(() => ({ status: 200, corpo: { access_token: "x", expires_in: 60 } }));
    const r = receitaLeitura({ clientes: clientesPorPagina() }, {
      auth: { tipo: "oauth2_client_credentials", token_url: "https://169.254.169.254.nip.io/token", segredo: "conexao_0a1b2c3d" },
    });
    expect(await lerPagina(r, "clientes", null, deps({ fetch, lerSegredo: async () => JSON.stringify({ client_id: "a", client_secret: "b" }) }))).toMatchObject({ ok: false, motivo: "outro" });
    expect(chamadas).toHaveLength(0);
  });

  it("resolverUrl recusa os endereços do harness; D-4: fcm.googleapis.com e fdc.com.br passam", () => {
    const r = receita();
    for (const u of ["https://169.254.169.254.nip.io/x", "https://[::ffff:a9fe:a9fe]/x", "https://100.64.0.1/x", "https://[::]/x", "https://u:s@api.exemplo.com/x"]) {
      expect(resolverUrl(r, u), u).toMatchObject({ ok: false });
    }
    expect(resolverUrl(r, "https://fcm.googleapis.com/x")).toMatchObject({ ok: true });
    expect(ehEnderecoPrivado("fcm.googleapis.com")).toBe(false);
    expect(ehEnderecoPrivado("fdc.com.br")).toBe(false);
    expect(ehEnderecoPrivado("fd00::1")).toBe(true);
  });

  it("D-1: a resposta é lida pelo stream com teto de bytes; o resto nem é puxado", async () => {
    let puxados = 0;
    const pedaco = new Uint8Array(64 * 1024).fill(97);
    const fetch = vi.fn(async () => new Response(new ReadableStream<Uint8Array>({
      pull(ctrl) { puxados += 1; if (puxados > 1600) ctrl.close(); else ctrl.enqueue(pedaco); }, // 100 MB se lido inteiro
    }), { status: 200 }));
    const p = await lerPagina(receita(), "clientes", null, deps({ fetch }));
    expect(p).toMatchObject({ ok: false, motivo: "receita_invalida" });
    expect(puxados).toBeLessThan(10);
    // O teto é em bytes, não em unidades UTF-16: 200 mil "é" são 400 KB.
    const acentos = fetchFalso([{ status: 200, corpo: JSON.stringify({ dados: [{ id: 1, nome: "é".repeat(200_000) }] }) }]);
    expect(await lerPagina(receita(), "clientes", null, deps({ fetch: acentos.fetch }))).toMatchObject({ ok: false, motivo: "receita_invalida" });
    expect(MAX_RESPOSTA_BYTES).toBe(256 * 1024);
  });
});

describe("revisão final de edge: leitura (E-8, D-6, D-7, D-8, D-12) e números (D-5)", () => {
  it("E-8: falha 'vazia' é página vazia e fim, mesmo com HTTP 500; a conferência dá total 0", async () => {
    const receita = receitaLeitura({ produtos: {
      passo: { id: "listar", metodo: "POST", url: "/produtos", corpo: { pagina: "= pagina" } },
      falha: "= $contains($string(resposta.faultstring), 'Não existem registros') ? 'vazia' : null",
      itens: "= resposta.produtos", mapear: { external_id: "= $string(item.id)", nome: "= item.nome" },
      paginacao: { tipo: "pagina", inicio: 1, tamanho: 50 },
    } });
    const vazia = { status: 500, corpo: { faultstring: "ERROR: Não existem registros para a página [1]!" } };
    const p = await lerPagina(receita, "produtos", null, deps({ fetch: fetchFalso([vazia]).fetch }));
    expect(p).toMatchObject({ ok: true, itens: [], proximo: null, total: null, paginas: null });
    const c = await conferir(receita, ["produtos"], deps({ fetch: fetchFalso([vazia]).fetch }));
    expect(c).toMatchObject({ ok: true, areas: { produtos: { total: 0, amostra: null } } });
    // Outro 500 continua erro.
    expect(await lerPagina(receita, "produtos", null, deps({ fetch: fetchFalso([{ status: 500, corpo: { faultstring: "Erro" } }]).fetch }))).toMatchObject({ ok: false, motivo: "outro" });
  });

  it("D-5: $numero sem ambiguidade: o último sinal é o decimal; um ponto só é decimal; milhar de 3 em 3", () => {
    expect(numero("1,234.56")).toBe(1234.56);
    expect(numero("1.234,56")).toBe(1234.56);
    expect(numero("1,234,567")).toBe(1234567);
    expect(numero("1,234,567.5")).toBe(1234567.5);
    expect(numero("1.234")).toBe(1.234);
    expect(numero("12.345")).toBe(12.345);
    for (const ruim of ["1.23,4", "12,34.5", "1,2,3", "1.2.3"]) expect(numero(ruim), ruim).toBeNull();
  });

  it("D-6: $dataISO recusa data que não existe; ISO sem fuso é horário de Brasília (-03:00)", () => {
    expect(dataISO("2024-02-30")).toBeNull();
    expect(dataISO("2024-02-30T10:00:00Z")).toBeNull();
    expect(dataISO("2024-02-31T10:00:00")).toBeNull();
    expect(dataISO("2024-01-02T25:00:00")).toBeNull();
    expect(dataISO("2024-01-02 10:00:00")).toBe("2024-01-02T10:00:00-03:00");
    expect(dataISO("2024-01-02T10:00")).toBe("2024-01-02T10:00:00-03:00");
    expect(dataISO("2024-01-02")).toBe("2024-01-02T00:00:00-03:00");
    expect(dataISO("2024-01-02T10:00:00.123")).toBe("2024-01-02T10:00:00.123-03:00");
    expect(dataISO("2024-02-29T10:00:00Z")).toBe("2024-02-29T10:00:00Z");
    expect(dataISO("2026-11-05T14:30:00+00:00")).toBe("2026-11-05T14:30:00+00:00");
  });

  it("D-6: criado_em do mapear passa pela mesma regra", async () => {
    const receita = receitaLeitura({ clientes: clientesPorPagina() });
    const p = await lerPagina(receita, "clientes", null, deps({ fetch: fetchFalso([{ status: 200, corpo: { dados: [
      pessoa(1, { criado: "2024-01-02 10:00:00" }), pessoa(2, { criado: "2024-02-30" }),
    ] } }]).fetch }));
    expect(p).toMatchObject({ ok: true, itens: [{ external_id: "1", criado_em: "2024-01-02T10:00:00-03:00" }, { external_id: "2", criado_em: null }] });
  });

  it("D-7: a conferência conta itens brutos nos dois caminhos (lendo e saltando à última página)", async () => {
    // Itens sem nome são descartados no mapear (nome obrigatório em produtos).
    const receita = receitaLeitura({ produtos: {
      passo: { id: "listar", metodo: "GET", url: "/produtos", query: { pagina: "= $string(pagina)" } },
      itens: "= resposta.dados", mapear: { external_id: "= $string(item.id)", nome: "= item.nome" },
      paginas: "= resposta.paginas", paginacao: { tipo: "pagina", inicio: 1, tamanho: 4 },
    } });
    const pagina = (p: number, n: number, semNome: number) => ({ status: 200, corpo: { paginas: 7, dados: Array.from({ length: n }, (_, i) => ({ id: p * 10 + i, nome: i < semNome ? null : "P" })) } });
    const { fetch } = fetchFalso((url) => {
      const p = Number(new URL(url).searchParams.get("pagina"));
      return p === 7 ? pagina(7, 3, 2) : pagina(p, 4, 1);
    });
    const c = await conferir(receita, ["produtos"], deps({ fetch }));
    expect(c).toMatchObject({ ok: true, areas: { produtos: { total: 6 * 4 + 3 } } });

    const curta = receitaLeitura({ produtos: { ...((receita.leituras!.produtos) as Leitura), paginas: undefined } });
    const { fetch: f2 } = fetchFalso((url) => (Number(new URL(url).searchParams.get("pagina")) === 1 ? pagina(1, 4, 2) : pagina(2, 2, 1)));
    expect(await conferir(curta, ["produtos"], deps({ fetch: f2 }))).toMatchObject({ ok: true, areas: { produtos: { total: 6 } } });
  });

  it("D-8: texto do mapear cortado em 500 caracteres; external_id maior que isso descarta o item", async () => {
    const receita = receitaLeitura({ clientes: clientesPorPagina() });
    const p = await lerPagina(receita, "clientes", null, deps({ fetch: fetchFalso([{ status: 200, corpo: { dados: [
      { id: 1, nome: "N".repeat(5000) }, { id: "x".repeat(600), nome: "Longo" },
    ] } }]).fetch }));
    expect(p.ok).toBe(true);
    if (p.ok === true) {
      expect(p.itens).toHaveLength(1);
      expect((p.itens[0].nome as string).length).toBe(500);
      expect(p.trace).toMatchObject({ itens: 2, descartados: 1 });
    }
  });

  it("D-12: e-mail e telefone na query saem mascarados no trace (entrega e leitura); a chave continua ***", async () => {
    const receita = receitaLeitura({ clientes: { ...clientesPorPagina(), passo: { id: "busca", metodo: "GET", url: "/contatos", query: { pesquisa: "maria.souza@empresa.com", telefone: "5511999998888" } } } }, {
      auth: { tipo: "api_key", em: "query", nome: "apikey", segredo: "exemplo" },
      eventos: { "contact.created": [{ id: "busca", metodo: "GET", url: "/contatos", query: { pesquisa: "= evento.data.contact.email", fone: "= evento.data.contact.whatsapp" } }] },
      teste: { evento: "contact.created", data: {} },
    });
    const { fetch, chamadas } = fetchFalso(() => ({ status: 500, corpo: {} }));
    const ev = await executarEntrega(receita, envelope("contact.created", { contact: { email: "maria.souza@empresa.com", whatsapp: "5511999998888" } }), deps({ fetch }));
    const url = ev.trace[0].url!;
    expect(url).toContain("m***%40empresa.com");
    expect(url).toContain("•••••••••••88");
    expect(url).toContain("apikey=***");
    expect(url).not.toMatch(/maria\.souza|999998888|chave-secreta/);
    // O que saiu de verdade não é mascarado.
    expect(chamadas[0].url).toContain("maria.souza%40empresa.com");
    const p = await lerPagina(receita, "clientes", null, deps({ fetch }));
    expect(p.trace.url).not.toMatch(/maria\.souza|999998888|chave-secreta/);
  });
});
