// Variáveis dos modelos de e-mail das functions de envio (achado S1): no corpo
// HTML o valor sai escapado; no assunto e no texto, intacto.
import { describe, it, expect } from "vitest";
import { renderTemplate as automacao } from "../../supabase/functions/automation-dispatcher/modelo";
import { render as sequencia } from "../../supabase/functions/sequence-dispatcher/modelo";
import { render as aviso } from "../../supabase/functions/notification-dispatcher/modelo";
import { textoEmHtml } from "../../supabase/functions/_shared/html";

const NOME = `<img src=x onerror="alert('x')">`;
const ESCAPADO = "&lt;img src=x onerror=&quot;alert(&#39;x&#39;)&quot;&gt;";

describe("automation-dispatcher", () => {
  const ctx = { contact: { first_name: NOME, email: null }, deal: null };
  it("corpo HTML: nome escapado", () => {
    const html = automacao("<p>Oi {{ contact.first_name }}</p>", ctx, { html: true });
    expect(html).toBe(`<p>Oi ${ESCAPADO}</p>`);
    expect(html).not.toContain("<img");
  });
  it("assunto: nome intacto; vazio e raiz ausente viram texto vazio", () => {
    expect(automacao("Oi {{contact.first_name}}", ctx)).toBe(`Oi ${NOME}`);
    expect(automacao("[{{contact.email}}][{{deal.title}}][{{x.y}}]", ctx, { html: true })).toBe("[][][]");
  });
});

describe("sequence-dispatcher", () => {
  const ctx = { contact: { first_name: NOME }, company: { name: "A & B" } };
  it("corpo HTML: valores escapados", () => {
    expect(sequencia("{{contact.first_name}} / {{company.name}}", ctx, { html: true })).toBe(`${ESCAPADO} / A &amp; B`);
  });
  it("assunto: intacto", () => {
    expect(sequencia("{{contact.first_name}} / {{company.name}}", ctx)).toBe(`${NOME} / A & B`);
  });
});

describe("notification-dispatcher", () => {
  const vars = { title: "Novo lead", body: `Lead ${NOME}`, "user.first_name": "Ana", link: "https://app.exemplo.com/deals/1?a=1&b=2" };
  it("email_html: valores escapados (o & do link também)", () => {
    const html = aviso('<a href="{{link}}">{{title}}</a><p>{{body}}</p>', vars, { html: true });
    expect(html).toBe(`<a href="https://app.exemplo.com/deals/1?a=1&amp;b=2">Novo lead</a><p>Lead ${ESCAPADO}</p>`);
  });
  it("assunto e WhatsApp: intactos", () => {
    expect(aviso("{{body}} para {{user.first_name}}", vars)).toBe(`Lead ${NOME} para Ana`);
  });
});

describe("appointment-dispatcher", () => {
  it("o texto do aviso vira HTML escapado, com as quebras de linha", () => {
    expect(textoEmHtml(`Olá ${NOME}\nSua reunião`)).toBe(`<p>Olá ${ESCAPADO}<br>Sua reunião</p>`);
  });
});
