import { describe, expect, it } from "vitest";
import {
  AREAS_DO_MODELO,
  AREA_FIXA,
  ERRO_ETAPA_LONGA,
  ERRO_ETAPA_SEM_NOME,
  ERRO_MUITAS_ETAPAS,
  ERRO_POUCAS_ETAPAS,
  MAX_TEXTO_LIVRE,
  MOTIVO_FUNIL_COM_NEGOCIOS,
  MOTIVO_FUNIL_EM_CONFIGURACOES,
  OBJETIVOS,
  alternarArea,
  areasDoMais,
  erroEtapaRepetida,
  fecharModelo,
  funilDaPrevia,
  lerModelo,
  limparEtapas,
  limparTextoLivre,
  mesmasEtapas,
  montarModelo,
  objetivoDe,
  ordenarObjetivos,
  principalValido,
  problemaNasEtapas,
  type ModeloDoCRM,
} from "./modeloDoCRM";

const MODELO: ModeloDoCRM = {
  versao: 1,
  objetivos: ["vender", "numeros"],
  principal: "vender",
  texto_livre: "quero parar de perder cliente",
  areas: ["dashboard", "negocios", "contatos"],
  abre_em: "negocios",
  aprovado_em: "2026-11-10T18:00:00.000Z",
  aprovado_por: "u1",
};

describe("OBJETIVOS", () => {
  it("são os quatro, com título e frase sem travessão, e cada um abre na primeira área dele", () => {
    expect(OBJETIVOS.map((o) => o.id)).toEqual(["vender", "atender", "produtos", "numeros"]);
    for (const o of OBJETIVOS) {
      expect(o.titulo.length).toBeGreaterThan(5);
      expect(`${o.titulo} ${o.frase}`).not.toMatch(/—/);
      expect(o.areas[0]).toBe(o.abreEm);
      expect(new Set(o.areas).size).toBe(o.areas.length);
      for (const a of o.areas) expect(AREAS_DO_MODELO).toContain(a);
    }
  });

  it("o mapa aprovado: a tela que abre e o menu de cada objetivo", () => {
    expect(objetivoDe("vender").areas).toEqual(["negocios", "contatos", "empresas", "tarefas", "whatsapp", "dashboard"]);
    expect(objetivoDe("atender").areas).toEqual(["whatsapp", "contatos", "tarefas", "agenda", "dashboard"]);
    expect(objetivoDe("produtos").areas).toEqual(["produtos", "contatos", "negocios", "whatsapp"]);
    expect(objetivoDe("numeros").areas).toEqual(["dashboard", "metas", "negocios", "contatos"]);
    expect(OBJETIVOS.map((o) => o.abreEm)).toEqual(["negocios", "whatsapp", "produtos", "dashboard"]);
  });
});

describe("ordenarObjetivos e principalValido", () => {
  it("ordena pela lista e tira o repetido", () => {
    expect(ordenarObjetivos(["numeros", "vender", "numeros"])).toEqual(["vender", "numeros"]);
    expect(ordenarObjetivos([])).toEqual([]);
  });

  it("o principal vale se estiver marcado; senão, o primeiro marcado; sem marcado, null", () => {
    expect(principalValido(["vender", "numeros"], "numeros")).toBe("numeros");
    expect(principalValido(["numeros", "atender"], "vender")).toBe("atender");
    expect(principalValido(["produtos"], null)).toBe("produtos");
    expect(principalValido([], "vender")).toBeNull();
  });
});

describe("montarModelo", () => {
  it("um objetivo só: o Dashboard, o menu e a tela dele", () => {
    expect(montarModelo(["atender"], "atender")).toEqual({
      areas: ["dashboard", "whatsapp", "contatos", "tarefas", "agenda"],
      abre_em: "whatsapp",
    });
  });

  it("mais de um: o principal decide a tela e a ordem; os outros somam o que falta", () => {
    expect(montarModelo(["vender", "produtos"], "produtos")).toEqual({
      areas: ["dashboard", "produtos", "contatos", "negocios", "whatsapp", "empresas", "tarefas"],
      abre_em: "produtos",
    });
    const tudo = montarModelo(["vender", "atender", "produtos", "numeros"], "numeros");
    expect(tudo.abre_em).toBe("dashboard");
    expect(tudo.areas.slice(0, 4)).toEqual(["dashboard", "metas", "negocios", "contatos"]);
    expect(new Set(tudo.areas).size).toBe(tudo.areas.length);
    // Email e Voz não entram por objetivo nenhum: ficam no "Mais".
    expect(areasDoMais(tudo.areas)).toEqual(["email", "voz"]);
  });

  it("o principal entra mesmo fora da lista de marcados, logo depois do Dashboard", () => {
    expect(montarModelo([], "vender").abre_em).toBe("negocios");
    expect(montarModelo(["numeros"], "vender").areas.slice(0, 2)).toEqual(["dashboard", "negocios"]);
  });

  it.each(OBJETIVOS.map((o) => o.id))("objetivo %s: o Dashboard em primeiro, uma vez só, e a tela que abre continua a do objetivo", (id) => {
    const menu = montarModelo([id], id);
    expect(menu.areas[0]).toBe(AREA_FIXA);
    expect(menu.areas.filter((a) => a === AREA_FIXA)).toHaveLength(1);
    expect(menu.abre_em).toBe(objetivoDe(id).abreEm);
  });
});

describe("alternarArea e areasDoMais", () => {
  const base = { areas: ["dashboard", "negocios", "contatos"] as ModeloDoCRM["areas"], abre_em: "negocios" as const };

  it("ligar põe no fim, uma vez só", () => {
    expect(alternarArea(base, "agenda", true)).toEqual({ areas: ["dashboard", "negocios", "contatos", "agenda"], abre_em: "negocios" });
    expect(alternarArea(base, "contatos", true)).toBe(base);
  });

  it("desligar tira; desligar a que abre primeiro passa a vez à primeira que sobrar, o Dashboard", () => {
    expect(alternarArea(base, "contatos", false)).toEqual({ areas: ["dashboard", "negocios"], abre_em: "negocios" });
    expect(alternarArea(base, "negocios", false)).toEqual({ areas: ["dashboard", "contatos"], abre_em: "dashboard" });
    expect(alternarArea(base, "voz", false)).toBe(base);
  });

  it("o Dashboard não desliga, com ou sem o menu de referência", () => {
    expect(alternarArea(base, "dashboard", false)).toBe(base);
    expect(alternarArea(base, "dashboard", false, montarModelo(["vender"], "vender"))).toBe(base);
    const comDashboardAbrindo = { areas: ["dashboard", "metas"] as ModeloDoCRM["areas"], abre_em: "dashboard" as const };
    expect(alternarArea(comDashboardAbrindo, "dashboard", false)).toBe(comDashboardAbrindo);
  });

  it("qualquer mudança deixa o Dashboard em primeiro, mesmo num menu que veio sem ele", () => {
    const semDashboard = { areas: ["negocios", "contatos"] as ModeloDoCRM["areas"], abre_em: "negocios" as const };
    expect(alternarArea(semDashboard, "agenda", true)).toEqual({ areas: ["dashboard", "negocios", "contatos", "agenda"], abre_em: "negocios" });
    expect(alternarArea(semDashboard, "dashboard", true)).toEqual({ areas: ["dashboard", "negocios", "contatos"], abre_em: "negocios" });
    const noFim = { areas: ["negocios", "contatos", "dashboard"] as ModeloDoCRM["areas"], abre_em: "negocios" as const };
    expect(alternarArea(noFim, "contatos", false)).toEqual({ areas: ["dashboard", "negocios"], abre_em: "negocios" });
  });

  it("a última área além do Dashboard desliga: o menu fica só com o Dashboard, que passa a abrir", () => {
    const uma = { areas: ["whatsapp"] as ModeloDoCRM["areas"], abre_em: "whatsapp" as const };
    expect(alternarArea(uma, "whatsapp", false)).toEqual({ areas: ["dashboard"], abre_em: "dashboard" });
    const comDashboard = { areas: ["dashboard", "whatsapp"] as ModeloDoCRM["areas"], abre_em: "whatsapp" as const };
    expect(alternarArea(comDashboard, "whatsapp", false)).toEqual({ areas: ["dashboard"], abre_em: "dashboard" });
  });

  describe("com o menu de referência (o que as regras montaram)", () => {
    const montado = montarModelo(["vender"], "vender");

    it("desligar e religar a tela que abre primeiro devolve o lugar e a vez", () => {
      const sem = alternarArea(montado, "negocios", false, montado);
      expect(sem).toEqual({ areas: ["dashboard", "contatos", "empresas", "tarefas", "whatsapp"], abre_em: "dashboard" });
      expect(alternarArea(sem, "negocios", true, montado)).toEqual(montado);
    });

    it("religar uma área do meio devolve o lugar dela, sem mexer em quem abre primeiro", () => {
      const sem = alternarArea(montado, "tarefas", false, montado);
      expect(alternarArea(sem, "tarefas", true, montado)).toEqual(montado);
    });

    it("sem a tela que as regras abrem, abre a primeira do menu (o Dashboard), qualquer que seja a ordem dos cliques", () => {
      // Desliga negócios e contatos, religa contatos: a vez é de quem está em primeiro.
      let menu = alternarArea(montado, "negocios", false, montado);
      menu = alternarArea(menu, "contatos", false, montado);
      expect(menu.abre_em).toBe("dashboard");
      menu = alternarArea(menu, "contatos", true, montado);
      expect(menu).toEqual({ areas: ["dashboard", "contatos", "empresas", "tarefas", "whatsapp"], abre_em: "dashboard" });
      // Com a tela das regras de volta, a vez volta para ela.
      expect(alternarArea(menu, "negocios", true, montado)).toEqual(montado);
    });

    it("áreas que as regras não dão vão depois das outras, na ordem do menu de sempre, seja qual for a ordem em que foram ligadas", () => {
      let menu = alternarArea(montado, "voz", true, montado);
      menu = alternarArea(menu, "agenda", true, montado);
      menu = alternarArea(menu, "contatos", false, montado);
      menu = alternarArea(menu, "contatos", true, montado);
      expect(menu).toEqual({ areas: [...montado.areas, "agenda", "voz"], abre_em: "negocios" });

      let outro = alternarArea(montado, "agenda", true, montado);
      outro = alternarArea(outro, "voz", true, montado);
      expect(outro).toEqual(menu);
    });

    it("sem a referência, ligar continua pondo no fim, na ordem dos cliques", () => {
      let menu = alternarArea(montado, "voz", true);
      menu = alternarArea(menu, "agenda", true);
      expect(menu.areas).toEqual([...montado.areas, "voz", "agenda"]);
    });

    it("o resultado depende só do que está ligado, não do caminho", () => {
      const ligadas: ModeloDoCRM["areas"] = ["dashboard", "tarefas", "negocios"];
      const umCaminho = montado.areas.filter((a) => !ligadas.includes(a)).reduce((m, a) => alternarArea(m, a, false, montado), montado as ReturnType<typeof alternarArea>);
      // Outro caminho: desliga tudo o que dá (sobra uma) e religa na ordem contrária.
      let outro: ReturnType<typeof alternarArea> = montado;
      for (const a of montado.areas) outro = alternarArea(outro, a, false, montado);
      for (const a of [...ligadas].reverse()) outro = alternarArea(outro, a, true, montado);
      for (const a of outro.areas.filter((x) => !ligadas.includes(x))) outro = alternarArea(outro, a, false, montado);
      expect(umCaminho).toEqual({ areas: ["dashboard", "negocios", "tarefas"], abre_em: "negocios" });
      expect(outro).toEqual(umCaminho);
    });

    it("um menu guardado fora da ordem das regras entra na ordem delas na primeira mudança", () => {
      const guardado = { areas: ["voz", "contatos"] as ModeloDoCRM["areas"], abre_em: "voz" as const };
      expect(alternarArea(guardado, "negocios", true, montado)).toEqual({ areas: ["dashboard", "negocios", "contatos", "voz"], abre_em: "negocios" });
      // Sem mudança, fica como veio.
      expect(alternarArea(guardado, "voz", true, montado)).toBe(guardado);
    });

    it("o menu só com o Dashboard fica como está", () => {
      const uma = { areas: ["dashboard"] as ModeloDoCRM["areas"], abre_em: "dashboard" as const };
      expect(alternarArea(uma, "dashboard", false, montado)).toBe(uma);
    });
  });

  it("o Mais é o que o modelo não tem, na ordem do menu de sempre", () => {
    expect(areasDoMais(base.areas)).toEqual(["empresas", "tarefas", "agenda", "produtos", "whatsapp", "email", "voz", "metas"]);
    expect(areasDoMais(AREAS_DO_MODELO)).toEqual([]);
  });

  it("o Mais nunca tem o Dashboard, nem quando o menu veio sem ele", () => {
    expect(areasDoMais(["negocios", "contatos"])).not.toContain(AREA_FIXA);
    expect(areasDoMais([])).toEqual(AREAS_DO_MODELO.filter((a) => a !== AREA_FIXA));
  });
});

describe("lerModelo", () => {
  it("lê o que foi gravado", () => {
    expect(lerModelo(MODELO)).toEqual(MODELO);
    expect(lerModelo(JSON.parse(JSON.stringify(MODELO)))).toEqual(MODELO);
  });

  it("o modelo gravado antes do Dashboard fixo: o Dashboard passa para o primeiro lugar, ou entra se faltava", () => {
    // Como ficava o "Prospectar e vender": o Dashboard no fim.
    const noFim = lerModelo({ ...MODELO, areas: ["negocios", "contatos", "dashboard"] });
    expect(noFim?.areas).toEqual(["dashboard", "negocios", "contatos"]);
    expect(noFim?.abre_em).toBe("negocios");
    // Como ficava o "Produtos": sem o Dashboard.
    const sem = lerModelo({ ...MODELO, objetivos: ["produtos"], principal: "produtos", areas: ["produtos", "contatos", "negocios", "whatsapp"], abre_em: "produtos" });
    expect(sem?.areas).toEqual(["dashboard", "produtos", "contatos", "negocios", "whatsapp"]);
    expect(sem?.abre_em).toBe("produtos");
  });

  it("o modelo gravado com a área que saiu do menu (lead-scoring) lê sem ela", () => {
    // A pontuação saiu do menu e foi para Contatos e Configurações: a área antiga não volta.
    expect(AREAS_DO_MODELO).not.toContain("lead-scoring");
    const antigo = {
      ...MODELO,
      areas: ["dashboard", "negocios", "contatos", "empresas", "tarefas", "whatsapp", "lead-scoring"],
      abre_em: "negocios",
    };
    const lido = lerModelo(antigo);
    expect(lido?.areas).toEqual(["dashboard", "negocios", "contatos", "empresas", "tarefas", "whatsapp"]);
    expect(lido?.abre_em).toBe("negocios");
    expect(areasDoMais(lido!.areas)).not.toContain("lead-scoring");
  });

  it("o modelo gravado que abria em lead-scoring abre na primeira área que sobrou", () => {
    const lido = lerModelo({ ...MODELO, areas: ["lead-scoring", "metas", "contatos"], abre_em: "lead-scoring" });
    expect(lido?.areas).toEqual(["dashboard", "metas", "contatos"]);
    expect(lido?.abre_em).toBe("dashboard");
    // Só com a área que saiu, não sobra área válida: vira "sem modelo", e o menu é o de sempre.
    expect(lerModelo({ ...MODELO, areas: ["lead-scoring"], abre_em: "lead-scoring" })).toBeNull();
  });

  it("o que não é um modelo desta versão vira null, sem lançar", () => {
    for (const valor of [null, undefined, "", "x", 3, true, [], [MODELO], {}, { ...MODELO, versao: 2 }, { ...MODELO, versao: "1" }]) {
      expect(lerModelo(valor)).toBeNull();
    }
  });

  it("um valor que lança ao ser lido também vira null", () => {
    const hostil = Object.defineProperty({ versao: 1 }, "objetivos", {
      enumerable: true,
      get() {
        throw new Error("não me leia");
      },
    });
    expect(lerModelo(hostil)).toBeNull();
    expect(lerModelo(new Proxy({}, { get() { throw new Error("nem eu"); } }))).toBeNull();
  });

  it("sem objetivo válido ou sem área válida, null", () => {
    expect(lerModelo({ ...MODELO, objetivos: [] })).toBeNull();
    expect(lerModelo({ ...MODELO, objetivos: ["outro"] })).toBeNull();
    expect(lerModelo({ ...MODELO, objetivos: "vender" })).toBeNull();
    expect(lerModelo({ ...MODELO, areas: [] })).toBeNull();
    expect(lerModelo({ ...MODELO, areas: ["configuracoes", "ajuda", "nao-existe"] })).toBeNull();
  });

  it("ignora o que não conhece e conserta o que dá", () => {
    const lido = lerModelo({
      versao: 1,
      objetivos: ["numeros", "xpto", "vender", "numeros"],
      principal: "atender",
      texto_livre: 42,
      areas: ["contatos", "ajuda", "contatos", "negocios", 7],
      abre_em: "voz",
      aprovado_em: null,
      aprovado_por: "",
      sobra: "ignorada",
    });
    expect(lido).toEqual({
      versao: 1,
      objetivos: ["vender", "numeros"],
      principal: "vender",
      texto_livre: "",
      areas: ["dashboard", "contatos", "negocios"],
      // A tela gravada não está no menu: abre a primeira dele, o Dashboard.
      abre_em: "dashboard",
      aprovado_em: "",
      aprovado_por: null,
    });
  });

  it("corta o texto livre no limite", () => {
    const longo = "a".repeat(MAX_TEXTO_LIVRE + 50);
    expect(lerModelo({ ...MODELO, texto_livre: `  ${longo}  ` })?.texto_livre).toHaveLength(MAX_TEXTO_LIVRE);
  });

  it("o texto livre sai como o banco aceita: sem emoji cortado no meio e sem caractere nulo", () => {
    // O emoji cai bem no limite: o corte levaria só a primeira metade do par, e o jsonb recusa.
    const noLimite = `${"a".repeat(MAX_TEXTO_LIVRE - 1)}😀`;
    const cortado = limparTextoLivre(noLimite);
    expect(cortado).toBe("a".repeat(MAX_TEXTO_LIVRE - 1));
    expect(() => encodeURIComponent(cortado)).not.toThrow();
    // Inteiro, o emoji fica.
    expect(limparTextoLivre("vender mais 😀")).toBe("vender mais 😀");
    expect(limparTextoLivre("a\u0000b")).toBe("ab");
    // Metades soltas (texto colado estragado) saem; o que sobra não ganha espaço nas pontas.
    expect(limparTextoLivre("oi \ud83d")).toBe("oi");
    expect(limparTextoLivre("\ude00 oi")).toBe("oi");
    expect(lerModelo({ ...MODELO, texto_livre: noLimite })?.texto_livre).toBe("a".repeat(MAX_TEXTO_LIVRE - 1));
  });
});

describe("fecharModelo", () => {
  it("carimba quem e quando, e o resultado se lê de volta igual", () => {
    const agora = new Date("2026-11-10T19:30:00.000Z");
    const modelo = fecharModelo(
      { objetivos: ["numeros", "vender"], principal: "vender", texto_livre: " oi ", areas: ["negocios", "contatos"], abre_em: "negocios" },
      "u9",
      agora,
    );
    expect(modelo).toEqual({
      versao: 1,
      objetivos: ["vender", "numeros"],
      principal: "vender",
      texto_livre: "oi",
      areas: ["dashboard", "negocios", "contatos"],
      abre_em: "negocios",
      aprovado_em: "2026-11-10T19:30:00.000Z",
      aprovado_por: "u9",
    });
    expect(lerModelo(JSON.parse(JSON.stringify(modelo)))).toEqual(modelo);
  });

  it("cabe no limite da coluna (8000 bytes), no pior caso", () => {
    // O pior texto é o de caractere de controle: 6 bytes cada no JSON e no texto do jsonb.
    const pior = fecharModelo(
      {
        objetivos: OBJETIVOS.map((o) => o.id),
        principal: "numeros",
        texto_livre: "\u0001".repeat(MAX_TEXTO_LIVRE),
        areas: [...AREAS_DO_MODELO],
        abre_em: "voz",
      },
      "00000000-0000-0000-0000-000000000000",
    );
    expect(pior.texto_livre).toHaveLength(MAX_TEXTO_LIVRE);
    // O texto do jsonb tem uns espaços a mais que o JSON do app (menos de 100 bytes).
    expect(new TextEncoder().encode(JSON.stringify(pior)).length).toBeLessThan(8000 - 100);
  });

  it("rascunho sem objetivo ou sem área é erro de quem chamou", () => {
    expect(() => fecharModelo({ objetivos: [], principal: "vender", texto_livre: "", areas: ["negocios"], abre_em: "negocios" }, null)).toThrow();
    expect(() => fecharModelo({ objetivos: ["vender"], principal: "vender", texto_livre: "", areas: [], abre_em: "negocios" }, null)).toThrow();
  });
});

describe("etapas do funil", () => {
  it("limpa o espaço sobrando", () => {
    expect(limparEtapas(["  Lead ", "Em   negociação"])).toEqual(["Lead", "Em negociação"]);
  });

  it("diz o que impede de aplicar, na ordem em que a pessoa resolve", () => {
    expect(problemaNasEtapas(["Lead", "Proposta"])).toBeNull();
    expect(problemaNasEtapas(["Lead", "  "])).toBe(ERRO_ETAPA_SEM_NOME);
    expect(problemaNasEtapas(["Lead", "x".repeat(41)])).toBe(ERRO_ETAPA_LONGA);
    expect(problemaNasEtapas(["Lead", "Proposta", "lead"])).toBe(erroEtapaRepetida("lead"));
    expect(problemaNasEtapas(["Lead"])).toBe(ERRO_POUCAS_ETAPAS);
    expect(problemaNasEtapas([])).toBe(ERRO_POUCAS_ETAPAS);
    expect(problemaNasEtapas(Array.from({ length: 13 }, (_, i) => `Etapa ${i + 1}`))).toBe(ERRO_MUITAS_ETAPAS);
    expect(problemaNasEtapas(Array.from({ length: 12 }, (_, i) => `Etapa ${i + 1}`))).toBeNull();
  });

  it("compara as etapas na ordem, sem contar o espaço sobrando", () => {
    expect(mesmasEtapas(["Lead", "Proposta"], [" Lead", "Proposta "])).toBe(true);
    expect(mesmasEtapas(["Lead", "Proposta"], ["Proposta", "Lead"])).toBe(false);
    expect(mesmasEtapas(["Lead"], ["Lead", "Proposta"])).toBe(false);
    expect(mesmasEtapas(["Lead"], ["lead"])).toBe(false);
  });
});

describe("onde o funil se ajusta", () => {
  it("os avisos apontam para Configurações › Funil, o item próprio do funil", () => {
    for (const texto of [MOTIVO_FUNIL_COM_NEGOCIOS, MOTIVO_FUNIL_EM_CONFIGURACOES]) {
      expect(texto).toContain("Configurações › Funil.");
      expect(texto).not.toContain("Automações");
    }
  });
});

describe("funilDaPrevia", () => {
  const doSetor = ["Prospecção", "Proposta", "Fechamento"];
  const atuais = ["Novo", "Em andamento", "Ganho"];

  it("empresa com negócios: o funil atual, sem edição e com o motivo", () => {
    expect(funilDaPrevia({ etapasDoSetor: doSetor, etapasAtuais: atuais, negocios: 3, jaTratado: false })).toEqual({
      etapas: atuais,
      editavel: false,
      motivo: MOTIVO_FUNIL_COM_NEGOCIOS,
    });
    // Mesmo já tratado, com negócio não se mexe aqui.
    expect(funilDaPrevia({ etapasDoSetor: doSetor, etapasAtuais: atuais, negocios: 1, jaTratado: true }).editavel).toBe(false);
  });

  it("sem negócios, na primeira vez: parte do funil do setor", () => {
    expect(funilDaPrevia({ etapasDoSetor: doSetor, etapasAtuais: atuais, negocios: 0, jaTratado: false })).toEqual({
      etapas: doSetor,
      editavel: true,
    });
  });

  it("sem negócios e com o funil já tratado: parte do funil atual", () => {
    expect(funilDaPrevia({ etapasDoSetor: doSetor, etapasAtuais: atuais, negocios: 0, jaTratado: true })).toEqual({
      etapas: atuais,
      editavel: true,
    });
  });

  it("sem etapa nenhuma no banco, vale o funil do setor", () => {
    expect(funilDaPrevia({ etapasDoSetor: doSetor, etapasAtuais: [], negocios: 0, jaTratado: true }).etapas).toEqual(doSetor);
    expect(funilDaPrevia({ etapasDoSetor: doSetor, etapasAtuais: [" "], negocios: 2, jaTratado: false }).etapas).toEqual(doSetor);
  });
});
