// Lista as instâncias existentes de um servidor Evolution para o wizard de conexão.
//
// Recebe as credenciais informadas pelo usuário no wizard (server_url + api_key),
// consulta `GET /instance/fetchInstances` e devolve uma lista enxuta com nome e
// estado de conexão. Nada é persistido aqui — a escolha da instância é que grava.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { usuarioAtivo } from "../_shared/usuario.ts";
import { falhaDeAlcance, mensagemServidorInalcancavel } from "../_shared/evolutionAlcance.ts";
import { ERRO_CHAVE_RECUSADA, TEMPO_CONTROLE_MS, erroDoServidor, normalizarServidor, numeroDoJid } from "../_shared/evolution.ts";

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

interface InstanceSummary {
  instance_name: string;
  state: string;
  profile_name: string | null;
  phone_number: string | null;
}

/**
 * A v2 devolve tanto `[{ instance: {...} }]` quanto `[{ name, connectionStatus }]`
 * dependendo da versão do servidor — normalizamos os dois formatos.
 */
function normalizar(raw: unknown): InstanceSummary[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => {
      const node = (item as Record<string, unknown>)?.instance ?? item;
      const obj = node as Record<string, unknown>;
      const name = (obj.instanceName ?? obj.name ?? obj.id) as string | undefined;
      if (!name) return null;
      const state = (obj.state ?? obj.connectionStatus ?? obj.status ?? "unknown") as string;
      return {
        instance_name: name,
        state,
        profile_name: (obj.profileName ?? obj.profilename ?? null) as string | null,
        phone_number: numeroDoJid((obj.owner ?? obj.ownerJid ?? obj.number ?? null) as string | null),
      };
    })
    .filter((i): i is InstanceSummary => i !== null)
    .sort((a, b) => {
      const rank = (s: string) => (s === "open" ? 0 : s === "connecting" ? 1 : 2);
      return rank(a.state) - rank(b.state) || a.instance_name.localeCompare(b.instance_name);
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
    const { ehAdmin } = sessao.usuario;

    // Esta function é, na prática, "testar uma chave contra um servidor": só
    // admin, e só com org — senão vira um proxy autenticado para qualquer URL.
    if (!ehAdmin) return json({ error: "Apenas administradores podem conectar o WhatsApp." }, 403);

    const body = await req.json().catch(() => ({}));
    const servidor = normalizarServidor(body.server_url ?? "");
    if (!servidor.ok) return json({ error: servidor.erro }, 400);
    const server_url = servidor.url;
    const api_key: string = String(body.api_key ?? "").trim();
    if (!api_key) return json({ error: "Informe a API Key." }, 400);

    let resp: Response;
    try {
      resp = await fetch(`${server_url}/instance/fetchInstances`, { headers: { apikey: api_key }, signal: AbortSignal.timeout(TEMPO_CONTROLE_MS) });
    } catch (err) {
      if (falhaDeAlcance(err)) return json({ error: mensagemServidorInalcancavel(server_url, err) }, 502);
      if (err instanceof Error && err.name === "TimeoutError") return json({ error: `O servidor Evolution em ${server_url} não respondeu a tempo.` }, 504);
      throw err;
    }
    if (!resp.ok) {
      // 401 aqui é sempre a mesma história e tem uma única correção: a Evolution
      // tem a chave GLOBAL do servidor e uma chave por instância, e só a global
      // autoriza listar. O corpo cru do servidor vai só para o log.
      console.error(`[evolution-list] fetchInstances ${resp.status}: ${(await resp.text()).slice(0, 300)}`);
      if (resp.status === 401) return json({ error: ERRO_CHAVE_RECUSADA }, 400);
      const e = erroDoServidor("listar as instâncias", resp.status);
      return json({ error: e.erro }, e.http);
    }

    return json({ instances: normalizar(await resp.json()) });
  } catch (err) {
    console.error("[evolution-list]", err instanceof Error ? err.message : err);
    return json({ error: "Não foi possível consultar o servidor agora." }, 500);
  }
});
