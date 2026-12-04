// Endereço do app (achado S2), sem Deno e sem import remoto. Testado em
// src/lib/enderecoApp.test.ts.
//
// O endereço vai em links de e-mail, no script do formulário incorporado e no
// redirecionamento depois do envio. Antes, qualquer visitante gravava o
// endereço que quisesse e os links passavam a apontar para outro site. Agora:
// - com APP_ORIGENS_PERMITIDAS, vale sempre o 1º da lista;
// - sem a lista, só o endereço que um admin ativo abriu é gravado (quem chama
//   `enderecoParaGravar` confere isso), e só https fora de localhost.

import type { ClienteBanco } from "./conexao/portas.ts";
import { origensDaLista } from "./conexaoOauth.ts";

/** 1º endereço válido de APP_ORIGENS_PERMITIDAS (https, normalizado), ou null. */
export function enderecoDaLista(listaEnv: string | null | undefined): string | null {
  return origensDaLista(listaEnv)[0] ?? null;
}

/** Máquina da própria pessoa: nunca vira endereço do app. */
function ehLocal(hostname: string): boolean {
  // "localhost." (com ponto no fim) é o mesmo nome.
  const h = hostname.toLowerCase().replace(/\.+$/, "");
  // Todo IPv6 literal fica de fora ([::1], [::ffff:127.0.0.1]...): endereço
  // de app de verdade tem nome.
  if (h.startsWith("[")) return true;
  return h === "localhost" || h.endsWith(".localhost") || /^127\./.test(h) || h === "0.0.0.0";
}

/**
 * Prévia do Lovable (`id-preview--….lovable.app`, `….lovableproject.com`):
 * o admin que a abre não pode trocar o endereço dos links e do formulário
 * incorporado dos clientes para ela (edge-b 9).
 */
function ehPrevia(origem: string): boolean {
  const h = new URL(origem).hostname.toLowerCase().replace(/\.+$/, "");
  return (h.startsWith("id-preview--") && h.endsWith(".lovable.app")) || h === "lovableproject.com" || h.endsWith(".lovableproject.com");
}

/** `https://domínio[:porta]` da origem, ou null se não for https público. */
function origemHttps(bruta: string | null | undefined): string | null {
  if (typeof bruta !== "string" || !bruta || bruta.length > 200) return null;
  // Usuário com "@", barra invertida, espaço ou caractere de controle: recusa
  // antes de interpretar (mesma regra de origemPermitida em conexaoOauth.ts).
  if (/[@\\\s]/.test(bruta) || [...bruta].some((c) => c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f)) return null;
  try {
    const u = new URL(bruta);
    if (u.protocol !== "https:" || ehLocal(u.hostname)) return null;
    return u.origin;
  } catch {
    return null;
  }
}

/**
 * O endereço a gravar quando um admin ativo abre o app. Com a lista, o 1º
 * dela (a origem do pedido é ignorada); sem a lista, a origem normalizada se
 * for https, não for localhost e não for a prévia do Lovable; senão null
 * (não grava).
 */
export function enderecoParaGravar(p: { origem: string | null; listaEnv: string | null | undefined }): string | null {
  const daLista = enderecoDaLista(p.listaEnv);
  if (daLista) return daLista;
  const origem = origemHttps(p.origem);
  return origem && !ehPrevia(origem) ? origem : null;
}

/**
 * O endereço do app para montar links. Com a lista, o 1º dela; sem, o que
 * está gravado (RPC `app_url`), sem a barra final. Vazio quando não há um
 * endereço https válido gravado ou o banco não respondeu.
 */
export async function enderecoDoApp(admin: Pick<ClienteBanco, "rpc">, listaEnv: string | null | undefined): Promise<string> {
  const daLista = enderecoDaLista(listaEnv);
  if (daLista) return daLista;
  try {
    const { data, error } = await admin.rpc("app_url");
    if (error || typeof data !== "string") return "";
    // O valor gravado antes desta mudança pode ser qualquer coisa: só passa
    // se ainda for um endereço https válido.
    return origemHttps(data.trim().replace(/\/+$/, "")) ?? "";
  } catch {
    return "";
  }
}
