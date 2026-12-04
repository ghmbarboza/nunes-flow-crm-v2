// Voz (Sprint 12 B13): números, agente de voz e ligações. Chamada pelo front
// com sessão de admin (ligações de saída também por membros).
//
// Ações (POST { action, ... }):
//   status            → agente (sem segredos), números, se as credenciais estão prontas
//   numbers_search    { country?, area_code?, contains? } → números disponíveis no Twilio
//   numbers_buy       { phone_number, label? } → compra no Twilio e importa no ElevenLabs
//   numbers_import    { phone_number, label? } → número que a org já tem no Twilio
//   number_update     { phone_number_id, inbound_behavior?, forward_to?, outbound_enabled?, label? }
//   number_release    { phone_number_id } → apaga no ElevenLabs (mantém no Twilio) e no CRM
//   agent_sync        → cria/atualiza o agente no ElevenLabs com o prompt compilado
//   call_outbound     { contact_id, phone_number_id?, purpose?, instruction? } → liga pela IA
//   call_cancel       { call_id }
//
// api_base só é aceito de admin e quando aponta a integration-sandbox deste
// projeto (_shared/sandbox.ts): membro não troca o endereço da voz da empresa.

import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import {
  ErroVoz, type AgenteVoz, compilarPromptDeVoz, corpoDoAgente, credenciaisVoz, e164, elevenFetch, ferramentasDeVoz, twilioFetch, idNoCaminhoVoz,
} from "../_shared/voz.ts";
import { carregarPolitica } from "../_shared/agenda.ts";
import { usuarioAtivo } from "../_shared/usuario.ts";
import { apiBaseDoPedido } from "../_shared/sandbox.ts";
import { segmento } from "../_shared/caminho.ts";
import { type PortasNumero, gravarNumero, MSG_NUMERO_DE_OUTRA, numeroDeOutraOrg } from "./numero.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// Limites contra abuso (revisão de segurança): sem ligação repetida para quem já está
// sendo chamado e teto de ligações avulsas por usuário e por org numa janela curta.
const JANELA_MIN = 10;
const MAX_LIGACOES_USUARIO = 10;
const MAX_LIGACOES_ORG = 40;

async function limiteDeLigacoes(admin: SupabaseClient, orgId: string, userId: string, contactId: string): Promise<string | null> {
  const desde = new Date(Date.now() - JANELA_MIN * 60_000).toISOString();
  const { count: ativa } = await admin.from("calls").select("id", { count: "exact", head: true }).eq("org_id", orgId).eq("contact_id", contactId).in("status", ["queued", "ringing", "in_progress"]);
  if ((ativa ?? 0) > 0) return "Já existe uma ligação em andamento para este contato.";
  const { count: doUsuario } = await admin.from("calls").select("id", { count: "exact", head: true }).eq("org_id", orgId).eq("created_by", userId).gte("created_at", desde);
  if ((doUsuario ?? 0) >= MAX_LIGACOES_USUARIO) return `Limite de ${MAX_LIGACOES_USUARIO} ligações por pessoa a cada ${JANELA_MIN} minutos.`;
  const { count: daOrg } = await admin.from("calls").select("id", { count: "exact", head: true }).eq("org_id", orgId).eq("direction", "outbound").gte("created_at", desde);
  if ((daOrg ?? 0) >= MAX_LIGACOES_ORG) return `Limite de ${MAX_LIGACOES_ORG} ligações da empresa a cada ${JANELA_MIN} minutos. Use uma campanha.`;
  return null;
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

/** Frase da tela para erro inesperado; o detalhe (que pode trazer dado do banco) fica só no log. */
const MSG_ERRO_VOZ = "Não deu para concluir agora. Tente de novo em instantes.";

/** O `ErroVoz` já traz frase para a tela (credencial, provedor); o resto vira a frase fixa e vai para o log. */
function mensagemPublica(e: unknown): string {
  if (e instanceof ErroVoz) return e.message;
  console.error("[voice] erro inesperado:", e instanceof Error ? e.message : e);
  return MSG_ERRO_VOZ;
}

function webhookUrl(): string {
  return `${Deno.env.get("SUPABASE_URL")}/functions/v1/voice-webhook`;
}

async function agenteDaOrg(admin: SupabaseClient, orgId: string, apiBase: string | null): Promise<AgenteVoz> {
  const { data } = await admin.from("voice_agents").select("*").eq("org_id", orgId).maybeSingle();
  if (data) {
    if (apiBase && data.api_base !== apiBase) await admin.from("voice_agents").update({ api_base: apiBase }).eq("org_id", orgId);
    return { ...(data as AgenteVoz), api_base: apiBase ?? (data.api_base as string | null) };
  }
  const { data: criado, error } = await admin.from("voice_agents").insert({ org_id: orgId, api_base: apiBase }).select("*").single();
  if (error || !criado) {
    if (error) console.error(`[voice] agente não criado (código ${error.code ?? "sem código"}): ${error.message}`);
    throw new ErroVoz(500, "Falha ao criar o agente de voz.");
  }
  return criado as AgenteVoz;
}

function publico(a: AgenteVoz) {
  const { webhook_secret: _s, api_base: _b, ...resto } = a;
  return resto;
}

/** Cria ou atualiza o agente no ElevenLabs. Devolve o id. */
export async function sincronizarAgente(admin: SupabaseClient, orgId: string, agente: AgenteVoz): Promise<string> {
  const cred = await credenciaisVoz(admin, orgId);
  const { prompt, agentName, companyName } = await compilarPromptDeVoz(admin, orgId, agente.prompt_extra);
  const politica = await carregarPolitica(admin, orgId);
  const corpo = corpoDoAgente({
    nome: `${companyName} · ${agentName} (FlowCRM)`, prompt, firstMessage: agente.first_message, voiceId: agente.voice_id, language: agente.language,
    maxDuration: agente.max_duration_seconds, tools: ferramentasDeVoz(webhookUrl(), orgId, agente.webhook_secret, politica.ai_enabled),
    webhookUrl: webhookUrl(), orgId, secret: agente.webhook_secret,
  });
  try {
    let agentId = agente.elevenlabs_agent_id;
    if (agentId) {
      await elevenFetch(cred, agente, `/v1/convai/agents/${idNoCaminhoVoz(agentId)}`, { method: "PATCH", body: JSON.stringify(corpo) });
    } else {
      const r = await elevenFetch(cred, agente, "/v1/convai/agents/create", { method: "POST", body: JSON.stringify(corpo) });
      agentId = String(r.agent_id ?? "");
      if (!agentId) throw new ErroVoz(502, "ElevenLabs não devolveu o id do agente.");
    }
    await admin.from("voice_agents").update({ elevenlabs_agent_id: agentId, synced_at: new Date().toISOString(), last_error: null }).eq("org_id", orgId);
    return agentId;
  } catch (e) {
    await admin.from("voice_agents").update({ last_error: e instanceof Error ? e.message : String(e) }).eq("org_id", orgId);
    throw e;
  }
}

/** O banco para numero.ts: só código do Postgres no erro (a mensagem pode trazer o número). */
function portasDoNumero(admin: SupabaseClient): PortasNumero {
  const erro = (oQue: string, e: { code?: string } | null) => new Error(`${oQue} (código ${e?.code ?? "sem código"})`);
  return {
    async buscar(e164Num) {
      const { data, error } = await admin.from("phone_numbers").select("id, org_id").eq("e164", e164Num).maybeSingle();
      if (error) throw erro("não leu o número", error);
      return data ? { id: String(data.id), org_id: String(data.org_id) } : null;
    },
    async atualizar(id, orgId, campos) {
      const { data, error } = await admin.from("phone_numbers").update(campos).eq("id", id).eq("org_id", orgId).select("id");
      if (error) throw erro("não atualizou o número", error);
      return (data ?? []).length;
    },
    async inserir(linha) {
      const { data, error } = await admin.from("phone_numbers").insert(linha).select("id").single();
      if (error?.code === "23505") return "conflito";
      if (error || !data) throw erro("não gravou o número", error);
      return { id: String(data.id) };
    },
  };
}

/** Importa o número no ElevenLabs (com as credenciais Twilio da org) e liga ao agente. */
async function registrarNumero(admin: SupabaseClient, orgId: string, agente: AgenteVoz, numeroId: string, e164Num: string, label: string | null) {
  const cred = await credenciaisVoz(admin, orgId);
  const agentId = agente.elevenlabs_agent_id ?? await sincronizarAgente(admin, orgId, agente);
  const r = await elevenFetch(cred, agente, "/v1/convai/phone-numbers/create", {
    method: "POST", body: JSON.stringify({ phone_number: e164Num, label: label ?? e164Num, provider: "twilio", sid: cred.twilioSid, token: cred.twilioToken }),
  });
  const phoneId = String(r.phone_number_id ?? "");
  if (!phoneId) throw new ErroVoz(502, "ElevenLabs não devolveu o id do número.");
  await elevenFetch(cred, agente, `/v1/convai/phone-numbers/${phoneId}`, { method: "PATCH", body: JSON.stringify({ agent_id: agentId }) });
  await admin.from("phone_numbers").update({ elevenlabs_phone_number_id: phoneId, status: "active", updated_at: new Date().toISOString() }).eq("id", numeroId);
  return phoneId;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  try {
    // Conta ativa e aprovada de uma empresa; ligações de saída também por membros.
    const sessao = await usuarioAtivo(req, admin);
    if (!sessao.ok) return json({ error: sessao.erro }, sessao.status);
    const { userId, orgId, ehAdmin } = sessao.usuario;

    const body = await req.json().catch(() => ({}));
    const action = String(body.action ?? "");
    // SEG-1: o api_base do pedido só vale (e só é gravado) para admin; o de
    // membro é ignorado antes de qualquer leitura ou gravação do agente.
    const apiBase = apiBaseDoPedido(body.api_base, ehAdmin, Deno.env.get("SUPABASE_URL"));
    const agente = await agenteDaOrg(admin, orgId, apiBase);

    if (action === "status") {
      const { data: numeros } = await admin.from("phone_numbers").select("*").eq("org_id", orgId).order("created_at");
      let credenciais: { ok: boolean; motivo?: string } = { ok: true };
      try { await credenciaisVoz(admin, orgId); } catch (e) { credenciais = { ok: false, motivo: mensagemPublica(e) }; }
      return json({ ok: true, agent: publico(agente), numbers: numeros ?? [], credentials: credenciais, webhook_url: webhookUrl() });
    }

    if (action === "call_outbound") {
      const contactId = String(body.contact_id ?? "");
      const { data: contato } = await admin.from("contacts").select("id, first_name, last_name, whatsapp_phone, phone").eq("id", contactId).eq("org_id", orgId).maybeSingle();
      if (!contato) return json({ error: "Contato não encontrado." }, 404);
      const destino = e164(contato.whatsapp_phone) ?? e164(contato.phone);
      if (!destino) return json({ error: "O contato não tem telefone válido." }, 400);
      const bloqueio = await limiteDeLigacoes(admin, orgId, userId, contato.id);
      if (bloqueio) return json({ error: bloqueio }, 429);
      let q = admin.from("phone_numbers").select("*").eq("org_id", orgId).eq("status", "active").eq("outbound_enabled", true).not("elevenlabs_phone_number_id", "is", null);
      if (typeof body.phone_number_id === "string") q = q.eq("id", body.phone_number_id);
      const { data: numero } = await q.order("created_at").limit(1).maybeSingle();
      if (!numero) return json({ error: "Nenhum número pronto para ligar. Importe um número e conecte ao agente em Voz > Números." }, 400);
      if (!agente.elevenlabs_agent_id) return json({ error: "Sincronize o agente de voz antes de ligar." }, 400);
      const cred = await credenciaisVoz(admin, orgId);
      const purpose = ["sales", "reminder", "no_show", "campaign"].includes(String(body.purpose)) ? String(body.purpose) : "sales";
      const { data: deal } = await admin.from("deals").select("id").eq("org_id", orgId).eq("contact_id", contato.id).eq("status", "open").order("created_at", { ascending: false }).limit(1).maybeSingle();
      const { data: call, error } = await admin.from("calls").insert({
        org_id: orgId, contact_id: contato.id, deal_id: deal?.id ?? null, phone_number_id: numero.id, direction: "outbound", status: "queued",
        from_number: numero.e164, to_number: destino, purpose, created_by: userId, metadata: { instruction: String(body.instruction ?? "").slice(0, 500) || null },
      }).select("id").single();
      if (error || !call) {
        if (error) console.error(`[voice] ligação não registrada (código ${error.code ?? "sem código"}): ${error.message}`);
        return json({ error: "Falha ao registrar a ligação." }, 500);
      }
      const { prompt: _p, agentName, companyName } = await compilarPromptDeVoz(admin, orgId, agente.prompt_extra);
      try {
        const r = await elevenFetch(cred, agente, "/v1/convai/twilio/outbound-call", {
          method: "POST",
          body: JSON.stringify({
            agent_id: agente.elevenlabs_agent_id, agent_phone_number_id: numero.elevenlabs_phone_number_id, to_number: destino,
            conversation_initiation_client_data: {
              dynamic_variables: {
                flowcrm_call_id: call.id, company_name: companyName, agent_name: agentName,
                lead_name: [contato.first_name, contato.last_name].filter(Boolean).join(" ") || "cliente",
                call_purpose: String(body.instruction ?? "").slice(0, 300) || (purpose === "sales" ? "entender a necessidade e oferecer ajuda" : purpose),
              },
            },
          }),
        });
        await admin.from("calls").update({
          status: "ringing", started_at: new Date().toISOString(), provider_call_sid: (r.callSid as string | undefined) ?? null,
          elevenlabs_conversation_id: (r.conversation_id as string | undefined) ?? null,
        }).eq("id", call.id);
        return json({ ok: true, call_id: call.id, conversation_id: r.conversation_id ?? null });
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        await admin.from("calls").update({ status: "failed", ended_at: new Date().toISOString(), metadata: { error: msg } }).eq("id", call.id);
        return json({ error: mensagemPublica(e) }, e instanceof ErroVoz ? e.status : 502);
      }
    }

    if (action === "call_cancel") {
      const { data: call } = await admin.from("calls").select("id, elevenlabs_conversation_id, status").eq("id", String(body.call_id ?? "")).eq("org_id", orgId).maybeSingle();
      if (!call) return json({ error: "Ligação não encontrada." }, 404);
      if (call.elevenlabs_conversation_id) {
        const cred = await credenciaisVoz(admin, orgId);
        // O id vem da linha da ligação: com "." ou "..", não chama o provedor.
        const conversa = segmento(call.elevenlabs_conversation_id);
        if (conversa) await elevenFetch(cred, agente, `/v1/convai/conversations/${conversa}`, { method: "DELETE" }).catch(() => null);
      }
      await admin.from("calls").update({ status: "canceled", ended_at: new Date().toISOString() }).eq("id", call.id);
      return json({ ok: true });
    }

    if (!ehAdmin) return json({ error: "Apenas administradores configuram números e o agente de voz." }, 403);

    if (action === "agent_sync") {
      const agentId = await sincronizarAgente(admin, orgId, agente);
      return json({ ok: true, agent_id: agentId });
    }

    if (action === "numbers_search") {
      const cred = await credenciaisVoz(admin, orgId);
      const pais = String(body.country ?? "BR").toUpperCase().slice(0, 2);
      // Entra no caminho do Twilio: só a sigla de 2 letras (".." subiria um nível).
      if (!/^[A-Z]{2}$/.test(pais)) return json({ error: "País inválido. Use a sigla de 2 letras, como BR." }, 400);
      const params = new URLSearchParams({ VoiceEnabled: "true", PageSize: "20" });
      if (body.area_code) params.set("AreaCode", String(body.area_code));
      if (body.contains) params.set("Contains", String(body.contains));
      const r = await twilioFetch(cred, agente, `/AvailablePhoneNumbers/${pais}/Local.json?${params}`);
      const lista = (r.available_phone_numbers as { phone_number: string; friendly_name?: string; locality?: string; region?: string }[] | undefined) ?? [];
      return json({ ok: true, numbers: lista.map((n) => ({ phone_number: n.phone_number, friendly_name: n.friendly_name ?? n.phone_number, locality: n.locality ?? null, region: n.region ?? null })) });
    }

    if (action === "numbers_buy" || action === "numbers_import") {
      const cred = await credenciaisVoz(admin, orgId);
      const numeroE164 = e164(String(body.phone_number ?? ""));
      if (!numeroE164) return json({ error: "Informe o número no formato internacional (+55...)." }, 400);
      const label = typeof body.label === "string" && body.label.trim() ? body.label.trim().slice(0, 60) : null;
      // S15: número de outra empresa é recusado antes de comprar ou importar no Twilio.
      const portasNumero = portasDoNumero(admin);
      if (await numeroDeOutraOrg(numeroE164, orgId, portasNumero)) return json({ error: MSG_NUMERO_DE_OUTRA }, 409);
      let sid: string | null = null;
      if (action === "numbers_buy") {
        const r = await twilioFetch(cred, agente, "/IncomingPhoneNumbers.json", { method: "POST", form: { PhoneNumber: numeroE164, FriendlyName: label ?? "FlowCRM" } });
        sid = (r.sid as string | undefined) ?? null;
      } else {
        const r = await twilioFetch(cred, agente, `/IncomingPhoneNumbers.json?PhoneNumber=${encodeURIComponent(numeroE164)}`);
        const lista = (r.incoming_phone_numbers as { sid: string }[] | undefined) ?? [];
        if (!lista.length) return json({ error: "Esse número não está na sua conta Twilio." }, 404);
        sid = lista[0].sid;
      }
      // Sem upsert: a linha de um número nunca troca de org (update da própria ou insert).
      const gravado = await gravarNumero(orgId, numeroE164, {
        label, provider: "twilio", twilio_sid: sid, status: "pending", updated_at: new Date().toISOString(),
      }, portasNumero);
      if (!gravado.ok) return json({ error: gravado.erro }, gravado.status);
      const numero = { id: gravado.id };
      try {
        const phoneId = await registrarNumero(admin, orgId, agente, numero.id, numeroE164, label);
        return json({ ok: true, phone_number_id: numero.id, elevenlabs_phone_number_id: phoneId });
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        await admin.from("phone_numbers").update({ status: "error", metadata: { error: msg } }).eq("id", numero.id);
        return json({ error: `Número gravado, mas não conectado ao agente: ${mensagemPublica(e)}`, phone_number_id: numero.id }, 502);
      }
    }

    const numeroId = String(body.phone_number_id ?? "");
    const { data: numero } = numeroId ? await admin.from("phone_numbers").select("*").eq("id", numeroId).eq("org_id", orgId).maybeSingle() : { data: null };
    if (!numero) return json({ error: "Número não encontrado." }, 404);

    if (action === "number_update") {
      const campos: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (["ai_answer", "forward_to_agent", "voicemail"].includes(String(body.inbound_behavior))) campos.inbound_behavior = body.inbound_behavior;
      if (typeof body.forward_to === "string") campos.forward_to = e164(body.forward_to);
      if (typeof body.outbound_enabled === "boolean") campos.outbound_enabled = body.outbound_enabled;
      if (typeof body.label === "string") campos.label = body.label.trim().slice(0, 60) || null;
      const { error } = await admin.from("phone_numbers").update(campos).eq("id", numero.id);
      if (error) {
        console.error(`[voice] número não atualizado (código ${error.code ?? "sem código"}): ${error.message}`);
        return json({ error: "Não deu para salvar o número agora. Tente de novo em instantes." }, 500);
      }
      if (!numero.elevenlabs_phone_number_id && body.reconnect === true) {
        await registrarNumero(admin, orgId, agente, numero.id, numero.e164, numero.label);
      }
      return json({ ok: true });
    }

    if (action === "number_release") {
      if (numero.elevenlabs_phone_number_id) {
        const cred = await credenciaisVoz(admin, orgId);
        const idNumero = segmento(numero.elevenlabs_phone_number_id);
        if (idNumero) await elevenFetch(cred, agente, `/v1/convai/phone-numbers/${idNumero}`, { method: "DELETE" }).catch(() => null);
      }
      await admin.from("phone_numbers").delete().eq("id", numero.id);
      return json({ ok: true });
    }

    return json({ error: "Ação desconhecida." }, 400);
  } catch (err) {
    const status = err instanceof ErroVoz ? (err.status >= 400 && err.status < 500 ? err.status : 502) : 500;
    return json({ error: mensagemPublica(err) }, status);
  }
});
