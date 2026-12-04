import { useEffect, useId } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useOrgId } from "@/hooks/useOrgId";
import { todasAsLinhas } from "@/lib/paginas";
import type { Database } from "@/integrations/supabase/types";

export type DealStatus = Database["public"]["Enums"]["deal_status"];
type DealRow = Database["public"]["Tables"]["deals"]["Row"];
export type DealInsert = Database["public"]["Tables"]["deals"]["Insert"];
export type PipelineStage = Database["public"]["Tables"]["pipeline_stages"]["Row"];
export type LossReason = Database["public"]["Tables"]["loss_reasons"]["Row"];

/** Qualificação BANT. Guardada em `deals.qualification` (JSONB). */
export interface Qualification {
  budget: string | null;
  authority: string | null;
  need: string | null;
  timeline: string | null;
}

export const EMPTY_QUALIFICATION: Qualification = {
  budget: null,
  authority: null,
  need: null,
  timeline: null,
};

/** Deal no recorte do Kanban e da lista: já traz etapa, contato e empresa embutidos. */
export interface Deal extends DealRow {
  /** A etapa diz em que funil o negócio está (`pipeline_id`); sem etapa, não está em funil nenhum. */
  stage: { id: string; name: string; color: string; order: number; pipeline_id: string } | null;
  contact: {
    id: string;
    first_name: string;
    last_name: string | null;
    email: string | null;
    phone: string | null;
    whatsapp_phone: string | null;
  } | null;
  company: { id: string; name: string } | null;
}

// Email/telefones do contato entram no recorte para a validação de campos
// obrigatórios por etapa (Parte 5) rodar sem uma segunda query. O Kanban (cada coluna)
// lê com o mesmo recorte: `src/components/deals/funil/useFunil.ts`.
export const SELECT_DO_NEGOCIO = `
  *,
  stage:pipeline_stages(id, name, color, order, pipeline_id),
  contact:contacts(id, first_name, last_name, email, phone, whatsapp_phone),
  company:companies(id, name)
` as const;

/**
 * As chaves do cache dos negócios. Tudo fica debaixo de `["deals", orgId]`: quem
 * invalida esse prefixo (criar, salvar, apagar, a previsão da IA, renomear contato)
 * atualiza a Lista e o quadro. A Lista é a chave exata; o quadro guarda cada coluna
 * (por etapa e responsável) e os totais (`src/components/deals/funil/useFunil.ts`).
 */
export const chavesDosNegocios = {
  lista: (orgId: string | null) => ["deals", orgId] as const,
  /** Todas as colunas, de todos os funis e filtros. */
  colunas: (orgId: string | null) => ["deals", orgId, "coluna"] as const,
  /** As colunas de uma etapa, com qualquer filtro de responsável. */
  colunasDaEtapa: (orgId: string | null, etapaId: string) => ["deals", orgId, "coluna", etapaId] as const,
  coluna: (orgId: string | null, etapaId: string, responsavel: string | null) =>
    ["deals", orgId, "coluna", etapaId, responsavel ?? "todos"] as const,
  /** Os totais de todos os funis e filtros. */
  totais: (orgId: string | null) => ["deals", orgId, "totais"] as const,
  totaisDoFunil: (orgId: string | null, etapaIds: readonly string[], responsavel: string | null) =>
    ["deals", orgId, "totais", etapaIds.join(","), responsavel ?? "todos"] as const,
};

/** Nome de exibição do contato ligado ao deal. */
export function contactName(contact: Deal["contact"]): string | null {
  if (!contact) return null;
  return [contact.first_name, contact.last_name].filter(Boolean).join(" ").trim() || null;
}

/**
 * Etapas do pipeline padrão da organização, em ordem. O Kanban desenha uma
 * coluna por etapa; sem etapas o board nasce vazio (a org já chega com o
 * pipeline default via trigger `seed_default_pipeline`).
 */
/**
 * Atualiza a configuração de uma etapa (Configurações > Funil): mensagem
 * automática de entrada (template + delay), campos obrigatórios para entrar
 * na etapa e o gatilho de resposta no WhatsApp (mover o deal para cá quando o
 * lead responde — o trigger move_deal_on_reply no banco é quem executa).
 */
export function useUpdateStageConfig() {
  const orgId = useOrgId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      id: string;
      auto_message_template?: string | null;
      auto_message_delay_hours?: number;
      required_fields?: Database["public"]["Tables"]["pipeline_stages"]["Update"]["required_fields"];
      move_on_reply?: boolean;
      move_on_reply_from_stage_id?: string | null;
    }) => {
      const { id, ...patch } = input;
      const { error } = await supabase.from("pipeline_stages").update(patch).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["pipeline-stages", orgId] }),
  });
}

/**
 * Etapas de um funil, em ordem. Sem `funilId`, as do funil padrão (é o que as
 * telas de configuração de entrada automática usam). A chave de cache começa
 * por ["pipeline-stages", orgId], então invalidar esse prefixo recarrega todos
 * os funis.
 */
export function useStages(funilId?: string | null) {
  const orgId = useOrgId();
  return useQuery({
    queryKey: ["pipeline-stages", orgId, funilId ?? "padrao"],
    enabled: !!orgId,
    queryFn: async (): Promise<PipelineStage[]> => {
      let pipelineId = funilId ?? null;
      if (!pipelineId) {
        // Pega o pipeline default; se não houver flag, o primeiro criado.
        const { data: pipelines, error: pErr } = await supabase
          .from("pipelines")
          .select("id, is_default, created_at")
          .eq("org_id", orgId!)
          .order("is_default", { ascending: false })
          .order("created_at", { ascending: true })
          .limit(1);
        if (pErr) throw pErr;
        pipelineId = pipelines?.[0]?.id ?? null;
      }
      if (!pipelineId) return [];

      const { data, error } = await supabase
        .from("pipeline_stages")
        .select("*")
        .eq("pipeline_id", pipelineId)
        .order("order", { ascending: true });
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useLossReasons() {
  const orgId = useOrgId();
  return useQuery({
    queryKey: ["loss-reasons", orgId],
    enabled: !!orgId,
    queryFn: async (): Promise<LossReason[]> => {
      const { data, error } = await supabase
        .from("loss_reasons")
        .select("*")
        .eq("org_id", orgId!)
        .order("order", { ascending: true });
      if (error) throw error;
      return data ?? [];
    },
  });
}

/**
 * Todos os deals da org, com etapa/contato/empresa embutidos e realtime: a Lista de
 * Negócios e o seletor de negócio das tarefas. O Kanban lê por coluna (`funil/useFunil.ts`).
 *
 * Lidos em páginas de 1.000 (`todasAsLinhas`): o PostgREST corta cada chamada em 1.000,
 * e sem as páginas os mais antigos sumiam da Lista sem aviso.
 *
 * Realtime: quando outro usuário muda um negócio, a Lista de todos atualiza. `deals` já
 * tem REPLICA IDENTITY FULL e está na publication `supabase_realtime`. Com `ativo: false`
 * (o Kanban na tela), nem lê nem assina: o quadro tem o próprio canal, por coluna.
 */
/**
 * Quantos canais da Lista estão ligados em cada org: a Lista de Negócios e cada janela de
 * tarefa aberta. Só quando o último sai a Lista fica sem notícias e é marcada.
 */
const canaisDaLista = new Map<string, number>();

export function useDeals({ ativo = true }: { ativo?: boolean } = {}) {
  const orgId = useOrgId();
  const queryClient = useQueryClient();
  const instanceId = useId();

  useEffect(() => {
    if (!orgId || !ativo) return;
    const channel = supabase
      .channel(`deals:${orgId}:${instanceId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "deals", filter: `org_id=eq.${orgId}` },
        // Só a Lista: o quadro tem o próprio canal e lê de novo só as colunas tocadas.
        () => queryClient.invalidateQueries({ queryKey: chavesDosNegocios.lista(orgId), exact: true }),
      )
      .subscribe();
    canaisDaLista.set(orgId, (canaisDaLista.get(orgId) ?? 0) + 1);
    return () => {
      supabase.removeChannel(channel);
      const restam = (canaisDaLista.get(orgId) ?? 1) - 1;
      if (restam > 0) {
        canaisDaLista.set(orgId, restam);
        return;
      }
      canaisDaLista.delete(orgId);
      // Sem nenhum canal, a Lista não fica sabendo das mudanças: marcada, ela é lida de
      // novo quando volta (a vista troca, a janela de tarefa abre de novo, a tela volta).
      void queryClient.invalidateQueries({ queryKey: chavesDosNegocios.lista(orgId), exact: true, refetchType: "none" });
    };
  }, [orgId, queryClient, instanceId, ativo]);

  return useQuery({
    queryKey: chavesDosNegocios.lista(orgId),
    enabled: !!orgId && ativo,
    // Lê de novo ao montar só se ficou marcada (o app não deixa nada velho sozinho): o
    // quadro marca a Lista a cada mudança, e ela pode abrir do zero depois.
    refetchOnMount: true,
    queryFn: async ({ signal }): Promise<Deal[]> => {
      // Ordem estável (o mais novo primeiro, e o id no empate): sem ela, uma página
      // repetiria ou pularia negócios. O sinal para as páginas que faltam quando a
      // leitura é cancelada (a pessoa saiu da tela).
      const linhas = await todasAsLinhas((de, ate) =>
        supabase
          .from("deals")
          .select(SELECT_DO_NEGOCIO)
          .eq("org_id", orgId!)
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .range(de, ate)
          .abortSignal(signal),
      );
      return linhas as unknown as Deal[];
    },
  });
}

export function useDeal(id: string | null) {
  const orgId = useOrgId();
  const queryClient = useQueryClient();
  const instanceId = useId();

  // O detalhe também é realtime: mover a etapa em outra aba, ou o cálculo do
  // valor pelos produtos, reflete sem recarregar a página.
  useEffect(() => {
    if (!id) return;
    const channel = supabase
      .channel(`deal:${id}:${instanceId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "deals", filter: `id=eq.${id}` },
        () => queryClient.invalidateQueries({ queryKey: ["deal", id] }),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [id, queryClient, instanceId]);

  return useQuery({
    queryKey: ["deal", id],
    enabled: !!id && !!orgId,
    queryFn: async (): Promise<Deal | null> => {
      const { data, error } = await supabase
        .from("deals")
        .select(SELECT_DO_NEGOCIO)
        .eq("id", id!)
        .maybeSingle();
      if (error) throw error;
      return (data ?? null) as unknown as Deal | null;
    },
  });
}

export function useCreateDeal() {
  const orgId = useOrgId();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: Omit<DealInsert, "org_id">) => {
      if (!orgId) throw new Error("Organização não carregada. Recarregue a página.");
      const { data, error } = await supabase
        .from("deals")
        .insert({ ...input, org_id: orgId })
        .select("id")
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["deals", orgId] }),
  });
}

export function useUpdateDeal() {
  const orgId = useOrgId();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, ...patch }: { id: string } & Partial<DealInsert>) => {
      const { error } = await supabase
        .from("deals")
        .update({ ...patch, updated_at: new Date().toISOString() })
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: (_data, { id }) => {
      queryClient.invalidateQueries({ queryKey: ["deals", orgId] });
      queryClient.invalidateQueries({ queryKey: ["deal", id] });
    },
  });
}

/** Quanto o movimento espera o servidor antes de desistir (a fila não trava). */
export const ESPERA_DO_MOVIMENTO = 15_000;

/**
 * Move um negócio para outra etapa: arrastar no Kanban, a régua do negócio completo e
 * o "Seu dia" da assistente. A probabilidade acompanha a `win_probability` da etapa de
 * destino: avançar de etapa move a previsão.
 *
 * A Lista, se já foi lida, muda na hora, e um erro do servidor desfaz. O quadro cuida
 * do próprio cartão (o fixado, em `DealsKanban`) e dos números do topo.
 *
 * No fim, lê de novo só o que mudou: a Lista, o detalhe, as colunas da etapa de onde
 * saiu (`deEtapa`) e da de destino, e os totais. Sem `deEtapa`, todas as colunas (fora
 * do quadro nenhuma está na tela: ficam marcadas, e o quadro lê de novo ao abrir).
 */
export function useMoveDealStage() {
  const orgId = useOrgId();
  const queryClient = useQueryClient();

  return useMutation({
    // Em fila: dois movimentos seguidos vão um depois do outro, e o banco não aplica o
    // primeiro por último (o negócio ficaria na etapa errada).
    scope: { id: "mover-negocio" },
    mutationFn: async ({
      id,
      stageId,
      probability,
    }: {
      id: string;
      stageId: string;
      probability?: number;
      /** A etapa de onde o negócio sai, quando quem move sabe (o quadro sabe). */
      deEtapa?: string | null;
    }) => {
      const patch: Partial<DealInsert> = { stage_id: stageId, updated_at: new Date().toISOString() };
      if (probability !== undefined) patch.probability = probability;
      // Sem resposta em 15 s, desiste: os movimentos vão em fila, e um pendurado travaria
      // todos os seguintes sem aviso.
      const controle = new AbortController();
      const relogio = setTimeout(() => controle.abort(), ESPERA_DO_MOVIMENTO);
      try {
        const { error } = await supabase.from("deals").update(patch).eq("id", id).abortSignal(controle.signal);
        if (controle.signal.aborted) throw new Error("o servidor demorou para responder");
        if (error) throw error;
      } finally {
        clearTimeout(relogio);
      }
    },
    onMutate: async ({ id, stageId, probability }) => {
      // Só a Lista: cancelar o prefixo pararia a leitura de uma coluna no meio (a
      // página seguinte de quem está rolando) e ela voltaria ao que era.
      await queryClient.cancelQueries({ queryKey: chavesDosNegocios.lista(orgId), exact: true });
      const previous = queryClient.getQueryData<Deal[]>(chavesDosNegocios.lista(orgId));
      // Só mexe na lista se ela foi lida: com o Kanban na tela ela não é, e uma lista
      // vazia criada aqui faria a Lista abrir sem nenhum negócio.
      if (previous) {
        queryClient.setQueryData<Deal[]>(chavesDosNegocios.lista(orgId), (old) =>
          (old ?? []).map((deal) =>
            deal.id === id
              ? {
                  ...deal,
                  stage_id: stageId,
                  probability: probability ?? deal.probability,
                }
              : deal,
          ),
        );
      }
      return { previous };
    },
    onError: (_err, _vars, context) => {
      if (context?.previous) {
        queryClient.setQueryData(chavesDosNegocios.lista(orgId), context.previous);
      }
    },
    onSettled: (_data, _err, { id, stageId, deEtapa }) => {
      void queryClient.invalidateQueries({ queryKey: chavesDosNegocios.lista(orgId), exact: true });
      // O detalhe lê de ["deal", id]; sem isso a etapa só atualizaria pelo realtime.
      void queryClient.invalidateQueries({ queryKey: ["deal", id] });
      if (deEtapa) {
        for (const etapaId of new Set([deEtapa, stageId])) {
          void queryClient.invalidateQueries({ queryKey: chavesDosNegocios.colunasDaEtapa(orgId, etapaId) });
        }
      } else {
        void queryClient.invalidateQueries({ queryKey: chavesDosNegocios.colunas(orgId) });
      }
      void queryClient.invalidateQueries({ queryKey: chavesDosNegocios.totais(orgId) });
    },
  });
}

export function useDeleteDeal() {
  const orgId = useOrgId();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("deals").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["deals", orgId] }),
  });
}
