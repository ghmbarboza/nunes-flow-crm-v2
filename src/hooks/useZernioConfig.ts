import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { erroDeFunction } from "@/integrations/supabase/functionError";
import { useOrgId } from "@/hooks/useOrgId";
import { COLUNAS_ZERNIO, type ZernioInstance } from "@/hooks/useWhatsAppConfig";
import { invalidarContas } from "@/hooks/useChannelAccounts";

export type ZernioConfig = ZernioInstance;

export interface ZernioAccount {
  id: string;
  platform: string;
  username: string | null;
  displayName: string | null;
  profilePicture: string | null;
  isActive: boolean;
  needsReconnection: boolean;
}

/** Config do Zernio da org (api_key nunca é exposta ao ler — só profile/status). */
export function useZernioConfig() {
  const orgId = useOrgId();
  return useQuery({
    queryKey: ["zernio-config", orgId],
    enabled: !!orgId,
    queryFn: async (): Promise<ZernioConfig | null> => {
      // Sem api_key nem webhook_secret: a chave fica nas functions (ver COLUNAS_ZERNIO).
      const { data, error } = await supabase
        .from("zernio_configs")
        .select(COLUNAS_ZERNIO)
        .eq("org_id", orgId!)
        .maybeSingle();
      if (error) throw error;
      return data ?? null;
    },
  });
}

/**
 * Verifica e salva api_key + profile_id do Zernio, pela edge function
 * `zernio-verify`: ela lista as contas do perfil com a chave informada,
 * cadastra o webhook e só então grava — uma chave errada não chega ao banco.
 * (Antes o cliente gravava direto na tabela e descobria o erro depois.)
 */
export function useSaveZernioConfig() {
  const orgId = useOrgId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { api_key: string; profile_id: string }) => {
      if (!orgId) throw new Error("Organização não carregada. Recarregue a página.");
      const { data, error } = await supabase.functions.invoke("zernio-verify", { body: input });
      if (error) throw await erroDeFunction(error, "Não foi possível verificar a chave no Zernio.");
      if (data?.error) throw new Error(data.error);
      return data as { ok: true; contas: number; webhook: { url: string; atualizado: boolean } };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["zernio-config", orgId] });
      queryClient.invalidateQueries({ queryKey: ["zernio-accounts", orgId] });
      invalidarContas(queryClient, orgId);
    },
  });
}

/**
 * Lista as contas conectadas no Zernio (via edge function zernio-list-accounts).
 * A listagem cria as contas de canal que faltam, então o painel de contas é
 * invalidado junto — senão ele ficava defasado até o próximo "Atualizar".
 */
export function useZernioAccounts(enabled: boolean) {
  const orgId = useOrgId();
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: ["zernio-accounts", orgId],
    enabled: !!orgId && enabled,
    // O padrão do app não busca de novo (staleTime infinito). Aqui a lista
    // muda numa outra aba (o login do Zernio): sem isto, quem voltava à tela
    // ou não recebia o aviso da aba ficava com a lista velha.
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    retry: 1,
    queryFn: async (): Promise<ZernioAccount[]> => {
      const { data, error } = await supabase.functions.invoke("zernio-list-accounts", { body: {} });
      if (error) throw await erroDeFunction(error, "Falha ao listar contas do Zernio.");
      if (data?.error) throw new Error(data.error);
      invalidarContas(queryClient, orgId);
      return (data?.accounts ?? []) as ZernioAccount[];
    },
  });
}

/** Pede ao Zernio a URL de OAuth para conectar um canal. */
export function useConnectZernioChannel() {
  return useMutation({
    mutationFn: async (channel: string): Promise<string> => {
      // A volta do login cai em /conexao/zernio, que avisa a tela de origem e
      // se fecha (src/lib/conexaoZernio.ts) — não em /whatsapp, que passaria
      // pelo guard do setup e abriria um segundo onboarding na aba do login.
      const { data, error } = await supabase.functions.invoke("zernio-connect-channel", {
        body: { channel, redirect_url: `${window.location.origin}/conexao/zernio` },
      });
      if (error) throw await erroDeFunction(error, "Falha ao conectar o canal.");
      if (data?.error) throw new Error(data.error);
      if (!data?.authUrl) throw new Error("Zernio não retornou a URL de autorização.");
      return data.authUrl as string;
    },
  });
}

/**
 * `zernio_account_id` das contas que a Zernio marcou para entrar de novo
 * (`needsReconnection`). Pergunta à Zernio (uma chamada): só quem mostra o
 * estado de cada conta liga (Configurações › Canais).
 */
export function useZernioPedeLogin(enabled: boolean): ReadonlySet<string> {
  const { data: config } = useZernioConfig();
  const { data } = useZernioAccounts(enabled && !!config);
  return useMemo(() => new Set((data ?? []).filter((a) => a.needsReconnection).map((a) => a.id)), [data]);
}
