// Validação do e-mail avulso do send-email (_shared/validarEmail.ts, achados
// EDGE-CANAIS-2 e -6): um destinatário só, assunto sem quebra de linha e com
// teto, HTML até 500 KB.
import { describe, it, expect } from "vitest";
import {
  MAX_ASSUNTO, MAX_EMAIL, MAX_HTML_BYTES, MSG_ASSUNTO_LINHA, MSG_ASSUNTO_LONGO, MSG_ASSUNTO_VAZIO, MSG_DESTINO,
  MSG_HTML_GRANDE, MSG_HTML_TIPO, emailUnico, validarEmailAvulso,
  MSG_CABECALHO_DESTINO, MSG_CABECALHO_RESPOSTA, MSG_CABECALHO_VAZIO, assuntoMime, cabecalhosDoEmail, limparAssunto,
} from "../../supabase/functions/_shared/validarEmail";

const base = { to: "cliente@empresa.com.br", subject: "Proposta", body_html: "<p>Oi</p>" };

describe("validarEmailAvulso", () => {
  it("aceita um endereço válido e devolve os campos limpos", () => {
    expect(validarEmailAvulso({ ...base, to: "  cliente@empresa.com.br ", subject: " Proposta " })).toEqual({
      ok: true,
      email: { to: "cliente@empresa.com.br", subject: "Proposta", html: "<p>Oi</p>" },
    });
  });

  it("aceita endereço com + e subdomínio, e corpo vazio", () => {
    const r = validarEmailAvulso({ to: "ana.souza+crm@mail.empresa.co", subject: "Oi", body_html: undefined });
    expect(r).toEqual({ ok: true, email: { to: "ana.souza+crm@mail.empresa.co", subject: "Oi", html: "" } });
  });

  it.each([
    ["vírgula", "a@x.com,b@y.com"],
    ["vírgula com espaço", "a@x.com, b@y.com"],
    ["ponto e vírgula", "a@x.com;b@y.com"],
    ["dois endereços separados por espaço", "a@x.com b@y.com"],
    ["nome e e-mail", "Ana <a@x.com>"],
    ["quebra de linha", "a@x.com\r\nBcc: lista@y.com"],
    ["só \\n", "a@x.com\nBcc: lista@y.com"],
    ["dois @", "a@b@x.com"],
    ["sem domínio com ponto", "a@localhost"],
    ["sem @", "empresa.com"],
    ["vazio", ""],
    ["não é texto", ["a@x.com"]],
  ])("recusa destinatário com %s", (_caso, to) => {
    expect(validarEmailAvulso({ ...base, to })).toEqual({ ok: false, erro: MSG_DESTINO });
  });

  it("recusa endereço acima de 254 caracteres", () => {
    const longo = `${"a".repeat(MAX_EMAIL - "@x.com".length + 1)}@x.com`;
    expect(longo.length).toBe(MAX_EMAIL + 1);
    expect(emailUnico(longo)).toBe(false);
    expect(emailUnico(longo.slice(1))).toBe(true);
  });

  it.each([
    ["\\r\\n no meio", "Oi\r\nBcc: lista@y.com"],
    ["\\n no meio", "Oi\nBcc: lista@y.com"],
    ["\\r no meio", "Oi\rBcc: lista@y.com"],
    ["\\n no fim", "Oi\n"],
  ])("recusa assunto com quebra de linha (%s)", (_caso, subject) => {
    expect(validarEmailAvulso({ ...base, subject })).toEqual({ ok: false, erro: MSG_ASSUNTO_LINHA });
  });

  it("recusa assunto vazio ou que não é texto", () => {
    expect(validarEmailAvulso({ ...base, subject: "   " })).toEqual({ ok: false, erro: MSG_ASSUNTO_VAZIO });
    expect(validarEmailAvulso({ ...base, subject: undefined })).toEqual({ ok: false, erro: MSG_ASSUNTO_VAZIO });
    expect(validarEmailAvulso({ ...base, subject: 42 })).toEqual({ ok: false, erro: MSG_ASSUNTO_VAZIO });
  });

  it("aceita assunto de 300 caracteres e recusa o de 301", () => {
    expect(validarEmailAvulso({ ...base, subject: "a".repeat(MAX_ASSUNTO) }).ok).toBe(true);
    expect(validarEmailAvulso({ ...base, subject: "a".repeat(MAX_ASSUNTO + 1) })).toEqual({ ok: false, erro: MSG_ASSUNTO_LONGO });
  });

  it("conta emoji como um caractere no assunto", () => {
    expect(validarEmailAvulso({ ...base, subject: "😀".repeat(MAX_ASSUNTO) }).ok).toBe(true);
  });

  it("aceita HTML de 500 KB e recusa o maior", () => {
    expect(validarEmailAvulso({ ...base, body_html: "a".repeat(MAX_HTML_BYTES) }).ok).toBe(true);
    expect(validarEmailAvulso({ ...base, body_html: "a".repeat(MAX_HTML_BYTES + 1) })).toEqual({ ok: false, erro: MSG_HTML_GRANDE });
  });

  it("conta o HTML em bytes UTF-8, não em caracteres", () => {
    // "é" tem 2 bytes: 300 mil caracteres dão 600 mil bytes.
    expect(validarEmailAvulso({ ...base, body_html: "é".repeat(300_000) })).toEqual({ ok: false, erro: MSG_HTML_GRANDE });
  });

  it("recusa corpo que não é texto", () => {
    expect(validarEmailAvulso({ ...base, body_html: { html: "x" } })).toEqual({ ok: false, erro: MSG_HTML_TIPO });
  });
});

// Envio automático (_shared/email.ts → enviarEmail): o dispatcher passa dado
// de fora; o cabeçalho cru do Gmail não pode ganhar Bcc, outro To nem corpo.
describe("cabecalhosDoEmail", () => {
  const ok = { to: "cliente@empresa.com.br", subject: "Olá Ana" };

  it("aceita um destino válido e devolve os campos limpos", () => {
    expect(cabecalhosDoEmail({ ...ok, to: " cliente@empresa.com.br ", replyTo: " vendas@empresa.com " })).toEqual({
      ok: true, to: "cliente@empresa.com.br", replyTo: "vendas@empresa.com", subject: "Olá Ana",
    });
    expect(cabecalhosDoEmail({ ...ok, replyTo: null })).toEqual({ ok: true, to: ok.to, replyTo: null, subject: ok.subject });
    expect(cabecalhosDoEmail({ ...ok, replyTo: "" })).toEqual({ ok: true, to: ok.to, replyTo: null, subject: ok.subject });
  });

  it.each([
    ["vírgula", "a@x.com, b@y.com"],
    ["ponto e vírgula", "a@x.com;b@y.com"],
    ["\\r\\n com Bcc", "a@x.com\r\nBcc: lista@y.com"],
    ["só \\n", "a@x.com\nBcc: lista@y.com"],
    ["nome e e-mail", "Ana <a@x.com>"],
  ])("recusa destino com %s", (_caso, to) => {
    expect(cabecalhosDoEmail({ ...ok, to })).toEqual({ ok: false, motivo: MSG_CABECALHO_DESTINO });
  });

  it.each([
    ["cabeçalho injetado", "a@x.com\r\nBcc: lista@y.com"],
    ["vírgula", "a@x.com,b@y.com"],
    ["não é texto", ["a@x.com"]],
  ])("recusa replyTo com %s", (_caso, replyTo) => {
    expect(cabecalhosDoEmail({ ...ok, replyTo })).toEqual({ ok: false, motivo: MSG_CABECALHO_RESPOSTA });
  });

  it("troca a quebra do assunto por espaço em vez de parar a automação", () => {
    const r = cabecalhosDoEmail({ ...ok, subject: "Olá Ana\r\nBcc: lista@y.com\r\n\r\n<b>golpe</b>" });
    expect(r).toEqual({ ok: true, to: ok.to, replyTo: null, subject: "Olá Ana Bcc: lista@y.com <b>golpe</b>" });
    if (r.ok) expect(r.subject).not.toMatch(/[\r\n]/);
  });

  it("recusa destino ou assunto vazio (também o assunto só de quebras)", () => {
    expect(cabecalhosDoEmail({ ...ok, to: "" })).toEqual({ ok: false, motivo: MSG_CABECALHO_VAZIO });
    expect(cabecalhosDoEmail({ ...ok, subject: "\r\n " })).toEqual({ ok: false, motivo: MSG_CABECALHO_VAZIO });
    expect(cabecalhosDoEmail({ ...ok, to: undefined })).toEqual({ ok: false, motivo: MSG_CABECALHO_VAZIO });
  });
});

describe("limparAssunto", () => {
  it("tira os separadores de linha do Unicode e corta em 300", () => {
    expect(limparAssunto("a\u0085b\u2028c\u2029d\te")).toBe("a b c d e");
    expect(Array.from(limparAssunto("é".repeat(MAX_ASSUNTO + 50))).length).toBe(MAX_ASSUNTO);
  });
});

describe("assuntoMime", () => {
  const decodificar = (v: string) =>
    v.split("\r\n ").map((parte) => {
      const m = /^=\?UTF-8\?B\?([A-Za-z0-9+/=]+)\?=$/.exec(parte);
      expect(m).not.toBeNull();
      return Buffer.from(m![1], "base64").toString("utf8");
    }).join("");

  it("deixa o ASCII como está", () => {
    expect(assuntoMime("Proposta 2026")).toBe("Proposta 2026");
  });

  it("codifica acento e emoji em RFC 2047, com palavras de até 75 caracteres", () => {
    const assunto = "Olá, João! Sua proposta está pronta 🎉 ".repeat(4).trim();
    const v = assuntoMime(assunto);
    expect(v.startsWith("=?UTF-8?B?")).toBe(true);
    for (const parte of v.split("\r\n ")) expect(parte.length).toBeLessThanOrEqual(75);
    expect(decodificar(v)).toBe(assunto);
  });

  it("não deixa quebra solta: só a dobra de cabeçalho (CRLF + espaço)", () => {
    const v = assuntoMime(limparAssunto("Olá\r\nBcc: lista@y.com"));
    expect(v.replace(/\r\n /g, "")).not.toMatch(/[\r\n]/);
    expect(decodificar(v)).toBe("Olá Bcc: lista@y.com");
  });
});
