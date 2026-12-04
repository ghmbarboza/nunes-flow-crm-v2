import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * O hover dos botões secundários (outline e ghost do shadcn) e o destaque dos itens
 * de lista e menu usam `bg-accent` com `text-accent-foreground`. Em 16/11 o `accent`
 * do Tailwind apontava para um navy e o `--accent-foreground` do `:root` estava
 * declarado duas vezes (a segunda, branca, vencia): onde o fundo ou o texto não
 * trocava, o texto sumia. Estes testes leem o CSS e o Tailwind de verdade.
 */
const raiz = resolve(__dirname, "../..");
const ler = (caminho: string) => readFileSync(resolve(raiz, caminho), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

const indexCss = ler("src/index.css");
const jornadaCss = ler("src/styles/jornada.css");
const tailwind = ler("tailwind.config.ts");

/**
 * O corpo do bloco que abre com `seletor {` e guarda os tokens do shadcn (o que tem
 * `--primary:`). O mesmo seletor abre outros blocos antes, sem tokens.
 */
function bloco(css: string, seletor: string): string {
  let inicio = css.indexOf(`${seletor} {`);
  while (inicio >= 0) {
    const corpo = css.slice(inicio, css.indexOf("\n}", inicio));
    if (corpo.includes("--primary:")) return corpo;
    inicio = css.indexOf(`${seletor} {`, inicio + 1);
  }
  throw new Error(`sem o bloco de tokens em ${seletor}`);
}

/** Os valores de uma variável dentro de um bloco (mais de um é declaração duplicada). */
const valores = (corpo: string, nome: string) =>
  [...corpo.matchAll(new RegExp(`${nome}:\\s*([^;]+);`, "g"))].map((m) => m[1].trim());

function rgbDeHsl(hsl: string): [number, number, number] {
  const [h, s, l] = hsl.replace(/%/g, "").split(/\s+/).map(Number);
  const S = s / 100;
  const L = l / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = S * Math.min(L, 1 - L);
  const f = (n: number) => L - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)].map((v) => Math.round(v * 255)) as [number, number, number];
}

function contraste(a: [number, number, number], b: [number, number, number]): number {
  const lum = ([r, g, bl]: [number, number, number]) => {
    const c = [r, g, bl].map((v) => {
      const x = v / 255;
      return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const [claro, escuro] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (claro + 0.05) / (escuro + 0.05);
}

describe("o hover dos botões secundários e dos itens de lista e menu", () => {
  it("o Tailwind pinta o bg-accent com o --accent, e não com o navy do --accent-primary", () => {
    const accent = tailwind.slice(tailwind.indexOf("accent: {"), tailwind.indexOf("}", tailwind.indexOf("accent: {")));
    expect(accent).toMatch(/DEFAULT:\s*"hsl\(var\(--accent\)\)"/);
    expect(accent).toMatch(/foreground:\s*"hsl\(var\(--accent-foreground\)\)"/);
  });

  for (const [onde, corpo] of [
    [":root", bloco(indexCss, ":root")],
    ["[data-identidade='via']", bloco(jornadaCss, "[data-identidade='via']")],
  ] as const) {
    it(`${onde}: um par só de --accent e --accent-foreground, claro com texto navy, legível (4,5:1 ou mais)`, () => {
      const fundo = valores(corpo, "--accent");
      const texto = valores(corpo, "--accent-foreground");
      expect(fundo).toHaveLength(1);
      expect(texto).toHaveLength(1);
      const corFundo = rgbDeHsl(fundo[0]);
      const corTexto = rgbDeHsl(texto[0]);
      // Fundo claro (o hover não vira um bloco escuro) e texto escuro.
      expect(Math.min(...corFundo)).toBeGreaterThan(200);
      expect(Math.max(...corTexto)).toBeLessThan(80);
      expect(contraste(corFundo, corTexto)).toBeGreaterThanOrEqual(4.5);
    });
  }

  it("o index.css declara o par uma vez no claro e uma no escuro (nenhuma outra declaração vence)", () => {
    expect(valores(indexCss, "--accent")).toHaveLength(2);
    expect(valores(indexCss, "--accent-foreground")).toHaveLength(2);
  });

  it("no tema escuro o par também é legível: fundo escuro com texto claro", () => {
    const escuro = bloco(indexCss, ".dark");
    const corFundo = rgbDeHsl(valores(escuro, "--accent")[0]);
    const corTexto = rgbDeHsl(valores(escuro, "--accent-foreground")[0]);
    expect(Math.max(...corFundo)).toBeLessThan(80);
    expect(contraste(corFundo, corTexto)).toBeGreaterThanOrEqual(4.5);
  });

  it("o item em destaque das listas e dos menus ganha a barra navy à esquerda (o foco do teclado fica visível)", () => {
    const i = indexCss.indexOf("[data-highlighted]");
    expect(i).toBeGreaterThanOrEqual(0);
    const regra = indexCss.slice(indexCss.lastIndexOf("\n", i), indexCss.indexOf("}", i));
    for (const papel of ["option", "menuitem", "menuitemcheckbox", "menuitemradio"]) expect(regra).toContain(`'${papel}'`);
    expect(regra).toContain("[cmdk-item][data-selected='true']");
    expect(regra).toMatch(/box-shadow:\s*inset 3px 0 0 hsl\(var\(--primary\)\)/);
  });

  it("o selo do admin em Usuários continua navy: usa o primary, e não o accent", () => {
    const usuarios = ler("src/components/settings/TeamSettings.tsx");
    expect(usuarios).toMatch(/r === "admin" \? "bg-primary text-primary-foreground"/);
  });

  it("a destrutiva pressionada dentro de diálogo escurece, numa regra depois da que clareia fora dele", () => {
    const botao = ler("src/components/via/Botao.module.css");
    const fora = botao.indexOf(".botao[data-variante='perigo']:active:not(:disabled, [aria-busy])");
    const dentro = botao.indexOf(
      ":where([role='dialog'], [role='alertdialog']) .botao[data-variante='perigo']:active:not(:disabled, [aria-busy])",
    );
    expect(fora).toBeGreaterThanOrEqual(0);
    expect(dentro).toBeGreaterThan(fora);
    const corpo = botao.slice(dentro, botao.indexOf("}", dentro));
    expect(corpo).toMatch(/background:\s*color-mix\(in srgb, var\(--via-erro\) \d+%, var\(--via-tinta\) \d+%\)/);
  });

  it("as telas Seus dados e Canal do onboarding não fixam o fundo do botão de contorno (o hover aparece)", () => {
    for (const arquivo of ["src/components/setup/dados/TelaDados.module.css", "src/components/setup/telas/Canal.module.css"]) {
      const css = ler(arquivo);
      const regra = css.slice(css.indexOf(".formulario :global(button[class*='border-input'])"));
      const corpo = regra.slice(0, regra.indexOf("}"));
      expect(corpo, arquivo).toContain("border-color");
      expect(corpo, arquivo).not.toMatch(/background/);
    }
  });
});
