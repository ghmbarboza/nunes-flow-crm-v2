// Núcleo puro da volta do Gmail (SEG-9), sem Deno e sem import remoto: o
// index.ts liga as portas ao Supabase e ao Google, e o vitest testa em
// src/lib/gmailOauthCallback.test.ts.
//
// Mesmo desenho da conexao-oauth (D-14): a volta do Google (GET) não troca o
// code. Ela só confere o estado assinado e leva `code` e `state` para a tela.
// A tela, com a sessão de quem começou, chama `finalizar`. Assim, quem manda o
// link do Google para um colega não recebe a caixa de e-mail dele: o code cai
// no navegador do colega, cuja sessão não é a de quem começou.

import { codigoValido } from "../_shared/conexaoOauth.ts";
import type { ResultadoUsuario } from "../_shared/usuario.ts";
import {
  CAMPOS_DESCONECTADO, type ConexaoGmailTokens, emailComparavel, tokensQuePodemSairDoGoogle,
} from "../_shared/gmailTokens.ts";

export { CAMPOS_DESCONECTADO };

export const URL_TOKEN_GOOGLE = "https://oauth2.googleapis.com/token";
export const URL_USERINFO_GOOGLE = "https://www.googleapis.com/oauth2/v2/userinfo";

export const MSG_VENCEU = "O link de conexão venceu. Conecte o Gmail de novo.";
export const MSG_OUTRA_PESSOA = "Este link de conexão é de outra pessoa. Entre com a sua conta e conecte o Gmail de novo.";
export const MSG_SEM_CREDENCIAL = "Falta cadastrar o Client ID e o Client Secret do Google em Configurações > Integrações > E-mail (Gmail).";
export const MSG_GOOGLE_RECUSOU = "O Google não aceitou a conexão. Conecte o Gmail de novo.";
export const MSG_FALHA_GRAVAR = "Não deu para gravar a conexão do Gmail. Tente de novo.";

// As páginas curtas da volta saem como texto puro: o Supabase não serve HTML
// pelo domínio padrão, e as tags apareceriam cruas.
/** Volta sem estado válido (ou vencido). */
export const TEXTO_ESTADO_INVALIDO = "Não deu para terminar a conexão. Feche esta aba, volte ao FlowCRM e conecte o Gmail de novo.";
/** Volta pedida de um endereço que não é o publicado (a prévia, outro domínio) ou sem endereço gravado. */
export const TEXTO_ORIGEM_RECUSADA = "Não deu para terminar a conexão. Abra o Flow CRM pelo endereço publicado e conecte o Gmail de novo.";

/** Caminho padrão da volta, quando o do estado não serve. */
export const CAMINHO_PADRAO = "/inbox";

/** O que vem no `state` assinado (gmail-auth-url). */
export interface EstadoGmail {
  user_id: string;
  org_id: string;
  redirect_path: string;
  app_origin?: string;
}

/**
 * O caminho do estado, se ele fica dentro da origem do app. "//outro.site",
 * barra invertida ou "@" levariam o code para fora; nesse caso, /inbox.
 */
export function caminhoDaVolta(caminho: unknown, origem: string): string {
  if (typeof caminho !== "string" || !caminho.startsWith("/") || caminho.length > 300) return CAMINHO_PADRAO;
  if (caminho.startsWith("//") || /[\\@\s#]/.test(caminho)) return CAMINHO_PADRAO;
  try {
    return new URL(`${origem}${caminho}`).origin === origem ? caminho : CAMINHO_PADRAO;
  } catch {
    return CAMINHO_PADRAO;
  }
}

/** `${origem}${caminho}` com os parâmetros, com `&` se o caminho já tem `?`. */
export function enderecoDaVolta(origem: string, caminho: string, parametros: Record<string, string>): string {
  const busca = new URLSearchParams(parametros).toString();
  return `${origem}${caminho}${caminho.includes("?") ? "&" : "?"}${busca}`;
}

// --- Volta (GET): só lê -----------------------------------------------------

export interface PortasVolta {
  /** O estado, se a assinatura confere e não venceu; senão null. */
  lerEstado: (raw: string) => Promise<EstadoGmail | null>;
  /**
   * A origem do app, se é para onde a volta pode ir (o endereço gravado na
   * cópia, ou a lista); senão null. O code só vai para essa origem.
   */
  origemDaVolta: (bruta: string | undefined) => Promise<string | null>;
}

export type RespostaVolta = { tipo: "redirecionar"; location: string } | { tipo: "texto"; status: number; texto: string };

export async function processarVolta(params: URLSearchParams, p: PortasVolta): Promise<RespostaVolta> {
  const invalido: RespostaVolta = { tipo: "texto", status: 400, texto: TEXTO_ESTADO_INVALIDO };
  const stateRaw = params.get("state") ?? "";
  if (!stateRaw || stateRaw.length > 4096) return invalido;
  const estado = await p.lerEstado(stateRaw);
  if (!estado) return invalido;
  const origem = await p.origemDaVolta(estado.app_origin);
  // Frase própria: repetir pelo mesmo endereço cairia aqui de novo.
  if (!origem) return { tipo: "texto", status: 400, texto: TEXTO_ORIGEM_RECUSADA };
  const caminho = caminhoDaVolta(estado.redirect_path, origem);

  const code = params.get("code");
  // Sem code: a pessoa negou no Google (ou o Google mandou erro).
  if (params.get("error") || !codigoValido(code)) {
    return { tipo: "redirecionar", location: enderecoDaVolta(origem, caminho, { email_error: "cancelado" }) };
  }
  return { tipo: "redirecionar", location: enderecoDaVolta(origem, caminho, { gmail_code: code, gmail_state: stateRaw }) };
}

// --- Finalizar (POST, sessão de quem começou) ---------------------------------

export interface TokensGoogle {
  access_token: string;
  refresh_token: string | null;
  expires_in: number | null;
}

export interface NovaConexao {
  org_id: string;
  user_id: string;
  provider: "gmail";
  email: string;
  access_token: string;
  refresh_token: string | null;
  token_expiry: string | null;
  is_active: true;
}

export interface PortasFinalizar {
  sessao: () => Promise<ResultadoUsuario>;
  lerEstado: (raw: string) => Promise<EstadoGmail | null>;
  credenciais: (orgId: string) => Promise<{ clientId: string | null; clientSecret: string | null }>;
  /** `${SUPABASE_URL}/functions/v1/gmail-oauth-callback`: o mesmo da ida. */
  redirectUri: string;
  /** Troca o code. null quando o Google recusou; lança na falha de rede. */
  trocarCode: (p: { code: string; clientId: string; clientSecret: string; redirectUri: string }) => Promise<TokensGoogle | null>;
  /** E-mail da conta Google; "" se não deu para ler. */
  emailDaConta: (accessToken: string) => Promise<string>;
  /** Linhas da pessoa na empresa (a ativa e as antigas). null: o banco falhou. */
  linhasDoUsuario: (userId: string, orgId: string) => Promise<(ConexaoGmailTokens & { email?: string | null; is_active?: boolean | null })[] | null>;
  /** Revoga no Google. Melhor esforço. */
  revogar: (token: string) => Promise<void>;
  /** E-mails das conexões ativas de outras pessoas da mesma empresa. null: o banco falhou. */
  emailsDeOutros: (userId: string, orgId: string) => Promise<string[] | null>;
  /** Grava is_active=false nessas linhas da pessoa na empresa, sem mexer nos tokens. */
  desativar: (userId: string, orgId: string, ids: string[]) => Promise<boolean>;
  /** Volta is_active=true nessas linhas da pessoa na empresa (gravar a nova falhou). */
  reativar: (userId: string, orgId: string, ids: string[]) => Promise<boolean>;
  /** Grava CAMPOS_DESCONECTADO nas linhas da pessoa na empresa, menos a de id `menosId` (a nova). */
  apagarTokens: (userId: string, orgId: string, menosId: string) => Promise<boolean>;
  /** Grava a linha nova e devolve o id; null se o banco recusou. */
  gravar: (linha: NovaConexao) => Promise<string | null>;
  agoraMs: number;
  /** Para registrar falhas sem token nem code. */
  registrar?: (mensagem: string) => void;
}

export type RespostaFinalizar =
  | { status: 200; corpo: { ok: true; email: string } }
  | { status: 400 | 401 | 403 | 500 | 502 | 503; corpo: { ok: false; error: string } };

export async function finalizar(pedido: { code?: unknown; state?: unknown }, p: PortasFinalizar): Promise<RespostaFinalizar> {
  const falha = (status: 400 | 401 | 403 | 500 | 502 | 503, error: string): RespostaFinalizar => ({ status, corpo: { ok: false, error } });
  const registrar = p.registrar ?? (() => {});

  const sessao = await p.sessao();
  if (sessao.ok === false) return falha(sessao.status, sessao.erro);
  const { userId, orgId } = sessao.usuario;

  if (typeof pedido.state !== "string" || !pedido.state || pedido.state.length > 4096) return falha(400, MSG_VENCEU);
  if (!codigoValido(pedido.code)) return falha(400, MSG_VENCEU);
  const estado = await p.lerEstado(pedido.state);
  if (!estado) return falha(400, MSG_VENCEU);
  // Só quem começou termina: o code nem é trocado se a sessão for de outra pessoa.
  if (estado.user_id !== userId || estado.org_id !== orgId) return falha(403, MSG_OUTRA_PESSOA);

  const cred = await p.credenciais(orgId);
  if (!cred.clientId || !cred.clientSecret) return falha(400, MSG_SEM_CREDENCIAL);

  let tokens: TokensGoogle | null;
  try {
    tokens = await p.trocarCode({ code: pedido.code, clientId: cred.clientId, clientSecret: cred.clientSecret, redirectUri: p.redirectUri });
  } catch {
    registrar("o Google não respondeu na troca do code");
    return falha(502, MSG_GOOGLE_RECUSOU);
  }
  if (!tokens || !tokens.access_token) {
    registrar("o Google recusou o code");
    return falha(502, MSG_GOOGLE_RECUSOU);
  }

  let email = "";
  try {
    email = (await p.emailDaConta(tokens.access_token)).trim();
  } catch {
    email = "";
  }

  // Reconectar deixava as linhas antigas com token valendo no Google: saem do banco.
  const antigas = await p.linhasDoUsuario(userId, orgId);
  if (antigas === null) return falha(500, MSG_FALHA_GRAVAR);
  // Revogar um token da mesma conta Google tira o acesso inteiro do app, e
  // levaria junto o token novo. Por isso só revoga as contas que mudaram; as
  // da mesma conta (ou sem e-mail conhecido) só saem do banco. Copiadas agora:
  // depois de apagar, os tokens já não estão nas linhas.
  const novo = emailComparavel(email);
  const mudaram = novo
    ? antigas.filter((l) => emailComparavel(l.email) !== "" && emailComparavel(l.email) !== novo).map((l) => ({ ...l }))
    : [];

  // Ordem que funciona com ou sem um índice único nas linhas ativas: desativa
  // as antigas (tokens ainda no lugar), grava a nova e só então apaga e revoga.
  // Se gravar falhar, as que estavam ativas voltam e a pessoa não perde nada.
  const ativas = antigas.filter((l) => l.is_active === true).map((l) => l.id);
  if (ativas.length && !(await p.desativar(userId, orgId, ativas))) return falha(500, MSG_FALHA_GRAVAR);
  const expiry = typeof tokens.expires_in === "number" && tokens.expires_in > 0
    ? new Date(p.agoraMs + tokens.expires_in * 1000).toISOString()
    : null;
  const novaId = await p.gravar({
    org_id: orgId, user_id: userId, provider: "gmail", email,
    access_token: tokens.access_token, refresh_token: tokens.refresh_token ?? null, token_expiry: expiry, is_active: true,
  });
  if (!novaId) {
    if (ativas.length && !(await p.reativar(userId, orgId, ativas))) registrar("não reativou a conexão antiga");
    return falha(500, MSG_FALHA_GRAVAR);
  }
  if (!(await p.apagarTokens(userId, orgId, novaId))) return falha(500, MSG_FALHA_GRAVAR);

  // A caixa que um colega da empresa também usa fica no Google; sem saber
  // quais são (o banco falhou), nenhuma é revogada.
  const emailsDeOutros = mudaram.length ? await p.emailsDeOutros(userId, orgId) : [];
  if (emailsDeOutros === null) registrar("não leu as contas dos colegas; nada revogado no Google");
  const tokensAntigos = emailsDeOutros === null ? [] : tokensQuePodemSairDoGoogle(mudaram, emailsDeOutros);
  const revogacoes = await Promise.allSettled(tokensAntigos.map((t) => p.revogar(t)));
  if (revogacoes.some((r) => r.status === "rejected")) registrar("revogar um token antigo no Google falhou");
  return { status: 200, corpo: { ok: true, email } };
}
