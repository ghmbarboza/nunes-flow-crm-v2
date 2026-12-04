import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { useOrgId } from "@/hooks/useOrgId";
import { useOrganization } from "@/hooks/useSetup";
import { lerModelo, type ModeloDoCRM } from "@/lib/modeloDoCRM";

/**
 * O CRM planejado da empresa (`organizations.crm_model`): a leitura que o menu,
 * o dock, o tour e a entrada na plataforma usam, a gravação (só admin) e o
 * funil atual, que a prévia mostra.
 */

/**
 * A coluna `crm_model` chegou depois dos tipos gerados: a gravação usa o cliente
 * sem os tipos do banco até o `types.ts` ser regenerado (ele não se edita à mão).
 */
const cliente = () => supabase as unknown as SupabaseClient;

export const MSG_MODELO_SEM_ORGANIZACAO = "Organização não carregada. Recarregue a página.";
export const MSG_MODELO_SO_ADMIN = "Só quem administra a conta altera o CRM.";
export const MSG_MODELO_SEM_INTERNET = "Não consegui guardar o seu CRM agora. Confira a sua internet e tente de novo.";
export const MSG_MODELO_NAO_GUARDOU = "Não consegui guardar o seu CRM agora. Tente de novo em alguns minutos.";

/**
 * O texto para a pessoa quando guardar o CRM falha (o modelo, o funil ou o
 * passo). Só manda conferir a internet quando a falha é de rede; a recusa do
 * banco por permissão diz quem pode; o resto (erro do banco ou do servidor)
 * pede para tentar depois, porque insistir na hora não resolve.
 */
export function textoDoErroAoGuardarModelo(erro: unknown): string {
  const mensagem =
    typeof erro === "string"
      ? erro
      : typeof erro === "object" && erro !== null && typeof (erro as { message?: unknown }).message === "string"
        ? (erro as { message: string }).message
        : "";
  if (mensagem === MSG_MODELO_SO_ADMIN || mensagem === MSG_MODELO_SEM_ORGANIZACAO) return mensagem;
  const m = mensagem.toLowerCase();
  const semRede =
    (typeof navigator !== "undefined" && navigator.onLine === false) ||
    erro instanceof TypeError ||
    m.includes("failed to fetch") ||
    m.includes("networkerror") ||
    m.includes("network request failed") ||
    m.includes("load failed");
  return semRede ? MSG_MODELO_SEM_INTERNET : MSG_MODELO_NAO_GUARDOU;
}

/**
 * Quanto o menu, o dock e a entrada esperam a organização antes de seguir como
 * se não houvesse modelo. O mesmo teto do guard das rotas (`ProtectedRoute`).
 */
export const ESPERA_DO_MODELO_MS = 4000;

/**
 * A espera em curso de cada organização: quando começou e quantos consumidores
 * a contam. O teto é um só para todos: quem monta no meio da espera (a folha
 * "Mais" aberta depois, o menu do celular) conta do mesmo começo, e quem monta
 * depois do teto não espera de novo.
 */
const esperas = new Map<string, { desde: number; quantos: number }>();

/** A espera pela leitura ainda vale? Acaba no teto, contado do começo comum. */
function useEsperaComTeto(chave: string, esperando: boolean): boolean {
  const [passou, setPassou] = useState(false);
  useEffect(() => {
    if (!esperando) {
      setPassou(false);
      return;
    }
    const espera = esperas.get(chave) ?? { desde: Date.now(), quantos: 0 };
    espera.quantos += 1;
    esperas.set(chave, espera);
    const falta = ESPERA_DO_MODELO_MS - (Date.now() - espera.desde);
    const id = setTimeout(() => setPassou(true), Math.max(0, falta));
    return () => {
      clearTimeout(id);
      espera.quantos -= 1;
      // O último a sair fecha a espera: a próxima leitura conta do zero.
      if (espera.quantos <= 0 && esperas.get(chave) === espera) esperas.delete(chave);
    };
  }, [chave, esperando]);
  if (!esperando || passou) return false;
  // Quem monta depois do teto já nasce sem esperar (sem um render de menu vazio).
  const espera = esperas.get(chave);
  return !(espera && Date.now() - espera.desde >= ESPERA_DO_MODELO_MS);
}

/**
 * O modelo aprovado da empresa, já conferido (`lerModelo`): null quando ela
 * ainda não aprovou nenhum, ou quando o que está gravado não é um modelo que
 * esta versão conhece. Lê a mesma consulta da organização que o topo e o guard
 * já fazem: nenhum pedido a mais.
 *
 * `carregando` diz "ainda vale esperar pelo modelo", e tem fim: acaba quando a
 * leitura chega, na primeira falha dela (as novas tentativas seguem por baixo)
 * ou no teto de tempo. Depois disso o menu e a entrada seguem sem modelo, e
 * trocam sozinhos se ele chegar. Quem grava por cima (Configurações, o passo
 * "Seu CRM") não decide "sem modelo" por aqui: espera a leitura da organização.
 */
export function useModeloDoCRM(): { modelo: ModeloDoCRM | null; carregando: boolean } {
  const orgId = useOrgId();
  const { data: org, isLoading, failureCount } = useOrganization();
  const cru = (org as Record<string, unknown> | null | undefined)?.crm_model;
  const modelo = useMemo(() => lerModelo(cru), [cru]);
  const esperando = !!isLoading && !(failureCount > 0);
  const carregando = useEsperaComTeto(orgId ?? "", esperando);
  return { modelo, carregando };
}

/**
 * Guarda o modelo aprovado na organização. Sob as regras de acesso, um UPDATE
 * que não atinge linha nenhuma volta sem erro: por isso pede a linha de volta e
 * trata zero como falha. O cache da organização já sai com o modelo novo, para
 * o menu mudar na hora; a releitura confirma depois.
 */
export function useGuardarModeloDoCRM() {
  const orgId = useOrgId();
  const queryClient = useQueryClient();

  return useMutation<void, Error, ModeloDoCRM>({
    mutationFn: async (modelo) => {
      if (!orgId) throw new Error(MSG_MODELO_SEM_ORGANIZACAO);
      const { data, error } = await cliente()
        .from("organizations")
        .update({ crm_model: modelo, updated_at: new Date().toISOString() })
        .eq("id", orgId)
        .select("id");
      if (error) throw new Error(error.message);
      if (!data || data.length === 0) throw new Error(MSG_MODELO_SO_ADMIN);
    },
    onSuccess: (_resultado, modelo) => {
      queryClient.setQueryData(["organization", orgId], (anterior: Record<string, unknown> | null | undefined) =>
        anterior ? { ...anterior, crm_model: modelo } : anterior,
      );
      void queryClient.invalidateQueries({ queryKey: ["organization", orgId] });
    },
  });
}

export interface FunilAtual {
  /** Os nomes das etapas do funil padrão, na ordem. */
  etapas: string[];
  /** Quantos negócios a empresa tem (com eles, a prévia não deixa trocar o funil). */
  negocios: number;
  /** Ainda não leu desde que a tela montou. */
  carregando: boolean;
  /** A leitura falhou. */
  erro: boolean;
  reler: () => void;
}

/**
 * O funil atual e a contagem de negócios, lidos de novo a cada vez que a tela
 * monta: a prévia decide com isto se o funil pode ser trocado, e um cache de
 * antes de uma importação diria "sem negócios" com negócios no banco. O funil é
 * o mesmo em que `useApplyPipeline` mexe: o padrão, ou o primeiro que houver.
 */
export function useFunilAtual(): FunilAtual {
  const orgId = useOrgId();
  const consulta = useQuery({
    // Começa por "pipeline-stages": quem aplica o funil invalida esta leitura junto.
    queryKey: ["pipeline-stages", orgId, "funil-atual"],
    enabled: !!orgId,
    staleTime: 0,
    refetchOnMount: "always",
    // Só ao montar: com o planejador aberto, voltar à aba não troca o funil no meio da edição.
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: 1,
    queryFn: async (): Promise<{ etapas: string[]; negocios: number }> => {
      const [negocios, funil] = await Promise.all([
        supabase.from("deals").select("id", { count: "exact", head: true }).eq("org_id", orgId!),
        supabase.from("pipelines").select("id").eq("org_id", orgId!).order("is_default", { ascending: false }).limit(1).maybeSingle(),
      ]);
      if (negocios.error) throw negocios.error;
      if (funil.error) throw funil.error;
      if (!funil.data) return { etapas: [], negocios: negocios.count ?? 0 };
      const etapas = await supabase.from("pipeline_stages").select("name").eq("pipeline_id", funil.data.id).order("order");
      if (etapas.error) throw etapas.error;
      return { etapas: (etapas.data ?? []).map((e) => e.name), negocios: negocios.count ?? 0 };
    },
  });

  return {
    etapas: consulta.data?.etapas ?? [],
    negocios: consulta.data?.negocios ?? 0,
    // `isFetchedAfterMount`, não `isLoading`: com dado antigo no cache, a tela espera a leitura nova.
    // E sem dado nenhum (a releitura depois de um erro volta a "pendente") ainda é espera:
    // "sem negócios" só se diz com a resposta na mão.
    carregando: !!orgId && !consulta.isError && (consulta.data === undefined || !consulta.isFetchedAfterMount),
    erro: consulta.isError,
    reler: () => void consulta.refetch(),
  };
}
