// Gera os ícones e a imagem da prévia do link com o VIA do kit (public/brand/icon.svg),
// desenhados pelo Chromium no tamanho exato de cada arquivo.
//
// Uso (na raiz do projeto): node scripts/gerar-icones.cjs
// Precisa do Chromium do Playwright: npx playwright install chromium
//
// Escreve em public/: favicon.ico (16, 32 e 48 px), apple-touch-icon.png, pwa-192.png,
// pwa-512.png, pwa-maskable-512.png, pwa-icon.svg e previa-flow-crm.png. Rode de novo
// se o icon.svg do kit mudar e troque a versão do cache em public/sw.js (e o "?v=" do
// index.html), para quem já tem o app instalado receber os ícones novos.
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

const RAIZ = path.resolve(__dirname, "..");
const PUBLICO = path.join(RAIZ, "public");

// Os três caminhos do kit, lidos do próprio arquivo (nada copiado à mão).
const kit = fs.readFileSync(path.join(PUBLICO, "brand/icon.svg"), "utf8");
const VIA = [...kit.matchAll(/<path d="([^"]+)"/g)].map((m) => m[1]);
if (VIA.length !== 3) throw new Error("O icon.svg do kit mudou: esperava 3 caminhos.");
// A caixa do VIA no kit e a borda esquerda do I (para ajustar ao pixel nos ícones pequenos).
const LARGURA = 107.083;
const ALTURA = 57.0637;
const BORDA_DO_I = 50.633;
const NAVY = "#0A1F3B";
const n = (v) => Number(v.toFixed(3));

/** O VIA branco, com `fracao` da largura de `w`, no centro de um retângulo w × h. */
function via(w, h, fracao, ajustarAoPixel = false) {
  const k = (fracao * w) / LARGURA;
  let tx = w / 2 - (k * LARGURA) / 2;
  let ty = h / 2 - (k * ALTURA) / 2;
  if (ajustarAoPixel) {
    // Na aba, o traço do I tem 1 px ou menos: alinhado à coluna de pixel, ele fica branco
    // em vez de cinza. O alto das letras também cai numa linha inteira.
    const bordaI = tx + k * BORDA_DO_I;
    tx += Math.round(bordaI) - bordaI;
    ty = Math.round(ty);
  }
  return `<g transform="translate(${n(tx)} ${n(ty)}) scale(${n(k)})" fill="#FFFFFF">${VIA.map((d) => `<path d="${d}"/>`).join("")}</g>`;
}

/** Ícone quadrado: `raio` é a fração do lado (0 = navy até a borda). */
function icone(lado, { raio, fracao }) {
  const fundo = raio
    ? `<rect width="${lado}" height="${lado}" rx="${n(raio * lado)}" fill="${NAVY}"/>`
    : `<rect width="${lado}" height="${lado}" fill="${NAVY}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${lado}" height="${lado}" viewBox="0 0 ${lado} ${lado}">${fundo}${via(lado, lado, fracao, lado <= 48)}</svg>`;
}

const PREVIA = { w: 1200, h: 630 };
function previa() {
  const { w, h } = PREVIA;
  // O VIA com 440 px de largura: num recorte quadrado do meio (630 × 630), ele ainda cabe com folga.
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="${NAVY}"/>${via(w, h, 440 / w)}</svg>`;
}

const ABA = [16, 32, 48];
const PNGS = [
  // O iPhone arredonda sozinho: navy até a borda.
  { arquivo: "apple-touch-icon.png", lado: 180, raio: 0, fracao: 0.6 },
  // "any": instalado no computador, aparece como está; cantos transparentes, canto de 30% como o símbolo.
  { arquivo: "pwa-192.png", lado: 192, raio: 0.3, fracao: 0.6 },
  { arquivo: "pwa-512.png", lado: 512, raio: 0.3, fracao: 0.6 },
  // "maskable": o Android recorta (círculo, gota...); o VIA fica dentro da área segura (80% do meio).
  { arquivo: "pwa-maskable-512.png", lado: 512, raio: 0, fracao: 0.5 },
];

/** O .ico com uma entrada PNG por lado (aceito por todo navegador atual). */
function ico(pngs) {
  const cabecalho = Buffer.alloc(6 + 16 * pngs.length);
  cabecalho.writeUInt16LE(0, 0);
  cabecalho.writeUInt16LE(1, 2);
  cabecalho.writeUInt16LE(pngs.length, 4);
  let posicao = cabecalho.length;
  pngs.forEach(({ lado, dados }, i) => {
    const e = 6 + 16 * i;
    cabecalho.writeUInt8(lado, e);
    cabecalho.writeUInt8(lado, e + 1);
    cabecalho.writeUInt16LE(1, e + 4); // planos
    cabecalho.writeUInt16LE(32, e + 6); // bits por pixel
    cabecalho.writeUInt32LE(dados.length, e + 8);
    cabecalho.writeUInt32LE(posicao, e + 12);
    posicao += dados.length;
  });
  return Buffer.concat([cabecalho, ...pngs.map((p) => p.dados)]);
}

async function desenhar(browser, svg, w, h, transparente) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`);
  const dados = await page.screenshot({ omitBackground: transparente, clip: { x: 0, y: 0, width: w, height: h } });
  await page.close();
  return dados;
}

(async () => {
  const browser = await chromium.launch();
  try {
    // A aba: quadrado de canto 30% (o do símbolo), VIA a 78% para as letras se separarem em 16 px.
    const aba = [];
    for (const lado of ABA) aba.push({ lado, dados: await desenhar(browser, icone(lado, { raio: 0.3, fracao: 0.78 }), lado, lado, true) });
    fs.writeFileSync(path.join(PUBLICO, "favicon.ico"), ico(aba));
    for (const p of PNGS) fs.writeFileSync(path.join(PUBLICO, p.arquivo), await desenhar(browser, icone(p.lado, p), p.lado, p.lado, p.raio > 0));
    fs.writeFileSync(path.join(PUBLICO, "previa-flow-crm.png"), await desenhar(browser, previa(), PREVIA.w, PREVIA.h, false));
  } finally {
    await browser.close();
  }
  // O SVG do app (o "any" vetorial), legível e com nome acessível.
  const lado = 512;
  const k = (0.6 * lado) / LARGURA;
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${lado}" height="${lado}" viewBox="0 0 ${lado} ${lado}" role="img" aria-label="Flow CRM, Viver de IA">`,
    `  <!-- O navy da marca (#0A1F3B), em quadrado de canto 30% como o símbolo do app, e o VIA do kit (public/brand/icon.svg) em branco. -->`,
    `  <rect width="${lado}" height="${lado}" rx="${n(0.3 * lado)}" fill="${NAVY}"/>`,
    `  <g transform="translate(${n(lado / 2 - (k * LARGURA) / 2)} ${n(lado / 2 - (k * ALTURA) / 2)}) scale(${n(k)})" fill="#FFFFFF">`,
    ...VIA.map((d) => `    <path d="${d}"/>`),
    `  </g>`,
    `</svg>`,
    ``,
  ].join("\n");
  fs.writeFileSync(path.join(PUBLICO, "pwa-icon.svg"), svg);
  console.log("Ícones e prévia gerados em public/.");
})();
