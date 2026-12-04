// Verifica as credenciais da WhatsApp Business Platform (Meta) e registra a instância.
//
// Só admin da org. Confere o phone_number_id contra a Graph API com o
// access_token informado E que o número pertence ao WABA informado
// (GET /{waba}/phone_numbers); só então persiste em `meta_configs`. O
// access_token e o App Secret ficam no banco e nunca voltam ao navegador
// (as colunas de segredo não são legíveis pelo cliente).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { usuarioAtivo } from "../_shared/usuario.ts";
import { GRAPH_API } from "../_shared/canal.ts";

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

    // Só admin configura o canal da org: um membro comum não pode trocar o
    // token/App Secret do número nem registrar um número de um app dele.
    if (!ehAdmin) return json({ error: "Apenas administradores podem configurar a API oficial." }, 403);

    const body = await req.json().catch(() => ({}));
    const phone_number_id: string = String(body.phone_number_id ?? "").trim();
    const business_account_id: string = String(body.business_account_id ?? "").trim();
    const access_token: string = String(body.access_token ?? "").trim();
    const display_name: string = String(body.display_name ?? "").trim().slice(0, 80);
    // Sem o App Secret o meta-webhook não consegue provar que a mensagem veio da
    // Meta e recusa tudo, então ele é obrigatório já na conexão.
    const app_secret: string = (body.app_secret ?? "").trim();

    if (!phone_number_id || !business_account_id || !access_token || !app_secret) {
      return json({ error: "Informe phone_number_id, business_account_id, access_token e App Secret." }, 400);
    }
    // Ids da Meta são numéricos; o que não for, nem chega à Graph API.
    if (!/^\d{5,32}$/.test(phone_number_id) || !/^\d{5,32}$/.test(business_account_id)) {
      return json({ error: "Phone Number ID e Business Account ID são números (copie do painel da Meta, sem espaços)." }, 400);
    }

    const cabecalho = { headers: { Authorization: `Bearer ${access_token}` }, signal: AbortSignal.timeout(10_000) };
    const erroDaMeta = async (resp: Response, padrao: string) => {
      const err = await resp.json().catch(() => ({}));
      return (err?.error?.message as string | undefined) ?? padrao;
    };

    // 1. O token abre o número? (GET /{phone_number_id})
    const verifyResp = await fetch(`${GRAPH_API}/${phone_number_id}?fields=display_phone_number,verified_name`, cabecalho);
    if (!verifyResp.ok) {
      return json({ error: await erroDaMeta(verifyResp, "A Meta recusou o token para esse Phone Number ID.") }, 400);
    }
    const info = await verifyResp.json();
    const phoneNumber: string | null = info?.display_phone_number ?? null;

    // 2. O número pertence ao WABA informado? Sem isto um Business Account ID
    //    errado só explodia depois, na hora de listar templates.
    const wabaResp = await fetch(`${GRAPH_API}/${business_account_id}/phone_numbers?fields=id&limit=200`, cabecalho);
    if (!wabaResp.ok) {
      return json({ error: await erroDaMeta(wabaResp, "A Meta não reconheceu esse Business Account ID com esse token.") }, 400);
    }
    const waba = await wabaResp.json().catch(() => ({}));
    const numerosDoWaba: string[] = Array.isArray(waba?.data) ? waba.data.map((n: { id?: string }) => String(n.id ?? "")) : [];
    if (!numerosDoWaba.includes(phone_number_id)) {
      return json({ error: "Esse Phone Number ID não está no Business Account ID informado. Confira os dois em WhatsApp Manager › Números de telefone." }, 400);
    }

    const record = {
      org_id: orgId,
      phone_number_id,
      business_account_id,
      access_token,
      app_secret,
      phone_number: phoneNumber,
      display_name: display_name || info?.verified_name || "WhatsApp Business",
      status: "connected",
      is_active: true,
      updated_at: new Date().toISOString(),
    };

    const { data: existing } = await admin
      .from("meta_configs")
      .select("id, webhook_verify_token, webhook_verified")
      .eq("org_id", orgId)
      .eq("phone_number_id", phone_number_id)
      .maybeSingle();

    // webhook_verified só vira true quando a Meta chama o GET de verificação
    // com o verify token certo (meta-webhook). Antes era gravado true aqui, sem
    // nenhuma verificação real.
    let saved: { id: string; webhook_verify_token: string; webhook_verified: boolean };
    if (existing?.id) {
      const { data, error } = await admin
        .from("meta_configs").update(record).eq("id", existing.id)
        .select("id, webhook_verify_token, webhook_verified").single();
      if (error) { console.error(`[meta-verify] update: ${error.message}`); return json({ error: "A Meta aceitou, mas a configuração não foi salva. Tente de novo." }, 500); }
      saved = data;
    } else {
      const { data, error } = await admin
        .from("meta_configs")
        .insert({ ...record, webhook_verified: false })
        .select("id, webhook_verify_token, webhook_verified")
        .single();
      if (error) { console.error(`[meta-verify] insert: ${error.message}`); return json({ error: "A Meta aceitou, mas a configuração não foi salva. Tente de novo." }, 500); }
      saved = data;
    }

    return json({
      instance_id: saved.id,
      phone_number: phoneNumber,
      webhook_verify_token: saved.webhook_verify_token,
      webhook_verified: saved.webhook_verified,
    });
  } catch (err) {
    // Detalhe no log; para a tela, o que a pessoa pode fazer.
    console.error("[meta-verify]", err instanceof Error ? err.message : err);
    const expirou = err instanceof Error && err.name === "TimeoutError";
    return json({ error: expirou ? "A Meta demorou demais para responder. Tente de novo." : "Não foi possível verificar a conta Meta agora." }, expirou ? 504 : 500);
  }
});
