// Só para os testes: o jsdom não aplica o CSS, então as regras são lidas como texto.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/** A folha (caminho a partir de `src/`), sem os comentários: um seletor citado num comentário não conta. */
export function lerCss(caminho: string): string {
  return readFileSync(resolve(__dirname, "..", caminho), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
}

/**
 * O corpo da 1ª regra com o seletor no começo da linha (com recuo ou sem, para valer
 * dentro de um `@media`). Achar o seletor em qualquer lugar erraria: `.guia` casaria
 * com `.raiz .guia`, e `.ponto` com `.oculto .ponto`.
 */
export function bloco(css: string, seletor: string): string {
  const escapado = seletor.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const achado = new RegExp(`^[ \\t]*${escapado} \\{`, "m").exec(css);
  if (!achado) throw new Error(`sem a regra ${seletor}`);
  return css.slice(achado.index, css.indexOf("}", achado.index));
}
