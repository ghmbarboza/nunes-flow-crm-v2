/** O PostgREST devolve no máximo 1.000 linhas por chamada: quem precisa de todas lê em páginas. */
export const PAGINA = 1000;

export type RespostaDePagina<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

/**
 * Lê todas as linhas de uma consulta, uma página de 1.000 por vez. `consulta(de, ate)` monta a
 * mesma consulta com uma ordem estável (`.order("id")`) e `.range(de, ate)`: sem ordem, uma página
 * pode repetir ou pular linhas.
 */
export async function todasAsLinhas<T>(consulta: (de: number, ate: number) => RespostaDePagina<T>): Promise<T[]> {
  const linhas: T[] = [];
  for (let de = 0; ; de += PAGINA) {
    const { data, error } = await consulta(de, de + PAGINA - 1);
    if (error) throw new Error(error.message);
    linhas.push(...(data ?? []));
    if (!data || data.length < PAGINA) return linhas;
  }
}
