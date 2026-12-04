// Texto de fora (API, webhook, formulário, planilha) nos filtros do banco
// (achado SEG-10). Puro, sem Deno: o vitest testa em src/lib/literal.test.ts.
//
// No `ilike`, `%` e `_` são curingas: `ana_b@x.com` casaria `anaxb@x.com` e o
// contato errado seria atualizado. No `.or()` do PostgREST, vírgula e
// parênteses quebram o filtro (erro 500 com a mensagem do banco).

/**
 * O texto como literal no `ilike`: escapa `\`, `%` e `_`. O PostgREST troca
 * todo `*` por `%` antes do banco, sem escape possível: o `*` vira `_` (um
 * caractere só), e quem acha um registro por e-mail confere a igualdade no
 * fim (`acharPorEmail`).
 */
export function literalIlike(t: string): string {
  return t.replace(/[\\%_]/g, (c) => `\\${c}`).replace(/\*/g, "_");
}

/** Mais que isso não é busca, é abuso: o termo é cortado. */
const MAX_TERMO = 100;

/**
 * O termo de uma busca livre que vai dentro do `.or()`: tira o que quebra o
 * filtro (`,`, `(`, `)` e `"`) e os curingas (`*`, `%` e `\`). O resultado
 * pode ficar vazio: aí não há busca.
 */
export function termoDeBusca(t: string): string {
  return t.replace(/[,()"*%\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_TERMO).trim();
}

/** Mesmo e-mail, sem diferença de maiúscula nem espaço nas pontas. */
export function mesmoEmail(a: unknown, b: unknown): boolean {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const x = a.trim().toLowerCase();
  return x !== "" && x === b.trim().toLowerCase();
}

/**
 * Das linhas que o `ilike` trouxe, a que tem exatamente o e-mail pedido. O
 * `_` que veio de um `*` ainda casa outro caractere: a igualdade é aqui.
 */
export function acharPorEmail<T extends { email?: unknown }>(linhas: T[] | null | undefined, email: string): T | null {
  return (linhas ?? []).find((l) => mesmoEmail(l.email, email)) ?? null;
}

/** Quantas linhas o `ilike` de e-mail traz para a conferência final. */
export const LINHAS_POR_EMAIL = 10;
