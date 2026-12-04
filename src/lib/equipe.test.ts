// Function equipe (achado S11): as regras do núcleo com portas falsas. Nada
// sai da máquina.
import { describe, it, expect, vi } from "vitest";
import {
  BAN_BLOQUEIO, BAN_LIBERA, MAX_CANAIS, MSG_AUTH_BLOQUEAR, MSG_AUTH_LIBERAR, MSG_BANCO, MSG_CANAIS, MSG_OUTRA_ORG,
  MSG_PAPEL, MSG_SI_DESATIVAR, MSG_SI_REJEITAR, MSG_UNICO_ADMIN,
  type CamposPerfil, type Papel, type PortasEquipe, executarEquipe,
} from "../../supabase/functions/equipe/nucleo";
import type { UsuarioAtivo } from "../../supabase/functions/_shared/usuario";

const ORG = "11111111-1111-4111-8111-111111111111";
const OUTRA_ORG = "22222222-2222-4222-8222-222222222222";
const ATOR: UsuarioAtivo = { userId: "aaaaaaaa-0000-4000-8000-000000000001", orgId: ORG, ehAdmin: true };
const ALVO = "bbbbbbbb-0000-4000-8000-000000000002";
const DE_FORA = "cccccccc-0000-4000-8000-000000000003";

interface Opcoes {
  admins?: number;
  bancoFalha?: boolean;
  authFalha?: boolean;
  authSumiu?: boolean;
}

function falsas(o: Opcoes = {}) {
  const ordem: string[] = [];
  const orgs: Record<string, string> = { [ATOR.userId]: ORG, [ALVO]: ORG, [DE_FORA]: OUTRA_ORG };
  const portas = {
    orgDoAlvo: vi.fn<PortasEquipe["orgDoAlvo"]>(async (id) => {
      if (o.bancoFalha) throw new Error("banco");
      return orgs[id] ?? null;
    }),
    adminsAtivos: vi.fn<PortasEquipe["adminsAtivos"]>(async () => o.admins ?? 2),
    atualizarPerfil: vi.fn<PortasEquipe["atualizarPerfil"]>(async (_id: string, _org: string, _c: CamposPerfil) => {
      ordem.push("perfil");
      return true;
    }),
    trocarPapel: vi.fn<PortasEquipe["trocarPapel"]>(async (_id: string, _p: Papel) => { ordem.push("papel"); }),
    banir: vi.fn<PortasEquipe["banir"]>(async () => {
      ordem.push("auth");
      if (o.authFalha) throw new Error("auth");
      return o.authSumiu ? "sumiu" : "ok";
    }),
  };
  return { portas, ordem };
}

const pedir = (acao: string, extra: Record<string, unknown> = {}, user_id = ALVO) => ({ acao, user_id, ...extra });

describe("equipe: cada ação", () => {
  it("aprovar grava is_approved e não mexe no login", async () => {
    const { portas } = falsas();
    const r = await executarEquipe(ATOR, pedir("aprovar"), portas);
    expect(r).toEqual({ status: 200, corpo: { ok: true } });
    expect(portas.atualizarPerfil).toHaveBeenCalledWith(ALVO, ORG, { is_approved: true });
    expect(portas.banir).not.toHaveBeenCalled();
  });

  it("rejeitar desliga e desaprova, depois bloqueia o login", async () => {
    const { portas, ordem } = falsas();
    const r = await executarEquipe(ATOR, pedir("rejeitar"), portas);
    expect(r.status).toBe(200);
    expect(portas.atualizarPerfil).toHaveBeenCalledWith(ALVO, ORG, { is_active: false, is_approved: false });
    expect(portas.banir).toHaveBeenCalledWith(ALVO, BAN_BLOQUEIO);
    expect(ordem).toEqual(["perfil", "auth"]);
  });

  it("desativar desliga e bloqueia, nessa ordem", async () => {
    const { portas, ordem } = falsas();
    const r = await executarEquipe(ATOR, pedir("desativar"), portas);
    expect(r.status).toBe(200);
    expect(portas.atualizarPerfil).toHaveBeenCalledWith(ALVO, ORG, { is_active: false });
    expect(portas.banir).toHaveBeenCalledWith(ALVO, BAN_BLOQUEIO);
    expect(ordem).toEqual(["perfil", "auth"]);
  });

  it("reativar liga e libera o login", async () => {
    const { portas, ordem } = falsas();
    const r = await executarEquipe(ATOR, pedir("reativar"), portas);
    expect(r.status).toBe(200);
    expect(portas.atualizarPerfil).toHaveBeenCalledWith(ALVO, ORG, { is_active: true });
    expect(portas.banir).toHaveBeenCalledWith(ALVO, BAN_LIBERA);
    expect(ordem).toEqual(["perfil", "auth"]);
  });

  it("trocar_papel grava o novo papel", async () => {
    const { portas } = falsas();
    const r = await executarEquipe(ATOR, pedir("trocar_papel", { papel: "admin" }), portas);
    expect(r.status).toBe(200);
    expect(portas.trocarPapel).toHaveBeenCalledWith(ALVO, "admin");
  });

  it("trocar_papel sem papel válido → 400", async () => {
    const { portas } = falsas();
    const r = await executarEquipe(ATOR, pedir("trocar_papel", { papel: "dono" }), portas);
    expect(r).toEqual({ status: 400, corpo: { error: MSG_PAPEL } });
    expect(portas.trocarPapel).not.toHaveBeenCalled();
  });

  it("canais grava a lista (sem repetidos); vazia vale", async () => {
    const { portas } = falsas();
    expect((await executarEquipe(ATOR, pedir("canais", { canais: ["a", "b", "a"] }), portas)).status).toBe(200);
    expect(portas.atualizarPerfil).toHaveBeenCalledWith(ALVO, ORG, { assigned_channels: ["a", "b"] });
    expect((await executarEquipe(ATOR, pedir("canais", { canais: [] }), portas)).status).toBe(200);
    expect(portas.atualizarPerfil).toHaveBeenLastCalledWith(ALVO, ORG, { assigned_channels: [] });
  });

  it("canais: mais de 20, texto acima de 40, não-texto ou sem lista → 400", async () => {
    const { portas } = falsas();
    const muitos = Array.from({ length: MAX_CANAIS + 1 }, (_, i) => `c${i}`);
    for (const canais of [muitos, ["x".repeat(41)], [1], ["ok", null], "a", undefined]) {
      const r = await executarEquipe(ATOR, pedir("canais", { canais }), portas);
      expect(r).toEqual({ status: 400, corpo: { error: MSG_CANAIS } });
    }
    expect(portas.atualizarPerfil).not.toHaveBeenCalled();
  });

  it("ação desconhecida, user_id que não é uuid ou corpo vazio → 400 sem tocar no banco", async () => {
    const { portas } = falsas();
    for (const corpo of [pedir("apagar"), pedir("aprovar", {}, "nao-e-uuid"), null, [], "x"]) {
      expect((await executarEquipe(ATOR, corpo, portas)).status).toBe(400);
    }
    expect(portas.orgDoAlvo).not.toHaveBeenCalled();
  });
});

describe("equipe: mesma empresa", () => {
  it.each(["aprovar", "rejeitar", "desativar", "reativar", "canais", "trocar_papel"])(
    "%s em alguém de outra empresa → 404, nada gravado",
    async (acao) => {
      const { portas } = falsas();
      const r = await executarEquipe(ATOR, pedir(acao, { papel: "member", canais: [] }, DE_FORA), portas);
      expect(r).toEqual({ status: 404, corpo: { error: MSG_OUTRA_ORG } });
      expect(portas.atualizarPerfil).not.toHaveBeenCalled();
      expect(portas.trocarPapel).not.toHaveBeenCalled();
      expect(portas.banir).not.toHaveBeenCalled();
    },
  );

  it("alvo sem perfil → 404", async () => {
    const { portas } = falsas();
    const r = await executarEquipe(ATOR, pedir("aprovar", {}, "dddddddd-0000-4000-8000-000000000004"), portas);
    expect(r.status).toBe(404);
  });

  it("perfil que não mudou (UPDATE com 0 linhas) → 404, sem mexer no login", async () => {
    const { portas } = falsas();
    portas.atualizarPerfil.mockResolvedValueOnce(false);
    const r = await executarEquipe(ATOR, pedir("desativar"), portas);
    expect(r.status).toBe(404);
    expect(portas.banir).not.toHaveBeenCalled();
  });
});

describe("equipe: a si mesmo", () => {
  it("não desativa a si mesmo (403)", async () => {
    const { portas } = falsas();
    const r = await executarEquipe(ATOR, pedir("desativar", {}, ATOR.userId), portas);
    expect(r).toEqual({ status: 403, corpo: { error: MSG_SI_DESATIVAR } });
    expect(portas.atualizarPerfil).not.toHaveBeenCalled();
  });

  it("não rejeita a si mesmo (403), nem com o id em maiúsculas", async () => {
    const { portas } = falsas();
    const r = await executarEquipe(ATOR, pedir("rejeitar", {}, ATOR.userId.toUpperCase()), portas);
    expect(r).toEqual({ status: 403, corpo: { error: MSG_SI_REJEITAR } });
    expect(portas.banir).not.toHaveBeenCalled();
  });

  it("único admin não se rebaixa (403)", async () => {
    const { portas } = falsas({ admins: 1 });
    const r = await executarEquipe(ATOR, pedir("trocar_papel", { papel: "member" }, ATOR.userId), portas);
    expect(r).toEqual({ status: 403, corpo: { error: MSG_UNICO_ADMIN } });
    expect(portas.trocarPapel).not.toHaveBeenCalled();
  });

  it("com outro admin ativo, pode se rebaixar", async () => {
    const { portas } = falsas({ admins: 2 });
    const r = await executarEquipe(ATOR, pedir("trocar_papel", { papel: "member" }, ATOR.userId), portas);
    expect(r.status).toBe(200);
    expect(portas.trocarPapel).toHaveBeenCalledWith(ATOR.userId, "member");
  });

  it("rebaixar outra pessoa não conta os admins", async () => {
    const { portas } = falsas({ admins: 1 });
    const r = await executarEquipe(ATOR, pedir("trocar_papel", { papel: "member" }), portas);
    expect(r.status).toBe(200);
    expect(portas.adminsAtivos).not.toHaveBeenCalled();
  });
});

describe("equipe: falhas", () => {
  it.each([
    ["desativar", MSG_AUTH_BLOQUEAR],
    ["rejeitar", MSG_AUTH_BLOQUEAR],
    ["reativar", MSG_AUTH_LIBERAR],
  ])("%s com o Auth falhando → 500, com o perfil já gravado", async (acao, msg) => {
    const { portas, ordem } = falsas({ authFalha: true });
    const r = await executarEquipe(ATOR, pedir(acao), portas);
    expect(r).toEqual({ status: 500, corpo: { error: msg } });
    expect(ordem).toEqual(["perfil", "auth"]);
  });

  it("usuário que sumiu do Auth conta como feito", async () => {
    const { portas } = falsas({ authSumiu: true });
    for (const acao of ["desativar", "rejeitar", "reativar"]) {
      expect(await executarEquipe(ATOR, pedir(acao), portas)).toEqual({ status: 200, corpo: { ok: true } });
    }
  });

  it("erro do banco → 500 sem tocar no Auth", async () => {
    const { portas } = falsas({ bancoFalha: true });
    const r = await executarEquipe(ATOR, pedir("desativar"), portas);
    expect(r).toEqual({ status: 500, corpo: { error: MSG_BANCO } });
    expect(portas.banir).not.toHaveBeenCalled();
  });

  it("quem não é admin é recusado (403), mesmo se o index.ts falhar em conferir", async () => {
    const { portas } = falsas();
    const r = await executarEquipe({ ...ATOR, ehAdmin: false }, pedir("aprovar"), portas);
    expect(r.status).toBe(403);
    expect(portas.orgDoAlvo).not.toHaveBeenCalled();
  });
});
