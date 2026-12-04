// SEG-9: a volta do Nylas não termina a conexão do calendário. Ela leva code e
// state para Configurações > Agenda, e só a sessão de quem começou gasta o
// estado e troca o code (supabase/functions/calendar-oauth-callback/nucleo.ts).
import { describe, expect, it, vi } from "vitest";
import {
  MSG_FALHA_GRAVAR, MSG_NYLAS_RECUSOU, MSG_OUTRA_PESSOA, MSG_SEM_CREDENCIAL, MSG_VENCEU, TEXTO_ESTADO_INVALIDO, TEXTO_ORIGEM_RECUSADA, VALIDADE_ESTADO_MS,
  finalizar, processarVolta, type EstadoCalendario, type IntegracaoNova, type PortasFinalizar, type PortasVolta,
} from "../../supabase/functions/calendar-oauth-callback/nucleo";
import type { ResultadoUsuario } from "../../supabase/functions/_shared/usuario";

const ORIGEM = "https://meu-crm.lovable.app";
const STATE = "0123456789abcdef0123456789abcdef";
const AGORA = Date.parse("2026-11-20T12:00:00.000Z");
const SANDBOX = "https://x.supabase.co/functions/v1/integration-sandbox/s1/nylas";

const estado = (extra: Partial<EstadoCalendario> = {}): EstadoCalendario => ({
  state: STATE, org_id: "o1", user_id: "u1", app_origin: ORIGEM, api_base: SANDBOX, created_at: new Date(AGORA - 60_000).toISOString(), ...extra,
});

/** Banco de mentira: a tabela calendar_oauth_states com as duas operações que as portas fazem. */
function banco(linhas: EstadoCalendario[]) {
  return {
    linhas,
    ler: async (s: string) => linhas.find((l) => l.state === s) ?? null,
    consumir: async ({ state, userId, orgId }: { state: string; userId: string; orgId: string }) => {
      const i = linhas.findIndex((l) => l.state === state && l.user_id === userId && l.org_id === orgId);
      return i < 0 ? null : linhas.splice(i, 1)[0];
    },
  };
}

function volta(db: ReturnType<typeof banco>): PortasVolta {
  return { lerEstado: db.ler, origemDaVolta: async (b) => (b === ORIGEM ? ORIGEM : null), agoraMs: AGORA };
}

const params = (q: Record<string, string>) => new URLSearchParams(q);

describe("volta do Nylas (GET)", () => {
  it("leva code e state para a Agenda e não apaga o estado", async () => {
    const db = banco([estado()]);
    expect(await processarVolta(params({ code: "code-1", state: STATE }), volta(db)))
      .toEqual({ tipo: "redirecionar", location: `${ORIGEM}/settings/agenda?calendar_code=code-1&calendar_state=${STATE}` });
    expect(db.linhas).toHaveLength(1);
  });

  it("sem code: calendar_error=cancelado", async () => {
    const db = banco([estado()]);
    expect(await processarVolta(params({ state: STATE, error: "access_denied" }), volta(db)))
      .toEqual({ tipo: "redirecionar", location: `${ORIGEM}/settings/agenda?calendar_error=cancelado` });
  });

  it("vencido: calendar_error=estado_invalido; desconhecido: a frase curta", async () => {
    const db = banco([estado({ created_at: new Date(AGORA - VALIDADE_ESTADO_MS - 1).toISOString() })]);
    expect(await processarVolta(params({ code: "c", state: STATE }), volta(db)))
      .toEqual({ tipo: "redirecionar", location: `${ORIGEM}/settings/agenda?calendar_error=estado_invalido` });
    expect(await processarVolta(params({ code: "c", state: "f".repeat(32) }), volta(db))).toEqual({ tipo: "texto", status: 400, texto: TEXTO_ESTADO_INVALIDO });
    expect(TEXTO_ESTADO_INVALIDO).toBe("Não deu para terminar a conexão. Feche esta aba, volte ao FlowCRM e conecte o calendário de novo.");
  });

  it("origem que não é o endereço do app: o code não sai daqui, e a frase manda abrir pelo endereço publicado", async () => {
    const db = banco([estado({ app_origin: "https://site-de-quem-comecou.com" })]);
    const r = await processarVolta(params({ code: "code-1", state: STATE }), volta(db));
    expect(r).toEqual({ tipo: "texto", status: 400, texto: TEXTO_ORIGEM_RECUSADA });
    expect(TEXTO_ORIGEM_RECUSADA).toBe("Não deu para terminar a conexão. Abra o Flow CRM pelo endereço publicado e conecte o calendário de novo.");
    expect(JSON.stringify(r)).not.toContain("code-1");
  });

  it("as frases curtas saem sem tag: o domínio padrão do Supabase não mostra HTML", () => {
    for (const t of [TEXTO_ESTADO_INVALIDO, TEXTO_ORIGEM_RECUSADA]) expect(t).not.toMatch(/[<>]/);
  });
});

function cenario(db: ReturnType<typeof banco>, extra: Partial<PortasFinalizar> = {}, sessao: ResultadoUsuario = { ok: true, usuario: { userId: "u1", orgId: "o1", ehAdmin: false } }) {
  const gravadas: IntegracaoNova[] = [];
  const trocarCode = vi.fn<PortasFinalizar["trocarCode"]>(async () => ({ grantId: "grant-1", email: "eu@empresa.com", provider: "google" }));
  const portas: PortasFinalizar = {
    sessao: async () => sessao,
    consumirEstado: db.consumir,
    credenciais: async () => ({ clientId: "nylas-cid", apiKey: "nylas-key" }),
    apiBase: (e) => e.api_base,
    redirectUri: "https://x.supabase.co/functions/v1/calendar-oauth-callback",
    trocarCode,
    gravar: async (l) => { gravadas.push(l); return true; },
    agoraMs: AGORA,
    ...extra,
  };
  return { portas, gravadas, trocarCode };
}

describe("finalizar (POST)", () => {
  it("outra pessoa: 403, o code não é trocado e o estado de quem começou fica", async () => {
    const db = banco([estado()]);
    const c = cenario(db, {}, { ok: true, usuario: { userId: "u2", orgId: "o1", ehAdmin: true } });
    expect(await finalizar({ code: "code-1", state: STATE }, c.portas)).toEqual({ status: 403, corpo: { ok: false, error: MSG_OUTRA_PESSOA } });
    expect(c.trocarCode).not.toHaveBeenCalled();
    expect(db.linhas).toHaveLength(1);
  });

  it("certo: gasta o estado, troca com o mesmo redirect_uri e grava para a pessoa da sessão", async () => {
    const db = banco([estado()]);
    const c = cenario(db);
    expect(await finalizar({ code: "code-1", state: STATE }, c.portas)).toEqual({ status: 200, corpo: { ok: true } });
    expect(c.trocarCode).toHaveBeenCalledWith({ clientId: "nylas-cid", apiKey: "nylas-key" }, SANDBOX, "code-1", "https://x.supabase.co/functions/v1/calendar-oauth-callback");
    expect(db.linhas).toEqual([]);
    expect(c.gravadas).toEqual([{
      org_id: "o1", user_id: "u1", provider: "nylas", grant_id: "grant-1", grant_provider: "google", account_email: "eu@empresa.com",
      status: "connected", api_base: SANDBOX, last_error: null, updated_at: new Date(AGORA).toISOString(),
    }]);
    // Uso único: a segunda chamada com o mesmo state não passa.
    expect(await finalizar({ code: "code-1", state: STATE }, c.portas)).toMatchObject({ status: 403 });
    expect(c.trocarCode).toHaveBeenCalledTimes(1);
  });

  it("vencido: 400, sem trocar", async () => {
    const db = banco([estado({ created_at: new Date(AGORA - VALIDADE_ESTADO_MS - 1).toISOString() })]);
    const c = cenario(db);
    expect(await finalizar({ code: "code-1", state: STATE }, c.portas)).toEqual({ status: 400, corpo: { ok: false, error: MSG_VENCEU } });
    expect(c.trocarCode).not.toHaveBeenCalled();
  });

  it("sem login: a recusa da sessão, sem gastar o estado", async () => {
    const db = banco([estado()]);
    const c = cenario(db, {}, { ok: false, status: 401, erro: "Sua sessão expirou. Entre de novo." });
    expect(await finalizar({ code: "code-1", state: STATE }, c.portas)).toMatchObject({ status: 401 });
    expect(db.linhas).toHaveLength(1);
  });

  it("sem credencial: 400; Nylas recusa: 502; banco falha: 500. Frases fixas, nada da mensagem crua", async () => {
    expect(await finalizar({ code: "c", state: STATE }, cenario(banco([estado()]), { credenciais: async () => null }).portas))
      .toEqual({ status: 400, corpo: { ok: false, error: MSG_SEM_CREDENCIAL } });
    const recusa = await finalizar({ code: "c", state: STATE }, cenario(banco([estado()]), { trocarCode: async () => { throw new Error("invalid_grant segredo-cru"); } }).portas);
    expect(recusa).toEqual({ status: 502, corpo: { ok: false, error: MSG_NYLAS_RECUSOU } });
    expect(JSON.stringify(recusa)).not.toContain("segredo-cru");
    expect(await finalizar({ code: "c", state: STATE }, cenario(banco([estado()]), { gravar: async () => false }).portas))
      .toEqual({ status: 500, corpo: { ok: false, error: MSG_FALHA_GRAVAR } });
  });
});
