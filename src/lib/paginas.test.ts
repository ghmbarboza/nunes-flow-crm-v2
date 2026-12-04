import { describe, expect, it, vi } from "vitest";
import { PAGINA, todasAsLinhas } from "./paginas";

const pagina = (n: number, base = 0) => Array.from({ length: n }, (_, i) => ({ id: base + i }));

describe("todasAsLinhas", () => {
  it("lê a segunda página quando a primeira vem cheia", async () => {
    const consulta = vi.fn((de: number) =>
      Promise.resolve({ data: de === 0 ? pagina(PAGINA) : pagina(3, PAGINA), error: null }),
    );
    const linhas = await todasAsLinhas(consulta);
    expect(linhas).toHaveLength(PAGINA + 3);
    expect(consulta).toHaveBeenCalledTimes(2);
    expect(consulta).toHaveBeenNthCalledWith(1, 0, 999);
    expect(consulta).toHaveBeenNthCalledWith(2, 1000, 1999);
  });

  it("para quando a página vem com menos de 1.000", async () => {
    const consulta = vi.fn(() => Promise.resolve({ data: pagina(999), error: null }));
    const linhas = await todasAsLinhas(consulta);
    expect(linhas).toHaveLength(999);
    expect(consulta).toHaveBeenCalledTimes(1);
  });

  it("para quando não vem nada", async () => {
    const consulta = vi.fn(() => Promise.resolve({ data: null, error: null }));
    expect(await todasAsLinhas(consulta)).toEqual([]);
    expect(consulta).toHaveBeenCalledTimes(1);
  });

  it("propaga o erro de qualquer página", async () => {
    const consulta = vi.fn((de: number) =>
      Promise.resolve(de === 0 ? { data: pagina(PAGINA), error: null } : { data: null, error: { message: "caiu" } }),
    );
    await expect(todasAsLinhas(consulta)).rejects.toThrow("caiu");
  });
});
