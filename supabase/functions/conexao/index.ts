// Conexão com o sistema da empresa (jornada "Conectar meu sistema").
//
//   POST { action, ferramenta_id, ... } com sessão de admin da org da conexão:
//     preparar { ferramenta_id, receita, hosts?, assinatura? } → { ok: true, webhook_endpoint_id } | { ok: false, motivo, erro, erros? }
//       Guarda do domínio primeiro: sistema do catálogo com receita, os hosts
//       da receita têm de estar nos da receita do cartão; fora do catálogo, a
//       `assinatura` do integration-studio tem de valer para esta org e esta
//       conexão, e os hosts da receita, estar nos assinados
//       (_shared/conexao/cartaoAssinado.ts). Senão { ok: false, motivo:
//       "dominio_nao_aprovado" }, sem gravar nada.
//       Valida a receita v2, troca o segredo dela por conexao_<8 hex do id> em
//       todo lugar, põe a guarda da sincronização em todo passo de
//       contact.created e cria (ou atualiza, se foi ela que criou) o destino
//       da conexão desligado; zera conferida_em. Destino ativo de outra
//       integração (Studio), ou a própria conexão já conectada: { ok: false,
//       motivo: "ja_conectada" }, sem mexer no destino.
//     conferir { ferramenta_id } → { ok: true, areas } | { ok: false, motivo, area, erro, trace }
//       Só lê o sistema do dono; grava conferencia/conferida_em ou ultimo_erro.
//       A área produtos leva com_estoque.
//     ativar { ferramenta_id } → { ok: true, eventos, sincronizando } | { ok: false, motivo, erro }
//       Só com conferida_em preenchida e sem ultimo_erro (senão motivo
//       "falta_conferir"). Liga o destino só com "fazer" liberado (events =
//       eventos liberados que têm passos), status conectada, e dispara a 1ª
//       sincronização.
//     desconectar { ferramenta_id } → { ok: true }
//     sincronizar_agora { ferramenta_id } → { ok: true, sincronizando: true } | { ok: false, erro }
//       No máximo uma vez a cada 5 minutos; o erro diz quanto falta (rodada em
//       andamento, 10 minutos depois de o sistema pedir espera, ou 5 minutos).
//   POST { action: "cron" } (ou com x-cron-secret) do cron: pega até 3
//     conexões vencidas pela RPC pegar_conexoes_para_sincronizar e, para cada
//     uma, chama esta mesma function com { action: "sincronizar_uma",
//     ferramenta_id, trava } (service role), sem esperar: cada conexão roda
//     num pedido próprio (o limite de CPU é por pedido). Prova de origem:
//     x-cron-secret (o mesmo do webhook-dispatcher, que acorda esta function
//     logo no começo da rodada dele), service role no Authorization, ou o Bearer
//     LOVABLE_CRON_SECRET (_shared/cron-auth.ts).
//   POST { action: "sincronizar_uma", ferramenta_id, trava } (só service
//     role): confere que a trava ainda é desta chamada, responde 202 e roda a
//     rodada (até 10 páginas ou 60 s) fora da resposta.
//
// Toda a regra fica no núcleo puro _shared/conexao/ (testado no vitest em
// src/lib/conexao*.test.ts), inclusive o adaptador do banco (portas.ts); aqui
// só se cria o client, se liga o cofre e o executor da Receita v2
// (_shared/receita.ts) e se roteia o pedido. Chave, token, segredo e dado
// pessoal nunca vão para log nem para a resposta: os erros do banco vão só
// com o código.
//
// Sem Deno nem banco no ambiente de quem escreveu esta versão: o arquivo foi
// conferido só com o tsc (tipos falsos do Deno), não rodou.

import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
// @ts-ignore: jsonata é CommonJS (export =); o esm.sh entrega a função como default em runtime.
import jsonata from "https://esm.sh/jsonata@2.0.6";
import { authenticateCronRequest } from "../_shared/cron-auth.ts";
import { chamadaInterna, cronAutorizado, naoAutorizado } from "../_shared/seguranca.ts";
import { criarAvaliador } from "../_shared/receitas/avaliador.ts";
import { conferir, lerPagina, validarReceita, type Dependencias, type Receita } from "../_shared/receita.ts";
import type { ResolverDns } from "../_shared/rede.ts";
import { sistemaPorId } from "../_shared/sistemas/index.ts";
import {
  ativar, conferirConexao, desconectar, ehUuid, podeSincronizarAgora, preparar, textoDeEsperaParaSincronizar,
} from "../_shared/conexao/acoes.ts";
import {
  CLIENTE_DA_SINCRONIZACAO, type ClienteBanco, cofreDaOrg, erroDoBanco, gravadorDaConexao, gravadorDaRodada,
  lerConexao, lerConexaoTravada, lerDestino, portaContatos, portaProdutos, reservarPedidoDeTokenNoBanco,
} from "../_shared/conexao/portas.ts";
import {
  AVISO_RENOVACAO_NAO_GRAVADA, LIMITE_ULTIMO_ERRO, mensagemDaRenovacaoNaoGravada, rodadaDeSincronizacao, temAvisoDeRenovacao,
} from "../_shared/conexao/sincronizar.ts";
import type {
  AreaConferencia, AreaSync, Conexao, ReceitaMinima, ResultadoConferir, ResultadoValidacao,
} from "../_shared/conexao/tipos.ts";
import { MSG_SO_ADMIN, usuarioAtivo } from "../_shared/usuario.ts";

/** A receita v2 que o executor valida, vista pelo núcleo. */
type ReceitaDaConexao = Receita & ReceitaMinima;
type ReceitaCarregada = { ok: true; receita: ReceitaDaConexao } | { ok: false; erro: string };

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
/** A integration-sandbox deste projeto é o único endereço interno que uma receita pode chamar. */
const SANDBOX_PREFIXO = `${SUPABASE_URL}/functions/v1/integration-sandbox/`;
/** Conexões por rodada do cron (a RPC trava cada uma por 180 s). */
const POR_RODADA = 3;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Segue trabalhando depois da resposta (sem EdgeRuntime, espera antes de responder). */
async function depois(p: Promise<unknown>) {
  const runtime = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  const seguro = p.catch((e) => console.error(`[conexao] trabalho em segundo plano falhou: ${msg(e)}`));
  if (runtime?.waitUntil) runtime.waitUntil(seguro);
  else await seguro;
}

const banco = (c: SupabaseClient) => c as unknown as ClienteBanco;

/** Nome do sistema para as falas: o que o dono escreveu, ou o do catálogo. */
function comNome(c: Conexao): Conexao {
  return c.nome ? c : { ...c, nome: sistemaPorId(c.sistema)?.nome ?? null };
}

// ---------------------------------------------------------------------------
// Executor da Receita v2
// ---------------------------------------------------------------------------

type DepsExecutor = Dependencias & { esperar: (ms: number) => Promise<void> };

/** DNS das chamadas das receitas (achado E-6): `Deno.resolveDns`, quando o runtime tem; sem ele, o executor passa e registra. */
const resolverDns: ResolverDns | undefined = typeof Deno.resolveDns === "function"
  ? (host, tipo) => Deno.resolveDns(host, tipo)
  : undefined;

function dependenciasDoExecutor(admin: SupabaseClient, orgId: string): DepsExecutor {
  // lerSegredo LANÇA em erro do cofre (não vira "sem chave"); a conferência e
  // a rodada tratam a exceção como "outro". gravarSegredo também LANÇA (E-3):
  // o executor tenta de novo e devolve o aviso "renovacao_nao_gravada".
  const log = (m: string) => console.error(m);
  const cofre = cofreDaOrg(banco(admin), orgId, log);
  return {
    fetch: (url, init) => fetch(url, init),
    avaliar: criarAvaliador(),
    lerSegredo: cofre.lerSegredo,
    gravarSegredo: cofre.gravarSegredo,
    // Teto de pedidos de token (E-1): host do token_url, 10 a cada 60 s,
    // dividido com o webhook-dispatcher e a conexao-oauth. Sem a RPC, aberto.
    reservarPedidoDeToken: reservarPedidoDeTokenNoBanco(banco(admin), log),
    resolverDns,
    urlLiberada: SANDBOX_PREFIXO,
    agora: () => new Date(),
    esperar: (ms) => new Promise((r) => setTimeout(r, ms)),
  };
}

async function receitaDoDestino(admin: SupabaseClient, c: Conexao): Promise<ReceitaCarregada> {
  if (!c.webhook_endpoint_id) return { ok: false, erro: "conexão sem destino" };
  const { data, error } = await admin.from("webhook_endpoints").select("recipe")
    .eq("id", c.webhook_endpoint_id).eq("org_id", c.org_id).maybeSingle();
  if (error) return { ok: false, erro: erroDoBanco("destino não lido", error).message };
  if (!data?.recipe) return { ok: false, erro: "destino sem receita" };
  const v = validarReceita(data.recipe);
  if (v.ok === false) return { ok: false, erro: "receita inválida" };
  return { ok: true, receita: v.receita as unknown as ReceitaDaConexao };
}

// ---------------------------------------------------------------------------
// Sincronização de uma conexão já travada pela RPC
// ---------------------------------------------------------------------------

/**
 * Roda a rodada da conexão pega pela RPC. `trava` é o sincronizando_por que a
 * RPC devolveu: toda gravação na linha leva essa cerca. As escritas em
 * contacts e products vão pelo client só da sincronização (header
 * x-flowcrm-origem: sincronizacao).
 */
async function sincronizar(admin: SupabaseClient, linha: Conexao, trava: string | null | undefined) {
  if (!trava || !ehUuid(trava)) {
    console.error(`[conexao] ${linha.id}: a RPC não devolveu a cerca da trava; nada sincronizado`);
    return null;
  }
  const c = comNome(linha);
  const db = banco(admin);
  const sincronizacao = banco(createClient(SUPABASE_URL, SERVICE_KEY, CLIENTE_DA_SINCRONIZACAO));
  const executor = dependenciasDoExecutor(admin, c.org_id);
  const r = await rodadaDeSincronizacao<ReceitaDaConexao>(c, {
    carregarReceita: () => receitaDoDestino(admin, c),
    lerPagina: (receita, area: AreaSync, estado) =>
      lerPagina(receita, area as Parameters<typeof lerPagina>[1], estado as Parameters<typeof lerPagina>[2], executor),
    contatos: portaContatos(sincronizacao, c.org_id),
    produtos: portaProdutos(sincronizacao, c.org_id),
    agoraMs: () => Date.now(),
    esperar: executor.esperar,
    gravar: gravadorDaRodada(db, c, trava),
    log: (m) => console.error(m),
  });
  console.log(`[conexao] ${c.id}: ${r.situacao}${r.motivo ? ` (${r.motivo})` : ""}, ${r.paginas} página(s), ${JSON.stringify(r.contagem)}`);
  return r;
}

async function pegarParaSincronizar(admin: SupabaseClient, ferramentaId: string | null): Promise<Conexao[]> {
  const { data, error } = await admin.rpc("pegar_conexoes_para_sincronizar", {
    _limite: ferramentaId ? 1 : POR_RODADA,
    ...(ferramentaId ? { _ferramenta_id: ferramentaId } : {}),
  });
  if (error) throw erroDoBanco("não pegou as conexões", error);
  return (Array.isArray(data) ? data : []) as Conexao[];
}

/**
 * Pede a rodada de uma conexão num pedido próprio desta function. A
 * `sincronizar_uma` responde 202 logo depois de conferir a trava, então a
 * espera aqui é curta. Se o pedido não chegar, a trava vence em 180 s.
 */
async function pedirRodada(c: Conexao): Promise<void> {
  if (!c.sincronizando_por) {
    console.error(`[conexao] ${c.id}: a RPC não devolveu a cerca da trava; rodada não pedida`);
    return;
  }
  try {
    const r = await fetch(`${SUPABASE_URL}/functions/v1/conexao`, {
      method: "POST",
      headers: { Authorization: `Bearer ${SERVICE_KEY}`, apikey: SERVICE_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ action: "sincronizar_uma", ferramenta_id: c.id, trava: c.sincronizando_por }),
    });
    await r.body?.cancel();
    if (!r.ok) console.error(`[conexao] ${c.id}: sincronizar_uma respondeu HTTP ${r.status}`);
  } catch (e) {
    console.error(`[conexao] ${c.id}: não pediu a rodada (${e instanceof Error ? e.name : "erro"})`);
  }
}

// ---------------------------------------------------------------------------
// Sessão de admin
// ---------------------------------------------------------------------------

/**
 * Admin ativo e aprovado da org (_shared/usuario.ts). Na recusa, o status e a
 * frase da sessão (401 sessão vencida, 403 conta desativada ou sem
 * permissão, 503 checagem fora): "só o administrador" para quem é admin com
 * a sessão vencida engana. Só o "não é admin" mantém a frase da conexão.
 */
async function adminLogado(
  admin: SupabaseClient,
  req: Request,
): Promise<{ ok: true; userId: string; orgId: string } | { ok: false; status: 401 | 403 | 503; erro: string }> {
  const sessao = await usuarioAtivo(req, admin, { exigirAdmin: true });
  if (!sessao.ok) {
    const erro = sessao.erro === MSG_SO_ADMIN ? "Só o administrador da empresa pode fazer isso." : sessao.erro;
    return { ok: false, status: sessao.status, erro };
  }
  return { ok: true, userId: sessao.usuario.userId, orgId: sessao.usuario.orgId };
}

async function cronValido(req: Request, admin: SupabaseClient): Promise<boolean> {
  if (await cronAutorizado(req, admin)) return true;
  if (chamadaInterna(req)) return true;
  try { return authenticateCronRequest(req) === null; } catch { return false; }
}

// ---------------------------------------------------------------------------

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ ok: false, erro: "Método não aceito." }, 405);
  const admin = createClient(SUPABASE_URL, SERVICE_KEY);
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const action = typeof body?.action === "string" ? body.action : "";

  // ---- Uma conexão, pedida pelo cron desta mesma function ---------------------
  if (action === "sincronizar_uma") {
    if (!chamadaInterna(req)) return naoAutorizado();
    if (!ehUuid(body.ferramenta_id) || !ehUuid(body.trava)) return json({ ok: false, erro: "Falta a conexão ou a trava." }, 400);
    try {
      const linha = await lerConexaoTravada(banco(admin), body.ferramenta_id, body.trava);
      if (!linha) return json({ ok: false, erro: "A trava já é de outra rodada." }, 409);
      await depois(sincronizar(admin, linha, body.trava));
      return json({ ok: true }, 202);
    } catch (e) {
      console.error(`[conexao] sincronizar_uma: ${msg(e)}`);
      return json({ ok: false, erro: "Não deu para começar a sincronização." }, 500);
    }
  }

  // ---- Cron ------------------------------------------------------------------
  if (action === "cron" || req.headers.has("x-cron-secret")) {
    if (!(await cronValido(req, admin))) return naoAutorizado();
    try {
      const pegas = await pegarParaSincronizar(admin, null);
      await depois(Promise.all(pegas.map(pedirRodada)));
      return json({ ok: true, conexoes: pegas.length });
    } catch (e) {
      console.error(`[conexao] cron: ${msg(e)}`);
      return json({ ok: false, erro: "Não deu para começar a sincronização." }, 500);
    }
  }

  // ---- Ações do app (sessão de admin) -----------------------------------------
  const sessao = await adminLogado(admin, req);
  if (!sessao.ok) return json({ ok: false, erro: sessao.erro }, sessao.status);
  if (!ehUuid(body.ferramenta_id)) return json({ ok: false, erro: "Falta dizer qual conexão." }, 400);

  try {
    const db = banco(admin);
    const lida = await lerConexao(db, body.ferramenta_id, sessao.orgId);
    if (!lida) return json({ ok: false, erro: "Não achei esta conexão." }, 404);
    const conexao = comNome(lida);
    const gravar = gravadorDaConexao(db, conexao);

    switch (action) {
      case "preparar": {
        const r = await preparar<ReceitaDaConexao>(conexao, body.receita, {
          // Com o compilador: expressão que não compila é recusada aqui, antes de salvar.
          validarReceita: (v) => validarReceita(v, { compilar: (e) => jsonata(e) }) as unknown as ResultadoValidacao<ReceitaDaConexao>,
          // A guarda da sincronização confere o `quando` pela árvore do JSONata (_shared/guarda.ts).
          compilar: (e) => jsonata(e),
          nomeDoCatalogo: sistemaPorId(conexao.sistema)?.nome ?? null,
          // O cartão vem do sistema gravado na linha, nunca do pedido.
          dominio: {
            receitaDoCatalogo: sistemaPorId(conexao.sistema)?.receita ?? null,
            hosts: body.hosts,
            assinatura: body.assinatura,
            segredo: SERVICE_KEY,
          },
          lerDestino: (id) => lerDestino(db, conexao.org_id, id),
          criarDestino: async (dados) => {
            const { data, error } = await admin.from("webhook_endpoints")
              .insert({ ...dados, org_id: conexao.org_id, created_by: sessao.userId }).select("id").single();
            if (error || !data) throw erroDoBanco("não criou o destino", error);
            return data.id as string;
          },
          atualizarDestino: async (id, dados) => {
            const { data, error } = await admin.from("webhook_endpoints").update(dados)
              .eq("id", id).eq("org_id", conexao.org_id).select("id");
            if (error || !data?.length) throw erroDoBanco("não atualizou o destino", error);
          },
          gravar,
        });
        return json(r);
      }

      case "conferir": {
        const executor = dependenciasDoExecutor(admin, conexao.org_id);
        let avisoDeRenovacao = false;
        const r = await conferirConexao<ReceitaDaConexao>(conexao, {
          carregarReceita: () => receitaDoDestino(admin, conexao),
          conferir: async (receita, areas: AreaConferencia[]) => {
            const lido = await conferir(receita, areas as Parameters<typeof conferir>[1], executor);
            if (temAvisoDeRenovacao(lido)) avisoDeRenovacao = true;
            return lido as unknown as ResultadoConferir;
          },
          gravar,
          agoraIso: () => new Date().toISOString(),
        });
        // E-3: o token renovado não ficou no cofre; a próxima renovação falha.
        // Grava o pedido para entrar de novo depois do que a conferência gravou.
        if (avisoDeRenovacao) {
          console.error(`[conexao] ${conexao.id}: aviso ${AVISO_RENOVACAO_NAO_GRAVADA} na conferência`);
          await gravar({ ultimo_erro: mensagemDaRenovacaoNaoGravada(conexao.nome).slice(0, LIMITE_ULTIMO_ERRO) })
            .catch((e) => console.error(`[conexao] ${conexao.id}: não gravou o aviso da renovação (${msg(e)})`));
        }
        return json(r);
      }

      case "ativar": {
        const r = await ativar(conexao, {
          receitaDoDestino: async (id) => {
            const { data, error } = await admin.from("webhook_endpoints").select("recipe").eq("id", id).eq("org_id", conexao.org_id).maybeSingle();
            if (error) throw erroDoBanco("não leu o destino", error);
            return (data?.recipe as ReceitaMinima | null) ?? null;
          },
          ligarDestino: async (id, dados) => {
            const { data, error } = await admin.from("webhook_endpoints").update(dados)
              .eq("id", id).eq("org_id", conexao.org_id).select("id");
            if (error || !data?.length) throw erroDoBanco("não ligou o destino", error);
          },
          gravar,
          pegarParaSincronizar: async () => (await pegarParaSincronizar(admin, conexao.id))[0] ?? null,
          sincronizarDepois: (c) => { void depois(sincronizar(admin, c, c.sincronizando_por)); },
        });
        return json(r);
      }

      case "desconectar": {
        const r = await desconectar(conexao, {
          desligarDestino: async (id) => {
            const { error } = await admin.from("webhook_endpoints").update({ is_active: false })
              .eq("id", id).eq("org_id", conexao.org_id);
            if (error) throw erroDoBanco("não desligou o destino", error);
          },
          segredosDoServico: async (servico) => {
            const { data, error } = await admin.from("api_keys_registry").select("vault_secret_id")
              .eq("org_id", conexao.org_id).eq("service_name", servico);
            if (error) throw erroDoBanco("não leu o registro da chave", error);
            return (data ?? []).map((r) => r.vault_secret_id as string).filter(Boolean);
          },
          sobrescreverSegredo: async (secretId, valor) => {
            const { error } = await admin.rpc("vault_update_secret", { secret_id: secretId, new_secret: valor });
            if (error) throw erroDoBanco("não apagou a chave", error);
          },
          desativarRegistros: async (servico) => {
            const { error } = await admin.from("api_keys_registry")
              .update({ is_active: false, updated_at: new Date().toISOString() })
              .eq("org_id", conexao.org_id).eq("service_name", servico);
            if (error) throw erroDoBanco("não desativou o registro da chave", error);
          },
          gravar,
        });
        return json(r);
      }

      case "sincronizar_agora": {
        const agoraMs = Date.now();
        if (!podeSincronizarAgora(conexao, agoraMs)) {
          return json({ ok: false, erro: textoDeEsperaParaSincronizar(conexao, agoraMs) });
        }
        const [pega] = await pegarParaSincronizar(admin, conexao.id);
        if (!pega) {
          return json({ ok: false, erro: "Agora não deu para buscar os dados: a conexão ainda não está ligada, ou já estou buscando." });
        }
        await depois(sincronizar(admin, pega, pega.sincronizando_por));
        return json({ ok: true, sincronizando: true });
      }

      default:
        return json({ ok: false, erro: "Ação desconhecida." }, 400);
    }
  } catch (e) {
    console.error(`[conexao] ${action}: ${msg(e)}`);
    return json({ ok: false, motivo: "outro", erro: "Não deu para fazer isso agora. Tente de novo em instantes." }, 500);
  }
});
