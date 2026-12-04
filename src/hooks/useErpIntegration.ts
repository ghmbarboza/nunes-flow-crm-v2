import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { erroDeFunction } from "@/integrations/supabase/functionError";
import { useOrgId } from "@/hooks/useOrgId";
import type { Database } from "@/integrations/supabase/types";

type LinhaErp = Database["public"]["Tables"]["erp_integration_configs"]["Row"];

/**
 * O navegador nunca lê a credencial de saída do ERP (outbound_auth_config: token,
 * usuário e senha): só a erp-outbound usa (achados SEG-5 e INT-2). O inbound_token
 * continua, porque a tela mostra para o admin copiar.
 */
export const COLUNAS_ERP =
  "id, org_id, is_active, outbound_url, outbound_auth_type, outbound_events, outbound_field_mappings, inbound_token, inbound_event_handlers, last_inbound_at, last_outbound_at, created_at, updated_at";

export type ErpConfig = Omit<LinhaErp, "outbound_auth_config">;
export type ErpConfigPatch = Partial<Omit<LinhaErp, "id" | "org_id" | "created_at">>;
export type ErpLog = Database["public"]["Tables"]["erp_webhook_logs"]["Row"];

/** Eventos de SAÍDA que os triggers de banco produzem (Parte 2 do Sprint 10B). */
export const ERP_OUTBOUND_EVENTS = [
  { value: "deal_ganho", label: "Negócio ganho (valor, produtos, contato)" },
  { value: "deal_perdido", label: "Negócio perdido (motivo)" },
  { value: "novo_contato", label: "Novo contato criado" },
  { value: "contato_atualizado", label: "Contato atualizado" },
  { value: "nova_atividade", label: "Nova atividade criada" },
] as const;

/** Campos canônicos disponíveis para mapeamento, por evento de saída. */
export const ERP_CANONICAL_FIELDS: Record<string, string[]> = {
  deal_ganho: [
    "deal.id", "deal.title", "deal.value", "deal.currency", "deal.close_date",
    "deal.products", "contact.name", "contact.email", "contact.phone", "company.name",
  ],
  deal_perdido: [
    "deal.id", "deal.title", "deal.value", "deal.currency", "deal.loss_reason",
    "contact.name", "contact.email", "contact.phone", "company.name",
  ],
  novo_contato: ["contact.id", "contact.name", "contact.email", "contact.phone", "contact.status"],
  contato_atualizado: ["contact.id", "contact.name", "contact.email", "contact.phone", "contact.status"],
  nova_atividade: [
    "activity.id", "activity.type", "activity.title", "activity.due_date",
    "activity.contact_id", "activity.deal_id",
  ],
};

/** Eventos de ENTRADA que o erp-webhook sabe executar: o que o CRM faz com cada um e o exemplo do corpo. */
export const ERP_INBOUND_EVENTS = [
  {
    value: "pedido_faturado",
    label: "Marcar o negócio como ganho",
    example: `{
  "event": "pedido_faturado",
  "pedido_id": "PED-001",
  "cliente_email": "joao@email.com",
  "valor": 15000.00,
  "data": "2026-07-29"
}`,
  },
  {
    value: "estoque_atualizado",
    label: "Atualizar o estoque do produto no catálogo",
    example: `{
  "event": "estoque_atualizado",
  "produto_nome": "Consultoria Estratégica",
  "quantidade": 8
}`,
  },
  {
    value: "cliente_inadimplente",
    label: 'Pôr a tag "Inadimplente" no contato',
    example: `{
  "event": "cliente_inadimplente",
  "cliente_email": "joao@email.com"
}`,
  },
  {
    value: "nova_oportunidade",
    label: "Criar um negócio no funil",
    example: `{
  "event": "nova_oportunidade",
  "titulo": "Renovação anual",
  "valor": 24000.00,
  "cliente_email": "joao@email.com"
}`,
  },
] as const;

/** Tipos de autenticação de saída que levam credencial. */
export const ERP_AUTH_COM_CREDENCIAL = ["bearer", "basic", "api_key"] as const;

/** Campos de credencial que cada tipo exige (o que a erp-outbound lê). */
const CAMPOS_DA_CREDENCIAL: Record<string, string[]> = {
  bearer: ["token"],
  basic: ["username", "password"],
  api_key: ["header", "token"],
};

/** A URL de saída do ERP só aceita https: a credencial não pode ir em texto aberto. */
export function urlDeSaidaValida(url: string): boolean {
  const limpa = url.trim();
  if (!limpa) return true;
  try {
    const u = new URL(limpa);
    return u.protocol === "https:" && !!u.hostname;
  } catch {
    return false;
  }
}

/** Já há credencial salva para esse tipo (a tela não lê o valor, só o tipo gravado). */
export function credencialSalva(tipoGravado: string | null | undefined, tipoNaTela: string): boolean {
  return tipoNaTela === tipoGravado && (ERP_AUTH_COM_CREDENCIAL as readonly string[]).includes(tipoNaTela);
}

/**
 * O que vai no salvar para a credencial. A tela não conhece a credencial salva:
 * sem nada digitado e com o mesmo tipo, nada vai (o banco mantém a salva).
 * Devolve `erro` quando a credencial nova está incompleta.
 */
export function credencialParaSalvar(
  tipoGravado: string | null | undefined,
  tipoNaTela: string,
  digitado: Record<string, string>,
): { patch: { outbound_auth_config?: Record<string, string> }; erro?: string } {
  const campos = CAMPOS_DA_CREDENCIAL[tipoNaTela];
  if (!campos) return { patch: { outbound_auth_config: {} } };
  // A senha vai como foi digitada (espaço pode ser parte dela); o resto sem espaço nas pontas.
  const preenchidos = Object.fromEntries(
    campos
      .map((c) => [c, c === "password" ? (digitado[c] ?? "") : (digitado[c] ?? "").trim()])
      .filter(([, v]) => v.trim()),
  ) as Record<string, string>;
  if (Object.keys(preenchidos).length === 0 && credencialSalva(tipoGravado, tipoNaTela)) return { patch: {} };
  if (campos.some((c) => !preenchidos[c])) {
    return { patch: {}, erro: "Preencha todos os campos da autenticação do ERP." };
  }
  return { patch: { outbound_auth_config: preenchidos } };
}

export function useErpConfig() {
  const orgId = useOrgId();
  return useQuery({
    queryKey: ["erp-config", orgId],
    enabled: !!orgId,
    queryFn: async (): Promise<ErpConfig | null> => {
      const { data, error } = await supabase
        .from("erp_integration_configs")
        .select(COLUNAS_ERP)
        .eq("org_id", orgId!)
        .maybeSingle();
      if (error) throw error;
      return data ?? null;
    },
  });
}

export function useSaveErpConfig() {
  const orgId = useOrgId();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (patch: ErpConfigPatch) => {
      if (!orgId) throw new Error("Organização não carregada. Recarregue a página.");
      // Sem upsert: o ON CONFLICT DO UPDATE lê o excluded.outbound_auth_config, e
      // o authenticated não tem SELECT nessa coluna (migration 20261120180000).
      // Atualiza a linha da empresa e, se ela ainda não existe, insere.
      const linha = { ...patch, updated_at: new Date().toISOString() };
      const atualizar = async () => {
        const { data, error } = await supabase
          .from("erp_integration_configs")
          .update(linha)
          .eq("org_id", orgId)
          .select("id");
        if (error) throw error;
        return !!data?.length;
      };
      if (await atualizar()) return;
      const { error: erroInsert } = await supabase.from("erp_integration_configs").insert({ org_id: orgId, ...linha });
      if (!erroInsert) return;
      // 23505: outra aba (ou o interruptor da tela) gravou a linha primeiro. Atualiza ela.
      if (erroInsert.code !== "23505") throw erroInsert;
      if (!(await atualizar())) throw erroInsert;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["erp-config", orgId] }),
  });
}

/** Gera um novo token de entrada: o anterior deixa de funcionar na hora. */
export function useRegenerateErpToken() {
  const save = useSaveErpConfig();
  return useMutation({
    mutationFn: async () => {
      const token = `sk_erp_${crypto.randomUUID().replace(/-/g, "")}`;
      await save.mutateAsync({ inbound_token: token });
      return token;
    },
  });
}

export function useErpLogs() {
  const orgId = useOrgId();
  return useQuery({
    queryKey: ["erp-logs", orgId],
    enabled: !!orgId,
    queryFn: async (): Promise<ErpLog[]> => {
      const { data, error } = await supabase
        .from("erp_webhook_logs")
        .select("*")
        .eq("org_id", orgId!)
        .order("created_at", { ascending: false })
        .limit(30);
      if (error) throw error;
      return data ?? [];
    },
  });
}

/** Botão "Testar": pede à erp-outbound um envio imediato de payload de teste. */
export function useTestErpConnection() {
  return useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.functions.invoke("erp-outbound", {
        body: { test: true },
      });
      if (error) throw await erroDeFunction(error, "Não foi possível testar a conexão.");
      if (data?.error) throw new Error(data.error);
    },
  });
}
