/**
 * Regras da limpeza do e2e, sem Playwright, para o vitest testar
 * (`src/test/limpezaE2E.test.ts`). Quem chama o banco é `e2e/helpers.ts`.
 */

export const MARCA_E2E = "E2E";

/** Recusa a limpeza inteira se algum nome não tiver a marca: nada de fora da suíte é apagado. */
export function conferirMarcaE2E(nomes: readonly string[]): void {
  const semMarca = nomes.filter((n) => !n.includes(MARCA_E2E));
  if (semMarca.length) {
    throw new Error(`Limpeza recusada: nome sem a marca "${MARCA_E2E}": ${semMarca.join(", ")}`);
  }
}

/**
 * Roda todos os passos, mesmo que um falhe, e lança um erro só no fim com
 * todas as falhas. Parar no primeiro deixaria o resto sujo no banco.
 */
export async function rodarTodos(passos: ReadonlyArray<() => Promise<void>>): Promise<void> {
  const falhas: string[] = [];
  for (const passo of passos) {
    try {
      await passo();
    } catch (e) {
      falhas.push(e instanceof Error ? e.message : String(e));
    }
  }
  if (falhas.length) throw new Error(`Limpeza com ${falhas.length} falha(s):\n${falhas.join("\n")}`);
}
