// Lista as contas conectadas no Zernio da org (para o painel de Canais).
//
// O cliente (app autenticado) não manda nada além do JWT. A função resolve a
// zernio_config da org, chama a API do Zernio e devolve as contas conectadas.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { usuarioAtivo } from "../_shared/usuario.ts";
import { ZERNIO_API, garantirContaZernio, PLATAFORMAS_DE_INBOX } from "../_shared/canal.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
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
    const { orgId } = sessao.usuario;

    const { data: config } = await admin
      .from("zernio_configs")
      .select("api_key, profile_id")
      .eq("org_id", orgId)
      .maybeSingle();
    if (!config) return json({ error: "Zernio não configurado para esta organização." }, 400);

    const url = new URL(`${ZERNIO_API}/accounts`);
    url.searchParams.set("profileId", config.profile_id as string);

    const resp = await fetch(url.toString(), {
      headers: { Authorization: `Bearer ${config.api_key}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!resp.ok) {
      const corpo = await resp.json().catch(() => ({})) as { error?: string };
      console.error(`[zernio-list] accounts ${resp.status}: ${corpo.error ?? ""}`);
      const erro = resp.status === 401 ? "O Zernio recusou a API Key salva. Verifique a chave de novo em Configurações › Canais."
        : resp.status === 403 ? "A chave do Zernio não tem permissão para listar contas (grupo accounts)."
        : resp.status === 429 ? "O Zernio está limitando chamadas. Tente em instantes."
        : `O Zernio não respondeu a listagem (${resp.status}).`;
      return json({ error: erro }, resp.status >= 500 ? 502 : 400);
    }
    const data = await resp.json().catch(() => ({}));

    // Devolve só o essencial para o painel (não vaza tokens/metadados sensíveis).
    const accounts = (data.accounts ?? []).map((a: Record<string, unknown>) => ({
      id: a._id,
      platform: a.platform,
      username: a.username,
      displayName: a.displayName,
      profilePicture: a.profilePicture,
      isActive: a.isActive,
      needsReconnection: a.needsReconnection,
    }));

    // Cada conta conectada no Zernio que RECEBE mensagens é uma conta de canal
    // do CRM (papel e perfil de IA próprios). Criada aqui para aparecer em
    // Configurações antes da primeira mensagem chegar. Contas só de publicação
    // (LinkedIn, Pinterest, YouTube…) não viram canal de atendimento.
    for (const a of accounts as { id?: string; platform?: string; displayName?: string; username?: string }[]) {
      if (!a.id || !a.platform || !PLATAFORMAS_DE_INBOX.has(a.platform)) continue;
      await garantirContaZernio(admin, orgId, a.id, a.platform, a.displayName || a.username || null);
    }

    return json({ ok: true, accounts });
  } catch (err) {
    console.error("[zernio-list]", err instanceof Error ? err.message : err);
    const expirou = err instanceof Error && err.name === "TimeoutError";
    return json({ error: expirou ? "O Zernio demorou demais para responder." : "Não foi possível listar as contas agora." }, expirou ? 504 : 500);
  }
});
