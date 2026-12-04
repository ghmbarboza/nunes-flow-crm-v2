// Validação do e-mail avulso do send-email (achados EDGE-CANAIS-2 e -6), sem
// Deno e sem import remoto: o vitest testa em src/lib/validarEmail.test.ts.
//
// Um destinatário só: vírgula ou ponto e vírgula viraria vários destinos no
// Gmail. Sem quebra de linha no endereço nem no assunto: o Gmail monta o
// cabeçalho cru, e uma quebra deixaria injetar Bcc ou outro corpo.

/** Limite de um endereço de e-mail (RFC 5321). */
export const MAX_EMAIL = 254;
export const MAX_ASSUNTO = 300;
/** 500 KB de HTML, contados em bytes UTF-8. */
export const MAX_HTML_BYTES = 500 * 1024;

export const MSG_DESTINO = "Informe um único e-mail válido no destinatário.";
export const MSG_ASSUNTO_VAZIO = "Informe o assunto.";
export const MSG_ASSUNTO_LINHA = "O assunto não pode ter quebra de linha.";
export const MSG_ASSUNTO_LONGO = `O assunto passou de ${MAX_ASSUNTO} caracteres. Encurte e tente de novo.`;
export const MSG_HTML_TIPO = "O corpo do e-mail veio num formato que não dá para enviar.";
export const MSG_HTML_GRANDE = "O e-mail passou de 500 KB. Tire imagens coladas ou encurte o texto.";

export interface EmailValidado {
  to: string;
  subject: string;
  html: string;
}

export type ResultadoValidacao = { ok: true; email: EmailValidado } | { ok: false; erro: string };

// Uma parte local e um domínio com ponto, sem espaço, vírgula, ponto e
// vírgula, `<`, `>`, aspas, `@` a mais nem caractere de controle.
const PARTE = String.raw`[^\s@,;<>"()\[\]\\\u0000-\u001f\u007f]+`;
const EMAIL = new RegExp(`^${PARTE}@${PARTE}\\.${PARTE}$`);

/** true quando o texto é exatamente um e-mail (já sem espaço nas pontas). */
export function emailUnico(valor: string): boolean {
  return valor.length > 0 && valor.length <= MAX_EMAIL && EMAIL.test(valor);
}

export function validarEmailAvulso(entrada: {
  to?: unknown;
  subject?: unknown;
  body_html?: unknown;
}): ResultadoValidacao {
  const to = typeof entrada.to === "string" ? entrada.to.trim() : "";
  if (!emailUnico(to)) return { ok: false, erro: MSG_DESTINO };

  if (typeof entrada.subject !== "string") return { ok: false, erro: MSG_ASSUNTO_VAZIO };
  // A quebra é recusada antes do trim: nem nas pontas ela passa.
  if (/[\r\n]/.test(entrada.subject)) return { ok: false, erro: MSG_ASSUNTO_LINHA };
  const subject = entrada.subject.trim();
  if (!subject) return { ok: false, erro: MSG_ASSUNTO_VAZIO };
  if (Array.from(subject).length > MAX_ASSUNTO) return { ok: false, erro: MSG_ASSUNTO_LONGO };

  const bruto = entrada.body_html;
  if (bruto != null && typeof bruto !== "string") return { ok: false, erro: MSG_HTML_TIPO };
  const html = typeof bruto === "string" ? bruto : "";
  // Só conta os bytes quando o texto pode passar do teto (cada caractere tem até 3 bytes em UTF-16→UTF-8).
  if (html.length * 3 > MAX_HTML_BYTES && new TextEncoder().encode(html).length > MAX_HTML_BYTES) {
    return { ok: false, erro: MSG_HTML_GRANDE };
  }

  return { ok: true, email: { to, subject, html } };
}

// ---------------------------------------------------------------------------
// Cabeçalhos do envio automático (_shared/email.ts, achado edge-a 1). O
// dispatcher monta o e-mail com dado de fora (contato, formulário, webhook):
// o destino sujo é recusado, e a quebra de linha no assunto vira espaço para
// a automação não parar por causa de um nome mal digitado.

export const MSG_CABECALHO_DESTINO = "Destinatário inválido: informe um único e-mail.";
export const MSG_CABECALHO_RESPOSTA = "E-mail de resposta inválido: informe um único e-mail.";
export const MSG_CABECALHO_VAZIO = "Destinatário e assunto são obrigatórios";

export type ResultadoCabecalhos =
  | { ok: true; to: string; replyTo: string | null; subject: string }
  | { ok: false; motivo: string };

// Caractere de controle (inclusive \r e \n) e os separadores de linha do Unicode.
const QUEBRA_OU_CONTROLE = new RegExp(String.raw`[\u0000-\u001f\u007f\u0085\u2028\u2029]`, "g");

/** Troca quebra de linha e caractere de controle por espaço e corta em MAX_ASSUNTO. */
export function limparAssunto(assunto: string): string {
  const semQuebra = assunto
    .replace(QUEBRA_OU_CONTROLE, " ")
    .replace(/ {2,}/g, " ")
    .trim();
  return Array.from(semQuebra).slice(0, MAX_ASSUNTO).join("").trim();
}

/** Confere destino, resposta e assunto do envio. Nunca lança. */
export function cabecalhosDoEmail(p: { to: unknown; replyTo?: unknown; subject: unknown }): ResultadoCabecalhos {
  const to = typeof p.to === "string" ? p.to.trim() : "";
  const subject = typeof p.subject === "string" ? limparAssunto(p.subject) : "";
  if (!to || !subject) return { ok: false, motivo: MSG_CABECALHO_VAZIO };
  if (!emailUnico(to)) return { ok: false, motivo: MSG_CABECALHO_DESTINO };

  let replyTo: string | null = null;
  if (p.replyTo != null && p.replyTo !== "") {
    const r = typeof p.replyTo === "string" ? p.replyTo.trim() : "";
    if (!emailUnico(r)) return { ok: false, motivo: MSG_CABECALHO_RESPOSTA };
    replyTo = r;
  }
  return { ok: true, to, replyTo, subject };
}

/**
 * Assunto pronto para o cabeçalho cru do Gmail: ASCII visível passa como
 * está; com acento ou emoji vira RFC 2047 (`=?UTF-8?B?…?=`), em pedaços de
 * até 45 bytes para cada palavra codificada ficar abaixo de 75 caracteres.
 * Entra já limpo (sem quebra), então não há como abrir outro cabeçalho.
 */
export function assuntoMime(assunto: string): string {
  if (/^[\x20-\x7e]*$/.test(assunto)) return assunto;
  const enc = new TextEncoder();
  const pedacos: string[] = [];
  let atual = "";
  for (const ch of Array.from(assunto)) {
    if (atual && enc.encode(atual + ch).length > 45) {
      pedacos.push(atual);
      atual = "";
    }
    atual += ch;
  }
  if (atual) pedacos.push(atual);
  return pedacos
    .map((t) => {
      let bin = "";
      for (const b of enc.encode(t)) bin += String.fromCharCode(b);
      return `=?UTF-8?B?${btoa(bin)}?=`;
    })
    .join("\r\n ");
}
