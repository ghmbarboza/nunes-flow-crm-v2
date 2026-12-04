// Núcleo puro da function conexao-oauth ("Entrar com o {sistema}").
//
// Sem import de Deno nem de Supabase: a function só liga estas peças ao banco,
// e o vitest testa tudo em src/lib/conexaoOauth.test.ts com `fetch` falso.
//
// Aplicativo próprio: cada empresa cria o aplicativo no sistema e cola o
// Client ID e o Client Secret, que ficam no cofre da org, no serviço da
// conexão (`conexao_<8 hex>`). Nada depende de segredo do projeto: a cópia
// (remix) conecta sem configurar nada no Lovable. O link de volta do
// aplicativo é o endereço desta function (`enderecoDeVolta`).
//
// Fluxo (D-14, phishing de consentimento): a volta do sistema (GET) não grava
// nada; só confere o estado e leva `state` e `code` para a página do app. O
// app, com a sessão do mesmo admin que começou, chama `finalizar`, que confere
// `estado.user_id`, apaga o estado (uso único) e só então troca o código. A
// volta só vai para o endereço do app gravado na cópia (RPC `app_url`) ou,
// se existir, para a lista APP_ORIGENS_PERMITIDAS: nunca para uma origem que
// só o navegador informou.
//
// Teto (achado E-1): o `finalizar` reserva uma vaga por org (3 a cada 10
// minutos) antes de gastar o estado e uma por sistema (o host do token_url,
// 10 a cada 60 segundos, o mesmo teto do executor) antes da troca. Sem vaga,
// `motivo: "outro"`, sem chamar o sistema.
//
// Regras que valem aqui sem exceção:
// - token, refresh_token e client_secret nunca vão para log, para o estado
//   gravado no banco, para a URL de volta nem para a resposta; o código só vai
//   na URL de volta ao app, nunca em log nem em resposta;
// - as credenciais do aplicativo só vão ao `token_url` do cartão, no
//   cabeçalho Basic ou no corpo, como o cartão manda (`credenciais_em`).

import { origemDoApp } from "./origem.ts";
import { conferirDns, type ResolverDns } from "./rede.ts";
import { parametroPermitido, type OauthDoSistema } from "./sistemas/catalogo.ts";

export type { OauthDoSistema };

/** Validade do estado (ida até a volta do sistema). */
export const VALIDADE_ESTADO_MS = 10 * 60 * 1000;

/** Margem tirada da validade do token para renovar antes de vencer. */
export const MARGEM_EXPIRA_S = 60;

/**
 * Teto da troca do código por org (achado E-1, item 3): até 3 `finalizar`
 * que chegam à troca a cada 10 minutos, chave `finalizar:<org_id>` na RPC
 * `reservar_pedido_de_token`.
 */
export const TETO_DO_FINALIZAR = { max: 3, janelaSegundos: 600 } as const;

/**
 * Teto de pedidos de token por sistema (achado E-1, item 2), o mesmo do
 * executor das receitas: até 10 a cada 60 segundos, chave = host do
 * `token_url`, dividido com o webhook-dispatcher e a conexao (o IP de saída é
 * o mesmo).
 */
export const TETO_DE_TOKEN = { max: 10, janelaSegundos: 60 } as const;

/** Página do app para onde a pessoa volta depois de autorizar (ou não). */
export const PAGINA_DE_VOLTA = "/integracoes/conectar";

/** Motivos da troca do código e da conferência do estado. */
export type MotivoErro = "recusou" | "expirou" | "credenciais_recusadas" | "outro";

/** Motivos que a volta (GET) põe em `&erro=` na URL do app. */
export type MotivoVolta = "recusou" | "expirou" | "outro";

/** Motivos de `finalizar`. */
export type MotivoFinalizar = "expirou" | "outra_pessoa" | "sem_aplicativo" | "credenciais_recusadas" | "outro";

/** Client ID e Client Secret do aplicativo próprio da empresa (cofre da org). */
export interface CredenciaisDoApp { client_id: string; client_secret: string }

/**
 * Lê o Client ID e o Client Secret do JSON do cofre da conexão. null quando o
 * texto não é um objeto JSON ou falta um dos dois. Nunca lança.
 */
export function credenciaisDoCofre(texto: string | null | undefined): CredenciaisDoApp | null {
  if (typeof texto !== "string" || !texto.trim()) return null;
  let j: unknown;
  try {
    j = JSON.parse(texto);
  } catch {
    return null;
  }
  if (!j || typeof j !== "object" || Array.isArray(j)) return null;
  const o = j as Record<string, unknown>;
  const id = typeof o.client_id === "string" ? o.client_id.trim() : "";
  const segredo = typeof o.client_secret === "string" ? o.client_secret.trim() : "";
  return id && segredo ? { client_id: id, client_secret: segredo } : null;
}

/**
 * O link de volta do aplicativo (o que o dono cola no sistema): o endereço
 * desta function, `${SUPABASE_URL}/functions/v1/conexao-oauth`. null sem
 * SUPABASE_URL https.
 */
export function enderecoDeVolta(supabaseUrl: string | null | undefined): string | null {
  if (typeof supabaseUrl !== "string" || !supabaseUrl.trim()) return null;
  try {
    const u = new URL(supabaseUrl.trim());
    if (u.protocol !== "https:" || u.username || u.password) return null;
    return `${u.origin}/functions/v1/conexao-oauth`;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Identificadores
// ---------------------------------------------------------------------------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function ehUuid(v: unknown): v is string {
  return typeof v === "string" && UUID.test(v);
}

/** Serviço do cofre da conexão: `conexao_<8 primeiros hex do id>`. */
export function servicoDaConexao(ferramentaId: string): string {
  if (!ehUuid(ferramentaId)) throw new Error("id da conexão inválido");
  return `conexao_${ferramentaId.toLowerCase().replace(/-/g, "").slice(0, 8)}`;
}

/** Mesmo formato que o banco aceita em conexao_oauth_estados.state. */
export const FORMATO_STATE = /^[A-Za-z0-9_-]{32,128}$/;

function base64url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** 32 bytes aleatórios seguros em base64 para URL: 43 caracteres. */
export function gerarState(aleatorio: (n: Uint8Array) => Uint8Array = (n) => { crypto.getRandomValues(n as Uint8Array<ArrayBuffer>); return n; }): string {
  return base64url(aleatorio(new Uint8Array(32)));
}

// ---------------------------------------------------------------------------
// Origem do app (para onde volta)
// ---------------------------------------------------------------------------

export interface ConfigOrigens {
  /** Valor de APP_ORIGENS_PERMITIDAS (opcional; origens exatas separadas por vírgula). */
  extras?: string | null;
  /** Endereço do app gravado na cópia (RPC `app_url`); vale quando não há lista. */
  appUrl?: string | null;
  /** PERMITIR_LOCALHOST === "1". */
  permitirLocalhost?: boolean;
}

/**
 * Origens da lista APP_ORIGENS_PERMITIDAS, cada uma normalizada para
 * `https://domínio[:porta]` (minúsculas, sem caminho nem barra no fim). Item
 * vazio, com "@" ou barra invertida, ou sem https, fica de fora.
 */
export function origensDaLista(extras: string | null | undefined): string[] {
  const lista: string[] = [];
  for (const item of (extras ?? "").split(",")) {
    const extra = item.trim();
    if (!extra || /[@\\\s]/.test(extra)) continue;
    const normal = origemDoApp(extra);
    if (normal && normal.startsWith("https://") && !lista.includes(normal)) lista.push(normal);
  }
  return lista;
}

/**
 * As origens para onde a volta pode ir: a lista APP_ORIGENS_PERMITIDAS, se
 * existir (ela vence), senão o `app_url` gravado na cópia (só https).
 */
export function origensAceitas(cfg: ConfigOrigens): string[] {
  const lista = origensDaLista(cfg.extras);
  if (lista.length) return lista;
  return origensDaLista(cfg.appUrl);
}

/**
 * Confere e normaliza a origem do app. Devolve só `esquema://domínio[:porta]`
 * quando é uma das `origensAceitas`; senão null. Localhost só com
 * PERMITIR_LOCALHOST=1. Sem curinga de domínio: um app próprio em
 * *.lovable.app receberia o código da autorização de outra pessoa e
 * finalizaria com a própria sessão (D-14).
 */
export function origemPermitida(bruta: unknown, cfg: ConfigOrigens = {}): string | null {
  if (typeof bruta !== "string" || !bruta || bruta.length > 200) return null;
  // Usuário com "@", barra invertida, espaço ou caractere de controle: recusa
  // antes de qualquer interpretação do endereço.
  if (/[@\\\s]/.test(bruta) || [...bruta].some((c) => c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f)) return null;
  const origem = origemDoApp(bruta);
  if (!origem) return null;
  const u = new URL(origem);

  if (cfg.permitirLocalhost && u.protocol === "http:" && u.hostname === "localhost" && u.port) return origem;
  return origensAceitas(cfg).includes(origem) ? origem : null;
}

// ---------------------------------------------------------------------------
// Ida: URL de autorização
// ---------------------------------------------------------------------------

/**
 * URL de autorização: `response_type`, `client_id`, `state`, `redirect_uri`,
 * `scope` (se o cartão tiver) e os `parametros` do cartão que estão na lista
 * fechada. Os extras entram antes e nunca trocam os outros.
 */
export function urlDeAutorizacao(p: { oauth: OauthDoSistema; clientId: string; state: string; redirectUri: string }): string {
  if (!p.clientId) throw new Error("client_id vazio");
  if (!FORMATO_STATE.test(p.state)) throw new Error("state inválido");
  if (!p.redirectUri) throw new Error("redirect_uri vazio");
  const url = new URL(p.oauth.authorize_url);
  if (url.protocol !== "https:") throw new Error("endereço de autorização sem https");
  for (const [nome, valor] of Object.entries(p.oauth.parametros ?? {})) {
    if (parametroPermitido(nome, valor)) url.searchParams.set(nome, valor);
  }
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", p.clientId);
  url.searchParams.set("state", p.state);
  url.searchParams.set("redirect_uri", p.redirectUri);
  const escopos = (p.oauth.escopos ?? "").trim();
  if (escopos) url.searchParams.set("scope", escopos);
  else url.searchParams.delete("scope");
  return url.toString();
}

// ---------------------------------------------------------------------------
// Volta: estado
// ---------------------------------------------------------------------------

export interface EstadoGravado {
  state: string;
  org_id: string;
  ferramenta_id: string;
  user_id: string;
  app_origin: string;
  created_at: string;
}

export interface ConexaoLida {
  id: string;
  org_id: string;
  sistema: string | null;
}

/** Estado dentro dos 10 minutos (com 1 minuto de folga para relógio adiantado). */
export function estadoNoPrazo(estado: Pick<EstadoGravado, "created_at">, agoraMs: number): boolean {
  const criado = Date.parse(estado.created_at);
  return Number.isFinite(criado) && agoraMs - criado <= VALIDADE_ESTADO_MS && criado - agoraMs <= 60_000;
}

/**
 * Confere o estado: dentro do prazo e com a conexão da mesma org.
 * `estado` null = desconhecido ou já usado. `conexao` é a linha de
 * ferramentas_da_empresa pelo `ferramenta_id` do estado (null se sumiu).
 */
export function conferirEstado(
  estado: EstadoGravado | null,
  conexao: ConexaoLida | null,
  agoraMs: number,
): { ok: true } | { ok: false; motivo: MotivoErro } {
  if (!estado || !estadoNoPrazo(estado, agoraMs)) return { ok: false, motivo: "expirou" };
  if (!conexao || conexao.id !== estado.ferramenta_id || conexao.org_id !== estado.org_id) {
    return { ok: false, motivo: "outro" };
  }
  return { ok: true };
}

/** O que o sistema mandou de volta na URL (sem guardar o código em lugar nenhum). */
export function lerVolta(params: URLSearchParams):
  | { tipo: "codigo"; code: string; state: string }
  | { tipo: "erro"; motivo: MotivoVolta; state: string } {
  const state = params.get("state") ?? "";
  const erro = params.get("error");
  if (erro) return { tipo: "erro", motivo: erro === "access_denied" ? "recusou" : "outro", state };
  const code = params.get("code") ?? "";
  if (!codigoValido(code)) return { tipo: "erro", motivo: "outro", state };
  return { tipo: "codigo", code, state };
}

/** Código no formato que aceitamos: 1 a 4096 caracteres visíveis, sem espaço. */
export function codigoValido(code: unknown): code is string {
  return typeof code === "string" && /^[\x21-\x7e]{1,4096}$/.test(code);
}

// ---------------------------------------------------------------------------
// Troca do código
// ---------------------------------------------------------------------------

/**
 * Os tokens que a troca devolve. O `finalizar` grava no cofre da org o JSON
 * inteiro que o oauth2_refresh da receita lê: client_id e client_secret do
 * aplicativo da empresa mais estes três campos.
 */
export interface SegredoOauth {
  refresh_token: string;
  access_token: string;
  expira_em: string;
}

function basic(id: string, segredo: string): string {
  const bytes = new TextEncoder().encode(`${id}:${segredo}`);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return `Basic ${btoa(bin)}`;
}

export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{
  status: number;
  ok: boolean;
  text: () => Promise<string>;
}>;

/**
 * Troca o código pelo par de tokens. Corpo com grant_type, code e
 * redirect_uri; as credenciais do aplicativo no cabeçalho Basic
 * (`credenciais_em: "header"`) ou no corpo (o resto, como no executor), mais
 * os `headers_token` do cartão (Bling: enable-jwt e Accept). 400 e 401 são o
 * sistema recusando o aplicativo ou o código. Nunca devolve texto da resposta
 * no erro.
 */
/** O código de erro OAuth do corpo (`error` como texto ou como `error.type`), sem nada do resto. */
function erroDoToken(texto: string): string | null {
  try {
    const j: unknown = JSON.parse(texto);
    if (!j || typeof j !== "object") return null;
    const e = (j as Record<string, unknown>).error;
    if (typeof e === "string") return e.slice(0, 60);
    if (e && typeof e === "object" && typeof (e as Record<string, unknown>).type === "string") {
      return String((e as Record<string, unknown>).type).slice(0, 60);
    }
  } catch {
    // Corpo que não é JSON: sem código.
  }
  return null;
}

export async function trocarCodigo(p: {
  oauth: OauthDoSistema;
  clientId: string;
  clientSecret: string;
  code: string;
  redirectUri: string;
  agoraMs: number;
  fetch: FetchLike;
  timeoutMs?: number;
}): Promise<{ ok: true; segredo: SegredoOauth } | { ok: false; motivo: MotivoErro }> {
  if (!p.clientId || !p.clientSecret || !p.code || !p.redirectUri) return { ok: false, motivo: "outro" };
  let url: URL;
  try {
    url = new URL(p.oauth.token_url);
  } catch {
    return { ok: false, motivo: "outro" };
  }
  if (url.protocol !== "https:") return { ok: false, motivo: "outro" };

  const noHeader = p.oauth.credenciais_em === "header";
  const headers: Record<string, string> = {
    Accept: "application/json",
    ...(p.oauth.headers_token ?? {}),
    "Content-Type": "application/x-www-form-urlencoded",
  };
  if (noHeader) headers.Authorization = basic(p.clientId, p.clientSecret);
  const campos: Record<string, string> = { grant_type: "authorization_code", code: p.code, redirect_uri: p.redirectUri };
  if (!noHeader) {
    campos.client_id = p.clientId;
    campos.client_secret = p.clientSecret;
  }
  const body = new URLSearchParams(campos).toString();

  let status: number;
  let texto: string;
  try {
    const signal = typeof AbortSignal !== "undefined" && "timeout" in AbortSignal
      ? AbortSignal.timeout(p.timeoutMs ?? 20_000)
      : undefined;
    const r = await p.fetch(url.toString(), { method: "POST", headers, body, signal });
    status = r.status;
    texto = await r.text();
  } catch {
    return { ok: false, motivo: "outro" };
  }
  // O código vence rápido (30 s no Bling) e vale uma vez só: `invalid_grant`
  // pede só entrar de novo. O resto da recusa (inclusive 403, que no endpoint
  // de token é o sistema recusando o aplicativo) pede conferir o Client ID, o
  // Secret e o link de volta. O código vem em minúsculas pelo RFC 6749, mas o
  // Bling escreve os seus em maiúsculas (`TOO_MANY_REQUESTS`): compara sem caixa.
  if (status === 400 || status === 401 || status === 403) {
    return { ok: false, motivo: erroDoToken(texto)?.toLowerCase() === "invalid_grant" ? "expirou" : "credenciais_recusadas" };
  }
  if (status < 200 || status >= 300) return { ok: false, motivo: "outro" };

  let dados: Record<string, unknown>;
  try {
    const j = JSON.parse(texto);
    if (!j || typeof j !== "object" || Array.isArray(j)) return { ok: false, motivo: "outro" };
    dados = j as Record<string, unknown>;
  } catch {
    return { ok: false, motivo: "outro" };
  }
  const access = dados.access_token;
  const refresh = dados.refresh_token;
  if (typeof access !== "string" || !access || typeof refresh !== "string" || !refresh) {
    return { ok: false, motivo: "outro" };
  }
  const expiresIn = Number(dados.expires_in);
  const validadeS = Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn - MARGEM_EXPIRA_S : 0;
  return {
    ok: true,
    segredo: montarSegredo({
      refreshToken: refresh,
      accessToken: access,
      expiraEmMs: p.agoraMs + Math.max(0, validadeS) * 1000,
    }),
  };
}

export function montarSegredo(p: { refreshToken: string; accessToken: string; expiraEmMs: number }): SegredoOauth {
  return {
    refresh_token: p.refreshToken,
    access_token: p.accessToken,
    expira_em: new Date(p.expiraEmMs).toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Volta ao app
// ---------------------------------------------------------------------------

/**
 * `{origem}/integracoes/conectar?ferramenta_id=<id>&oauth_state=<state>&oauth_code=<code>`
 * ou `?ferramenta_id=<id>&erro=<motivo>`.
 */
export function urlDeVolta(
  origem: string,
  ferramentaId: string,
  resultado: { state: string; code: string } | { erro: MotivoVolta },
): string {
  const url = new URL(PAGINA_DE_VOLTA, origem);
  url.searchParams.set("ferramenta_id", ferramentaId);
  if ("erro" in resultado) {
    url.searchParams.set("erro", resultado.erro);
  } else {
    url.searchParams.set("oauth_state", resultado.state);
    url.searchParams.set("oauth_code", resultado.code);
  }
  return url.toString();
}

/** Página curta para quando não dá para saber para onde voltar (vale para qualquer sistema). */
export const HTML_SEM_ORIGEM = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Flow CRM</title></head><body style="font-family:system-ui,sans-serif;font-size:18px;line-height:1.5;max-width:32rem;margin:3rem auto;padding:0 1rem"><h1 style="font-size:24px">Não deu para terminar a conexão</h1><p>O tempo para autorizar acabou, o link já foi usado ou o endereço do Flow CRM mudou.</p><p>Feche esta aba, volte ao Flow CRM pelo endereço de sempre e tente conectar de novo.</p></body></html>`;

// ---------------------------------------------------------------------------
// Orquestração (com o banco injetado): o index.ts só liga estas portas.
// ---------------------------------------------------------------------------

export interface SistemaComOauth { id: string; nome: string; oauth: OauthDoSistema }

/** Admin logado: perfil + papel admin; a org vem do perfil. */
export type AdminLogado = () => Promise<{ userId: string; orgId: string } | null>;

/**
 * Client ID e Client Secret do aplicativo da empresa, lidos do cofre da org
 * (`get_org_api_key`, por org: vale o que qualquer admin colou). null sem os
 * dois. Pode lançar (banco fora): o núcleo trata como falha, sem seguir.
 */
export type LerCredenciaisDoApp = (orgId: string, servico: string) => Promise<CredenciaisDoApp | null>;

/** Endereço do app gravado na cópia (RPC `app_url`, já validado); "" sem endereço. */
export type AppUrl = () => Promise<string>;

export interface PortasIniciar {
  adminLogado: AdminLogado;
  lerConexao: (ferramentaId: string, orgId: string) => Promise<ConexaoLida | null>;
  sistemaOauth: (sistema: string | null) => SistemaComOauth | null;
  lerCredenciaisDoApp: LerCredenciaisDoApp;
  appUrl: AppUrl;
  /** SUPABASE_URL, APP_ORIGENS_PERMITIDAS (opcional) e PERMITIR_LOCALHOST (opcional). */
  env: (nome: string) => string | undefined;
  apagarEstadosVencidos: (antesDeIso: string) => Promise<void>;
  gravarEstado: (e: Omit<EstadoGravado, "created_at">) => Promise<boolean>;
  agoraMs: number;
  gerarState?: () => string;
}

/**
 * `sem_aplicativo`: o cofre da conexão não tem o Client ID e o Client Secret.
 * `sem_endereco`: a tela não está no endereço do app gravado na cópia (prévia,
 * outro domínio, ou nenhum endereço gravado ainda).
 */
export type MotivoIniciar = "sem_aplicativo" | "sem_endereco";

export type RespostaIniciar =
  | { status: 200; corpo: { ok: true; url: string } }
  | { status: 400 | 403 | 404 | 500; corpo: { ok: false; erro: string; motivo?: MotivoIniciar } };

/**
 * As origens aceitas agora: a lista do ambiente ou o app_url (só lido quando
 * não há lista). Exportada para a volta do Gmail e do Nylas (SEG-9) usar a
 * mesma regra.
 */
export async function configOrigens(env: (nome: string) => string | undefined, appUrl: AppUrl): Promise<ConfigOrigens> {
  const extras = env("APP_ORIGENS_PERMITIDAS") ?? null;
  const permitirLocalhost = env("PERMITIR_LOCALHOST") === "1";
  if (origensDaLista(extras).length) return { extras, permitirLocalhost };
  let url = "";
  try {
    url = await appUrl();
  } catch {
    url = "";
  }
  return { appUrl: url, permitirLocalhost };
}

export async function iniciar(
  pedido: { ferramenta_id?: unknown; app_origin?: unknown },
  p: PortasIniciar,
): Promise<RespostaIniciar> {
  const admin = await p.adminLogado();
  if (!admin || !ehUuid(admin.orgId) || !ehUuid(admin.userId)) return { status: 403, corpo: { ok: false, erro: "Só o administrador da empresa pode conectar o sistema." } };
  const orgId = admin.orgId;
  if (!ehUuid(pedido.ferramenta_id)) return { status: 400, corpo: { ok: false, erro: "Conexão não informada." } };
  const conexao = await p.lerConexao(pedido.ferramenta_id, orgId);
  if (!conexao || conexao.org_id !== orgId) return { status: 404, corpo: { ok: false, erro: "Não achei esta conexão na sua empresa." } };
  const sistema = p.sistemaOauth(conexao.sistema);
  if (!sistema) return { status: 400, corpo: { ok: false, erro: "Este sistema não conecta por autorização." } };
  const redirectUri = enderecoDeVolta(p.env("SUPABASE_URL"));
  if (!redirectUri) return { status: 500, corpo: { ok: false, erro: "Não deu para começar a autorização. Tente de novo." } };

  // A volta só vai para o endereço do app gravado na cópia: quem está na
  // prévia ou em outro endereço não teria a sessão quando o sistema voltar.
  const origem = origemPermitida(pedido.app_origin, await configOrigens(p.env, p.appUrl));
  if (!origem) {
    return { status: 400, corpo: { ok: false, motivo: "sem_endereco", erro: "Abra o Flow CRM pelo endereço publicado e tente de novo." } };
  }

  let credenciais: CredenciaisDoApp | null;
  try {
    credenciais = await p.lerCredenciaisDoApp(orgId, servicoDaConexao(conexao.id));
  } catch {
    return { status: 500, corpo: { ok: false, erro: "Não deu para começar a autorização. Tente de novo." } };
  }
  if (!credenciais) {
    return { status: 400, corpo: { ok: false, motivo: "sem_aplicativo", erro: `Cole o Client ID e o Client Secret do aplicativo que você criou no ${sistema.nome}.` } };
  }

  await p.apagarEstadosVencidos(new Date(p.agoraMs - VALIDADE_ESTADO_MS).toISOString());
  const state = (p.gerarState ?? gerarState)();
  const gravou = await p.gravarEstado({ state, org_id: orgId, ferramenta_id: conexao.id, user_id: admin.userId, app_origin: origem });
  if (!gravou) return { status: 500, corpo: { ok: false, erro: "Não deu para começar a autorização. Tente de novo." } };
  return { status: 200, corpo: { ok: true, url: urlDeAutorizacao({ oauth: sistema.oauth, clientId: credenciais.client_id, state, redirectUri }) } };
}

// --- Volta (GET): só lê -----------------------------------------------------

export interface PortasVolta {
  /** Só lê o estado (não apaga). null se não existe. */
  lerEstado: (state: string) => Promise<EstadoGravado | null>;
  appUrl: AppUrl;
  env: (nome: string) => string | undefined;
  agoraMs: number;
}

export type RespostaVolta = { tipo: "redirecionar"; location: string } | { tipo: "html"; status: number; html: string };

/**
 * Volta do sistema. Não grava nada (nem apaga o estado, nem troca o código):
 * confere que o estado existe, que a origem gravada nele ainda é o endereço
 * do app (o `app_url` atual, ou a lista) e que não venceu, e leva `state` e
 * `code` para a página do app, onde a sessão do admin chama `finalizar`.
 */
export async function processarVolta(params: URLSearchParams, p: PortasVolta): Promise<RespostaVolta> {
  const volta = lerVolta(params);
  const estado = FORMATO_STATE.test(volta.state) ? await p.lerEstado(volta.state) : null;
  const origem = estado ? origemPermitida(estado.app_origin, await configOrigens(p.env, p.appUrl)) : null;
  if (!estado || !origem || !ehUuid(estado.ferramenta_id)) return { tipo: "html", status: 400, html: HTML_SEM_ORIGEM };
  const sair = (resultado: { state: string; code: string } | { erro: MotivoVolta }): RespostaVolta =>
    ({ tipo: "redirecionar", location: urlDeVolta(origem, estado.ferramenta_id, resultado) });

  if (!estadoNoPrazo(estado, p.agoraMs)) return sair({ erro: "expirou" });
  if (volta.tipo === "erro") return sair({ erro: volta.motivo });
  return sair({ state: estado.state, code: volta.code });
}

// --- Finalizar (POST, sessão do admin que começou) -------------------------

export interface PortasFinalizar {
  adminLogado: AdminLogado;
  /** Só lê o estado. null se não existe. */
  lerEstado: (state: string) => Promise<EstadoGravado | null>;
  /**
   * Apaga e devolve o estado numa operação só, só se for deste usuário e desta
   * org (uso único: duas chamadas com o mesmo state não passam as duas).
   */
  consumirEstado: (p: { state: string; userId: string; orgId: string }) => Promise<EstadoGravado | null>;
  lerConexao: (ferramentaId: string, orgId: string) => Promise<ConexaoLida | null>;
  sistemaOauth: (sistema: string | null) => SistemaComOauth | null;
  lerCredenciaisDoApp: LerCredenciaisDoApp;
  /** SUPABASE_URL (para o redirect_uri da troca). */
  env: (nome: string) => string | undefined;
  fetch: FetchLike;
  /**
   * Grava o JSON no cofre da org (create_secret + api_keys_registry) e
   * desativa os outros registros do mesmo serviço na org.
   */
  gravarNoCofre: (p: { orgId: string; userId: string; servico: string; valor: string; rotulo: string }) => Promise<boolean>;
  /**
   * Grava as mudanças na linha da conexão (ferramentas_da_empresa), tal como
   * vêm: o serviço do cofre e `conferida_em` nulo (a chave mudou, então a
   * leitura de teste precisa rodar de novo antes de "Conectado").
   */
  gravarNaConexao: (p: { ferramentaId: string; orgId: string; mudancas: { segredo: string; conferida_em: null } }) => Promise<boolean>;
  agoraMs: number;
  /**
   * Teto (RPC `reservar_pedido_de_token`): true reservou, false passou do
   * teto. Sem a porta, ou se ela lançar, segue sem teto (a function liga e
   * registra quando a RPC ainda não existe).
   */
  reservar?: (chave: string, max: number, janelaSegundos: number) => Promise<boolean>;
  /** DNS do `token_url` antes da troca (a function liga a `Deno.resolveDns`). Sem ele, passa. */
  resolverDns?: ResolverDns;
}

/** Reserva pela porta; sem ela, ou se ela lançar, segue aberto. */
async function reservar(p: PortasFinalizar, chave: string, teto: { max: number; janelaSegundos: number }): Promise<boolean> {
  if (!p.reservar) return true;
  try {
    return (await p.reservar(chave, teto.max, teto.janelaSegundos)) !== false;
  } catch {
    return true;
  }
}

export type RespostaFinalizar =
  | { status: 200; corpo: { ok: true } }
  | { status: 200 | 400 | 403 | 500; corpo: { ok: false; motivo: MotivoFinalizar } };

export async function finalizar(
  pedido: { state?: unknown; code?: unknown },
  p: PortasFinalizar,
): Promise<RespostaFinalizar> {
  const falha = (status: 200 | 400 | 403 | 500, motivo: MotivoFinalizar): RespostaFinalizar => ({ status, corpo: { ok: false, motivo } });

  if (typeof pedido.state !== "string" || !FORMATO_STATE.test(pedido.state)) return falha(400, "expirou");
  if (!codigoValido(pedido.code)) return falha(400, "outro");
  const state = pedido.state;
  const code = pedido.code;

  const admin = await p.adminLogado();
  if (!admin || !ehUuid(admin.userId) || !ehUuid(admin.orgId)) return falha(403, "outra_pessoa");

  // Confere antes de apagar: quem não começou a autorização não gasta o
  // estado de quem começou, e o código não é trocado.
  const lido = await p.lerEstado(state);
  if (!lido) return falha(200, "expirou");
  if (lido.user_id !== admin.userId) return falha(403, "outra_pessoa");
  if (lido.org_id !== admin.orgId) return falha(403, "outro");
  if (!estadoNoPrazo(lido, p.agoraMs)) return falha(200, "expirou");

  // Uso único: apaga (só se for deste usuário e desta org) e segue com o que
  // foi apagado. null aqui = outra chamada passou antes.
  const estado = await p.consumirEstado({ state, userId: admin.userId, orgId: admin.orgId });
  if (!estado) return falha(200, "expirou");
  if (estado.user_id !== admin.userId || estado.org_id !== admin.orgId || !ehUuid(estado.ferramenta_id)) return falha(403, "outro");

  // Teto por org (E-1): 3 trocas a cada 10 minutos. Vem depois de gastar o
  // estado, para o clique duplo (a 2ª chamada não acha o estado) não gastar
  // vaga. Passou do teto: "outro" (a tela pede para entrar de novo), sem trocar.
  if (!(await reservar(p, `finalizar:${admin.orgId}`, TETO_DO_FINALIZAR))) return falha(200, "outro");

  const conexao = await p.lerConexao(estado.ferramenta_id, admin.orgId);
  const conferido = conferirEstado(estado, conexao, p.agoraMs);
  if ("motivo" in conferido) return falha(200, conferido.motivo === "expirou" ? "expirou" : "outro");

  const sistema = p.sistemaOauth(conexao!.sistema);
  if (!sistema) return falha(400, "outro");
  const redirectUri = enderecoDeVolta(p.env("SUPABASE_URL"));
  if (!redirectUri) return falha(500, "outro");

  // As credenciais da troca são as que estão no cofre agora (lidas pela org:
  // outro admin pode ter colado). Também são as que voltam para o cofre.
  const servico = servicoDaConexao(estado.ferramenta_id);
  let credenciais: CredenciaisDoApp | null;
  try {
    credenciais = await p.lerCredenciaisDoApp(admin.orgId, servico);
  } catch {
    return falha(500, "outro");
  }
  if (!credenciais) return falha(200, "sem_aplicativo");

  // O host do token_url: DNS sem endereço interno e o teto por sistema
  // (o mesmo do executor), antes de pedir o token.
  let host: string;
  try {
    host = new URL(sistema.oauth.token_url).hostname.toLowerCase();
  } catch {
    return falha(200, "outro");
  }
  const dns = await conferirDns(host, p.resolverDns);
  if (dns.ok === false) return falha(200, "outro");
  if (!(await reservar(p, host, TETO_DE_TOKEN))) return falha(200, "outro");

  const troca = await trocarCodigo({
    oauth: sistema.oauth, clientId: credenciais.client_id, clientSecret: credenciais.client_secret, code, redirectUri, agoraMs: p.agoraMs, fetch: p.fetch,
  });
  if ("motivo" in troca) return falha(200, troca.motivo === "credenciais_recusadas" || troca.motivo === "expirou" ? troca.motivo : "outro");

  // Mescla: o cofre fica com o aplicativo e os tokens novos, nada se perde
  // (o executor renova com o client_id e o client_secret daqui).
  const valor: CredenciaisDoApp & SegredoOauth = { client_id: credenciais.client_id, client_secret: credenciais.client_secret, ...troca.segredo };
  const gravou = await p.gravarNoCofre({
    orgId: admin.orgId, userId: admin.userId, servico, valor: JSON.stringify(valor), rotulo: `Conexão ${sistema.nome}`,
  });
  if (!gravou) return falha(500, "outro");
  const ligou = await p.gravarNaConexao({ ferramentaId: estado.ferramenta_id, orgId: admin.orgId, mudancas: { segredo: servico, conferida_em: null } });
  if (!ligou) return falha(500, "outro");
  return { status: 200, corpo: { ok: true } };
}
