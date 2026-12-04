import { describe, expect, it } from "vitest";
import { montarPainel } from "@/lib/painel";
import {
  ehResto, moedaCurta, numeroCurto, rotuloDaOrigem, subtituloDoGrafico, textoContra, textoDoPct, textoSemBase,
  unidadeDe, valorCompleto, valorCurto, valorDoEixo,
} from "./formatos";

// O Intl põe espaço sem quebra entre "R$" e o número.
const sp = (t: string) => t.replace(/\u00a0/g, " ");

describe("formatos do painel", () => {
  it("quantidade: inteira abaixo de 10 mil, curta acima", () => {
    expect(numeroCurto(1284)).toBe("1.284");
    expect(sp(numeroCurto(12_900))).toBe("12,9 mil");
  });

  it("moeda: sem centavos, curta de 1 milhão para cima", () => {
    expect(sp(moedaCurta(48_200.4))).toBe("R$ 48.200");
    expect(sp(moedaCurta(1_234_567))).toBe("R$ 1,2 mi");
    expect(sp(valorCompleto("receita", 1_234_567.89))).toBe("R$ 1.234.567,89");
    expect(valorCompleto("leads", 12_900)).toBe("12.900");
  });

  it("valor do cartão e do eixo por métrica", () => {
    expect(valorCurto("leads", 12)).toBe("12");
    expect(sp(valorCurto("receita", 1500))).toBe("R$ 1.500");
    expect(sp(valorDoEixo("receita", 1500))).toBe("R$ 1,5 mil");
    expect(sp(valorDoEixo("receita", 500))).toBe("R$ 500");
    expect(valorDoEixo("conversas", 30)).toBe("30");
  });

  it("unidade no singular e no plural; moeda não tem", () => {
    expect(unidadeDe("leads", 1)).toBe("lead");
    expect(unidadeDe("negocios", 2)).toBe("negócios");
    expect(unidadeDe("receita", 2)).toBe("");
  });

  it("textos da variação", () => {
    expect(textoDoPct(4.5)).toBe("4,5%");
    expect(textoDoPct(32)).toBe("32%");
    expect(textoContra(30)).toBe("vs. 30 dias anteriores");
    expect(textoContra(365)).toBe("vs. ano anterior");
    expect(textoSemBase(7)).toBe("Nada nos 7 dias anteriores");
    expect(textoSemBase(365)).toBe("Nada no ano anterior");
  });

  it("subtítulo do gráfico pelo período", () => {
    const agora = new Date("2026-11-11T15:00:00Z");
    const vazio = { negocios: [], ganhos: [], contatos: [], conversas: [] };
    expect(subtituloDoGrafico(montarPainel(vazio, 30, agora))).toBe("Por dia, nos últimos 30 dias");
    expect(subtituloDoGrafico(montarPainel(vazio, 90, agora))).toBe("Por semana, nos últimos 90 dias");
    expect(subtituloDoGrafico(montarPainel(vazio, 365, agora))).toBe("Por mês, no último ano");
    expect(subtituloDoGrafico(montarPainel(vazio, null, agora))).toBe("Por dia");
    const antigo = { ...vazio, contatos: [{ id: "a", source: null, created_at: "2025-03-10T15:00:00Z" }] };
    expect(subtituloDoGrafico(montarPainel(antigo, null, agora))).toBe("Por mês, desde mar. de 2025");
    const recente = { ...vazio, contatos: [{ id: "a", source: null, created_at: "2026-08-01T15:00:00Z" }] };
    expect(subtituloDoGrafico(montarPainel(recente, null, agora))).toBe("Por semana, desde 1 de ago.");
    const anoPassado = { ...vazio, contatos: [{ id: "a", source: null, created_at: "2025-12-20T15:00:00Z" }] };
    expect(subtituloDoGrafico(montarPainel(anoPassado, null, agora))).toBe("Por mês, desde dez. de 2025");
  });

  it("nome da origem: canal com o nome certo, o resto com a primeira maiúscula", () => {
    expect(rotuloDaOrigem("whatsapp")).toBe("WhatsApp");
    expect(rotuloDaOrigem("indicação")).toBe("Indicação");
    expect(rotuloDaOrigem("Sem origem")).toBe("Sem origem");
    expect(ehResto("Outras origens")).toBe(true);
    expect(ehResto("Sem etapa")).toBe(true);
    expect(ehResto("Site")).toBe(false);
  });
});

describe("textoDaPrevisaoDaIA", () => {
  it("concorda com um negócio só e com vários, e diz quando a previsão nasce", async () => {
    const { textoDaPrevisaoDaIA } = await import("./formatos");
    expect(textoDaPrevisaoDaIA(1, 3)).toContain("1 de 3 negócios abertos já tem previsão.");
    expect(textoDaPrevisaoDaIA(2, 3)).toContain("2 de 3 negócios abertos já têm previsão.");
    expect(textoDaPrevisaoDaIA(2, 3)).toContain("quando o negócio é aberto na tela");
    expect(textoDaPrevisaoDaIA(1, 1)).toContain("1 de 1 negócio aberto já tem previsão.");
  });
});

