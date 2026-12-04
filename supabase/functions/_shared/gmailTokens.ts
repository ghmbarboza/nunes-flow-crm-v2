// Tokens do Gmail que saem do banco e do Google: o desconectar (email-settings)
// e a reconexão (gmail-oauth-callback) usam as mesmas regras.
//
// Fica no _shared porque o Lovable empacota cada function só com a própria
// pasta e o _shared: em 20/11, a gmail-oauth-callback não publicou porque
// importava da pasta da email-settings.
//
// Módulo puro (a rede chega por parâmetro): o vitest testa em
// src/lib/gmailDesconectar.test.ts e src/lib/gmailOauthCallback.test.ts.

export const URL_REVOGAR_GOOGLE = "https://oauth2.googleapis.com/revoke";

export interface ConexaoGmailTokens {
  id: string;
  access_token: string | null;
  refresh_token: string | null;
  email?: string | null;
}

/** Campos gravados ao desconectar: a conta para de ser usada e nenhum token fica no banco. */
export const CAMPOS_DESCONECTADO = { is_active: false, access_token: null, refresh_token: null, token_expiry: null } as const;

/** E-mail comparável: sem espaço nas pontas e em minúsculas ("" se não há). */
export function emailComparavel(email: unknown): string {
  return typeof email === "string" ? email.trim().toLowerCase() : "";
}

/**
 * Tokens que podem ser revogados no Google. A autorização é por conta Google e
 * por aplicativo: revogar a conta que um colega da empresa também conectou
 * derrubaria a conexão dele. Essas só saem do banco.
 */
export function tokensQuePodemSairDoGoogle(linhas: ConexaoGmailTokens[], emailsDeOutros: string[]): string[] {
  const emUso = new Set(emailsDeOutros.map(emailComparavel).filter((e) => e !== ""));
  return [...new Set(linhas
    .filter((l) => !emUso.has(emailComparavel(l.email)))
    .map((l) => l.refresh_token || l.access_token)
    .filter((t): t is string => !!t))];
}

/** Revogação no Google, com prazo curto para não segurar quem chamou. */
export async function revogarNoGoogle(token: string, buscar: typeof fetch = fetch): Promise<void> {
  const prazo = new AbortController();
  const relogio = setTimeout(() => prazo.abort(), 5_000);
  let resp: Response;
  try {
    resp = await buscar(URL_REVOGAR_GOOGLE, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token }).toString(),
      signal: prazo.signal,
    });
  } finally {
    clearTimeout(relogio);
  }
  // 400 invalid_token: o token já não valia, então o efeito é o mesmo.
  if (!resp.ok && resp.status !== 400) throw new Error(`Google respondeu ${resp.status}`);
}
