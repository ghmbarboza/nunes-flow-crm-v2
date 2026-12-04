// Variáveis dos modelos de aviso, sem Deno e sem import remoto (testado em
// src/lib/dispatcherModelos.test.ts).
//
// O corpo do aviso leva nomes de contato (que podem vir de um formulário
// público): no `email_html`, todo valor substituído é escapado; no assunto e
// no texto do WhatsApp, não.

import { escaparHtml } from "../_shared/html.ts";

/** Troca {{title}}, {{body}}, {{user.first_name}} e {{link}}. `html`: escapa os valores. */
export function render(template: string, vars: Record<string, string>, opcoes: { html?: boolean } = {}): string {
  return (template ?? "").replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_m, k: string) => {
    const v = vars[k] ?? "";
    return opcoes.html ? escaparHtml(v) : v;
  });
}
