import { describe, expect, it } from "vitest";
import { parseCsv } from "@/lib/csv";
import { identificarPlanilha, type ImportKind } from "@/lib/importacao";
import { MODELOS_DA_PLANILHA, csvDoModelo, ordemDosModelos } from "@/lib/planilhaModelo";

const BOM = String.fromCharCode(0xfeff);
const TODOS: ImportKind[] = ["contacts", "companies", "deals", "activities"];
const DO_ONBOARDING: ImportKind[] = ["contacts", "companies", "deals"];

describe("os modelos da planilha", () => {
  // O modelo preenchido tem de subir sem acerto: o tipo e cada coluna são reconhecidos sozinhos.
  for (const tipos of [TODOS, DO_ONBOARDING]) {
    for (const tipo of tipos) {
      it(`${tipo} (com ${tipos.length} tipos oferecidos): o importador reconhece o tipo e cada coluna`, () => {
        const { colunas } = MODELOS_DA_PLANILHA[tipo];
        const lida = identificarPlanilha(colunas.map((c) => c.nome), tipos);
        expect(lida.kind).toBe(tipo);
        colunas.forEach((c, i) => expect([c.nome, lida.mapping[i]]).toEqual([c.nome, c.campo]));
      });
    }
  }

  it("cada modelo tem o seu arquivo, colunas sem repetir e um exemplo em cada coluna", () => {
    expect(Object.fromEntries(TODOS.map((t) => [t, MODELOS_DA_PLANILHA[t].arquivo]))).toEqual({
      contacts: "modelo-contatos.csv", companies: "modelo-empresas.csv", deals: "modelo-negocios.csv", activities: "modelo-atividades.csv",
    });
    for (const t of TODOS) {
      const { tipo, colunas, nota } = MODELOS_DA_PLANILHA[t];
      expect(tipo).toBe(t);
      expect(nota.trim()).not.toBe("");
      expect(new Set(colunas.map((c) => c.nome)).size).toBe(colunas.length);
      expect(new Set(colunas.map((c) => c.campo)).size).toBe(colunas.length);
      colunas.forEach((c) => expect(c.exemplo.trim()).not.toBe(""));
    }
  });
});

describe("csvDoModelo", () => {
  it.each(TODOS)("%s: só o cabeçalho, com BOM e ponto e vírgula", (tipo) => {
    const csv = csvDoModelo(tipo);
    const nomes = MODELOS_DA_PLANILHA[tipo].colunas.map((c) => c.nome);
    expect(csv.startsWith(BOM)).toBe(true);
    expect(csv.slice(1)).toBe(nomes.join(";"));
    expect(csv).not.toContain("\n");
  });

  it.each(TODOS)("%s: nenhum exemplo vai no arquivo (nada inventado entra no CRM)", (tipo) => {
    const csv = csvDoModelo(tipo);
    for (const c of MODELOS_DA_PLANILHA[tipo].colunas) expect(csv).not.toContain(c.exemplo);
  });

  it.each(TODOS)("%s: o arquivo baixado volta pelo leitor com os mesmos nomes e sem linhas", (tipo) => {
    const lida = parseCsv(csvDoModelo(tipo));
    expect(lida.headers).toEqual(MODELOS_DA_PLANILHA[tipo].colunas.map((c) => c.nome));
    expect(lida.rows).toEqual([]);
  });
});

describe("ordemDosModelos", () => {
  it("Negócios primeiro, depois Contatos, Empresas e Atividades", () => {
    expect(ordemDosModelos(TODOS)).toEqual(["deals", "contacts", "companies", "activities"]);
  });

  it("só os tipos oferecidos: no onboarding não há Atividades", () => {
    expect(ordemDosModelos(DO_ONBOARDING)).toEqual(["deals", "contacts", "companies"]);
    expect(ordemDosModelos(["companies"])).toEqual(["companies"]);
  });
});
