import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { conferirProjeto, MSG_ATENCAO, MSG_PRONTO, type PortasDoTrigger, type RespostaDoTrigger } from "./nucleo.ts";

// Garante a infra do projeto e o trigger de cadastro (as regras e o que a
// resposta pode dizer estão em nucleo.ts). Qualquer visitante chama: a
// resposta é só { ok, message }.

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: RespostaDoTrigger) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// Deu certo uma vez neste isolate: os próximos pedidos não fazem o banco
// trabalhar de novo (qualquer um pode chamar, a cada aba nova).
let prontoNesteIsolate = false;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (prontoNesteIsolate) return json({ ok: true, message: MSG_PRONTO });

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) {
    console.error("[ensure-auth-trigger] faltam SUPABASE_URL ou SUPABASE_SERVICE_ROLE_KEY");
    return json({ ok: false, message: MSG_ATENCAO });
  }

  const admin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const portas: PortasDoTrigger = {
    // A URL vem do ambiente, nunca do navegador. Idempotente: no projeto
    // pronto não cria nada (migration 20260915120000).
    garantirInfra: async () => await admin.rpc("garantir_infra_do_projeto", { p_url: url }),
    garantirTrigger: async () => await admin.rpc("ensure_auth_trigger"),
    corpoDoCadastro: async () => await admin.rpc("get_handle_new_user_def"),
    log: (nivel, mensagem) => (nivel === "erro" ? console.error(mensagem) : console.log(mensagem)),
  };

  const resultado = await conferirProjeto(portas);
  if (resultado.ok) prontoNesteIsolate = true;
  return json(resultado);
});
