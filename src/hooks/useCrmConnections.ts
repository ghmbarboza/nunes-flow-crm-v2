import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useOrgId } from "@/hooks/useOrgId";
import { erroDeFunction } from "@/integrations/supabase/functionError";
import type { Database } from "@/integrations/supabase/types";
import { FalhaNoMeio, sincronizarCrm, type PortasDaImportacao, type RespostaDaSincronizacao } from "@/lib/importacaoSegundoPlano";

/**
 * Conectores com outros CRMs (Sprint 12 B9). O token nunca chega ao front:
 * vai direto para a function crm-connect, que guarda no Vault. Aqui só se lê
 * a conexão (provedor, conta, estrutura) e se disparam as ações.
 */

export type CrmProvider = "hubspot" | "pipedrive" | "rdstation" | "agendor" | "kommo" | "salesforce";
export type CrmEntity = "contacts" | "companies" | "deals";
export type CrmConnection = Database["public"]["Tables"]["crm_connections"]["Row"];

export interface CrmStage { id: string; name: string; pipeline: string; order: number; won?: boolean; lost?: boolean }
export interface CrmStructure {
  account?: string | null;
  pipelines: { id: string; name: string; stages: CrmStage[] }[];
  fields: Partial<Record<CrmEntity, { key: string; label: string; custom?: boolean }[]>>;
  counts: Partial<Record<CrmEntity, number | null>>;
  users: { id: string; email: string; name?: string }[];
}

export interface CrmProviderInfo {
  id: CrmProvider;
  label: string;
  auth: "token" | "oauth";
  /** Pede o subdomínio da conta (Pipedrive, Kommo). */
  domain?: { label: string; suffix: string };
  tokenLabel: string;
  help: string;
  /**
   * Onde a pessoa pega a chave, aberto em outra aba. `direto`: a tela da chave
   * no próprio sistema, com o endereço tirado da ajuda oficial dele. Sem
   * `direto`: a página oficial de ajuda, porque a tela da chave muda de conta
   * para conta. `ingles`: a página só existe em inglês. Sem `chave`, nenhum link.
   * Conferidos em 13/11/2026.
   */
  chave?: { url: string; direto: boolean; ingles?: boolean };
}

export const CRM_PROVIDERS: CrmProviderInfo[] = [
  {
    id: "hubspot", label: "HubSpot", auth: "token", tokenLabel: "Chave de serviço",
    help: "HubSpot > Configurações > Integrações > Chaves de serviço > Criar chave com os escopos crm.objects.contacts.read, crm.objects.companies.read, crm.objects.deals.read, crm.objects.owners.read e crm.schemas.*.read. O token de um app privado que você já tem também serve.",
    // A tela das chaves de serviço leva o número da conta no endereço.
    chave: { url: "https://developers.hubspot.com/docs/apps/developer-platform/build-apps/authentication/account-service-keys", direto: false, ingles: true },
  },
  {
    id: "pipedrive", label: "Pipedrive", auth: "token", domain: { label: "Subdomínio da conta", suffix: ".pipedrive.com" }, tokenLabel: "Token pessoal da API",
    help: "Pipedrive > Configurações pessoais > API > Token pessoal.",
    // Endereço da ajuda oficial; com várias empresas, abre a última usada (documentação de desenvolvedor do Pipedrive).
    chave: { url: "https://app.pipedrive.com/settings/api", direto: true },
  },
  {
    id: "rdstation", label: "RD Station CRM", auth: "token", tokenLabel: "Token da instância",
    help: "RD Station CRM > Perfil > Token da instância (Configurações > Integrações).",
    // O artigo que a documentação oficial da API indica.
    chave: { url: "https://ajuda.rdstation.com/s/article/Gerar-e-visualizar-Token", direto: false },
  },
  {
    id: "agendor", label: "Agendor", auth: "token", tokenLabel: "Token da API",
    help: "Agendor > Configurações > Integrações > Token de API.",
    chave: { url: "https://web.agendor.com.br/sistema/integracoes/", direto: true },
  },
  {
    id: "kommo", label: "Kommo", auth: "token", domain: { label: "Subdomínio da conta", suffix: ".kommo.com" }, tokenLabel: "Token de longa duração",
    help: "Kommo > Configurações > Integrações > sua integração > Token de longa duração.",
    // O token sai de uma integração privada que a pessoa cria antes: não há uma tela fixa da chave.
    chave: { url: "https://developers.kommo.com/docs/long-lived-token", direto: false, ingles: true },
  },
  // Sem link: desde o Spring '26 o Salesforce não cria app conectado novo, e este texto ainda fala dele.
  { id: "salesforce", label: "Salesforce", auth: "oauth", tokenLabel: "", help: "Cadastre o Consumer Key e o Consumer Secret de um Connected App (OAuth, escopos api e refresh_token) e autorize a conta." },
];

export const CRM_ENTITY_LABEL: Record<CrmEntity, string> = { companies: "Empresas", contacts: "Contatos", deals: "Negócios" };
/** Ordem que mantém os vínculos: empresa antes de contato, contato antes de negócio. */
export const CRM_SYNC_ORDER: CrmEntity[] = ["companies", "contacts", "deals"];

export function useCrmConnections() {
  const orgId = useOrgId();
  return useQuery({
    queryKey: ["crm-connections", orgId],
    enabled: !!orgId,
    queryFn: async (): Promise<CrmConnection[]> => {
      const { data, error } = await supabase.from("crm_connections").select("*").eq("org_id", orgId!).order("created_at");
      if (error) throw error;
      return data ?? [];
    },
  });
}

async function chamar<T = Record<string, unknown>>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("crm-connect", { body });
  if (error) throw await erroDeFunction(error, "Falha ao falar com o CRM de origem.");
  // A resposta boa também tem `error`: a contagem de linhas com erro (número).
  // Só o texto é falha da function.
  if (typeof data?.error === "string") throw new Error(data.error);
  return data as T;
}

function useInvalidar() {
  const orgId = useOrgId();
  const queryClient = useQueryClient();
  return (tudo = false) => {
    queryClient.invalidateQueries({ queryKey: ["crm-connections", orgId] });
    if (tudo) for (const key of ["imports", "contacts", "companies", "deals"]) queryClient.invalidateQueries({ queryKey: [key, orgId] });
  };
}

export function useConnectCrm() {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: (input: { provider: CrmProvider; token: string; domain?: string; label?: string }) =>
      chamar<{ connection: CrmConnection }>({ action: "connect", ...input }),
    onSuccess: () => invalidar(),
  });
}

export function useStartCrmOAuth() {
  return useMutation({
    mutationFn: async (provider: CrmProvider) => {
      const r = await chamar<{ url: string }>({ action: "oauth_start", provider, app_origin: window.location.origin });
      return r.url;
    },
  });
}

export function useRefreshCrmStructure() {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: (connectionId: string) => chamar<{ structure: CrmStructure }>({ action: "structure", connection_id: connectionId }),
    onSuccess: () => invalidar(),
  });
}

export function useDisconnectCrm() {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: (connectionId: string) => chamar({ action: "disconnect", connection_id: connectionId }),
    onSuccess: () => invalidar(),
  });
}

export interface ResultadoSync {
  kind: CrmEntity;
  total: number;
  created: number;
  updated: number;
  error: number;
  importId: string;
}

/** Uma página da sincronização (action "sync"), com o tratamento de erro de hoje. Porta real do motor. */
export function sincronizarNoCrm(body: Record<string, unknown>): Promise<RespostaDaSincronizacao> {
  return chamar<RespostaDaSincronizacao>(body);
}

const semPlanilha = () => Promise.reject(new Error("A sincronização do CRM não usa planilha."));

/** Sincroniza uma entidade página a página até a function dizer que acabou. */
export function useSyncCrm() {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: async (input: { connectionId: string; kind: CrmEntity; stageMap: Record<string, string>; onProgresso?: (linhas: number) => void }): Promise<ResultadoSync> => {
      const portas: PortasDaImportacao = { criarImportacao: semPlanilha, enviarLote: semPlanilha, atualizarContas: semPlanilha, fecharImportacao: semPlanilha, sincronizar: sincronizarNoCrm };
      try {
        // Um tipo só: os registros que o laço conta são os desse tipo, como hoje.
        // Provedor e nome não entram no laço (só no resumo do motor).
        const [r] = await sincronizarCrm(
          portas,
          { tipo: "crm", connectionId: input.connectionId, provedor: "hubspot", nome: "", kinds: [input.kind], stageMap: input.stageMap, funil: null, totalEsperado: null },
          (registros) => input.onProgresso?.(registros),
        );
        return r;
      } catch (e) {
        // Quem chama hoje recebe o erro original.
        throw e instanceof FalhaNoMeio ? e.causa : e;
      }
    },
    onSuccess: () => invalidar(true),
  });
}
