import { createClient, SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { modeloDaTarefa } from "../_shared/ai.ts";
import { conferirChaveAnthropic } from "../_shared/chaveAnthropic.ts";
import { usuarioAtivo } from "../_shared/usuario.ts";
import { faixaDoId, guardarChave, type PortasGuardar } from "./nucleo.ts";

// Guarda uma chave no cofre (Vault) e registra em api_keys_registry. As regras
// (só admin ativo guarda, chave de conexão só da própria org, a chave da
// Anthropic conferida antes de guardar, um só registro ativo por org e
// serviço) estão em nucleo.ts.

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

function portas(admin: SupabaseClient): PortasGuardar {
  return {
    conexaoDaOrg: async (orgId, servico) => {
      const faixa = faixaDoId(servico);
      if (!faixa) return false;
      // `servico` já passou pelo formato conexao_<8 hex>: seguro dentro do or().
      const { data, error } = await admin.from("ferramentas_da_empresa")
        .select("id")
        .eq("org_id", orgId)
        .or(`segredo.eq.${servico},and(id.gte.${faixa.de},id.lte.${faixa.ate})`)
        .limit(1);
      if (error) {
        console.error(`store-api-key: falha ao conferir a conexão (${error.code ?? "sem código"})`);
        throw new Error("leitura");
      }
      return Array.isArray(data) && data.length > 0;
    },
    // O teste é com o modelo das respostas aos clientes: é nele que a chave precisa funcionar.
    conferirChaveDeIA: (valor) => conferirChaveAnthropic(valor, { fetch, modelo: modeloDaTarefa("anthropic", "chat") }),
    gravarNoCofre: async ({ nome, valor, descricao }) => {
      const { data, error } = await admin.rpc("create_secret", {
        new_secret: valor,
        new_name: nome,
        new_description: descricao,
      });
      return { id: data ? (data as unknown as string) : null, erro: error?.message ?? null };
    },
    registrar: async (r) => {
      const { error } = await admin.from("api_keys_registry").upsert({
        ...r,
        is_active: true,
        updated_at: new Date().toISOString(),
      }, { onConflict: "user_id,service_name" });
      if (error) console.error(`store-api-key: falha ao registrar a chave (${error.code ?? "sem código"})`);
      return !error;
    },
    zerarConferencia: async (orgId, servico) => {
      const faixa = faixaDoId(servico);
      if (!faixa) return false;
      // Mesmo filtro do conexaoDaOrg (servico já passou pelo formato).
      const { data, error } = await admin.from("ferramentas_da_empresa")
        .update({ conferida_em: null })
        .eq("org_id", orgId)
        .or(`segredo.eq.${servico},and(id.gte.${faixa.de},id.lte.${faixa.ate})`)
        .select("id");
      if (error) console.error(`store-api-key: falha ao zerar a conferência da conexão (${error.code ?? "sem código"})`);
      return !error && Array.isArray(data) && data.length > 0;
    },
    desativarOutros: async ({ org_id, service_name, user_id }) => {
      const { error } = await admin.from("api_keys_registry")
        .update({ is_active: false, updated_at: new Date().toISOString() })
        .eq("org_id", org_id).eq("service_name", service_name).neq("user_id", user_id);
      if (error) console.error(`store-api-key: falha ao desativar a chave anterior (${error.code ?? "sem código"})`);
      return !error;
    },
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );
    // Ativo, aprovado e com org; o núcleo confere o admin (com a mensagem própria).
    const sessao = await usuarioAtivo(req, admin);
    if (!sessao.ok) return json({ error: sessao.erro }, sessao.status);

    const entrada = await req.json().catch(() => null);
    const { status, corpo } = await guardarChave(sessao.usuario, entrada, portas(admin));
    return json(corpo, status);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Erro" }, 500);
  }
});
