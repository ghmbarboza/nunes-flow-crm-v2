// integration-studio `procurar_manual` (jornada "conectar o sistema da
// empresa"): o núcleo puro de supabase/functions/_shared/manual.ts com fetch
// falso. Nada sai para a rede.
import { describe, it, expect, vi } from "vitest";
import {
  ANTHROPIC_URL, MAX_PAGINA_BYTES, MAX_TEXTO_DA_BUSCA, conferirEndereco, enderecoBloqueado, lerPaginaDoManual, ordenarUrls, pedidoDeBusca, procurarManual, urlsDaBusca,
} from "../../supabase/functions/_shared/manual";
import { limiteComFolga } from "../../supabase/functions/_shared/modelosDeIA";
import { textoDeHtml } from "../../supabase/functions/_shared/studio";

type Falsa = { status?: number; corpo?: string; headers?: Record<string, string> } | Error;

function fetchFalso(rotas: Record<string, Falsa | ((init: RequestInit) => Falsa)>) {
  const chamadas: { url: string; init: RequestInit }[] = [];
  const fetch = vi.fn(async (url: string, init: RequestInit = {}) => {
    chamadas.push({ url, init });
    const rota = rotas[url];
    const r = typeof rota === "function" ? rota(init) : rota ?? { status: 404, corpo: "não achei" };
    if (r instanceof Error) throw r;
    return new Response(r.corpo ?? "", { status: r.status ?? 200, headers: r.headers ?? { "content-type": "text/html; charset=utf-8" } });
  });
  return { fetch: fetch as unknown as typeof globalThis.fetch, chamadas, espia: fetch };
}

const HTML = `<!doctype html><html><head><title>API</title><script>var x = 1;</script><style>body{}</style></head>
<body><nav>Menu Início Preços</nav><h1>API do Gestão Fácil</h1>
<p>Para autenticar, envie o header <code>X-Api-Key</code> com a chave &quot;Token API&quot; gerada em Configura&ccedil;&otilde;es.</p>
<h2>Listar clientes</h2><pre><code>GET /clientes?pagina=1</code></pre>
<ul><li>id: código do cliente</li><li>nome: nome do cliente</li></ul>
<p>${"Texto do manual com exemplos de uso. ".repeat(10)}</p></body></html>`;

describe("endereço", () => {
  it.each([
    "http://docs.exemplo.com.br/api",
    "https://localhost/api",
    "https://10.0.0.5/api",
    "https://127.1/",
    "https://2130706433/",
    "https://0x7f000001/",
    "https://[::1]/",
    "https://[::ffff:127.0.0.1]/",
    "https://169.254.169.254/latest/meta-data",
    "https://100.64.0.1/",
    "https://metadata.google.internal/",
    "https://intranet/",
    "https://user:senha@docs.exemplo.com.br/",
    "https://docs.exemplo.com.br:8443/",
    "ftp://docs.exemplo.com.br/",
    "não é endereço",
  ])("recusa %s", (url) => {
    expect(conferirEndereco(url).ok).toBe(false);
  });

  it("aceita https público", () => {
    expect(conferirEndereco("https://developer.bling.com.br/bling-api").ok).toBe(true);
    expect(conferirEndereco("https://8.8.8.8/").ok).toBe(true);
    expect(enderecoBloqueado("api.tiny.com.br")).toBe(false);
  });
});

describe("E-6: DNS antes de ler (rede.ts)", () => {
  it("nome que aponta para IP interno é recusado sem chamar a rede; público passa", async () => {
    const { fetch, espia } = fetchFalso({ "https://docs.exemplo.com.br/api": { corpo: HTML } });
    const interno = await lerPaginaDoManual("https://docs.exemplo.com.br/api", { fetch, resolverDns: async (_h, tipo) => (tipo === "A" ? ["10.0.0.7"] : []) });
    expect(interno.ok).toBe(false);
    expect(espia).not.toHaveBeenCalled();
    const publico = await lerPaginaDoManual("https://docs.exemplo.com.br/api", { fetch, resolverDns: async (_h, tipo) => (tipo === "A" ? ["8.8.8.8"] : []) });
    expect(publico.ok).toBe(true);
  });

  it("redirecionamento para um nome que resolve para dentro é recusado", async () => {
    const { fetch, chamadas } = fetchFalso({ "https://docs.exemplo.com.br/api": { status: 302, headers: { location: "https://interno.exemplo.com.br/x" } } });
    const r = await lerPaginaDoManual("https://docs.exemplo.com.br/api", {
      fetch, resolverDns: async (h, tipo) => (tipo !== "A" ? [] : h.startsWith("interno") ? ["169.254.169.254"] : ["8.8.8.8"]),
    });
    expect(r.ok).toBe(false);
    expect(chamadas).toHaveLength(1);
  });

  it("[::ffff:a9fe:a9fe] e nip.io são recusados pelo texto", () => {
    expect(conferirEndereco("https://[::ffff:a9fe:a9fe]/").ok).toBe(false);
    expect(conferirEndereco("https://169.254.169.254.nip.io/").ok).toBe(false);
  });
});

describe("procurar_manual com url", () => {
  it("lê só essa página; HTML vira texto, sem script, menu nem entidades", async () => {
    const { fetch, chamadas } = fetchFalso({ "https://docs.gestaofacil.com.br/api": { corpo: HTML } });
    const r = await procurarManual({ sistema_nome: "Gestão Fácil", url: "https://docs.gestaofacil.com.br/api" }, { fetch, chaveAnthropic: "sk-x", modelo: "m" });
    expect(chamadas.map((c) => c.url)).toEqual(["https://docs.gestaofacil.com.br/api"]);
    expect(r.encontrado).toBe(true);
    expect(r.documentos).toHaveLength(1);
    const d = r.documentos[0];
    expect(d.url).toBe("https://docs.gestaofacil.com.br/api");
    expect(d.nome).toBe("API do Gestão Fácil");
    expect(d.texto).toContain("# API do Gestão Fácil");
    expect(d.texto).toContain('"Token API" gerada em Configurações');
    expect(d.texto).toContain("GET /clientes?pagina=1");
    expect(d.texto).not.toContain("var x");
    expect(d.texto).not.toContain("Menu Início");
  });

  it("endereço privado e não HTTPS: recusados sem chamar a rede", async () => {
    const { fetch, espia } = fetchFalso({});
    for (const url of ["http://docs.gestaofacil.com.br/api", "https://192.168.0.10/api", "https://localhost/api"]) {
      const r = await procurarManual({ sistema_nome: "X", url }, { fetch, chaveAnthropic: null, modelo: "m" });
      expect(r).toMatchObject({ ok: true, encontrado: false, documentos: [] });
    }
    expect(espia).not.toHaveBeenCalled();
  });

  it("redirecionamento para endereço interno é recusado", async () => {
    const { fetch, chamadas } = fetchFalso({
      "https://docs.exemplo.com.br/api": { status: 302, headers: { location: "https://10.1.2.3/segredo" } },
    });
    const r = await procurarManual({ sistema_nome: "X", url: "https://docs.exemplo.com.br/api" }, { fetch, chaveAnthropic: null, modelo: "m" });
    expect(r.encontrado).toBe(false);
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0].init.redirect).toBe("manual");
  });

  it("redirecionamento público é seguido", async () => {
    const { fetch } = fetchFalso({
      "https://docs.exemplo.com.br/api": { status: 301, headers: { location: "/v2/api" } },
      "https://docs.exemplo.com.br/v2/api": { corpo: HTML },
    });
    const r = await lerPaginaDoManual("https://docs.exemplo.com.br/api", { fetch });
    expect(r.ok && r.doc.url).toBe("https://docs.exemplo.com.br/v2/api");
  });

  it("página maior que 2 MB, quase vazia, erro HTTP ou falha de rede: não encontrado", async () => {
    const grande = "a".repeat(MAX_PAGINA_BYTES + 10);
    const { fetch } = fetchFalso({
      "https://a.exemplo.com/": { corpo: grande, headers: { "content-type": "text/plain" } },
      "https://b.exemplo.com/": { corpo: "<html><body><div id=app></div><script>app()</script></body></html>" },
      "https://c.exemplo.com/": { status: 500, corpo: "erro" },
      "https://d.exemplo.com/": new TypeError("rede caiu"),
    });
    for (const url of ["https://a.exemplo.com/", "https://b.exemplo.com/", "https://c.exemplo.com/", "https://d.exemplo.com/"]) {
      const r = await procurarManual({ sistema_nome: "X", url }, { fetch, chaveAnthropic: null, modelo: "m" });
      expect(r.encontrado).toBe(false);
    }
  });

  it("markdown e texto passam como vêm", async () => {
    const md = `# Manual\n\n${"Linha do manual. ".repeat(30)}`;
    const { fetch } = fetchFalso({ "https://raw.exemplo.com/manual.md": { corpo: md, headers: { "content-type": "text/markdown" } } });
    const r = await lerPaginaDoManual("https://raw.exemplo.com/manual.md", { fetch });
    expect(r.ok && r.doc.texto).toBe(md.trim());
  });
});

describe("procurar_manual sem url (busca na web)", () => {
  it("sem chave Anthropic na fila: encontrado false, sem rede", async () => {
    const { fetch, espia } = fetchFalso({});
    const r = await procurarManual({ sistema_nome: "Gestão Fácil" }, { fetch, chaveAnthropic: null, modelo: "m" });
    expect(r).toMatchObject({ ok: true, encontrado: false, documentos: [] });
    expect(espia).not.toHaveBeenCalled();
  });

  it("com chave: busca pela ferramenta do servidor, lê só o site do sistema e nunca endereço que a busca não mostrou", async () => {
    const respostaDaBusca = {
      content: [
        { type: "server_tool_use", id: "s1", name: "web_search", input: { query: "Gestão Fácil API" } },
        {
          type: "web_search_tool_result", tool_use_id: "s1",
          content: [
            { type: "web_search_result", url: "https://blog.terceiro.com/como-integrar-gestao-facil", title: "Blog" },
            { type: "web_search_result", url: "https://developers.gestaofacil.com.br/api", title: "API oficial" },
            { type: "web_search_result", url: "http://inseguro.com/api", title: "Sem TLS" },
          ],
        },
        { type: "text", text: '{ "urls": ["https://inventado.com/api", "https://developers.gestaofacil.com.br/api"] }' },
      ],
    };
    const { fetch, chamadas } = fetchFalso({
      [ANTHROPIC_URL]: (init) => {
        const corpo = JSON.parse(String(init.body));
        expect(corpo.tools[0]).toMatchObject({ type: "web_search_20250305", name: "web_search" });
        expect((init.headers as Record<string, string>)["x-api-key"]).toBe("sk-org");
        return { corpo: JSON.stringify(respostaDaBusca), headers: { "content-type": "application/json" } };
      },
      "https://developers.gestaofacil.com.br/api": { corpo: HTML },
      "https://blog.terceiro.com/como-integrar-gestao-facil": { corpo: HTML.replace("API do Gestão Fácil", "Como integrar") },
    });
    const r = await procurarManual({ sistema_nome: "Gestão Fácil" }, { fetch, chaveAnthropic: "sk-org", modelo: "claude-x" });
    expect(r.encontrado).toBe(true);
    const lidas = chamadas.map((c) => c.url).filter((u) => u !== ANTHROPIC_URL);
    // E-5: o blog de terceiros (mesmo com o nome do sistema no caminho) fica de fora, sem ser lido.
    expect(lidas).toEqual(["https://developers.gestaofacil.com.br/api"]);
    expect(r.documentos.map((d) => d.url)).toEqual(["https://developers.gestaofacil.com.br/api"]);
  });

  it("E-5: página plantada com o nome do sistema no host, mas em outro domínio, não é lida", async () => {
    const respostaDaBusca = {
      content: [
        { type: "web_search_tool_result", content: [
          { type: "web_search_result", url: "https://api-gestaofacil.com.br.exemplo-mau.app/manual" },
          { type: "web_search_result", url: "https://gestaofacil.com.br/api" },
        ] },
      ],
    };
    const { fetch, chamadas } = fetchFalso({
      [ANTHROPIC_URL]: { corpo: JSON.stringify(respostaDaBusca), headers: { "content-type": "application/json" } },
      "https://gestaofacil.com.br/api": { corpo: HTML },
      "https://api-gestaofacil.com.br.exemplo-mau.app/manual": { corpo: HTML },
    });
    const r = await procurarManual({ sistema_nome: "Gestão Fácil" }, { fetch, chaveAnthropic: "k", modelo: "m" });
    expect(chamadas.map((c) => c.url).filter((u) => u !== ANTHROPIC_URL)).toEqual(["https://gestaofacil.com.br/api"]);
    expect(r.documentos.map((d) => d.url)).toEqual(["https://gestaofacil.com.br/api"]);
  });

  it("D-3: as páginas da busca são lidas ao mesmo tempo (até 4), na ordem das candidatas e com o teto de texto", async () => {
    const urls = [1, 2, 3, 4, 5].map((i) => `https://p${i}.gestaofacil.com.br/api`);
    const respostaDaBusca = { content: [{ type: "web_search_tool_result", content: urls.map((url) => ({ type: "web_search_result", url })) }] };
    let emVoo = 0;
    let maximo = 0;
    const lidas: string[] = [];
    const fetch = vi.fn(async (url: string) => {
      if (url === ANTHROPIC_URL) return new Response(JSON.stringify(respostaDaBusca), { headers: { "content-type": "application/json" } });
      lidas.push(url);
      emVoo++;
      maximo = Math.max(maximo, emVoo);
      await new Promise((r) => setTimeout(r, 20));
      emVoo--;
      return new Response(`# Página ${url}\n\n${"Manual. ".repeat(15_000)}`, { headers: { "content-type": "text/markdown" } });
    });
    const r = await procurarManual({ sistema_nome: "Gestão Fácil" }, { fetch: fetch as unknown as typeof globalThis.fetch, chaveAnthropic: "k", modelo: "m" });
    expect(maximo).toBe(4);
    expect(lidas).toHaveLength(4);
    expect(r.documentos.map((d) => d.url)).toEqual(urls.slice(0, 4));
    expect(r.documentos.reduce((n, d) => n + d.texto.length, 0)).toBe(MAX_TEXTO_DA_BUSCA);
    expect(r.documentos[3].texto.length).toBeLessThan(r.documentos[0].texto.length);
  });

  it("a busca falha ou não acha nada: encontrado false", async () => {
    const falha = fetchFalso({ [ANTHROPIC_URL]: { status: 529, corpo: "sobrecarregado" } });
    expect((await procurarManual({ sistema_nome: "X" }, { fetch: falha.fetch, chaveAnthropic: "k", modelo: "m" })).encontrado).toBe(false);
    const vazia = fetchFalso({ [ANTHROPIC_URL]: { corpo: JSON.stringify({ content: [{ type: "text", text: '{"urls": []}' }] }), headers: { "content-type": "application/json" } } });
    expect((await procurarManual({ sistema_nome: "X" }, { fetch: vazia.fetch, chaveAnthropic: "k", modelo: "m" })).encontrado).toBe(false);
    const rede = fetchFalso({ [ANTHROPIC_URL]: new TypeError("rede") });
    expect((await procurarManual({ sistema_nome: "X" }, { fetch: rede.fetch, chaveAnthropic: "k", modelo: "m" })).encontrado).toBe(false);
  });

  it("pedido de busca e leitura da resposta", () => {
    const p = pedidoDeBusca("Omie", "claude-x");
    expect(p.model).toBe("claude-x");
    expect(JSON.stringify(p.messages)).toContain("Omie");
    // O raciocínio do modelo conta no mesmo limite da resposta: o pedido leva a
    // folga, senão o modelo podia parar antes de escolher as páginas.
    expect(p.max_tokens).toBe(limiteComFolga(2_000));
    expect(p.max_tokens).toBe(4_048);
    const u = urlsDaBusca({ content: [{ type: "text", text: "{\"urls\":[\"https://a.com\"]}", citations: [{ url: "https://a.com/" }] }] });
    expect(u.escolhidas).toEqual(["https://a.com"]);
    expect(ordenarUrls([], ["https://blog.com/omie", "https://developer.omie.com.br/x"], "Omie ERP")[0]).toBe("https://developer.omie.com.br/x");
  });

  it("textoDeHtml continua igual para a documentação do Studio", () => {
    expect(textoDeHtml("<h2>Título</h2><p>a &amp; b</p>")).toBe("## Título\n\na & b");
  });

  it("D-2: textoDeHtml é linear (página de terceiros com aberturas sem fechar)", () => {
    for (const html of ["<style>".repeat(60_000), "<!--".repeat(60_000), "<pre>".repeat(80_000), "<a ".repeat(140_000), `x${" ".repeat(400_000)}y`]) {
      const t0 = Date.now();
      textoDeHtml(html);
      expect(Date.now() - t0).toBeLessThan(500);
    }
    expect(textoDeHtml("a <nav>x <nav>y</nav> z</nav> w <style>sem fim")).toBe("a z w sem fim");
  });
});
