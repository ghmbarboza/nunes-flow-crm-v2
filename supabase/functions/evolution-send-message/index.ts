// Envia uma mensagem de texto pela Evolution API e registra em conversation_messages.
//
// O cliente manda apenas conversation_id + content. A função resolve a instância
// Evolution da org, entrega ao servidor e grava a mensagem outbound. A conversa
// tem seu preview/última mensagem atualizados.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { usuarioAtivo } from "../_shared/usuario.ts";
import { TETOS, dentroDosTetos, reservarNoBanco } from "../_shared/limite.ts";
import { registrarEnvioSimulado } from "../_shared/demo.ts";
import { TEMPO_CONTROLE_MS, erroDoServidor, rotaDaInstancia } from "../_shared/evolution.ts";
import { contaDaConversa } from "../_shared/canal.ts";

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
    if (content.length > 4096) return json({ error: "A mensagem tem mais de 4096 caracteres; divida em duas." }, 400);

    const { data: conversation } = await admin
      .from("conversations")
      .select("id, org_id, phone_number, provider, channel, channel_account_id, is_demo")
      .eq("id", conversation_id)
      .maybeSingle();
    if (!conversation) return json({ error: "Conversa não encontrada" }, 404);

    // A conversa precisa ser da empresa de quem envia.
    if (conversation.org_id !== orgId) return json({ error: "Sem acesso a esta conversa" }, 403);

    // Conversa de demonstração: registra como enviada e para aqui. O número é
    // fictício — mandar de verdade poderia acertar um desconhecido.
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

    // A resposta sai pela instância (número) em que a conversa entrou.
    const conta = await contaDaConversa(admin, { ...conversation, provider: "evolution" });
    const instance = conta?.evolution;
    if (!instance) return json({ error: "Nenhuma instância Evolution ativa" }, 400);

    // Entrega ao servidor Evolution.
    const sendResp = await fetch(rotaDaInstancia(instance.server_url, "/message/sendText", instance.instance_name), {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: instance.api_key },
      body: JSON.stringify({ number: conversation.phone_number, text: content }),
      signal: AbortSignal.timeout(TEMPO_CONTROLE_MS),
    });

    let providerMessageId: string | null = null;
    let status = "sent";
    if (sendResp.ok) {
      const result = await sendResp.json().catch(() => ({}));
      providerMessageId = result?.key?.id ?? null;
    } else {
      console.error(`[evolution-send] sendText ${sendResp.status}: ${(await sendResp.text()).slice(0, 300)}`);
      status = "failed";
      // Ainda registramos como falha para o agente ver que não saiu.
      await admin.from("conversation_messages").insert({
        conversation_id, org_id: conversation.org_id, direction: "outbound",
        content, sent_by: userId, type: "text", status: "failed",
      });
      const e = erroDoServidor("enviar a mensagem", sendResp.status);
      return json({ error: e.erro }, e.http);
    }

    const { error: msgError } = await admin.from("conversation_messages").insert({
      conversation_id,
      org_id: conversation.org_id,
      direction: "outbound",
      content,
      sent_by: userId,
      provider_message_id: providerMessageId,
      type: "text",
      status,
    });
    // A mensagem já saiu: devolver erro faria o agente reenviar (o cliente
    // receberia duas). Fica o aviso e o log.
    if (msgError) {
      console.error(`[evolution-send] enviada mas não gravada (${providerMessageId}): ${msgError.message}`);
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
    console.error("[evolution-send]", err instanceof Error ? err.message : err);
    const expirou = err instanceof Error && err.name === "TimeoutError";
    return json({ error: expirou ? "O servidor Evolution não respondeu a tempo. Tente de novo." : "Não foi possível enviar agora." }, expirou ? 504 : 500);
  }
});
