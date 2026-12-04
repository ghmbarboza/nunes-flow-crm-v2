// O adaptador do banco da function conexao (_shared/conexao/portas.ts) com o
// supabase-js de verdade e um fetch falso: confere método, URL, headers e corpo
// de cada chamada ao PostgREST. Nada sai da máquina.
import { describe, it, expect } from "vitest";
import { createClient } from "@supabase/supabase-js";
import {
  CLIENTE_DA_SINCRONIZACAO, HEADER_DA_ORIGEM, TETO_DE_TOKEN, type ClienteBanco, cofreDaOrg, gravadorDaRodada, lerConexaoTravada,
  portaContatos, portaProdutos, reservaDePedidos, reservarPedidoDeTokenNoBanco,
} from "../../supabase/functions/_shared/conexao/portas";
import { sincronizarClientes, sincronizarProdutos } from "../../supabase/functions/_shared/conexao/casar";
import { LIMITE_URL } from "../../supabase/functions/_shared/conexao/filtros";

const BASE = "https://abcdefghijklmnopqrst.supabase.co";
const ORG = "3f2a1b4c-5d6e-4f70-8a9b-0c1d2e3f4a5b";

interface Pedido { metodo: string; url: string; caminho: string; params: URLSearchParams; headers: Headers; corpo: unknown }
type Resposta = { status?: number; corpo?: unknown };

/** supabase-js com fetch falso; `responder` decide cada resposta. */
function clienteFalso(responder: (p: Pedido) => Resposta | undefined, opcoes: Record<string, unknown> = {}) {
  const pedidos: Pedido[] = [];
  const fetchFalso = async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(entrada, init);
    const texto = req.method === "GET" || req.method === "HEAD" ? "" : await req.text();
    const u = new URL(req.url);
    const p: Pedido = {
      metodo: req.method, url: req.url, caminho: u.pathname.replace("/rest/v1/", ""), params: u.searchParams,
      headers: req.headers, corpo: texto ? JSON.parse(texto) : null,
    };
    pedidos.push(p);
    const r = responder(p) ?? {};
    const status = r.status ?? 200;
    return new Response(r.corpo === undefined ? (status === 201 || status === 204 ? null : "[]") : JSON.stringify(r.corpo), {
      status, headers: { "Content-Type": "application/json", "Content-Range": "*/0" },
    });
  };
  const opcoesGlobais = (opcoes.global ?? {}) as Record<string, unknown>;
  const db = createClient(BASE, "chave-de-servico-falsa", {
    ...opcoes,
    global: { ...opcoesGlobais, fetch: fetchFalso as unknown as typeof fetch },
    auth: { persistSession: false, autoRefreshToken: false },
  }) as unknown as ClienteBanco;
  return { db, pedidos };
}

const NOMES_DE_CATALOGO = [
  "CAMISETA MASCULINA MANGA CURTA ALGODÃO PENTEADO GOLA REDONDA - AZUL MARINHO - TAM GG",
  "Calça Jeans Feminina Cintura Alta Skinny Lavagem Média Elastano - Nº 38",
  "Kit 3 Pares de Meias Cano Médio Algodão Orgânico (Sortidas) - Tamanho Único",
  "Óleo de Coco Extravirgem Orgânico Prensado a Frio 500 ml - Natural & Saudável",
  "Café Especial Torrado em Grãos 100% Arábica Sul de Minas 1 kg - Torra Média",
];

describe("C-5: nenhuma URL de busca passa de 6.000 caracteres", () => {
  it("100 nomes longos de catálogo (antes: 11.949), 200 ids UUID (antes: 11.880), e-mails e telefones", async () => {
    const { db, pedidos } = clienteFalso(() => undefined);
    const nomes = Array.from({ length: 300 }, (_, i) => `${NOMES_DE_CATALOGO[i % 5]} ${i} - edição especial`.slice(0, 120));
    await sincronizarProdutos(nomes.map((n, i) => ({ external_id: crypto.randomUUID(), nome: n, preco: i })), "conexao_1a2b3c4d", portaProdutos(db, ORG));
    const clientes = Array.from({ length: 300 }, (_, i) => ({
      external_id: crypto.randomUUID(), nome: `Cliente ${i}`, email: `cliente.nome.sobrenome${i}@empresa-exemplo.com.br`,
      telefone: `11${String(900000000 + i * 7919).slice(0, 9)}`,
    }));
    await sincronizarClientes(clientes, "conexao_1a2b3c4d", portaContatos(db, ORG));
    const buscas = pedidos.filter((p) => p.metodo === "GET");
    expect(buscas.length).toBeGreaterThan(8);
    for (const b of buscas) expect(b.url.length).toBeLessThanOrEqual(LIMITE_URL);
    // Todas as buscas de nome, e-mail e telefone vieram (nada ficou de fora).
    const nomesPedidos = buscas.filter((b) => b.caminho === "products" && b.params.get("or")).flatMap((b) => b.params.get("or")!.split("name.ilike.").length - 1);
    expect(nomesPedidos.reduce((s, n) => s + n, 0)).toBe(300);
  });
});

describe("D-5: in() com aspas e barra", () => {
  it("o id com vírgula e aspas vai escapado (o in() do postgrest-js gerava in.(\"bling:a,\"b\"))", async () => {
    const { db, pedidos } = clienteFalso(() => undefined);
    await portaContatos(db, ORG).porExternalId(['bling:a,"b', "bling:c\\d", "bling:1"]);
    expect(pedidos[0].params.get("custom_fields->>external_id")).toBe('in.("bling:a,\\"b","bling:c\\\\d","bling:1")');
  });
});

describe("busca por nome com teto (o padrão do D-3 traz os nomes parecidos)", () => {
  /** PostgREST falso: `total` linhas casam com o filtro; respeita offset/limit e corta em 1.000. */
  const comLinhas = (total: number) => clienteFalso((p) => {
    if (p.metodo !== "GET" || p.caminho !== "products") return undefined;
    const de = Number(p.params.get("offset") ?? 0);
    const quantas = Math.min(Number(p.params.get("limit") ?? 1000), 1000);
    const n = Math.max(0, Math.min(quantas, total - de));
    return { corpo: Array.from({ length: n }, (_, i) => ({ id: `p${de + i}`, name: `Camiseta ${de + i}`, custom_fields: {} })) };
  });

  it.each([
    [999, 1, 999, true],
    [1000, 2, 1000, true],
    [4321, 5, 4321, true],
    [6000, 5, 5000, false],
  ])("%i linhas casando: %i página(s), %i linhas, completo %s", async (total, paginas, linhas, completo) => {
    const { db, pedidos } = comLinhas(total);
    const r = await portaProdutos(db, ORG).porNome(["Camiseta Preta P"]);
    expect(pedidos).toHaveLength(paginas);
    expect(pedidos.map((p) => p.params.get("offset"))).toEqual(Array.from({ length: paginas }, (_, i) => String(i * 1000)));
    for (const p of pedidos) {
      expect(p.params.get("limit")).toBe("1000");
      expect(p.params.get("order")).toBe("created_at.asc,id.asc");
      expect(p.params.get("or")).toBe('(name.ilike."Camiseta%Preta%P%")');
    }
    expect(r.linhas).toHaveLength(linhas);
    expect(new Set(r.linhas.map((x) => x.id)).size).toBe(linhas);
    expect(r.completo).toBe(completo);
  });

  it("o par que está depois das primeiras 1.000 linhas é achado (antes: o PostgREST cortava em 1.000 e o produto era criado de novo)", async () => {
    const { db, pedidos } = clienteFalso((p) => {
      if (p.metodo === "GET" && p.caminho === "products" && p.params.get("or")) {
        const de = Number(p.params.get("offset") ?? 0);
        const todas = [
          ...Array.from({ length: 1500 }, (_, i) => ({ id: `parecido${i}`, name: `Camiseta Básica Preta P ${i}`, custom_fields: {} })),
          { id: "par", name: "Camiseta Básica Preta P", price: 1000, is_active: true, custom_fields: {} },
        ];
        return { corpo: todas.slice(de, de + Math.min(Number(p.params.get("limit") ?? 1000), 1000)) };
      }
      if (p.metodo === "GET" && p.params.get("select") === "custom_fields") return { corpo: [{ custom_fields: {} }] };
      if (p.metodo === "PATCH") return { corpo: [{ id: p.params.get("id")!.slice(3) }] };
      return undefined;
    });
    const c = await sincronizarProdutos([{ external_id: "7", nome: "Camiseta Básica Preta P", preco: 10 }], "bling", portaProdutos(db, ORG));
    expect(c).toMatchObject({ criados: 0, atualizados: 1 });
    expect(pedidos.filter((p) => p.metodo === "POST")).toHaveLength(0);
    expect(pedidos.find((p) => p.metodo === "PATCH")!.params.get("id")).toBe("eq.par");
  });
});

describe("D-2 e D-3: padrões do ilike", () => {
  it("* vira _ (o PostgREST troca * por %) e os espaços do nome viram %", async () => {
    const { db, pedidos } = clienteFalso(() => undefined);
    await portaContatos(db, ORG).porEmail(["*@*.*"]);
    await portaProdutos(db, ORG).porNome(["Pão  de açúcar"]);
    expect(pedidos[0].params.get("or")).toBe('(email.ilike."_@_._")');
    expect(pedidos[1].params.get("or")).toBe('(name.ilike."Pão%de%açúcar%")');
  });
});

describe("C-1: atualizar é PATCH por linha, nunca upsert", () => {
  it("PATCH com id, org e select=id; produto sem name; custom_fields lido na hora; 0 linhas = sumiu", async () => {
    const { db, pedidos } = clienteFalso((p) => {
      if (p.metodo === "GET" && p.params.get("select") === "custom_fields") {
        // O banco, na hora da gravação, já tem um campo que a página não leu.
        return { corpo: [{ custom_fields: { vip: true } }] };
      }
      if (p.metodo === "PATCH") return { corpo: p.params.get("id") === "eq.sumiu" ? [] : [{ id: "x" }] };
      return undefined;
    });
    const r = await portaProdutos(db, ORG).atualizar([
      { id: "p1", campos: { price: 12.5 } },
      { id: "p2", campos: {}, cf: { external_id: "bling:2" } },
      { id: "sumiu", campos: { price: 1 } },
    ]);
    expect(r).toEqual({ atualizados: 2, sumidos: 1, iguais: 0, falhas: 0 });
    const patches = pedidos.filter((p) => p.metodo === "PATCH");
    expect(patches).toHaveLength(3);
    for (const p of patches) {
      expect(p.caminho).toBe("products");
      expect(p.params.get("org_id")).toBe(`eq.${ORG}`);
      expect(p.params.get("select")).toBe("id");
      expect(p.params.get("on_conflict")).toBeNull();
      expect(p.corpo).not.toHaveProperty("name");
      expect(p.corpo).not.toHaveProperty("id");
    }
    expect(patches.find((p) => p.params.get("id") === "eq.p2")!.corpo).toEqual({ custom_fields: { vip: true, external_id: "bling:2" } });
    expect(pedidos.some((p) => p.metodo === "POST")).toBe(false);
  });

  it("contato: PATCH só no que não foi fundido; erro de dado conta falha sem lançar", async () => {
    const { db, pedidos } = clienteFalso((p) => {
      if (p.metodo === "PATCH") {
        return p.params.get("id") === "eq.c2"
          ? { status: 409, corpo: { code: "23505", message: "Key (org_id, email)=(x, maria@x.com) already exists." } }
          : { corpo: [{ id: "c1" }] };
      }
      return undefined;
    });
    const r = await portaContatos(db, ORG).atualizar([{ id: "c1", campos: { phone: "5511999998888" } }, { id: "c2", campos: { email: "maria@x.com" } }]);
    expect(r).toEqual({ atualizados: 1, sumidos: 0, iguais: 0, falhas: 1 });
    expect(pedidos.every((p) => p.params.get("merged_into_id") === "is.null")).toBe(true);
  });

  it("contato novo vai por insert (sem on_conflict), com status customer e o padrão do banco no que falta", async () => {
    const { db, pedidos } = clienteFalso((p) => (p.metodo === "POST" ? { status: 201 } : undefined));
    await sincronizarClientes([{ external_id: "1", nome: "Ana Lima", email: "ana@x.com" }], "bling", portaContatos(db, ORG));
    const post = pedidos.find((p) => p.metodo === "POST")!;
    expect(post.caminho).toBe("contacts");
    expect(post.params.get("on_conflict")).toBeNull();
    expect(post.headers.get("prefer") ?? "").not.toMatch(/merge-duplicates/);
    expect(post.headers.get("prefer") ?? "").toMatch(/missing=default/);
    expect(post.corpo).toEqual([expect.objectContaining({ org_id: ORG, source: "sincronizacao", status: "customer", first_name: "Ana" })]);
  });
});

describe("B-1 (preparo): a escrita da sincronização leva x-flowcrm-origem", () => {
  it("o client da sincronização manda o header no insert, no PATCH e nas buscas", async () => {
    const { db, pedidos } = clienteFalso((p) => {
      if (p.metodo === "POST") return { status: 201 };
      if (p.metodo === "PATCH") return { corpo: [{ id: "a" }] };
      if (p.metodo === "GET" && p.params.get("or")?.includes("ana@x.com")) {
        return { corpo: [{ id: "a", first_name: "Ana", last_name: null, email: "ana@x.com", phone: null, whatsapp_phone: null, custom_fields: { external_id: "bling:1" } }] };
      }
      return undefined;
    }, CLIENTE_DA_SINCRONIZACAO as unknown as Record<string, unknown>);
    await sincronizarClientes([
      { external_id: "1", nome: "Ana", email: "ana@x.com", telefone: "11999998888" },
      { external_id: "2", nome: "Bia", email: "bia@x.com" },
    ], "bling", portaContatos(db, ORG));
    expect(pedidos.some((p) => p.metodo === "POST")).toBe(true);
    expect(pedidos.some((p) => p.metodo === "PATCH")).toBe(true);
    for (const p of pedidos) expect(p.headers.get(HEADER_DA_ORIGEM)).toBe("sincronizacao");
  });
});

describe("C-2: a cerca da trava", () => {
  const TRAVA = "11111111-2222-4333-8444-555555555555";
  it("toda gravação da rodada filtra por sincronizando_por; 0 linhas = perdeu a trava", async () => {
    let linhas: unknown[] = [{ id: "f1" }];
    const { db, pedidos } = clienteFalso((p) => (p.metodo === "PATCH" ? { corpo: linhas } : undefined));
    const gravar = gravadorDaRodada(db, { id: "f1", org_id: ORG }, TRAVA);
    expect(await gravar({ sync_estado: { area: "clientes", estado: 1 }, sincronizando_ate: "2026-11-09T12:03:00.000Z" })).toBe(true);
    linhas = [];
    expect(await gravar({ sincronizando_ate: "2026-11-09T12:01:00.000Z", sincronizando_por: null })).toBe(false);
    for (const p of pedidos) {
      expect(p.params.get("sincronizando_por")).toBe(`eq.${TRAVA}`);
      expect(p.params.get("id")).toBe("eq.f1");
      expect(p.params.get("org_id")).toBe(`eq.${ORG}`);
    }
    expect(pedidos[1].corpo).toEqual({ sincronizando_ate: "2026-11-09T12:01:00.000Z", sincronizando_por: null });
  });

  it("sincronizar_uma só pega a linha se a trava ainda for a dela", async () => {
    const { db, pedidos } = clienteFalso(() => ({ corpo: [] }));
    expect(await lerConexaoTravada(db, "f1", TRAVA)).toBeNull();
    expect(pedidos[0].params.get("sincronizando_por")).toBe(`eq.${TRAVA}`);
  });
});

describe("D-15 e D-16: cofre e erros", () => {
  it("erro de leitura do cofre lança (não vira 'sem chave'); a mensagem leva só o código", async () => {
    const { db } = clienteFalso((p) => (p.caminho === "rpc/get_org_api_key" ? { status: 500, corpo: { code: "57014", message: "canceling statement" } } : undefined));
    await expect(cofreDaOrg(db, ORG).lerSegredo("conexao_1a2b3c4d")).rejects.toThrow(/código 57014/);
    const { db: semChave } = clienteFalso(() => ({ corpo: null }));
    expect(await cofreDaOrg(semChave, ORG).lerSegredo("conexao_1a2b3c4d")).toBeNull();
  });

  it("erro do banco na busca não leva a mensagem do Postgres (que pode ter e-mail)", async () => {
    const { db } = clienteFalso(() => ({ status: 400, corpo: { code: "XX000", message: "falhou para maria@x.com" } }));
    const erro = await portaContatos(db, ORG).porEmail(["maria@x.com"]).catch((e: Error) => e);
    expect(String(erro)).toMatch(/código XX000/);
    expect(String(erro)).not.toMatch(/maria@x\.com/);
  });
});

describe("E-3: a regravação do token renovado lança e acha o registro que o get_org_api_key lê", () => {
  const SERVICO = "conexao_1a2b3c4d";
  const registros = (linhas: unknown[]) => (p: Pedido): Resposta | undefined =>
    (p.caminho === "api_keys_registry" ? { corpo: linhas } : p.caminho === "rpc/vault_update_secret" ? { status: 204 } : undefined);

  it("mesmo critério do get_org_api_key (ativo ou nulo, updated_at mais recente com nulo por último, um só) e regrava só esse", async () => {
    const { db, pedidos } = clienteFalso(registros([{ vault_secret_id: "s-novo" }]));
    await cofreDaOrg(db, ORG).gravarSegredo(SERVICO, "{\"refresh_token\":\"RT\"}");
    const leitura = pedidos[0];
    expect(leitura.metodo).toBe("GET");
    expect(leitura.params.get("org_id")).toBe(`eq.${ORG}`);
    expect(leitura.params.get("service_name")).toBe(`eq.${SERVICO}`);
    expect(leitura.params.get("or")).toBe("(is_active.is.null,is_active.eq.true)");
    expect(leitura.params.get("order")).toBe("updated_at.desc.nullslast");
    expect(leitura.params.get("limit")).toBe("1");
    const regravacoes = pedidos.filter((p) => p.caminho === "rpc/vault_update_secret").map((p) => p.corpo);
    expect(regravacoes).toEqual([{ secret_id: "s-novo", new_secret: "{\"refresh_token\":\"RT\"}" }]);
  });

  it("sem registro ativo: lança (antes saía calado) e registra sem o valor", async () => {
    const logs: string[] = [];
    const { db, pedidos } = clienteFalso(registros([]));
    await expect(cofreDaOrg(db, ORG, (m) => logs.push(m)).gravarSegredo(SERVICO, "RT-segredo")).rejects.toThrow(/nenhum registro ativo/);
    expect(pedidos.some((p) => p.caminho === "rpc/vault_update_secret")).toBe(false);
    expect(logs.join(" ")).toMatch(/sem registro ativo/);
    expect(logs.join(" ")).not.toMatch(/RT-segredo/);
  });

  it("erro na leitura do registro ou na regravação lança com o código, sem a mensagem do banco", async () => {
    const { db: leituraFalha } = clienteFalso((p) => (p.caminho === "api_keys_registry" ? { status: 500, corpo: { code: "57014", message: "maria@x.com" } } : undefined));
    const e1 = await cofreDaOrg(leituraFalha, ORG).gravarSegredo(SERVICO, "RT-segredo").catch((e: Error) => e);
    expect(String(e1)).toMatch(/código 57014/);
    expect(String(e1)).not.toMatch(/maria@x\.com|RT-segredo/);
    const logs: string[] = [];
    const { db: regravaFalha } = clienteFalso((p) => (p.caminho === "api_keys_registry" ? { corpo: [{ vault_secret_id: "s1" }] }
      : p.caminho === "rpc/vault_update_secret" ? { status: 500, corpo: { code: "XX000", message: "RT-segredo" } } : undefined));
    const e2 = await cofreDaOrg(regravaFalha, ORG, (m) => logs.push(m)).gravarSegredo(SERVICO, "RT-segredo").catch((e: Error) => e);
    expect(String(e2)).toMatch(/código XX000/);
    expect(String(e2) + logs.join(" ")).not.toMatch(/RT-segredo/);
  });
});

describe("E-1: teto de pedidos pela RPC reservar_pedido_de_token", () => {
  it("chama a RPC com a chave, o máximo e a janela; devolve o boolean dela", async () => {
    let resposta = true;
    const { db, pedidos } = clienteFalso((p) => (p.caminho === "rpc/reservar_pedido_de_token" ? { corpo: resposta } : undefined));
    const reservar = reservarPedidoDeTokenNoBanco(db);
    expect(await reservar("api.bling.com.br")).toBe(true);
    resposta = false;
    expect(await reservar("api.bling.com.br")).toBe(false);
    expect(pedidos[0].metodo).toBe("POST");
    expect(pedidos[0].corpo).toEqual({ _chave: "api.bling.com.br", _max: 10, _janela_segundos: 60 });
    expect(TETO_DE_TOKEN).toEqual({ max: 10, janelaSegundos: 60 });
    expect(await reservaDePedidos(db)("finalizar:org", 3, 600)).toBe(false);
    expect(pedidos[2].corpo).toEqual({ _chave: "finalizar:org", _max: 3, _janela_segundos: 600 });
  });

  it("RPC ausente (antes da migration), erro do banco ou resposta estranha: segue aberto e registra só o código", async () => {
    const logs: string[] = [];
    const { db: semRpc } = clienteFalso(() => ({ status: 404, corpo: { code: "PGRST202", message: "Could not find the function" } }));
    expect(await reservarPedidoDeTokenNoBanco(semRpc, (m) => logs.push(m))("api.bling.com.br")).toBe(true);
    expect(logs.at(-1)).toMatch(/código PGRST202.*segue sem teto/);
    const { db: estranho } = clienteFalso(() => ({ corpo: null }));
    expect(await reservaDePedidos(estranho, (m) => logs.push(m))("x", 1, 1)).toBe(true);
    const lanca = { rpc: () => { throw new TypeError("rede"); }, from: () => { throw new Error("não usa"); } } as unknown as ClienteBanco;
    expect(await reservaDePedidos(lanca, (m) => logs.push(m))("x", 1, 1)).toBe(true);
    expect(logs.at(-1)).toMatch(/TypeError/);
  });

  it("chave maior que 200 vai cortada (o limite da coluna); chave vazia nem chama", async () => {
    const { db, pedidos } = clienteFalso(() => ({ corpo: true }));
    await reservaDePedidos(db)("a".repeat(260), 10, 60);
    expect((pedidos[0].corpo as { _chave: string })._chave).toHaveLength(200);
    expect(await reservaDePedidos(db)("", 10, 60)).toBe(true);
    expect(pedidos).toHaveLength(1);
  });
});
