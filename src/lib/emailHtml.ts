/**
 * HTML de e-mail vindo de fora (Gmail, modelos, IA) é hostil por padrão.
 * Esta limpeza é a 1ª camada; o quadro isolado (EmailHtmlFrame: iframe sem
 * script + CSP) é a 2ª. As duas existem porque cada uma sozinha já falhou
 * em algum navegador ou em alguma variação de ataque.
 */

/** Elementos que saem inteiros, com tudo o que têm dentro. */
const ELEMENTOS_PROIBIDOS = new Set([
  "script", "iframe", "frame", "frameset", "object", "embed", "applet",
  "meta", "base", "link", "noscript", "template", "noembed", "noframes", "portal",
  // MathML é a porta do mXSS em vários níveis (mglyph/style trocam de namespace ao serem lidos de novo).
  "math",
  // Animação de SVG troca atributos depois (ex.: href para javascript:).
  "animate", "set", "animatemotion", "animatetransform",
]);

/** Atributos que levam um endereço: só passam esquemas conhecidos. */
const ATRIBUTOS_DE_ENDERECO = new Set([
  "href", "xlink:href", "src", "action", "background", "poster", "srcset",
  "data", "dynsrc", "lowsrc", "ping", "cite", "longdesc", "codebase", "manifest",
]);

/**
 * Atributos que saem sempre: sem formulário, eles não servem para nada além de ataque.
 * `referrerpolicy` venceria o no-referrer do quadro (o rastreio saberia o endereço do CRM);
 * `attributionsrc` faz o Chrome mandar um pedido a mais para o remetente.
 */
const ATRIBUTOS_PROIBIDOS = new Set([
  "srcdoc", "formaction", "formtarget", "formmethod", "formenctype",
  "referrerpolicy", "attributionsrc",
]);

const ESQUEMAS_PERMITIDOS = new Set(["http", "https", "mailto", "tel", "cid"]);

/**
 * Tira espaço, quebra de linha, tab, caractere de controle e os invisíveis,
 * que o navegador ignora no esquema ("java\tscript:" vira "javascript:").
 */
function semInvisiveis(valor: string): string {
  let saida = "";
  for (const c of valor) {
    const n = c.codePointAt(0) ?? 0;
    if (n <= 0x20 || (n >= 0x7f && n <= 0xa0) || (n >= 0x200b && n <= 0x200f) || /\s/u.test(c)) continue;
    saida += c;
  }
  return saida.toLowerCase();
}

/** O DOMParser já decodificou as entidades (&#106; vira "j"); aqui só sobra conferir o esquema. */
function enderecoAceito(valor: string, aceitaImagemData: boolean): boolean {
  const limpo = semInvisiveis(valor);
  const esquema = /^([a-z][a-z0-9+.-]*):/.exec(limpo)?.[1];
  if (!esquema) return true; // relativo ou âncora (#topo)
  if (esquema === "data") return aceitaImagemData && limpo.startsWith("data:image/");
  return ESQUEMAS_PERMITIDOS.has(esquema);
}

/** srcset é uma lista "url largura, url largura"; basta uma ruim para sair. */
function srcsetAceito(valor: string): boolean {
  return valor
    .split(",")
    .map((parte) => parte.trim().split(/\s+/)[0] ?? "")
    .filter(Boolean)
    .every((url) => enderecoAceito(url, false));
}

/** Desfaz os escapes do CSS (\6a, \j) e os comentários antes de procurar o perigo. */
function cssPerigoso(css: string): boolean {
  const decodificado = css
    .replace(/\\([0-9a-f]{1,6})\s?/gi, (_, hex: string) => {
      const n = parseInt(hex, 16);
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "";
    })
    .replace(/\\(.)/gs, "$1")
    .replace(/\/\*[\s\S]*?\*\//g, "");
  // behavior e -moz-binding só como propriedade inteira: scroll-behavior e overscroll-behavior são inofensivos.
  if (/(^|[;{\s])(behaviou?r|-moz-binding)\s*:/i.test(decodificado)) return true;
  const n = semInvisiveis(decodificado);
  return ["expression(", "javascript:", "vbscript:"].some((p) => n.includes(p));
}

const XHTML = "http://www.w3.org/1999/xhtml";

/*
 * DOM clobbering: no documento lido, <img name="documentElement"> troca
 * doc.documentElement, e <form><input name="localName"> troca form.localName.
 * Por isso toda leitura e toda ação no DOM vai pelos getters e métodos do
 * protótipo, que o conteúdo do e-mail não consegue sobrescrever.
 */
function descritor(proto: object, nome: string): PropertyDescriptor {
  for (let p: object | null = proto; p; p = Object.getPrototypeOf(p)) {
    const d = Object.getOwnPropertyDescriptor(p, nome);
    if (d) return d;
  }
  throw new Error(`DOM sem ${nome}`);
}

function ler<T>(proto: object, nome: string, alvo: unknown): T {
  const get = descritor(proto, nome).get;
  if (!get) throw new Error(`DOM sem getter ${nome}`);
  return get.call(alvo) as T;
}

function chamar<T>(proto: object, nome: string, alvo: unknown, ...args: unknown[]): T {
  const metodo = descritor(proto, nome).value as (...a: unknown[]) => T;
  return metodo.apply(alvo, args);
}

const dom = {
  head: (d: Document) => ler<HTMLHeadElement | null>(Document.prototype, "head", d),
  body: (d: Document) => ler<HTMLElement | null>(Document.prototype, "body", d),
  todos: (raiz: Document | Element, seletor: string) =>
    Array.from(
      chamar<NodeListOf<Element>>(raiz instanceof Document ? Document.prototype : Element.prototype, "querySelectorAll", raiz, seletor),
    ),
  localName: (el: Element) => ler<string>(Element.prototype, "localName", el).toLowerCase(),
  namespaceURI: (el: Element) => ler<string | null>(Element.prototype, "namespaceURI", el),
  atributos: (el: Element): Attr[] => {
    const mapa = ler<NamedNodeMap>(Element.prototype, "attributes", el);
    const total = ler<number>(NamedNodeMap.prototype, "length", mapa);
    const lista: Attr[] = [];
    for (let i = 0; i < total; i++) lista.push(chamar<Attr>(NamedNodeMap.prototype, "item", mapa, i));
    return lista;
  },
  nomeAttr: (a: Attr) => ler<string>(Attr.prototype, "name", a).toLowerCase(),
  localAttr: (a: Attr) => ler<string>(Attr.prototype, "localName", a).toLowerCase(),
  valorAttr: (a: Attr) => ler<string>(Attr.prototype, "value", a),
  tirarAttr: (el: Element, a: Attr) => chamar<Attr>(Element.prototype, "removeAttributeNode", el, a),
  getAttribute: (el: Element, nome: string) => chamar<string | null>(Element.prototype, "getAttribute", el, nome),
  setAttribute: (el: Element, nome: string, valor: string) => chamar<void>(Element.prototype, "setAttribute", el, nome, valor),
  removeAttribute: (el: Element, nome: string) => chamar<void>(Element.prototype, "removeAttribute", el, nome),
  conectado: (n: Node) => ler<boolean>(Node.prototype, "isConnected", n),
  texto: (n: Node) => ler<string | null>(Node.prototype, "textContent", n) ?? "",
  filhos: (n: Node) => Array.from(ler<NodeListOf<ChildNode>>(Node.prototype, "childNodes", n)),
  remover: (el: Element) => chamar<void>(Element.prototype, "remove", el),
  trocarPor: (el: Element, nos: Node[]) => chamar<void>(Element.prototype, "replaceWith", el, ...nos),
  outerHTML: (el: Element) => ler<string>(Element.prototype, "outerHTML", el),
  innerHTML: (el: Element) => ler<string>(Element.prototype, "innerHTML", el),
};

function limparElemento(el: Element, tag: string): void {
  for (const attr of dom.atributos(el)) {
    const nome = dom.nomeAttr(attr);
    const local = dom.localAttr(attr);
    // name sai de todo elemento: é ele que sobrescreve propriedades do document e do form.
    if (nome.startsWith("on") || local.startsWith("on") || ATRIBUTOS_PROIBIDOS.has(nome) || nome === "name") {
      dom.tirarAttr(el, attr);
      continue;
    }
    if (nome === "style") {
      if (cssPerigoso(dom.valorAttr(attr))) dom.tirarAttr(el, attr);
      continue;
    }
    if (ATRIBUTOS_DE_ENDERECO.has(nome) || ATRIBUTOS_DE_ENDERECO.has(local)) {
      const valor = dom.valorAttr(attr);
      const ok = local === "srcset" ? srcsetAceito(valor) : enderecoAceito(valor, local === "src");
      if (!ok) dom.tirarAttr(el, attr);
    }
  }
  if (tag !== "a" && tag !== "area") return;
  if (dom.namespaceURI(el) !== XHTML) {
    // Em SVG/MathML o rel=noopener não vale: a página aberta ganharia acesso ao CRM. O texto fica.
    for (const attr of dom.atributos(el)) {
      if (dom.localAttr(attr) === "href") dom.tirarAttr(el, attr);
    }
    return;
  }
  // Relativo e #âncora abririam o próprio CRM em outra aba (o srcdoc herda o endereço do app).
  const href = dom.getAttribute(el, "href");
  if (href !== null && !/^[a-z][a-z0-9+.-]*:/.test(semInvisiveis(href))) dom.removeAttribute(el, "href");
  // A página aberta não ganha acesso ao CRM (window.opener) nem vê de onde veio.
  dom.setAttribute(el, "rel", "noopener noreferrer");
  dom.setAttribute(el, "target", "_blank");
}

function umaPassada(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const formularios: Element[] = [];
  for (const el of dom.todos(doc, "*")) {
    if (!dom.conectado(el)) continue; // já saiu junto com um pai proibido
    const tag = dom.localName(el);
    if (ELEMENTOS_PROIBIDOS.has(tag) || (tag === "style" && cssPerigoso(dom.texto(el)))) {
      dom.remover(el);
      continue;
    }
    limparElemento(el, tag);
    if (tag === "form") formularios.push(el);
  }
  // O formulário sai, mas o texto dele fica (é parte do e-mail).
  for (const form of formularios) dom.trocarPor(form, dom.filhos(form));
  const head = dom.head(doc);
  const body = dom.body(doc);
  // O <style> que o e-mail pôs no <head> continua valendo dentro do corpo.
  const estilos = head ? dom.todos(head, "style").map(dom.outerHTML).join("") : "";
  return estilos + (body ? dom.innerHTML(body) : "");
}

/**
 * Limpa o HTML de um e-mail para mostrar no app: sem script, sem handler
 * on*, sem javascript:/vbscript:/data: (fora imagem em src), sem formulário.
 * Nunca lança: na dúvida, devolve só o texto.
 */
export function limparHtmlDeEmail(html: string): string {
  if (!html) return "";
  try {
    // Repete até estabilizar: o HTML serializado pode virar outra árvore ao ser lido de novo (mXSS).
    let atual = umaPassada(html);
    for (let i = 0; i < 4; i++) {
      const proxima = umaPassada(atual);
      if (proxima === atual) return atual;
      atual = proxima;
    }
  } catch {
    // Algo no HTML quebrou a limpeza: cai no texto, sem derrubar a tela.
  }
  // Não estabilizou ou deu erro: é ataque ou HTML quebrado demais. Falha fechado, só com o texto.
  return soTexto(html);
}

const escapar = (t: string) =>
  t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** O texto do e-mail, sem nenhuma tag do original, num <p> com as quebras em <br>. Exportada para teste. */
export function soTexto(html: string): string {
  try {
    const doc = new DOMParser().parseFromString(html, "text/html");
    for (const el of dom.todos(doc, "script, style, template, noscript, noembed, noframes")) dom.remover(el);
    const body = dom.body(doc);
    const texto = (body ? dom.texto(body) : "").trim();
    return texto ? `<p>${escapar(texto).replace(/\r?\n/g, "<br>")}</p>` : "";
  } catch {
    return "";
  }
}

/** Política do documento do quadro: nenhum script, nenhuma conexão além de imagem, estilo e fonte. */
export const CSP_DO_EMAIL =
  "default-src 'none'; img-src https: http: data: cid:; style-src 'unsafe-inline' https:; font-src https: data:; base-uri 'none'; form-action 'none'";

const ESTILO_BASE =
  "html,body{margin:0;padding:0;background:#fff;}" +
  "body{color:#1f2937;font-family:system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif;" +
  "font-size:14px;line-height:1.5;overflow-wrap:break-word;}" +
  "img{max-width:100%;height:auto;}";

/** Documento completo para o srcdoc do quadro, já com o corpo limpo. */
export function documentoDoEmail(html: string): string {
  return (
    "<!doctype html><html><head>" +
    '<meta charset="utf-8">' +
    `<meta http-equiv="Content-Security-Policy" content="${CSP_DO_EMAIL}">` +
    // Imagem de rastreio não fica sabendo o endereço do CRM.
    '<meta name="referrer" content="no-referrer">' +
    '<base target="_blank">' +
    `<style>${ESTILO_BASE}</style>` +
    "</head><body>" +
    limparHtmlDeEmail(html) +
    "</body></html>"
  );
}
