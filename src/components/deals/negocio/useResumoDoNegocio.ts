import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useActivities } from "@/hooks/useActivities";
import { useContact, type Contact } from "@/hooks/useContacts";
import { useConversasDoContato } from "@/hooks/useConversations";
import { useStages, type Deal, type PipelineStage } from "@/hooks/useDeals";
import type { EstadoDasEtapas } from "./ReguaDeEtapas";
import { useOrgId } from "@/hooks/useOrgId";
import { useOrganization } from "@/hooks/useSetup";
import { lerHistorySettings, registroDeEtapaCompleto } from "@/lib/historico";
import { diaDeBrasilia } from "@/lib/painel";
import { montarResumo, type ResumoDoNegocio } from "./resumo";

/**
 * Quando o negócio entrou na etapa: a linha "Movido para ..." mais nova do histórico (o
 * trigger tg_log_deal_change grava assim os movimentos da equipe, da IA e da automação;
 * ganho, perdido e reaberto não contam). A chave leva a etapa e o `updated_at`: o negócio
 * que muda de etapa, aqui ou pelo realtime, já pede a linha nova.
 */
function useEntradaNaEtapa(deal: Deal) {
  const orgId = useOrgId();
  return useQuery({
    queryKey: ["activities", orgId, "entrada-na-etapa", deal.id, deal.stage_id, deal.updated_at],
    enabled: !!orgId && !!deal.stage_id,
    queryFn: async (): Promise<string | null> => {
      const { data, error } = await supabase
        .from("activities")
        .select("created_at")
        .eq("org_id", orgId!)
        .eq("deal_id", deal.id)
        .eq("type", "stage_change")
        .ilike("title", "Movido para%")
        .order("created_at", { ascending: false })
        .limit(1);
      if (error) throw error;
      return data?.[0]?.created_at ?? null;
    },
  });
}

/**
 * O último e-mail do negócio ou do contato. A chave começa por ["email-threads", orgId]:
 * enviar e sincronizar e-mail já invalidam esse prefixo. Se a leitura falhar, o último
 * contato segue com o resto (não trava a tela).
 */
function useUltimoEmail(dealId: string, contactId: string | null) {
  const orgId = useOrgId();
  return useQuery({
    queryKey: ["email-threads", orgId, "ultimo-do-negocio", dealId, contactId],
    enabled: !!orgId,
    queryFn: async (): Promise<string | null> => {
      const { data, error } = await supabase
        .from("emails")
        .select("sent_at")
        .eq("org_id", orgId!)
        .or(contactId ? `deal_id.eq.${dealId},contact_id.eq.${contactId}` : `deal_id.eq.${dealId}`)
        .not("sent_at", "is", null)
        .order("sent_at", { ascending: false })
        .limit(1);
      return error ? null : data?.[0]?.sent_at ?? null;
    },
  });
}

/**
 * A última ligação concluída da Voz com o contato ou sobre o negócio. A chave começa por
 * ["calls", orgId]: o realtime e as ações da Voz já invalidam esse prefixo.
 */
function useUltimaLigacao(dealId: string, contactId: string | null) {
  const orgId = useOrgId();
  return useQuery({
    queryKey: ["calls", orgId, "ultima-do-negocio", dealId, contactId],
    enabled: !!orgId,
    queryFn: async (): Promise<string | null> => {
      const { data, error } = await supabase
        .from("calls")
        .select("started_at")
        .eq("org_id", orgId!)
        .or(contactId ? `contact_id.eq.${contactId},deal_id.eq.${dealId}` : `deal_id.eq.${dealId}`)
        .eq("status", "completed")
        .not("started_at", "is", null)
        .order("started_at", { ascending: false })
        .limit(1);
      return error ? null : data?.[0]?.started_at ?? null;
    },
  });
}

export interface ResumoCarregado {
  resumo: ResumoDoNegocio;
  /** O contato completo (origem, nota, cargo); null sem contato ou enquanto carrega. */
  contato: Contact | null;
  /** As etapas do funil do negócio, em ordem. */
  etapas: PipelineStage[];
  /** Carregando, sem as etapas a régua diria "Sem etapa"; falhou, ela diz que não deu. */
  estadoDasEtapas: EstadoDasEtapas;
  /** Todas as leituras chegaram: antes disso, números e sugestões ficam em espera. */
  pronto: boolean;
  /**
   * As atividades ou as conversas não vieram: os números e as sugestões que dependem
   * delas diriam "Nunca" e "Nada pendente" sem ser verdade, e por isso não aparecem.
   */
  falhou: boolean;
  /** Só as conversas do contato ainda chegando (a aba Conversa espera só por elas). */
  carregandoConversas: boolean;
  /** As conversas não vieram: a aba Conversa diz isso, e não "Nenhuma conversa". */
  erroDasConversas: boolean;
}

/**
 * Junta o que o negócio completo mostra além do próprio negócio: contato, conversas,
 * atividades, a entrada na etapa, o último e-mail, a última ligação e o registro do
 * histórico. As chaves seguem as das outras telas (o cache e as invalidações servem a
 * todas). A conta mora em `montarResumo`.
 */
export function useResumoDoNegocio(deal: Deal): ResumoCarregado {
  const contatoId = deal.contact_id ?? null;
  const contato = useContact(contatoId);
  const conversas = useConversasDoContato(contatoId);
  const atividades = useActivities({ dealId: deal.id });
  const entrada = useEntradaNaEtapa(deal);
  const email = useUltimoEmail(deal.id, contatoId);
  const ligacao = useUltimaLigacao(deal.id, contatoId);
  const organizacao = useOrganization();
  const { data: etapas, isLoading: etapasCarregando, isError: etapasFalharam } = useStages(deal.stage?.pipeline_id);
  // Com as etapas em mãos, uma releitura que falha não apaga a régua.
  const estadoDasEtapas: EstadoDasEtapas = etapas ? "pronto" : etapasFalharam ? "falhou" : etapasCarregando ? "carregando" : "pronto";

  const hoje = diaDeBrasilia(new Date());
  // Sem a organização (a leitura falhou), não se sabe se o registro está ligado: o
  // `lerHistorySettings(undefined)` ligaria tudo e os dias na etapa sairiam sem base.
  const registroCompleto =
    !!organizacao.data &&
    registroDeEtapaCompleto(
      lerHistorySettings((organizacao.data as { history_settings?: unknown } | null | undefined)?.history_settings),
    );

  const resumo = useMemo(
    () =>
      montarResumo({
        deal,
        contato: contato.data ?? null,
        etapas: etapas ?? [],
        conversas: conversas.data ?? [],
        atividades: atividades.data ?? [],
        entradaNaEtapa: entrada.data ?? null,
        ultimoEmail: email.data ?? null,
        ultimaLigacao: ligacao.data ?? null,
        // Sem a linha da entrada (a leitura falhou), contar desde a criação seria inventar.
        registroCompleto: registroCompleto && !entrada.isError,
        hoje,
      }),
    [deal, contato.data, etapas, conversas.data, atividades.data, entrada.data, entrada.isError, email.data, ligacao.data, registroCompleto, hoje],
  );

  const pronto =
    ![contato, conversas, atividades, entrada, email, ligacao, organizacao].some((q) => q.isLoading) && !etapasCarregando;

  return {
    resumo,
    contato: contato.data ?? null,
    etapas: etapas ?? [],
    estadoDasEtapas,
    pronto,
    falhou: atividades.isError || conversas.isError,
    carregandoConversas: conversas.isLoading,
    erroDasConversas: conversas.isError,
  };
}
