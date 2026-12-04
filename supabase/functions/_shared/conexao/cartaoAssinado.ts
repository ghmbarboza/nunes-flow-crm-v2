// Guarda do domínio da conexão (módulo puro).
//
// A chave do sistema do dono só pode ir para o domínio que o assistente
// aprovou. Fora do catálogo, quem aprova é o `analisar` (ou o `corrigir`) do
// integration-studio, que confere os endereços da receita contra o manual
// (E-5). O resultado volta assinado e a `conexao preparar` só aceita a receita
// com a assinatura da mesma org e da mesma conexão: o front guarda a receita e
// a manda de volta, mas não consegue trocar o endereço dela.
//
// A assinatura é um HMAC-SHA256 (Web Crypto, o mesmo no Deno e no vitest) com
// uma chave tirada da SUPABASE_SERVICE_ROLE_KEY e do rótulo abaixo. Toda cópia
// tem essa chave, e ela não é segredo do Viver de IA.

import { destinosDaReceita, normalizarHost, type CompilarExpressao } from "../studio.ts";

/** Rótulo da chave da assinatura: mudar a forma dos dados pede um rótulo novo. */
export const ROTULO_DO_CARTAO = "flow-crm/cartao/v1";

export interface DadosDoCartao {
  org_id: string;
  ferramenta_id: string;
  hosts: string[];
  receita: unknown;
}

/** Os hosts em forma única: minúsculas, sem ponto final, ordenados e sem repetir. */
export function hostsCanonicos(hosts: readonly unknown[]): string[] {
  const unicos = new Set<string>();
  for (const h of hosts) {
    if (typeof h !== "string") continue;
    const n = normalizarHost(h);
    if (n) unicos.add(n);
  }
  return [...unicos].sort();
}

/**
 * Os hosts que a receita alcança: o da base_url, o do token_url e os das URLs
 * fixas dos passos (`destinosDaReceita` do Studio). Com o compilador do
 * JSONata, também as URLs em expressão que começam por um texto fixo.
 */
export function hostsDaReceita(receita: unknown, compilar?: CompilarExpressao | null): string[] {
  return hostsCanonicos(destinosDaReceita(receita, compilar).hosts);
}

/**
 * Por que a receita não fica dentro dos hosts aprovados (vazio quando fica).
 * URL em expressão cujo host não dá para saber também é recusada: em execução
 * ela poderia ir para qualquer lugar.
 */
export function hostsForaDaLista(receita: unknown, aprovados: readonly string[], compilar?: CompilarExpressao | null): string[] {
  const lista = new Set(hostsCanonicos(aprovados));
  const d = destinosDaReceita(receita, compilar);
  return [
    ...d.desconhecidas.map((u) => `endereço sem host fixo: ${u.slice(0, 120)}`),
    ...hostsCanonicos(d.hosts).filter((h) => !lista.has(h)).map((h) => `host fora do aprovado: ${h}`),
  ];
}

/**
 * JSON com as chaves dos objetos em ordem. A receita volta do jsonb da
 * `jornada` com as chaves em outra ordem, e a assinatura tem de bater do mesmo
 * jeito. Valor `undefined` em objeto some, como no JSON.stringify.
 */
export function jsonEstavel(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v) ?? "null";
  if (Array.isArray(v)) return `[${v.map((x) => (x === undefined ? "null" : jsonEstavel(x))).join(",")}]`;
  const o = v as Record<string, unknown>;
  const partes = Object.keys(o).sort().filter((k) => o[k] !== undefined && typeof o[k] !== "function")
    .map((k) => `${JSON.stringify(k)}:${jsonEstavel(o[k])}`);
  return `{${partes.join(",")}}`;
}

const codificador = new TextEncoder();

function base64url(buf: ArrayBuffer): string {
  let bin = "";
  for (const b of new Uint8Array(buf)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// BufferSource e ArrayBuffer (e não Uint8Array) para os tipos baterem no Deno e no tsc do app.
async function hmac(chave: BufferSource, dados: string): Promise<ArrayBuffer> {
  const k = await crypto.subtle.importKey("raw", chave, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return await crypto.subtle.sign("HMAC", k, codificador.encode(dados));
}

/** O texto assinado: o rótulo, a org, a conexão, os hosts e a receita, sempre na mesma forma. */
function textoDoCartao(d: DadosDoCartao): string {
  return jsonEstavel([ROTULO_DO_CARTAO, String(d.org_id).toLowerCase(), String(d.ferramenta_id).toLowerCase(), hostsCanonicos(d.hosts), d.receita ?? null]);
}

export async function assinarCartao(segredo: string, d: DadosDoCartao): Promise<string> {
  if (!segredo) throw new Error("sem a chave da assinatura");
  // A chave do HMAC é derivada, não a service role crua: ela só serve para
  // assinar cartões, e trocar o rótulo invalida as assinaturas antigas.
  const chave = await hmac(codificador.encode(segredo), ROTULO_DO_CARTAO);
  return base64url(await hmac(chave, textoDoCartao(d)));
}

/**
 * O que o `analisar` e o `corrigir` devolvem junto da receita: os hosts dela
 * e, fora do catálogo, a assinatura para a org e a conexão de quem pediu.
 * Sem receita (o sistema não deixa nada), nada a assinar.
 */
export async function aprovarReceita(
  receita: unknown,
  c: { segredo: string; org_id: string; ferramenta_id: string | null; assinar: boolean },
  compilar?: CompilarExpressao | null,
): Promise<{ hosts: string[]; assinatura?: string }> {
  const hosts = hostsDaReceita(receita, compilar);
  if (!c.assinar || receita === null || receita === undefined || !c.ferramenta_id) return { hosts };
  return { hosts, assinatura: await assinarCartao(c.segredo, { org_id: c.org_id, ferramenta_id: c.ferramenta_id, hosts, receita }) };
}

/** A assinatura bate com os dados? Comparação em tempo constante; nunca lança. */
export async function conferirCartao(segredo: string, d: DadosDoCartao, assinatura: string): Promise<boolean> {
  if (!segredo || typeof assinatura !== "string" || !assinatura) return false;
  let esperada: string;
  try {
    esperada = await assinarCartao(segredo, d);
  } catch {
    return false;
  }
  // Percorre sempre o tamanho da esperada: o tempo não diz onde a diferença está.
  let diferenca = esperada.length ^ assinatura.length;
  for (let i = 0; i < esperada.length; i++) diferenca |= esperada.charCodeAt(i) ^ (assinatura.charCodeAt(i) || 0);
  return diferenca === 0;
}
