import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { usuarioAtivo } from "../_shared/usuario.ts";
import { apagarChave, type PortasApagar, SEGREDO_APAGADO } from "./nucleo.ts";

// Remove a chave de um serviço da empresa (achado OAUTH-2). As regras (só
// admin ativo remove, todo registro da org é desligado, o segredo só é
// sobrescrito quando não é usado em outro lugar) estão em nucleo.ts.

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

/** Erro sem dado: só o código do Postgres. */
const falha = (oQue: string, e: { code?: string } | null) => new Error(`${oQue} (código ${e?.code ?? "sem código"})`);

function portas(admin: SupabaseClient): PortasApagar {
  return {
    segredosDoServico: async (orgId, servico) => {
      const { data, error } = await admin.from("api_keys_registry")
        .select("vault_secret_id")
        .eq("org_id", orgId)
        .eq("service_name", servico);
      if (error) throw falha("leitura dos registros", error);
      return ((data ?? []) as { vault_secret_id: unknown }[])
        .map((l) => l.vault_secret_id)
        .filter((id): id is string => typeof id === "string" && !!id);
    },
    desligar: async (orgId, servico) => {
      const { error } = await admin.from("api_keys_registry")
        .update({ is_active: false, updated_at: new Date().toISOString() })
        .eq("org_id", orgId)
        .eq("service_name", servico);
      if (error) throw falha("desligar os registros", error);
    },
    usoDoSegredo: async (secretId) => {
      const [registros, crm] = await Promise.all([
        admin.from("api_keys_registry").select("org_id, service_name").eq("vault_secret_id", secretId),
        admin.from("crm_connections").select("id", { count: "exact", head: true }).eq("vault_secret_id", secretId),
      ]);
      if (registros.error) throw falha("leitura do uso do segredo", registros.error);
      if (crm.error) throw falha("leitura das conexões de CRM", crm.error);
      return {
        registros: ((registros.data ?? []) as { org_id: unknown; service_name: unknown }[])
          .map((r) => ({ org_id: String(r.org_id ?? ""), service_name: String(r.service_name ?? "") })),
        conexoesCrm: crm.count ?? 0,
      };
    },
    sobrescrever: async (secret_id) => {
      const { error } = await admin.rpc("vault_update_secret", { secret_id, new_secret: SEGREDO_APAGADO });
      if (error) throw falha("sobrescrever o segredo", error);
    },
    registrar: (texto) => console.error(texto),
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );
    const sessao = await usuarioAtivo(req, admin, { exigirAdmin: true });
    if (!sessao.ok) return json({ error: sessao.erro }, sessao.status);

    const entrada = await req.json().catch(() => null);
    const { status, corpo } = await apagarChave(sessao.usuario, entrada, portas(admin));
    return json(corpo, status);
  } catch (e) {
    console.error("delete-api-key: erro inesperado", e instanceof Error ? e.message : e);
    return json({ error: "Não deu para remover a chave. Tente de novo." }, 500);
  }
});
