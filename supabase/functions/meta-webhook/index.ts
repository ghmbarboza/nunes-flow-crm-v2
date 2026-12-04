// Webhook público da WhatsApp Cloud API (Meta).
//
// GET  → verificação do webhook (hub.challenge) contra o verify token da
//        organização (meta_configs.webhook_verify_token, exibido no setup).
// POST → o que a Meta manda sobre um número: mensagens recebidas, status das
//        enviadas (sent/delivered/read/failed) e erros de conta. Resolve a
//        instância pelo phone_number_id, confere a assinatura X-Hub-Signature-256
//        com o App Secret dessa instância, e só então grava.
//
// Regras da Meta que este arquivo cumpre (developers.facebook.com/docs/graph-api/webhooks):
// - responder 200 rápido: contato, conversa e mensagem são gravados em linha
//   (rápido); download de mídia, transcrição, lead score e IA vão para depois
//   da resposta (EdgeRuntime.waitUntil);
// - reentregas por até 36 h com o MESMO id de mensagem: dedup por
//   provider_message_id antes de gravar (mensagemJaRegistrada);
// - assinatura: HMAC-SHA256 do corpo BRUTO com o App Secret, comparação em
//   tempo constante, nada gravado antes de bater.
//
// Antes o GET dependia de um secret de ambiente que nunca foi cadastrado (a
// verificação no painel da Meta falhava sempre) e o POST aceitava qualquer corpo.
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { hmacSha256Hex, iguais } from "../_shared/seguranca.ts";
import { mensagemJaRegistrada, obterOuCriarContatoWhatsapp, obterOuCriarConversa } from "../_shared/conversa.ts";
import { garantirNegocioAberto } from "../_shared/negocio.ts";
import { GRAPH_API } from "../_shared/canal.ts";
import {
  baixarBinario, extensaoDeAudio, resolverChaveElevenLabs, salvarAudioNoBucket, salvarMidiaNoBucket, transcreverAudio,
} from "../_shared/audio.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

function ok(body: unknown = { received: true }) {
  return new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
}

/** Roda depois do 200: o runtime segura a function até a promessa terminar. */
function depoisDaResposta(tarefa: Promise<unknown>): Promise<unknown> {
  const runtime = (globalThis as { EdgeRuntime?: { waitUntil: (p: Promise<unknown>) => void } }).EdgeRuntime;
  if (runtime?.waitUntil) {
    runtime.waitUntil(tarefa);
    return Promise.resolve();
  }
  return tarefa;
}

/**
 * Resolve e baixa uma mídia da Graph API: primeiro o GET do id devolve a URL
 * temporária (vale 5 minutos), depois o download exige o mesmo access token.
 */
async function baixarMidiaMeta(
  mediaId: string,
  accessToken: string,
): Promise<{ bytes: Uint8Array; mimetype: string } | null> {
  try {
    const metaResp = await fetch(`${GRAPH_API}/${mediaId}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(15_000),
    });
    if (!metaResp.ok) {
      console.error(`[meta] mídia ${mediaId} não resolvida [${metaResp.status}]: ${(await metaResp.text()).slice(0, 300)}`);
      return null;
    }
    const meta = await metaResp.json().catch(() => ({}));
    if (!meta?.url) {
      console.error(`[meta] mídia ${mediaId} sem url no retorno.`);
      return null;
    }
    const baixado = await baixarBinario(meta.url as string, {
      Authorization: `Bearer ${accessToken}`,
    });
    if (!baixado) return null;
    return { bytes: baixado.bytes, mimetype: (meta.mime_type as string) ?? baixado.mimetype };
  } catch (err) {
    console.error("[meta] falha ao baixar mídia:", err instanceof Error ? err.message : err);
    return null;
  }
}

function triggerAI(conversationId: string): Promise<unknown> {
  return fetch(`${SUPABASE_URL}/functions/v1/ai-reply`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${SERVICE_KEY}`,
      apikey: SERVICE_KEY,
    },
    body: JSON.stringify({ conversation_id: conversationId }),
  }).catch(() => {});
}

// ---------------------------------------------------------------------------
// O que cada tipo de mensagem da Meta vira no CRM.
// Doc: developers.facebook.com/docs/whatsapp/cloud-api/webhooks/payload-examples
// ---------------------------------------------------------------------------

type TipoMidia = "image" | "video" | "document";
const MIDIAS: Record<string, { tipo: TipoMidia; pasta: string; rotulo: string; ext: string }> = {
  image: { tipo: "image", pasta: "imagem", rotulo: "📷 Foto", ext: "jpg" },
  video: { tipo: "video", pasta: "video", rotulo: "🎥 Vídeo", ext: "mp4" },
  document: { tipo: "document", pasta: "documento", rotulo: "📎 Documento", ext: "bin" },
  sticker: { tipo: "image", pasta: "figurinha", rotulo: "🈁 Figurinha", ext: "webp" },
};

interface Lida {
  /** Texto que entra em `content` (legenda, texto, descrição). */
  texto: string;
  /** Tipo gravado em conversation_messages.type. */
  tipo: "text" | "audio" | TipoMidia;
  /** Id da mídia na Graph API, quando há arquivo para baixar. */
  mediaId: string | null;
  pasta?: string;
  ext?: string;
  nomeArquivo?: string;
  /** Prévia para a lista de conversas. */
  preview: string;
}

/** Null = não é uma mensagem a registrar (reação, tipo desconhecido sem conteúdo). */
// deno-lint-ignore no-explicit-any
function lerMensagem(msg: any): Lida | null {
  const tipo: string = msg.type ?? "";
  if (tipo === "text" || tipo === "button" || tipo === "interactive") {
    const texto: string = msg.text?.body ?? msg.button?.text ??
      msg.interactive?.list_reply?.title ?? msg.interactive?.button_reply?.title ?? "";
    return texto ? { texto, tipo: "text", mediaId: null, preview: texto.slice(0, 120) } : null;
  }
  if (tipo === "audio") {
    const id = msg.audio?.id ?? null;
    return id ? { texto: "", tipo: "audio", mediaId: id, preview: "🎤 Áudio" } : null;
  }
  if (tipo in MIDIAS) {
    const m = MIDIAS[tipo];
    const no = msg[tipo] ?? {};
    const legenda: string = no.caption ?? "";
    const nome = tipo === "document" ? String(no.filename ?? "").replace(/[^\w.-]/g, "_") : "";
    return {
      texto: legenda,
      tipo: m.tipo,
      mediaId: no.id ?? null,
      pasta: m.pasta,
      ext: m.ext,
      nomeArquivo: nome,
      preview: legenda ? `${m.rotulo} ${legenda}`.slice(0, 120) : m.rotulo,
    };
  }
  if (tipo === "location") {
    const l = msg.location ?? {};
    const partes = [l.name, l.address].filter(Boolean).join(" — ");
    const texto = `📍 ${partes || "Localização"} (${l.latitude}, ${l.longitude}) https://maps.google.com/?q=${l.latitude},${l.longitude}`;
    return { texto, tipo: "text", mediaId: null, preview: `📍 ${partes || "Localização"}`.slice(0, 120) };
  }
  if (tipo === "contacts") {
    const linhas = (msg.contacts ?? []).map((c: { name?: { formatted_name?: string }; phones?: { phone?: string }[] }) =>
      [c.name?.formatted_name, c.phones?.[0]?.phone].filter(Boolean).join(" · ")
    ).filter(Boolean);
    const texto = `👤 Contato: ${linhas.join("; ") || "sem dados"}`;
    return { texto, tipo: "text", mediaId: null, preview: texto.slice(0, 120) };
  }
  if (tipo === "unsupported") {
    // A Meta avisa que o cliente mandou algo que a Cloud API não entrega
    // (erro 131051). Fica o registro para a conversa não parecer muda.
    const texto = "⚠️ O cliente enviou um conteúdo que o WhatsApp Business não entrega por aqui (ex.: enquete ou figurinha animada). Peça para mandar como texto ou foto.";
    return { texto, tipo: "text", mediaId: null, preview: "⚠️ Conteúdo não suportado" };
  }
  // reaction, order, system etc.: nada a mostrar.
  return null;
}

type Admin = SupabaseClient;

/** Status das mensagens enviadas: nunca regride (read não volta a delivered). */
const ORDEM_STATUS: Record<string, number> = { sent: 1, delivered: 2, read: 3, played: 3, failed: 9 };

// deno-lint-ignore no-explicit-any
async function aplicarStatus(admin: Admin, orgId: string, statuses: any[]) {
  for (const s of statuses) {
    const pmid: string = s.id ?? "";
    const novo: string = s.status ?? "";
    if (!pmid || !(novo in ORDEM_STATUS)) continue;
    const { data: atual } = await admin
      .from("conversation_messages").select("id, status").eq("org_id", orgId).eq("provider_message_id", pmid).limit(1).maybeSingle();
    if (!atual) continue;
    const statusGravado = novo === "played" ? "read" : novo;
    if ((ORDEM_STATUS[atual.status as string] ?? 0) >= ORDEM_STATUS[novo] && atual.status !== statusGravado) continue;
    await admin.from("conversation_messages").update({ status: statusGravado }).eq("id", atual.id);
    if (novo === "failed") {
      // Motivo pelo código da Meta (ex.: 131047 janela de 24 h, 131026 número sem WhatsApp).
      for (const e of s.errors ?? []) {
        console.error(`[meta] mensagem ${pmid} falhou: ${e.code} ${e.title ?? ""} — ${e.error_data?.details ?? e.message ?? ""}`);
      }
    }
  }
}

interface Instancia { id: string; org_id: string; access_token: string; app_secret: string | null }

/** O trabalho lento de uma mensagem, depois do 200: mídia, transcrição, lead score, IA. */
async function completarMensagem(
  admin: Admin,
  instance: Instancia,
  ctx: { orgId: string; conversationId: string; mensagemId: string; contactId: string | null; conversaNova: boolean; statusConversa: string },
  lida: Lida,
) {
  let transcricao: string | null = null;
  if (lida.mediaId) {
    const midia = await baixarMidiaMeta(lida.mediaId, instance.access_token);
    if (midia) {
      if (lida.tipo === "audio") {
        const mediaPath = await salvarAudioNoBucket(
          admin, ctx.orgId, ctx.conversationId, midia.bytes,
          `${Date.now()}.${extensaoDeAudio(midia.mimetype)}`, midia.mimetype,
        );
        transcricao = await transcreverAudio(midia.bytes, midia.mimetype, await resolverChaveElevenLabs(admin, ctx.orgId));
        await admin.from("conversation_messages").update({ media_url: mediaPath, content: transcricao }).eq("id", ctx.mensagemId);
        if (transcricao) {
          await admin.from("conversations").update({ last_message_preview: transcricao.slice(0, 120) }).eq("id", ctx.conversationId);
        }
      } else {
        const nome = lida.nomeArquivo || `${Date.now()}.${lida.ext}`;
        const mediaPath = await salvarMidiaNoBucket(
          admin, ctx.orgId, ctx.conversationId, lida.pasta!, midia.bytes, `${Date.now()}-${nome}`, midia.mimetype,
        );
        if (mediaPath) await admin.from("conversation_messages").update({ media_url: mediaPath }).eq("id", ctx.mensagemId);
      }
    }
  }

  // Lead scoring por canal. Sem regra ativa a função não faz nada.
  if (ctx.contactId) {
    if (ctx.conversaNova) {
      await admin.rpc("apply_lead_score", { p_org: ctx.orgId, p_contact: ctx.contactId, p_event: "conversation_started", p_channel: "whatsapp" });
    }
    await admin.rpc("apply_lead_score", { p_org: ctx.orgId, p_contact: ctx.contactId, p_event: "message_received", p_channel: "whatsapp" });
  }

  // Áudio sem transcrição não dispara a IA: não há texto para ela ler.
  const temTexto = lida.tipo === "audio" ? !!transcricao : !!lida.texto || lida.tipo !== "text";
  if (ctx.statusConversa === "ai_active" && temTexto) await triggerAI(ctx.conversationId);
}

Deno.serve(async (req) => {
  const url = new URL(req.url);

  const admin = createClient(SUPABASE_URL, SERVICE_KEY);

  // Verificação do webhook.
  if (req.method === "GET") {
    const mode = url.searchParams.get("hub.mode");
    const token = url.searchParams.get("hub.verify_token");
    const challenge = url.searchParams.get("hub.challenge");
    if (mode === "subscribe" && token) {
      const { data: dono } = await admin
        .from("meta_configs").select("id").eq("webhook_verify_token", token).limit(1).maybeSingle();
      if (dono) {
        await admin.from("meta_configs").update({ webhook_verified: true }).eq("id", dono.id);
        return new Response(challenge ?? "", { status: 200 });
      }
    }
    return new Response("Forbidden", { status: 403 });
  }

  if (req.method !== "POST") return ok();

  const rawBody = await req.text();
  // deno-lint-ignore no-explicit-any
  let body: any;
  try { body = JSON.parse(rawBody); } catch { return ok({ ignored: "corpo inválido" }); }

  // A Meta assina o corpo inteiro com o App Secret. Cada App Secret é checado
  // uma vez por requisição, mesmo com várias mensagens no mesmo corpo.
  const assinatura = (req.headers.get("X-Hub-Signature-256") ?? "").replace(/^sha256=/, "");
  const conferidas = new Map<string, boolean>();
  const assinaturaValida = async (appSecret: string | null) => {
    if (!appSecret || !assinatura) return false;
    if (!conferidas.has(appSecret)) {
      conferidas.set(appSecret, iguais(assinatura, await hmacSha256Hex(appSecret, rawBody)));
    }
    return conferidas.get(appSecret)!;
  };

  const pendentes: Promise<unknown>[] = [];

  // Estrutura: entry[].changes[].value.{ metadata.phone_number_id, contacts, messages, statuses, errors }
  for (const entry of body.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const value = change.value ?? {};
      const phoneNumberId: string = value.metadata?.phone_number_id ?? "";
      const messages = value.messages ?? [];
      const statuses = value.statuses ?? [];
      const erros = value.errors ?? [];
      if (!phoneNumberId || (messages.length === 0 && statuses.length === 0 && erros.length === 0)) continue;

      // Número desligado em Configurações não recebe: 200 e nada gravado.
      // `limit(1)` em vez de maybeSingle puro: um phone_number_id repetido em
      // duas orgs não pode derrubar a entrega (fica o log).
      const { data: instancias, error: erroInst } = await admin
        .from("meta_configs")
        .select("id, org_id, access_token, app_secret, is_active")
        .eq("phone_number_id", phoneNumberId)
        .order("created_at", { ascending: false })
        .limit(2);
      if (erroInst) {
        console.error(`[meta] não deu para achar o número ${phoneNumberId}: ${erroInst.message}`);
        return new Response(JSON.stringify({ error: "falha ao resolver o número" }), { status: 500, headers: { "Content-Type": "application/json" } });
      }
      if ((instancias?.length ?? 0) > 1) console.error(`[meta] phone_number_id ${phoneNumberId} cadastrado em mais de uma organização; usando o mais recente`);
      const instance = instancias?.[0] as (Instancia & { is_active: boolean }) | undefined;
      if (!instance) continue;
      if (!(await assinaturaValida(instance.app_secret))) {
        console.error(
          `[meta] assinatura ${instance.app_secret ? "inválida" : "sem App Secret cadastrado"} ` +
          `para o número ${phoneNumberId}; evento descartado`,
        );
        return new Response(JSON.stringify({ error: "Assinatura inválida" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (!instance.is_active) continue;

      const orgId = instance.org_id;

      // Erros de conta/app (não ligados a uma mensagem): só o log explica depois
      // por que nada chega.
      for (const e of erros) {
        console.error(`[meta] erro no número ${phoneNumberId}: ${e.code} ${e.title ?? ""} — ${e.error_data?.details ?? e.message ?? ""}`);
      }
      if (statuses.length > 0) await aplicarStatus(admin, orgId, statuses);
      if (messages.length === 0) continue;

      const profileName = value.contacts?.[0]?.profile?.name ?? null;
      // Conta de canal deste número: a conversa nasce ligada a ela (ver _shared/canal.ts).
      const { data: contaRow } = await admin
        .from("channel_accounts").select("id").eq("meta_config_id", instance.id).maybeSingle();
      const contaId = (contaRow?.id as string | undefined) ?? null;

      for (const msg of messages) {
        const phone: string = msg.from ?? "";
        const lida = lerMensagem(msg);
        if (!phone || !lida) continue;
        // Reentrega da Meta (mesmo id): já está no inbox.
        if (await mensagemJaRegistrada(admin, orgId, msg.id ?? null)) continue;

        // Contato e conversa, à prova de rajada (ver _shared/conversa.ts).
        const contato = await obterOuCriarContatoWhatsapp(admin, orgId, phone, {
          first_name: profileName ?? phone,
          status: "lead",
          source: "whatsapp",
        });
        const contactId = contato?.id ?? null;

        const conversa = await obterOuCriarConversa(admin, { org_id: orgId, phone_number: phone, channel: "whatsapp", channel_account_id: contaId, provider: "meta_official" }, async () => {
          // Distribuição por canal: pré-atribui um agente elegível (round-robin) ou null.
          const { data: assignedTo } = await admin.rpc("pick_agent_for_channel", {
            p_org: orgId,
            p_channel: "whatsapp",
          });
          return {
            contact_id: contactId,
            provider: "meta_official",
            status: "ai_active",
            assigned_to: assignedTo ?? null,
            last_message_at: new Date().toISOString(),
            last_message_preview: lida.preview,
            unread_count: 1,
          };
        });
        // Sem conversa não há onde gravar: 500 faz a Meta reentregar, em vez de
        // 200 com a mensagem perdida (a dedup acima evita duplicar o que já entrou).
        if (!conversa) {
          return new Response(JSON.stringify({ error: "falha ao registrar a conversa" }), {
            status: 500,
            headers: { "Content-Type": "application/json" },
          });
        }
        const conversationId = conversa.id;
        if (conversa.criada) {
          // Conversa nova entra no funil, como no Evolution: sem isto o lead da
          // API oficial conversava com a IA e o funil seguia vazio.
          const dealId = await garantirNegocioAberto(
            admin, orgId, contactId, `Atendimento WhatsApp — ${profileName ?? phone}`,
          );
          if (dealId) {
            await admin.from("conversations").update({ deal_id: dealId }).eq("id", conversationId);
          }
        } else {
          await admin
            .from("conversations")
            .update({
              contact_id: contactId,
              last_message_at: new Date().toISOString(),
              last_message_preview: lida.preview,
              unread_count: conversa.unread_count + 1,
              updated_at: new Date().toISOString(),
            })
            .eq("id", conversationId);
        }

        // A mensagem entra já (texto, legenda ou vazio); mídia e transcrição
        // chegam depois da resposta. Falha de download nunca descarta a mensagem.
        const { data: inserida, error: erroMsg } = await admin.from("conversation_messages").insert({
          conversation_id: conversationId,
          org_id: orgId,
          direction: "inbound",
          content: lida.texto || null,
          provider_message_id: msg.id ?? null,
          type: lida.tipo,
          status: "received",
        }).select("id").single();
        if (erroMsg || !inserida) {
          console.error(`[meta] falha ao gravar a mensagem ${msg.id ?? "?"}: ${erroMsg?.message ?? "sem retorno"}`);
          return new Response(JSON.stringify({ error: "falha ao gravar a mensagem" }), { status: 500, headers: { "Content-Type": "application/json" } });
        }

        pendentes.push(completarMensagem(admin, instance, {
          orgId, conversationId, mensagemId: inserida.id as string, contactId,
          conversaNova: conversa.criada, statusConversa: conversa.status,
        }, lida));
      }
    }
  }

  // 200 agora; o lento segue rodando (ou, sem EdgeRuntime, termina antes de responder).
  await depoisDaResposta(Promise.allSettled(pendentes));
  return ok();
});
