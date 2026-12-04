/**
 * A confirmação do e-mail no Entrar e no Criar conta, sem Supabase: o que diz que o e-mail ainda
 * não foi confirmado e quanto falta para poder pedir outro link. O vitest testa tudo aqui.
 */

/** Segundos entre dois envios do link para o mesmo e-mail (o Auth recusa antes disso). */
export const ESPERA_REENVIO_S = 60;

function lerCampo(erro: unknown, campo: "message" | "code"): string {
  if (typeof erro === "string") return campo === "message" ? erro : "";
  if (typeof erro === "object" && erro !== null) {
    const valor = (erro as Record<string, unknown>)[campo];
    return typeof valor === "string" ? valor : "";
  }
  return "";
}

/**
 * O login foi recusado só porque o e-mail ainda não foi confirmado. O Auth manda o código
 * `email_not_confirmed`; a versão antiga manda só a mensagem "Email not confirmed".
 */
export function ehEmailNaoConfirmado(erro: unknown): boolean {
  if (lerCampo(erro, "code") === "email_not_confirmed") return true;
  return lerCampo(erro, "message").toLowerCase().includes("email not confirmed");
}

/**
 * Quanto falta para pedir outro link, quando o Auth recusa o reenvio por pressa
 * ("For security purposes, you can only request this after 37 seconds."). Sem número na
 * mensagem, null.
 */
export function segundosParaReenviar(erro: unknown): number | null {
  const casou = /after\s+(\d+)\s+seconds?/i.exec(lerCampo(erro, "message"));
  if (!casou) return null;
  const segundos = Number(casou[1]);
  return Number.isFinite(segundos) && segundos > 0 ? segundos : null;
}
