// Máscara dos segredos nas capturas da integration-sandbox (achado SEG-1).
//
// A sandbox grava cada chamada recebida para o e2e conferir. Se uma chave do
// cofre chegar até ela (api_base trocado, receita apontada para cá), o valor não
// pode ficar no banco. Fica só uma impressão curta: o e2e confere que a chave
// certa foi enviada sem que a chave fique legível.
//
// Módulo puro (sem Deno nem rede): o vitest testa em src/lib/sandboxMascara.test.ts.

/** Prefixo do valor mascarado. */
export const PREFIXO_OCULTO = "oculto:";

/** Cabeçalhos que são segredo pelo nome exato. */
const CABECALHOS_SECRETOS = new Set(["authorization", "apikey", "x-api-key", "xi-api-key", "cookie"]);
/** Pedaços de nome que marcam um cabeçalho como segredo. */
const PEDACOS_SECRETOS = ["token", "secret", "key"];
/** Contém "key", mas não é segredo: o Gestor ERP da sandbox lê para a idempotência. */
const CABECALHOS_LIVRES = new Set(["idempotency-key"]);

/**
 * Chaves de corpo, query e formulário que levam segredo do cofre: token do Twilio
 * (corpo), do Pipedrive e do RD Station (query), refresh do Salesforce (formulário).
 * "secret" sozinho fica de fora: o e2e da voz lê o webhook.secret para seguir.
 */
export const CHAVES_SECRETAS: ReadonlySet<string> = new Set([
  "client_secret", "password", "senha", "api_key",
  "token", "access_token", "refresh_token", "api_token", "apikey", "auth_token",
]);

/** "oculto:" + os 16 primeiros hex do SHA-256 do valor. A mesma conta do `impressao()` do e2e. */
export async function impressao(valor: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(valor));
  const hex = Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
  return PREFIXO_OCULTO + hex.slice(0, 16);
}

export function cabecalhoSecreto(nome: string): boolean {
  const n = nome.toLowerCase();
  if (CABECALHOS_LIVRES.has(n)) return false;
  return CABECALHOS_SECRETOS.has(n) || PEDACOS_SECRETOS.some((p) => n.includes(p));
}

export function chaveSecreta(nome: string): boolean {
  return CHAVES_SECRETAS.has(nome.toLowerCase());
}

/** Cabeçalhos com o valor dos segredos trocado pela impressão. */
export async function mascararCabecalhos(cabecalhos: Record<string, string>): Promise<Record<string, string>> {
  const saida: Record<string, string> = {};
  for (const [nome, valor] of Object.entries(cabecalhos)) {
    saida[nome] = cabecalhoSecreto(nome) ? await impressao(valor) : valor;
  }
  return saida;
}

/** Corpo JSON com as chaves secretas mascaradas em qualquer nível (o segredo pode vir aninhado). */
export async function mascararCorpo(corpo: unknown): Promise<unknown> {
  if (Array.isArray(corpo)) return Promise.all(corpo.map((x) => mascararCorpo(x)));
  if (!corpo || typeof corpo !== "object") return corpo;
  const saida: Record<string, unknown> = {};
  for (const [chave, valor] of Object.entries(corpo as Record<string, unknown>)) {
    if (chaveSecreta(chave) && valor !== null && valor !== undefined) {
      saida[chave] = await impressao(typeof valor === "string" ? valor : JSON.stringify(valor));
    } else {
      saida[chave] = await mascararCorpo(valor);
    }
  }
  return saida;
}

/** Se há chave secreta com valor em algum nível do corpo. */
export function temChaveSecreta(corpo: unknown): boolean {
  if (Array.isArray(corpo)) return corpo.some(temChaveSecreta);
  if (!corpo || typeof corpo !== "object") return false;
  return Object.entries(corpo as Record<string, unknown>).some(([chave, valor]) =>
    (chaveSecreta(chave) && valor !== null && valor !== undefined) || temChaveSecreta(valor));
}

/** Query (ou formulário) com as chaves secretas mascaradas. */
export async function mascararParametros(params: Record<string, string>): Promise<Record<string, string>> {
  const saida: Record<string, string> = {};
  for (const [chave, valor] of Object.entries(params)) {
    saida[chave] = chaveSecreta(chave) ? await impressao(valor) : valor;
  }
  return saida;
}

/**
 * O corpo cru, como fica gravado. JSON sem segredo fica byte a byte (o e2e confere
 * a assinatura HMAC sobre ele); JSON com segredo volta reescrito já mascarado; formulário
 * (Twilio, troca de code OAuth) mascara os campos; o resto fica como veio, se não
 * tiver chave secreta à vista. Na dúvida, o corpo cru não é guardado.
 */
export async function mascararCorpoCru(raw: string, corpoJson: unknown, contentType: string | null): Promise<string> {
  if (!raw) return raw;
  if (corpoJson !== null && corpoJson !== undefined) {
    return temChaveSecreta(corpoJson) ? JSON.stringify(await mascararCorpo(corpoJson)) : raw;
  }
  if ((contentType ?? "").toLowerCase().includes("application/x-www-form-urlencoded")) {
    const form = new URLSearchParams(raw);
    const saida = new URLSearchParams();
    for (const [chave, valor] of form) saida.append(chave, chaveSecreta(chave) ? await impressao(valor) : valor);
    return saida.toString();
  }
  const temSegredo = [...CHAVES_SECRETAS].some((c) => raw.toLowerCase().includes(c));
  return temSegredo ? `${PREFIXO_OCULTO}corpo` : raw;
}
