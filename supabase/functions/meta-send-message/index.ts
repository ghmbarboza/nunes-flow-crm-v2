// Envia uma mensagem de texto pela WhatsApp Cloud API (Meta) e registra em
// conversation_messages. Estrutura idêntica à evolution-send-message, trocando o
// transporte pela Graph API.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { usuarioAtivo } from "../_shared/usuario.ts";
import { TETOS, dentroDosTetos, reservarNoBanco } from "../_shared/limite.ts";
import { registrarEnvioSimulado } from "../_shared/demo.ts";
import { contaDaConversa, GRAPH_VERSION } from "../_shared/canal.ts";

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

    // Só quem está ativo e aprovado na empresa envia (achado EDGE-CANAIS-3).
    const sessao = await usuarioAtivo(req, admin);
    if (!sessao.ok) return json({ error: sessao.erro }, sessao.status);
    const { userId, orgId } = sessao.usuario;

    const { conversation_id, content } = await req.json().catch(() => ({}));
    if (!conversation_id || typeof content !== "string" || !content.trim()) {
      return json({ error: "Informe conversation_id e content." }, 400);
    }
    // Limite do corpo de texto da Cloud API (4096 caracteres).
    if (content.length > 4096) return json({ error: "A mensagem tem mais de 4096 caracteres; divida em duas." }, 400);

    const { data: conversation } = await admin
      .from("conversations")
      .select("id, org_id, phone_number, provider, channel, channel_account_id, is_demo")
      .eq("id", conversation_id)
      .maybeSingle();
    if (!conversation) return json({ error: "Conversa não encontrada" }, 404);

    // A conversa precisa ser da empresa de quem envia.
    if (conversation.org_id !== orgId) return json({ error: "Sem acesso a esta conversa" }, 403);

    // Conversa de demonstração: registra como enviada e para aqui (o número é
    // fictício e a Graph API entregaria para quem quer que ele pertença).
    if (conversation.is_demo) {
      const id = await registrarEnvioSimulado(admin, {
        conversationId: conversation_id,
        orgId: conversation.org_id as string,
        content,
        sentBy: userId,
      });
      return json({ ok: true, simulated: true, provider_message_id: id });
    }

    // Teto de envios por pessoa (achado EDGE-CANAIS-2), logo antes de enviar:
    // pedido inválido e conversa de demonstração não gastam vaga.
    const teto = await dentroDosTetos([TETOS.envioMinuto(orgId, userId), TETOS.envioHora(orgId, userId)], reservarNoBanco(admin));
    if (!teto.ok) return json({ error: teto.erro }, teto.status);

    // A resposta sai pelo número em que a conversa entrou.
    const conta = await contaDaConversa(admin, { ...conversation, provider: "meta_official" });
    const instance = conta?.meta;
    if (!instance) return json({ error: "Nenhuma instância Meta ativa" }, 400);

    const sendResp = await fetch(
      `https://graph.facebook.com/${GRAPH_VERSION}/${instance.phone_number_id}/messages`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${instance.access_token}`,
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: conversation.phone_number,
          type: "text",
          text: { body: content },
        }),
        signal: AbortSignal.timeout(15_000),
      },
    );

    let providerMessageId: string | null = null;
    if (sendResp.ok) {
      const result = await sendResp.json().catch(() => ({}));
      providerMessageId = result?.messages?.[0]?.id ?? null;
    } else {
      // A Meta pede para tratar pelo `code` e `error_data.details`, não pelo
      // título (developers.facebook.com/docs/whatsapp/cloud-api/support/error-codes).
      const err = await sendResp.json().catch(() => ({}));
      const code: number | null = err?.error?.code ?? null;
      const details: string | null = err?.error?.error_data?.details ?? null;
      await admin.from("conversation_messages").insert({
        conversation_id, org_id: conversation.org_id, direction: "outbound",
        content, sent_by: userId, type: "text", status: "failed",
      });
      console.error(`[meta-send] recusado [${sendResp.status}] code=${code}: ${details ?? err?.error?.message ?? ""}`);
      const mensagem = code === 131047
        ? "Passaram mais de 24 horas desde a última mensagem do cliente: envie um template aprovado para reabrir a conversa."
        : code === 131026
        ? "Esse número não recebe mensagens pelo WhatsApp (não existe ou não aceita mensagens de empresas)."
        : (details ?? err?.error?.message ?? "A Meta recusou o envio.");
      return json({ error: mensagem, code, details }, 400);
    }

    const { error: msgError } = await admin.from("conversation_messages").insert({
      conversation_id,
      org_id: conversation.org_id,
      direction: "outbound",
      content,
      sent_by: userId,
      provider_message_id: providerMessageId,
      type: "text",
      status: "sent",
    });
    // A mensagem já saiu: não devolver erro (o agente reenviaria e o cliente
    // receberia duas). Fica o aviso e o log.
    if (msgError) {
      console.error(`[meta-send] enviada mas não gravada (${providerMessageId}): ${msgError.message}`);
      return json({ ok: true, provider_message_id: providerMessageId, warning: "Enviada, mas não ficou registrada no histórico." });
    }

    await admin
      .from("conversations")
      .update({
        last_message_at: new Date().toISOString(),
        last_message_preview: content.slice(0, 120),
        updated_at: new Date().toISOString(),
      })
      .eq("id", conversation_id);

    return json({ ok: true, provider_message_id: providerMessageId });
  } catch (err) {
    console.error("[meta-send]", err instanceof Error ? err.message : err);
    const expirou = err instanceof Error && err.name === "TimeoutError";
    return json({ error: expirou ? "A Meta demorou demais para responder. Tente de novo." : "Não foi possível enviar agora." }, expirou ? 504 : 500);
  }
});
