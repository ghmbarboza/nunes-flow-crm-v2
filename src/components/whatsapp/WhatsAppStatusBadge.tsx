import { VIA_CONVERSATION_STATUS } from "@/lib/via-colors";
import type { ConversationStatus } from "@/hooks/useConversations";

/**
 * Badge de status da conversa (IA ativa / atendimento humano / encerrada).
 * Corta com reticências quando falta espaço (o topo da conversa no celular).
 */
export function WhatsAppStatusBadge({ status }: { status: ConversationStatus }) {
  const { bg, text, label } = VIA_CONVERSATION_STATUS[status];
  return (
    <span
      className="inline-block min-w-0 max-w-full truncate rounded-full px-2 py-0.5 text-xs font-medium"
      style={{ background: bg, color: text }}
      title={label}
    >
      {label}
    </span>
  );
}
