import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { portasDoBanco, tokenDoHeader, type ClienteComAuth } from "../_shared/usuario.ts";
import { enderecoParaGravar } from "../_shared/enderecoApp.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const authHeader = req.headers.get("Authorization");
    // Sem sessão válida não há nada a checar: responder 200 com estado
    // indeterminado evita erro de runtime no cliente (tela branca) durante
    // boot com token expirado.
    const token = tokenDoHeader(authHeader);
    if (!token) {
      return new Response(JSON.stringify({ active: true, unauthenticated: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    // Grava a URL deste projeto no Vault para os agendamentos (migration
    // 20260915100000). Vem do ambiente da function, nunca do navegador, e é o
    // que faz um remix passar a chamar as próprias functions no primeiro login.
    const { error: urlErr } = await admin.rpc("registrar_url_do_projeto", {
      p_url: Deno.env.get("SUPABASE_URL")!,
    });
    if (urlErr) console.error(`[check-user-active] URL do projeto não registrada: ${urlErr.message}`);

    const portas = portasDoBanco(admin as unknown as ClienteComAuth);
    let usuario: { id: string } | null;
    try {
      usuario = await portas.usuarioDoToken(token);
    } catch {
      usuario = null; // Auth fora do ar: não derruba a sessão de quem está certo.
    }
    if (!usuario) {
      return new Response(JSON.stringify({ active: true, unauthenticated: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const userId = usuario.id;
    const profile = await portas.perfil(userId);

    // If profile doesn't exist yet (race after signup), treat as approved-pending
    // and let the client retry, do NOT force signout.
    if (!profile) {
      return new Response(JSON.stringify({ active: true, approved: true, pending: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Admin também é conferido (achado EP-4): admin desativado sai como qualquer um.
    const ehAdmin = await portas.ehAdmin(userId);
    const active = profile.is_active === true;
    const approved = profile.is_approved === true;

    if (!active) {
      // Encerra todas as sessões da pessoa (revoga os refresh tokens). O
      // signOut do Auth recebe o JWT, não o id. Erro só vai para o log.
      try {
        const { error } = await admin.auth.admin.signOut(token, "global");
        if (error) console.error(`[check-user-active] signOut falhou (status ${error.status ?? "?"})`);
      } catch (_) {
        console.error("[check-user-active] signOut falhou");
      }
      // Quem foi desativado (ou rejeitado) antes da function `equipe` existir
      // não tem o login bloqueado: bloqueia aqui também, senão a senha ainda
      // entra e o token segue valendo no PostgREST. Idempotente; a `equipe`
      // libera no reativar. Erro só vai para o log.
      if (profile.is_active === false) {
        try {
          const { error } = await admin.auth.admin.updateUserById(userId, { ban_duration: "876000h" });
          if (error) console.error(`[check-user-active] bloqueio do login falhou (status ${error.status ?? "?"})`);
        } catch (_) {
          console.error("[check-user-active] bloqueio do login falhou");
        }
      }
    } else if (ehAdmin && approved) {
      // Endereço do app para links e formulário incorporado: só de admin
      // ativo, nunca de visitante. Com APP_ORIGENS_PERMITIDAS vale a lista.
      const endereco = enderecoParaGravar({
        origem: req.headers.get("origin"),
        listaEnv: Deno.env.get("APP_ORIGENS_PERMITIDAS"),
      });
      if (endereco) {
        const { error: regErr } = await admin.rpc("registrar_app_url", { p_url: endereco });
        if (regErr) console.error(`[check-user-active] app_url não registrado (código ${regErr.code ?? "?"})`);
      }
    }

    const resposta = ehAdmin ? { active, approved, role: "admin" } : { active, approved };
    return new Response(JSON.stringify(resposta), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: "Server error" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
