import { afterEach, describe, expect, it, vi } from "vitest";
import { CSP_DO_EMAIL, documentoDoEmail, limparHtmlDeEmail, soTexto } from "@/lib/emailHtml";

/** Lê o resultado como o quadro vai ler, para conferir a árvore e não só o texto. */
const arvore = (html: string) => new DOMParser().parseFromString(limparHtmlDeEmail(html), "text/html");

/** Nada que rode script pode sobrar, em nenhum atributo de nenhum elemento. */
function semNadaQueRode(html: string) {
  const saida = limparHtmlDeEmail(html);
  const doc = new DOMParser().parseFromString(saida, "text/html");
  for (const el of Array.from(doc.querySelectorAll("*"))) {
    expect(["script", "iframe", "object", "embed", "meta", "base", "link", "form", "template", "noscript"]).not.toContain(el.localName);
    for (const a of Array.from(el.attributes)) {
      expect(a.name.toLowerCase().startsWith("on"), `atributo ${a.name}`).toBe(false);
      expect(a.name.toLowerCase()).not.toBe("srcdoc");
      expect(a.name.toLowerCase()).not.toBe("formaction");
      const valor = a.value.toLowerCase().replace(/\s/g, "");
      expect(valor, `${el.localName}[${a.name}]`).not.toMatch(/javascript:|vbscript:|data:text|expression\(/);
    }
  }
  // Texto dentro de valor de atributo (title="...onerror...") é inofensivo; a árvore acima é o que vale.
  expect(saida.toLowerCase()).not.toMatch(/<script/);
  return saida;
}

describe("limparHtmlDeEmail: vetores de ataque", () => {
  it("img com onerror perde o handler e fica a imagem", () => {
    const doc = arvore(semNadaQueRode('<img src="x" onerror="alert(1)">'));
    expect(doc.querySelector("img")?.getAttribute("src")).toBe("x");
  });

  it("svg com onload perde o handler", () => {
    semNadaQueRode('<svg onload="alert(1)"><circle r="2" onmouseover="alert(2)"/></svg>');
  });

  it.each([
    ['javascript:alert(1)', "simples"],
    ['JaVaScRiPt:alert(1)', "maiúsculas"],
    ['&#106;avascript:alert(1)', "entidade decimal"],
    ['&#x6A;avascript&colon;alert(1)', "entidade hexa e &colon;"],
    ['java\tscript:alert(1)', "tab no meio"],
    ['java\nscript:alert(1)', "quebra de linha no meio"],
    ['java&#x09;script:alert(1)', "tab como entidade"],
    ['  \u0001javascript:alert(1)', "espaço e controle antes"],
  ])("a href %s (%s) perde o href e fica o texto", (href) => {
    const doc = arvore(semNadaQueRode(`<a href="${href}">clique</a>`));
    const a = doc.querySelector("a");
    expect(a?.hasAttribute("href")).toBe(false);
    expect(a?.textContent).toBe("clique");
  });

  it("a href vbscript: sai", () => {
    expect(arvore(semNadaQueRode('<a href="vbscript:msgbox(1)">x</a>')).querySelector("a")?.hasAttribute("href")).toBe(false);
  });

  it("meta refresh sai", () => {
    const saida = semNadaQueRode('<meta http-equiv="refresh" content="0;url=https://golpe.com"><p>oi</p>');
    expect(saida).not.toContain("refresh");
    expect(arvore(saida).querySelector("p")?.textContent).toBe("oi");
  });

  it("base href sai", () => {
    expect(semNadaQueRode('<base href="https://golpe.com/"><a href="/x">x</a>')).not.toContain("golpe");
  });

  it("iframe com srcdoc sai inteiro", () => {
    expect(semNadaQueRode('<iframe srcdoc="<script>alert(1)</script>"></iframe><p>fica</p>')).toBe("<p>fica</p>");
  });

  it("object e embed saem", () => {
    const saida = semNadaQueRode('<object data="javascript:alert(1)"></object><embed src="https://x/a.swf"><p>ok</p>');
    expect(saida).toBe("<p>ok</p>");
  });

  it("form com action javascript: sai, o conteúdo fica", () => {
    const doc = arvore(semNadaQueRode('<form action="javascript:alert(1)"><p>Texto do form</p><input name="a"></form>'));
    expect(doc.querySelector("form")).toBeNull();
    expect(doc.querySelector("p")?.textContent).toBe("Texto do form");
    expect(doc.querySelector("input")).not.toBeNull();
  });

  it("button com formaction perde o atributo", () => {
    const doc = arvore(semNadaQueRode('<button formaction="javascript:alert(1)">Enviar</button>'));
    expect(doc.querySelector("button")?.textContent).toBe("Enviar");
    expect(doc.querySelector("button")?.hasAttribute("formaction")).toBe(false);
  });

  it.each([
    "background:url(javascript:alert(1))",
    "width: expression(alert(1))",
    "width: ex/**/pression(alert(1))",
    "background:url(\\6a avascript:alert(1))",
    "behavior: url(x.htc)",
    "color:red; behaviour : url(x.htc)",
    "-moz-binding: url(x.xml#xss)",
  ])("style perigoso sai: %s", (css) => {
    const doc = arvore(semNadaQueRode(`<div style="${css}">x</div>`));
    expect(doc.querySelector("div")?.hasAttribute("style")).toBe(false);
  });

  it("<style> com expression ou javascript: sai", () => {
    expect(semNadaQueRode("<style>p{width:expression(alert(1))}</style><p>x</p>")).toBe("<p>x</p>");
  });

  it("srcset com javascript: ou data: sai", () => {
    const doc = arvore(semNadaQueRode('<img src="https://a.com/1.png" srcset="https://a.com/2.png 2x, javascript:alert(1) 3x">'));
    expect(doc.querySelector("img")?.hasAttribute("srcset")).toBe(false);
    expect(doc.querySelector("img")?.getAttribute("src")).toBe("https://a.com/1.png");
    const doc2 = arvore(semNadaQueRode('<img srcset="data:text/html,oi 1x">'));
    expect(doc2.querySelector("img")?.hasAttribute("srcset")).toBe(false);
  });

  it("svg a com xlink:href javascript: perde o link", () => {
    const doc = arvore(semNadaQueRode('<svg><a xlink:href="javascript:alert(1)"><text>x</text></a><a href="javascript:alert(2)"><text>y</text></a></svg>'));
    for (const a of Array.from(doc.querySelectorAll("a"))) {
      expect(a.getAttributeNames().filter((n) => n.endsWith("href"))).toEqual([]);
    }
  });

  it("animação de svg que troca href para javascript: sai", () => {
    semNadaQueRode('<svg><a><animate attributeName="href" values="javascript:alert(1)"/><text>x</text></a></svg>');
  });

  it("a href data:text/html sai", () => {
    expect(arvore(semNadaQueRode('<a href="data:text/html,<script>alert(1)</script>">x</a>')).querySelector("a")?.hasAttribute("href")).toBe(false);
  });

  it("data:image em href não passa (só em src)", () => {
    expect(arvore('<a href="data:image/svg+xml,<svg onload=alert(1)>">x</a>').querySelector("a")?.hasAttribute("href")).toBe(false);
  });

  it("link stylesheet sai", () => {
    expect(semNadaQueRode('<link rel="stylesheet" href="https://golpe.com/a.css"><p>x</p>')).toBe("<p>x</p>");
  });

  it("script dentro de template e de noscript sai", () => {
    expect(semNadaQueRode("<template><script>alert(1)</script><img src=x onerror=alert(2)></template><p>a</p>")).toBe("<p>a</p>");
    expect(semNadaQueRode("<div>b</div><noscript><script>alert(1)</script><img src=x onerror=alert(2)></noscript>")).toBe("<div>b</div>");
    // No começo do documento o noscript cai no <head>; a imagem sai dele, sem o handler.
    expect(semNadaQueRode("<noscript><script>alert(1)</script><img src=x onerror=alert(2)></noscript>")).toBe('<img src="x">');
  });

  it("script solto e script em svg saem", () => {
    expect(semNadaQueRode("<p>a</p><script>alert(1)</script><svg><script>alert(2)</script></svg>")).not.toContain("alert");
  });

  it("mXSS clássico com noscript/style não volta com handler ao ser lido de novo", () => {
    semNadaQueRode('<noscript><p title="</noscript><img src=x onerror=alert(1)>"></noscript>');
    semNadaQueRode('<svg></p><style><a id="</style><img src=1 onerror=alert(1)>">');
    semNadaQueRode('<math><mtext><table><mglyph><style><img src=x onerror=alert(1)>');
  });

  it.each([4, 6])("mXSS com math/mglyph/style repetido %i vezes não sobra com handler", (n) => {
    const saida = semNadaQueRode("<math><mtext><table><mglyph><style>".repeat(n) + "<img src=x onerror=alert(1)>");
    expect(arvore(saida).querySelector("math, img[onerror]")).toBeNull();
  });

  it("math sai inteiro", () => {
    expect(semNadaQueRode('<p>a</p><math><mi xlink:href="javascript:alert(1)">x</mi></math>')).toBe("<p>a</p>");
  });

  it("<a> de SVG perde href e xlink:href (rel=noopener não vale ali), o texto fica", () => {
    const doc = arvore(semNadaQueRode('<svg><a href="https://golpe.com"><text>um</text></a><a xlink:href="https://golpe.com"><text>dois</text></a></svg>'));
    const links = Array.from(doc.querySelectorAll("svg a"));
    expect(links).toHaveLength(2);
    for (const a of links) expect(a.getAttributeNames().filter((n) => n.endsWith("href"))).toEqual([]);
    expect(doc.querySelector("svg")?.textContent).toBe("umdois");
  });

  it("referrerpolicy e attributionsrc saem (imagem de rastreio não descobre o endereço do CRM)", () => {
    const doc = arvore(
      '<img src="https://rastreio.example/p.gif" referrerpolicy="unsafe-url" attributionsrc="https://rastreio.example/a">' +
      '<a href="https://exemplo.com" REFERRERPOLICY="unsafe-url" attributionsrc>x</a>' +
      '<link rel="stylesheet" referrerpolicy="origin">',
    );
    for (const el of Array.from(doc.querySelectorAll("*"))) {
      expect(el.hasAttribute("referrerpolicy"), el.localName).toBe(false);
      expect(el.hasAttribute("attributionsrc"), el.localName).toBe(false);
    }
    expect(doc.querySelector("img")?.getAttribute("src")).toBe("https://rastreio.example/p.gif");
    expect(doc.querySelector("a")?.getAttribute("href")).toBe("https://exemplo.com");
  });

  it("img perde o name (não sobrescreve métodos do document do quadro)", () => {
    const doc = arvore('<img name="querySelectorAll" src="https://a.com/x.png">');
    expect(doc.querySelector("img")?.hasAttribute("name")).toBe(false);
    expect(doc.querySelector("img")?.getAttribute("src")).toBe("https://a.com/x.png");
  });

  it("a com target _top e rel opener vira _blank com noopener noreferrer", () => {
    const a = arvore('<a href="https://exemplo.com" target="_top" rel="opener">x</a>').querySelector("a");
    expect(a?.getAttribute("target")).toBe("_blank");
    expect(a?.getAttribute("rel")).toBe("noopener noreferrer");
  });

  it("area com javascript: perde o href; com https fica, com noopener", () => {
    const doc = arvore(semNadaQueRode('<map name="m"><area href="javascript:alert(1)" alt="a"><area href="https://exemplo.com" alt="b"></map>'));
    const areas = doc.querySelectorAll("area");
    expect(areas[0]?.hasAttribute("href")).toBe(false);
    expect(areas[1]?.getAttribute("href")).toBe("https://exemplo.com");
    expect(areas[1]?.getAttribute("rel")).toBe("noopener noreferrer");
    expect(areas[1]?.getAttribute("target")).toBe("_blank");
  });

  it("a e area com href relativo ou #âncora perdem o href (abririam o CRM), o texto fica", () => {
    const doc = arvore('<a href="#topo">topo</a><a href="/contacts">rel</a><a href="pagina.html">p</a><map name="m"><area href="#x" alt="x"></map>');
    for (const el of Array.from(doc.querySelectorAll("a, area"))) expect(el.hasAttribute("href")).toBe(false);
    expect(doc.body.textContent).toBe("toporelp");
  });

  it("vazio devolve vazio", () => {
    expect(limparHtmlDeEmail("")).toBe("");
  });
});

describe("limparHtmlDeEmail: conteúdo normal fica", () => {
  it("tabela com estilo inline continua igual", () => {
    const html = '<table style="width:100%;border-collapse:collapse"><tbody><tr><td style="color:#333;padding:8px" bgcolor="#eee">Olá</td></tr></tbody></table>';
    expect(limparHtmlDeEmail(html)).toBe(html);
  });

  it("imagem https e imagem data:image ficam", () => {
    const doc = arvore('<img src="https://cdn.exemplo.com/logo.png" alt="Logo"><img src="data:image/png;base64,iVBORw0KGgo=">');
    const imgs = doc.querySelectorAll("img");
    expect(imgs[0]?.getAttribute("src")).toBe("https://cdn.exemplo.com/logo.png");
    expect(imgs[0]?.getAttribute("alt")).toBe("Logo");
    expect(imgs[1]?.getAttribute("src")).toBe("data:image/png;base64,iVBORw0KGgo=");
  });

  it("link https ganha rel noopener noreferrer e abre em outra aba", () => {
    const a = arvore('<a href="https://exemplo.com/oferta?x=1">Ver</a>').querySelector("a");
    expect(a?.getAttribute("href")).toBe("https://exemplo.com/oferta?x=1");
    expect(a?.getAttribute("rel")).toBe("noopener noreferrer");
    expect(a?.getAttribute("target")).toBe("_blank");
  });

  it("mailto, tel e imagem cid: ficam", () => {
    const doc = arvore('<a href="mailto:ana@exemplo.com">e-mail</a><a href="tel:+5511999999999">tel</a><img src="cid:logo123">');
    const hrefs = Array.from(doc.querySelectorAll("a")).map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(["mailto:ana@exemplo.com", "tel:+5511999999999"]);
    expect(doc.querySelector("img")?.getAttribute("src")).toBe("cid:logo123");
  });

  it("scroll-behavior e overscroll-behavior não derrubam o estilo", () => {
    const html = '<div style="scroll-behavior:smooth;overscroll-behavior:contain;color:red">x</div>';
    expect(limparHtmlDeEmail(html)).toBe(html);
    expect(limparHtmlDeEmail("<style>html{scroll-behavior:smooth}</style><p>x</p>")).toBe("<style>html{scroll-behavior:smooth}</style><p>x</p>");
  });

  it("o <style> do head do e-mail continua valendo", () => {
    const saida = limparHtmlDeEmail("<html><head><style>.t{color:red}</style></head><body><p class=\"t\">x</p></body></html>");
    expect(saida).toBe('<style>.t{color:red}</style><p class="t">x</p>');
  });
});

describe("limparHtmlDeEmail: DOM clobbering (simulado; o jsdom não faz sozinho)", () => {
  const parseOriginal = DOMParser.prototype.parseFromString;

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** Cada documento lido pela limpeza passa por `alterar`, como faria o navegador com os name do e-mail. */
  const clobberar = (alterar: (doc: Document) => void) =>
    vi.spyOn(DOMParser.prototype, "parseFromString").mockImplementation(function (this: DOMParser, html, tipo) {
      const doc = parseOriginal.call(this, html, tipo);
      alterar(doc);
      return doc;
    });

  it("img name=documentElement (e querySelectorAll, head, body) não esconde o onerror", () => {
    clobberar((doc) => {
      const img = doc.querySelector("img");
      // getElementsByTagName fica de fora: o próprio jsdom o usa por dentro (o navegador não).
      for (const nome of ["documentElement", "querySelectorAll", "querySelector", "head", "body"]) {
        Object.defineProperty(doc, nome, { configurable: true, value: img });
      }
    });
    const saida = limparHtmlDeEmail('<img name="documentElement"><img src=x onerror=alert(1)><p>oi</p>');
    vi.restoreAllMocks();
    expect(saida).not.toMatch(/onerror|name=/);
    semNadaQueRode(saida);
    expect(arvore(saida).querySelector("p")?.textContent).toBe("oi");
  });

  it("form com input name=localName (e attributes, childNodes, replaceWith...) não lança e sai limpo", () => {
    const nomes = ["localName", "namespaceURI", "attributes", "childNodes", "isConnected", "textContent", "outerHTML", "innerHTML"];
    const metodos = ["replaceWith", "remove", "getAttribute", "setAttribute", "removeAttribute", "removeAttributeNode", "querySelectorAll"];
    clobberar((doc) => {
      for (const form of Array.from(doc.querySelectorAll("form"))) {
        const input = form.querySelector("input");
        for (const nome of nomes) {
          Object.defineProperty(form, nome, { configurable: true, get: () => { throw new Error(`clobber ${nome}`); } });
        }
        for (const nome of metodos) Object.defineProperty(form, nome, { configurable: true, value: input });
      }
    });
    let saida = "";
    expect(() => {
      saida = limparHtmlDeEmail('<form action="javascript:alert(1)" onsubmit="alert(2)"><input name="localName"><p>Texto</p><img src=x onerror=alert(3)></form>');
    }).not.toThrow();
    vi.restoreAllMocks();
    semNadaQueRode(saida);
    const doc = arvore(saida);
    expect(doc.querySelector("form")).toBeNull();
    expect(doc.querySelector("p")?.textContent).toBe("Texto");
    expect(doc.querySelector("input")?.hasAttribute("name")).toBe(false);
  });

  it("name sai de todo elemento, id fica", () => {
    const doc = arvore('<div name="x" id="y">a</div><form name="f"><input name="cookie"></form><a name="topo" href="https://e.com">b</a>');
    expect(doc.querySelectorAll("[name]")).toHaveLength(0);
    expect(doc.querySelector("#y")?.textContent).toBe("a");
  });

  it("erro no meio da limpeza cai no texto, sem lançar", () => {
    vi.spyOn(DOMParser.prototype, "parseFromString").mockImplementationOnce(() => {
      throw new Error("quebrou");
    });
    expect(limparHtmlDeEmail("<b>Olá</b><img src=x onerror=alert(1)>")).toBe("<p>Olá</p>");
  });

  it("se até o texto falhar, devolve vazio, sem lançar", () => {
    vi.spyOn(DOMParser.prototype, "parseFromString").mockImplementation(() => {
      throw new Error("quebrou");
    });
    expect(limparHtmlDeEmail("<b>Olá</b>")).toBe("");
    expect(soTexto("<b>Olá</b>")).toBe("");
  });
});

describe("soTexto (falha fechado quando a limpeza não estabiliza)", () => {
  it("devolve só o texto, escapado, num <p> com <br> nas quebras", () => {
    const saida = soTexto('<div>Olá &lt;Ana&gt; & "cia"\n<b>segunda</b> linha<img src=x onerror=alert(1)></div><script>alert(2)</script><style>p{}</style>');
    expect(saida).toBe("<p>Olá &lt;Ana&gt; &amp; &quot;cia&quot;<br>segunda linha</p>");
  });

  it("sem texto devolve vazio", () => {
    expect(soTexto("<img src=x onerror=alert(1)>")).toBe("");
  });
});

describe("documentoDoEmail", () => {
  const doc = documentoDoEmail('<p>Oi</p><img src=x onerror="alert(1)">');

  it("tem a CSP, o base target _blank e o corpo limpo", () => {
    expect(doc.startsWith("<!doctype html>")).toBe(true);
    expect(doc).toContain('<meta charset="utf-8">');
    expect(doc).toContain(`<meta http-equiv="Content-Security-Policy" content="${CSP_DO_EMAIL}">`);
    expect(CSP_DO_EMAIL).toBe(
      "default-src 'none'; img-src https: http: data: cid:; style-src 'unsafe-inline' https:; font-src https: data:; base-uri 'none'; form-action 'none'",
    );
    expect(doc).toContain('<base target="_blank">');
    expect(doc).toContain("<p>Oi</p>");
    expect(doc).not.toContain("onerror");
  });

  it("estilo base: margem 0, fundo branco e imagem que não estoura", () => {
    expect(doc).toMatch(/margin:0/);
    expect(doc).toMatch(/background:#fff/);
    expect(doc).toMatch(/img\{max-width:100%/);
  });

  it("a CSP fica no head, antes do conteúdo do e-mail", () => {
    const lido = new DOMParser().parseFromString(doc, "text/html");
    expect(lido.head.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute("content")).toBe(CSP_DO_EMAIL);
    expect(lido.head.querySelector("base")?.getAttribute("target")).toBe("_blank");
    expect(lido.body.querySelectorAll("meta, base")).toHaveLength(0);
  });
});
