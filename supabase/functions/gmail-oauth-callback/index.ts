// Volta do OAuth do Google (Gmail), no desenho D-14 da conexao-oauth (SEG-9).
//
//   GET  ?code&state  (o Google volta para cá, sem sessão)
//        → não troca o code: confere o state assinado (gmail-auth-url) e
//          redireciona (302) para {app_origin}{redirect_path} com gmail_code e
//          gmail_state (ou email_error=cancelado, se a pessoa negou). State
//          inválido ou vencido, ou origem fora do endereço do app: uma frase
//          em texto puro (cada caso com a sua).
//   POST { action: "finalizar", code, state }  (sessão de quem começou)
//        → { ok: true, email } | { ok: false, error } (400, 403, 502...)
//
// A origem da volta segue a regra da conexao-oauth: o endereço gravado na
// cópia (RPC app_url) ou a lista APP_ORIGENS_PERMITIDAS. Uma origem qualquer
// no state levaria o code de outra pessoa para um site de quem começou, que
// finalizaria com a própria sessão.
//
// A regra fica em nucleo.ts (testado no vitest). Code e token nunca vão para log.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { lerEstado, resolverCredenciaisGoogle } from "../_shared/google.ts";
import { configOrigens, origemPermitida } from "../_shared/conexaoOauth.ts";
import { enderecoDoApp } from "../_shared/enderecoApp.ts";
import { usuarioAtivo } from "../_shared/usuario.ts";
import { revogarNoGoogle } from "../_shared/gmailTokens.ts";
import {
  CAMPOS_DESCONECTADO, TEXTO_ESTADO_INVALIDO, URL_TOKEN_GOOGLE, URL_USERINFO_GOOGLE, finalizar, processarVolta,
} from "./nucleo.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const semCache = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
// Texto puro: o Supabase não serve HTML pelo domínio padrão, e as tags apareceriam.
const texto = (corpo: string, status: number) =>
  new Response(corpo, { status, headers: { ...semCache, "Content-Type": "text/plain; charset=utf-8" } });

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, ...semCache, "Content-Type": "application/json" } });
}

const env = (nome: string) => Deno.env.get(nome);
const registrar = (m: string) => console.error(`gmail-oauth-callback: ${m}`);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  // -------------------------------------------------------------------------
  // Volta do Google (GET): só lê o state e redireciona.
  // -------------------------------------------------------------------------
  if (req.method === "GET") {
    try {
      const resposta = await processarVolta(new URL(req.url).searchParams, {
        lerEstado,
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
      lerEstado,
      credenciais: (orgId) => resolverCredenciaisGoogle(admin, orgId),
      redirectUri: `${Deno.env.get("SUPABASE_URL")}/functions/v1/gmail-oauth-callback`,
      trocarCode: async ({ code, clientId, clientSecret, redirectUri }) => {
        const resp = await fetch(URL_TOKEN_GOOGLE, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: "authorization_code" }),
        });
        if (!resp.ok) {
          registrar(`o Google respondeu ${resp.status} na troca`);
          return null;
        }
        const t = await resp.json().catch(() => ({})) as Record<string, unknown>;
        if (typeof t.access_token !== "string" || !t.access_token) return null;
        return {
          access_token: t.access_token,
          refresh_token: typeof t.refresh_token === "string" ? t.refresh_token : null,
          expires_in: typeof t.expires_in === "number" ? t.expires_in : null,
        };
      },
      emailDaConta: async (accessToken) => {
        const resp = await fetch(URL_USERINFO_GOOGLE, { headers: { Authorization: `Bearer ${accessToken}` } });
        const info = await resp.json().catch(() => ({})) as { email?: unknown };
        return typeof info.email === "string" ? info.email : "";
      },
      linhasDoUsuario: async (userId, orgId) => {
        const { data, error } = await admin.from("email_connections").select("id, email, is_active, access_token, refresh_token")
          .eq("user_id", userId).eq("org_id", orgId);
        if (error) {
          registrar(`não leu as contas antigas (código ${error.code ?? "sem código"})`);
          return null;
        }
        return data ?? [];
      },
      revogar: (token) => revogarNoGoogle(token),
      // Desativar e reativar mexem só nas linhas da pessoa na empresa, pelos ids lidos antes.
      desativar: async (userId, orgId, ids) => {
        const { error } = await admin.from("email_connections").update({ is_active: false })
          .eq("user_id", userId).eq("org_id", orgId).in("id", ids);
        if (error) registrar(`não desativou as contas antigas (código ${error.code ?? "sem código"})`);
        return !error;
      },
      reativar: async (userId, orgId, ids) => {
        const { error } = await admin.from("email_connections").update({ is_active: true })
          .eq("user_id", userId).eq("org_id", orgId).in("id", ids);
        if (error) registrar(`não reativou as contas antigas (código ${error.code ?? "sem código"})`);
        return !error;
      },
      // Caixas ativas de colegas da mesma empresa: essas não são revogadas no Google.
      emailsDeOutros: async (userId, orgId) => {
        const { data, error } = await admin.from("email_connections").select("email")
          .eq("org_id", orgId).eq("is_active", true).neq("user_id", userId);
        if (error) {
          registrar(`não leu as contas dos colegas (código ${error.code ?? "sem código"})`);
          return null;
        }
        return (data ?? []).map((l: { email: string | null }) => l.email ?? "");
      },
      // Todas as linhas da pessoa na empresa, menos a nova (gravada antes).
      apagarTokens: async (userId, orgId, menosId) => {
        const { error } = await admin.from("email_connections").update(CAMPOS_DESCONECTADO)
          .eq("user_id", userId).eq("org_id", orgId).neq("id", menosId);
        if (error) registrar(`não apagou os tokens antigos (código ${error.code ?? "sem código"})`);
        return !error;
      },
      gravar: async (linha) => {
        const { data, error } = await admin.from("email_connections").insert(linha).select("id").single();
        if (error) registrar(`não gravou a conexão (código ${error.code ?? "sem código"})`);
        return error || typeof data?.id !== "string" ? null : data.id;
      },
      agoraMs: Date.now(),
      registrar,
    });
    return json(resposta.corpo, resposta.status);
  } catch {
    registrar("erro inesperado ao finalizar");
    return json({ ok: false, error: "Não deu para terminar a conexão do Gmail. Tente de novo." }, 500);
  }
});
