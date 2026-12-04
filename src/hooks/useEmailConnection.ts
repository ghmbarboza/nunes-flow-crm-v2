import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { erroDeFunction } from "@/integrations/supabase/functionError";
import { useOrgId } from "@/hooks/useOrgId";
import type { Database } from "@/integrations/supabase/types";

/**
 * O navegador nunca pede os tokens do Gmail (access_token, refresh_token): só o
 * servidor usa. Um select("*") levaria o token para o cache do app e para a aba
 * Network (achados SEG-5 e INT-1), como era com os canais até 06/11/2026.
 */
export const COLUNAS_EMAIL_CONNECTION = "id, org_id, user_id, email, provider, is_active, token_expiry, created_at";

export type EmailConnection = Omit<Database["public"]["Tables"]["email_connections"]["Row"], "access_token" | "refresh_token">;

/** Conexão de email (Gmail) do usuário logado. */
export function useEmailConnection() {
  const orgId = useOrgId();
  return useQuery({
    queryKey: ["email-connection", orgId],
    enabled: !!orgId,
    queryFn: async (): Promise<EmailConnection | null> => {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) return null;
      const { data, error } = await supabase
        .from("email_connections")
        .select(COLUNAS_EMAIL_CONNECTION)
        .eq("org_id", orgId!)
        .eq("user_id", auth.user.id)
        .eq("is_active", true)
        .maybeSingle();
      if (error) throw error;
      return data ?? null;
    },
  });
}

/**
 * Inicia a conexão com o Gmail.
 *
 * Pede à edge function `gmail-auth-url` o link de consentimento do Google (com
 * client_id, redirect e escopos gmail.readonly + gmail.send) e redireciona o
 * navegador. A volta (`gmail-oauth-callback`) não troca o code: leva `gmail_code`
 * e `gmail_state` para /inbox (ou /setup), e a VoltaDoOauth (App.tsx) termina
 * com a sessão de quem começou (SEG-9).
 */
export function useConnectGmail() {
  return useMutation({
    // `redirectPath` é para onde o callback devolve a pessoa: /inbox por
    // padrão; a conversa de configuração pede /setup, para retomar de onde parou.
    mutationFn: async (redirectPath?: string) => {
      const { data, error } = await supabase.functions.invoke("gmail-auth-url", {
        // A origem vai junto para o callback devolver a este mesmo endereço
        // (preview, publicado ou domínio do cliente) sem o secret APP_URL.
        body: { redirect_path: redirectPath ?? "/inbox", app_origin: window.location.origin },
      });
      if (error) throw await erroDeFunction(error, "Não foi possível iniciar a conexão.");
      if (data?.error) throw new Error(data.error);
      if (!data?.url) throw new Error("URL de autenticação não retornada.");
      window.location.href = data.url as string;
    },
  });
}

/**
 * Desconecta o Gmail pelo servidor (email-settings, desconectar_gmail): ele
 * confere que a conta é de quem chama, revoga no Google e apaga os tokens.
 * Pelo navegador só dava para marcar inativa, e o token seguia valendo (INT-1).
 */
export function useDisconnectGmail() {
  const orgId = useOrgId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await supabase.functions.invoke("email-settings", { body: { action: "desconectar_gmail", id } });
      if (error) throw await erroDeFunction(error, "Não foi possível desconectar.");
      if (data?.error) throw new Error(data.error);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["email-connection", orgId] }),
  });
}

/** Dispara uma sincronização das mensagens recentes do Gmail. */
export function useSyncGmail() {
  const orgId = useOrgId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.functions.invoke("gmail-sync", { body: {} });
      if (error) throw await erroDeFunction(error, "Falha ao sincronizar.");
      if (data?.error) throw new Error(data.error);
      return data as { synced: number };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["email-threads", orgId] });
    },
  });
}
