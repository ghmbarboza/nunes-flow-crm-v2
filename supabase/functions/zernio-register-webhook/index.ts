// Cadastra (ou atualiza) no Zernio o webhook que traz as mensagens para o CRM,
// com a credencial já salva da org (reparo de uma configuração existente).
//
// POR QUE ISSO EXISTE: a tela do Zernio salvava api_key + profile_id, mas nunca
// mostrava nem registrava a URL do zernio-webhook. Sem ela o Zernio não avisa o
// CRM de nada: os canais apareciam conectados e nenhuma mensagem chegava.
//
// A primeira conexão passa pelo zernio-verify, que valida a chave e registra o
// webhook ANTES de gravar qualquer coisa. Aqui o fluxo é o mesmo, para uma
// config que já existe: gera (ou reaproveita) o secret da org e cadastra ou
// atualiza o webhook (_shared/zernio.ts). API: https://docs.zernio.com/webhooks
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { usuarioAtivo } from "../_shared/usuario.ts";
import { novoSecret, registrarWebhook } from "../_shared/zernio.ts";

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

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // Só quem está ativo e aprovado na empresa segue (achado EDGE-CANAIS-3).
    const sessao = await usuarioAtivo(req, admin);
    if (!sessao.ok) return json({ error: sessao.erro }, sessao.status);
    const { orgId, ehAdmin } = sessao.usuario;

    if (!ehAdmin) return json({ error: "Apenas administradores podem configurar o Zernio." }, 403);

    const { data: config } = await admin
      .from("zernio_configs")
      .select("id, api_key, profile_id, webhook_secret")
      .eq("org_id", orgId)
      .maybeSingle();
    if (!config) return json({ error: "Zernio não configurado para esta organização." }, 400);

    const secret = (config.webhook_secret as string | null) || novoSecret();
    const url = `${Deno.env.get("SUPABASE_URL")}/functions/v1/zernio-webhook`;
    const webhook = await registrarWebhook(fetch, { api_key: config.api_key as string, url, secret, profile_id: String(config.profile_id ?? "") });
    if (!webhook.ok) return json({ error: webhook.erro }, webhook.status);

    // O secret só é gravado depois que o Zernio aceitou: gravar antes deixaria o
    // CRM exigindo uma assinatura que o Zernio não conhece.
    const { error } = await admin
      .from("zernio_configs")
      .update({ webhook_secret: secret, updated_at: new Date().toISOString() })
      .eq("id", config.id);
    if (error) return json({ error: `Webhook criado, mas o secret não foi salvo: ${error.message}` }, 500);

    return json({ ok: true, url, atualizado: webhook.atualizado });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : "Erro inesperado" }, 500);
  }
});
