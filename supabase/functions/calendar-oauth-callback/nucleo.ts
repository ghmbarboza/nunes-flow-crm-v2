// Núcleo puro da volta do Nylas (SEG-9), sem Deno e sem import remoto: o
// index.ts liga as portas ao Supabase e ao Nylas, e o vitest testa em
// src/lib/calendarOauthCallback.test.ts.
//
// Mesmo desenho da conexao-oauth (D-14): a volta do Nylas (GET) só lê o
// estado (não apaga, não troca o code) e leva `code` e `state` para
// Configurações > Agenda. A tela, com a sessão de quem começou, chama
// `finalizar`, que gasta o estado numa operação só e troca o code. Quem manda
// o link do Nylas para um colega não recebe a agenda dele.

import { codigoValido } from "../_shared/conexaoOauth.ts";
import type { ResultadoUsuario } from "../_shared/usuario.ts";

/** Validade do estado gravado pela ação connect da function calendar. */
export const VALIDADE_ESTADO_MS = 10 * 60 * 1000;
export const DESTINO = "/settings/agenda";

export const MSG_OUTRA_PESSOA = "Este link de conexão é de outra pessoa ou já foi usado. Conecte o calendário de novo.";
export const MSG_VENCEU = "O link de conexão venceu. Conecte o calendário de novo.";
export const MSG_SEM_CREDENCIAL = "Falta cadastrar as credenciais do Nylas da empresa.";
export const MSG_NYLAS_RECUSOU = "O Nylas não aceitou a conexão. Conecte o calendário de novo.";
export const MSG_FALHA_GRAVAR = "Não deu para gravar a conexão do calendário. Tente de novo.";

// As páginas curtas da volta saem como texto puro: o Supabase não serve HTML
// pelo domínio padrão, e as tags apareceriam cruas.
/** Volta sem estado conhecido. */
export const TEXTO_ESTADO_INVALIDO = "Não deu para terminar a conexão. Feche esta aba, volte ao FlowCRM e conecte o calendário de novo.";
/** Volta pedida de um endereço que não é o publicado (a prévia, outro domínio) ou sem endereço gravado. */
export const TEXTO_ORIGEM_RECUSADA = "Não deu para terminar a conexão. Abra o Flow CRM pelo endereço publicado e conecte o calendário de novo.";

/** O state gerado pela function calendar: 32 hex (um UUID sem hífens). */
export const FORMATO_STATE = /^[A-Za-z0-9_-]{16,128}$/;

export interface EstadoCalendario {
  state: string;
  org_id: string;
  user_id: string;
  app_origin: string | null;
  api_base: string | null;
  created_at: string;
}

export function estadoNoPrazo(estado: Pick<EstadoCalendario, "created_at">, agoraMs: number): boolean {
  const criado = Date.parse(estado.created_at);
  return Number.isFinite(criado) && agoraMs - criado <= VALIDADE_ESTADO_MS;
}

// --- Volta (GET): só lê -----------------------------------------------------

export interface PortasVolta {
  /** Só lê o estado (não apaga). null se não existe. */
  lerEstado: (state: string) => Promise<EstadoCalendario | null>;
  /** A origem do app, se é para onde a volta pode ir; senão null. */
  origemDaVolta: (bruta: string | null) => Promise<string | null>;
  agoraMs: number;
}

export type RespostaVolta = { tipo: "redirecionar"; location: string } | { tipo: "texto"; status: number; texto: string };

export async function processarVolta(params: URLSearchParams, p: PortasVolta): Promise<RespostaVolta> {
  const invalido: RespostaVolta = { tipo: "texto", status: 400, texto: TEXTO_ESTADO_INVALIDO };
  const state = params.get("state") ?? "";
  if (!FORMATO_STATE.test(state)) return invalido;
  const estado = await p.lerEstado(state);
  if (!estado) return invalido;
  const origem = await p.origemDaVolta(estado.app_origin);
  // Frase própria: repetir pelo mesmo endereço cairia aqui de novo.
  if (!origem) return { tipo: "texto", status: 400, texto: TEXTO_ORIGEM_RECUSADA };
  const sair = (busca: Record<string, string>): RespostaVolta =>
    ({ tipo: "redirecionar", location: `${origem}${DESTINO}?${new URLSearchParams(busca).toString()}` });

  if (!estadoNoPrazo(estado, p.agoraMs)) return sair({ calendar_error: "estado_invalido" });
  const code = params.get("code");
  if (params.get("error") || !codigoValido(code)) return sair({ calendar_error: "cancelado" });
  return sair({ calendar_code: code, calendar_state: state });
}

// --- Finalizar (POST, sessão de quem começou) ---------------------------------

export interface CredenciaisNylas { clientId: string; apiKey: string }
export interface GrantNylas { grantId: string; email: string | null; provider: string | null }

export interface IntegracaoNova {
  org_id: string;
  user_id: string;
  provider: "nylas";
  grant_id: string;
  grant_provider: string | null;
  account_email: string | null;
  status: "connected";
  api_base: string | null;
  last_error: null;
  updated_at: string;
}

export interface PortasFinalizar {
  sessao: () => Promise<ResultadoUsuario>;
  /**
   * Apaga e devolve o estado numa operação só, só se for desta pessoa e desta
   * org (uso único: duas chamadas com o mesmo state não passam as duas).
   */
  consumirEstado: (p: { state: string; userId: string; orgId: string }) => Promise<EstadoCalendario | null>;
  credenciais: (orgId: string) => Promise<CredenciaisNylas | null>;
  /** O api_base do estado, só se for a sandbox deste projeto; senão null. */
  apiBase: (estado: EstadoCalendario) => string | null;
  /** `${SUPABASE_URL}/functions/v1/calendar-oauth-callback`: o mesmo da ida. */
  redirectUri: string;
  /** Troca o code por um grant. Lança se o Nylas recusar. */
  trocarCode: (cred: CredenciaisNylas, apiBase: string | null, code: string, redirectUri: string) => Promise<GrantNylas>;
  gravar: (linha: IntegracaoNova) => Promise<boolean>;
  agoraMs: number;
  registrar?: (mensagem: string) => void;
}

export type RespostaFinalizar =
  | { status: 200; corpo: { ok: true } }
  | { status: 400 | 401 | 403 | 500 | 502 | 503; corpo: { ok: false; error: string } };

export async function finalizar(pedido: { code?: unknown; state?: unknown }, p: PortasFinalizar): Promise<RespostaFinalizar> {
  const falha = (status: 400 | 401 | 403 | 500 | 502 | 503, error: string): RespostaFinalizar => ({ status, corpo: { ok: false, error } });
  const registrar = p.registrar ?? (() => {});

  const sessao = await p.sessao();
  if (sessao.ok === false) return falha(sessao.status, sessao.erro);
  const { userId, orgId } = sessao.usuario;

  if (typeof pedido.state !== "string" || !FORMATO_STATE.test(pedido.state)) return falha(400, MSG_VENCEU);
  if (!codigoValido(pedido.code)) return falha(400, MSG_VENCEU);

  // Uso único e só de quem começou: estado de outra pessoa (ou já usado) não
  // sai do banco e o code nem é trocado.
  const estado = await p.consumirEstado({ state: pedido.state, userId, orgId });
  if (!estado || estado.user_id !== userId || estado.org_id !== orgId) return falha(403, MSG_OUTRA_PESSOA);
  if (!estadoNoPrazo(estado, p.agoraMs)) return falha(400, MSG_VENCEU);

  const cred = await p.credenciais(orgId);
  if (!cred) return falha(400, MSG_SEM_CREDENCIAL);
  const apiBase = p.apiBase(estado);

  let grant: GrantNylas;
  try {
    grant = await p.trocarCode(cred, apiBase, pedido.code, p.redirectUri);
  } catch {
    registrar("o Nylas recusou o code");
    return falha(502, MSG_NYLAS_RECUSOU);
  }

  const gravou = await p.gravar({
    org_id: orgId, user_id: userId, provider: "nylas", grant_id: grant.grantId, grant_provider: grant.provider,
    account_email: grant.email, status: "connected", api_base: apiBase, last_error: null, updated_at: new Date(p.agoraMs).toISOString(),
  });
  if (!gravou) return falha(500, MSG_FALHA_GRAVAR);
  return { status: 200, corpo: { ok: true } };
}
