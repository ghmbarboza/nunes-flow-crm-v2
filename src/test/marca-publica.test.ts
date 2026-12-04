import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/* A marca fora do app: o título e a prévia do link (index.html), os ícones da aba e do
   celular (public/) e o cache que entrega os ícones novos (sw.js). */

const raiz = resolve(__dirname, "../..");
const ler = (arquivo: string) => readFileSync(resolve(raiz, arquivo));
const texto = (arquivo: string) => ler(arquivo).toString("utf8");
const html = texto("index.html");

/** O `content` de uma meta, por `name` ou `property`. */
function meta(chave: string): string | undefined {
  for (const m of html.matchAll(/<meta\s+([^>]*?)\/?>/g)) {
    const attrs = Object.fromEntries([...m[1].matchAll(/([\w:-]+)="([^"]*)"/g)].map((a) => [a[1], a[2]]));
    if (attrs.name === chave || attrs.property === chave) return attrs.content;
  }
  return undefined;
}

/** Largura e altura de um PNG (o cabeçalho IHDR). */
function ladosDoPng(dados: Buffer): [number, number] {
  expect(dados.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  return [dados.readUInt32BE(16), dados.readUInt32BE(20)];
}

const TITULO = "Flow CRM | Viver de IA";
const DESCRICAO = "CRM da Viver de IA para gestão de leads, negócios, atividades e automações.";

describe("index.html: o título e a prévia do link", () => {
  it("em português, com o título e a descrição da Viver de IA", () => {
    expect(html).toMatch(/<html lang="pt-BR">/);
    expect(html).toMatch(new RegExp(`<title>${TITULO.replace("|", "\\|")}</title>`));
    expect(meta("description")).toBe(DESCRICAO);
    for (const chave of ["og:title", "twitter:title"]) expect(meta(chave), chave).toBe(TITULO);
    for (const chave of ["og:description", "twitter:description"]) expect(meta(chave), chave).toBe(DESCRICAO);
    expect(meta("og:locale")).toBe("pt_BR");
  });

  it("a imagem da prévia é a do VIA, com o endereço completo do site publicado", () => {
    const og = meta("og:image");
    // Endereço absoluto: WhatsApp, LinkedIn e X não aceitam caminho relativo.
    expect(og).toMatch(/^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)+\/previa-flow-crm\.png$/);
    // A prévia do editor do Lovable pede login: quem recebe o link ficaria sem imagem.
    expect(og).not.toMatch(/preview--|lovableproject\.com/);
    expect(meta("twitter:image")).toBe(og);
    expect(meta("twitter:card")).toBe("summary_large_image");
    expect([meta("og:image:width"), meta("og:image:height")]).toEqual(["1200", "630"]);
    expect(ladosDoPng(ler("public/previa-flow-crm.png"))).toEqual([1200, 630]);
    expect(meta("og:image:alt")).toBeTruthy();
  });

  it("sem os restos do modelo do Lovable", () => {
    // O endereço publicado pode ser um *.lovable.app: só os restos do modelo contam.
    expect(html).not.toMatch(/@Lovable|content="Lovable"|r2\.dev|id-preview--|TODO|\[VIA\]|SaaS template/);
  });

  it("os ícones da aba e do iPhone levam a versão do cache do sw.js", () => {
    const versao = texto("public/sw.js").match(/const CACHE = "flowcrm-v(\d+)";/)?.[1];
    expect(versao).toBeTruthy();
    expect(html).toContain(`<link rel="icon" type="image/x-icon" href="/favicon.ico?v=${versao}" />`);
    expect(html).toContain(`<link rel="apple-touch-icon" href="/apple-touch-icon.png?v=${versao}" />`);
  });

  it("o pré-cache do sw.js busca na rede, sem o cache do navegador (a versão nova nasce com os ícones novos)", () => {
    expect(texto("public/sw.js")).toMatch(/cache\.addAll\(APP_SHELL\.map\(\(url\) => new Request\(url, \{ cache: "reload" \}\)\)\)/);
  });
});

describe("os ícones", () => {
  it("o favicon.ico tem 16, 32 e 48 px", () => {
    const ico = ler("public/favicon.ico");
    expect(ico.readUInt16LE(2)).toBe(1); // tipo ícone
    const total = ico.readUInt16LE(4);
    const lados = Array.from({ length: total }, (_, i) => ico[6 + i * 16]);
    expect(lados).toEqual([16, 32, 48]);
    for (let i = 0; i < total; i++) {
      const tamanho = ico.readUInt32LE(6 + i * 16 + 8);
      const inicio = ico.readUInt32LE(6 + i * 16 + 12);
      expect(ladosDoPng(ico.subarray(inicio, inicio + tamanho))).toEqual([lados[i], lados[i]]);
    }
  });

  // Tipo de cor do PNG (byte 25): 2 é sem transparência; 6 tem os cantos transparentes.
  it.each([
    ["public/apple-touch-icon.png", 180, 2, "navy até a borda: o iPhone arredonda"],
    ["public/pwa-192.png", 192, 6, "cantos transparentes"],
    ["public/pwa-512.png", 512, 6, "cantos transparentes"],
    ["public/pwa-maskable-512.png", 512, 2, "navy até a borda: o Android recorta"],
  ])("%s tem %i px (%s)", (arquivo, lado, cor) => {
    const dados = ler(arquivo);
    expect(ladosDoPng(dados)).toEqual([lado, lado]);
    expect(dados[25]).toBe(cor);
  });

  it("o ícone vetorial é o VIA do kit em branco sobre o navy", () => {
    const svg = texto("public/pwa-icon.svg");
    const doKit = [...texto("public/brand/icon.svg").matchAll(/<path d="([^"]+)"/g)].map((m) => m[1]);
    expect([...svg.matchAll(/<path d="([^"]+)"/g)].map((m) => m[1])).toEqual(doKit);
    expect(svg).toMatch(/<rect [^>]*fill="#0A1F3B"/);
    expect(svg).toMatch(/fill="#FFFFFF"/);
  });

  it("o manifest aponta os ícones e fala português", () => {
    const manifest = JSON.parse(texto("public/manifest.webmanifest"));
    expect(manifest.description).toBe(DESCRICAO);
    expect(manifest.lang).toBe("pt-BR");
    type Icone = { src: string; purpose: string; sizes: string };
    expect(manifest.icons.map((i: Icone) => [i.src, i.purpose])).toEqual([
      ["/pwa-192.png", "any"],
      ["/pwa-512.png", "any"],
      ["/pwa-maskable-512.png", "maskable"],
      ["/pwa-icon.svg", "any"],
    ]);
    // O tamanho declarado é o do arquivo.
    for (const i of manifest.icons as Icone[]) {
      if (!i.src.endsWith(".png")) continue;
      const [l, a] = ladosDoPng(ler(`public${i.src}`));
      expect(i.sizes, i.src).toBe(`${l}x${a}`);
    }
  });
});
