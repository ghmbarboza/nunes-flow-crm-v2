// Envio de e-mail pelo usuário logado (resposta no inbox, e-mail avulso da ficha).
//
// O provedor vem de Configurações > E-mail (`_shared/email.ts`): Resend como
// e-mail da empresa ou Gmail do próprio usuário. O registro em `emails` fica a
// cargo do módulo compartilhado.

import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { enviarEmail } from "../_shared/email.ts";
import { usuarioAtivo } from "../_shared/usuario.ts";
import { TETOS, dentroDosTetos, reservarNoBanco } from "../_shared/limite.ts";
import { validarEmailAvulso } from "../_shared/validarEmail.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * O id só é gravado em `emails` se for da org da sessão: senão a linha da
 * empresa A ficaria ligada ao contato (ou negócio) da empresa B. Fora da org,
 * inválido ou erro na leitura: null (o e-mail sai, só sem o vínculo).
 */
async function idDaOrg(
  admin: SupabaseClient,
  tabela: "contacts" | "deals",
  id: unknown,
  orgId: string,
): Promise<string | null> {
  if (typeof id !== "string" || !UUID.test(id)) return null;
  const { data, error } = await admin.from(tabela).select("id").eq("id", id).eq("org_id", orgId).maybeSingle();
  if (error) console.warn(`[send-email] ${tabela} não conferido (código ${error.code ?? "sem código"}); grava sem o vínculo`);
  return data ? id : null;
}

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

    // Só quem está ativo e aprovado na empresa envia (achado EDGE-CANAIS-3).
    const sessao = await usuarioAtivo(req, admin);
    if (!sessao.ok) return json({ error: sessao.erro }, sessao.status);
    const { userId, orgId } = sessao.usuario;

    const corpo = await req.json().catch(() => null);
    const pedido = corpo && typeof corpo === "object" ? corpo as Record<string, unknown> : {};
    // Um destinatário só, assunto sem quebra de linha e HTML com teto (achados EDGE-CANAIS-2 e -6).
    const valido = validarEmailAvulso(pedido);
    if (!valido.ok) return json({ error: valido.erro }, 400);
    const { contact_id, deal_id, thread_id } = pedido;

    // Teto de envios por pessoa, depois de validar: pedido inválido não gasta vaga.
    const teto = await dentroDosTetos([TETOS.envioMinuto(orgId, userId), TETOS.envioHora(orgId, userId)], reservarNoBanco(admin));
    if (!teto.ok) return json({ error: teto.erro }, teto.status);

    const [contactId, dealId] = await Promise.all([
      idDaOrg(admin, "contacts", contact_id, orgId),
      idDaOrg(admin, "deals", deal_id, orgId),
    ]);

    const resultado = await enviarEmail(admin, {
      orgId,
      to: valido.email.to,
      subject: valido.email.subject,
      html: valido.email.html,
      contactId,
      dealId,
      userId,
      threadId: typeof thread_id === "string" ? thread_id : null,
    });
    if (!resultado.ok) return json({ error: resultado.motivo ?? "Falha no envio" }, 400);

    return json({ ok: true, provider: resultado.provider, thread_id: resultado.threadId ?? null });
  } catch (err) {
    // O detalhe fica no log; a tela recebe uma frase fixa.
    console.error("[send-email]", err instanceof Error ? err.message : err);
    return json({ error: "Não foi possível enviar o e-mail agora." }, 500);
  }
});
