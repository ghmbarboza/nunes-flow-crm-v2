// S15: o número de voz de outra empresa é recusado (409) e a linha de um
// número nunca troca de org (supabase/functions/voice/numero.ts).
import { describe, expect, it } from "vitest";
import {
  type LinhaNumero, type PortasNumero, gravarNumero, MSG_FALHA_GRAVAR, MSG_NUMERO_DE_OUTRA, numeroDeOutraOrg,
} from "../../supabase/functions/voice/numero";

interface Banco {
  linhas: (LinhaNumero & { e164: string; [k: string]: unknown })[];
  updates: { id: string; orgId: string; campos: Record<string, unknown> }[];
  inserts: Record<string, unknown>[];
}

function portas(banco: Banco, extra: Partial<PortasNumero> = {}): PortasNumero {
  return {
    async buscar(e164) {
      const l = banco.linhas.find((x) => x.e164 === e164);
      return l ? { id: l.id, org_id: l.org_id } : null;
    },
    async atualizar(id, orgId, campos) {
      banco.updates.push({ id, orgId, campos });
      const l = banco.linhas.find((x) => x.id === id && x.org_id === orgId);
      if (!l) return 0;
      Object.assign(l, campos);
      return 1;
    },
    async inserir(linha) {
      banco.inserts.push(linha);
      if (banco.linhas.some((x) => x.e164 === linha.e164)) return "conflito";
      const id = `n${banco.linhas.length + 1}`;
      banco.linhas.push({ ...(linha as { org_id: string; e164: string }), id });
      return { id };
    },
    ...extra,
  };
}

const novoBanco = (linhas: Banco["linhas"] = []): Banco => ({ linhas, updates: [], inserts: [] });
const CAMPOS = { label: "Vendas", provider: "twilio", twilio_sid: "PN1", status: "pending" };

describe("numeroDeOutraOrg", () => {
  it("só é de outra quando a linha existe com outro org_id", async () => {
    const b = novoBanco([{ id: "n1", org_id: "org-b", e164: "+5511999990000" }]);
    expect(await numeroDeOutraOrg("+5511999990000", "org-a", portas(b))).toBe(true);
    expect(await numeroDeOutraOrg("+5511999990000", "org-b", portas(b))).toBe(false);
    expect(await numeroDeOutraOrg("+5511888880000", "org-a", portas(b))).toBe(false);
  });
});

describe("gravarNumero", () => {
  it("número de outra empresa: 409, sem update nem insert, e o dono não muda", async () => {
    const b = novoBanco([{ id: "n1", org_id: "org-b", e164: "+5511999990000", label: "Deles" }]);
    const r = await gravarNumero("org-a", "+5511999990000", CAMPOS, portas(b));
    expect(r).toEqual({ ok: false, status: 409, erro: MSG_NUMERO_DE_OUTRA });
    expect(MSG_NUMERO_DE_OUTRA).toBe("Este número já está em outra empresa.");
    expect(b.updates).toEqual([]);
    expect(b.inserts).toEqual([]);
    expect(b.linhas[0]).toMatchObject({ org_id: "org-b", label: "Deles" });
  });

  it("número da própria empresa: atualiza a linha (filtrando pela org), sem mexer em org_id nem e164", async () => {
    const b = novoBanco([{ id: "n1", org_id: "org-a", e164: "+5511999990000" }]);
    const r = await gravarNumero("org-a", "+5511999990000", { ...CAMPOS, org_id: "org-b", e164: "+1", id: "x" }, portas(b));
    expect(r).toEqual({ ok: true, id: "n1" });
    expect(b.updates).toEqual([{ id: "n1", orgId: "org-a", campos: CAMPOS }]);
    expect(b.inserts).toEqual([]);
    expect(b.linhas[0]).toMatchObject({ org_id: "org-a", e164: "+5511999990000", label: "Vendas" });
  });

  it("número novo: insere com a org de quem pediu", async () => {
    const b = novoBanco();
    const r = await gravarNumero("org-a", "+5511999990000", { ...CAMPOS, org_id: "org-b" }, portas(b));
    expect(r).toEqual({ ok: true, id: "n1" });
    expect(b.inserts).toEqual([{ ...CAMPOS, org_id: "org-a", e164: "+5511999990000" }]);
  });

  it("corrida: outra empresa gravou o número entre a leitura e o insert → 409, sem update", async () => {
    const b = novoBanco();
    let leituras = 0;
    const p = portas(b, {
      async buscar() {
        leituras++;
        if (leituras === 1) return null;
        return { id: "n9", org_id: "org-b" };
      },
      async inserir() { return "conflito"; },
    });
    expect(await gravarNumero("org-a", "+5511999990000", CAMPOS, p)).toEqual({ ok: false, status: 409, erro: MSG_NUMERO_DE_OUTRA });
    expect(b.updates).toEqual([]);
  });

  it("corrida com a própria empresa: atualiza a linha que o outro pedido gravou", async () => {
    const b = novoBanco();
    let leituras = 0;
    const p = portas(b, {
      async buscar() { leituras++; return leituras === 1 ? null : { id: "n9", org_id: "org-a" }; },
      async inserir() { return "conflito"; },
      async atualizar() { return 1; },
    });
    expect(await gravarNumero("org-a", "+5511999990000", CAMPOS, p)).toEqual({ ok: true, id: "n9" });
  });

  it("update que não pega linha (mudou de dono no meio) e erro do banco: 500, nunca ok", async () => {
    const b = novoBanco([{ id: "n1", org_id: "org-a", e164: "+5511999990000" }]);
    const zero = portas(b, { async atualizar() { return 0; } });
    expect(await gravarNumero("org-a", "+5511999990000", CAMPOS, zero)).toEqual({ ok: false, status: 500, erro: MSG_FALHA_GRAVAR });
    const quebrado = portas(b, { async buscar() { throw new Error("código 57014"); } });
    expect(await gravarNumero("org-a", "+5511999990000", CAMPOS, quebrado)).toEqual({ ok: false, status: 500, erro: MSG_FALHA_GRAVAR });
  });
});
