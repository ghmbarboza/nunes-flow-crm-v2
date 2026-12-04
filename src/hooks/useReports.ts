import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useOrgId } from "@/hooks/useOrgId";
import { supabase } from "@/integrations/supabase/client";
import { todasAsLinhas, type RespostaDePagina } from "@/lib/paginas";
import {
  diaDeBrasilia,
  fimDoDia,
  inicioDoDia,
  janelaDoPeriodo,
  montarPainel,
  type LinhaContato,
  type LinhaConversa,
  type LinhaGanho,
  type LinhaNegocio,
  type ReportData,
} from "@/lib/painel";

export type { ChannelConversion, ReportData } from "@/lib/painel";

// PostgREST devolve no máximo 1000 linhas por chamada: lê em páginas (src/lib/paginas.ts).
type Resposta<T> = RespostaDePagina<T>;

export interface ReportFilters {
  /** Início do período (ISO). Em todo o período, o começo dos tempos. */
  from: string;
  /** Fim do período (ISO). */
  to: string;
  /** Os dias do período escolhido; null = todo o período (sem período anterior). */
  dias: number | null;
  ownerId?: string | null;
  /** Canal das conversas. null = todos. */
  channel?: string | null;
}

/**
 * As métricas do painel (Dashboard) para o período.
 *
 * Lê negócios, negócios ganhos, contatos e conversas em páginas (o PostgREST
 * devolve no máximo 1.000 linhas por chamada) e entrega as contas de
 * `montarPainel` (src/lib/painel.ts). A leitura cobre a janela atual e a
 * anterior, para os cartões compararem os dois períodos.
 *
 * - `ownerId` filtra os negócios (criados e ganhos); `channel`, as conversas.
 * - Um único `agora = new Date()` por leitura, passado a `janelaDoPeriodo` (os
 *   limites da leitura) e a `montarPainel` (as contas): perto da meia-noite, os
 *   dois não podem cair em dias diferentes.
 * - Trocar um filtro mantém o quadro anterior na tela até o novo chegar
 *   (`isPlaceholderData`), em vez de voltar ao esqueleto.
 * - `from` e `to` não entram na leitura daqui (a janela sai de `dias`): ficam no
 *   filtro porque `useSlaReport` e `useNpsReport` usam o mesmo objeto.
 */
export function useReports(filters: ReportFilters) {
  const orgId = useOrgId();

  return useQuery({
    // O dia de hoje na chave: virou o dia com a tela aberta, a próxima leitura já é a da janela nova.
    queryKey: ["reports", orgId, filters.dias, filters.ownerId ?? null, filters.channel ?? null, diaDeBrasilia(new Date())],
    enabled: !!orgId,
    // Negócios, contatos e conversas mudam em outras telas sem invalidar esta
    // consulta: relê sempre que a tela abre (o app não relê sozinho).
    staleTime: 0,
    refetchOnMount: "always",
    placeholderData: keepPreviousData,
    queryFn: async (): Promise<ReportData> => {
      const org = orgId as string;
      const agora = new Date();
      const janela = janelaDoPeriodo(filters.dias, agora);
      // Lê a janela atual e a anterior; em todo o período, desde o começo dos tempos.
      const de = janela.anteriorDe ? inicioDoDia(janela.anteriorDe) : new Date(0).toISOString();
      const ate = fimDoDia(janela.ate);
      const { ownerId, channel } = filters;

      const [negocios, ganhos, contatos, conversas] = await Promise.all([
        todasAsLinhas<LinhaNegocio>((a, b) => {
          let q = supabase.from("deals")
            .select("id, value, probability, status, owner_id, contact_id, created_at, closed_at, stage:pipeline_stages(name, color, order)")
            .eq("org_id", org).gte("created_at", de).lte("created_at", ate);
          if (ownerId) q = q.eq("owner_id", ownerId);
          return q.order("id").range(a, b) as unknown as Resposta<LinhaNegocio>;
        }),
        todasAsLinhas<LinhaGanho>((a, b) => {
          let q = supabase.from("deals").select("id, value, closed_at")
            .eq("org_id", org).eq("status", "won").gte("closed_at", de).lte("closed_at", ate);
          if (ownerId) q = q.eq("owner_id", ownerId);
          return q.order("id").range(a, b) as unknown as Resposta<LinhaGanho>;
        }),
        todasAsLinhas<LinhaContato>((a, b) => supabase.from("contacts")
          .select("id, source, created_at").eq("org_id", org).is("merged_into_id", null)
          .gte("created_at", de).lte("created_at", ate).order("id").range(a, b) as unknown as Resposta<LinhaContato>),
        todasAsLinhas<LinhaConversa>((a, b) => {
          let q = supabase.from("conversations")
            .select("id, status, channel, contact_id, created_at")
            .eq("org_id", org).gte("created_at", de).lte("created_at", ate);
          if (channel) q = q.eq("channel", channel);
          return q.order("id").range(a, b) as unknown as Resposta<LinhaConversa>;
        }),
      ]);

      return montarPainel({ negocios, ganhos, contatos, conversas }, filters.dias, agora);
    },
  });
}
