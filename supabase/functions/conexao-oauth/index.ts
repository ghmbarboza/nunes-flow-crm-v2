// "Entrar com o {sistema}": autorização OAuth da conexão, com o aplicativo
// próprio da empresa (o Client ID e o Client Secret que o dono colou ficam no
// cofre da org, no serviço da conexão).
//
//   POST { action: "iniciar", ferramenta_id, app_origin }  (sessão de admin)
//        → { ok: true, url }  URL de autorização do sistema.
//        → { ok: false, motivo: "sem_aplicativo", erro } sem Client ID e Client Secret no cofre.
//        → { ok: false, motivo: "sem_endereco", erro } app_origin diferente do endereço do app.
//   GET  ?code&state  (o sistema volta para cá, sem sessão)
//        → não grava nada: confere que o estado existe e não venceu e
//          redireciona (302) para
//          {app_origin}/integracoes/conectar?ferramenta_id=<id>&oauth_state=<state>&oauth_code=<code>
//          (ou &erro=recusou|expirou|outro; sem origem conhecida, página curta).
//   POST { action: "finalizar", state, code }  (sessão do mesmo admin que começou)
//        → confere o estado (existe, até 10 min, mesmo usuário, mesma org,
//          conexão da org), apaga (uso único), troca o código, grava no cofre
//          da org o aplicativo junto com os tokens, liga o segredo na conexão
//          e zera `conferida_em` (a leitura de teste roda de novo).
//          → { ok: true } | { ok: false, motivo: expirou|outra_pessoa|sem_aplicativo|credenciais_recusadas|outro }
//          Teto (achado E-1, RPC reservar_pedido_de_token): 3 finalizar por
//          org a cada 10 minutos (chave finalizar:<org_id>) e o teto de
//          pedidos de token do sistema (host do token_url, 10 a cada 60 s,
//          dividido com o webhook-dispatcher e a conexao). Passou do teto:
//          motivo "outro", sem trocar. Sem a RPC (antes da migration
//          20261109000000), segue sem teto e registra.
//
// D-14 (phishing de consentimento): quem começa a autorização e manda o link
// para outra pessoa logada no sistema não recebe o token dela, porque só a
// sessão de quem começou consegue finalizar. Por isso a volta só vai para o
// endereço do app gravado na cópia (RPC `app_url`) ou, se existir, para a
// lista APP_ORIGENS_PERMITIDAS (sem curinga *.lovable.app: um app próprio lá
// receberia o código de outra pessoa).
//
// Toda a regra fica no núcleo puro _shared/conexaoOauth.ts (testado no vitest);
// aqui só se liga o núcleo ao Supabase. O "link de volta" que o dono cola no
// aplicativo do sistema é o endereço desta function
// (`${SUPABASE_URL}/functions/v1/conexao-oauth`).
//
// Nenhum segredo de projeto: só os SUPABASE_* automáticos, mais
// APP_ORIGENS_PERMITIDAS e PERMITIR_LOCALHOST, os dois opcionais. Código,
// token e segredo nunca vão para log.

import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { sistemaPorId } from "../_shared/sistemas/index.ts";
import { type ClienteBanco, cofreDaOrg, reservaDePedidos } from "../_shared/conexao/portas.ts";
import { enderecoDoApp } from "../_shared/enderecoApp.ts";
import type { ResolverDns } from "../_shared/rede.ts";
import {
  FORMATO_STATE, HTML_SEM_ORIGEM, credenciaisDoCofre, finalizar, iniciar, processarVolta,
  type AppUrl, type EstadoGravado, type FetchLike, type LerCredenciaisDoApp, type SistemaComOauth,
} from "../_shared/conexaoOauth.ts";
import { usuarioAtivo } from "../_shared/usuario.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

const env = (nome: string) => Deno.env.get(nome);

/** DNS do token_url antes da troca: `Deno.resolveDns`, quando o runtime tem; sem ele, passa e registra. */
const resolverDns: ResolverDns | undefined = typeof Deno.resolveDns === "function"
  ? (host, tipo) => Deno.resolveDns(host, tipo)
  : undefined;

function sistemaOauth(id: string | null): SistemaComOauth | null {
  const s = sistemaPorId(id);
  if (!s || !s.oauth || s.chave.modo !== "autorizacao") return null;
  return { id: s.id, nome: s.nome, oauth: s.oauth };
}

async function lerConexao(admin: SupabaseClient, ferramentaId: string, orgId: string) {
  const { data, error } = await admin
    .from("ferramentas_da_empresa")
    .select("id, org_id, sistema")
    .eq("id", ferramentaId)
    .eq("org_id", orgId)
    .maybeSingle();
  if (error || !data) return null;
  return { id: data.id as string, org_id: data.org_id as string, sistema: (data.sistema as string | null) ?? null };
}

const fetchReal: FetchLike = async (url, init) => {
  const r = await fetch(url, { ...init, redirect: "manual" });
  return { status: r.status, ok: r.ok, text: () => r.text() };
};

const COLUNAS_ESTADO = "state, org_id, ferramenta_id, user_id, app_origin, created_at";

async function lerEstado(admin: SupabaseClient, state: string): Promise<EstadoGravado | null> {
  if (!FORMATO_STATE.test(state)) return null;
  const { data, error } = await admin
    .from("conexao_oauth_estados")
    .select(COLUNAS_ESTADO)
    .eq("state", state)
    .maybeSingle();
  if (error) {
    console.error("conexao-oauth: falha ao ler o estado");
    return null;
  }
  return (data as EstadoGravado | null) ?? null;
}

/**
 * Client ID e Client Secret do cofre da org (RPC get_org_api_key, a mesma
 * leitura do executor). Erro do banco lança; o núcleo trata como falha.
 */
function lerCredenciaisDoApp(admin: SupabaseClient): LerCredenciaisDoApp {
  return async (orgId, servico) => {
    try {
      return credenciaisDoCofre(await cofreDaOrg(admin as unknown as ClienteBanco, orgId).lerSegredo(servico));
    } catch (e) {
      console.error("conexao-oauth: o cofre não respondeu");
      throw e;
    }
  };
}

/** O endereço do app gravado na cópia (RPC app_url, só https público); "" sem endereço. */
function appUrl(admin: SupabaseClient): AppUrl {
  return () => enderecoDoApp(admin, null);
}

/** Admin ativo e aprovado da org (_shared/usuario.ts); null em qualquer recusa. */
async function adminLogado(admin: SupabaseClient, req: Request): Promise<{ userId: string; orgId: string } | null> {
  const sessao = await usuarioAtivo(req, admin, { exigirAdmin: true });
  if (!sessao.ok) return null;
  return { userId: sessao.usuario.userId, orgId: sessao.usuario.orgId };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  // -------------------------------------------------------------------------
  // Volta do sistema (GET ?code&state): só lê o estado e redireciona.
  // -------------------------------------------------------------------------
  if (req.method === "GET") {
    const semCache = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
    try {
      const resposta = await processarVolta(new URL(req.url).searchParams, {
        agoraMs: Date.now(),
        env,
        appUrl: appUrl(admin),
        lerEstado: (state) => lerEstado(admin, state),
      });
      if (resposta.tipo === "redirecionar") {
        return new Response(null, { status: 302, headers: { ...semCache, Location: resposta.location } });
      }
      return new Response(resposta.html, { status: resposta.status, headers: { ...semCache, "Content-Type": "text/html; charset=utf-8" } });
    } catch {
      console.error("conexao-oauth: erro inesperado na volta");
      return new Response(HTML_SEM_ORIGEM, { status: 500, headers: { ...semCache, "Content-Type": "text/html; charset=utf-8" } });
    }
  }

  if (req.method !== "POST") return json({ ok: false, erro: "Método não aceito." }, 405);

  const body = await req.json().catch(() => ({})) as Record<string, unknown>;

  // -------------------------------------------------------------------------
  // Fim (POST action "finalizar"): sessão do mesmo admin que começou.
  // -------------------------------------------------------------------------
  if (body?.action === "finalizar") {
    try {
      const resposta = await finalizar({ state: body.state, code: body.code }, {
        agoraMs: Date.now(),
        env,
        fetch: fetchReal,
        reservar: reservaDePedidos(admin as unknown as ClienteBanco, (m) => console.error(`conexao-oauth: ${m}`)),
        resolverDns,
        sistemaOauth,
        lerCredenciaisDoApp: lerCredenciaisDoApp(admin),
        adminLogado: () => adminLogado(admin, req),
        lerEstado: (state) => lerEstado(admin, state),
        lerConexao: (id, org) => lerConexao(admin, id, org),
        consumirEstado: async ({ state, userId, orgId }) => {
          // Apaga e devolve numa operação só, só se for deste usuário e desta
          // org: duas chamadas com o mesmo state não passam as duas.
          const { data, error } = await admin
            .from("conexao_oauth_estados")
            .delete()
            .eq("state", state)
            .eq("user_id", userId)
            .eq("org_id", orgId)
            .select(COLUNAS_ESTADO);
          if (error) console.error("conexao-oauth: falha ao apagar o estado");
          if (error || !Array.isArray(data) || data.length !== 1) return null;
          return data[0] as EstadoGravado;
        },
        gravarNoCofre: async ({ orgId, userId, servico, valor, rotulo }) => {
          // Mesmo caminho do store-api-key: create_secret (idempotente pelo
          // nome) + registro em api_keys_registry por usuário e serviço. O
          // valor já vem mesclado (aplicativo + tokens) pelo núcleo.
          const { data: secretId, error } = await admin.rpc("create_secret", {
            new_secret: valor,
            new_name: `${servico}_${userId}`,
            new_description: rotulo,
          });
          if (error || !secretId) {
            console.error("conexao-oauth: falha ao gravar no cofre");
            return false;
          }
          const { error: errRegistro } = await admin.from("api_keys_registry").upsert({
            user_id: userId,
            org_id: orgId,
            service_name: servico,
            vault_secret_id: secretId as unknown as string,
            label: rotulo,
            is_active: true,
            updated_at: new Date().toISOString(),
          }, { onConflict: "user_id,service_name" });
          if (errRegistro) {
            console.error("conexao-oauth: falha ao registrar a chave");
            return false;
          }
          // Um só registro ativo por org e serviço: se outro admin autorizou
          // antes, o registro dele deixa de valer (a leitura é por org).
          const { error: errDesativar } = await admin.from("api_keys_registry")
            .update({ is_active: false, updated_at: new Date().toISOString() })
            .eq("org_id", orgId).eq("service_name", servico).neq("user_id", userId);
          if (errDesativar) console.error("conexao-oauth: falha ao desativar os registros antigos");
          return true;
        },
        gravarNaConexao: async ({ ferramentaId, orgId, mudancas }) => {
          const { data, error } = await admin
            .from("ferramentas_da_empresa")
            .update(mudancas)
            .eq("id", ferramentaId)
            .eq("org_id", orgId)
            .select("id");
          if (error || !Array.isArray(data) || data.length === 0) {
            console.error("conexao-oauth: falha ao ligar o segredo na conexão");
            return false;
          }
          return true;
        },
      });
      return json(resposta.corpo, resposta.status);
    } catch {
      console.error("conexao-oauth: erro inesperado ao finalizar");
      return json({ ok: false, motivo: "outro" }, 500);
    }
  }

  // -------------------------------------------------------------------------
  // Ida (POST action "iniciar")
  // -------------------------------------------------------------------------
  if (body?.action !== "iniciar") return json({ ok: false, erro: "Ação desconhecida." }, 400);
  try {
    const resposta = await iniciar(body, {
      agoraMs: Date.now(),
      env,
      sistemaOauth,
      lerCredenciaisDoApp: lerCredenciaisDoApp(admin),
      appUrl: appUrl(admin),
      lerConexao: (id, org) => lerConexao(admin, id, org),
      adminLogado: () => adminLogado(admin, req),
      apagarEstadosVencidos: async (antesDeIso) => {
        await admin.from("conexao_oauth_estados").delete().lt("created_at", antesDeIso);
      },
      gravarEstado: async (estado) => {
        const { error } = await admin.from("conexao_oauth_estados").insert(estado);
        if (error) console.error("conexao-oauth: falha ao gravar o estado");
        return !error;
      },
    });
    return json(resposta.corpo, resposta.status);
  } catch {
    console.error("conexao-oauth: erro inesperado ao iniciar");
    return json({ ok: false, erro: "Não deu para começar a autorização. Tente de novo." }, 500);
  }
});
