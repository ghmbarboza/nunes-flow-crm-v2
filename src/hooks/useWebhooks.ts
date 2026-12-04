import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FunctionsHttpError, type SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { erroDeFunction } from "@/integrations/supabase/functionError";
import { useOrgId } from "@/hooks/useOrgId";
import type { Database, Json } from "@/integrations/supabase/types";
import exemploWebhookGenerico from "../../supabase/functions/_shared/receitas/exemplos/webhook-generico.json?raw";
import exemploTinyErp from "../../supabase/functions/_shared/receitas/exemplos/tiny-erp.json?raw";
import exemploHubspot from "../../supabase/functions/_shared/receitas/exemplos/hubspot.json?raw";

/**
 * Módulo Webhooks (Sprint 11): destinos de saída, chaves de entrada e os logs dos
 * dois sentidos. Contrato completo em WEBHOOKS.md; backend em webhook-dispatcher,
 * webhook-inbound e na migration 20260914120000.
 */

// Receitas v1 may be absent from regenerated types on a remixed backend.
// Keep that migration's optional fields local, without editing generated files.
type WebhookTables = Database["public"]["Tables"];
type WithJsonColumn<T extends { Row: object; Insert: object; Update: object }, K extends string> =
  Omit<T, "Row" | "Insert" | "Update"> & {
    Row: T["Row"] & Partial<Record<K, Json>>;
    Insert: T["Insert"] & Partial<Record<K, Json>>;
    Update: T["Update"] & Partial<Record<K, Json>>;
  };
type WebhookDatabase = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Tables"> & {
    Tables: Omit<WebhookTables, "webhook_endpoints" | "webhook_deliveries"> & {
      webhook_endpoints: WithJsonColumn<WebhookTables["webhook_endpoints"], "recipe">;
      webhook_deliveries: WithJsonColumn<WebhookTables["webhook_deliveries"], "trace">;
    };
  };
};
const webhookClient = supabase as SupabaseClient<WebhookDatabase>;

export type WebhookEndpoint = WebhookDatabase["public"]["Tables"]["webhook_endpoints"]["Row"];
export type WebhookDelivery = WebhookDatabase["public"]["Tables"]["webhook_deliveries"]["Row"];
export type WebhookInboundKey = Database["public"]["Tables"]["webhook_inbound_keys"]["Row"];
export type WebhookInboundLog = Database["public"]["Tables"]["webhook_inbound_logs"]["Row"];

/** Eventos que os triggers de banco produzem. `*` assina todos. */
export const WEBHOOK_EVENTOS_SAIDA = [
  { value: "contact.created", label: "Contato criado" },
  { value: "contact.updated", label: "Contato atualizado" },
  { value: "deal.created", label: "Negócio criado" },
  { value: "deal.stage_changed", label: "Negócio mudou de etapa" },
  { value: "deal.won", label: "Negócio ganho" },
  { value: "deal.lost", label: "Negócio perdido" },
  { value: "activity.created", label: "Atividade criada" },
  { value: "message.received", label: "Mensagem recebida" },
  { value: "message.sent", label: "Mensagem enviada (equipe, IA ou API)" },
  { value: "conversation.started", label: "Conversa iniciada" },
  { value: "conversation.handoff", label: "Conversa transferida para humano" },
  { value: "deal.assigned", label: "Negócio atribuído" },
  { value: "nps.submitted", label: "NPS respondido" },
] as const;

/** Ações e eventos que o webhook-inbound entende, com exemplo para quem integra. */
export const WEBHOOK_ACOES_ENTRADA = [
  {
    value: "lead.created",
    label: "Lead novo: cria (ou completa) o contato e abre um negócio",
    example: `{
  "event": "lead.created",
  "data": { "name": "Maria Souza", "email": "maria@empresa.com", "phone": "11999998888", "company": "Empresa X" }
}`,
  },
  {
    value: "contact.upsert",
    label: "Cria ou atualiza um contato (por e-mail ou telefone)",
    example: `{
  "action": "contact.upsert",
  "data": { "email": "maria@empresa.com", "first_name": "Maria", "tags": ["Cliente"] }
}`,
  },
  {
    value: "deal.update",
    label: "Atualiza o negócio aberto do contato (etapa, valor, status)",
    example: `{
  "action": "deal.update",
  "data": { "contact": { "email": "maria@empresa.com" }, "stage": "Proposta", "value": 4500 }
}`,
  },
  {
    value: "contract.signed",
    label: "Contrato assinado: registra nota e marca o negócio como ganho",
    example: `{
  "event": "contract.signed",
  "data": { "document": { "title": "Contrato 2026" }, "signer": { "email": "maria@empresa.com" } }
}`,
  },
  {
    value: "payment.confirmed",
    label: "Pagamento confirmado: nota com o valor e negócio ganho",
    example: `{
  "event": "payment.confirmed",
  "data": { "amount": 1250.9, "customer": { "email": "maria@empresa.com" } }
}`,
  },
  {
    value: "appointment.scheduled",
    label: "Reunião agendada: cria a atividade ligada ao negócio",
    example: `{
  "event": "appointment.scheduled",
  "data": { "title": "Demo", "start_time": "2026-09-20T14:00:00-03:00", "contact": { "email": "maria@empresa.com" } }
}`,
  },
  {
    value: "nps.submitted",
    label: "NPS ou feedback: nota com a resposta e tag Detrator/Promotor",
    example: `{
  "event": "nps.submitted",
  "data": { "score": 9, "comment": "Atendimento ótimo", "email": "maria@empresa.com" }
}`,
  },
] as const;

export function useWebhookEndpoints() {
  const orgId = useOrgId();
  return useQuery({
    queryKey: ["webhook-endpoints", orgId],
    enabled: !!orgId,
    queryFn: async (): Promise<WebhookEndpoint[]> => {
      const { data, error } = await supabase
        .from("webhook_endpoints").select("*").eq("org_id", orgId!).order("created_at");
      if (error) throw error;
      return data ?? [];
    },
  });
}

/**
 * Formato do corpo entregue. "painel_preditivo" converte para o que o Painel
 * Preditivo de Metas espera (supabase/functions/_shared/painelPreditivo.ts).
 * "receita" executa a receita gravada no destino (RECEITAS.md): qualquer API
 * documentada, sem código novo por destino.
 */
export type WebhookFormato = "flowcrm" | "painel_preditivo" | "receita";

/** Eventos que o Painel Preditivo usa; espelho de EVENTOS_PAINEL (conferido em teste). */
export const WEBHOOK_EVENTOS_PAINEL = ["deal.created", "deal.stage_changed", "deal.won"];

/** Receitas de exemplo do repositório (supabase/functions/_shared/receitas/exemplos), como texto para o editor. */
export const RECEITAS_EXEMPLOS: { value: string; label: string; json: string }[] = [
  { value: "webhook-generico", label: "Webhook genérico (sem autenticação)", json: exemploWebhookGenerico },
  { value: "tiny-erp", label: "Tiny ERP (chave na query, três passos)", json: exemploTinyErp },
  { value: "hubspot", label: "HubSpot (OAuth2 com refresh token)", json: exemploHubspot },
];

/** Lê a receita do editor: JSON válido, com `eventos` e, se houver, `base_url` ou uma URL absoluta no primeiro passo. */
export function lerReceitaDoEditor(texto: string): { receita: Record<string, unknown>; eventos: string[]; url: string } {
  let receita: unknown;
  try {
    receita = JSON.parse(texto);
  } catch {
    throw new Error("A receita não é um JSON válido. Confira vírgulas e aspas; o botão Validar mostra onde está o problema.");
  }
  if (!receita || typeof receita !== "object" || Array.isArray(receita)) throw new Error("A receita precisa ser um objeto JSON.");
  const r = receita as Record<string, unknown>;
  const eventosObj = r.eventos;
  const eventos = eventosObj && typeof eventosObj === "object" ? Object.keys(eventosObj as object) : [];
  if (eventos.length === 0) throw new Error("A receita precisa de pelo menos um evento em `eventos`.");
  // A coluna url continua obrigatória: guarda a base da API (ou a URL do primeiro passo) só para exibição.
  let url = typeof r.base_url === "string" ? r.base_url : "";
  if (!url) {
    const primeiro = (eventosObj as Record<string, unknown[]>)[eventos[0]]?.[0] as { url?: unknown } | undefined;
    if (primeiro && typeof primeiro.url === "string" && /^https:\/\//i.test(primeiro.url)) url = primeiro.url;
  }
  if (!url) throw new Error("Informe `base_url` na receita (ou uma URL absoluta no primeiro passo).");
  return { receita: r, eventos, url };
}

/**
 * A URL de um destino FlowCRM ou Painel: só https, como o servidor exige
 * (SEG-8). Avisar aqui poupa o admin de descobrir só no "Testar". Devolve a
 * mensagem do erro, ou null se a URL serve.
 */
export function erroDaUrlDoDestino(url: string): string | null {
  const texto = url.trim();
  if (!/^https:\/\//i.test(texto)) return "A URL precisa começar com https://.";
  try {
    new URL(texto);
  } catch {
    return "A URL não é válida. Confira o endereço.";
  }
  return null;
}

export interface EndpointInput {
  id?: string;
  name: string;
  url: string;
  events: string[];
  format: WebhookFormato;
  is_active: boolean;
  /** Formato receita: o JSON da receita como texto, do jeito que está no editor. */
  recipe?: string;
}

export function useSaveWebhookEndpoint() {
  const orgId = useOrgId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: EndpointInput) => {
      if (!orgId) throw new Error("Organização não carregada. Recarregue a página.");
      if (!input.name.trim()) throw new Error("Dê um nome ao destino (ex.: a solução que vai receber).");
      let url = input.url.trim();
      let events = input.events;
      let recipe: Record<string, unknown> | null = null;
      if (input.format === "receita") {
        // Na receita os eventos são os que ela sabe entregar e a URL vem dela.
        const lida = lerReceitaDoEditor(input.recipe ?? "");
        recipe = lida.receita;
        events = lida.eventos;
        url = lida.url;
      } else {
        const erroUrl = erroDaUrlDoDestino(url);
        if (erroUrl) throw new Error(erroUrl);
        // Formato do painel só entrega negócios: evento de outro tipo nunca sairia.
        events = input.format === "painel_preditivo"
          ? input.events.filter((e) => WEBHOOK_EVENTOS_PAINEL.includes(e))
          : input.events;
      }
      if (events.length === 0) throw new Error("Escolha pelo menos um evento.");
      const campos = {
        name: input.name.trim(), url, events, format: input.format, recipe: recipe as Json,
        is_active: input.is_active, updated_at: new Date().toISOString(),
      };
      // Devolve o id: o Studio de integração cria o destino desativado, testa
      // por ele e só depois ativa.
      if (input.id) {
        const { error } = await webhookClient.from("webhook_endpoints").update(campos).eq("id", input.id);
        if (error) throw error;
        return { id: input.id };
      }
      const { data, error } = await webhookClient.from("webhook_endpoints").insert({ ...campos, org_id: orgId }).select("id").single();
      if (error) throw error;
      return { id: (data as { id: string }).id };
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["webhook-endpoints", orgId] }),
  });
}

export function useDeleteWebhookEndpoint() {
  const orgId = useOrgId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("webhook_endpoints").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["webhook-endpoints", orgId] }),
  });
}

/** Troca o secret: o destino precisa atualizar a verificação na hora. */
export function useRegenerateWebhookSecret() {
  const orgId = useOrgId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const secret = (crypto.randomUUID() + crypto.randomUUID()).replace(/-/g, "");
      const { error } = await supabase.from("webhook_endpoints").update({ secret, updated_at: new Date().toISOString() }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["webhook-endpoints", orgId] }),
  });
}

export function useWebhookDeliveries(endpointId: string | null) {
  return useQuery({
    queryKey: ["webhook-deliveries", endpointId],
    enabled: !!endpointId,
    refetchInterval: 15_000,
    queryFn: async (): Promise<WebhookDelivery[]> => {
      const { data, error } = await supabase
        .from("webhook_deliveries").select("*").eq("endpoint_id", endpointId!)
        .order("created_at", { ascending: false }).limit(30);
      if (error) throw error;
      return data ?? [];
    },
  });
}

async function chamarDispatcher<T = { ok: true; status_code: number }>(body: object, padrao: string): Promise<T> {
  const { data, error } = await supabase.functions.invoke("webhook-dispatcher", { body });
  if (error) throw await erroDeFunction(error, padrao);
  if (data?.error) throw new Error(data.error);
  return data as T;
}

/** Passo do trace de uma entrega por receita (webhook_deliveries.trace), sem secrets. */
export interface TracePassoReceita {
  id: string;
  pulado?: true;
  metodo?: string;
  url?: string;
  status?: number | null;
  ms?: number;
  resposta?: string | null;
  captura?: Record<string, unknown>;
  tratamento?: string;
  erro?: string | null;
  /** Só no passo que falhou depois de a requisição sair: o corpo enviado, mascarado e cortado em 4096 caracteres. */
  corpo?: string;
  /** O relógio da execução (ISO), o mesmo em todos os passos. */
  agora?: string;
}

export interface ResultadoTeste {
  ok: true;
  status_code: number | null;
  resposta?: string | null;
  trace?: TracePassoReceita[];
}

export function useTestWebhookEndpoint() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (endpointId: string) =>
      chamarDispatcher<ResultadoTeste>({ action: "test", endpoint_id: endpointId }, "O destino não aceitou o teste."),
    onSettled: (_d, _e, endpointId) => queryClient.invalidateQueries({ queryKey: ["webhook-deliveries", endpointId] }),
  });
}

export interface PreviaPassoReceita {
  id: string;
  metodo: string;
  url: string;
  headers: Record<string, string>;
  corpo: string | null;
  quando: string | null;
  observacao?: string;
}

/** Um passo reconstruído de uma entrega que já saiu (action "reconstruir"). */
export interface PassoEnviado extends PreviaPassoReceita {
  situacao: "enviado" | "pulado" | "nao_enviado";
}

/**
 * O que foi enviado numa entrega, remontado sob demanda pelo dispatcher (versão
 * da receita + payload + capturas do trace), sem enviar nada e sem o Vault.
 * `exato: false`: a versão da receita da entrega não ficou guardada (envio
 * anterior ao registro de versões, ou a gravação falhou) e ela foi montada com
 * a receita de hoje.
 */
export type EnvioReconstruido =
  | {
    ok: true;
    exato: boolean;
    formato: WebhookFormato;
    evento: string;
    autenticacao: string;
    passos: PassoEnviado[];
    trace: TracePassoReceita[];
  }
  | { ok: false; erro: string };

export type PreviaReceita =
  | { ok: true; evento: string; autenticacao: string; passos: PreviaPassoReceita[] }
  | { ok: false; erros: string[] };

/**
 * Valida a receita do editor e monta as requisições do evento de teste sem
 * enviar nada e sem ler o Vault (action "preview" do webhook-dispatcher).
 */
export function usePreviewReceita() {
  return useMutation({
    mutationFn: async (texto: string): Promise<PreviaReceita> => {
      let receita: unknown;
      try {
        receita = JSON.parse(texto);
      } catch {
        return { ok: false, erros: ["A receita não é um JSON válido. Confira vírgulas, aspas e chaves."] };
      }
      return chamarDispatcher<PreviaReceita>({ action: "preview", recipe: receita }, "Não foi possível validar a receita.");
    },
  });
}

/**
 * Grava no Vault o valor do segredo que a receita referencia pelo nome
 * (auth.segredo), pelo mesmo caminho das outras credenciais (store-api-key).
 */
export function useSalvarSegredoReceita() {
  const orgId = useOrgId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ servico, valor }: { servico: string; valor: string }) => {
      const { data, error } = await supabase.functions.invoke("store-api-key", {
        body: { service_name: servico, api_key: valor.trim(), label: `receita: ${servico}` },
      });
      if (error) throw await erroDeFunction(error, "Não foi possível salvar o segredo.");
      if (!data?.success) throw new Error(data?.error ?? "Não foi possível salvar o segredo.");
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["org-api-keys-lote", orgId] });
      queryClient.invalidateQueries({ queryKey: ["org-api-key", orgId] });
    },
  });
}

/**
 * Remonta as requisições de uma entrega que já saiu (action "reconstruir" do
 * webhook-dispatcher). Só busca com o diálogo aberto (`deliveryId` não nulo).
 * `versao` (o `updated_at` e as tentativas da entrega) entra na chave: depois de
 * um reenvio ou de uma nova tentativa, reabrir monta de novo.
 * A recusa do dispatcher (403, 404, `{ ok: false }`, sessão vencida) volta como
 * `{ ok: false, erro }`, porque tentar de novo não ajuda; rede e servidor (5xx)
 * voltam como erro, para o "Tentar de novo".
 */
export function useReconstruirEntrega(deliveryId: string | null, versao?: string | null) {
  return useQuery({
    queryKey: ["webhook-envio", deliveryId, versao ?? null],
    enabled: !!deliveryId,
    retry: false,
    staleTime: 60_000,
    queryFn: async (): Promise<EnvioReconstruido> => {
      const { data, error } = await supabase.functions.invoke("webhook-dispatcher", {
        body: { action: "reconstruir", delivery_id: deliveryId },
      });
      if (error) {
        const recusa = await recusaDoDispatcher(error);
        if (recusa) return { ok: false, erro: recusa };
        throw await erroDeFunction(error, "Não deu para montar o envio. Tente de novo.");
      }
      if (typeof data?.error === "string" && data.error.trim()) return { ok: false, erro: data.error.trim() };
      return data as EnvioReconstruido;
    },
  });
}

/**
 * Resposta 4xx da function (menos 408 e 429): a mensagem que o dispatcher deu
 * ("Apenas administradores.", "Entrega não encontrada."). `null` quando é rede,
 * servidor ou um 4xx sem mensagem legível.
 */
async function recusaDoDispatcher(error: unknown): Promise<string | null> {
  if (!(error instanceof FunctionsHttpError)) return null;
  const resp = error.context as Response | undefined;
  const status = resp?.status ?? 0;
  if (status < 400 || status >= 500 || status === 408 || status === 429) return null;
  if (status === 401) return "Sua sessão expirou. Recarregue a página e entre de novo.";
  const corpo = typeof resp?.clone === "function" ? await resp.clone().json().catch(() => null) : null;
  const mensagem = (corpo as { error?: unknown } | null)?.error;
  return typeof mensagem === "string" && mensagem.trim() ? mensagem.trim() : null;
}

export function useRedeliverWebhook() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (delivery: { id: string; endpoint_id: string }) =>
      chamarDispatcher({ action: "redeliver", delivery_id: delivery.id }, "O reenvio falhou."),
    onSettled: (_d, _e, delivery) => queryClient.invalidateQueries({ queryKey: ["webhook-deliveries", delivery.endpoint_id] }),
  });
}

export function useWebhookInboundKeys() {
  const orgId = useOrgId();
  return useQuery({
    queryKey: ["webhook-keys", orgId],
    enabled: !!orgId,
    queryFn: async (): Promise<WebhookInboundKey[]> => {
      const { data, error } = await supabase
        .from("webhook_inbound_keys").select("*").eq("org_id", orgId!).order("created_at");
      if (error) throw error;
      return data ?? [];
    },
  });
}

/** Devolve a chave inteira: é a única vez que ela existe fora do banco (lá fica o hash). */
export function useCreateWebhookKey() {
  const orgId = useOrgId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (name: string): Promise<{ id: string; key: string }> => {
      const { data, error } = await supabase.rpc("criar_chave_webhook", { p_name: name });
      if (error) throw error;
      return data as { id: string; key: string };
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["webhook-keys", orgId] }),
  });
}

export function useSetWebhookKeyActive() {
  const orgId = useOrgId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ativa }: { id: string; ativa: boolean }) => {
      const { error } = await supabase.from("webhook_inbound_keys").update({ is_active: ativa }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["webhook-keys", orgId] }),
  });
}

export function useWebhookInboundLogs() {
  const orgId = useOrgId();
  return useQuery({
    queryKey: ["webhook-inbound-logs", orgId],
    enabled: !!orgId,
    refetchInterval: 15_000,
    queryFn: async (): Promise<WebhookInboundLog[]> => {
      const { data, error } = await supabase
        .from("webhook_inbound_logs").select("*").eq("org_id", orgId!)
        .order("created_at", { ascending: false }).limit(30);
      if (error) throw error;
      return data ?? [];
    },
  });
}
