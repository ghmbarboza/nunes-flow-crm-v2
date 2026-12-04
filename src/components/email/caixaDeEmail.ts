import type { Json } from "@/integrations/supabase/types";
import type { EmailThread } from "@/hooks/useEmails";
import { quandoComHora } from "@/lib/format";

/** Quem está do outro lado da conversa: o contato, ou o endereço de quem mandou o último. */
export function nomeDaConversa(conversa: EmailThread): string {
  if (conversa.contact) {
    const nome = [conversa.contact.first_name, conversa.contact.last_name].filter(Boolean).join(" ").trim();
    if (nome) return nome;
  }
  return conversa.latest.from_email?.trim() || "Sem remetente";
}

/** O que a sincronização trouxe, dito sem "(s)". */
export function avisoDaSincronizacao(novos: number): string {
  if (!novos || novos <= 0) return "Nada novo no Gmail.";
  if (novos === 1) return "1 e-mail novo.";
  return `${novos.toLocaleString("pt-BR")} e-mails novos.`;
}

/** Os destinatários gravados (`to_emails` é uma lista de endereços), numa linha. */
export function destinatarios(para: Json | null | undefined): string {
  if (Array.isArray(para)) {
    return para.filter((e): e is string => typeof e === "string" && e.trim() !== "").join(", ");
  }
  return typeof para === "string" ? para : "";
}

/** Quando a mensagem foi: hoje, só a hora; antes, o dia e a hora de Brasília, como nas Conversas. */
export function quandoFoi(instante: string | null | undefined): string {
  return quandoComHora(instante);
}
