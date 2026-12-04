// O que toda function que fala com um servidor Evolution precisa saber.
//
// POR QUE ISSO EXISTE (auditoria de 06/11/2026): cada function aceitava
// qualquer `server_url` (http, IP interno, `/manager` no fim), interpolava o
// nome da instância cru na rota, não tinha timeout e devolvia à tela o corpo
// cru do servidor. Aqui fica a validação do endereço, o nome da instância, a
// rota montada com encode, o timeout e o mapeamento de erro por status — sem
// refletir resposta alheia. Doc: https://doc.evolution-api.com/v2

/** Tempo máximo das chamadas de controle (criar, conectar, listar, estado). */
export const TEMPO_CONTROLE_MS = 10_000;
/** Download de mídia pelo servidor. */
export const TEMPO_MIDIA_MS = 30_000;

/** Header com o token do webhook (além do `?token=` na URL, por compatibilidade). */
export const HEADER_TOKEN_WEBHOOK = "x-webhook-token";

export const ERRO_CHAVE_RECUSADA =
  "O servidor Evolution recusou a API Key (401). Use a chave GLOBAL do servidor — a mesma que " +
  "abre o /manager, definida em AUTHENTICATION_API_KEY — e não a chave de uma instância. " +
  "Se você trocou de servidor, a chave também muda.";

const NOME_DE_INSTANCIA = /^[A-Za-z0-9_.-]{1,64}$/;

export function nomeDeInstanciaValido(nome: string): boolean {
  return NOME_DE_INSTANCIA.test(nome);
}

/**
 * Endereço do servidor como o CRM vai usá-lo: https, sem `/manager`, sem barra
 * no fim, sem usuário/senha nem query. Recusa endereços internos (loopback,
 * redes privadas, `.local`/`.internal`): a function roda na nuvem e não deve
 * virar proxy para dentro de rede nenhuma. `http://` só quando o projeto
 * declara EVOLUTION_PERMITIR_HTTP=true (servidor de desenvolvimento).
 */
export function normalizarServidor(entrada: string): { ok: true; url: string } | { ok: false; erro: string } {
  const texto = String(entrada ?? "").trim();
  if (!texto) return { ok: false, erro: "Informe o endereço do servidor Evolution." };
  let u: URL;
  try {
    u = new URL(/^https?:\/\//i.test(texto) ? texto : `https://${texto}`);
  } catch {
    return { ok: false, erro: "Endereço do servidor inválido. Ex.: https://evolution.suaempresa.com" };
  }
  const permitirHttp = (Deno.env.get("EVOLUTION_PERMITIR_HTTP") ?? "").toLowerCase() === "true";
  if (u.protocol !== "https:" && !(u.protocol === "http:" && permitirHttp)) {
    return { ok: false, erro: "O servidor Evolution precisa estar em https:// (a chave viajaria aberta por http)." };
  }
  if (u.username || u.password) return { ok: false, erro: "Não coloque usuário e senha no endereço do servidor." };
  const host = u.hostname.toLowerCase();
  if (hostInterno(host)) return { ok: false, erro: "O endereço aponta para uma rede interna; o servidor Evolution precisa ser alcançável pela internet." };
  // Caminho: só o prefixo do servidor (alguns proxies servem em /evolution).
  const caminho = u.pathname.replace(/\/+$/, "").replace(/\/manager$/i, "").replace(/\/+$/, "");
  return { ok: true, url: `${u.protocol}//${u.host}${caminho}` };
}

function hostInterno(host: string): boolean {
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return true;
  if (host === "::1" || host.startsWith("[")) return true; // IPv6 literal
  const v4 = host.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (!v4) return false;
  const [a, b] = [Number(v4[1]), Number(v4[2])];
  return a === 10 || a === 127 || a === 0 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254) ||
    (a === 100 && b >= 64 && b <= 127);
}

/** Rota de uma instância, com o nome codificado (nunca interpolado cru). */
export function rotaDaInstancia(serverUrl: string, caminho: string, instancia: string): string {
  return `${serverUrl}${caminho}/${encodeURIComponent(instancia)}`;
}

/** O que dizer à tela por status, sem repetir o corpo do servidor (que vai só para o log). */
export function erroDoServidor(acao: string, status: number): { erro: string; http: number } {
  if (status === 401) return { erro: ERRO_CHAVE_RECUSADA, http: 400 };
  if (status === 403) return { erro: `O servidor Evolution não permitiu ${acao} com essa chave (403).`, http: 400 };
  if (status === 404) return { erro: `O servidor Evolution não encontrou a instância ou a rota ao ${acao} (404). Confira o endereço (sem /manager) e o nome da instância.`, http: 400 };
  if (status === 429) return { erro: `O servidor Evolution está limitando chamadas (429). Aguarde um minuto e tente de novo.`, http: 429 };
  if (status >= 500) return { erro: `O servidor Evolution deu erro interno ao ${acao} (${status}). Veja os logs dele ou reinicie o serviço.`, http: 502 };
  return { erro: `O servidor Evolution recusou ${acao} (${status}).`, http: 400 };
}

/**
 * O QR como imagem. Só `base64` é imagem: `code` é a string crua do pareamento
 * (doc instance-connect) e renderizada como PNG vira um quadrado quebrado.
 */
// deno-lint-ignore no-explicit-any
export function qrDaResposta(data: any): string | null {
  const b64: unknown = data?.base64 ?? data?.qrcode?.base64 ?? null;
  if (typeof b64 !== "string" || !b64) return null;
  return b64.replace(/^data:image\/[a-z]+;base64,/i, "");
}

/** Só conversas 1:1 entram no CRM: grupos, status, newsletters e ids internos (@lid) não são leads. */
export function jidDeContato(remoteJid: string): string | null {
  if (!remoteJid.endsWith("@s.whatsapp.net")) return null;
  const numero = remoteJid.split("@")[0];
  return /^\d{8,20}$/.test(numero) ? numero : null;
}

/** Número do `owner` de uma instância (`5511999999999@s.whatsapp.net` → `5511999999999`). */
export function numeroDoJid(jid: string | null | undefined): string | null {
  if (!jid) return null;
  return String(jid).split("@")[0] || null;
}
