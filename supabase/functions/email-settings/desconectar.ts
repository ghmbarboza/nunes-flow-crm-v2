// Desconectar o Gmail (achado INT-1): o token sai do banco e deixa de valer no Google.
//
// Antes, "Desconectar" só gravava is_active=false pelo navegador: o access e o
// refresh token ficavam no banco e continuavam valendo no Google.
//
// Módulo puro (o banco e a rede chegam por portas): o vitest testa em
// src/lib/gmailDesconectar.test.ts. As regras dos tokens ficam em
// _shared/gmailTokens.ts, que a gmail-oauth-callback também usa: o Lovable só
// empacota a pasta da function e o _shared.

import { type ConexaoGmailTokens, tokensQuePodemSairDoGoogle } from "../_shared/gmailTokens.ts";

export {
  CAMPOS_DESCONECTADO, type ConexaoGmailTokens, emailComparavel, revogarNoGoogle, tokensQuePodemSairDoGoogle, URL_REVOGAR_GOOGLE,
} from "../_shared/gmailTokens.ts";

export const MSG_CONTA_NAO_ENCONTRADA = "Conta de e-mail não encontrada.";
export const MSG_FALHA_DESCONECTAR = "Não deu para desconectar agora. Tente de novo em instantes.";

export interface PortasDesconectar {
  /** Todas as conexões desse usuário nessa empresa (a ativa e as antigas, de reconexões). null: o banco falhou na leitura. */
  linhasDoUsuario(userId: string, orgId: string): Promise<ConexaoGmailTokens[] | null>;
  /** Revoga o token no Google. Pode falhar: é melhor esforço. */
  revogar(token: string): Promise<void>;
  /** E-mails das conexões ativas de outras pessoas da mesma empresa. null: o banco falhou. */
  emailsDeOutros(userId: string, orgId: string): Promise<string[] | null>;
  /** Grava is_active=false e apaga os tokens de todas as linhas do usuário na empresa. Devolve false se o banco recusou. */
  apagarTokens(userId: string, orgId: string): Promise<boolean>;
}

export type ResultadoDesconectar =
  | { ok: true; revogado: boolean }
  | { ok: false; status: number; erro: string };

export async function desconectarGmail(
  portas: PortasDesconectar,
  pedido: { id: unknown; userId: string; orgId: string },
): Promise<ResultadoDesconectar> {
  if (typeof pedido.id !== "string" || !pedido.id) return { ok: false, status: 400, erro: MSG_CONTA_NAO_ENCONTRADA };
  const linhas = await portas.linhasDoUsuario(pedido.userId, pedido.orgId);
  // Falha do banco não é "conta não encontrada": a pessoa precisa saber que vale tentar de novo.
  if (linhas === null) return { ok: false, status: 500, erro: MSG_FALHA_DESCONECTAR };
  if (!linhas.some((l) => l.id === pedido.id)) return { ok: false, status: 404, erro: MSG_CONTA_NAO_ENCONTRADA };

  // Reconectar deixa linhas antigas com token que ainda vale no Google: todas saem.
  // O refresh token revoga a autorização inteira; sem ele, o access token.
  // A caixa que um colega também usa só sai do banco. Sem saber quais são (o
  // banco falhou), nenhuma é revogada: derrubar o colega é pior que deixar um
  // token que ninguém mais guarda.
  const emailsDeOutros = await portas.emailsDeOutros(pedido.userId, pedido.orgId);
  if (emailsDeOutros === null) console.error("[email-settings] não leu as contas dos colegas; nada revogado no Google");
  const tokens = emailsDeOutros === null ? [] : tokensQuePodemSairDoGoogle(linhas, emailsDeOutros);
  // Em paralelo: cada revogação tem prazo próprio e não segura as outras.
  const resultados = await Promise.allSettled(tokens.map((t) => portas.revogar(t)));
  const falhas = resultados.filter((r) => r.status === "rejected");
  for (const f of falhas) {
    // Melhor esforço: o token sai do banco mesmo se o Google não responder.
    const motivo = (f as PromiseRejectedResult).reason;
    console.error("[email-settings] revogar no Google falhou:", motivo instanceof Error ? motivo.message : motivo);
  }

  const gravou = await portas.apagarTokens(pedido.userId, pedido.orgId);
  if (!gravou) return { ok: false, status: 500, erro: MSG_FALHA_DESCONECTAR };
  return { ok: true, revogado: tokens.length > 0 && falhas.length === 0 };
}
