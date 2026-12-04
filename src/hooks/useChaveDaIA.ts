import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { FunctionsFetchError, FunctionsHttpError } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { API_KEYS_REGISTRY_KEY } from "@/hooks/useApiKeysRegistry";
import { useOrgApiKey } from "@/hooks/useOrgApiKey";
import { useOrgId } from "@/hooks/useOrgId";
import {
  MSG_CHAVE_DEMOROU, MSG_CHAVE_NAO_GUARDOU, MSG_CHAVE_SEM_REDE, MSG_CHAVE_SESSAO_EXPIROU, SERVICO_DA_CHAVE_DE_IA,
  lerChaveGuardada, type ChaveGuardada,
} from "@/lib/chaveDaIA";

/**
 * Limite do pedido. Com o "Fazer depois" parado durante a conferência, um pedido
 * pendurado deixaria a pessoa sem saída; o servidor responde em menos de 20 s
 * (a conferência com a Anthropic tem 15 s).
 */
const LIMITE_DO_PEDIDO_MS = 30_000;

/** O texto sem os espaços das pontas, se for texto e não estiver vazio; senão, null. */
function texto(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

/** O limite do pedido estourou (o aborto do `timeout`). */
function estourouOTempo(e: unknown): boolean {
  const nome = e && typeof e === "object" ? (e as { name?: unknown }).name : undefined;
  return nome === "AbortError" || nome === "TimeoutError";
}

/**
 * O texto para a pessoa quando o `invoke` devolve erro. Lido aqui, e não pelo
 * `erroDeFunction`: os textos genéricos de lá prometem coisas que não valem na
 * vista da chave (o 401 diz que nada foi perdido, mas o campo já foi limpo) e
 * deixam passar o `message` do runtime, em inglês. A `Response` do `context` só
 * pode ser lida uma vez.
 *
 * `incerto`: a store-api-key não chegou a responder (rede, tempo, runtime), então
 * não dá para saber se a chave foi guardada. Quando é ela quem recusa (401, ou
 * um `error` em texto), a chave não foi guardada.
 */
async function lerFalha(error: unknown): Promise<{ texto: string; incerto: boolean }> {
  if (error instanceof FunctionsHttpError) {
    const resp = error.context as Response | undefined;
    if (resp?.status === 401) return { texto: MSG_CHAVE_SESSAO_EXPIROU, incerto: false };
    const corpo = typeof resp?.json === "function" ? await resp.json().catch(() => null) : null;
    // Só o `error`, que é o da store-api-key (chave recusada, Anthropic fora do ar,
    // validação, limite de pedidos). O `message` é do runtime, em inglês.
    const doServidor = corpo && typeof corpo === "object" ? texto((corpo as { error?: unknown }).error) : null;
    return doServidor ? { texto: doServidor, incerto: false } : { texto: MSG_CHAVE_NAO_GUARDOU, incerto: true };
  }
  if (error instanceof FunctionsFetchError) {
    return { texto: estourouOTempo(error.context) ? MSG_CHAVE_DEMOROU : MSG_CHAVE_SEM_REDE, incerto: true };
  }
  // O limite também pode estourar com a resposta já chegando (na leitura do
  // corpo): aí o erro vem cru, sem o embrulho do `FunctionsFetchError`.
  if (estourouOTempo(error)) return { texto: MSG_CHAVE_DEMOROU, incerto: true };
  return { texto: MSG_CHAVE_NAO_GUARDOU, incerto: true };
}

/** A empresa já tem a chave da Anthropic ativa? (O valor nunca volta do cofre: só se sabe se existe.) */
export function useTemChaveDaIA() {
  return useOrgApiKey(SERVICO_DA_CHAVE_DE_IA);
}

export interface GuardarChaveDaIA {
  /**
   * Confere e guarda a chave. Resolve com o pé em que ela ficou; rejeita, com o
   * texto do servidor na `message`, quando a chave não foi guardada (recusada
   * pela Anthropic, ou não deu para conferir).
   */
  guardar: (chave: string) => Promise<ChaveGuardada>;
  /** Há um pedido em curso. */
  guardando: boolean;
}

/**
 * Confere e guarda a chave da Anthropic da empresa (function `store-api-key`,
 * que testa a chave antes de guardar).
 *
 * Não é um `useMutation` de propósito: o React Query guardaria a chave nas
 * `variables` da mutação enquanto a tela estivesse aberta. Aqui ela só existe
 * no argumento, durante o pedido.
 */
export function useGuardarChaveDaIA(): GuardarChaveDaIA {
  const orgId = useOrgId();
  const queryClient = useQueryClient();
  const [guardando, setGuardando] = useState(false);
  const montado = useRef(true);
  useEffect(() => {
    montado.current = true;
    return () => {
      montado.current = false;
    };
  }, []);

  const guardar = useCallback(
    async (chave: string): Promise<ChaveGuardada> => {
      const valor = chave.trim();
      if (!valor) throw new Error("Cole a chave antes de guardar.");
      setGuardando(true);
      try {
        // Quem mostra a chave: o onboarding, o cartão de Integrações, a lista de chaves e a Ajuda.
        const reler = () => {
          queryClient.invalidateQueries({ queryKey: ["org-api-key", orgId] });
          queryClient.invalidateQueries({ queryKey: ["org-api-keys-lote", orgId] });
          queryClient.invalidateQueries({ queryKey: API_KEYS_REGISTRY_KEY });
        };
        const { data, error } = await supabase.functions.invoke("store-api-key", {
          body: { service_name: SERVICO_DA_CHAVE_DE_IA, api_key: valor, label: SERVICO_DA_CHAVE_DE_IA },
          timeout: LIMITE_DO_PEDIDO_MS,
        });
        if (error) {
          const falha = await lerFalha(error);
          // O pedido pode ter chegado e a chave, sido guardada: as telas releem.
          if (falha.incerto) reler();
          throw new Error(falha.texto);
        }
        if (!data?.success) throw new Error(texto(data?.error) ?? MSG_CHAVE_NAO_GUARDOU);
        reler();
        return lerChaveGuardada(data);
      } finally {
        if (montado.current) setGuardando(false);
      }
    },
    [orgId, queryClient],
  );

  return { guardar, guardando };
}
