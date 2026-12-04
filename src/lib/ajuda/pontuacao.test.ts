// A pontuação dos contatos na Central de ajuda e no assistente (os dois leem
// supabase/functions/_shared/ajuda): o nome é "Pontuação", e os links vão para
// Contatos e para Configurações › Pontuação, não para a tela que saiu do menu.
import { describe, expect, it } from "vitest";
import { GUIAS } from "./guias";
import { GLOSSARIO, PROBLEMAS } from "./problemas";

// O que a pessoa lê. As `palavras` ficam de fora: são só para a busca achar o guia pelo nome antigo.
const textosDosGuias = GUIAS.flatMap((g) => [
  g.titulo,
  g.resumo,
  g.paraQue,
  g.onde.rotulo,
  ...g.passos.flatMap((p) => [p.texto, p.link?.rotulo ?? ""]),
  ...(g.dicas ?? []),
]);
const textosDosProblemas = PROBLEMAS.flatMap((p) => [p.sintoma, ...p.causas, ...p.solucao, p.link.rotulo]);
const textosDoGlossario = GLOSSARIO.flatMap((t) => [t.termo, t.definicao]);
const links = [...GUIAS.flatMap((g) => [g.onde.to, ...g.passos.map((p) => p.link?.to ?? "")]), ...PROBLEMAS.map((p) => p.link.to)];

describe("a pontuação na ajuda", () => {
  it("nenhum texto fala em Lead Scoring", () => {
    for (const texto of [...textosDosGuias, ...textosDosProblemas, ...textosDoGlossario]) {
      expect(texto).not.toMatch(/lead\s*scor/i);
    }
  });

  it("nenhum link manda para /lead-scoring", () => {
    expect(links.filter((to) => to.startsWith("/lead-scoring"))).toEqual([]);
  });

  it("o guia de Contatos leva a Contatos por pontuação e às regras, em Configurações › Pontuação", () => {
    const guia = GUIAS.find((g) => g.id === "contatos")!;
    const destinos = guia.passos.map((p) => p.link).filter(Boolean);
    expect(destinos).toContainEqual({ to: "/contacts?ordem=pontuacao", rotulo: "Contatos por pontuação" });
    expect(destinos).toContainEqual({ to: "/settings/pontuacao", rotulo: "Configurações › Pontuação" });
    const textos = guia.passos.map((p) => p.texto).join(" ");
    expect(textos).toContain("Maior pontuação");
    expect(textos).toContain("de onde vieram os pontos");
    // As regras são só do administrador, e a frase não fica pela metade.
    expect(guia.passos).toContainEqual({
      texto: "Quanto vale cada um fica nas regras, só para administrador.",
      link: { to: "/settings/pontuacao", rotulo: "Configurações › Pontuação" },
    });
    // A busca acha o guia pela pontuação e pelo nome antigo.
    for (const palavra of ["pontuação", "pontos", "ordenar", "lead scoring"]) expect(guia.palavras).toContain(palavra);
  });

  it("a pontuação saiu do Dashboard: o guia volta a se chamar Dashboard e não fala dela", () => {
    const guia = GUIAS.find((g) => g.id === "relatorios")!;
    expect(guia.titulo).toBe("Dashboard");
    const textos = [guia.titulo, guia.resumo, ...guia.passos.map((p) => p.texto)].join(" ");
    expect(textos).not.toMatch(/pontua|pontos/i);
    expect(guia.passos.map((p) => p.link?.to)).not.toContain("/settings/pontuacao");
    expect(guia.palavras).not.toMatch(/pontua|scor/i);
  });

  it("o guia de Metas fala do \"...\" do cartão e de quanto falta, não do lápis e da lixeira", () => {
    const textos = GUIAS.find((g) => g.id === "metas")!.passos.map((p) => p.texto).join(" ");
    expect(textos).toContain('No "..." do cartão você edita ou exclui (pede confirmação).');
    expect(textos).toContain("quanto falta no tempo que resta");
    expect(textos).not.toMatch(/lápis|lixeira/);
  });

  it("o glossário explica a Pontuação com o que pontua hoje", () => {
    const termo = GLOSSARIO.find((t) => t.termo === "Pontuação");
    expect(termo?.definicao).toMatch(/mensagens/);
    expect(termo?.definicao).toMatch(/conversas novas/);
    expect(termo?.definicao).toMatch(/IA/);
  });
});
