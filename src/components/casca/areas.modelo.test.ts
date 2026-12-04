import { describe, expect, it } from "vitest";
import { AREAS_DO_MODELO, OBJETIVOS, fecharModelo, montarModelo, type ModeloDoCRM, type ObjetivoId } from "@/lib/modeloDoCRM";
import { AREAS, GRUPOS, caminhoInicial, menuDaEmpresa, rotuloNoDock } from "./areas";

function modelo(objetivos: ObjetivoId[], principal: ObjetivoId, mudar: Partial<ModeloDoCRM> = {}): ModeloDoCRM {
  return { ...fecharModelo({ objetivos, principal, texto_livre: "", ...montarModelo(objetivos, principal) }, "u1"), ...mudar };
}

const ids = (areas: { id: string }[]) => areas.map((a) => a.id);

describe("as áreas do modelo e as do menu", () => {
  it("são as mesmas, na mesma ordem (menos o rodapé)", () => {
    expect([...AREAS_DO_MODELO]).toEqual(AREAS.filter((a) => a.grupo !== "rodape").map((a) => a.id));
  });

  it("a ordem do menu: o Dashboard, Vendas, Atendimento, Análises e o rodapé", () => {
    expect(AREAS.map((a) => a.id)).toEqual([
      "dashboard",
      "negocios",
      "contatos",
      "empresas",
      "tarefas",
      "agenda",
      "produtos",
      "whatsapp",
      "email",
      "voz",
      "metas",
      "configuracoes",
      "ajuda",
    ]);
    expect(GRUPOS.map((g) => [g.id, g.titulo])).toEqual([
      ["inicio", null],
      ["vendas", "Vendas"],
      ["atendimento", "Atendimento"],
      ["analises", "Análises"],
    ]);
  });
});

describe("menuDaEmpresa sem modelo", () => {
  it("o Dashboard sozinho no topo, sem título; depois Vendas, Atendimento e Análises; o Dashboard na entrada", () => {
    const menu = menuDaEmpresa(true, null);
    expect(menu.blocos.map((b) => [b.id, b.titulo, ids(b.areas)])).toEqual([
      ["inicio", null, ["dashboard"]],
      ["vendas", "Vendas", ["negocios", "contatos", "empresas", "tarefas", "agenda", "produtos"]],
      ["atendimento", "Atendimento", ["whatsapp", "email", "voz"]],
      ["analises", "Análises", ["metas"]],
    ]);
    expect(menu.blocos.flatMap((b) => ids(b.areas))).toEqual([...AREAS_DO_MODELO]);
    expect(ids(menu.rodape)).toEqual(["configuracoes", "ajuda"]);
    // O Dashboard também abre o dock do celular.
    expect(ids(menu.dock)).toEqual(["dashboard", "negocios", "contatos", "whatsapp"]);
    expect(menu.inicio.id).toBe("dashboard");
    expect(caminhoInicial(null)).toBe("/dashboard");
  });

  it("quem é da equipe não vê Configurações", () => {
    expect(ids(menuDaEmpresa(false, null).rodape)).toEqual(["ajuda"]);
  });
});

describe("menuDaEmpresa com modelo", () => {
  it("põe as áreas do modelo em “Seu CRM”, na ordem dele, e o resto em “Mais”, sem sumir nenhuma", () => {
    const menu = menuDaEmpresa(true, modelo(["atender"], "atender"));
    expect(menu.blocos.map((b) => [b.id, b.titulo])).toEqual([
      ["seu-crm", "Seu CRM"],
      ["mais", "Mais"],
    ]);
    expect(ids(menu.blocos[0].areas)).toEqual(["dashboard", "whatsapp", "contatos", "tarefas", "agenda"]);
    expect(ids(menu.blocos[1].areas)).toEqual(["negocios", "empresas", "produtos", "email", "voz", "metas"]);
    expect(menu.blocos.flatMap((b) => ids(b.areas)).sort()).toEqual([...AREAS_DO_MODELO].sort());
    expect(ids(menu.rodape)).toEqual(["configuracoes", "ajuda"]);
  });

  it.each(OBJETIVOS.map((o) => o.id))("objetivo %s: o Dashboard vem em primeiro no Seu CRM e no dock, uma vez só", (objetivo) => {
    const menu = menuDaEmpresa(false, modelo([objetivo], objetivo));
    expect(menu.blocos[0].id).toBe("seu-crm");
    expect(menu.blocos[0].areas[0].id).toBe("dashboard");
    expect(menu.dock[0].id).toBe("dashboard");
    expect(menu.blocos.flatMap((b) => ids(b.areas)).filter((id) => id === "dashboard")).toHaveLength(1);
  });

  it("modelo gravado sem o Dashboard, ou com ele no fim: o Dashboard entra em primeiro, e a entrada continua a do modelo", () => {
    const sem = menuDaEmpresa(false, { areas: ["produtos", "contatos", "negocios", "whatsapp"], abre_em: "produtos" });
    expect(ids(sem.blocos[0].areas)).toEqual(["dashboard", "produtos", "contatos", "negocios", "whatsapp"]);
    expect(ids(sem.dock)).toEqual(["dashboard", "produtos", "contatos", "negocios"]);
    expect(sem.blocos[1].areas.some((a) => a.id === "dashboard")).toBe(false);
    expect(sem.inicio.id).toBe("produtos");

    const noFim = menuDaEmpresa(false, { areas: ["negocios", "contatos", "dashboard"], abre_em: "negocios" });
    expect(ids(noFim.blocos[0].areas)).toEqual(["dashboard", "negocios", "contatos"]);
    expect(noFim.inicio.id).toBe("negocios");
  });

  it("o dock são as quatro primeiras do Seu CRM, e a entrada é a tela do modelo", () => {
    const m = modelo(["vender"], "vender");
    const menu = menuDaEmpresa(false, m);
    expect(ids(menu.dock)).toEqual(["dashboard", "negocios", "contatos", "empresas"]);
    expect(menu.inicio.id).toBe("negocios");
    expect(caminhoInicial(m)).toBe("/deals");
    expect(caminhoInicial(modelo(["produtos"], "produtos"))).toBe("/products");
    expect(caminhoInicial(modelo(["numeros"], "numeros"))).toBe("/dashboard");
  });

  it("modelo com menos de quatro áreas: o dock completa com as primeiras do Mais", () => {
    const menu = menuDaEmpresa(false, modelo(["atender"], "atender", { areas: ["whatsapp"], abre_em: "whatsapp" }));
    expect(ids(menu.dock)).toEqual(["dashboard", "whatsapp", "negocios", "contatos"]);
  });

  it("modelo com todas as áreas: não sobra grupo Mais", () => {
    const menu = menuDaEmpresa(true, modelo(["vender"], "vender", { areas: [...AREAS_DO_MODELO], abre_em: "contatos" }));
    expect(menu.blocos.map((b) => b.id)).toEqual(["seu-crm"]);
    expect(menu.inicio.id).toBe("contatos");
  });

  it("quem é da equipe vê o mesmo menu do modelo, sem Configurações", () => {
    const m = modelo(["vender", "numeros"], "numeros");
    expect(menuDaEmpresa(false, m).blocos).toEqual(menuDaEmpresa(true, m).blocos);
    expect(ids(menuDaEmpresa(false, m).rodape)).toEqual(["ajuda"]);
  });

  it("a tela inicial que não está entre as áreas cai na primeira do Seu CRM, o Dashboard", () => {
    const torto = { ...modelo(["vender"], "vender"), abre_em: "voz" } as ModeloDoCRM;
    expect(menuDaEmpresa(true, torto).inicio.id).toBe("dashboard");
  });

  it("modelo sem nenhuma área conhecida é o menu sem modelo", () => {
    expect(menuDaEmpresa(true, { areas: [], abre_em: "negocios" })).toEqual(menuDaEmpresa(true, null));
  });
});

describe("rotuloNoDock", () => {
  const dashboard = AREAS.find((a) => a.id === "dashboard")!;
  const conversas = AREAS.find((a) => a.id === "whatsapp")!;

  it("o Dashboard é “Início” enquanto abre primeiro, e “Dashboard” quando o modelo abre em outra tela", () => {
    expect(rotuloNoDock(dashboard, menuDaEmpresa(true, null))).toBe("Início");
    expect(rotuloNoDock(dashboard, menuDaEmpresa(true, modelo(["numeros"], "numeros")))).toBe("Início");
    expect(rotuloNoDock(dashboard, menuDaEmpresa(true, modelo(["atender"], "atender")))).toBe("Dashboard");
  });

  it("as outras áreas levam o rótulo curto de sempre", () => {
    expect(rotuloNoDock(conversas, menuDaEmpresa(true, modelo(["atender"], "atender")))).toBe("Conversas");
  });
});
