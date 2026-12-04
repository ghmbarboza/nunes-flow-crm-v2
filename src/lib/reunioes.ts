import type { AppointmentStatus } from "@/hooks/useAgenda";

/** O que dá para fazer com uma reunião na Agenda. */
export type AcaoDaReuniao = "confirmar" | "realizada" | "remarcar" | "nao_veio" | "cancelar";

export const ROTULO_DA_ACAO: Record<AcaoDaReuniao, string> = {
  confirmar: "Confirmar",
  realizada: "Realizada",
  remarcar: "Remarcar",
  nao_veio: "Não veio",
  cancelar: "Cancelar",
};

/** O estado que cada ação grava. Remarcar abre a janela da reunião e não muda o estado aqui. */
export const ESTADO_DA_ACAO: Record<Exclude<AcaoDaReuniao, "remarcar">, AppointmentStatus> = {
  confirmar: "confirmed",
  realizada: "completed",
  nao_veio: "no_show",
  cancelar: "cancelled",
};

/** A reunião já terminou (`ends_at` no passado). */
export function jaPassou(fim: string, agora: Date = new Date()): boolean {
  return new Date(fim).getTime() <= agora.getTime();
}

/**
 * A ação que fica à vista na linha (decisão de 19/11): confirmar a reunião agendada e,
 * depois de confirmada, marcar como realizada. Agendada que já passou não se confirma
 * mais: a próxima ação é dizer que aconteceu. Reunião encerrada não tem ação.
 */
export function acaoPrincipal(status: AppointmentStatus, passou: boolean): "confirmar" | "realizada" | null {
  if (status === "scheduled") return passou ? "realizada" : "confirmar";
  if (status === "confirmed") return "realizada";
  return null;
}

/**
 * O resto vai no "...", na ordem de uso, sem repetir a ação à vista. Depois do horário,
 * "Não veio" sobe; Cancelar fica por último, porque pede confirmação.
 */
export function outrasAcoes(status: AppointmentStatus, passou: boolean): AcaoDaReuniao[] {
  if (status === "scheduled") {
    return passou ? ["nao_veio", "remarcar", "cancelar"] : ["remarcar", "realizada", "nao_veio", "cancelar"];
  }
  if (status === "confirmed") return passou ? ["nao_veio", "remarcar", "cancelar"] : ["remarcar", "nao_veio", "cancelar"];
  return [];
}
