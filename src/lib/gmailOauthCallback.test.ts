// SEG-9: a volta do Google não termina a conexão do Gmail. Ela leva code e
// state para a tela, e só a sessão de quem começou troca o code
// (supabase/functions/gmail-oauth-callback/nucleo.ts).
import { describe, expect, it, vi } from "vitest";
import {
  CAMINHO_PADRAO, CAMPOS_DESCONECTADO, MSG_FALHA_GRAVAR, MSG_GOOGLE_RECUSOU, MSG_OUTRA_PESSOA, MSG_SEM_CREDENCIAL,
  MSG_VENCEU, TEXTO_ESTADO_INVALIDO, TEXTO_ORIGEM_RECUSADA, caminhoDaVolta, finalizar, processarVolta,
  type EstadoGmail, type NovaConexao, type PortasFinalizar, type PortasVolta,
} from "../../supabase/functions/gmail-oauth-callback/nucleo";
import type { ResultadoUsuario } from "../../supabase/functions/_shared/usuario";

const ORIGEM = "https://meu-crm.lovable.app";
const STATE = "corpo-assinado.assinatura";
const AGORA = Date.parse("2026-11-20T12:00:00.000Z");
const ESTADO: EstadoGmail = { user_id: "u1", org_id: "o1", redirect_path: "/inbox", app_origin: ORIGEM };

function volta(estado: EstadoGmail | null = ESTADO, origemAceita: string | null = ORIGEM): PortasVolta {
  return {
    lerEstado: async (raw) => (raw === STATE ? estado : null),
    origemDaVolta: async (bruta) => (bruta === origemAceita ? origemAceita : null),
  };
}

const params = (q: Record<string, string>) => new URLSearchParams(q);

describe("volta do Google (GET)", () => {
  it("leva code e state para o caminho do estado, sem trocar o code", async () => {
    const r = await processarVolta(params({ code: "4/abc", state: STATE }), volta());
    expect(r).toEqual({ tipo: "redirecionar", location: `${ORIGEM}/inbox?gmail_code=4%2Fabc&gmail_state=${encodeURIComponent(STATE)}` });
  });

  it("usa & quando o caminho já tem ?", async () => {
    const r = await processarVolta(params({ code: "c1", state: STATE }), volta({ ...ESTADO, redirect_path: "/setup?passo=email" }));
    expect(r).toMatchObject({ location: `${ORIGEM}/setup?passo=email&gmail_code=c1&gmail_state=${encodeURIComponent(STATE)}` });
  });

  it("sem code (a pessoa negou): email_error=cancelado", async () => {
    expect(await processarVolta(params({ state: STATE, error: "access_denied" }), volta()))
      .toEqual({ tipo: "redirecionar", location: `${ORIGEM}/inbox?email_error=cancelado` });
    expect(await processarVolta(params({ state: STATE }), volta({ ...ESTADO, redirect_path: "/setup?x=1" })))
      .toEqual({ tipo: "redirecionar", location: `${ORIGEM}/setup?x=1&email_error=cancelado` });
  });

  it("state inválido ou vencido: a frase curta, sem redirecionar", async () => {
    for (const q of [{ code: "c1", state: "outro" }, { code: "c1" }]) {
      expect(await processarVolta(params(q), volta()), JSON.stringify(q)).toEqual({ tipo: "texto", status: 400, texto: TEXTO_ESTADO_INVALIDO });
    }
    expect(TEXTO_ESTADO_INVALIDO).toBe("Não deu para terminar a conexão. Feche esta aba, volte ao FlowCRM e conecte o Gmail de novo.");
  });

  it("origem que não é o endereço do app: o code não sai daqui, e a frase manda abrir pelo endereço publicado", async () => {
    const r = await processarVolta(params({ code: "c1", state: STATE }), volta({ ...ESTADO, app_origin: "https://site-de-quem-comecou.com" }));
    expect(r).toEqual({ tipo: "texto", status: 400, texto: TEXTO_ORIGEM_RECUSADA });
    expect(TEXTO_ORIGEM_RECUSADA).toBe("Não deu para terminar a conexão. Abra o Flow CRM pelo endereço publicado e conecte o Gmail de novo.");
    expect(JSON.stringify(r)).not.toContain("c1");
  });

  it("as frases curtas saem sem tag: o domínio padrão do Supabase não mostra HTML", () => {
    for (const t of [TEXTO_ESTADO_INVALIDO, TEXTO_ORIGEM_RECUSADA]) expect(t).not.toMatch(/[<>]/);
  });

  it("caminho que sairia da origem vira /inbox", () => {
    for (const c of ["//evil.com", "/\\evil.com", "@evil.com", "/x@evil.com", "https://evil.com", "", "inbox", "/a b"]) {
      expect(caminhoDaVolta(c, ORIGEM), c).toBe(CAMINHO_PADRAO);
    }
    expect(caminhoDaVolta("/setup", ORIGEM)).toBe("/setup");
  });

  it("a volta usa o caminho limpo: um caminho do estado que sairia da origem vira /inbox", async () => {
    const r = await processarVolta(params({ code: "c1", state: STATE }), volta({ ...ESTADO, redirect_path: "@evil.com/x" }));
    expect(r).toMatchObject({ location: `${ORIGEM}/inbox?gmail_code=c1&gmail_state=${encodeURIComponent(STATE)}` });
    expect(new URL((r as { location: string }).location).origin).toBe(ORIGEM);
  });
});

// --- finalizar ---------------------------------------------------------------

interface Linha { id: string; user_id: string; org_id: string; email: string; access_token: string | null; refresh_token: string | null; is_active: boolean; token_expiry: string | null }

function cenario(
  extra: Partial<PortasFinalizar> = {},
  sessao: ResultadoUsuario = { ok: true, usuario: { userId: "u1", orgId: "o1", ehAdmin: false } },
  maisLinhas: Linha[] = [],
  /** Simula um índice único parcial: só uma linha ativa por pessoa na empresa. */
  indiceUnico = false,
) {
  const linhas: Linha[] = [
    { id: "a1", user_id: "u1", org_id: "o1", email: "velha@gmail.com", access_token: "AT-velha", refresh_token: "RT-velha", is_active: false, token_expiry: null },
    { id: "a2", user_id: "u1", org_id: "o1", email: "eu@gmail.com", access_token: "AT-mesma", refresh_token: "RT-mesma", is_active: true, token_expiry: null },
    { id: "b1", user_id: "u2", org_id: "o1", email: "colega@gmail.com", access_token: "AT-colega", refresh_token: "RT-colega", is_active: true, token_expiry: null },
    ...maisLinhas,
  ];
  const gravadas: NovaConexao[] = [];
  const revogados: string[] = [];
  /** Ordem das operações que mexem em dado ou no Google. */
  const passos: string[] = [];
  const trocarCode = vi.fn<PortasFinalizar["trocarCode"]>(async () => ({ access_token: "AT-nova", refresh_token: "RT-nova", expires_in: 3600 }));
  const portas: PortasFinalizar = {
    sessao: async () => sessao,
    lerEstado: async (raw) => (raw === STATE ? ESTADO : null),
    credenciais: async () => ({ clientId: "cid", clientSecret: "csecret" }),
    redirectUri: "https://x.supabase.co/functions/v1/gmail-oauth-callback",
    trocarCode,
    emailDaConta: async () => "Eu@Gmail.com",
    linhasDoUsuario: async (uid, oid) => linhas.filter((l) => l.user_id === uid && l.org_id === oid),
    revogar: async (t) => { passos.push(`revogar ${t}`); revogados.push(t); },
    emailsDeOutros: async (uid, oid) => linhas.filter((l) => l.org_id === oid && l.user_id !== uid && l.is_active).map((l) => l.email),
    apagarTokens: async (uid, oid, menosId) => {
      passos.push("apagar");
      for (const l of linhas) if (l.user_id === uid && l.org_id === oid && l.id !== menosId) Object.assign(l, CAMPOS_DESCONECTADO);
      return true;
    },
    desativar: async (uid, oid, ids) => {
      passos.push(`desativar ${ids.join(",")}`);
      for (const l of linhas) if (l.user_id === uid && l.org_id === oid && ids.includes(l.id)) l.is_active = false;
      return true;
    },
    reativar: async (uid, oid, ids) => {
      passos.push(`reativar ${ids.join(",")}`);
      for (const l of linhas) if (l.user_id === uid && l.org_id === oid && ids.includes(l.id)) l.is_active = true;
      return true;
    },
    gravar: async (linha) => {
      passos.push("gravar");
      if (indiceUnico && linhas.some((l) => l.user_id === linha.user_id && l.org_id === linha.org_id && l.is_active)) return null;
      gravadas.push(linha);
      linhas.push({ id: "nova", ...linha });
      return "nova";
    },
    agoraMs: AGORA,
    ...extra,
  };
  return { portas, linhas, gravadas, revogados, passos, trocarCode };
}

describe("finalizar (POST)", () => {
  it("sessão de outra pessoa: 403 e o code não é trocado", async () => {
    const c = cenario({}, { ok: true, usuario: { userId: "u2", orgId: "o1", ehAdmin: true } });
    expect(await finalizar({ code: "c1", state: STATE }, c.portas)).toEqual({ status: 403, corpo: { ok: false, error: MSG_OUTRA_PESSOA } });
    expect(c.trocarCode).not.toHaveBeenCalled();
    expect(c.gravadas).toEqual([]);
  });

  it("mesma pessoa em outra empresa: 403 sem trocar", async () => {
    const c = cenario({}, { ok: true, usuario: { userId: "u1", orgId: "o2", ehAdmin: false } });
    expect(await finalizar({ code: "c1", state: STATE }, c.portas)).toMatchObject({ status: 403 });
    expect(c.trocarCode).not.toHaveBeenCalled();
  });

  it("sem login: a recusa da sessão, sem trocar", async () => {
    const c = cenario({}, { ok: false, status: 401, erro: "Sua sessão expirou. Entre de novo." });
    expect(await finalizar({ code: "c1", state: STATE }, c.portas)).toEqual({ status: 401, corpo: { ok: false, error: "Sua sessão expirou. Entre de novo." } });
    expect(c.trocarCode).not.toHaveBeenCalled();
  });

  it("state inválido ou vencido: 400", async () => {
    const c = cenario();
    expect(await finalizar({ code: "c1", state: "vencido" }, c.portas)).toEqual({ status: 400, corpo: { ok: false, error: MSG_VENCEU } });
    expect(await finalizar({ code: "", state: STATE }, c.portas)).toMatchObject({ status: 400 });
    expect(c.trocarCode).not.toHaveBeenCalled();
  });

  it("certo: troca com o mesmo redirect_uri, limpa as linhas antigas e grava a nova ativa", async () => {
    const c = cenario();
    expect(await finalizar({ code: "c1", state: STATE }, c.portas)).toEqual({ status: 200, corpo: { ok: true, email: "Eu@Gmail.com" } });
    expect(c.trocarCode).toHaveBeenCalledWith({ code: "c1", clientId: "cid", clientSecret: "csecret", redirectUri: "https://x.supabase.co/functions/v1/gmail-oauth-callback" });
    // As antigas da pessoa saem do banco; a nova e a do colega ficam.
    expect(c.linhas.filter((l) => l.user_id === "u1" && l.id !== "nova").every((l) => l.access_token === null && l.refresh_token === null && !l.is_active)).toBe(true);
    expect(c.linhas.find((l) => l.id === "nova")).toMatchObject({ access_token: "AT-nova", refresh_token: "RT-nova", is_active: true });
    expect(c.linhas.find((l) => l.id === "b1")).toMatchObject({ access_token: "AT-colega", is_active: true });
    // Só a conta Google que mudou é revogada: revogar a mesma conta levaria o token novo junto.
    expect(c.revogados).toEqual(["RT-velha"]);
    expect(c.gravadas).toEqual([{
      org_id: "o1", user_id: "u1", provider: "gmail", email: "Eu@Gmail.com", access_token: "AT-nova", refresh_token: "RT-nova",
      token_expiry: new Date(AGORA + 3600_000).toISOString(), is_active: true,
    }]);
  });

  it("sem credencial do Google: 400 com frase fixa", async () => {
    const c = cenario({ credenciais: async () => ({ clientId: null, clientSecret: "x" }) });
    expect(await finalizar({ code: "c1", state: STATE }, c.portas)).toEqual({ status: 400, corpo: { ok: false, error: MSG_SEM_CREDENCIAL } });
    expect(c.trocarCode).not.toHaveBeenCalled();
  });

  it("erro do Google: 502 com frase fixa, sem a mensagem crua, e nada é gravado", async () => {
    for (const trocarCode of [async () => null, async () => { throw new Error("invalid_grant: Bad Request token=xyz"); }]) {
      const c = cenario({ trocarCode });
      const r = await finalizar({ code: "c1", state: STATE }, c.portas);
      expect(r).toEqual({ status: 502, corpo: { ok: false, error: MSG_GOOGLE_RECUSOU } });
      expect(JSON.stringify(r)).not.toMatch(/invalid_grant|xyz/);
      expect(c.gravadas).toEqual([]);
      expect(c.linhas.find((l) => l.id === "a2")?.access_token).toBe("AT-mesma");
    }
  });

  it("o banco falha: 500 com frase fixa", async () => {
    expect(await finalizar({ code: "c1", state: STATE }, cenario({ linhasDoUsuario: async () => null }).portas)).toEqual({ status: 500, corpo: { ok: false, error: MSG_FALHA_GRAVAR } });
    expect(await finalizar({ code: "c1", state: STATE }, cenario({ gravar: async () => null }).portas)).toMatchObject({ status: 500 });
  });

  it("sem o e-mail da conta nova, nenhuma antiga é revogada (só sai do banco)", async () => {
    const c = cenario({ emailDaConta: async () => "" });
    expect(await finalizar({ code: "c1", state: STATE }, c.portas)).toMatchObject({ status: 200 });
    expect(c.revogados).toEqual([]);
    expect(c.linhas.find((l) => l.id === "a1")?.refresh_token).toBeNull();
  });

  it("desativa as ativas, grava a nova, e só depois apaga os tokens e revoga", async () => {
    const c = cenario();
    await finalizar({ code: "c1", state: STATE }, c.portas);
    expect(c.passos).toEqual(["desativar a2", "gravar", "apagar", "revogar RT-velha"]);
  });

  it("com um índice único nas linhas ativas, reconectar funciona", async () => {
    const c = cenario({}, undefined, [], true);
    expect(await finalizar({ code: "c1", state: STATE }, c.portas)).toMatchObject({ status: 200 });
    expect(c.linhas.filter((l) => l.user_id === "u1" && l.is_active).map((l) => l.id)).toEqual(["nova"]);
  });

  it("se gravar a nova falhar, só as que estavam ativas voltam, e nada é apagado nem revogado", async () => {
    const c = cenario({}, undefined, [], true);
    c.portas.gravar = async () => { c.passos.push("gravar"); return null; };
    expect(await finalizar({ code: "c1", state: STATE }, c.portas)).toEqual({ status: 500, corpo: { ok: false, error: MSG_FALHA_GRAVAR } });
    expect(c.passos).toEqual(["desativar a2", "gravar", "reativar a2"]);
    expect(c.linhas.find((l) => l.id === "a2")).toMatchObject({ access_token: "AT-mesma", refresh_token: "RT-mesma", is_active: true });
    // A que já estava desativada continua desativada, com os tokens.
    expect(c.linhas.find((l) => l.id === "a1")).toMatchObject({ refresh_token: "RT-velha", is_active: false });
    expect(c.revogados).toEqual([]);
  });

  it("se desativar as antigas falhar, nada é gravado, apagado nem revogado", async () => {
    const c = cenario({ desativar: async () => false });
    expect(await finalizar({ code: "c1", state: STATE }, c.portas)).toEqual({ status: 500, corpo: { ok: false, error: MSG_FALHA_GRAVAR } });
    expect(c.gravadas).toEqual([]);
    expect(c.passos).toEqual([]);
    expect(c.linhas.find((l) => l.id === "a2")).toMatchObject({ access_token: "AT-mesma", is_active: true });
  });

  it("se apagar as antigas falhar, nada é revogado", async () => {
    const c = cenario({ apagarTokens: async () => false });
    expect(await finalizar({ code: "c1", state: STATE }, c.portas)).toMatchObject({ status: 500 });
    expect(c.revogados).toEqual([]);
  });

  it("conta antiga que um colega da empresa também usa: sai do banco, mas não é revogada no Google", async () => {
    const colega: Linha = { id: "b2", user_id: "u3", org_id: "o1", email: " Velha@Gmail.com", access_token: "AT-c3", refresh_token: "RT-c3", is_active: true, token_expiry: null };
    const c = cenario({}, undefined, [colega]);
    expect(await finalizar({ code: "c1", state: STATE }, c.portas)).toMatchObject({ status: 200 });
    expect(c.revogados).toEqual([]);
    expect(c.linhas.find((l) => l.id === "a1")?.refresh_token).toBeNull();
    expect(c.linhas.find((l) => l.id === "b2")).toMatchObject({ refresh_token: "RT-c3", is_active: true });
  });

  it("sem conseguir ler as contas dos colegas, nenhuma antiga é revogada (só sai do banco)", async () => {
    const c = cenario({ emailsDeOutros: async () => null });
    expect(await finalizar({ code: "c1", state: STATE }, c.portas)).toMatchObject({ status: 200 });
    expect(c.revogados).toEqual([]);
    expect(c.linhas.find((l) => l.id === "a1")?.refresh_token).toBeNull();
  });
});
