// Configurações > E-mail: ações que precisam de segredo do lado do servidor.
//
//   action=domain_status → consulta os domínios da conta Resend e diz se o
//                          domínio do remetente está verificado (com os registros DNS)
//   action=send_test     → manda um e-mail de teste para o próprio usuário pelo
//                          provedor configurado, provando a configuração de ponta a ponta
//   action=desconectar_gmail { id } → desconecta o Gmail do próprio usuário: revoga
//                          no Google (melhor esforço) e apaga os tokens do banco
//
// Chamada pelo front com a sessão do usuário; a org vem do perfil.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { usuarioAtivo } from "../_shared/usuario.ts";
import { enviarEmail, lerConfiguracaoEmail } from "../_shared/email.ts";
import { baseDoResend } from "../_shared/sandbox.ts";
import { escaparHtml } from "../_shared/html.ts";
import { TETOS, dentroDosTetos, reservarNoBanco } from "../_shared/limite.ts";
import { CAMPOS_DESCONECTADO, desconectarGmail, revogarNoGoogle } from "./desconectar.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

interface DominioResend {
  id: string;
  name: string;
  status: string;
  records?: { record: string; name: string; type: string; value: string; status?: string }[];
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    // Ativo, aprovado e com org (_shared/usuario.ts).
    const sessao = await usuarioAtivo(req, admin);
    if (!sessao.ok) return json({ error: sessao.erro }, sessao.status);
    const { orgId, userId } = sessao.usuario;
    const user = { id: userId };

    const corpoPedido = await req.json().catch(() => ({}));
    const { action } = corpoPedido;

    if (action === "desconectar_gmail") {
      // A conexão tem que ser de quem chama, na empresa de quem chama; as linhas
      // antigas dele (de reconexões) também perdem os tokens.
      const r = await desconectarGmail({
        linhasDoUsuario: async (uid, oid) => {
          const { data, error } = await admin.from("email_connections").select("id, email, access_token, refresh_token")
            .eq("user_id", uid).eq("org_id", oid);
          if (error) {
            console.error(`[email-settings] desconectar não leu as contas (código ${error.code ?? "sem código"})`);
            return null;
          }
          return data ?? [];
        },
        revogar: (token) => revogarNoGoogle(token),
        // Caixas ativas de colegas da mesma empresa: essas não são revogadas no Google.
        emailsDeOutros: async (uid, oid) => {
          const { data, error } = await admin.from("email_connections").select("email")
            .eq("org_id", oid).eq("is_active", true).neq("user_id", uid);
          if (error) {
            console.error(`[email-settings] desconectar não leu as contas dos colegas (código ${error.code ?? "sem código"})`);
            return null;
          }
          return (data ?? []).map((l: { email: string | null }) => l.email ?? "");
        },
        apagarTokens: async (uid, oid) => {
          const { error } = await admin.from("email_connections").update(CAMPOS_DESCONECTADO)
            .eq("user_id", uid).eq("org_id", oid);
          if (error) console.error(`[email-settings] desconectar não gravou (código ${error.code ?? "sem código"})`);
          return !error;
        },
      }, { id: corpoPedido.id, userId, orgId });
      if (!r.ok) return json({ error: r.erro }, r.status);
      return json({ ok: true, revoked: r.revogado });
    }

    const cfg = await lerConfiguracaoEmail(admin, orgId);

    if (action === "domain_status") {
      const fromEmail = (cfg?.from_email ?? "").trim().toLowerCase();
      const dominio = fromEmail.split("@")[1] ?? "";
      if (!dominio) return json({ error: "Informe o e-mail do remetente antes de verificar o domínio." }, 400);
      const { data: chave } = await admin.rpc("get_org_api_key", { _org_id: orgId, _service: "resend" });
      if (typeof chave !== "string" || !chave) return json({ error: "Salve a chave do Resend antes de verificar o domínio." }, 400);
      // SEG-2: a chave do Resend só vai para o Resend ou para a sandbox do e2e.
      const base = baseDoResend(cfg?.api_base, Deno.env.get("SUPABASE_URL"));
      const resp = await fetch(`${base}/domains`, { headers: { Authorization: `Bearer ${chave}` } });
      if (!resp.ok) return json({ error: `O Resend recusou a consulta (${resp.status}). Confira a chave.` }, 400);
      const corpo = await resp.json().catch(() => ({}));
      const lista = (corpo?.data ?? []) as DominioResend[];
      const achado = lista.find((d) => d.name?.toLowerCase() === dominio);
      const verificado = achado?.status === "verified";
      await admin.from("email_settings").update({ domain_verified: verificado, updated_at: new Date().toISOString() }).eq("org_id", orgId);
      return json({
        domain: dominio,
        found: !!achado,
        verified: verificado,
        status: achado?.status ?? "not_found",
        records: (achado?.records ?? []).map((r) => ({ record: r.record, name: r.name, type: r.type, value: r.value, status: r.status ?? null })),
      });
    }

    if (action === "send_test") {
      // O destino é o e-mail do Auth (confirmado no cadastro), não o do perfil,
      // que qualquer membro edita: senão o teste viraria envio para quem ele quiser.
      const { data: auth, error: authErr } = await admin.auth.admin.getUserById(user.id);
      if (authErr) {
        console.error(`[email-settings] e-mail do Auth indisponível: ${authErr.message}`);
        return json({ error: "Não deu para conferir sua conta agora. Tente de novo em instantes." }, 503);
      }
      const destino = typeof auth?.user?.email === "string" ? auth.user.email.trim() : "";
      if (!destino) return json({ error: "Seu usuário não tem e-mail para receber o teste." }, 400);
      // Só o primeiro nome, do perfil; vai escapado no HTML (o nome é texto livre).
      const { data: perfil } = await admin.from("profiles").select("full_name").eq("id", user.id).maybeSingle();
      const nome = (perfil?.full_name as string | null)?.trim().split(/\s+/)[0] ?? "";
      // Mesmo teto do envio manual (por pessoa): o teste também gasta o provedor da empresa.
      const teto = await dentroDosTetos([TETOS.envioMinuto(orgId, userId), TETOS.envioHora(orgId, userId)], reservarNoBanco(admin));
      if (!teto.ok) return json({ error: teto.erro }, teto.status);
      const resultado = await enviarEmail(admin, {
        orgId,
        to: destino,
        subject: "Teste de e-mail do CRM",
        html: `<p>Olá${nome ? `, ${escaparHtml(nome)}` : ""}.</p><p>Este é um e-mail de teste enviado pela configuração de E-mail do CRM. Se chegou, o envio está funcionando.</p>`,
        text: `Olá${nome ? `, ${nome}` : ""}. Este é um e-mail de teste enviado pela configuração de E-mail do CRM.`,
        userId: user.id,
      });
      if (!resultado.ok) return json({ error: resultado.motivo ?? "Falha no envio" }, 400);
      return json({ ok: true, provider: resultado.provider, to: destino });
    }

    return json({ error: "Ação inválida. Use domain_status, send_test ou desconectar_gmail." }, 400);
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : "Erro inesperado" }, 500);
  }
});
