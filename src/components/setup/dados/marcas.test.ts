import { describe, expect, it } from "vitest";
import {
  MARCA_DO_MODELO,
  deOndeVeio,
  escolhaDosDados,
  funilDasMarcas,
  juntarMarcas,
  marcaDoFunil,
  marcasDoRefazer,
  modeloFechado,
  crmAprovado,
} from "./marcas";

describe("marcaDoFunil e funilDasMarcas", () => {
  it("a marca grava a origem e volta igual", () => {
    expect(marcaDoFunil("planilha")).toBe("funil:planilha");
    expect(marcaDoFunil("pipedrive")).toBe("funil:pipedrive");
    expect(marcaDoFunil("mantido")).toBe("funil:mantido");
    for (const origem of ["planilha", "mantido", "hubspot", "pipedrive", "rdstation", "agendor", "kommo", "salesforce"] as const) {
      expect(funilDasMarcas(["dados", marcaDoFunil(origem)])).toBe(origem);
    }
  });

  it("sem marca, ou com marca desconhecida, é null", () => {
    expect(funilDasMarcas(null)).toBeNull();
    expect(funilDasMarcas(undefined)).toBeNull();
    expect(funilDasMarcas([])).toBeNull();
    expect(funilDasMarcas(["dados", "voce"])).toBeNull();
    expect(funilDasMarcas(["funil:xyz"])).toBeNull();
    expect(funilDasMarcas(["funil:"])).toBeNull();
  });

  it("se sobrar mais de uma, vale a mais recente (a última)", () => {
    expect(funilDasMarcas(["funil:planilha", "funil:kommo"])).toBe("kommo");
    expect(funilDasMarcas(["funil:planilha", "funil:xyz"])).toBe("planilha");
  });
});

describe("escolhaDosDados", () => {
  it("trazer, zero ou ainda não escolheu", () => {
    expect(escolhaDosDados(["dados"])).toBe("trazer");
    expect(escolhaDosDados(["pulado:dados", "voce"])).toBe("zero");
    expect(escolhaDosDados([])).toBeNull();
    expect(escolhaDosDados(null)).toBeNull();
    expect(escolhaDosDados(["funil:planilha"])).toBeNull();
  });

  it("com as duas marcas, trazer vence", () => {
    expect(escolhaDosDados(["pulado:dados", "dados"])).toBe("trazer");
  });
});

describe("deOndeVeio", () => {
  it("usa o rótulo do CRM, e a planilha é a sua", () => {
    expect(deOndeVeio("pipedrive")).toBe("do Pipedrive");
    expect(deOndeVeio("rdstation")).toBe("do RD Station CRM");
    expect(deOndeVeio("hubspot")).toBe("do HubSpot");
    expect(deOndeVeio("planilha")).toBe("da sua planilha");
  });
});

describe("juntarMarcas", () => {
  it("acrescenta sem repetir", () => {
    expect(juntarMarcas(["voce"], ["dados", "voce"])).toEqual(["voce", "dados"]);
  });

  it("uma marca funil: nova troca a anterior", () => {
    expect(juntarMarcas(["dados", "funil:planilha", "voce"], ["dados", "funil:pipedrive"])).toEqual(["dados", "voce", "funil:pipedrive"]);
  });

  it("sem marca funil: nova, a anterior fica", () => {
    expect(juntarMarcas(["funil:planilha"], ["dados"])).toEqual(["funil:planilha", "dados"]);
  });
});

describe("marcasDoRefazer", () => {
  it("guarda só as marcas funil:", () => {
    expect(marcasDoRefazer(["dados", "funil:mantido", "voce", "canal", "pulado:ia"])).toEqual(["funil:mantido"]);
    expect(marcasDoRefazer(["dados", "pulado:canal"])).toEqual([]);
    expect(marcasDoRefazer(null)).toEqual([]);
  });
});

describe("a marca do modelo", () => {
  it("fecha o passo “Seu CRM” quando está nas marcas", () => {
    expect(MARCA_DO_MODELO).toBe("modelo");
    expect(modeloFechado(["voce", "empresa", "publico", "pipeline", "modelo"])).toBe(true);
    expect(modeloFechado(["voce", "pipeline"])).toBe(false);
    expect(modeloFechado(["pulado:modelo"])).toBe(false);
    expect(modeloFechado(null)).toBe(false);
    expect(modeloFechado(undefined)).toBe(false);
  });

  it("no que a pessoa lê, o CRM conta como aprovado com a marca, ou com o modelo guardado e o funil fechado", () => {
    expect(crmAprovado(["pipeline", "modelo"], false)).toBe(true);
    expect(crmAprovado(["modelo"], true)).toBe(true);
    // Aprovou, e só o último passo falhou: o modelo ficou guardado, e a conversa fechou o funil depois.
    expect(crmAprovado(["voce", "pipeline"], true)).toBe(true);
    expect(crmAprovado(["pulado:pipeline"], true)).toBe(true);
    // Sem modelo guardado, o funil do setor não é o CRM planejado.
    expect(crmAprovado(["voce", "pipeline"], false)).toBe(false);
    // No Refazer o modelo da rodada anterior continua guardado, mas o passo ainda não foi feito.
    expect(crmAprovado(["funil:planilha"], true)).toBe(false);
    expect(crmAprovado(null, true)).toBe(false);
    expect(crmAprovado(undefined, false)).toBe(false);
  });

  it("entra junto das outras sem repetir nem tirar a do funil", () => {
    expect(juntarMarcas(["dados", "funil:planilha"], ["pipeline", "modelo"])).toEqual(["dados", "funil:planilha", "pipeline", "modelo"]);
    expect(juntarMarcas(["modelo"], ["pipeline", "modelo"])).toEqual(["modelo", "pipeline"]);
  });

  it("o Refazer não guarda a marca: o passo reabre", () => {
    expect(marcasDoRefazer(["voce", "pipeline", "modelo", "funil:planilha"])).toEqual(["funil:planilha"]);
  });
});
