import type { Activity } from "@/hooks/useActivities";
import { diaDeBrasilia } from "@/lib/painel";

/** Como o prazo de uma atividade aparece na lista. */
export type SituacaoDoPrazo = "sem_prazo" | "atrasada" | "hoje" | "no_prazo";

// Data pura ou meia-noite UTC exata: os prazos antigos, que eram só um dia.
const SO_O_DIA = /^(\d{4}-\d{2}-\d{2})(T00:00:00(\.0+)?(Z|\+00(:?00)?))?$/;

/**
 * O dia do prazo ("2026-11-18"). Data pura e meia-noite UTC são lidas pelo texto:
 * pelo fuso, os prazos antigos voltariam para a véspera. Prazo com hora de verdade
 * (Cal.com, API, dados de exemplo) é o dia de Brasília: 23h do dia 18 não vira 19.
 */
export function diaDoPrazo(prazo: string | null | undefined): string | null {
  if (!prazo) return null;
  const m = SO_O_DIA.exec(prazo);
  if (m) return m[1];
  try {
    return diaDeBrasilia(prazo);
  } catch {
    return null;
  }
}

/** Atrasada: pendente e com o dia do prazo antes de hoje (o dia de Brasília). */
export function situacaoDoPrazo(atividade: Pick<Activity, "due_date" | "completed_at">, hoje: string): SituacaoDoPrazo {
  const dia = diaDoPrazo(atividade.due_date);
  if (!dia) return "sem_prazo";
  if (dia === hoje) return "hoje";
  if (dia < hoje && !atividade.completed_at) return "atrasada";
  return "no_prazo";
}

export function estaAtrasada(atividade: Pick<Activity, "due_date" | "completed_at">, hoje: string): boolean {
  return situacaoDoPrazo(atividade, hoje) === "atrasada";
}
