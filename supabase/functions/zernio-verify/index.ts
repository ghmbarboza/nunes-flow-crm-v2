// Verifica as credenciais do Zernio e só então as guarda — o par do meta-verify.
//
// A tela salvava api_key + profile_id direto na tabela e só depois registrava
// o webhook: uma chave errada ficava gravada como "active", e o erro aparecia
// num passo que não era o da chave. Aqui a ordem é a honesta: lista as contas
// do perfil com a chave informada (se responde, chave e Profile ID estão
// certos), cadastra o webhook, e só com os dois aceitos grava zernio_configs.
// Nada fica no banco se o Zernio recusou.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { usuarioAtivo } from "../_shared/usuario.ts";
import { novoSecret, registrarWebhook, verificarCredenciais } from "../_shared/zernio.ts";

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

    const body = await req.json().catch(() => ({}));
    const api_key = String(body.api_key ?? "").trim();
    const profile_id = String(body.profile_id ?? "").trim();
    if (!api_key || !profile_id) return json({ error: "Informe a API Key e o Profile ID do Zernio." }, 400);

    // 1. A chave e o perfil, contra o Zernio.
    const credenciais = await verificarCredenciais(fetch, api_key, profile_id);
    if (!credenciais.ok) return json({ error: credenciais.erro }, credenciais.status);

    // 2. O webhook, reaproveitando o secret se a org já tinha um (entregas em
    //    voo continuam válidas).
    const { data: existente } = await admin
      .from("zernio_configs").select("id, webhook_secret").eq("org_id", orgId).maybeSingle();
    const secret = (existente?.webhook_secret as string | null) || novoSecret();
    const url = `${Deno.env.get("SUPABASE_URL")}/functions/v1/zernio-webhook`;
    const webhook = await registrarWebhook(fetch, { api_key, url, secret, profile_id });
    if (!webhook.ok) return json({ error: webhook.erro }, webhook.status);

    // 3. Só agora, com os dois aceitos, a credencial vai para o banco.
    const { error } = await admin
      .from("zernio_configs")
      .upsert(
        { org_id: orgId, api_key, profile_id, status: "active", webhook_secret: secret, updated_at: new Date().toISOString() },
        { onConflict: "org_id" },
      );
    if (error) return json({ error: `O Zernio aceitou, mas a configuração não foi salva: ${error.message}` }, 500);

    return json({ ok: true, contas: credenciais.contas, webhook: { url, atualizado: webhook.atualizado } });
  } catch (err) {
    console.error("[zernio-verify]", err instanceof Error ? err.message : err);
    const expirou = err instanceof Error && err.name === "TimeoutError";
    return json({ error: expirou ? "O Zernio demorou demais para responder. Tente de novo." : "Não foi possível verificar a chave agora." }, expirou ? 504 : 500);
  }
});
