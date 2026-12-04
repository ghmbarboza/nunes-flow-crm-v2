import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { useCreateActivity } from "@/hooks/useActivities";
import { chaveDoSeuDia } from "@/hooks/useSeuDia";
import { TITULO_DA_NOTA, avisoDoSeuDia, mudaAMeta, notaDoSeuDia, type AcaoAplicada } from "./regras";

export interface AcaoFeita {
  acao: AcaoAplicada;
  /** Onde a nota fica. Sem negócio e sem contato, não há onde deixar nota. */
  negocioId: string | null;
  contatoId: string | null;
}

/**
 * O que vem depois de toda ação aplicada pelo Seu dia (spec, seção 1b): a nota
 * no negócio e no contato (uma linha com os dois, como a anotação da IA), o
 * aviso de sucesso e a releitura do Seu dia, mais a da meta no Ganho e no
 * Perdido. Só roda depois que a ação gravou.
 */
export function useDepoisDaAcao(): (feita: AcaoFeita) => Promise<void> {
  const { user, profile } = useAuth();
  const userId = user?.id ?? null;
  const orgId = profile?.org_id ?? null;
  const queryClient = useQueryClient();
  const criarNota = useCreateActivity();

  return async ({ acao, negocioId, contatoId }) => {
    if (negocioId || contatoId) {
      try {
        // Título e corpo como a anotação da ficha do contato: a linha do tempo do
        // contato mostra só o corpo das notas com autor.
        await criarNota.mutateAsync({
          type: "note",
          title: TITULO_DA_NOTA,
          body: notaDoSeuDia(acao),
          deal_id: negocioId,
          contact_id: contatoId,
          user_id: userId ?? undefined,
        });
      } catch {
        // A ação já gravou: sem a nota, falta só o registro de que veio do assistente.
      }
    }
    toast.success(avisoDoSeuDia(acao));
    // Depois da nota: a releitura já vê o movimento e tira o item da lista.
    // A IA de ontem fica de fora: o número de ontem não muda, e a conta é a mais cara.
    if (userId) void queryClient.invalidateQueries({ queryKey: chaveDoSeuDia(userId), predicate: (q) => q.queryKey[3] !== "ia-ontem" });
    if (orgId && mudaAMeta(acao)) void queryClient.invalidateQueries({ queryKey: ["sales-goals", orgId] });
  };
}
