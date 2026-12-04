// Quando um `api_base` vindo de fora vale (achados SEG-1 e SEG-2).
//
// O e2e (e2e/hard) aponta voz, agenda e e-mail para a integration-sandbox deste
// projeto. Qualquer outro endereço levaria a chave do cofre para fora, então só
// vale o prefixo da sandbox; e, quando vem no corpo do pedido, só de admin.
//
// Módulo puro (sem Deno.env): quem chama passa o SUPABASE_URL. O vitest testa em
// src/lib/sandboxApiBase.test.ts.

/** Endereço padrão do Resend, usado sempre que o `api_base` não é a sandbox. */
export const RESEND_API_PADRAO = "https://api.resend.com";

export function prefixoDaSandbox(supabaseUrl: string): string {
  return `${supabaseUrl.replace(/\/+$/, "")}/functions/v1/integration-sandbox/`;
}

/**
 * O valor, se aponta a sandbox deste projeto; senão null. Confere também a URL já
 * normalizada, para `..` não sair da sandbox para outra function.
 */
export function apiBaseDaSandbox(valor: unknown, supabaseUrl: string | undefined | null): string | null {
  if (typeof valor !== "string" || !supabaseUrl) return null;
  const prefixo = prefixoDaSandbox(supabaseUrl);
  if (!valor.startsWith(prefixo)) return null;
  try {
    const url = new URL(valor);
    if (!url.href.startsWith(prefixo) || url.username || url.password) return null;
  } catch {
    return null;
  }
  return valor;
}

/** `api_base` do corpo de um pedido: quem não é admin nunca troca o endereço do provedor. */
export function apiBaseDoPedido(valor: unknown, ehAdmin: boolean, supabaseUrl: string | undefined | null): string | null {
  return ehAdmin ? apiBaseDaSandbox(valor, supabaseUrl) : null;
}

/**
 * Base de um provedor na hora de chamar: a sandbox, se é ela que está gravada;
 * senão o endereço de verdade. Vale para o que foi gravado por qualquer caminho,
 * inclusive direto no banco: a chave do cofre só sai para o provedor ou para a sandbox.
 */
export function baseDoProvedor(apiBase: unknown, supabaseUrl: string | undefined | null, padrao: string): string {
  return (apiBaseDaSandbox(apiBase, supabaseUrl) ?? padrao).replace(/\/+$/, "");
}

/** Base do Resend: a sandbox, se é ela que está gravada; senão o Resend de verdade. */
export function baseDoResend(apiBase: unknown, supabaseUrl: string | undefined | null): string {
  return baseDoProvedor(apiBase, supabaseUrl, RESEND_API_PADRAO);
}
