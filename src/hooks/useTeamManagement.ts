import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { AppRole, Profile } from "@/types/auth";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { erroDeFunction } from "@/integrations/supabase/functionError";

export type AcaoEquipe = "aprovar" | "rejeitar" | "desativar" | "reativar" | "trocar_papel" | "canais";

export interface PedidoEquipe {
  acao: AcaoEquipe;
  user_id: string;
  papel?: AppRole;
  canais?: string[];
}

/**
 * Mudanças na equipe passam pela function `equipe`: ela confere se quem pede é
 * admin ativo da mesma empresa e bloqueia (ou libera) o login junto. Gravar
 * direto em profiles/user_roles deixava a pessoa desativada logada.
 */
export async function chamarEquipe(corpo: PedidoEquipe, padrao: string): Promise<void> {
  const { data, error } = await supabase.functions.invoke("equipe", { body: corpo });
  if (error) throw await erroDeFunction(error, padrao);
  if (data && typeof data === "object" && "error" in data && typeof data.error === "string") {
    throw new Error(data.error);
  }
}

export interface TeamMember extends Profile {
  role: AppRole | null;
}

export function useTeamManagement() {
  const qc = useQueryClient();
  const { user } = useAuth();

  const membersQuery = useQuery({
    queryKey: ["team-members"],
    queryFn: async (): Promise<TeamMember[]> => {
      const { data: profiles, error } = await supabase
        .from("profiles").select("*").order("created_at", { ascending: false });
      if (error) throw error;
      const { data: roles } = await supabase.from("user_roles").select("user_id, role");
      const map = new Map((roles ?? []).map((r) => [r.user_id, r.role as AppRole]));
      return (profiles ?? []).map((p) => ({ ...(p as Profile), role: map.get(p.id) ?? null }));
    },
  });

  const invalidate = () => qc.invalidateQueries({ queryKey: ["team-members"] });

  const approveMember = useMutation({
    mutationFn: (userId: string) => chamarEquipe({ acao: "aprovar", user_id: userId }, "Não foi possível aprovar."),
    onSuccess: () => { toast.success("Usuário aprovado"); invalidate(); },
    onError: (e: Error) => toast.error(e.message ?? "Não foi possível aprovar."),
  });

  const rejectMember = useMutation({
    // O servidor desativa e bloqueia o login (não apaga a conta).
    mutationFn: (userId: string) => chamarEquipe({ acao: "rejeitar", user_id: userId }, "Não foi possível rejeitar."),
    onSuccess: () => { toast.success("Usuário rejeitado"); invalidate(); },
    onError: (e: Error) => toast.error(e.message ?? "Não foi possível salvar."),
  });

  const changeRole = useMutation({
    // A regra do único administrador fica no servidor, que vê todos os admins da empresa.
    mutationFn: ({ userId, newRole }: { userId: string; newRole: AppRole }) =>
      chamarEquipe({ acao: "trocar_papel", user_id: userId, papel: newRole }, "Não foi possível trocar o papel."),
    onSuccess: () => { toast.success("Papel atualizado"); invalidate(); },
    onError: (e: Error) => toast.error(e.message ?? "Não foi possível salvar."),
  });

  const deactivateMember = useMutation({
    mutationFn: async (userId: string) => {
      // O servidor também recusa; aqui só poupa a ida e volta.
      if (userId === user?.id) throw new Error("Você não pode desativar sua própria conta.");
      await chamarEquipe({ acao: "desativar", user_id: userId }, "Não foi possível desativar.");
    },
    onSuccess: () => { toast.success("Usuário desativado"); invalidate(); },
    onError: (e: Error) => toast.error(e.message ?? "Não foi possível salvar."),
  });

  const reactivateMember = useMutation({
    mutationFn: (userId: string) => chamarEquipe({ acao: "reativar", user_id: userId }, "Não foi possível reativar."),
    onSuccess: () => { toast.success("Usuário reativado"); invalidate(); },
    onError: (e: Error) => toast.error(e.message ?? "Não foi possível salvar."),
  });

  // Canais que a pessoa atende. Array vazio = sem restrição (atende todos).
  const setAssignedChannels = useMutation({
    mutationFn: ({ userId, channels }: { userId: string; channels: string[] }) =>
      chamarEquipe({ acao: "canais", user_id: userId, canais: channels }, "Não foi possível salvar os canais."),
    onSuccess: () => { toast.success("Canais atualizados"); invalidate(); },
    onError: (e: Error) => toast.error(e.message ?? "Não foi possível salvar."),
  });

  return {
    members: membersQuery.data ?? [],
    isLoading: membersQuery.isLoading,
    approveMember, rejectMember, changeRole, deactivateMember, reactivateMember, setAssignedChannels,
  };
}
