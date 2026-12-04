// Escape de HTML no servidor (achado S1), sem Deno e sem import remoto.
// Testado em src/lib/htmlSeguro.test.ts.
//
// Regra de uso: todo valor que entra num modelo cujo destino é HTML (corpo de
// e-mail de automação, sequência, agenda e avisos) passa por `escaparHtml`.
// Assunto e texto puro (WhatsApp, SMS) não: lá o escape apareceria como
// "&amp;" para quem lê.

const ENTIDADES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/** Escapa `& < > " '`. null e undefined viram texto vazio. */
export function escaparHtml(v: unknown): string {
  if (v === null || v === undefined) return "";
  return String(v).replace(/[&<>"']/g, (c) => ENTIDADES[c]);
}

/** Texto puro num parágrafo de HTML: escapado, cada quebra de linha vira `<br>`. */
export function textoEmHtml(texto: string): string {
  return `<p>${escaparHtml(texto).replace(/\r\n|\r|\n/g, "<br>")}</p>`;
}

/**
 * Link que pode ir para um `href` ou um redirecionamento (link da reunião,
 * página depois do formulário): só http ou https absoluto, com domínio e sem
 * usuário nem senha (`https://banco.com@golpe.com` engana quem lê). Devolve o
 * endereço normalizado, ou null. A mesma regra da tela (src/lib/linkSeguro.ts).
 */
export function linkHttp(url: unknown): string | null {
  if (typeof url !== "string") return null;
  const v = url.trim();
  // Começo literal "http://" ou "https://", como na tela: o parser de URL
  // aceitaria "https:a.com", "ht\ttps://" ou barras invertidas.
  if (!/^https?:\/\//i.test(v)) return null;
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  if (!u.hostname || u.username || u.password) return null;
  return u.href;
}
