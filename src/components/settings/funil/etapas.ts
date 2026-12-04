import type { PipelineStage } from "@/hooks/useDeals";
import { parseRequiredFields } from "@/lib/required-fields";

/** O atraso da mensagem automática, em palavras: "na hora" ou "2 h depois". */
export function atrasoDaMensagem(horas: number | null | undefined): string {
  return horas ? `${horas} h depois` : "na hora";
}

/**
 * O que acontece quando um negócio entra na etapa, numa linha para a lista: a mensagem
 * automática, os campos exigidos e o gatilho por resposta. Sem nada, diz isso.
 */
export function resumoDaEtapa(
  etapa: Pick<PipelineStage, "auto_message_template" | "auto_message_delay_hours" | "required_fields" | "move_on_reply">,
): string {
  const partes: string[] = [];
  if (etapa.auto_message_template) partes.push(`Mensagem ${atrasoDaMensagem(etapa.auto_message_delay_hours)}`);
  const regras = parseRequiredFields(etapa.required_fields).length;
  if (regras > 0) partes.push(regras === 1 ? "1 campo obrigatório" : `${regras} campos obrigatórios`);
  if (etapa.move_on_reply) partes.push("Recebe o negócio quando o contato responde");
  return partes.length > 0 ? partes.join(" · ") : "Nada automático";
}
