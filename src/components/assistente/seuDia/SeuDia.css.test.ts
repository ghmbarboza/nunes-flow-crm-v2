import { describe, expect, it } from "vitest";
import { bloco, lerCss } from "@/test/css";

// O jsdom não aplica o CSS: as regras que importam são lidas como texto.
const css = lerCss("components/assistente/seuDia/SeuDia.module.css");

describe("SeuDia.module.css", () => {
  it("só tokens da identidade: nenhuma cor solta e nenhuma variável fora de --via-*", () => {
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(css).not.toMatch(/rgba?\(/);
    for (const [, nome] of css.matchAll(/var\((--[\w-]+)/g)) expect(nome).toMatch(/^--via-/);
  });

  it("o ciano nunca é cor de texto", () => {
    expect(css).not.toMatch(/(^|[^-])color:\s*var\(--via-ciano/m);
  });

  it("alvo de toque de 44 px em tudo o que se toca, também no computador", () => {
    const secao = bloco(css, ".secao");
    expect(secao).toMatch(/--via-controle:\s*44px;/);
    expect(secao).toMatch(/--via-controle-campo:\s*44px;/);
    expect(bloco(css, ".escolha")).toMatch(/min-height:\s*var\(--via-controle\);/);
    expect(bloco(css, ".select")).toMatch(/min-height:\s*var\(--via-controle-campo\);/);
  });

  it("foco visível nas escolhas e no motivo da perda", () => {
    expect(bloco(css, ".escolha:has(:focus-visible)")).toMatch(/box-shadow:\s*var\(--via-anel\);/);
    expect(bloco(css, ".escolha[data-marcado]:has(:focus-visible)")).toMatch(/var\(--via-anel\)/);
    expect(bloco(css, ".select:focus-visible")).toMatch(/box-shadow:\s*var\(--via-anel\);/);
  });

  it("cabe em 390 px: nome e detalhe longos quebram, e os botões descem de linha", () => {
    expect(bloco(css, ".itemTitulo")).toMatch(/overflow-wrap:\s*anywhere;/);
    expect(bloco(css, ".itemDetalhe")).toMatch(/overflow-wrap:\s*anywhere;/);
    expect(bloco(css, ".escolha")).toMatch(/overflow-wrap:\s*anywhere;/);
    expect(bloco(css, ".acoes")).toMatch(/flex-wrap:\s*wrap;/);
    expect(bloco(css, ".escolhas")).toMatch(/flex-wrap:\s*wrap;/);
    expect(bloco(css, ".cartaoAcoes")).toMatch(/flex-wrap:\s*wrap;/);
    expect(bloco(css, ".campo")).toMatch(/grid-template-columns:\s*minmax\(0, 1fr\);/);
  });

  it("o campo do motivo usa 16 px no celular (o iPhone não aproxima a tela)", () => {
    expect(bloco(css, ".select")).toMatch(/font-size:\s*var\(--via-fs-campo\);/);
  });

  it("sem movimento para quem pediu menos movimento", () => {
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\.escolha,\s*\.select \{\s*transition: none;/);
  });

  it("no alto contraste do Windows, o controle nativo aparece no lugar da marca desenhada (que some sem sombra e sem fundo)", () => {
    const inicio = css.indexOf("@media (forced-colors: active)");
    expect(inicio).toBeGreaterThanOrEqual(0);
    const forcadas = css.slice(inicio);
    const nativo = bloco(forcadas, ".nativo");
    expect(nativo).toMatch(/position:\s*static;/);
    expect(nativo).toMatch(/width:\s*auto;/);
    expect(nativo).toMatch(/height:\s*auto;/);
    expect(nativo).toMatch(/opacity:\s*1;/);
    expect(forcadas).toMatch(/^\s*\.bolinha,\s*\.caixinha\s*\{\s*display:\s*none;/m);
  });

  it("o 'Mais N.' da linha é texto de apoio, em navy suave", () => {
    const mais = bloco(css, ".mais");
    expect(mais).toMatch(/color:\s*var\(--via-tinta-2\);/);
    expect(mais).toMatch(/font-size:\s*var\(--via-fs-apoio\);/);
  });
});
