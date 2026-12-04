// Volta do OAuth hospedado do Nylas, no desenho D-14 da conexao-oauth (SEG-9).
// O state foi gravado pela ação connect da function calendar (10 min) com a
// org, a pessoa e a origem do app.
//
//   GET  ?code&state  (o Nylas volta para cá, sem sessão)
//        → só lê o estado (não apaga, não troca o code) e redireciona (302)
//          para {app_origin}/settings/agenda com calendar_code e
//          calendar_state (ou calendar_error=cancelado|estado_invalido).
//          Estado desconhecido, ou origem fora do endereço do app: uma frase
//          em texto puro (cada caso com a sua).
//   POST { action: "finalizar", code, state }  (sessão de quem começou)
//        → gasta o estado (uso único), troca o code, grava
//          calendar_integrations e responde { ok: true } | { ok: false, error }.
//
// A origem da volta segue a regra da conexao-oauth: o endereço gravado na
// cópia (RPC app_url) ou a lista APP_ORIGENS_PERMITIDAS.
//
// A regra fica em nucleo.ts (testado no vitest). Code e grant nunca vão para log.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { credenciaisNylas, trocarCode } from "../_shared/nylas.ts";
import { apiBaseDaSandbox } from "../_shared/sandbox.ts";
import { configOrigens, origemPermitida } from "../_shared/conexaoOauth.ts";
import { enderecoDoApp } from "../_shared/enderecoApp.ts";
import { usuarioAtivo } from "../_shared/usuario.ts";
import { type EstadoCalendario, FORMATO_STATE, TEXTO_ESTADO_INVALIDO, finalizar, processarVolta } from "./nucleo.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const semCache = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
// Texto puro: o Supabase não serve HTML pelo domínio padrão, e as tags apareceriam.
const texto = (corpo: string, status: number) =>
  new Response(corpo, { status, headers: { ...semCache, "Content-Type": "text/plain; charset=utf-8" } });
const COLUNAS_ESTADO = "state, org_id, user_id, app_origin, api_base, created_at";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, ...semCache, "Content-Type": "application/json" } });
}

const env = (nome: string) => Deno.env.get(nome);
const registrar = (m: string) => console.error(`calendar-oauth-callback: ${m}`);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  // -------------------------------------------------------------------------
  // Volta do Nylas (GET): só lê o estado e redireciona.
  // -------------------------------------------------------------------------
  if (req.method === "GET") {
    try {
      const resposta = await processarVolta(new URL(req.url).searchParams, {
        agoraMs: Date.now(),
        lerEstado: async (state) => {
          if (!FORMATO_STATE.test(state)) return null;
          const { data, error } = await admin.from("calendar_oauth_states").select(COLUNAS_ESTADO).eq("state", state).maybeSingle();
          if (error) registrar("falha ao ler o estado");
          return (data as EstadoCalendario | null) ?? null;
        },
        origemDaVolta: async (bruta) => origemPermitida(bruta, await configOrigens(env, () => enderecoDoApp(admin, null))),
      });
      if (resposta.tipo === "redirecionar") {
        return new Response(null, { status: 302, headers: { ...semCache, Location: resposta.location } });
      }
      return texto(resposta.texto, resposta.status);
    } catch {
      registrar("erro inesperado na volta");
      return texto(TEXTO_ESTADO_INVALIDO, 500);
    }
  }

  if (req.method !== "POST") return json({ ok: false, error: "Método não aceito." }, 405);
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  if (body?.action !== "finalizar") return json({ ok: false, error: "Ação desconhecida." }, 400);

  // -------------------------------------------------------------------------
  // Fim (POST action "finalizar"): sessão de quem começou.
  // -------------------------------------------------------------------------
  try {
    const resposta = await finalizar({ code: body.code, state: body.state }, {
      sessao: () => usuarioAtivo(req, admin),
      consumirEstado: async ({ state, userId, orgId }) => {
        // Apaga e devolve numa operação só, só se for desta pessoa e desta org.
        const { data, error } = await admin.from("calendar_oauth_states").delete()
          .eq("state", state).eq("user_id", userId).eq("org_id", orgId).select(COLUNAS_ESTADO);
        if (error) registrar("falha ao apagar o estado");
        if (error || !Array.isArray(data) || data.length !== 1) return null;
        return data[0] as EstadoCalendario;
      },
      credenciais: (orgId) => credenciaisNylas(admin, orgId),
      // Só a sandbox deste projeto, com a URL normalizada (a mesma regra da hora de chamar).
      apiBase: (estado) => apiBaseDaSandbox(estado.api_base, Deno.env.get("SUPABASE_URL")),
      redirectUri: `${Deno.env.get("SUPABASE_URL")}/functions/v1/calendar-oauth-callback`,
      trocarCode,
      gravar: async (linha) => {
        const { error } = await admin.from("calendar_integrations").upsert(linha, { onConflict: "user_id,provider" });
        if (error) registrar(`não gravou a integração (código ${error.code ?? "sem código"})`);
        return !error;
      },
      agoraMs: Date.now(),
      registrar,
    });
    return json(resposta.corpo, resposta.status);
  } catch {
    registrar("erro inesperado ao finalizar");
    return json({ ok: false, error: "Não deu para terminar a conexão do calendário. Tente de novo." }, 500);
  }
});
