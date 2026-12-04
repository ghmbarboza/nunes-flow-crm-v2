import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { Deal } from "@/hooks/useDeals";
import {
  avisoDoNegocio, filtrarNegocios, noQuadro, opcoesDeResponsavel, responsavelDoFiltro, resumoDosNegocios,
  resumoDosTotais,
} from "./negocios";

function negocio(p: Partial<Deal> & { id: string }): Deal {
  return {
    title: p.id, value: 100, status: "open", owner_id: null, stage_id: "s1",
    stage: { id: "s1", name: "Proposta", color: "#000", order: 1, pipeline_id: "p1" },
    ...p,
  } as Deal;
}

describe("opcoesDeResponsavel", () => {
  const membros = [
    { id: "u1", full_name: "Carla" },
    { id: "u2", full_name: "bruno" },
    { id: "u3", full_name: "Álvaro" },
  ];

  it("você primeiro, com '(você)', e os outros em ordem alfabética (sem ligar para acento e maiúscula)", () => {
    expect(opcoesDeResponsavel(membros, "u1").map((o) => o.rotulo)).toEqual(["Carla (você)", "Álvaro", "bruno"]);
  });

  it("quem não está na equipe (ou sem sessão) só vê a ordem alfabética", () => {
    expect(opcoesDeResponsavel(membros, null).map((o) => o.rotulo)).toEqual(["Álvaro", "bruno", "Carla"]);
  });
});

describe("filtrarNegocios", () => {
  const deals = [
    negocio({ id: "a", owner_id: "u1", status: "won" }),
    negocio({ id: "b", owner_id: "u2", stage_id: "s2" }),
    negocio({ id: "c", owner_id: "u1" }),
  ];
  const ids = (l: Deal[]) => l.map((d) => d.id);

  it("o responsável vale no Kanban; etapa e status, não", () => {
    expect(ids(filtrarNegocios(deals, { responsavel: "u1", etapa: "s2", status: "open" }, "kanban"))).toEqual(["a", "c"]);
  });

  it("na Lista, os três juntos", () => {
    expect(ids(filtrarNegocios(deals, { responsavel: "u1", etapa: "s1", status: "open" }, "lista"))).toEqual(["c"]);
    expect(ids(filtrarNegocios(deals, { responsavel: "todos", etapa: "s2", status: "todos" }, "lista"))).toEqual(["b"]);
  });
});

describe("resumoDosNegocios", () => {
  it("conta só os em aberto e soma o valor deles", () => {
    const resumo = resumoDosNegocios([
      negocio({ id: "a", value: 1000 }),
      negocio({ id: "b", value: 500, status: "won" }),
      negocio({ id: "c", value: 250.5 }),
    ]);
    expect(resumo).toMatch(/^2 em aberto · R\$\s?1\.250,50$/);
  });

  it("com o status ganho ou perdido, conta esses, no singular e no plural", () => {
    const lista = [
      negocio({ id: "a", value: 1000 }),
      negocio({ id: "b", value: 500, status: "won" }),
      negocio({ id: "c", value: 300, status: "lost" }),
      negocio({ id: "d", value: 200, status: "lost" }),
    ];
    expect(resumoDosNegocios(lista, "won")).toMatch(/^1 ganho · R\$\s?500,00$/);
    expect(resumoDosNegocios(lista, "lost")).toMatch(/^2 perdidos · R\$\s?500,00$/);
    expect(resumoDosNegocios(lista, "open")).toMatch(/^1 em aberto · R\$\s?1\.000,00$/);
    expect(resumoDosNegocios([negocio({ id: "e", status: "won" }), negocio({ id: "f", status: "won" })], "won")).toMatch(/^2 ganhos/);
    expect(resumoDosNegocios([negocio({ id: "g", status: "lost" })], "lost")).toMatch(/^1 perdido ·/);
  });
});

describe("resumoDosTotais", () => {
  it("a mesma forma do resumo da Lista, no singular e no plural", () => {
    expect(resumoDosTotais(2, 1250.5)).toBe(resumoDosNegocios([negocio({ id: "a", value: 1000 }), negocio({ id: "b", value: 250.5 })]));
    expect(resumoDosTotais(1, 100)).toMatch(/^1 em aberto · R\$\s?100,00$/);
    expect(resumoDosTotais(0, 0)).toMatch(/^0 em aberto · R\$\s?0,00$/);
    expect(resumoDosTotais(1500, 10)).toMatch(/^1\.500 em aberto/);
  });
});

describe("noQuadro", () => {
  const regra = { etapaIds: ["s1", "s2"], responsavel: null };
  it("em aberto, numa etapa deste funil e no filtro de responsável", () => {
    expect(noQuadro(negocio({ id: "a" }), regra)).toBe(true);
    expect(noQuadro(negocio({ id: "b", status: "won" }), regra)).toBe(false);
    expect(noQuadro(negocio({ id: "c", status: "lost" }), regra)).toBe(false);
    expect(noQuadro(negocio({ id: "d", stage_id: "s9" }), regra)).toBe(false);
    expect(noQuadro(negocio({ id: "e", stage_id: null }), regra)).toBe(false);
    expect(noQuadro(negocio({ id: "f", owner_id: "u1" }), { ...regra, responsavel: "u1" })).toBe(true);
    expect(noQuadro(negocio({ id: "g", owner_id: "u2" }), { ...regra, responsavel: "u1" })).toBe(false);
  });
});

describe("responsavelDoFiltro", () => {
  it("\"todos\" (a equipe toda) vira null; um responsável fica como está", () => {
    expect(responsavelDoFiltro("todos")).toBeNull();
    expect(responsavelDoFiltro("u1")).toBe("u1");
  });
});

describe("avisoDoNegocio", () => {
  const funis = { funilId: "p1", padraoId: "p1", funis: [{ id: "p1", name: "Vendas" }, { id: "p2", name: "Parcerias" }] };
  const outroFunil = negocio({ id: "x", stage: { id: "s9", name: "Conversa", color: "#000", order: 1, pipeline_id: "p2" } });

  it("de outro funil, diz qual", () => {
    expect(avisoDoNegocio(outroFunil, { id: "x", criado: true, desde: 0 }, funis)).toBe("Negócio criado no funil Parcerias.");
    expect(avisoDoNegocio(outroFunil, { id: "x", criado: false, desde: 0 }, funis)).toBe("Negócio salvo no funil Parcerias.");
  });

  it("sem etapa, é do funil padrão: se a tela está em outro, diz o padrão", () => {
    const semEtapa = negocio({ id: "y", stage: null, stage_id: null });
    expect(avisoDoNegocio(semEtapa, { id: "y", criado: true, desde: 0 }, { ...funis, funilId: "p2" })).toBe(
      "Negócio criado no funil Vendas.",
    );
  });

  it("escondido pelo filtro, diz que foi o filtro", () => {
    const aqui = negocio({ id: "z" });
    expect(avisoDoNegocio(aqui, { id: "z", criado: true, desde: 0 }, funis)).toBe(
      "Negócio criado. Ele não aparece com o filtro de agora.",
    );
    expect(avisoDoNegocio(aqui, { id: "z", criado: false, desde: 0 }, funis)).toBe("Negócio salvo. Ele saiu do filtro de agora.");
  });

  it("nem na lista: só o que foi feito", () => {
    expect(avisoDoNegocio(null, { id: "?", criado: true, desde: 0 }, funis)).toBe("Negócio criado.");
    expect(avisoDoNegocio(null, { id: "?", criado: false, desde: 0 }, funis)).toBe("Negócio salvo.");
  });
});

describe("DealsKanban.module.css", () => {
  const css = readFileSync(resolve(__dirname, "DealsKanban.module.css"), "utf8");
  const celular = css.slice(css.indexOf("@media (max-width: 899px)"));

  it("no celular, uma coluna por vez, com encaixe ao rolar", () => {
    expect(celular).toMatch(/\.quadro \{[^}]*scroll-snap-type: x mandatory;/);
    expect(celular).toMatch(/\.coluna \{[^}]*width: 85%;[^}]*scroll-snap-align: start;/);
  });

  it("o quadro rola de lado no computador, com colunas de largura fixa", () => {
    expect(css).toMatch(/\.quadro \{[^}]*overflow-x: auto;/);
    expect(css).toMatch(/\.coluna \{[^}]*flex: none;[^}]*width: 18rem;/);
  });

  it("o quadro tem a altura medida, e cada coluna rola por dentro com o topo parado", () => {
    expect(css).toMatch(/\.quadro \{[^}]*height: var\(--altura-do-quadro, [^)]+\);/);
    expect(css).toMatch(/\.coluna \{[^}]*min-height: 0;/);
    expect(css).toMatch(/\.topo \{[^}]*flex: none;/);
    expect(css).toMatch(/\.total \{[^}]*flex: none;/);
    // O overscroll (só no computador) é conferido no DealsKanban.test.tsx.
    expect(css).toMatch(/\.rolagem \{[^}]*flex: 1;[^}]*min-height: 0;[^}]*overflow-y: auto;/);
  });
});
