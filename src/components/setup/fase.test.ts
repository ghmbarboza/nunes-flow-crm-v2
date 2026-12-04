import { describe, expect, it } from "vitest";
import { FASES, PASSOS_DO_ONBOARDING, faseAnterior, faseInicial, ondeParou, proximaFase } from "./fase";

const NEGOCIO = ["voce", "empresa", "publico"];
/** O que aprovar o modelo grava: a etapa do funil e a marca. */
const MODELO = ["pipeline", "modelo"];
/** A conversa inteira da ordem antiga (antes do CRM planejado). */
const CONVERSA_ANTIGA = ["voce", "empresa", "publico", "ia", "pipeline"];

const abre = (completed_steps: string[], current_step = "dados") => faseInicial({ completed_steps, current_step });

describe("FASES", () => {
  it("segue a ordem da jornada: assistente, negócio, modelo, dados, atendente, canal, preparo (a chave não é fase)", () => {
    expect(FASES).toEqual(["despertar", "conversa", "modelo", "dados", "atendente", "canal", "preparando"]);
  });
});

describe("faseInicial", () => {
  it("começo do zero abre no despertar", () => {
    expect(abre([])).toBe("despertar");
    expect(abre([], "voce")).toBe("despertar");
    expect(faseInicial({ completed_steps: null as unknown as string[], current_step: "voce" })).toBe("despertar");
  });

  it("o Refazer (só a marca do funil sobra) também abre no despertar", () => {
    expect(abre(["funil:planilha"])).toBe("despertar");
  });

  it("quem parou na antiga tela da chave (nada da conversa feito) abre no despertar, e dele vai à conversa", () => {
    // A tela da chave não deixava marca: o progresso fica como o do começo.
    for (const atual of ["dados", "voce", "chave"]) {
      const fase = abre([], atual);
      expect(fase).toBe("despertar");
      expect(FASES).toContain(fase);
      expect(proximaFase(fase, [])).toBe("conversa");
    }
    // A marca do funil também não muda nada.
    expect(abre(["funil:planilha"], "voce")).toBe("despertar");
  });

  it("nunca abre numa fase que não existe", () => {
    const casos: Array<[string[], string]> = [
      [[], "dados"],
      [[], "chave"],
      [["voce"], "empresa"],
      [NEGOCIO, "ia"],
      [[...NEGOCIO, ...MODELO], "canal"],
      [[...NEGOCIO, ...MODELO, "dados"], "voce"],
      [[...NEGOCIO, ...MODELO, "dados", "ia"], "pipeline"],
      [[...NEGOCIO, ...MODELO, "dados", "ia", "canal"], "voz"],
      [["concluido"], "concluido"],
    ];
    for (const [feitos, atual] of casos) expect(FASES).toContain(abre(feitos, atual));
  });

  it("negócio pela metade abre na conversa, sem a apresentação de novo", () => {
    expect(abre(["voce"], "empresa")).toBe("conversa");
    expect(abre(["voce", "empresa"], "publico")).toBe("conversa");
    expect(abre(["pulado:voce"], "empresa")).toBe("conversa");
  });

  it("negócio fechado, sem o modelo: abre no modelo", () => {
    expect(abre(NEGOCIO, "ia")).toBe("modelo");
    expect(abre(["pulado:voce", "pulado:empresa", "pulado:publico"], "ia")).toBe("modelo");
  });

  it("a etapa do funil fechada sem a marca não fecha o modelo", () => {
    expect(abre([...NEGOCIO, "pipeline"], "canal")).toBe("modelo");
    expect(abre([...NEGOCIO, "pulado:pipeline"], "canal")).toBe("modelo");
  });

  it("modelo aprovado: abre nos dados", () => {
    expect(abre([...NEGOCIO, ...MODELO], "canal")).toBe("dados");
    expect(abre([...NEGOCIO, ...MODELO, "funil:planilha"], "canal")).toBe("dados");
  });

  it("dados trazidos ou pulados: abre na atendente", () => {
    expect(abre([...NEGOCIO, ...MODELO, "dados"], "voce")).toBe("atendente");
    expect(abre([...NEGOCIO, ...MODELO, "pulado:dados"], "voce")).toBe("atendente");
  });

  it("atendente escrita ou deixada para depois: abre no canal", () => {
    expect(abre([...NEGOCIO, ...MODELO, "dados", "ia"], "pipeline")).toBe("canal");
    expect(abre([...NEGOCIO, ...MODELO, "pulado:dados", "pulado:ia"], "pipeline")).toBe("canal");
  });

  it("tudo fechado abre no preparo", () => {
    expect(abre([...NEGOCIO, ...MODELO, "dados", "ia", "canal"], "voz")).toBe("preparando");
    expect(abre([...NEGOCIO, ...MODELO, "pulado:dados", "ia", "pulado:canal"], "voz")).toBe("preparando");
  });

  it("progresso parado em voz, e-mail, kit ou concluído abre no preparo, antes de olhar o resto", () => {
    for (const passo of ["voz", "email", "kit", "concluido"]) {
      expect(abre([], passo)).toBe("preparando");
    }
    expect(abre(["concluido"], "voce")).toBe("preparando");
    expect(abre(["canal", ...CONVERSA_ANTIGA, "pulado:voz"], "email")).toBe("preparando");
    expect(abre(["pulado:kit"])).toBe("preparando");
  });

  it("voz com o canal fechado é só quem acabou de passar pelo canal: decide o resto", () => {
    expect(abre(["dados", "canal"], "voz")).toBe("despertar");
    expect(abre(["dados", "pulado:canal", "voce"], "voz")).toBe("conversa");
    expect(abre([...NEGOCIO, ...MODELO, "dados", "canal"], "voz")).toBe("atendente");
  });

  describe("conta que começou na ordem antiga (dados primeiro, sem o modelo)", () => {
    it("só os dados feitos: a assistente se apresenta", () => {
      expect(abre(["dados"], "voce")).toBe("despertar");
      expect(abre(["pulado:dados", "funil:pipedrive"], "voce")).toBe("despertar");
    });

    it("conversa antiga pela metade: volta à conversa", () => {
      expect(abre(["dados", "voce", "empresa"], "publico")).toBe("conversa");
      expect(abre(["canal", "voce"], "empresa")).toBe("conversa");
    });

    it("conversa antiga toda feita: vê o modelo uma vez e segue de onde estava", () => {
      const noCanal = ["dados", ...CONVERSA_ANTIGA];
      expect(abre(noCanal, "canal")).toBe("modelo");
      expect(proximaFase("modelo", noCanal)).toBe("canal");
      expect(abre([...noCanal, "modelo"], "canal")).toBe("canal");

      const noPreparo = ["pulado:dados", ...CONVERSA_ANTIGA, "pulado:canal"];
      expect(abre(noPreparo, "canal")).toBe("modelo");
      expect(proximaFase("modelo", noPreparo)).toBe("preparando");
    });

    it("negócio feito e atendente ainda não: modelo, e depois a atendente", () => {
      const feitos = ["dados", ...NEGOCIO];
      expect(abre(feitos, "ia")).toBe("modelo");
      expect(proximaFase("modelo", feitos)).toBe("atendente");
    });
  });
});

describe("proximaFase", () => {
  it("do zero: despertar → conversa → modelo → dados → atendente → canal → preparo → fim", () => {
    expect(proximaFase("despertar", [])).toBe("conversa");
    expect(proximaFase("conversa", [])).toBe("modelo");
    expect(proximaFase("modelo", [])).toBe("dados");
    expect(proximaFase("dados", [])).toBe("atendente");
    expect(proximaFase("atendente", [])).toBe("canal");
    expect(proximaFase("canal", [])).toBe("preparando");
    expect(proximaFase("preparando", [])).toBeNull();
    expect(proximaFase("conversa", null)).toBe("modelo");
  });

  it("o despertar vai direto à conversa, com ou sem a chave da Anthropic: ela não é uma fase", () => {
    expect(proximaFase("despertar", [])).toBe("conversa");
    expect(proximaFase("despertar", null)).toBe("conversa");
    expect(FASES).not.toContain("chave");
  });

  it("cada fase leva a uma fase que existe (ou ao fim, depois do preparo)", () => {
    for (const fase of FASES) {
      const proxima = proximaFase(fase, []);
      if (fase === "preparando") expect(proxima).toBeNull();
      else expect(FASES).toContain(proxima);
    }
  });

  it("não depende da marca da própria fase (que pode não ter chegado ao cache)", () => {
    expect(proximaFase("conversa", [])).toBe("modelo");
    expect(proximaFase("modelo", NEGOCIO)).toBe("dados");
    expect(proximaFase("dados", [...NEGOCIO, ...MODELO])).toBe("atendente");
    expect(proximaFase("canal", CONVERSA_ANTIGA)).toBe("preparando");
  });

  it("pula o que já está fechado adiante", () => {
    expect(proximaFase("conversa", ["modelo"])).toBe("dados");
    expect(proximaFase("conversa", ["modelo", "dados"])).toBe("atendente");
    expect(proximaFase("conversa", ["modelo", "pulado:dados", "ia"])).toBe("canal");
    expect(proximaFase("conversa", ["modelo", "dados", "pulado:ia", "pulado:canal"])).toBe("preparando");
    expect(proximaFase("dados", ["ia"])).toBe("canal");
    expect(proximaFase("atendente", ["canal"])).toBe("preparando");
  });

  it("depois do despertar, segue para a primeira fase aberta", () => {
    expect(proximaFase("despertar", NEGOCIO)).toBe("modelo");
    expect(proximaFase("despertar", [...NEGOCIO, ...MODELO])).toBe("dados");
  });
});

describe("faseAnterior", () => {
  it("do passo 2 ao 6, a fase de antes na trilha; o despertar e o preparo não voltam", () => {
    expect(faseAnterior("despertar")).toBeNull();
    expect(faseAnterior("conversa")).toBe("despertar");
    expect(faseAnterior("modelo")).toBe("conversa");
    expect(faseAnterior("dados")).toBe("modelo");
    expect(faseAnterior("atendente")).toBe("dados");
    expect(faseAnterior("canal")).toBe("atendente");
    expect(faseAnterior("preparando")).toBeNull();
  });
});

describe("ondeParou", () => {
  const parou = (completed_steps: string[], current_step = "dados") => ondeParou({ completed_steps, current_step });

  it("nada respondido: passo 1 de 7, Assistente", () => {
    expect(parou([], "voce")).toEqual({ fase: "despertar", numero: 1, total: 7, rotulo: "Assistente" });
    // Progresso sem lista nenhuma conta como vazio.
    expect(ondeParou({ completed_steps: null as unknown as string[], current_step: null as unknown as string })).toEqual({
      fase: "despertar", numero: 1, total: 7, rotulo: "Assistente",
    });
  });

  it("o negócio aberto: passo 2, Seu negócio", () => {
    expect(parou(["voce"], "empresa")).toEqual({ fase: "conversa", numero: 2, total: 7, rotulo: "Seu negócio" });
  });

  it("o negócio fechado, sem o modelo: passo 3, Seu CRM", () => {
    expect(parou(NEGOCIO, "ia")).toMatchObject({ fase: "modelo", numero: 3, rotulo: "Seu CRM" });
  });

  it("dados abertos: passo 4, Seus dados", () => {
    expect(parou([...NEGOCIO, ...MODELO], "canal")).toEqual({ fase: "dados", numero: 4, total: 7, rotulo: "Seus dados" });
  });

  it("etapa pulada conta como fechada: segue para o passo de depois", () => {
    expect(parou([...NEGOCIO, ...MODELO, "pulado:dados"], "voce")).toMatchObject({ numero: 5, rotulo: "Atendente" });
    expect(parou([...NEGOCIO, ...MODELO, "dados", "pulado:ia"], "pipeline")).toMatchObject({ numero: 6, rotulo: "Canal" });
  });

  it("tudo fechado sem concluir: passo 7 de 7, Plataforma", () => {
    expect(parou([...NEGOCIO, ...MODELO, "dados", "ia", "canal"], "voz")).toEqual({
      fase: "preparando", numero: 7, total: 7, rotulo: "Plataforma",
    });
  });

  it("concluído ou parado nos extras: passo 7, Plataforma", () => {
    expect(parou(["concluido"], "concluido")).toMatchObject({ numero: 7, rotulo: "Plataforma" });
    expect(parou([], "email")).toMatchObject({ numero: 7, rotulo: "Plataforma" });
    expect(parou(["pulado:kit"])).toMatchObject({ numero: 7, rotulo: "Plataforma" });
  });

  it("progresso na ordem antiga: o mesmo passo em que o onboarding abriria", () => {
    expect(parou(["dados"], "voce")).toMatchObject({ fase: "despertar", numero: 1 });
    expect(parou(["dados", ...CONVERSA_ANTIGA], "canal")).toMatchObject({ fase: "modelo", numero: 3, rotulo: "Seu CRM" });
  });

  it("o número é a posição da fase de faseInicial na lista dos passos, em todos os casos", () => {
    const casos: Array<[string[], string]> = [
      [[], "voce"],
      [["voce"], "empresa"],
      [NEGOCIO, "ia"],
      [[...NEGOCIO, ...MODELO], "canal"],
      [[...NEGOCIO, ...MODELO, "dados"], "voce"],
      [[...NEGOCIO, ...MODELO, "dados", "ia"], "pipeline"],
      [[...NEGOCIO, ...MODELO, "dados", "ia", "canal"], "voz"],
    ];
    const numeros = casos.map(([feitos, atual]) => {
      const o = parou(feitos, atual);
      expect(o.fase).toBe(faseInicial({ completed_steps: feitos, current_step: atual }));
      expect(PASSOS_DO_ONBOARDING[o.numero - 1].fase).toBe(o.fase);
      return o.numero;
    });
    expect(numeros).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });
});

describe("PASSOS_DO_ONBOARDING", () => {
  it("os 7 passos, um por fase, na ordem das fases", () => {
    expect(PASSOS_DO_ONBOARDING.map((p) => p.fase)).toEqual([...FASES]);
    expect(PASSOS_DO_ONBOARDING.map((p) => p.rotulo)).toEqual([
      "Assistente", "Seu negócio", "Seu CRM", "Seus dados", "Atendente", "Canal", "Plataforma",
    ]);
  });
});
