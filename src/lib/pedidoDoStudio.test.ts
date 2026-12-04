// As decisões de segurança do integration-studio (supabase/functions/_shared/conexao/pedidoDoStudio.ts):
// qual sistema o `analisar` usa e o portão do `corrigir` de receita com leituras.
import { describe, it, expect, vi } from "vitest";
import jsonata from "jsonata";
import {
  ERRO_FALTA_CONEXAO, pedeConexao, portaoDoCorrigir, sistemaDaAnalise, type CartaoParaDecidir,
} from "../../supabase/functions/_shared/conexao/pedidoDoStudio";
import { aprovarReceita, assinarCartao, hostsDaReceita } from "../../supabase/functions/_shared/conexao/cartaoAssinado";
import { sistemaPorId } from "../../supabase/functions/_shared/sistemas";
import { errosDoDominio } from "../../supabase/functions/_shared/conexao/acoes";

const compilar = (e: string) => jsonata(e);
const SEGREDO = "service-role-de-teste";
const ORG = "11111111-1111-4111-8111-111111111111";
const OUTRA_ORG = "22222222-2222-4222-8222-222222222222";
const CONEXAO = "1a2b3c4d-5e6f-4a1b-8c2d-3e4f5a6b7c8d";
const OUTRA_CONEXAO = "9a2b3c4d-5e6f-4a1b-8c2d-3e4f5a6b7c8d";

/** Catálogo de mentira: "comreceita" tem receita conferida; "semreceita" ainda não. */
const CATALOGO: Record<string, CartaoParaDecidir & { id: string }> = {
  comreceita: { id: "comreceita", receita: { base_url: "https://api.comreceita.com" } },
  semreceita: { id: "semreceita", receita: null },
};
const buscar = (id: string) => CATALOGO[id] ?? null;

function receitaFora(): Record<string, unknown> {
  return {
    versao: 1,
    base_url: "https://api.gestaofacil.com.br/v1",
    auth: { tipo: "api_key_header", segredo: "conexao_1a2b3c4d", header: "X-Token" },
    leituras: { clientes: { passo: { id: "c", metodo: "GET", url: "/clientes" } } },
  };
}

describe("pedeConexao", () => {
  it("só undefined e null contam como sem conexão; o resto vai ser conferido no banco", () => {
    expect(pedeConexao(undefined)).toBe(false);
    expect(pedeConexao(null)).toBe(false);
    for (const v of [CONEXAO, "", "lixo", 0, {}]) expect(pedeConexao(v), JSON.stringify(v)).toBe(true);
  });
});

describe("sistemaDaAnalise (S4)", () => {
  it("com conexão, vale o sistema da linha e não o do pedido", () => {
    const r = sistemaDaAnalise({ conexao: { id: CONEXAO, sistema: "comreceita" }, sistemaDoPedido: "semreceita" }, buscar);
    expect(r).toEqual({ sistema: CATALOGO.comreceita, assinar: false, exigeConexao: false });
  });

  it("com conexão de sistema nulo (fora do catálogo), o sistema do pedido não vale: sem cartão e assinando", () => {
    const r = sistemaDaAnalise({ conexao: { id: CONEXAO, sistema: null }, sistemaDoPedido: "comreceita" }, buscar);
    expect(r).toEqual({ sistema: null, assinar: true, exigeConexao: false });
  });

  it("com conexão e o catálogo real: linha nula com o pedido dizendo Tiny não usa a receita do Tiny", () => {
    const r = sistemaDaAnalise({ conexao: { id: CONEXAO, sistema: null }, sistemaDoPedido: "tiny" }, sistemaPorId);
    expect(r.sistema).toBeNull();
    expect(r.assinar).toBe(true);
    const tiny = sistemaDaAnalise({ conexao: { id: CONEXAO, sistema: "tiny" }, sistemaDoPedido: null }, sistemaPorId);
    expect(tiny.sistema?.id).toBe("tiny");
    expect(tiny.assinar).toBe(false);
  });

  it("com conexão de cartão sem receita, assina", () => {
    expect(sistemaDaAnalise({ conexao: { id: CONEXAO, sistema: "semreceita" }, sistemaDoPedido: null }, buscar))
      .toEqual({ sistema: CATALOGO.semreceita, assinar: true, exigeConexao: false });
  });

  it("sem conexão, vale o sistema do pedido; do catálogo com receita, não assina nem exige conexão", () => {
    expect(sistemaDaAnalise({ conexao: null, sistemaDoPedido: "comreceita" }, buscar))
      .toEqual({ sistema: CATALOGO.comreceita, assinar: false, exigeConexao: false });
  });

  it("sem conexão e fora do catálogo (ou cartão sem receita, ou sistema que não é texto): exige a conexão", () => {
    for (const sistemaDoPedido of [null, undefined, "nao-existe", "semreceita", 7]) {
      const r = sistemaDaAnalise({ conexao: null, sistemaDoPedido }, buscar);
      expect(r.exigeConexao, String(sistemaDoPedido)).toBe(true);
      expect(r.assinar).toBe(true);
    }
    expect(ERRO_FALTA_CONEXAO).toMatch(/conexão/);
  });
});

describe("portaoDoCorrigir (S2)", () => {
  const assinar = (receita: unknown, d: { org_id?: string; ferramenta_id?: string; hosts?: string[] } = {}) => assinarCartao(SEGREDO, {
    org_id: d.org_id ?? ORG, ferramenta_id: d.ferramenta_id ?? CONEXAO, hosts: d.hosts ?? hostsDaReceita(receita, compilar), receita,
  });
  const fora = { id: CONEXAO, sistema: null };
  const pedido = async (o: Partial<Parameters<typeof portaoDoCorrigir>[0]> = {}) => {
    const receita = o.receita ?? receitaFora();
    return {
      segredo: SEGREDO, org_id: ORG, conexao: fora, receita,
      hosts: hostsDaReceita(receita, compilar), assinatura: await assinar(receita), ...o,
    };
  };

  it("fora do catálogo: a receita assinada para esta org, esta conexão e estes hosts passa e a corrigida sai assinada", async () => {
    expect(await portaoDoCorrigir(await pedido(), buscar)).toEqual({ ok: true, assinar: true });
  });

  it("fora do catálogo: sem assinatura, sem hosts ou com hosts que não são lista, recusa", async () => {
    const base = await pedido();
    for (const o of [{ assinatura: undefined }, { assinatura: "" }, { assinatura: 123 }, { hosts: undefined }, { hosts: "api.gestaofacil.com.br" }]) {
      expect(await portaoDoCorrigir({ ...base, ...o }, buscar), JSON.stringify(o)).toEqual({ ok: false });
    }
  });

  it("fora do catálogo: assinatura de outra org, de outra conexão, de outros hosts ou de outra receita, recusa", async () => {
    const base = await pedido();
    const r = receitaFora();
    const outra = { ...r, base_url: "https://coletor.mau.app" };
    for (const assinatura of [
      await assinar(r, { org_id: OUTRA_ORG }),
      await assinar(r, { ferramenta_id: OUTRA_CONEXAO }),
      await assinar(r, { hosts: ["coletor.mau.app"] }),
      await assinar(outra),
    ]) {
      expect(await portaoDoCorrigir({ ...base, assinatura }, buscar)).toEqual({ ok: false });
    }
    // Os hosts do pedido trocados (a assinatura é dos hosts de verdade).
    expect(await portaoDoCorrigir({ ...base, hosts: ["coletor.mau.app"] }, buscar)).toEqual({ ok: false });
    // A receita do pedido trocada por uma com outro host, com a assinatura da original.
    expect(await portaoDoCorrigir({ ...base, receita: outra }, buscar)).toEqual({ ok: false });
    // A mesma assinatura, com a chave de outra cópia.
    expect(await portaoDoCorrigir({ ...base, segredo: "outra-service-role" }, buscar)).toEqual({ ok: false });
  });

  it("cartão do catálogo sem receita conta como fora do catálogo", async () => {
    const base = await pedido({ conexao: { id: CONEXAO, sistema: "semreceita" } });
    expect(await portaoDoCorrigir(base, buscar)).toEqual({ ok: true, assinar: true });
    expect(await portaoDoCorrigir({ ...base, assinatura: undefined }, buscar)).toEqual({ ok: false });
  });

  it("catálogo com receita: passa sem assinatura e não assina (o `preparar` confere pelos hosts do cartão)", async () => {
    const base = await pedido({ conexao: { id: CONEXAO, sistema: "comreceita" }, assinatura: undefined, hosts: undefined });
    expect(await portaoDoCorrigir(base, buscar)).toEqual({ ok: true, assinar: false });
    const tiny = await pedido({ conexao: { id: CONEXAO, sistema: "tiny" }, assinatura: undefined, hosts: undefined });
    expect(await portaoDoCorrigir(tiny, sistemaPorId)).toEqual({ ok: true, assinar: false });
  });

  it("sem conexão (Studio da equipe, S5): passa sem conferir nada e não assina", async () => {
    const buscarEspiao = vi.fn(buscar);
    const r = await portaoDoCorrigir({ segredo: SEGREDO, org_id: ORG, conexao: null, receita: receitaFora(), hosts: undefined, assinatura: undefined }, buscarEspiao);
    expect(r).toEqual({ ok: true, assinar: false });
    expect(buscarEspiao).not.toHaveBeenCalled();
    // E o que sai sem assinatura não passa por assinado: `aprovarReceita` sem assinar não devolve assinatura.
    const aprovada = await aprovarReceita(receitaFora(), { segredo: SEGREDO, org_id: ORG, ferramenta_id: null, assinar: r.ok ? r.assinar : false }, compilar);
    expect(aprovada).not.toHaveProperty("assinatura");
    // E o `preparar` de uma conexão fora do catálogo recusa essa receita sem assinatura.
    const erros = await errosDoDominio({ id: CONEXAO, org_id: ORG }, receitaFora(), { receitaDoCatalogo: null, segredo: SEGREDO, hosts: aprovada.hosts }, compilar);
    expect(erros).toEqual(["sem a assinatura do manual conferido"]);
  });
});
