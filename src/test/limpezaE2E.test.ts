import { describe, expect, it, vi } from "vitest";
import { conferirMarcaE2E, rodarTodos } from "../../e2e/utils/limpeza";

describe("limpeza do e2e", () => {
  it("aceita nomes com a marca E2E", () => {
    expect(() => conferirMarcaE2E(["Contato E2E 1", "Empresa E2E 2"])).not.toThrow();
  });

  it("recusa a limpeza inteira se um nome vier sem a marca", () => {
    expect(() => conferirMarcaE2E(["Contato E2E 1", "Cliente de verdade"])).toThrow(/Cliente de verdade/);
  });

  it("tenta todos os passos e lança um erro só no fim, com todas as falhas", async () => {
    const terceiro = vi.fn(async () => {});
    const passos = [
      async () => { throw new Error("deals falhou"); },
      async () => { throw new Error("contacts falhou"); },
      terceiro,
    ];
    await expect(rodarTodos(passos)).rejects.toThrow(/2 falha\(s\)[\s\S]*deals falhou[\s\S]*contacts falhou/);
    expect(terceiro).toHaveBeenCalledTimes(1);
  });

  it("sem falha, não lança", async () => {
    await expect(rodarTodos([async () => {}])).resolves.toBeUndefined();
  });
});
