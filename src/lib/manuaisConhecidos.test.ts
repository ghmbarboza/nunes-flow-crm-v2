import { describe, expect, it } from "vitest";
import { normalizarNome, SISTEMAS } from "@/lib/sistemas";
import { linksDoManual, MANUAIS_CONHECIDOS } from "./manuaisConhecidos";

describe("manuais conhecidos", () => {
  it("acha os links pelo nome, do jeito que a pessoa escreve", () => {
    const nuvem = MANUAIS_CONHECIDOS.find((m) => m.nomes.includes("nuvemshop"))!;
    expect(linksDoManual("Nuvemshop")).toEqual(nuvem.links);
    expect(linksDoManual("nuvem shop")).toEqual(nuvem.links);
    expect(linksDoManual("Uso a Nuvemshop na loja.")).toEqual(nuvem.links);
    expect(linksDoManual("HubSpot")).toEqual(["https://developers.hubspot.com/docs/api-reference/latest/crm/objects/contacts/guide"]);
    expect(linksDoManual("RD Station CRM")).toHaveLength(2);
  });

  it("devolve uma cópia: mexer no resultado não muda a lista", () => {
    const links = linksDoManual("asaas");
    links.push("https://exemplo.com");
    expect(linksDoManual("asaas")).toHaveLength(1);
  });

  it("nome desconhecido, vazio ou só um pedaço do nome: vazio", () => {
    expect(linksDoManual("Sistema Inventado")).toEqual([]);
    expect(linksDoManual("")).toEqual([]);
    expect(linksDoManual(null)).toEqual([]);
    expect(linksDoManual(undefined)).toEqual([]);
    // O RD Station Marketing tem outro manual: só "RD Station" não basta.
    expect(linksDoManual("RD Station")).toEqual([]);
  });

  it("tem de 8 a 15 sistemas, cada um com 1 a 3 links em https", () => {
    expect(MANUAIS_CONHECIDOS.length).toBeGreaterThanOrEqual(8);
    expect(MANUAIS_CONHECIDOS.length).toBeLessThanOrEqual(15);
    for (const m of MANUAIS_CONHECIDOS) {
      expect(m.links.length).toBeGreaterThanOrEqual(1);
      expect(m.links.length).toBeLessThanOrEqual(3);
      for (const l of m.links) expect(new URL(l).protocol).toBe("https:");
      expect(m.nomes.length).toBeGreaterThan(0);
    }
  });

  it("os nomes já vêm sem acento e em minúsculas", () => {
    for (const m of MANUAIS_CONHECIDOS) for (const n of m.nomes) expect(normalizarNome(n)).toBe(n);
  });

  it("nenhum sistema do catálogo está na lista", () => {
    const doCatalogo = SISTEMAS.flatMap((s) => [s.id, ...s.apelidos].map(normalizarNome));
    expect(doCatalogo).toEqual(expect.arrayContaining(["bling", "omie", "tiny"]));
    for (const m of MANUAIS_CONHECIDOS) for (const n of m.nomes) expect(doCatalogo).not.toContain(n);
    for (const nome of ["bling", "omie", "tiny"]) expect(linksDoManual(nome)).toEqual([]);
  });

  it("nenhum nome se repete entre sistemas", () => {
    const todos = MANUAIS_CONHECIDOS.flatMap((m) => m.nomes);
    expect(new Set(todos).size).toBe(todos.length);
  });
});
