// Quem está chamando a function (achado S11), sem Deno e sem import remoto:
// o index.ts de cada function chama `usuarioAtivo(req, admin)`, e o vitest
// testa as regras em src/lib/usuario.test.ts com portas falsas.
//
// Não basta o token valer: a pessoa precisa estar ligada a uma empresa,
// ativa e aprovada. Desativar alguém tira as ações na hora, mesmo com a
// sessão ainda aberta no navegador. Erro do banco ou do Auth fecha (503),
// nunca deixa passar.

import type { ClienteBanco, ErroPg } from "./conexao/portas.ts";

/** Erro sem dado pessoal: só o código do Postgres (a mensagem pode trazer nome ou e-mail). */
function erroDoBanco(oQue: string, e: ErroPg | null | undefined): Error {
  return new Error(`${oQue} (código ${e?.code ? String(e.code) : "sem código"})`);
}

export interface UsuarioAtivo {
  userId: string;
  orgId: string;
  ehAdmin: boolean;
}

export type ResultadoUsuario =
  | { ok: true; usuario: UsuarioAtivo }
  | { ok: false; status: 401 | 403 | 503; erro: string };

export interface PerfilDoUsuario {
  org_id: string | null;
  is_active: boolean | null;
  is_approved: boolean | null;
}

export interface PortasUsuario {
  /** null quando o token não vale; lança quando o Auth não respondeu. */
  usuarioDoToken(token: string): Promise<{ id: string } | null>;
  /** null quando não há perfil; lança no erro do banco. */
  perfil(userId: string): Promise<PerfilDoUsuario | null>;
  /** Lança no erro do banco. */
  ehAdmin(userId: string): Promise<boolean>;
}

export interface OpcoesUsuario {
  exigirAdmin?: boolean;
}

export const MSG_SESSAO = "Sua sessão expirou. Entre de novo.";
export const MSG_SEM_EMPRESA = "Sua conta não está ligada a uma empresa.";
export const MSG_DESATIVADA = "Sua conta foi desativada. Fale com o administrador da empresa.";
export const MSG_NAO_APROVADA = "Sua conta ainda espera a aprovação do administrador.";
export const MSG_SO_ADMIN = "Só administradores podem fazer isso.";
export const MSG_INDISPONIVEL = "Não deu para conferir sua conta agora. Tente de novo em instantes.";

/** Um JWT do Supabase tem bem menos que isso; acima, nem vai ao Auth. */
const MAX_TOKEN = 8192;

const recusa = (status: 401 | 403 | 503, erro: string): ResultadoUsuario => ({ ok: false, status, erro });

/** O token de `Bearer <token>`; null se o header não tiver esse formato. */
export function tokenDoHeader(authorization: string | null | undefined): string | null {
  if (typeof authorization !== "string") return null;
  const m = /^Bearer[ \t]+([^\s]+)[ \t]*$/i.exec(authorization);
  if (!m || m[1].length > MAX_TOKEN) return null;
  return m[1];
}

export async function conferirUsuario(
  authorization: string | null,
  portas: PortasUsuario,
  opcoes: OpcoesUsuario = {},
): Promise<ResultadoUsuario> {
  const token = tokenDoHeader(authorization);
  if (!token) return recusa(401, MSG_SESSAO);

  let usuario: { id: string } | null;
  try {
    usuario = await portas.usuarioDoToken(token);
  } catch {
    return recusa(503, MSG_INDISPONIVEL);
  }
  if (!usuario || typeof usuario.id !== "string" || !usuario.id) return recusa(401, MSG_SESSAO);
  const userId = usuario.id;

  let perfil: PerfilDoUsuario | null;
  try {
    perfil = await portas.perfil(userId);
  } catch {
    return recusa(503, MSG_INDISPONIVEL);
  }
  if (!perfil || typeof perfil.org_id !== "string" || !perfil.org_id) return recusa(403, MSG_SEM_EMPRESA);
  // Só `true` libera: null (coluna nunca preenchida) conta como não.
  if (perfil.is_active !== true) return recusa(403, MSG_DESATIVADA);
  if (perfil.is_approved !== true) return recusa(403, MSG_NAO_APROVADA);

  let ehAdmin: boolean;
  try {
    ehAdmin = (await portas.ehAdmin(userId)) === true;
  } catch {
    return recusa(503, MSG_INDISPONIVEL);
  }
  if (opcoes.exigirAdmin && !ehAdmin) return recusa(403, MSG_SO_ADMIN);

  return { ok: true, usuario: { userId, orgId: perfil.org_id, ehAdmin } };
}

// ---------------------------------------------------------------------------
// Adaptador ao Supabase
// ---------------------------------------------------------------------------

/** O pedaço do `auth` do supabase-js que o adaptador usa (`getUser(token)`). */
export interface AuthDoCliente {
  getUser(token: string): PromiseLike<{ data: { user: { id: string } | null }; error: unknown }>;
}

export type ClienteComAuth = ClienteBanco & { auth: AuthDoCliente };

/**
 * Erro do Auth que quer dizer "token não vale" (4xx, menos 429). Falha de
 * rede (status 0 ou sem status), 429 e 5xx são do Auth fora do ar: lança,
 * para virar 503 e não derrubar a sessão de quem está certo.
 */
function tokenRecusado(error: unknown): boolean {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === "number" && status >= 400 && status < 500 && status !== 429;
}

export function portasDoBanco(admin: ClienteComAuth): PortasUsuario {
  return {
    async usuarioDoToken(token) {
      const { data, error } = await admin.auth.getUser(token);
      if (error) {
        if (tokenRecusado(error)) return null;
        throw new Error("o Auth não respondeu");
      }
      const id = data?.user?.id;
      return typeof id === "string" && id ? { id } : null;
    },
    async perfil(userId) {
      const { data, error } = await admin
        .from("profiles")
        .select("org_id, is_active, is_approved")
        .eq("id", userId)
        .maybeSingle();
      if (error) throw erroDoBanco("não leu o perfil", error);
      if (!data || typeof data !== "object") return null;
      const p = data as Record<string, unknown>;
      return {
        org_id: typeof p.org_id === "string" ? p.org_id : null,
        is_active: typeof p.is_active === "boolean" ? p.is_active : null,
        is_approved: typeof p.is_approved === "boolean" ? p.is_approved : null,
      };
    },
    async ehAdmin(userId) {
      const { data, error } = await admin.rpc("has_role", { _user_id: userId, _role: "admin" });
      if (error) throw erroDoBanco("não conferiu o papel", error);
      return data === true;
    },
  };
}

/**
 * O client do supabase-js como o index.ts tem (`createClient(...)`). O
 * `from()` dele não cabe em `ClienteBanco` pelo tipo (o filtro só aparece
 * depois do select), mas cabe em uso: aceitar este tipo poupa um cast em
 * cada function. O formato real das chamadas é testado em usuario.test.ts.
 */
export interface ClienteDoSupabase {
  auth: AuthDoCliente;
  from(tabela: string): unknown;
  rpc(funcao: string, args?: Record<string, unknown>): unknown;
}

/** Atalho do index.ts: confere o header Authorization do pedido. */
export function usuarioAtivo(
  req: Request,
  admin: ClienteComAuth | ClienteDoSupabase,
  opcoes?: OpcoesUsuario,
): Promise<ResultadoUsuario> {
  return conferirUsuario(req.headers.get("Authorization"), portasDoBanco(admin as ClienteComAuth), opcoes);
}
