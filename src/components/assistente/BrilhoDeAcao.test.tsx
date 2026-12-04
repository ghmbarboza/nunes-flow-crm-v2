import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const estado = vi.hoisted(() => ({ agindo: false }));
vi.mock("@/components/assistente/AssistenteContext", () => ({ useAssistente: () => ({ agindo: estado.agindo }) }));

import { BrilhoDeAcao } from "./BrilhoDeAcao";

// O jsdom não aplica o CSS: as regras são lidas como texto (sem os comentários).
const css = readFileSync(resolve(__dirname, "BrilhoDeAcao.module.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
function regra(seletor: string): string {
  const i = css.indexOf(`${seletor} {`);
  if (i < 0) throw new Error(`sem a regra ${seletor}`);
  return css.slice(i, css.indexOf("}", i));
}

describe("BrilhoDeAcao", () => {
  it("é decorativo e segue o agindo do contexto", () => {
    const { rerender } = render(<BrilhoDeAcao />);
    const brilho = screen.getByTestId("assistente-brilho");
    expect(brilho).toHaveAttribute("aria-hidden", "true");
    expect(brilho).toHaveAttribute("data-ativo", "false");
    estado.agindo = true;
    rerender(<BrilhoDeAcao />);
    expect(brilho).toHaveAttribute("data-ativo", "true");
    estado.agindo = false;
  });
});

describe("o CSS segue a referência", () => {
  it("sem blur e sem backdrop-filter", () => {
    expect(css).not.toMatch(/backdrop-filter/);
    expect(css).not.toMatch(/blur/);
  });

  it("acima de tudo e sem bloquear clique", () => {
    const r = regra(".brilho");
    expect(r).toMatch(/position: fixed;/);
    expect(r).toMatch(/inset: 0;/);
    expect(r).toMatch(/z-index: 9999;/);
    expect(r).toMatch(/pointer-events: none;/);
    expect(r).toMatch(/opacity: 0;/);
    expect(r).toMatch(/transition: opacity 300ms ease;/);
  });

  it("usa o ciano da identidade", () => {
    expect(regra(".brilho")).toMatch(/--brilho: var\(--via-ciano\);/);
    expect(regra(".brilho::before")).toMatch(/color-mix\(in srgb, var\(--brilho\) 70%, transparent\)/);
  });

  it("liga pela opacidade e respira só na opacidade", () => {
    expect(regra('.brilho[data-ativo="true"]')).toMatch(/opacity: 1;/);
    expect(regra('.brilho[data-ativo="true"]::before')).toMatch(/animation: respira 2\.4s ease-in-out infinite;/);
    const i = css.indexOf("@keyframes respira {");
    expect(i).toBeGreaterThanOrEqual(0);
    const quadros = css.slice(i, css.indexOf("@media", i));
    const propriedades = [...quadros.matchAll(/([a-z-]+):/g)].map((m) => m[1]);
    expect(propriedades.length).toBeGreaterThan(0);
    expect(new Set(propriedades)).toEqual(new Set(["opacity"]));
  });

  it("com movimento reduzido, não respira", () => {
    const i = css.indexOf("@media (prefers-reduced-motion: reduce)");
    expect(i).toBeGreaterThanOrEqual(0);
    expect(css.slice(i)).toMatch(/\.brilho\[data-ativo="true"\]::before \{\s*animation: none;/);
  });
});
