// Volta do Google (Gmail) e do Nylas (calendário) ao app (SEG-9). A volta do
// provedor só traz `code` e `state` no endereço; quem termina a conexão é a
// sessão de quem começou, pela ação `finalizar` da function. Aqui ficam as
// partes puras: ler o endereço, limpar os parâmetros e as frases.

export const MSG_ENTRE = "Entre no CRM e conecte de novo.";
export const MSG_CONECTANDO = "Conectando...";
export const MSG_GMAIL_CONECTADO = "Gmail conectado.";
export const MSG_CALENDARIO_CONECTADO = "Calendário conectado. As reuniões passam a aparecer nele.";
export const MSG_GMAIL_CANCELADO = "A conexão do Gmail não terminou. Conecte de novo quando quiser.";
export const MSG_FALHA_GMAIL = "Não deu para conectar o Gmail. Tente de novo.";
export const MSG_FALHA_CALENDARIO = "Não deu para conectar o calendário. Tente de novo.";

/** Os parâmetros que a volta põe no endereço e que saem depois de tratados. */
export const PARAMETROS_DA_VOLTA = ["gmail_code", "gmail_state", "calendar_code", "calendar_state", "email_error"] as const;

export type VoltaDoOauth =
  | { tipo: "gmail"; code: string; state: string }
  | { tipo: "calendario"; code: string; state: string }
  | { tipo: "gmail_cancelado" };

/** O que a volta trouxe no endereço; null quando não é uma volta. */
export function lerVoltaDoOauth(search: string): VoltaDoOauth | null {
  const p = new URLSearchParams(search);
  const gmailCode = p.get("gmail_code");
  const gmailState = p.get("gmail_state");
  if (gmailCode && gmailState) return { tipo: "gmail", code: gmailCode, state: gmailState };
  const calCode = p.get("calendar_code");
  const calState = p.get("calendar_state");
  if (calCode && calState) return { tipo: "calendario", code: calCode, state: calState };
  if (p.get("email_error")) return { tipo: "gmail_cancelado" };
  return null;
}

/** A busca sem os parâmetros da volta ("" ou "?resto"). O code não fica no histórico. */
export function semParametrosDaVolta(search: string): string {
  const p = new URLSearchParams(search);
  for (const nome of PARAMETROS_DA_VOLTA) p.delete(nome);
  const resto = p.toString();
  return resto ? `?${resto}` : "";
}

/** Frase do `calendar_error` que a volta do Nylas manda para Configurações > Agenda. */
export function fraseDoErroDoCalendario(codigo: string): string {
  if (codigo === "cancelado") return "A conexão do calendário não terminou. Conecte de novo quando quiser.";
  if (codigo === "estado_invalido") return "O link de conexão venceu. Conecte o calendário de novo.";
  return "Não foi possível conectar o calendário. Tente de novo.";
}
