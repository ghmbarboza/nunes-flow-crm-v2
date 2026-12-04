/**
 * O contrato entre a aba do login do Zernio e a tela que a abriu.
 *
 * O "Conectar" abre o login do Zernio em outra aba e aponta a volta
 * (`redirect_url`) para /conexao/zernio. Essa página lê o que o Zernio pôs na
 * query string (docs.zernio.com/connecting-accounts: sucesso traz
 * `connected=<plataforma>&profileId&accountId&username`; recusa traz
 * `error=<código>&platform=<plataforma>&error_message&is_user_fixable`),
 * avisa a tela de origem por um BroadcastChannel (a aba não guarda `opener`)
 * e se fecha. A tela de origem atualiza as contas sem a pessoa clicar em nada.
 */
export const CANAL_CONEXAO_ZERNIO = "via:zernio-conexao";

export interface ResultadoConexaoZernio {
  ok: boolean;
  /** Plataforma, como o Zernio nomeia (whatsapp, instagram, facebook, twitter…). */
  platform: string;
  username?: string;
  accountId?: string;
  /** Código do Zernio na recusa (ex.: oauth_denied). */
  erro?: string;
  /** Explicação legível, quando o Zernio manda. */
  mensagem?: string;
  /** true quando tentar de novo resolve. */
  corrigivel?: boolean;
}

/** Lê o retorno do Zernio na query string; null quando a página foi aberta sem ele. */
export function lerRetornoZernio(params: URLSearchParams): ResultadoConexaoZernio | null {
  const erro = (params.get("error") ?? "").trim();
  if (erro) {
    return {
      ok: false,
      platform: (params.get("platform") ?? "").trim(),
      erro,
      mensagem: (params.get("error_message") ?? "").trim() || undefined,
      corrigivel: params.get("is_user_fixable") === "true",
    };
  }
  const connected = (params.get("connected") ?? "").trim();
  if (!connected) return null;
  return {
    ok: true,
    platform: connected,
    username: (params.get("username") ?? "").trim() || undefined,
    accountId: (params.get("accountId") ?? "").trim() || undefined,
  };
}

/** Nome do canal para a pessoa, a partir do nome que o Zernio usa. */
export const NOME_DA_PLATAFORMA: Record<string, string> = {
  whatsapp: "WhatsApp",
  instagram: "Instagram",
  facebook: "Facebook Messenger",
  twitter: "X (Twitter)",
  tiktok: "TikTok",
  reddit: "Reddit",
  telegram: "Telegram",
  bluesky: "Bluesky",
  slack: "Slack",
};

export function nomeDaPlataforma(platform: string): string {
  return NOME_DA_PLATAFORMA[platform] ?? (platform ? platform.charAt(0).toUpperCase() + platform.slice(1) : "o canal");
}

/** Avisa as outras abas do app (a tela que abriu o login) sobre o resultado. */
export function avisarConexaoZernio(resultado: ResultadoConexaoZernio): boolean {
  if (typeof BroadcastChannel === "undefined") return false;
  try {
    const canal = new BroadcastChannel(CANAL_CONEXAO_ZERNIO);
    canal.postMessage(resultado);
    canal.close();
    return true;
  } catch {
    return false;
  }
}

/** Escuta o aviso da aba do login; devolve a função que para de escutar. */
export function ouvirConexaoZernio(aoReceber: (resultado: ResultadoConexaoZernio) => void): () => void {
  if (typeof BroadcastChannel === "undefined") return () => {};
  let canal: BroadcastChannel;
  try {
    canal = new BroadcastChannel(CANAL_CONEXAO_ZERNIO);
  } catch {
    return () => {};
  }
  canal.onmessage = (ev: MessageEvent<ResultadoConexaoZernio>) => {
    const r = ev.data;
    if (r && typeof r === "object" && typeof r.ok === "boolean" && typeof r.platform === "string") aoReceber(r);
  };
  return () => canal.close();
}

/**
 * Plataformas do Zernio que entregam mensagens no inbox: as mesmas de
 * PLATAFORMAS_DE_INBOX em supabase/functions/_shared/canal.ts. Conta só de
 * publicação (LinkedIn, YouTube, Pinterest…) não vira canal de atendimento.
 */
export const PLATAFORMAS_DE_ATENDIMENTO: ReadonlySet<string> = new Set([
  "instagram", "facebook", "telegram", "whatsapp", "sms", "rcs", "twitter", "bluesky", "reddit", "slack", "tiktok", "imessage",
]);

/**
 * A conta do Zernio atende de verdade: é de uma plataforma de inbox, está
 * ativa e não pede reconexão. É a regra do "Conectado" no assistente e em
 * Configurações › Canais, e a que libera o "Continuar" do onboarding.
 */
export function contaZernioConectada(conta: { platform: string; isActive: boolean; needsReconnection: boolean }): boolean {
  return PLATAFORMAS_DE_ATENDIMENTO.has(conta.platform) && conta.isActive && !conta.needsReconnection;
}
