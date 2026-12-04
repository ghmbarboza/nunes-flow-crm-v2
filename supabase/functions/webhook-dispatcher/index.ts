// Entrega dos webhooks de saída (Sprint 11, Fase 2). Contrato em WEBHOOKS.md.
//
// Três caminhos:
//  - cron (x-cron-secret): entrega a fila de webhook_deliveries, 100 por vez.
//  - { action: "test", endpoint_id } com login de admin: manda um `ping` agora
//    para o destino e devolve o que ele respondeu (botão "Testar").
//  - { action: "redeliver", delivery_id } com login de admin: reenvia agora uma
//    entrega que falhou (botão "Reenviar").
//
// Cada entrega é assinada: X-FlowCRM-Signature = "sha256=" + HMAC-SHA256(secret,
// "<X-FlowCRM-Timestamp>.<corpo>"). Resposta 2xx em até 10 s = sucesso. Qualquer
// outra coisa agenda nova tentativa (1 min, 5 min, 30 min, 2 h, 12 h); na sexta
// falha a entrega fica "failed" com o status e o começo da resposta do destino.
// O destino passa antes pela regra de rede (_shared/destinoDeSaida.ts): só
// https e endereço público, sem seguir redirecionamento (SEG-8).
//
// Destino com format = "painel_preditivo" recebe o corpo convertido para o
// formato do Painel Preditivo de Metas (_shared/painelPreditivo.ts).
//
// Destino com format = "receita" executa a receita gravada em
// webhook_endpoints.recipe (_shared/receita.ts, contrato em RECEITAS.md): a
// mesma fila, retry, reenvio e log; o Testar usa o evento de teste da receita
// em vez do ping, e { action: "preview" } monta as requisições sem enviar.
// Cada entrega de receita guarda a versão usada (webhook_deliveries.recipe_hash,
// conteúdo em webhook_recipe_versions). Sem a migration 20261106200000, a
// versão não é gravada e a entrega segue como antes.
//
//  - { action: "reconstruir", delivery_id } com login de admin: "Ver o que foi
//    enviado". Remonta as requisições de uma entrega que já saiu (versão da
//    receita + payload + capturas e `agora` do trace), sem enviar nada e sem ler
//    o Vault. Resposta 200: { ok: true, exato, formato, evento, autenticacao,
//    passos: PassoReconstruido[], trace } ou { ok: false, erro }. `exato: false`
//    quando a versão usada não foi guardada e a receita de hoje entrou no lugar.
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { corpoPainelPreditivo } from "../_shared/painelPreditivo.ts";
import { cronAutorizado, hmacSha256Hex, naoAutorizado } from "../_shared/seguranca.ts";
import { usuarioAtivo } from "../_shared/usuario.ts";
import { criarAvaliador } from "../_shared/receitas/avaliador.ts";
import {
  type Dependencias, type Envelope, type Motivo, type PassoReconstruido, type Receita, type TracePasso,
  descreverAuth, envelopeDeTeste, executarEntrega, formatoDaEntrega, hashDaReceita, preverEntrega, reconstruirEntrega, validarReceita,
} from "../_shared/receita.ts";
import { noSistema } from "../_shared/conexao/mensagens.ts";
import { type ClienteBanco, cofreDaOrg, reservarPedidoDeTokenNoBanco } from "../_shared/conexao/portas.ts";
import type { ResolverDns } from "../_shared/rede.ts";
import { chamarDestino, erroDeRede, falhaSemResposta, recusadaPelaRede } from "../_shared/destinoDeSaida.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
/** A integration-sandbox deste projeto é o único endereço interno que uma receita pode chamar (hard smoke). */
const SANDBOX_PREFIXO = `${SUPABASE_URL}/functions/v1/integration-sandbox/`;

/** Espera antes da tentativa N+1, indexada pelo número de tentativas já feitas. */
const ESPERAS_MS = [60_000, 5 * 60_000, 30 * 60_000, 2 * 3_600_000, 12 * 3_600_000];
const MAX_TENTATIVAS = ESPERAS_MS.length + 1;
const LOTE = 100;
const TIMEOUT_MS = 10_000;
/** Entrega presa em "sending" (a function caiu no meio) volta para a fila. */
const SENDING_TRAVADO_MS = 2 * 60_000;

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

interface Destino {
  id: string;
  /** A org dona do destino: é ela que a policy de webhook_recipe_versions confere. */
  org_id: string;
  url: string;
  secret: string;
  headers: Record<string, string> | null;
  format: "flowcrm" | "painel_preditivo" | "receita";
  recipe: unknown | null;
  is_active: boolean;
  consecutive_failures: number;
}

interface Entrega {
  id: string;
  org_id: string;
  endpoint_id: string;
  event_id: string;
  event: string;
  payload: Record<string, unknown>;
  attempts: number;
}

interface Resultado {
  ok: boolean;
  status_code: number | null;
  resposta: string | null;
  erro: string | null;
  /** Falha que não adianta repetir: receita (4xx, receita inválida, segredo ausente) ou destino recusado pela regra de rede. */
  definitivo?: boolean;
  /** Receita: passo a passo da tentativa, sem secrets (webhook_deliveries.trace). */
  trace?: TracePasso[];
  /** Receita: versão usada, só quando ela ficou gravada em webhook_recipe_versions. */
  recipe_hash?: string;
  /** Receita: por que falhou (null no sucesso), como o executor devolveu. */
  motivo?: Motivo | null;
}

/**
 * Estado de uma execução da function: as versões já gravadas (endpoint:hash →
 * gravou?) e se a coluna recipe_hash faltou (sem a migration), para não tentar
 * de novo a cada entrega.
 */
interface CacheVersoes {
  versoes: Map<string, Promise<boolean>>;
  semColunaHash: boolean;
}
const novoCache = (): CacheVersoes => ({ versoes: new Map(), semColunaHash: false });

const CAMPOS_ENTREGA = "id, org_id, endpoint_id, event_id, event, payload, attempts";

// ---- Receitas ----------------------------------------------------------------

/** DNS das receitas (achado E-6) e dos destinos FlowCRM e Painel (SEG-8): `Deno.resolveDns`, quando o runtime tem; sem ele, passa e registra. */
const resolverDns: ResolverDns | undefined = typeof Deno.resolveDns === "function"
  ? (host, tipo) => Deno.resolveDns(host, tipo)
  : undefined;

/** Dependências do executor ligadas ao projeto: Vault, conexões de CRM e sandbox. */
function dependenciasDaReceita(admin: SupabaseClient, orgId: string): Dependencias {
  const db = admin as unknown as ClienteBanco;
  const log = (m: string) => console.error(m);
  return {
    fetch: (url, init) => fetch(url, init),
    avaliar: criarAvaliador(),
    // null só quando o segredo não existe; erro de leitura do cofre lança, e o
    // executor o trata como motivo "outro" (tenta de novo), nunca "chave recusada".
    lerSegredo: async (servico) => {
      const { data, error } = await admin.rpc("get_org_api_key", { _org_id: orgId, _service: servico });
      if (error) {
        console.error(`[receita] não deu para ler o segredo "${servico}" (${error.code ?? "sem código"})`);
        throw new Error("Não deu para ler o cofre agora.");
      }
      return typeof data === "string" && data.trim() ? data.trim() : null;
    },
    // Token renovado (E-3): a mesma regravação da function conexao
    // (_shared/conexao/portas.ts): todo registro ativo da org e do serviço, e
    // LANÇA no erro ou sem registro ativo. O executor tenta mais uma vez e,
    // se falhar, devolve o aviso "renovacao_nao_gravada" (registrado em entregarReceita).
    gravarSegredo: cofreDaOrg(db, orgId, log).gravarSegredo,
    // Teto de pedidos de token (E-1): host do token_url, 10 a cada 60 s,
    // dividido com a conexao e a conexao-oauth (o IP de saída é o mesmo).
    // Sem a RPC (antes da migration 20261109000000), segue aberto e registra.
    reservarPedidoDeToken: reservarPedidoDeTokenNoBanco(db, log),
    resolverDns,
    credenciaisConexao: async (connectionId) => {
      const { data: c } = await admin
        .from("crm_connections").select("id, org_id, provider, status")
        .eq("id", connectionId).maybeSingle();
      if (!c || c.org_id !== orgId) return null;
      // Salesforce renova o token a cada uso dentro do crm-connect; fica para a v2 das receitas.
      if (c.provider === "salesforce") return null;
      const { data: segredo } = await admin.rpc("segredo_conexao_crm", { p_connection: c.id });
      if (typeof segredo !== "string" || !segredo) return null;
      switch (c.provider) {
        case "pipedrive": return { query: { api_token: segredo } };
        case "agendor": return { headers: { Authorization: `Token ${segredo}` } };
        default: return { headers: { Authorization: `Bearer ${segredo}` } };
      }
    },
    urlLiberada: SANDBOX_PREFIXO,
  };
}

/**
 * Grava a versão da receita (uma linha por versão distinta de cada destino) e
 * devolve o hash, ou null se não deu. Nunca lança: sem a migration a tabela não
 * existe, e a entrega precisa seguir exatamente como antes.
 */
async function registrarVersao(admin: SupabaseClient, destino: Destino, cache: CacheVersoes): Promise<string | null> {
  const { versoes } = cache;
  try {
    const hash = await hashDaReceita(destino.recipe);
    const chave = `${destino.id}:${hash}`;
    let gravou = versoes.get(chave);
    if (!gravou) {
      gravou = (async () => {
        // org_id do destino (não da entrega): é o que a policy de leitura confere.
        const { error } = await admin.from("webhook_recipe_versions").upsert(
          { org_id: destino.org_id, endpoint_id: destino.id, hash, recipe: destino.recipe },
          { onConflict: "endpoint_id,hash", ignoreDuplicates: true },
        );
        if (error) { console.error(`[receita] versão da receita não gravada (destino ${destino.id}): ${error.message}`); return false; }
        return true;
      })().catch((err) => { console.error(`[receita] versão da receita não gravada (destino ${destino.id}): ${err instanceof Error ? err.message : String(err)}`); return false; });
      versoes.set(chave, gravou);
    }
    return (await gravou) ? hash : null;
  } catch (err) {
    console.error(`[receita] hash da receita falhou (destino ${destino.id}): ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

async function entregarReceita(admin: SupabaseClient, destino: Destino, entrega: Entrega, agora: Date, cache: CacheVersoes): Promise<Resultado> {
  // A versão é gravada antes de validar: assim "Ver o que foi enviado" mostra a
  // receita inválida que foi usada, em vez da de hoje com `exato: false`.
  const ehObjeto = !!destino.recipe && typeof destino.recipe === "object" && !Array.isArray(destino.recipe);
  const recipeHash = ehObjeto ? await registrarVersao(admin, destino, cache) : null;
  const validada = validarReceita(destino.recipe);
  if (validada.ok === false) {
    return {
      ok: false, status_code: null, resposta: null, erro: `Receita inválida: ${validada.erros.slice(0, 3).join(" ")}`, definitivo: true, trace: [],
      motivo: "receita_invalida",
      ...(recipeHash ? { recipe_hash: recipeHash } : {}),
    };
  }
  // Um relógio só por tentativa: o `agora` das expressões é o mesmo do update da entrega.
  const deps: Dependencias = { ...dependenciasDaReceita(admin, entrega.org_id), agora: () => agora };
  const r = await executarEntrega(validada.receita, entrega.payload as unknown as Envelope, deps);
  // E-3: o token renovado não ficou no cofre (duas tentativas). Só o código no log.
  if (r.aviso) console.error(`[receita] aviso ${r.aviso} (destino ${destino.id}, entrega ${entrega.id})`);
  return {
    ok: r.ok, status_code: r.status_code, resposta: r.resposta, erro: r.erro, definitivo: r.definitivo, trace: r.trace, motivo: r.motivo,
    ...(recipeHash ? { recipe_hash: recipeHash } : {}),
  };
}

async function enviar(destino: Destino, entrega: Entrega): Promise<Resultado> {
  const painel = destino.format === "painel_preditivo";
  const ping = entrega.event === "ping";
  let corpoObj: Record<string, unknown> | null = entrega.payload;
  if (painel) {
    // O painel exige `deal` em todo evento; no teste vai um negócio vazio, que ele
    // registra e recusa com corretor_not_found sem criar nada.
    corpoObj = ping
      ? { event_type: "ping", deal: { external_id: `flowcrm-ping-${entrega.event_id}` } }
      : corpoPainelPreditivo(entrega.payload);
    if (!corpoObj) {
      return { ok: true, status_code: null, resposta: "Não enviado: o Painel Preditivo só recebe eventos de negócio.", erro: null };
    }
  }

  const corpo = JSON.stringify(corpoObj);
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const assinatura = await hmacSha256Hex(destino.secret, `${timestamp}.${corpo}`);

  // Headers extras do cadastro vêm primeiro: os do contrato não podem ser
  // sobrescritos por engano (a assinatura deixaria de bater).
  const headers: Record<string, string> = {
    ...(destino.headers ?? {}),
    "Content-Type": "application/json",
    "User-Agent": "FlowCRM-Webhooks/1.0",
    "X-FlowCRM-Event": entrega.event,
    "X-FlowCRM-Event-Id": entrega.event_id,
    "X-FlowCRM-Delivery": entrega.id,
    "X-FlowCRM-Timestamp": timestamp,
    "X-FlowCRM-Signature": `sha256=${assinatura}`,
    // O painel confere o secret em texto nesse header (integrations.config.secret).
    ...(painel ? { "x-webhook-secret": destino.secret } : {}),
  };

  try {
    // SEG-8: só https e endereço público, sem seguir redirecionamento; recusado não sai.
    const chamada = await chamarDestino(destino.url, {
      method: "POST",
      headers,
      body: corpo,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }, { fetch: (url, init) => fetch(url, init), resolverDns, urlLiberada: SANDBOX_PREFIXO });
    // Recusado ou redirecionado: nada para ler; o `definitivo` decide se volta a tentar.
    if (chamada.tipo !== "resposta") return falhaSemResposta(chamada);
    const resp = chamada.resp;
    const texto = (await resp.text().catch(() => "")).slice(0, 500);
    // Teste no painel: 422 corretor_not_found prova URL certa e secret aceito
    // (secret errado seria 401 invalid_secret).
    if (painel && ping && resp.status === 422 && texto.includes("corretor_not_found")) {
      return { ok: true, status_code: resp.status, resposta: "Painel alcançado e secret aceito (o teste não cria negócio).", erro: null };
    }
    return {
      ok: resp.ok,
      status_code: resp.status,
      resposta: texto || null,
      erro: resp.ok ? null : `O destino respondeu HTTP ${resp.status}`,
    };
  } catch (err) {
    // A mensagem crua do runtime fica só no log: na tela e em last_error, o motivo em português.
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[webhook] falha de rede: ${msg.slice(0, 200)}`);
    return { ok: false, status_code: null, resposta: null, erro: erroDeRede(err, TIMEOUT_MS) };
  }
}

/** Entrega uma linha já reivindicada e grava o desfecho na entrega e no destino. */
async function processar(admin: SupabaseClient, entrega: Entrega, destino: Destino | null, cache: CacheVersoes): Promise<Resultado> {
  const agora = new Date();
  const tentativas = entrega.attempts + 1;

  const resultado: Resultado = !destino
    ? { ok: false, status_code: null, resposta: null, erro: "Destino apagado" }
    : !destino.is_active
      ? { ok: false, status_code: null, resposta: null, erro: "Destino desativado" }
      : destino.format === "receita"
        ? await entregarReceita(admin, destino, entrega, agora, cache)
        : await enviar(destino, entrega);

  // Destino desativado ou apagado não adianta tentar de novo; a receita também
  // sabe quando a falha é definitiva (4xx, receita inválida, segredo ausente).
  const definitivo = resultado.ok || !destino || !destino.is_active || tentativas >= MAX_TENTATIVAS || resultado.definitivo === true;

  const desfecho = {
    status: resultado.ok ? "success" : definitivo ? "failed" : "retrying",
    attempts: tentativas,
    next_attempt_at: resultado.ok || definitivo
      ? agora.toISOString()
      : new Date(agora.getTime() + ESPERAS_MS[tentativas - 1]).toISOString(),
    last_status_code: resultado.status_code,
    last_response: resultado.resposta,
    last_error: resultado.erro,
    delivered_at: resultado.ok ? agora.toISOString() : null,
    updated_at: agora.toISOString(),
    ...(resultado.trace ? { trace: resultado.trace } : {}),
  };
  // Entrega de receita (o trace veio): recipe_hash acompanha o trace desta
  // tentativa, e vira null quando a versão não foi gravada, para nunca juntar
  // um hash antigo com um trace novo. Se o update recusar (sem a migration a
  // coluna não existe), grava o desfecho sem ele: a entrega nunca fica presa em
  // "sending" por causa da versão. Nas outras entregas desta execução, a coluna
  // que faltou nem é tentada.
  const comHash = resultado.trace !== undefined && !(cache.semColunaHash && !resultado.recipe_hash);
  const { error: erroUpdate } = await admin.from("webhook_deliveries")
    .update(comHash ? { ...desfecho, recipe_hash: resultado.recipe_hash ?? null } : desfecho)
    .eq("id", entrega.id);
  if (erroUpdate && comHash) {
    console.error(`[receita] recipe_hash não gravado na entrega ${entrega.id}: ${erroUpdate.message}`);
    // Coluna ausente (migration não aplicada): grava só o desfecho e não tenta
    // mais a coluna neste lote. Erro passageiro: tenta de novo limpando o hash,
    // para um hash antigo nunca ficar junto do trace novo; se nem assim, grava
    // só o desfecho, para a entrega não ficar presa em "sending".
    const faltaColuna = semColunaRecipeHash(erroUpdate);
    if (faltaColuna) cache.semColunaHash = true;
    const { error: erroSegunda } = await admin.from("webhook_deliveries")
      .update(faltaColuna ? desfecho : { ...desfecho, recipe_hash: null }).eq("id", entrega.id);
    if (erroSegunda && !faltaColuna) await admin.from("webhook_deliveries").update(desfecho).eq("id", entrega.id);
  }

  if (destino?.is_active) {
    await admin.from("webhook_endpoints").update(
      resultado.ok
        ? { last_success_at: agora.toISOString(), consecutive_failures: 0 }
        : { last_failure_at: agora.toISOString(), consecutive_failures: destino.consecutive_failures + 1 },
    ).eq("id", destino.id);
  }
  return resultado;
}

/** O erro do update diz que a coluna recipe_hash não existe? (PostgREST PGRST204, Postgres 42703.) */
function semColunaRecipeHash(erro: { code?: string; message?: string }): boolean {
  return (erro.code === "PGRST204" || erro.code === "42703") && /recipe_hash/.test(erro.message ?? "");
}

async function reivindicar(admin: SupabaseClient, id: string, de: string[]): Promise<Entrega | null> {
  const { data } = await admin
    .from("webhook_deliveries")
    .update({ status: "sending", updated_at: new Date().toISOString() })
    .eq("id", id)
    .in("status", de)
    .select(CAMPOS_ENTREGA)
    .maybeSingle();
  return (data as Entrega | null) ?? null;
}

async function carregarDestino(admin: SupabaseClient, id: string): Promise<Destino | null> {
  const { data } = await admin
    .from("webhook_endpoints")
    .select("id, org_id, url, secret, headers, format, recipe, is_active, consecutive_failures")
    .eq("id", id)
    .maybeSingle();
  return (data as Destino | null) ?? null;
}

// ---- Reconstrução ("Ver o que foi enviado") ----------------------------------

/** Linha inteira de webhook_deliveries; recipe_hash só existe depois da migration. */
interface EntregaGravada extends Entrega {
  status: string;
  last_error: string | null;
  updated_at: string;
  trace?: unknown;
  recipe_hash?: string | null;
}

type Reconstruida =
  | {
    ok: true; exato: boolean; formato: Destino["format"]; evento: string; autenticacao: string;
    passos: PassoReconstruido[]; trace: TracePasso[];
  }
  | { ok: false; erro: string };

/** Desfechos gravados por processar() quando nada saiu para o destino. */
const NAO_SAIU = ["Destino apagado", "Destino desativado"];

/** Apagado, desativado ou recusado pela regra de rede (SEG-8): a tela não pode mostrar como enviado. */
function nadaSaiu(ultimoErro: string | null): boolean {
  return !!ultimoErro && (NAO_SAIU.includes(ultimoErro) || recusadaPelaRede(ultimoErro));
}

/** A recusa já é uma frase inteira, com o motivo; os outros desfechos são curtos. */
function motivoDeNaoTerSaido(ultimoErro: string): string {
  return recusadaPelaRede(ultimoErro) ? `Não saiu. ${ultimoErro}` : `Não saiu: ${ultimoErro.toLowerCase()}.`;
}

async function reconstruir(admin: SupabaseClient, entrega: EntregaGravada): Promise<Reconstruida> {
  const { data: destino } = await admin
    .from("webhook_endpoints").select("id, org_id, url, format, recipe, updated_at")
    .eq("id", entrega.endpoint_id).maybeSingle();
  if (!destino || destino.org_id !== entrega.org_id) {
    return { ok: false, erro: "Não deu para montar o envio: o destino desta entrega foi apagado." };
  }
  // O ramo sai da entrega (versão ou trace = receita), não do formato de hoje
  // do destino: um destino que trocou de formato não remonta envios antigos no
  // formato errado.
  const naoSaiu = nadaSaiu(entrega.last_error);
  const formato = formatoDaEntrega(entrega, destino.format, naoSaiu) as Destino["format"] | null;
  if (!formato) {
    return { ok: false, erro: "Não deu para montar o envio: esta entrega não guardou o passo a passo da receita (ela saiu antes de o destino virar receita, ou a tentativa foi interrompida no meio)." };
  }
  const trace = (Array.isArray(entrega.trace) ? entrega.trace : []) as TracePasso[];
  const payload = entrega.payload as unknown as Envelope;

  if (formato === "receita") {
    // A versão usada, quando foi guardada; sem ela (envio antigo, ou tabela
    // ainda não criada), a receita de hoje, avisando que pode não ser a mesma.
    let receitaBruta: unknown = destino.format === "receita" ? destino.recipe : null;
    let exato = false;
    if (typeof entrega.recipe_hash === "string" && entrega.recipe_hash) {
      const { data: versao, error } = await admin
        .from("webhook_recipe_versions").select("recipe")
        .eq("endpoint_id", destino.id).eq("hash", entrega.recipe_hash).maybeSingle();
      if (error) console.error(`[receita] versão ${entrega.recipe_hash} não lida: ${error.message}`);
      else if (versao?.recipe) { receitaBruta = versao.recipe; exato = true; }
    }
    // Destino desativado ou apagado na última tentativa: nada saiu, e o trace
    // guardado (se houver) é de uma tentativa anterior.
    if (naoSaiu) {
      const valida = validarReceita(receitaBruta);
      return {
        ok: true, exato: true, formato, evento: entrega.event,
        autenticacao: valida.ok ? descreverAuth(valida.receita.auth) : "nada saiu para o destino",
        passos: [{ id: "envio", metodo: "POST", url: "", headers: {}, corpo: null, quando: null, situacao: "nao_enviado", observacao: motivoDeNaoTerSaido(entrega.last_error!) }],
        trace: [],
      };
    }
    if (receitaBruta === null && destino.format !== "receita") {
      return { ok: false, erro: "Não deu para montar o envio: o destino mudou de formato depois deste envio e a receita usada não foi guardada." };
    }
    const validada = validarReceita(receitaBruta);
    if (validada.ok === false) {
      return { ok: false, erro: `Não deu para montar o envio: a receita ${exato ? "usada" : "de hoje"} é inválida (${validada.erros.slice(0, 3).join(" ")}).` };
    }
    const r = await reconstruirEntrega(validada.receita, payload, trace, {
      avaliar: criarAvaliador(), urlLiberada: SANDBOX_PREFIXO, agoraPadrao: entrega.updated_at,
    });
    if (r.ok === false) return { ok: false, erro: r.erro };
    return { ok: true, exato, formato, evento: r.evento, autenticacao: r.autenticacao, passos: r.passos, trace };
  }

  // flowcrm e painel_preditivo: um POST só, com o corpo montado como em enviar().
  const painel = formato === "painel_preditivo";
  const autenticacao = painel ? "secret no header x-webhook-secret" : "assinatura HMAC (X-FlowCRM-Signature)";
  const base = { ok: true as const, exato: true, formato, evento: entrega.event, autenticacao, trace };
  const naoEnviado = (observacao: string): Reconstruida => ({
    ...base,
    passos: [{ id: "envio", metodo: "POST", url: "", headers: {}, corpo: null, quando: null, situacao: "nao_enviado", observacao }],
  });
  if (naoSaiu) return naoEnviado(motivoDeNaoTerSaido(entrega.last_error!));

  const corpoObj: Record<string, unknown> | null = !painel
    ? entrega.payload
    : entrega.event === "ping"
      ? { event_type: "ping", deal: { external_id: `flowcrm-ping-${entrega.event_id}` } }
      : corpoPainelPreditivo(entrega.payload);
  if (!corpoObj) return naoEnviado("Não enviado: o Painel Preditivo só recebe eventos de negócio.");

  return {
    ...base,
    passos: [{
      id: "envio",
      metodo: "POST",
      url: destino.url,
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "FlowCRM-Webhooks/1.0",
        "X-FlowCRM-Event": entrega.event,
        "X-FlowCRM-Event-Id": entrega.event_id,
        "X-FlowCRM-Delivery": entrega.id,
      },
      corpo: JSON.stringify(corpoObj),
      quando: null,
      situacao: "enviado",
      observacao: [
        painel
          ? "A assinatura, o secret, o horário e os headers do cadastro não aparecem aqui."
          : "A assinatura, o horário e os headers do cadastro não aparecem aqui.",
        // A URL não fica guardada na entrega. Não dá para saber se o cadastro
        // mudou depois (o próprio dispatcher atualiza o destino a cada entrega),
        // então o aviso vale sempre.
        "A URL mostrada é a do cadastro de hoje.",
      ].join(" "),
    }],
  };
}

/** Admin ativo e aprovado da org dona do recurso (_shared/usuario.ts). */
async function adminDaOrg(admin: SupabaseClient, req: Request): Promise<{ orgId: string } | Response> {
  const sessao = await usuarioAtivo(req, admin);
  if (!sessao.ok) return json({ error: sessao.erro }, sessao.status);
  // A mensagem de admin fica a de antes.
  if (!sessao.usuario.ehAdmin) return json({ error: "Apenas administradores." }, 403);
  return { orgId: sessao.usuario.orgId };
}

// ---- Conexões com o sistema da empresa (function conexao) --------------------

/** Algum passo da receita saiu de verdade para o sistema (não pulado, com resposta)? */
function enviouAlgumPasso(trace: TracePasso[] | undefined): boolean {
  return (trace ?? []).some((p) => !p.pulado && typeof p.status === "number");
}

/**
 * Primeira venda de uma conexão: na 1ª entrega `deal.won` com sucesso, com ao
 * menos um passo enviado, de um destino ligado a uma conexão
 * (ferramentas_da_empresa.webhook_endpoint_id, único por destino), avisa os
 * admins uma vez só. A marca fica na coluna primeira_venda_avisada_em, gravada
 * antes do aviso por update condicional (só se ainda for nula): duas execuções
 * nunca avisam as duas, e a conversa regravar a jornada não apaga a marca.
 * Nunca lança.
 */
async function avisarPrimeiraVenda(
  admin: SupabaseClient, destino: Destino | null, entrega: Entrega, resultado: Resultado, vistos: Set<string>,
): Promise<void> {
  if (!destino || !resultado.ok || entrega.event !== "deal.won" || destino.format !== "receita") return;
  if (!enviouAlgumPasso(resultado.trace) || vistos.has(destino.id)) return;
  vistos.add(destino.id);
  try {
    // Sem maybeSingle: com o índice único há no máximo uma linha, e uma lista nunca quebra.
    const { data: linhas, error } = await admin.from("ferramentas_da_empresa")
      .select("id, nome, primeira_venda_avisada_em")
      .eq("webhook_endpoint_id", destino.id).eq("org_id", destino.org_id)
      .order("created_at", { ascending: true }).limit(1);
    const conexao = Array.isArray(linhas) ? linhas[0] : null;
    if (error || !conexao || conexao.primeira_venda_avisada_em) return;
    const { data: marcadas, error: erroMarca } = await admin.from("ferramentas_da_empresa")
      .update({ primeira_venda_avisada_em: new Date().toISOString() })
      .eq("id", conexao.id).eq("org_id", destino.org_id)
      .is("primeira_venda_avisada_em", null)
      .select("id");
    if (erroMarca || !Array.isArray(marcadas) || marcadas.length !== 1) return;
    const no = noSistema(conexao.nome as string | null);
    const { error: erroAviso } = await admin.rpc("notify_org_admins", {
      p_org: destino.org_id,
      p_event_type: "conexao_primeira_venda",
      p_title: `Sua primeira venda já está ${no}`,
      p_body: `O negócio que você fechou no CRM foi lançado ${no}, sem digitar de novo.`,
      p_entity_type: "ferramenta_da_empresa",
      p_entity_id: conexao.id,
    });
    if (erroAviso) console.error(`[conexao] aviso da primeira venda não saiu (conexão ${conexao.id}, ${erroAviso.code ?? "sem código"})`);
  } catch (err) {
    console.error(`[conexao] aviso da primeira venda falhou (destino ${destino.id}): ${err instanceof Error ? err.name : "erro"}`);
  }
}

/**
 * Acorda a sincronização das conexões (function conexao, modo cron) sem
 * esperar por ela: o cron deste dispatcher roda todo minuto e a conexao
 * escolhe as vencidas. Usa o mesmo x-cron-secret que este cron recebeu.
 * Chamada logo depois do cronAutorizado, antes do lote (achado E-11).
 */
function acordarConexoes(req: Request): void {
  const segredo = req.headers.get("x-cron-secret");
  if (!segredo) return;
  const chamada = fetch(`${SUPABASE_URL}/functions/v1/conexao`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-cron-secret": segredo,
      Authorization: `Bearer ${SERVICE_KEY}`,
      apikey: SERVICE_KEY,
    },
    body: JSON.stringify({ action: "cron" }),
    signal: AbortSignal.timeout(20_000),
  })
    .then(async (r) => { await r.body?.cancel(); if (!r.ok) console.error(`[conexao] acordar respondeu HTTP ${r.status}`); })
    .catch((err) => console.error(`[conexao] não acordou a sincronização: ${err instanceof Error ? err.message : String(err)}`));
  const runtime = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  if (runtime?.waitUntil) runtime.waitUntil(chamada);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const admin = createClient(SUPABASE_URL, SERVICE_KEY);
  const body = await req.json().catch(() => ({}));

  // ---- Botão "Testar" --------------------------------------------------------
  if (body?.action === "test") {
    const auth = await adminDaOrg(admin, req);
    if (auth instanceof Response) return auth;
    const destino = await carregarDestino(admin, String(body.endpoint_id ?? ""));
    const { data: dono } = await admin.from("webhook_endpoints").select("org_id").eq("id", String(body.endpoint_id ?? "")).maybeSingle();
    if (!destino || dono?.org_id !== auth.orgId) return json({ error: "Destino não encontrado." }, 404);

    const eventId = crypto.randomUUID();
    // Receita: o teste roda o evento de exemplo da própria receita, de verdade,
    // no destino (cria registro de teste lá). Os outros formatos mandam o ping.
    let payload: Envelope = {
      id: eventId, event: "ping", org_id: auth.orgId, occurred_at: new Date().toISOString(), source: "flowcrm",
      data: { message: "Teste de conexão do FlowCRM." },
    };
    if (destino.format === "receita") {
      const validada = validarReceita(destino.recipe);
      if (validada.ok === false) return json({ error: `Receita inválida: ${validada.erros.join(" ")}` }, 400);
      payload = envelopeDeTeste(validada.receita, auth.orgId, eventId);
    }
    const { data: criada, error } = await admin.from("webhook_deliveries").insert({
      org_id: auth.orgId,
      endpoint_id: destino.id,
      event_id: eventId,
      event: payload.event,
      status: "sending",
      payload,
    }).select(CAMPOS_ENTREGA).single();
    if (error || !criada) return json({ error: `Não foi possível registrar o teste: ${error?.message}` }, 500);

    // Teste é uma tentativa só: não entra na fila de novas tentativas.
    const resultado = await processar(admin, { ...(criada as Entrega), attempts: MAX_TENTATIVAS - 1 }, destino, novoCache());
    return json(
      resultado.ok
        ? { ok: true, status_code: resultado.status_code, resposta: resultado.resposta, trace: resultado.trace }
        : { error: resultado.erro, status_code: resultado.status_code, resposta: resultado.resposta, trace: resultado.trace },
      resultado.ok ? 200 : 502,
    );
  }

  // ---- Prévia de receita (editor) ------------------------------------------------
  // { action: "preview", recipe } valida e monta as requisições do evento de teste
  // sem enviar nada e sem ler o Vault. Serve para o editor antes de salvar e para
  // o agente conferir o que vai sair. Com endpoint_id, usa a receita gravada.
  if (body?.action === "preview") {
    const auth = await adminDaOrg(admin, req);
    if (auth instanceof Response) return auth;
    let receitaBruta: unknown = body.recipe;
    if (receitaBruta === undefined && body.endpoint_id) {
      const { data: dono } = await admin.from("webhook_endpoints").select("org_id, recipe").eq("id", String(body.endpoint_id)).maybeSingle();
      if (!dono || dono.org_id !== auth.orgId) return json({ error: "Destino não encontrado." }, 404);
      receitaBruta = dono.recipe;
    }
    // Receita inválida é resultado da validação, não erro do servidor: vai em 200
    // com a lista, para a tela mostrar cada ponto a corrigir.
    const validada = validarReceita(receitaBruta);
    if (validada.ok === false) return json({ ok: false, erros: validada.erros });
    const previa = await preverEntrega(validada.receita, envelopeDeTeste(validada.receita, auth.orgId), { avaliar: criarAvaliador(), urlLiberada: SANDBOX_PREFIXO });
    return json(previa.ok ? previa : { ok: false, erros: [previa.erro] });
  }

  // ---- "Ver o que foi enviado" -----------------------------------------------
  // { action: "reconstruir", delivery_id } remonta o que a entrega mandou, sem
  // enviar nada e sem ler o Vault. A autenticação só aparece descrita.
  if (body?.action === "reconstruir") {
    const auth = await adminDaOrg(admin, req);
    if (auth instanceof Response) return auth;
    // select("*"): funciona com ou sem a coluna recipe_hash (migration 20261106200000).
    const { data: entrega } = await admin.from("webhook_deliveries").select("*").eq("id", String(body.delivery_id ?? "")).maybeSingle();
    if (!entrega || entrega.org_id !== auth.orgId) return json({ error: "Entrega não encontrada." }, 404);
    return json(await reconstruir(admin, entrega as EntregaGravada));
  }

  // ---- Botão "Reenviar" ------------------------------------------------------
  if (body?.action === "redeliver") {
    const auth = await adminDaOrg(admin, req);
    if (auth instanceof Response) return auth;
    const { data: alvo } = await admin.from("webhook_deliveries").select("org_id").eq("id", String(body.delivery_id ?? "")).maybeSingle();
    if (!alvo || alvo.org_id !== auth.orgId) return json({ error: "Entrega não encontrada." }, 404);

    // Reenvio manual recomeça a contagem: é uma decisão do admin, não da fila.
    await admin.from("webhook_deliveries").update({ attempts: 0 }).eq("id", body.delivery_id).in("status", ["failed", "retrying"]);
    const entrega = await reivindicar(admin, String(body.delivery_id), ["failed", "retrying"]);
    if (!entrega) return json({ error: "Só dá para reenviar entregas que falharam ou estão aguardando nova tentativa." }, 409);
    const destinoReenvio = await carregarDestino(admin, entrega.endpoint_id);
    const resultado = await processar(admin, entrega, destinoReenvio, novoCache());
    await avisarPrimeiraVenda(admin, destinoReenvio, entrega, resultado, new Set());
    return json(
      resultado.ok ? { ok: true, status_code: resultado.status_code } : { error: resultado.erro, status_code: resultado.status_code },
      resultado.ok ? 200 : 502,
    );
  }

  // ---- Fila (cron) -----------------------------------------------------------
  if (!(await cronAutorizado(req, admin))) return naoAutorizado();

  // E-11: acorda a sincronização das conexões logo no começo, sem esperar:
  // um lote lento (até 100 entregas, 10 s cada) pode passar do limite de tempo
  // da function e morrer antes do fim.
  acordarConexoes(req);

  await admin.from("webhook_deliveries")
    .update({ status: "retrying", last_error: "Execução anterior interrompida; reenviando" })
    .eq("status", "sending")
    .lt("updated_at", new Date(Date.now() - SENDING_TRAVADO_MS).toISOString());

  const { data: candidatas } = await admin
    .from("webhook_deliveries")
    .select("id")
    .in("status", ["pending", "retrying"])
    .lte("next_attempt_at", new Date().toISOString())
    .order("next_attempt_at", { ascending: true })
    .limit(LOTE);

  const destinos = new Map<string, Destino | null>();
  const cache = novoCache();
  const vendasAvisadas = new Set<string>();
  let enviadas = 0;
  let falhas = 0;
  for (const { id } of candidatas ?? []) {
    const entrega = await reivindicar(admin, id, ["pending", "retrying"]);
    if (!entrega) continue; // outra execução pegou
    if (!destinos.has(entrega.endpoint_id)) {
      destinos.set(entrega.endpoint_id, await carregarDestino(admin, entrega.endpoint_id));
    }
    const destino = destinos.get(entrega.endpoint_id) ?? null;
    const resultado = await processar(admin, entrega, destino, cache);
    await avisarPrimeiraVenda(admin, destino, entrega, resultado, vendasAvisadas);
    // O contador de falhas seguidas é lido uma vez por execução: atualiza a cópia.
    if (destino) destino.consecutive_failures = resultado.ok ? 0 : destino.consecutive_failures + 1;
    if (resultado.ok) enviadas++;
    else falhas++;
  }

  return json({ ok: true, enviadas, falhas });
});
