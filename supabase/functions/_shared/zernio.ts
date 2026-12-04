// O que o CRM faz na API do Zernio antes de guardar qualquer credencial.
//
// A chave só é gravada depois que o Zernio a aceitou: `verificarCredenciais`
// lista as contas do perfil com a chave informada (se responde, chave e
// Profile ID estão certos), e `registrarWebhook` cadastra (ou atualiza) o
// webhook que traz as mensagens para o CRM. As duas recebem o `fetch` para
// os testes passarem um de mentira. API: https://docs.zernio.com
import { ZERNIO_API } from "./canal.ts";

export type Buscar = typeof fetch;

export const EVENTOS_ZERNIO = [
  "message.received",
  "conversation.started",
  "message.delivered",
  "message.read",
  "message.failed",
];

export type ResultadoZernio<T> = ({ ok: true } & T) | { ok: false; erro: string; status: number };

export const TEMPO_ZERNIO_MS = 10_000;

/** O Profile ID é o `_id` do profile: 24 caracteres hexadecimais (ObjectId). */
export const PROFILE_ID = /^[0-9a-f]{24}$/i;

/**
 * Recusas do Zernio em linguagem de quem está configurando. O corpo de erro é
 * `{ error, type, code, param }`; chaves restritas (`zrk_`) respondem 403 com
 * `required_group`. (docs.zernio.com/guides/error-handling)
 */
async function recusa(resp: Response, acao: string): Promise<{ ok: false; erro: string; status: number }> {
  const corpo = await resp.json().catch(() => ({})) as { error?: string; code?: string; required_group?: string };
  if (resp.status === 401) {
    return { ok: false, erro: "O Zernio recusou a API Key. Confira a chave no painel do Zernio (Dashboard › API Keys).", status: 400 };
  }
  if (resp.status === 403) {
    const grupo = corpo.required_group ? ` sem o grupo "${corpo.required_group}"` : "";
    return { ok: false, erro: `A chave do Zernio não tem permissão para ${acao}${grupo}. Crie uma chave com accounts, webhooks e messages.`, status: 400 };
  }
  if (resp.status === 429) {
    const espera = resp.headers.get("Retry-After");
    return { ok: false, erro: `O Zernio está limitando chamadas (429). Tente de novo${espera ? ` em ${espera} s` : " em instantes"}.`, status: 429 };
  }
  if (resp.status === 400) {
    return { ok: false, erro: `O Zernio não aceitou os dados${corpo.error ? `: ${corpo.error}` : ""}. Confira a API Key e o Profile ID.`, status: 400 };
  }
  return { ok: false, erro: `O Zernio não respondeu como esperado ao ${acao} (${resp.status}). Tente de novo em instantes.`, status: 502 };
}

/**
 * A chave abre a equipe e o Profile ID pertence a ela? Lista os profiles
 * (prova a chave) e exige o `_id` informado entre eles; depois conta as
 * contas do profile. Um Profile ID de outra equipe — que o `/accounts`
 * aceitaria com lista vazia — é recusado aqui, antes de qualquer gravação.
 */
export async function verificarCredenciais(
  buscar: Buscar,
  api_key: string,
  profile_id: string,
): Promise<ResultadoZernio<{ contas: number }>> {
  if (!PROFILE_ID.test(profile_id)) {
    return { ok: false, erro: "Profile ID inválido: é o `_id` de 24 caracteres do profile, em Dashboard › Profiles.", status: 400 };
  }
  const cabecalho = { headers: { Authorization: `Bearer ${api_key}` }, signal: AbortSignal.timeout(TEMPO_ZERNIO_MS) };

  const perfis = await buscar(`${ZERNIO_API}/profiles`, cabecalho);
  if (!perfis.ok) return await recusa(perfis, "listar os profiles");
  const corpoPerfis = await perfis.json().catch(() => ({})) as { profiles?: { _id?: string; id?: string }[] };
  const lista = Array.isArray(corpoPerfis?.profiles) ? corpoPerfis.profiles : [];
  const pertence = lista.some((p) => String(p._id ?? p.id ?? "").toLowerCase() === profile_id.toLowerCase());
  if (!pertence) {
    return { ok: false, erro: "Esse Profile ID não pertence à equipe dessa API Key. Confira em Dashboard › Profiles.", status: 400 };
  }

  const url = new URL(`${ZERNIO_API}/accounts`);
  url.searchParams.set("profileId", profile_id);
  const resp = await buscar(url.toString(), cabecalho);
  if (!resp.ok) return await recusa(resp, "listar as contas");
  const corpo = await resp.json().catch(() => ({}));
  const contas = Array.isArray(corpo?.accounts) ? corpo.accounts.length : 0;
  return { ok: true, contas };
}

interface WebhookZernio {
  _id?: string;
  id?: string;
  url?: string;
  profileIds?: string[];
}

/** A listagem vem como `{ webhooks: [...] }` ou como array direto, conforme a versão. */
export function extrairLista(corpo: unknown): WebhookZernio[] {
  if (Array.isArray(corpo)) return corpo as WebhookZernio[];
  const obj = corpo as { webhooks?: unknown; data?: unknown } | null;
  if (Array.isArray(obj?.webhooks)) return obj!.webhooks as WebhookZernio[];
  if (Array.isArray(obj?.data)) return obj!.data as WebhookZernio[];
  return [];
}

/**
 * Cadastra (ou atualiza) no Zernio o webhook que aponta para o CRM — um por
 * PROFILE (`profileIds`), não por equipe: duas organizações do CRM podem usar
 * a mesma chave do Zernio (agência com um profile por cliente), e um webhook
 * só por URL faria a segunda sobrescrever o secret da primeira. Procura o
 * webhook da nossa URL que já cubra o profile e atualiza; se não houver, cria.
 * O secret é o que o Zernio usa para assinar cada entrega (X-Zernio-Signature,
 * HMAC-SHA256). Atualização usa `webhookId` (`_id` é alias depreciado).
 */
export async function registrarWebhook(
  buscar: Buscar,
  entrada: { api_key: string; url: string; secret: string; profile_id: string },
): Promise<ResultadoZernio<{ atualizado: boolean }>> {
  const headers = { "Content-Type": "application/json", Authorization: `Bearer ${entrada.api_key}` };

  const listResp = await buscar(`${ZERNIO_API}/webhooks/settings`, { headers, signal: AbortSignal.timeout(TEMPO_ZERNIO_MS) });
  if (!listResp.ok) return await recusa(listResp, "listar os webhooks");
  const nossos = extrairLista(await listResp.json().catch(() => null)).filter((w) => w.url === entrada.url);
  const existente = nossos.find((w) => (w.profileIds ?? []).includes(entrada.profile_id)) ??
    // Webhook antigo do CRM, sem profile: passa a ser o deste profile.
    nossos.find((w) => !w.profileIds || w.profileIds.length === 0);
  const idExistente = existente?._id ?? existente?.id;

  const corpo = {
    name: `FlowCRM ${entrada.profile_id}`,
    url: entrada.url,
    secret: entrada.secret,
    events: EVENTOS_ZERNIO,
    profileIds: [entrada.profile_id],
    isActive: true,
    ...(idExistente ? { webhookId: idExistente } : {}),
  };
  const saveResp = await buscar(`${ZERNIO_API}/webhooks/settings`, {
    method: idExistente ? "PUT" : "POST",
    headers,
    body: JSON.stringify(corpo),
    signal: AbortSignal.timeout(TEMPO_ZERNIO_MS),
  });
  if (!saveResp.ok) {
    const r = await recusa(saveResp, "cadastrar o webhook");
    console.error(`[zernio] webhooks/settings ${saveResp.status}`);
    return r;
  }
  return { ok: true, atualizado: !!idExistente };
}

/** Secret novo para assinar as entregas do webhook (64 hex). */
export function novoSecret(): string {
  return crypto.randomUUID().replaceAll("-", "") + crypto.randomUUID().replaceAll("-", "");
}
