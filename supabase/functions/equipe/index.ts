// Ações do admin sobre a equipe (achado S11): aprovar, rejeitar, desativar,
// reativar, trocar o papel e os canais de alguém da mesma empresa. As regras
// estão em nucleo.ts; aqui só o banco (service role) e o Auth.
//
// POST { acao, user_id, papel?, canais? } com o JWT de um admin ativo.
// Desativar e rejeitar também bloqueiam o login no Auth (ban_duration);
// reativar libera.

import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { usuarioAtivo } from "../_shared/usuario.ts";
import { executarEquipe, type PortasEquipe } from "./nucleo.ts";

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

/** Erro sem dado pessoal: só o código (a mensagem pode trazer nome ou e-mail). */
function falha(oQue: string, e: { code?: string | null } | null): Error {
  return new Error(`${oQue} (código ${e?.code ?? "sem código"})`);
}

/** Ids por consulta no `in()`: mantém a URL curta. */
const BLOCO = 200;

function portas(admin: SupabaseClient): PortasEquipe {
  return {
    async orgDoAlvo(userId) {
      const { data, error } = await admin.from("profiles").select("org_id").eq("id", userId).maybeSingle();
      if (error) throw falha("não leu o perfil", error);
      return typeof data?.org_id === "string" ? data.org_id : null;
    },
    async adminsAtivos(orgId) {
      const { data: ativos, error } = await admin.from("profiles").select("id").eq("org_id", orgId).eq("is_active", true);
      if (error) throw falha("não leu a equipe", error);
      const ids = (ativos ?? []).map((p) => p.id as string);
      let total = 0;
      for (let i = 0; i < ids.length; i += BLOCO) {
        const { data: papeis, error: e2 } = await admin.from("user_roles")
          .select("user_id").eq("role", "admin").in("user_id", ids.slice(i, i + BLOCO));
        if (e2) throw falha("não leu os papéis", e2);
        total += new Set((papeis ?? []).map((r) => r.user_id as string)).size;
      }
      return total;
    },
    async atualizarPerfil(userId, orgId, campos) {
      // `.select("id")`: UPDATE que não achou a linha volta vazio, e isso é falha.
      const { data, error } = await admin.from("profiles")
        .update({ ...campos, updated_at: new Date().toISOString() })
        .eq("id", userId).eq("org_id", orgId)
        .select("id");
      if (error) throw falha("não gravou o perfil", error);
      return Array.isArray(data) && data.length > 0;
    },
    async trocarPapel(userId, papel) {
      const { error: eDel } = await admin.from("user_roles").delete().eq("user_id", userId);
      if (eDel) throw falha("não apagou os papéis", eDel);
      const { error: eIns } = await admin.from("user_roles").insert({ user_id: userId, role: papel });
      if (eIns) throw falha("não gravou o papel", eIns);
    },
    async banir(userId, duracao) {
      const { error } = await admin.auth.admin.updateUserById(userId, { ban_duration: duracao });
      if (!error) return "ok";
      const e = error as { status?: number; code?: string };
      if (e.status === 404 || e.code === "user_not_found") return "sumiu";
      console.error(`[equipe] Auth recusou o ban (status ${e.status ?? "?"}, código ${e.code ?? "?"})`);
      throw new Error("auth");
    },
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Use POST." }, 405);

  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    const sessao = await usuarioAtivo(req, admin, { exigirAdmin: true });
    if (!sessao.ok) return json({ error: sessao.erro }, sessao.status);

    let entrada: unknown;
    try {
      entrada = await req.json();
    } catch {
      return json({ error: "Pedido inválido." }, 400);
    }

    const r = await executarEquipe(sessao.usuario, entrada, portas(admin));
    if (r.status >= 500) console.error(`[equipe] ${String((entrada as { acao?: unknown })?.acao)} → ${r.status}`);
    return json(r.corpo, r.status);
  } catch (e) {
    console.error(`[equipe] erro: ${e instanceof Error ? e.message : "desconhecido"}`);
    return json({ error: "Não deu para atualizar a conta agora. Tente de novo em instantes." }, 500);
  }
});
