import { useState } from "react";
import { useMutation, useQueries, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { useOrgId } from "@/hooks/useOrgId";
import {
  COLUNAS_DA_PROPOSTA, COLUNAS_DO_ACOMPANHAMENTO, INTERVALO_DE_CONSULTA_MS, PROPOSTA_VENCE_EM_MS, TEXTO_DO_MOTIVO,
  lerProposta, situacaoDaProposta,
  type MotivoDaDecisao, type PropostaAssistente, type ResultadoDaDecisao, type StatusProposta,
} from "@/lib/assistente/propostas";

/**
 * Leitura e decisão das propostas do assistente (assistente_propostas e as
 * RPCs aplicar/descartar). A tabela e as RPCs ainda não estão no types.ts, que
 * o Lovable gera: este é o único lugar com o cliente sem tipo (DIVIDA_TECNICA.md,
 * item 8). O que vem do banco passa por lerProposta e lerResultadoDaDecisao.
 */
const cliente = () => supabase as unknown as SupabaseClient;

export const chaveDaProposta = (id: string) => ["proposta-assistente", id] as const;
export const chaveDoAcompanhamento = (id: string) => ["proposta-assistente", id, "acompanhamento"] as const;

async function lerLinha(id: string, colunas: string): Promise<PropostaAssistente | null> {
  const { data, error } = await cliente().from("assistente_propostas").select(colunas).eq("id", id).maybeSingle();
  if (error) throw error;
  return lerProposta(data);
}

/** O que se acompanha: a proposta, desde quando (teto da repetição) e quando o navegador a viu. */
export interface AlvoDoAcompanhamento {
  id: string;
  /** Desde quando se acompanha (ms, relógio deste navegador): a repetição para PROPOSTA_VENCE_EM_MS depois. */
  desde: number;
  /** Quando a resposta com a proposta chegou (situacaoDaProposta conta a idade daqui). */
  vistaEm?: number;
}

/**
 * A consulta leve, a mesma no contexto (painel fechado) e no card: com a mesma
 * chave, os dois dividem o cache e a rede. Repete enquanto gera e também
 * enquanto não há dado (a leitura falhou: a próxima pode dar certo), até o
 * teto de PROPOSTA_VENCE_EM_MS desde `desde`. Proposta que não existe (null)
 * para na hora.
 */
const opcoesDoAcompanhamento = ({ id, desde, vistaEm }: AlvoDoAcompanhamento) => ({
  queryKey: chaveDoAcompanhamento(id),
  queryFn: () => lerLinha(id, COLUNAS_DO_ACOMPANHAMENTO),
  refetchInterval: (q: { state: { data: PropostaAssistente | null | undefined } }) => {
    const p = q.state.data;
    if (p === null) return false;
    const agora = Date.now();
    if (p && situacaoDaProposta(p, agora, vistaEm) !== "gerando") return false;
    return agora - desde > PROPOSTA_VENCE_EM_MS ? false : INTERVALO_DE_CONSULTA_MS;
  },
});

export interface Acompanhamento {
  id: string;
  /** undefined: ainda não leu; null: não existe ou a pessoa não pode ler. */
  proposta: PropostaAssistente | null | undefined;
  /** Muda a cada consulta: quem acompanha reavalia o vencimento mesmo sem dado novo. */
  lidaEm: number;
}

/** Acompanha várias propostas de uma vez (o contexto do assistente). */
export function useAcompanharPropostas(alvos: AlvoDoAcompanhamento[]): Acompanhamento[] {
  return useQueries({
    queries: alvos.map((a) => opcoesDoAcompanhamento(a)),
    combine: (rs) => rs.map((r, i) => ({ id: alvos[i].id, proposta: r.data, lidaEm: Math.max(r.dataUpdatedAt, r.errorUpdatedAt) })),
  });
}

export interface PropostaNoCard {
  proposta: PropostaAssistente | null | undefined;
  /** A situação para mostrar; undefined enquanto não leu. */
  situacao: StatusProposta | undefined;
  /** Já tem a linha inteira (prompts, mudanças, versão aplicada), não só a leve. */
  completa: boolean;
  /** A leitura falhou (rede, permissão), na leve ou na completa. */
  erro: boolean;
  /** Lê de novo o que falhou (o botão "Tentar de novo" do card). */
  tentarDeNovo: () => void;
}

/**
 * A proposta do card: o acompanhamento (leve) enquanto gera e depois de
 * decidida; a linha inteira (com os prompts) só quando está pendente, lida uma
 * vez. `vistaEm`: quando a resposta com ela chegou (a idade conta daqui).
 */
export function useProposta(id: string, vistaEm?: number): PropostaNoCard {
  const [desde] = useState(() => vistaEm ?? Date.now());
  const leve = useQuery(opcoesDoAcompanhamento({ id, desde, vistaEm }));
  const situacaoLeve = leve.data ? situacaoDaProposta(leve.data, Date.now(), vistaEm) : undefined;
  // Aplicada, descartada e falhou se mostram com as colunas leves: os prompts só servem à pendente.
  const precisaDaCompleta = situacaoLeve === "pendente";
  const completa = useQuery({
    queryKey: chaveDaProposta(id),
    queryFn: () => lerLinha(id, COLUNAS_DA_PROPOSTA),
    enabled: precisaDaCompleta,
    // Os prompts chegam a 60 mil caracteres: não relê a cada vez que o card monta.
    staleTime: 5 * 60_000,
  });
  const lida = precisaDaCompleta ? completa.data : undefined;
  const proposta = lida !== undefined ? lida : leve.data;
  return {
    proposta,
    situacao: proposta ? situacaoDaProposta(proposta, Date.now(), vistaEm) : undefined,
    completa: lida !== undefined,
    // Qualquer leitura que falhou aparece: o card nunca fica preso em "Abrindo a proposta".
    erro: leve.isError || (precisaDaCompleta && completa.isError),
    tentarDeNovo: () => {
      void leve.refetch();
      if (precisaDaCompleta) void completa.refetch();
    },
  };
}

const MOTIVOS = Object.keys(TEXTO_DO_MOTIVO) as MotivoDaDecisao[];

/** O jsonb das RPCs: {ok:true, versao?} ou {ok:false, motivo, versao?}. Outra forma é erro. */
export function lerResultadoDaDecisao(bruto: unknown): ResultadoDaDecisao {
  const r = (bruto && typeof bruto === "object" ? bruto : {}) as Record<string, unknown>;
  const versao = typeof r.versao === "number" ? r.versao : undefined;
  if (r.ok === true) return versao === undefined ? { ok: true } : { ok: true, versao };
  if (r.ok === false && MOTIVOS.includes(r.motivo as MotivoDaDecisao)) {
    const motivo = r.motivo as MotivoDaDecisao;
    return versao === undefined ? { ok: false, motivo } : { ok: false, motivo, versao };
  }
  throw new Error("Resposta inesperada do banco.");
}

/** Relê a proposta (as duas chaves começam por ["proposta-assistente", id]). */
const relerProposta = (qc: QueryClient, id: string) => qc.invalidateQueries({ queryKey: chaveDaProposta(id) });

/** Aplica pela RPC. `prompt` só vai quando a pessoa editou antes de aplicar. */
export function useAplicarProposta() {
  const orgId = useOrgId();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, prompt }: { id: string; prompt?: string }): Promise<ResultadoDaDecisao> => {
      const args = prompt === undefined ? { _proposta: id } : { _proposta: id, _prompt: prompt };
      const { data, error } = await cliente().rpc("aplicar_proposta_assistente", args);
      if (error) throw error;
      return lerResultadoDaDecisao(data);
    },
    onSuccess: (r, { id }) => {
      // O mesmo que o useUpsertAIConfig: a tela de IA e a aba Versões mostram o
      // prompt novo. O app não relê ao montar (staleTime Infinity e
      // refetchOnMount false, em App.tsx): a tela fechada também relê agora.
      if (r.ok) {
        void qc.invalidateQueries({ queryKey: ["ai-config", orgId], refetchType: "all" });
        void qc.invalidateQueries({ queryKey: ["prompt-versions", orgId], refetchType: "all" });
      }
      // Recusa também relê: a proposta pode ter sido decidida em outro lugar.
      void relerProposta(qc, id);
    },
  });
}

/** Descarta pela RPC. Nada muda na IA. */
export function useDescartarProposta() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id }: { id: string }): Promise<ResultadoDaDecisao> => {
      const { data, error } = await cliente().rpc("descartar_proposta_assistente", { _proposta: id });
      if (error) throw error;
      return lerResultadoDaDecisao(data);
    },
    onSuccess: (_r, { id }) => void relerProposta(qc, id),
  });
}
