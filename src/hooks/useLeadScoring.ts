import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useOrgId } from "@/hooks/useOrgId";
import type { Database } from "@/integrations/supabase/types";

export type ScoringRule = Database["public"]["Tables"]["lead_scoring_rules"]["Row"];
export type ScoreHistory = Database["public"]["Tables"]["lead_score_history"]["Row"];

/**
 * Os eventos que dão ponto hoje: as functions chamam `apply_lead_score` só com estes.
 * Um teste lê as functions e falha se a lista deixar de bater com elas.
 */
export type EventoQuePontua = "message_received" | "conversation_started" | "ai_qualified";

export interface DefinicaoDoEvento {
  value: EventoQuePontua;
  label: string;
  /** A regra pode valer para um canal só. A IA qualifica sem canal: a regra dela vale para todos. */
  temCanal: boolean;
}

export const EVENTOS_QUE_PONTUAM: readonly DefinicaoDoEvento[] = [
  { value: "message_received", label: "Mensagem recebida", temCanal: true },
  { value: "conversation_started", label: "Conversa nova", temCanal: true },
  { value: "ai_qualified", label: "A IA qualificou o contato", temCanal: false },
];

/**
 * Eventos que a tela antiga oferecia e que nada no código dispara. A regra gravada com um
 * deles aparece com "Ainda não pontua", para a empresa trocar o evento ou excluir a regra.
 */
export const EVENTOS_QUE_NAO_PONTUAM: Readonly<Record<string, string>> = {
  email_opened: "E-mail aberto",
  email_clicked: "Link de e-mail clicado",
  form_submitted: "Formulário enviado",
  whatsapp_replied: "Respondeu no WhatsApp",
  meeting_booked: "Reunião marcada",
  deal_created: "Negócio criado",
};

export function eventoPontua(tipo: string): tipo is EventoQuePontua {
  return EVENTOS_QUE_PONTUAM.some((e) => e.value === tipo);
}

/** O nome do evento na tela. Um tipo que nenhuma lista conhece vira "Outro evento". */
export function rotuloDoEvento(tipo: string): string {
  const pontua = EVENTOS_QUE_PONTUAM.find((e) => e.value === tipo);
  if (pontua) return pontua.label;
  // hasOwnProperty: "constructor" e companhia não podem virar rótulo.
  if (Object.prototype.hasOwnProperty.call(EVENTOS_QUE_NAO_PONTUAM, tipo)) return EVENTOS_QUE_NAO_PONTUAM[tipo];
  return "Outro evento";
}

/**
 * O canal que a regra grava: o escolhido, ou null (todos os canais). O evento sem canal
 * (a IA qualificou) grava sempre null: a function pontua sem canal, e uma regra presa a um
 * canal nunca valeria.
 */
export function canalDaRegra(evento: string, canal: string | null | undefined): string | null {
  const definicao = EVENTOS_QUE_PONTUAM.find((e) => e.value === evento);
  if (definicao && !definicao.temCanal) return null;
  return canal ?? null;
}

/**
 * A regra vale hoje: o evento pontua e o canal gravado é o que a function usa. Uma regra da
 * IA gravada com canal (só por SQL) não vale até alguém salvar de novo, que grava sem canal.
 */
export function regraPontua(regra: Pick<ScoringRule, "event_type" | "channel">): boolean {
  return eventoPontua(regra.event_type) && canalDaRegra(regra.event_type, regra.channel) === (regra.channel ?? null);
}

/** A regra que repete outra: no campo "Canal" da janela e na reserva do banco. */
export const REGRA_REPETIDA = "Já existe uma regra com esse evento e esse canal.";
/** A mesma frase para o evento sem canal: o erro vai no campo "Quando". */
export const REGRA_REPETIDA_SEM_CANAL = "Já existe uma regra com esse evento.";

/**
 * A regra nova (ou editada) repetiria outra: mesmo evento e mesmo canal, com "todos os
 * canais" igual a "todos os canais". A edição não conta a própria regra. A janela confere
 * antes de salvar: um índice único comum do banco não pega a repetição com o canal nulo,
 * e o erro 23505 fica só de reserva.
 */
export function regraRepetida(
  regras: readonly Pick<ScoringRule, "id" | "event_type" | "channel">[],
  nova: { id?: string; event_type: string; channel: string | null | undefined },
): boolean {
  const canal = canalDaRegra(nova.event_type, nova.channel);
  // A gravada passa pela mesma regra: uma regra da IA com canal (só por SQL) vale como sem canal.
  return regras.some((r) => r.id !== nova.id && r.event_type === nova.event_type && canalDaRegra(r.event_type, r.channel) === canal);
}

/** O evento grava sempre sem canal (a IA qualificou). */
function eventoSemCanal(evento: string): boolean {
  return EVENTOS_QUE_PONTUAM.some((e) => e.value === evento && !e.temCanal);
}

export function useScoringRules() {
  const orgId = useOrgId();
  return useQuery({
    queryKey: ["scoring-rules", orgId],
    enabled: !!orgId,
    queryFn: async (): Promise<ScoringRule[]> => {
      const { data, error } = await supabase
        .from("lead_scoring_rules")
        .select("*")
        .eq("org_id", orgId!)
        .order("created_at");
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useSaveScoringRule() {
  const orgId = useOrgId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      id?: string;
      label: string;
      event_type: string;
      points: number;
      /**
       * undefined não mexe no canal (ligar e desligar a regra); null é todos os canais. O
       * evento sem canal grava null sempre: uma regra da IA presa a um canal nunca valeria.
       */
      channel?: string | null;
      is_active?: boolean;
    }) => {
      if (!orgId) throw new Error("Organização não carregada.");
      const semCanal = eventoSemCanal(input.event_type);
      const canal = semCanal ? null : input.channel === undefined ? undefined : input.channel;
      const { error } = input.id
        ? await supabase
          .from("lead_scoring_rules")
          .update({
            label: input.label,
            event_type: input.event_type,
            points: input.points,
            ...(canal !== undefined ? { channel: canal } : {}),
            ...(input.is_active !== undefined ? { is_active: input.is_active } : {}),
          })
          .eq("id", input.id)
        : await supabase.from("lead_scoring_rules").insert({
          org_id: orgId,
          label: input.label,
          event_type: input.event_type,
          points: input.points,
          channel: canal ?? null,
        });
      if (error) {
        if (error.code === "23505") throw new Error(semCanal ? REGRA_REPETIDA_SEM_CANAL : REGRA_REPETIDA);
        throw error;
      }
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["scoring-rules", orgId] }),
  });
}

/**
 * Liga ou desliga a regra. Grava só o `is_active`: o resto fica como está no banco (outra aba
 * pode ter editado), e o canal da regra antiga não muda só porque alguém a desligou.
 */
export function useToggleScoringRule() {
  const orgId = useOrgId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ativa }: { id: string; ativa: boolean }) => {
      const { error } = await supabase.from("lead_scoring_rules").update({ is_active: ativa }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["scoring-rules", orgId] }),
  });
}

export function useDeleteScoringRule() {
  const orgId = useOrgId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("lead_scoring_rules").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["scoring-rules", orgId] }),
  });
}

/** De onde vieram os pontos de um contato: os mais recentes primeiro, até `limite`. */
export function useScoreHistory(contactId: string | null, limite = 50) {
  return useQuery({
    queryKey: ["score-history", contactId, limite],
    enabled: !!contactId,
    queryFn: async (): Promise<ScoreHistory[]> => {
      const { data, error } = await supabase
        .from("lead_score_history")
        .select("*")
        .eq("contact_id", contactId!)
        .order("created_at", { ascending: false })
        .limit(limite);
      if (error) throw error;
      return data ?? [];
    },
  });
}
