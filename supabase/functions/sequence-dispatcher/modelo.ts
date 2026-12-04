// Variáveis dos modelos de e-mail das sequências, sem Deno e sem import
// remoto (testado em src/lib/dispatcherModelos.test.ts).
//
// No corpo HTML, todo valor substituído é escapado (o nome do contato pode
// vir de um formulário público); no assunto, não.

import { escaparHtml } from "../_shared/html.ts";

/** {{contact.first_name}}, {{contact.email}}, {{company.name}}... contra um contexto aninhado. `html`: escapa os valores. */
export function render(
  template: string,
  ctx: Record<string, Record<string, unknown> | null>,
  opcoes: { html?: boolean } = {},
): string {
  return template.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_m, path: string) => {
    const [root, field] = path.split(".");
    const v = ctx[root]?.[field];
    const texto = v === undefined || v === null ? "" : String(v);
    return opcoes.html ? escaparHtml(texto) : texto;
  });
}
