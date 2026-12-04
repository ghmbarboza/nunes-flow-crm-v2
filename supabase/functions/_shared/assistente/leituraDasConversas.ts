// A leitura das respostas da IA de atendimento no banco, para o diagnóstico
// do assistente (docs/spec-assistente-diagnostico.md). Usa o ctx.db, com o JWT
// de quem pergunta (o RLS vale), e monta os pares com conversasDaIa.ts.
// Importa o tipo do client (esm.sh) pelo configIa.ts: os testes carregam este
// módulo por um caminho em variável, como o do configIa.ts.

import type { CtxLeitura } from "./configIa.ts";
import {
  AVISO_DAS_RESPOSTAS, DIAS_DA_BUSCA, MAX_CONVERSAS_DO_CONTATO, MAX_MENSAGENS_LIDAS, montarRespostas,
  type MensagemLida, type RespostaDaIA,
} from "./conversasDaIa.ts";

/**
 * A ferramenta respostas_da_ia (só administrador; a function recusa o membro).
 * Lê com ctx.db: o RLS vale, e toda consulta filtra org_id = ctx.orgId.
 *
 * Contrato:
 * - args.conversa_id (uuid): só essa conversa; id que não é uuid ou que não
 *   está na org devolve { total: 0, respostas: [], aviso, motivo: "sem_conversa" };
 * - args.contato (texto): as até MAX_CONVERSAS_DO_CONTATO conversas mais
 *   recentes da org cujo contato tem o termo no nome, no sobrenome ou no
 *   telefone, ou cujo channel_contact_name tem o termo (o termo passa pela
 *   mesma limpeza do buscar_contatos); nenhuma: motivo "sem_conversa";
 * - sem os dois: as respostas da IA dos últimos DIAS_DA_BUSCA dias, das
 *   conversas mais recentes;
 * - args.assunto e args.limite vão para montarRespostas;
 * - lê no máximo MAX_MENSAGENS_LIDAS mensagens; demonstração e nota interna
 *   nunca chegam ao resultado;
 * - devolve { total, respostas, aviso: AVISO_DAS_RESPOSTAS }, ou { erro } com a
 *   mensagem do banco.
 */
export async function respostasDaIA(ctx: CtxLeitura, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  try {
    const conversas = await conversasDoFiltro(ctx, args);
    if (!conversas) return { total: 0, respostas: [], aviso: AVISO_DAS_RESPOSTAS, motivo: "sem_conversa" };
    if (!conversas.length) return { total: 0, respostas: [], aviso: AVISO_DAS_RESPOSTAS };

    let q = ctx.db.from("conversation_messages").select(COLUNAS_DA_MENSAGEM)
      .eq("org_id", ctx.orgId)
      .in("conversation_id", conversas.map((c) => c.id));
    // Sem filtro, só o período recente: a pessoa reclama do que viu agora.
    if (!temConversa(args) && !termo(args.contato)) q = q.gte("created_at", new Date(Date.now() - DIAS_DA_BUSCA * DIA_MS).toISOString());
    const { data, error } = await q.order("created_at", { ascending: false }).limit(MAX_MENSAGENS_LIDAS);
    if (error) return { erro: error.message };

    const contatos = Object.fromEntries(conversas.map((c) => [c.id, nomeDaConversa(c)]));
    const respostas = montarRespostas((data ?? []) as unknown as MensagemLida[], contatos, {
      assunto: typeof args.assunto === "string" ? args.assunto.slice(0, MAX_ASSUNTO) : undefined,
      limite: Number(args.limite) || undefined,
    });
    return { total: respostas.length, respostas, aviso: AVISO_DAS_RESPOSTAS };
  } catch (e) {
    return { erro: e instanceof Error ? e.message : String(e) };
  }
}

const DIA_MS = 86_400_000;
/** Conversas lidas quando não há filtro: as mais recentes do período. */
const CONVERSAS_SEM_FILTRO = 20;
/** Contatos achados pelo termo antes de buscar as conversas deles. */
const CONTATOS_DO_TERMO = 20;
/** Vizinhas lidas de cada lado da resposta, para achar o cliente antes e o depois. */
const VIZINHAS_DO_CASO = 10;
const MAX_ASSUNTO = 80;
const COLUNAS_DA_MENSAGEM = "id, conversation_id, direction, content, is_from_ai, is_internal_note, is_demo, created_at";
const COLUNAS_DA_CONVERSA = "id, contact_id, channel_contact_name, last_message_at, contacts(first_name, last_name)";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface ConversaLida {
  id: string;
  channel_contact_name: string | null;
  contacts: { first_name?: string | null; last_name?: string | null } | null;
}

/** A mesma limpeza do buscar_contatos (ferramentas.ts): tira o que quebraria o filtro `or` do PostgREST. */
const termo = (v: unknown) => String(v ?? "").replace(/[,()%*\\]/g, " ").trim().slice(0, 80);
const temConversa = (args: Record<string, unknown>) => args.conversa_id != null && String(args.conversa_id).trim() !== "";

function nomeDaConversa(c: ConversaLida): string | null {
  const contato = Array.isArray(c.contacts) ? c.contacts[0] : c.contacts;
  const nome = contato ? [contato.first_name, contato.last_name].filter(Boolean).join(" ").trim() : "";
  return nome || c.channel_contact_name || null;
}

/**
 * As conversas do filtro. null: o filtro não achou conversa (sem_conversa).
 * Lista vazia sem filtro: a org não teve conversa no período.
 */
async function conversasDoFiltro(ctx: CtxLeitura, args: Record<string, unknown>): Promise<ConversaLida[] | null> {
  if (temConversa(args)) {
    const id = String(args.conversa_id).trim();
    // O id entra no filtro só depois da regex: nada de texto livre no PostgREST.
    if (!UUID.test(id)) return null;
    const { data, error } = await ctx.db.from("conversations").select(COLUNAS_DA_CONVERSA).eq("org_id", ctx.orgId).eq("id", id).maybeSingle();
    if (error) throw new Error(error.message);
    return data ? [data as unknown as ConversaLida] : null;
  }

  const t = termo(args.contato);
  if (t) {
    const palavras = t.split(/\s+/).filter(Boolean);
    const digitos = t.replace(/\D/g, "");
    const filtros = palavras.length > 1
      // Nome e sobrenome: a primeira palavra no nome e a última no sobrenome.
      ? [`and(first_name.ilike.%${palavras[0]}%,last_name.ilike.%${palavras[palavras.length - 1]}%)`]
      : [`first_name.ilike.%${t}%`, `last_name.ilike.%${t}%`];
    if (digitos.length >= 4) filtros.push(`phone.ilike.%${digitos}%`, `whatsapp_phone.ilike.%${digitos}%`);
    const contatos = await ctx.db.from("contacts").select("id")
      .eq("org_id", ctx.orgId).is("merged_into_id", null).or(filtros.join(",")).limit(CONTATOS_DO_TERMO);
    if (contatos.error) throw new Error(contatos.error.message);
    const ids = (contatos.data ?? []).map((c) => String((c as { id: string }).id)).filter((id) => UUID.test(id));

    let q = ctx.db.from("conversations").select(COLUNAS_DA_CONVERSA).eq("org_id", ctx.orgId);
    // O termo inteiro também casa com o nome que o canal deu ao contato.
    q = ids.length ? q.or(`contact_id.in.(${ids.join(",")}),channel_contact_name.ilike.%${t}%`) : q.ilike("channel_contact_name", `%${t}%`);
    const { data, error } = await q.order("last_message_at", { ascending: false }).limit(MAX_CONVERSAS_DO_CONTATO);
    if (error) throw new Error(error.message);
    return data?.length ? (data as unknown as ConversaLida[]) : null;
  }

  const desde = new Date(Date.now() - DIAS_DA_BUSCA * DIA_MS).toISOString();
  const { data, error } = await ctx.db.from("conversations").select(COLUNAS_DA_CONVERSA)
    .eq("org_id", ctx.orgId).gte("last_message_at", desde)
    .order("last_message_at", { ascending: false }).limit(CONVERSAS_SEM_FILTRO);
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as ConversaLida[];
}

/**
 * O caso de um ajuste: a resposta da IA `mensagemId`, com o cliente antes e o
 * depois (os mesmos papéis de montarRespostas). Lê com ctx.db.
 *
 * Contrato: null quando o id não é uuid, a mensagem não existe ou é de outra
 * org, não é da IA (outbound com is_from_ai), é nota interna, é de
 * demonstração ou não tem texto. Nunca lança por dado ausente; erro do banco
 * lança.
 */
export async function lerCaso(ctx: CtxLeitura, mensagemId: string): Promise<RespostaDaIA | null> {
  const id = String(mensagemId ?? "").trim();
  if (!UUID.test(id)) return null;
  const { data: m, error } = await ctx.db.from("conversation_messages").select(COLUNAS_DA_MENSAGEM)
    .eq("org_id", ctx.orgId).eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  const msg = m as unknown as MensagemLida | null;
  if (!msg || msg.direction !== "outbound" || msg.is_from_ai !== true || msg.is_internal_note || msg.is_demo || !String(msg.content ?? "").trim()) return null;

  // Só as mensagens do cliente em volta: com uma única resposta da IA na lista,
  // montarRespostas acha os papéis do mesmo jeito que na ferramenta.
  const conversaId = msg.conversation_id;
  const quando = msg.created_at;
  const vizinhas = (ascending: boolean) => {
    const q = ctx.db.from("conversation_messages").select(COLUNAS_DA_MENSAGEM)
      .eq("org_id", ctx.orgId).eq("conversation_id", conversaId).eq("direction", "inbound");
    return (ascending ? q.gte("created_at", quando) : q.lte("created_at", quando))
      .order("created_at", { ascending }).limit(VIZINHAS_DO_CASO);
  };
  const [antes, depois, conversa] = await Promise.all([
    vizinhas(false),
    vizinhas(true),
    ctx.db.from("conversations").select(COLUNAS_DA_CONVERSA).eq("org_id", ctx.orgId).eq("id", conversaId).maybeSingle(),
  ]);
  for (const r of [antes, depois, conversa]) if (r.error) throw new Error(r.error.message);

  const lidas = [msg, ...((antes.data ?? []) as unknown as MensagemLida[]), ...((depois.data ?? []) as unknown as MensagemLida[])];
  const contatos = { [conversaId]: conversa.data ? nomeDaConversa(conversa.data as unknown as ConversaLida) : null };
  return montarRespostas(lidas, contatos, { limite: 1 }).find((r) => r.mensagem_id === id) ?? null;
}
