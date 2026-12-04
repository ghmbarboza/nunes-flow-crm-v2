// Quem chama a function (_shared/usuario.ts, achado S11): as regras com portas
// falsas e o adaptador com o supabase-js de verdade e um fetch falso. Nada sai
// da máquina.
import { describe, it, expect, vi } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { reservarNoBanco } from "../../supabase/functions/_shared/limite";
import { enderecoDoApp } from "../../supabase/functions/_shared/enderecoApp";
import {
  MSG_DESATIVADA, MSG_INDISPONIVEL, MSG_NAO_APROVADA, MSG_SEM_EMPRESA, MSG_SESSAO, MSG_SO_ADMIN,
  type ClienteComAuth, type PerfilDoUsuario, type PortasUsuario,
  conferirUsuario, portasDoBanco, tokenDoHeader, usuarioAtivo,
} from "../../supabase/functions/_shared/usuario";

const USER = "aaaaaaaa-0000-4000-8000-000000000001";
const ORG = "11111111-1111-4111-8111-111111111111";
const PERFIL_OK: PerfilDoUsuario = { org_id: ORG, is_active: true, is_approved: true };

interface Opcoes {
  usuario?: { id: string } | null;
  authFalha?: boolean;
  perfil?: PerfilDoUsuario | null;
  perfilFalha?: boolean;
  admin?: boolean;
  papelFalha?: boolean;
}

function falsas(o: Opcoes = {}) {
  const portas = {
    usuarioDoToken: vi.fn<PortasUsuario["usuarioDoToken"]>(async () => {
      if (o.authFalha) throw new Error("auth fora");
      return o.usuario === undefined ? { id: USER } : o.usuario;
    }),
    perfil: vi.fn<PortasUsuario["perfil"]>(async () => {
      if (o.perfilFalha) throw new Error("banco fora");
      return o.perfil === undefined ? PERFIL_OK : o.perfil;
    }),
    ehAdmin: vi.fn<PortasUsuario["ehAdmin"]>(async () => {
      if (o.papelFalha) throw new Error("banco fora");
      return o.admin ?? false;
    }),
  };
  return portas as PortasUsuario & typeof portas;
}

const BEARER = "Bearer token-valido";

describe("conferirUsuario: 401", () => {
  it("sem header: 401 e não chama o Auth", async () => {
    const p = falsas();
    expect(await conferirUsuario(null, p)).toEqual({ ok: false, status: 401, erro: MSG_SESSAO });
    expect(p.usuarioDoToken).not.toHaveBeenCalled();
  });

  it("header sem Bearer, Bearer vazio, com espaço no meio ou token gigante: 401", async () => {
    for (const h of ["token-valido", "Basic abc", "Bearer", "Bearer ", "Bearer a b", "Bearertoken", `Bearer ${"x".repeat(8193)}`]) {
      const p = falsas();
      expect(await conferirUsuario(h, p)).toEqual({ ok: false, status: 401, erro: MSG_SESSAO });
      expect(p.usuarioDoToken).not.toHaveBeenCalled();
    }
  });

  it("token inválido (Auth devolve null): 401 e não lê o perfil", async () => {
    const p = falsas({ usuario: null });
    expect(await conferirUsuario(BEARER, p)).toEqual({ ok: false, status: 401, erro: MSG_SESSAO });
    expect(p.usuarioDoToken).toHaveBeenCalledWith("token-valido");
    expect(p.perfil).not.toHaveBeenCalled();
  });

  it("usuário sem id: 401", async () => {
    expect(await conferirUsuario(BEARER, falsas({ usuario: { id: "" } }))).toMatchObject({ ok: false, status: 401 });
  });

  it("tokenDoHeader aceita bearer em minúsculas, BEARER em maiúsculas e espaço no fim", () => {
    expect(tokenDoHeader("bearer abc.def")).toBe("abc.def");
    expect(tokenDoHeader("BEARER abc.def")).toBe("abc.def");
    expect(tokenDoHeader("Bearer abc ")).toBe("abc");
    expect(tokenDoHeader(undefined)).toBeNull();
  });
});

describe("conferirUsuario: 403", () => {
  it("sem perfil: 403 sem empresa", async () => {
    expect(await conferirUsuario(BEARER, falsas({ perfil: null }))).toEqual({ ok: false, status: 403, erro: MSG_SEM_EMPRESA });
  });

  it("perfil sem org: 403 sem empresa", async () => {
    const p = falsas({ perfil: { ...PERFIL_OK, org_id: null } });
    expect(await conferirUsuario(BEARER, p)).toEqual({ ok: false, status: 403, erro: MSG_SEM_EMPRESA });
    expect(p.ehAdmin).not.toHaveBeenCalled();
  });

  it("inativo (false ou null): 403 desativada, antes da aprovação", async () => {
    for (const is_active of [false, null]) {
      const r = await conferirUsuario(BEARER, falsas({ perfil: { ...PERFIL_OK, is_active, is_approved: false } }));
      expect(r).toEqual({ ok: false, status: 403, erro: MSG_DESATIVADA });
    }
  });

  it("inativo vale também para admin", async () => {
    const p = falsas({ perfil: { ...PERFIL_OK, is_active: false }, admin: true });
    expect(await conferirUsuario(BEARER, p, { exigirAdmin: true })).toEqual({ ok: false, status: 403, erro: MSG_DESATIVADA });
  });

  it("não aprovado (false ou null): 403 espera aprovação", async () => {
    for (const is_approved of [false, null]) {
      const r = await conferirUsuario(BEARER, falsas({ perfil: { ...PERFIL_OK, is_approved } }));
      expect(r).toEqual({ ok: false, status: 403, erro: MSG_NAO_APROVADA });
    }
  });

  it("exigirAdmin e não admin: 403", async () => {
    expect(await conferirUsuario(BEARER, falsas({ admin: false }), { exigirAdmin: true }))
      .toEqual({ ok: false, status: 403, erro: MSG_SO_ADMIN });
  });
});

describe("conferirUsuario: 503 (fechado)", () => {
  it("erro no Auth: 503", async () => {
    expect(await conferirUsuario(BEARER, falsas({ authFalha: true }))).toEqual({ ok: false, status: 503, erro: MSG_INDISPONIVEL });
  });

  it("erro no perfil: 503", async () => {
    const p = falsas({ perfilFalha: true });
    expect(await conferirUsuario(BEARER, p)).toEqual({ ok: false, status: 503, erro: MSG_INDISPONIVEL });
    expect(p.ehAdmin).not.toHaveBeenCalled();
  });

  it("erro no papel: 503, com ou sem exigirAdmin", async () => {
    expect(await conferirUsuario(BEARER, falsas({ papelFalha: true }))).toEqual({ ok: false, status: 503, erro: MSG_INDISPONIVEL });
    expect(await conferirUsuario(BEARER, falsas({ papelFalha: true }), { exigirAdmin: true }))
      .toEqual({ ok: false, status: 503, erro: MSG_INDISPONIVEL });
  });
});

describe("conferirUsuario: sucesso", () => {
  it("membro ativo e aprovado, sem exigirAdmin", async () => {
    const p = falsas({ admin: false });
    expect(await conferirUsuario(BEARER, p)).toEqual({ ok: true, usuario: { userId: USER, orgId: ORG, ehAdmin: false } });
    expect(p.perfil).toHaveBeenCalledWith(USER);
    expect(p.ehAdmin).toHaveBeenCalledWith(USER);
  });

  it("admin, com e sem exigirAdmin", async () => {
    const esperado = { ok: true, usuario: { userId: USER, orgId: ORG, ehAdmin: true } };
    expect(await conferirUsuario(BEARER, falsas({ admin: true }))).toEqual(esperado);
    expect(await conferirUsuario(BEARER, falsas({ admin: true }), { exigirAdmin: true })).toEqual(esperado);
  });
});

// ---------------------------------------------------------------------------
// Adaptador com o supabase-js de verdade
// ---------------------------------------------------------------------------

const BASE = "https://abcdefghijklmnopqrst.supabase.co";
interface Pedido { metodo: string; caminho: string; params: URLSearchParams; headers: Headers; corpo: unknown }
type Resposta = { status?: number; corpo?: unknown; texto?: string; falhaDeRede?: boolean };

function clienteFalso(responder: (p: Pedido) => Resposta) {
  const pedidos: Pedido[] = [];
  const fetchFalso = async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(entrada, init);
    const texto = req.method === "GET" || req.method === "HEAD" ? "" : await req.text();
    const u = new URL(req.url);
    const p: Pedido = { metodo: req.method, caminho: u.pathname, params: u.searchParams, headers: req.headers, corpo: texto ? JSON.parse(texto) : null };
    pedidos.push(p);
    const r = responder(p);
    if (r.falhaDeRede) throw new TypeError("fetch failed");
    if (r.texto !== undefined) return new Response(r.texto, { status: r.status ?? 200, headers: { "Content-Type": "text/html" } });
    return new Response(JSON.stringify(r.corpo ?? null), { status: r.status ?? 200, headers: { "Content-Type": "application/json" } });
  };
  const db = createClient(BASE, "chave-de-servico-falsa", {
    global: { fetch: fetchFalso as unknown as typeof fetch },
    auth: { persistSession: false, autoRefreshToken: false },
  }) as unknown as ClienteComAuth;
  return { db, pedidos };
}

/** Responde Auth, perfil e papel; cada parte pode ser trocada. */
function banco(o: { auth?: Resposta; perfil?: Resposta; papel?: Resposta } = {}) {
  return clienteFalso((p) => {
    if (p.caminho === "/auth/v1/user") return o.auth ?? { corpo: { id: USER, aud: "authenticated" } };
    if (p.caminho === "/rest/v1/profiles") return o.perfil ?? { corpo: [PERFIL_OK] };
    if (p.caminho === "/rest/v1/rpc/has_role") return o.papel ?? { corpo: false };
    return { status: 404, corpo: { message: "não esperado" } };
  });
}

const pedido = (auth?: string) => new Request("https://x.supabase.co/functions/v1/f", { method: "POST", headers: auth ? { Authorization: auth } : {} });

describe("portasDoBanco + usuarioAtivo", () => {
  it("sucesso: manda o token ao Auth, lê o perfil pelo id e pergunta has_role admin", async () => {
    const { db, pedidos } = banco({ papel: { corpo: true } });
    expect(await usuarioAtivo(pedido("Bearer meu.jwt.aqui"), db, { exigirAdmin: true }))
      .toEqual({ ok: true, usuario: { userId: USER, orgId: ORG, ehAdmin: true } });
    const auth = pedidos.find((p) => p.caminho === "/auth/v1/user")!;
    expect(auth.headers.get("Authorization")).toBe("Bearer meu.jwt.aqui");
    const perfil = pedidos.find((p) => p.caminho === "/rest/v1/profiles")!;
    expect(perfil.params.get("select")).toBe("org_id,is_active,is_approved");
    expect(perfil.params.get("id")).toBe(`eq.${USER}`);
    const papel = pedidos.find((p) => p.caminho === "/rest/v1/rpc/has_role")!;
    expect(papel.corpo).toEqual({ _user_id: USER, _role: "admin" });
  });

  it("sem header: 401 sem nenhum pedido", async () => {
    const { db, pedidos } = banco();
    expect(await usuarioAtivo(pedido(), db)).toMatchObject({ ok: false, status: 401 });
    expect(pedidos).toHaveLength(0);
  });

  it("token recusado pelo Auth (401 e 403): 401", async () => {
    for (const status of [401, 403]) {
      const { db } = banco({ auth: { status, corpo: { code: status, msg: "invalid JWT" } } });
      expect(await usuarioAtivo(pedido("Bearer ruim"), db)).toEqual({ ok: false, status: 401, erro: MSG_SESSAO });
    }
  });

  it("Auth fora do ar (500, 503, 429 ou rede): 503, não derruba a sessão", async () => {
    for (const auth of [{ status: 500, corpo: { msg: "x" } }, { status: 503, corpo: { msg: "x" } }, { status: 429, corpo: { msg: "x" } }, { falhaDeRede: true }]) {
      const { db } = banco({ auth });
      expect(await usuarioAtivo(pedido(BEARER), db)).toEqual({ ok: false, status: 503, erro: MSG_INDISPONIVEL });
    }
  });

  it("BEARER em maiúsculas chega ao Auth com o token", async () => {
    const { db, pedidos } = banco();
    expect(await usuarioAtivo(pedido("BEARER meu.jwt"), db)).toMatchObject({ ok: true });
    expect(pedidos.find((p) => p.caminho === "/auth/v1/user")!.headers.get("Authorization")).toBe("Bearer meu.jwt");
  });

  it("Auth com 4xx sem JSON (AuthUnknownError, sem status): 503, não 401", async () => {
    const { db } = clienteFalso((p) => (p.caminho === "/auth/v1/user" ? { status: 400, texto: "<html>bad gateway</html>" } : { corpo: [PERFIL_OK] }));
    expect(await usuarioAtivo(pedido(BEARER), db)).toEqual({ ok: false, status: 503, erro: MSG_INDISPONIVEL });
  });

  it("perfil inexistente: 403; perfil com erro do banco: 503", async () => {
    expect(await usuarioAtivo(pedido(BEARER), banco({ perfil: { corpo: [] } }).db)).toEqual({ ok: false, status: 403, erro: MSG_SEM_EMPRESA });
    expect(await usuarioAtivo(pedido(BEARER), banco({ perfil: { status: 500, corpo: { code: "XX000", message: "fulano@x.com" } } }).db))
      .toEqual({ ok: false, status: 503, erro: MSG_INDISPONIVEL });
  });

  it("perfil inativo pelo banco: 403", async () => {
    const { db } = banco({ perfil: { corpo: [{ ...PERFIL_OK, is_active: false }] } });
    expect(await usuarioAtivo(pedido(BEARER), db)).toEqual({ ok: false, status: 403, erro: MSG_DESATIVADA });
  });

  it("has_role com erro: 503; has_role que não é true: não admin", async () => {
    expect(await usuarioAtivo(pedido(BEARER), banco({ papel: { status: 500, corpo: { code: "XX000" } } }).db))
      .toEqual({ ok: false, status: 503, erro: MSG_INDISPONIVEL });
    expect(await usuarioAtivo(pedido(BEARER), banco({ papel: { corpo: "true" } }).db, { exigirAdmin: true }))
      .toEqual({ ok: false, status: 403, erro: MSG_SO_ADMIN });
  });

  it("has_role devolvendo null: não admin, sem erro", async () => {
    expect(await usuarioAtivo(pedido(BEARER), banco({ papel: { corpo: null } }).db))
      .toEqual({ ok: true, usuario: { userId: USER, orgId: ORG, ehAdmin: false } });
    expect(await usuarioAtivo(pedido(BEARER), banco({ papel: { corpo: null } }).db, { exigirAdmin: true }))
      .toEqual({ ok: false, status: 403, erro: MSG_SO_ADMIN });
  });

  it("o erro lançado pelo perfil não leva a mensagem do banco (só o código)", async () => {
    const { db } = banco({ perfil: { status: 500, corpo: { code: "XX000", message: "fulano@x.com" } } });
    const erro = await portasDoBanco(db).perfil(USER).catch((e: Error) => e);
    expect(String(erro)).toContain("XX000");
    expect(String(erro)).not.toContain("fulano");
  });
});

describe("o client do createClient cabe sem cast", () => {
  // Teste de tipo: o tsc do app recusa este arquivo se algum dos três pedir cast.
  it("usuarioAtivo, reservarNoBanco e enderecoDoApp recebem o client direto", async () => {
    const pedidos: string[] = [];
    const fetchFalso = async (entrada: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(entrada, init);
      const caminho = new URL(req.url).pathname;
      pedidos.push(caminho);
      const corpo = caminho === "/auth/v1/user" ? { id: USER } : caminho === "/rest/v1/profiles" ? [PERFIL_OK]
        : caminho === "/rest/v1/rpc/app_url" ? "https://meu-app.lovable.app/" : true;
      return new Response(JSON.stringify(corpo), { status: 200, headers: { "Content-Type": "application/json" } });
    };
    const admin = createClient(BASE, "chave-de-servico-falsa", {
      global: { fetch: fetchFalso as unknown as typeof fetch },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    expect(await usuarioAtivo(pedido(BEARER), admin)).toMatchObject({ ok: true, usuario: { ehAdmin: true } });
    expect(await reservarNoBanco(admin)("ia:org", 60, 3600)).toBe(true);
    expect(await enderecoDoApp(admin, undefined)).toBe("https://meu-app.lovable.app");
    expect(pedidos).toContain("/rest/v1/rpc/reservar_pedido_de_token");
    expect(pedidos).toContain("/rest/v1/rpc/app_url");
  });
});
