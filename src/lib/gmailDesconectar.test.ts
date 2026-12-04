// INT-1: desconectar o Gmail revoga no Google (melhor esforço) e apaga os tokens,
// só da conta de quem chama (supabase/functions/email-settings/desconectar.ts).
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CAMPOS_DESCONECTADO, type ConexaoGmailTokens, desconectarGmail, MSG_CONTA_NAO_ENCONTRADA, MSG_FALHA_DESCONECTAR, type PortasDesconectar,
  revogarNoGoogle, URL_REVOGAR_GOOGLE,
} from "../../supabase/functions/email-settings/desconectar";

interface Linha extends ConexaoGmailTokens { user_id: string; org_id: string; is_active: boolean; token_expiry: string | null }

function banco(linhas: Linha[], revogar: PortasDesconectar["revogar"] = async () => {}) {
  const revogados: string[] = [];
  const portas: PortasDesconectar = {
    linhasDoUsuario: async (uid, oid) => linhas.filter((l) => l.user_id === uid && l.org_id === oid),
    revogar: async (t) => { revogados.push(t); await revogar(t); },
    emailsDeOutros: async (uid, oid) => linhas.filter((l) => l.org_id === oid && l.user_id !== uid && l.is_active).map((l) => l.email ?? ""),
    apagarTokens: async (uid, oid) => {
      for (const l of linhas) if (l.user_id === uid && l.org_id === oid) Object.assign(l, CAMPOS_DESCONECTADO);
      return true;
    },
  };
  return { portas, revogados };
}

const linha = (extra: Partial<Linha> = {}): Linha => ({
  id: "c1", user_id: "u1", org_id: "o1", is_active: true, access_token: "ya29.acesso", refresh_token: "1//refresh", token_expiry: "2026-11-20T12:00:00Z", ...extra,
});

afterEach(() => vi.restoreAllMocks());

describe("desconectarGmail", () => {
  it("revoga o refresh token e apaga os dois tokens e a validade", async () => {
    const l = linha();
    const { portas, revogados } = banco([l]);
    expect(await desconectarGmail(portas, { id: "c1", userId: "u1", orgId: "o1" })).toEqual({ ok: true, revogado: true });
    expect(revogados).toEqual(["1//refresh"]);
    expect(l).toMatchObject({ is_active: false, access_token: null, refresh_token: null, token_expiry: null });
  });

  it("se o Google falha, os tokens saem do banco do mesmo jeito", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const l = linha({ refresh_token: null });
    const { portas, revogados } = banco([l], async () => { throw new Error("fora do ar"); });
    expect(await desconectarGmail(portas, { id: "c1", userId: "u1", orgId: "o1" })).toEqual({ ok: true, revogado: false });
    expect(revogados).toEqual(["ya29.acesso"]);
    expect(l.access_token).toBeNull();
    expect(l.is_active).toBe(false);
  });

  it("a conta de outra pessoa ou de outra empresa não é tocada", async () => {
    const deOutro = linha({ user_id: "u2" });
    const deOutraOrg = linha({ id: "c2", org_id: "o2" });
    const { portas, revogados } = banco([deOutro, deOutraOrg]);
    expect(await desconectarGmail(portas, { id: "c1", userId: "u1", orgId: "o1" })).toEqual({ ok: false, status: 404, erro: MSG_CONTA_NAO_ENCONTRADA });
    expect(await desconectarGmail(portas, { id: "c2", userId: "u1", orgId: "o1" })).toMatchObject({ ok: false, status: 404 });
    expect(revogados).toEqual([]);
    expect(deOutro.refresh_token).toBe("1//refresh");
    expect(deOutraOrg.is_active).toBe(true);
  });

  it("apaga e revoga também as linhas antigas do usuário na empresa, não só a ativa", async () => {
    const ativa = linha();
    const antiga = linha({ id: "c0", is_active: false, refresh_token: "1//antigo" });
    const antigaSoAcesso = linha({ id: "c00", is_active: false, refresh_token: null, access_token: "ya29.velho" });
    const deOutro = linha({ id: "c9", user_id: "u2" });
    const { portas, revogados } = banco([ativa, antiga, antigaSoAcesso, deOutro]);
    expect(await desconectarGmail(portas, { id: "c1", userId: "u1", orgId: "o1" })).toEqual({ ok: true, revogado: true });
    expect(revogados.sort()).toEqual(["1//antigo", "1//refresh", "ya29.velho"]);
    for (const l of [ativa, antiga, antigaSoAcesso]) {
      expect(l).toMatchObject({ is_active: false, access_token: null, refresh_token: null, token_expiry: null });
    }
    expect(deOutro).toMatchObject({ is_active: true, refresh_token: "1//refresh" });
  });

  it("o mesmo token em duas linhas é revogado uma vez só", async () => {
    const { portas, revogados } = banco([linha(), linha({ id: "c0", is_active: false })]);
    await desconectarGmail(portas, { id: "c1", userId: "u1", orgId: "o1" });
    expect(revogados).toEqual(["1//refresh"]);
  });

  it("sem id, recusa", async () => {
    const { portas } = banco([linha()]);
    expect(await desconectarGmail(portas, { id: undefined, userId: "u1", orgId: "o1" })).toMatchObject({ ok: false, status: 400 });
  });

  it("banco falhou na leitura: pede para tentar de novo, sem revogar nem gravar", async () => {
    const l = linha();
    const { portas, revogados } = banco([l]);
    portas.linhasDoUsuario = async () => null;
    expect(await desconectarGmail(portas, { id: "c1", userId: "u1", orgId: "o1" })).toEqual({ ok: false, status: 500, erro: MSG_FALHA_DESCONECTAR });
    expect(revogados).toEqual([]);
    expect(l.refresh_token).toBe("1//refresh");
  });

  it("a caixa que um colega da empresa também usa sai do banco, mas não é revogada no Google", async () => {
    const minha = linha({ email: "Contato@Empresa.com" });
    const minhaOutra = linha({ id: "c0", is_active: false, email: "eu@empresa.com", refresh_token: "1//minha" });
    const doColega = linha({ id: "c9", user_id: "u2", email: " contato@empresa.com", refresh_token: "1//colega" });
    const deOutraEmpresa = linha({ id: "c8", user_id: "u3", org_id: "o2", email: "eu@empresa.com", refresh_token: "1//outra" });
    const { portas, revogados } = banco([minha, minhaOutra, doColega, deOutraEmpresa]);
    expect(await desconectarGmail(portas, { id: "c1", userId: "u1", orgId: "o1" })).toEqual({ ok: true, revogado: true });
    // Só a que ninguém mais da empresa usa (a de outra empresa não conta).
    expect(revogados).toEqual(["1//minha"]);
    expect(minha).toMatchObject({ is_active: false, access_token: null, refresh_token: null });
    expect(doColega).toMatchObject({ is_active: true, refresh_token: "1//colega" });
  });

  it("sem conseguir ler as contas dos colegas, nada é revogado, mas os tokens saem do banco", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const l = linha();
    const { portas, revogados } = banco([l]);
    portas.emailsDeOutros = async () => null;
    expect(await desconectarGmail(portas, { id: "c1", userId: "u1", orgId: "o1" })).toEqual({ ok: true, revogado: false });
    expect(revogados).toEqual([]);
    expect(l).toMatchObject({ is_active: false, access_token: null, refresh_token: null });
  });

  it("banco recusou a gravação: erro, sem dizer que desconectou", async () => {
    const { portas } = banco([linha()]);
    portas.apagarTokens = async () => false;
    expect(await desconectarGmail(portas, { id: "c1", userId: "u1", orgId: "o1" })).toMatchObject({ ok: false, status: 500 });
  });
});

describe("revogarNoGoogle", () => {
  it("manda o token por formulário para o endpoint de revogação", async () => {
    const buscar = vi.fn(async () => new Response("", { status: 200 }));
    await revogarNoGoogle("1//refresh", buscar as unknown as typeof fetch);
    const [url, init] = buscar.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(URL_REVOGAR_GOOGLE);
    expect(init.method).toBe("POST");
    expect(new URLSearchParams(String(init.body)).get("token")).toBe("1//refresh");
  });

  it("token já inválido (400) conta como revogado; 500 é falha", async () => {
    await expect(revogarNoGoogle("x", (async () => new Response("", { status: 400 })) as unknown as typeof fetch)).resolves.toBeUndefined();
    await expect(revogarNoGoogle("x", (async () => new Response("", { status: 500 })) as unknown as typeof fetch)).rejects.toThrow("500");
  });
});
