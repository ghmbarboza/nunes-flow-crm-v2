import { describe, expect, it } from "vitest";
import { BUSINESS_SECTORS } from "@/hooks/useSetup";
import { EXEMPLOS, exemplosDoSetor, type ExemplosDoSetor } from "./exemplos";

const SETORES = BUSINESS_SECTORS.map((s) => s.value);

/** Todo texto de um setor, com o limite de tamanho de cada campo. */
function textos(e: ExemplosDoSetor): { texto: string; max: number }[] {
  return [
    ...e.contatos.flatMap((c) => [{ texto: c.nome, max: 24 }, { texto: c.detalhe, max: 36 }]),
    ...e.empresas.flatMap((c) => [{ texto: c.nome, max: 28 }, { texto: c.detalhe, max: 36 }]),
    ...e.negocios.flatMap((n) => [{ texto: n.titulo, max: 34 }, { texto: n.valor, max: 12 }]),
    ...e.tarefas.flatMap((t) => [{ texto: t.titulo, max: 36 }, { texto: t.quando, max: 16 }]),
    ...e.agenda.flatMap((a) => [{ texto: a.hora, max: 5 }, { texto: a.titulo, max: 36 }]),
    ...e.produtos.flatMap((p) => [{ texto: p.nome, max: 28 }, { texto: p.preco, max: 12 }]),
    ...e.conversas.flatMap((c) => [{ texto: c.nome, max: 24 }, { texto: c.ultima, max: 44 }]),
  ];
}

describe("EXEMPLOS", () => {
  it("tem os 11 setores de BUSINESS_SECTORS", () => {
    expect(SETORES).toHaveLength(11);
    expect(Object.keys(EXEMPLOS).sort()).toEqual([...SETORES].sort());
  });

  describe.each(SETORES)("setor %s", (setor) => {
    const e = EXEMPLOS[setor];

    it("tem as quantidades certas", () => {
      expect(e.contatos).toHaveLength(4);
      expect(e.empresas).toHaveLength(3);
      expect(e.negocios).toHaveLength(4);
      expect(e.tarefas).toHaveLength(3);
      expect(e.agenda).toHaveLength(3);
      expect(e.produtos).toHaveLength(3);
      expect(e.conversas).toHaveLength(3);
    });

    it("respeita tamanho, pontas, travessão e quebra de linha", () => {
      for (const { texto, max } of textos(e)) {
        expect(texto.length, texto).toBeGreaterThan(0);
        expect(texto.length, texto).toBeLessThanOrEqual(max);
        expect(texto, texto).toBe(texto.trim());
        // travessão e meia-risca ficam de fora (a regra é sem travessão)
        expect(texto, texto).not.toMatch(/[—–\n\r]/);
      }
    });

    it("quem conversa está nos contatos (o Email e o WhatsApp da prévia contam com isso)", () => {
      const contatos = e.contatos.map((c) => c.nome);
      for (const c of e.conversas) expect(contatos, c.nome).toContain(c.nome);
    });

    it("tem ao menos uma tarefa para hoje (a lista de Tarefas começa pelo dia de hoje)", () => {
      expect(e.tarefas.some((t) => t.quando.startsWith("Hoje"))).toBe(true);
    });

    it("usa o formato de valor e de hora", () => {
      for (const v of [...e.negocios.map((n) => n.valor), ...e.produtos.map((p) => p.preco)]) {
        expect(v).toMatch(/^R\$ \d{1,3}(\.\d{3})*$/);
      }
      for (const a of e.agenda) expect(a.hora).toMatch(/^\d{2}:\d{2}$/);
    });

    it("não repete nome de contato nem de empresa", () => {
      const contatos = e.contatos.map((c) => c.nome);
      const empresas = e.empresas.map((c) => c.nome);
      expect(new Set(contatos).size).toBe(contatos.length);
      expect(new Set(empresas).size).toBe(empresas.length);
    });
  });
});

describe("exemplosDoSetor", () => {
  it.each(SETORES)("devolve o do setor %s", (setor) => {
    expect(exemplosDoSetor(setor)).toBe(EXEMPLOS[setor]);
  });

  it("devolve o genérico para null, vazio, outro:<descrição> e setor desconhecido", () => {
    for (const v of [null, undefined, "", "outro:pet shop", "xyz"]) {
      expect(exemplosDoSetor(v)).toBe(EXEMPLOS.outro);
    }
  });

  it("ignora espaços nas pontas", () => {
    expect(exemplosDoSetor("  saude  ")).toBe(EXEMPLOS.saude);
    expect(exemplosDoSetor("  saude  ")).not.toBe(EXEMPLOS.outro);
  });
});
