// delete-api-key (supabase/functions/delete-api-key/nucleo.ts, achados OAUTH-2
// e edge-b 2 e 8): só admin remove, todo registro da org para o serviço é
// desligado, cada segredo é sobrescrito uma vez, e o segredo que aparece em
// outro lugar (outro serviço, outra org ou conexão de CRM) só é desligado.
import { describe, it, expect, vi } from "vitest";
import {
  MSG_FALHA_COFRE, MSG_FALHA_REMOVER, MSG_SO_ADMIN_REMOVER, apagarChave, segredoCompartilhado,
  type PortasApagar, type UsoDoSegredo,
} from "../../supabase/functions/delete-api-key/nucleo";

const ORG = "11111111-1111-4111-8111-111111111111";
const OUTRA_ORG = "22222222-2222-4222-8222-222222222222";
const ADMIN = { userId: "aaaaaaaa-0000-4000-8000-000000000001", orgId: ORG, ehAdmin: true };
const MEMBRO = { userId: "bbbbbbbb-0000-4000-8000-000000000002", orgId: ORG, ehAdmin: false };

interface Linha { org_id: string; service_name: string; vault_secret_id: string; is_active: boolean }

function banco(linhas: Linha[], o: {
  crm?: string[];
  leituraFalha?: boolean;
  desligarFalha?: boolean;
  usoFalha?: boolean;
  cofreFalha?: string[];
} = {}) {
  const ordem: string[] = [];
  const log: string[] = [];
  const sobrescritos: string[] = [];
  const portas = {
    segredosDoServico: vi.fn<PortasApagar["segredosDoServico"]>(async (org, servico) => {
      ordem.push("ler");
      if (o.leituraFalha) throw new Error("leitura");
      return linhas.filter((l) => l.org_id === org && l.service_name === servico).map((l) => l.vault_secret_id);
    }),
    desligar: vi.fn<PortasApagar["desligar"]>(async (org, servico) => {
      ordem.push("desligar");
      if (o.desligarFalha) throw new Error("desligar");
      for (const l of linhas) if (l.org_id === org && l.service_name === servico) l.is_active = false;
    }),
    usoDoSegredo: vi.fn<PortasApagar["usoDoSegredo"]>(async (id) => {
      ordem.push(`uso:${id}`);
      if (o.usoFalha) throw new Error("uso");
      return {
        registros: linhas.filter((l) => l.vault_secret_id === id).map(({ org_id, service_name }) => ({ org_id, service_name })),
        conexoesCrm: (o.crm ?? []).filter((c) => c === id).length,
      };
    }),
    sobrescrever: vi.fn<PortasApagar["sobrescrever"]>(async (id) => {
      ordem.push(`sobrescrever:${id}`);
      if (o.cofreFalha?.includes(id)) throw new Error("cofre");
      sobrescritos.push(id);
    }),
    registrar: (t: string) => { log.push(t); },
  };
  return { portas, ordem, log, sobrescritos, linhas };
}

const linha = (p: Partial<Linha> & Pick<Linha, "vault_secret_id">): Linha =>
  ({ org_id: ORG, service_name: "resend", is_active: true, ...p });

describe("apagarChave", () => {
  it("membro é recusado e nada é lido nem desligado", async () => {
    const b = banco([linha({ vault_secret_id: "s1" })]);
    expect(await apagarChave(MEMBRO, { service_name: "resend" }, b.portas)).toEqual({ status: 403, corpo: { error: MSG_SO_ADMIN_REMOVER } });
    expect(b.ordem).toEqual([]);
  });

  it("sem sessão: 401; service_name inválido: 400", async () => {
    const b = banco([]);
    expect((await apagarChave(null, { service_name: "resend" }, b.portas)).status).toBe(401);
    expect((await apagarChave(ADMIN, { service_name: "" }, b.portas)).status).toBe(400);
    expect((await apagarChave(ADMIN, { service_name: 42 }, b.portas)).status).toBe(400);
    expect((await apagarChave(ADMIN, { service_name: "x".repeat(201) }, b.portas)).status).toBe(400);
    expect((await apagarChave(ADMIN, null, b.portas)).status).toBe(400);
    expect(b.ordem).toEqual([]);
  });

  it("desliga todas as linhas da org (de várias pessoas) e sobrescreve cada segredo uma vez", async () => {
    const b = banco([
      linha({ vault_secret_id: "s1" }),
      linha({ vault_secret_id: "s2", is_active: false }),
      linha({ vault_secret_id: "s1" }), // mesmo segredo em duas linhas do mesmo serviço
      linha({ vault_secret_id: "s9", org_id: OUTRA_ORG }), // outra org: não é tocada
    ]);
    expect(await apagarChave(ADMIN, { service_name: "resend" }, b.portas)).toEqual({ status: 200, corpo: { success: true } });
    expect(b.portas.desligar).toHaveBeenCalledWith(ORG, "resend");
    expect(b.linhas.filter((l) => l.org_id === ORG).every((l) => !l.is_active)).toBe(true);
    expect(b.linhas.find((l) => l.org_id === OUTRA_ORG)!.is_active).toBe(true);
    expect(b.sobrescritos.sort()).toEqual(["s1", "s2"]);
    // Desliga antes de mexer no cofre: a chave para de valer mesmo se o cofre falhar.
    expect(b.ordem.slice(0, 2)).toEqual(["ler", "desligar"]);
  });

  it.each([
    ["linha de outro serviço da mesma org", { vault_secret_id: "anth", service_name: "anthropic" }, []],
    ["linha de outra org", { vault_secret_id: "anth", org_id: OUTRA_ORG }, []],
    ["conexão de CRM", null, ["anth"]],
  ])("segredo compartilhado com %s: só desliga e registra no log", async (_caso, outra, crm) => {
    const linhas = [linha({ vault_secret_id: "anth", service_name: "chave_antiga" })];
    if (outra) linhas.push(linha(outra as Partial<Linha> & Pick<Linha, "vault_secret_id">));
    const b = banco(linhas, { crm: crm as string[] });
    expect(await apagarChave(ADMIN, { service_name: "chave_antiga" }, b.portas)).toEqual({ status: 200, corpo: { success: true } });
    expect(b.portas.sobrescrever).not.toHaveBeenCalled();
    expect(b.linhas[0].is_active).toBe(false);
    expect(b.log.some((t) => t.includes("compartilhado"))).toBe(true);
  });

  it("falha ao ler: 500 e não desliga", async () => {
    const b = banco([linha({ vault_secret_id: "s1" })], { leituraFalha: true });
    expect(await apagarChave(ADMIN, { service_name: "resend" }, b.portas)).toEqual({ status: 500, corpo: { error: MSG_FALHA_REMOVER } });
    expect(b.portas.desligar).not.toHaveBeenCalled();
  });

  it("falha ao desligar: 500 e o cofre fica como está", async () => {
    const b = banco([linha({ vault_secret_id: "s1" })], { desligarFalha: true });
    expect(await apagarChave(ADMIN, { service_name: "resend" }, b.portas)).toEqual({ status: 500, corpo: { error: MSG_FALHA_REMOVER } });
    expect(b.portas.sobrescrever).not.toHaveBeenCalled();
  });

  it("sem conferir o uso do segredo: não sobrescreve e responde 500 (repetir é seguro)", async () => {
    const b = banco([linha({ vault_secret_id: "s1" })], { usoFalha: true });
    expect(await apagarChave(ADMIN, { service_name: "resend" }, b.portas)).toEqual({ status: 500, corpo: { error: MSG_FALHA_COFRE } });
    expect(b.portas.sobrescrever).not.toHaveBeenCalled();
    expect(b.linhas[0].is_active).toBe(false);
  });

  it("falha do cofre: 500, segue com os outros segredos, e repetir termina o serviço", async () => {
    const linhas = [linha({ vault_secret_id: "s1" }), linha({ vault_secret_id: "s2" })];
    const b = banco(linhas, { cofreFalha: ["s1"] });
    expect(await apagarChave(ADMIN, { service_name: "resend" }, b.portas)).toEqual({ status: 500, corpo: { error: MSG_FALHA_COFRE } });
    expect(b.sobrescritos).toEqual(["s2"]);

    // Repetição: a leitura pega as linhas já desligadas e sobrescreve o que faltou.
    const deNovo = banco(linhas);
    expect(await apagarChave(ADMIN, { service_name: "resend" }, deNovo.portas)).toEqual({ status: 200, corpo: { success: true } });
    expect(deNovo.sobrescritos.sort()).toEqual(["s1", "s2"]);
  });

  it("sem linha nenhuma: 200 e nada a sobrescrever", async () => {
    const b = banco([]);
    expect(await apagarChave(ADMIN, { service_name: "resend" }, b.portas)).toEqual({ status: 200, corpo: { success: true } });
    expect(b.portas.desligar).toHaveBeenCalledTimes(1);
    expect(b.portas.sobrescrever).not.toHaveBeenCalled();
  });
});

describe("segredoCompartilhado", () => {
  const uso = (registros: UsoDoSegredo["registros"], conexoesCrm = 0): UsoDoSegredo => ({ registros, conexoesCrm });

  it("só linhas da própria org e serviço: não é compartilhado", () => {
    expect(segredoCompartilhado(uso([{ org_id: ORG, service_name: "resend" }, { org_id: ORG, service_name: "resend" }]), ORG, "resend")).toBe(false);
    expect(segredoCompartilhado(uso([]), ORG, "resend")).toBe(false);
  });

  it("outro serviço, outra org ou CRM: compartilhado", () => {
    expect(segredoCompartilhado(uso([{ org_id: ORG, service_name: "anthropic" }]), ORG, "resend")).toBe(true);
    expect(segredoCompartilhado(uso([{ org_id: OUTRA_ORG, service_name: "resend" }]), ORG, "resend")).toBe(true);
    expect(segredoCompartilhado(uso([], 1), ORG, "resend")).toBe(true);
  });
});
