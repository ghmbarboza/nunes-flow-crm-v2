// E-7 / D-10: a guarda única da sincronização (supabase/functions/_shared/guarda.ts),
// com o JSONata de verdade e sem compilador (conferência pelo texto).
import { describe, it, expect } from "vitest";
import jsonata from "jsonata";
import {
  GUARDA_DA_SINCRONIZACAO, QUANDO_DA_GUARDA, aplicarGuarda, fechaSozinho, guardarQuando,
} from "../../supabase/functions/_shared/guarda";

const compilar = (e: string) => jsonata(e);
const G = GUARDA_DA_SINCRONIZACAO;

const DA_SINCRONIZACAO = { evento: { data: { contact: { name: "Ana", custom_fields: { external_id: "tiny:1" } } } }, ctx: {} };
const DO_WHATSAPP = { evento: { data: { contact: { name: "Ana", custom_fields: {} } } }, ctx: {} };

async function vale(quando: string, contexto: unknown): Promise<unknown> {
  return jsonata(quando.replace(/^=\s*/, "")).evaluate(contexto);
}

describe.each([
  ["com o JSONata", compilar],
  ["sem compilador", null],
] as const)("guarda %s", (_nome, comp) => {
  it("os dois furos do revisor não passam: `... or true` é embrulhado; `= true) or (true` é recusado", async () => {
    const furo1 = guardarQuando(`= $exists(evento.data.contact.custom_fields.external_id) or true`, comp);
    expect(furo1.ok).toBe(true);
    if (!furo1.ok) return;
    expect(furo1.quando.startsWith(`= ${G} and (`)).toBe(true);
    expect(await vale(furo1.quando, DA_SINCRONIZACAO)).toBe(false);
    expect(await vale(furo1.quando, DO_WHATSAPP)).toBe(true);

    const furo2 = guardarQuando("= true) or (true", comp);
    expect(furo2.ok).toBe(false);
  });

  it("guarda dentro do texto mas fora da raiz (`G or true`) é embrulhada de novo", async () => {
    const r = guardarQuando(`= ${G} or true`, comp);
    if (!r.ok) throw new Error("devia embrulhar");
    expect(r.quando).toBe(`= ${G} and (${G} or true)`);
    expect(await vale(r.quando, DA_SINCRONIZACAO)).toBe(false);
  });

  it("`G and (a) or (b)`: a raiz é `or`, então embrulha", async () => {
    const r = guardarQuando(`= ${G} and (true) or (true)`, comp);
    if (!r.ok) throw new Error("devia embrulhar");
    expect(await vale(r.quando, DA_SINCRONIZACAO)).toBe(false);
  });

  it("vazio ou só a guarda: `= G`; com quando: `= G and (resto)`; já guardado não repete", () => {
    expect(guardarQuando(undefined, comp)).toEqual({ ok: true, quando: QUANDO_DA_GUARDA });
    expect(guardarQuando("  ", comp)).toEqual({ ok: true, quando: QUANDO_DA_GUARDA });
    expect(guardarQuando(`=   ${G}`, comp)).toEqual({ ok: true, quando: QUANDO_DA_GUARDA });
    const r = guardarQuando("= $not($exists(ctx.cliente_id))", comp);
    expect(r).toEqual({ ok: true, quando: `= ${G} and ($not($exists(ctx.cliente_id)))` });
    expect(guardarQuando((r as { quando: string }).quando, comp)).toEqual(r);
  });

  it("texto que não é expressão é recusado", () => {
    expect(guardarQuando("sempre", comp).ok).toBe(false);
    expect(guardarQuando(42, comp).ok).toBe(false);
  });

  it("aplicarGuarda: todo passo de contact.created, cópia, erro com o caminho", () => {
    const receita = { eventos: { "contact.created": [{ id: "a" }, { id: "b", quando: "= true) or (true" }], "deal.won": [{ id: "d" }] } };
    const r = aplicarGuarda(receita, comp);
    expect(r.ok).toBe(false);
    expect((r as { erros: string[] }).erros[0]).toMatch(/^eventos\.contact\.created\[1\]\.quando/);
    expect(receita.eventos["contact.created"][0]).toEqual({ id: "a" });
    const boa = aplicarGuarda({ eventos: { "contact.created": [{ id: "a" }] } }, comp);
    expect(boa).toEqual({ ok: true, receita: { eventos: { "contact.created": [{ id: "a", quando: QUANDO_DA_GUARDA }] } } });
  });
});

describe("guarda com o JSONata: o resto precisa compilar sozinho", () => {
  it("resto que não compila é recusado; que compila, embrulhado", () => {
    expect(guardarQuando("= x >", compilar).ok).toBe(false);
    expect(guardarQuando("= x > 1 and $contains(y, \")\")", compilar)).toEqual({ ok: true, quando: `= ${G} and (x > 1 and $contains(y, ")"))` });
  });

  it("raiz já `G and qualquer coisa` fica como está", () => {
    expect(guardarQuando(`= ${G} and x > 1`, compilar)).toEqual({ ok: true, quando: `= ${G} and x > 1` });
  });
});

describe("fechaSozinho (sem compilador)", () => {
  it.each([
    ["true", true],
    ["$contains(x, \")\")", true],
    ["`a)b` = 1", true],
    ["[1, {\"a\": (2)}]", true],
    ["true) or (true", false],
    ["(true", false],
    ["'aberto", false],
    ["$match(x, /a/)", false],
    ["x /* ) */", false],
    ["(]", false],
  ])("%s → %s", (texto, esperado) => {
    expect(fechaSozinho(texto)).toBe(esperado);
  });
});
