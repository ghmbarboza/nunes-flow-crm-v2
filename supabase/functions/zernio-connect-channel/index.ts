// Inicia a conexão de um canal via Zernio (OAuth).
//
// Recebe { channel }. Resolve a zernio_config da org (apenas admin), pede ao
// Zernio a URL de autorização OAuth do canal e a devolve para o front redirecionar.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { usuarioAtivo } from "../_shared/usuario.ts";
import { PLATAFORMAS_DE_INBOX } from "../_shared/canal.ts";

const ZERNIO_API = "https://zernio.com/api/v1";

// Plataformas que o inbox do Zernio entrega ao CRM (as outras são só de
// publicação e não viram canal de atendimento) — ver PLATAFORMAS_DE_INBOX.
const PLATFORMS = PLATAFORMAS_DE_INBOX;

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

    // Conectar canal é ação administrativa.
    if (!ehAdmin) return json({ error: "Apenas administradores podem conectar canais." }, 403);

    const { channel, redirect_url } = await req.json().catch(() => ({}));
    if (!channel || !PLATFORMS.has(channel)) {
      return json({ error: "Canal inválido ou não suportado pelo Zernio." }, 400);
    }

    const { data: config } = await admin
      .from("zernio_configs")
      .select("api_key, profile_id")
      .eq("org_id", orgId)
      .maybeSingle();
    if (!config) return json({ error: "Zernio não configurado para esta organização." }, 400);

    const url = new URL(`${ZERNIO_API}/connect/${encodeURIComponent(channel)}`);
    url.searchParams.set("profileId", config.profile_id as string);
    // O retorno do login do Zernio só pode voltar para o próprio app (Origin da
    // chamada); qualquer outra URL seria um redirecionamento aberto.
    if (typeof redirect_url === "string" && redirect_url) {
      const origem = req.headers.get("Origin") ?? "";
      const destino = (() => { try { return new URL(redirect_url, origem || undefined); } catch { return null; } })();
      if (destino && (destino.origin === origem || !origem)) url.searchParams.set("redirect_url", destino.toString());
    }

    const resp = await fetch(url.toString(), {
      headers: { Authorization: `Bearer ${config.api_key}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!resp.ok) {
      // Códigos documentados em docs.zernio.com/connect/get-connect-url:
      // 400 parâmetros, 401 chave, 402 cobrança (reason), 403 sem acesso ao
      // perfil / beta, 404 perfil inexistente. O corpo fica só no log; para a
      // pessoa vai o que ela consegue resolver.
      const corpo = await resp.json().catch(() => ({})) as { error?: string; code?: string; reason?: string };
      console.error(`[zernio-connect] connect/${channel} ${resp.status} ${corpo.code ?? ""} ${corpo.reason ?? ""}: ${corpo.error ?? ""}`);
      const erro = resp.status === 401 ? "O Zernio recusou a API Key salva. Verifique a chave de novo em Configurações › Canais."
        : resp.status === 402 ? "O plano do Zernio não permite conectar esse canal agora (limite ou cobrança pendente). Veja o painel do Zernio."
        : resp.status === 403 ? "A chave do Zernio não tem acesso a esse perfil ou a esse canal."
        : resp.status === 404 ? "O Profile ID salvo não existe no Zernio. Confira o _id do profile em Configurações › Canais."
        : resp.status === 400 ? `O Zernio recusou o pedido${corpo.code ? ` (${String(corpo.code).slice(0, 40)})` : ""}.`
        : `O Zernio não iniciou a conexão desse canal (${resp.status}).`;
      return json({ error: erro }, resp.status >= 500 ? 502 : 400);
    }
    const data = await resp.json().catch(() => ({})) as { authUrl?: unknown };
    // Só uma URL http(s) absoluta vai para o navegador da pessoa.
    const authUrl = typeof data.authUrl === "string" ? data.authUrl : "";
    const valida = (() => { try { return /^https?:$/.test(new URL(authUrl).protocol); } catch { return false; } })();
    if (!valida) return json({ error: "Zernio não retornou a URL de autorização." }, 502);

    return json({ ok: true, authUrl });
  } catch (err) {
    console.error("[zernio-connect]", err instanceof Error ? err.message : err);
    return json({ error: "Não foi possível iniciar a conexão agora." }, 500);
  }
});
