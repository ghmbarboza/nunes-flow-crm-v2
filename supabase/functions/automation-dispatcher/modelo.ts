// Variáveis dos modelos de e-mail das automações, sem Deno e sem import
// remoto (testado em src/lib/dispatcherModelos.test.ts).
//
// O nome do contato pode vir de um formulário público: no corpo HTML, todo
// valor substituído é escapado; no assunto e no texto puro, não (o escape
// apareceria como "&amp;" para quem lê).

import { escaparHtml } from "../_shared/html.ts";

type Contexto = Record<string, Record<string, unknown> | null>;

/** Renderiza {{contact.first_name}} etc. contra um contexto aninhado. `html`: escapa os valores. */
export function renderTemplate(template: string, ctx: Contexto, opcoes: { html?: boolean } = {}): string {
  return template.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_m, path: string) => {
    const [root, field] = path.split(".");
    const obj = ctx[root];
    const value = obj ? obj[field] : undefined;
    const texto = value === undefined || value === null ? "" : String(value);
    return opcoes.html ? escaparHtml(texto) : texto;
  });
}
