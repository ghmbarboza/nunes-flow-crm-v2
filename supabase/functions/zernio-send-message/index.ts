// Envia uma mensagem por um canal do Zernio e registra em conversation_messages.
//
// O cliente manda conversation_id + content. A função resolve a zernio_config da
// org, o id da conversa no Zernio (provider_conversation_id) e a conta conectada
// do canal (accountId), entrega ao Zernio e grava a mensagem outbound.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { usuarioAtivo } from "../_shared/usuario.ts";
import { TETOS, dentroDosTetos, reservarNoBanco } from "../_shared/limite.ts";
import { registrarEnvioSimulado } from "../_shared/demo.ts";
import { ZERNIO_API, contaDaConversa, zernioAccountIdDaConta } from "../_shared/canal.ts";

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
    // Mesmo teto de texto da Evolution e da Meta.
    if (content.length > 4096) return json({ error: "A mensagem tem mais de 4096 caracteres; divida em duas." }, 400);

    const { data: conversation } = await admin
      .from("conversations")
      .select("id, org_id, channel, provider, provider_conversation_id, channel_account_id, is_demo")
      .eq("id", conversation_id)
      .maybeSingle();
    if (!conversation) return json({ error: "Conversa não encontrada" }, 404);
    // A conversa precisa ser da empresa de quem envia.
    if (conversation.org_id !== orgId) return json({ error: "Sem acesso a esta conversa" }, 403);
    if (conversation.provider !== "zernio") {
      return json({ error: "Esta conversa não é do provedor Zernio." }, 400);
    }

    // Conversa de demonstração: nada vai para o Zernio.
    if (conversation.is_demo) {
      const id = await registrarEnvioSimulado(admin, {
        conversationId: conversation_id,
        orgId: conversation.org_id as string,
        content,
        sentBy: userId,
      });
      return json({ ok: true, simulated: true, provider_message_id: id });
    }

    const zernioConversationId = conversation.provider_conversation_id as string | null;
    if (!zernioConversationId) {
      return json({ error: "Conversa sem id do Zernio (nenhuma mensagem recebida ainda)." }, 400);
    }

    // Teto de envios por pessoa (achado EDGE-CANAIS-2), logo antes de enviar:
    // pedido inválido e conversa de demonstração não gastam vaga.
    const teto = await dentroDosTetos([TETOS.envioMinuto(orgId, userId), TETOS.envioHora(orgId, userId)], reservarNoBanco(admin));
    if (!teto.ok) return json({ error: teto.erro }, teto.status);

    // Qualquer falha depois daqui grava a mensagem como "failed", igual Evolution
    // e Meta. Antes, se a listagem de contas falhava (chave recusada, Zernio fora),
    // o texto digitado pelo atendente sumia sem deixar rastro na conversa.
    const falhar = async (erro: string) => {
      await admin.from("conversation_messages").insert({
        conversation_id, org_id: conversation.org_id, direction: "outbound",
        content, sent_by: userId, type: "text", status: "failed",
      });
      return json({ error: erro }, 400);
    };

    // A resposta sai pela conta (plataforma) em que a conversa entrou.
    const conta = await contaDaConversa(admin, conversation);
    const config = conta?.zernio;
    if (!conta || !config) return falhar("Zernio não configurado para esta organização.");

    // accountId é obrigatório no envio: o da conta ou, para conversa herdada, o
    // da plataforma conectada no profile.
    const accountId = await zernioAccountIdDaConta(conta, conversation.channel as string);
    if (!accountId) {
      return falhar(`Nenhuma conta conectada no Zernio para o canal ${conversation.channel}.`);
    }

    // Entrega ao Zernio.
    // Idempotency-Key: um UUID por resposta (doc), para uma repetição não virar duas mensagens.
    const sendResp = await fetch(`${ZERNIO_API}/inbox/conversations/${encodeURIComponent(zernioConversationId)}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.api_key}`, "Idempotency-Key": crypto.randomUUID() },
      body: JSON.stringify({ accountId, message: content }),
      signal: AbortSignal.timeout(15_000),
    });

    if (!sendResp.ok) {
      const corpo = await sendResp.json().catch(() => ({})) as { error?: string; code?: string };
      console.error(`[zernio-send] ${sendResp.status}: ${corpo.error ?? ""}`);
      return falhar(sendResp.status === 401 ? "O Zernio recusou a API Key salva." : `O Zernio recusou o envio${corpo.error ? `: ${corpo.error}` : ` (${sendResp.status})`}.`);
    }

    const result = await sendResp.json().catch(() => ({}));
    const providerMessageId = result?.data?.messageId ?? null;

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
    if (msgError) {
      console.error(`[zernio-send] enviada mas não gravada (${providerMessageId}): ${msgError.message}`);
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
    console.error("[zernio-send]", err instanceof Error ? err.message : err);
    const expirou = err instanceof Error && err.name === "TimeoutError";
    return json({ error: expirou ? "O Zernio demorou demais para responder. Tente de novo." : "Não foi possível enviar agora." }, expirou ? 504 : 500);
  }
});
