/** Junta classes ignorando vazios. `className` do consumidor entra sempre por último. */
export function cx(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(" ");
}

/**
 * Tipo das classes de um CSS Module. O `vite/client` declara o módulo como índice
 * (`{ [classe: string]: string }`); cada componente declara as classes que usa,
 * e um nome errado vira erro de tipo em vez de classe vazia.
 */
export type Classes<K extends string> = Readonly<Record<K, string>>;
