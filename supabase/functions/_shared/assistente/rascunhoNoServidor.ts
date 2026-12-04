// O rascunho do "Seu dia" no servidor (docs/spec-assistente-seu-dia.md, seção
// 1b): lê a conversa com o login da pessoa, decide a janela de 24 h, monta o
// pedido (rascunho.ts) e chama a IA. Puro: o banco e a IA chegam como
// dependências (o index.ts passa o `db` da pessoa e o chamarIA), para o vitest
// testar. Só lê: não grava nada e não envia nada ao cliente.

import { blocoDoLead, lerMemoria } from "../leadState.ts";
import {
  idDaConversa, janelaFechadaNoServidor, lerRascunho, MAX_MENSAGENS_NO_PEDIDO, MAX_RASCUNHO, MAX_TOKENS_DO_RASCUNHO,
  montarPedidoDoRascunho, MSG_CONVERSA_ENCERRADA, MSG_CONVERSA_INVALIDA, MSG_CONVERSA_NAO_ENCONTRADA, MSG_SEM_RASCUNHO,
  provedorUsaTemplate, type PedidoDoRascunho, type RespostaDoRascunho,
} from "./rascunho.ts";

export interface RespostaDoBanco {
  data: unknown;
  error: { message?: string; code?: string | null } | null;
}

/**
 * O pedaço do supabase-js que o rascunho usa, só de leitura: sem insert,
 * update nem rpc, o rascunho não tem como gravar nem enviar nada.
 */
export interface ConsultaDoRascunho extends PromiseLike<RespostaDoBanco> {
  select(colunas: string): ConsultaDoRascunho;
  eq(coluna: string, valor: unknown): ConsultaDoRascunho;
  order(coluna: string, opcoes: { ascending: boolean }): ConsultaDoRascunho;
  limit(n: number): ConsultaDoRascunho;
  maybeSingle(): PromiseLike<RespostaDoBanco>;
}

export interface BancoDoRascunho {
  from(tabela: string): ConsultaDoRascunho;
}

export interface DepsDoRascunho {
  /** O client com o login da pessoa (o `db` do index.ts): o RLS vale. Nunca o admin. */
  db: BancoDoRascunho;
  orgId: string;
  /**
   * A IA na tarefa "chat", com a chave da organização (o admin do index.ts só
   * entra aqui). Devolve o texto; lança ErroIA quando a fila inteira falha.
   */
  chamarModelo(pedido: { sistema: string; usuario: string; maxTokens: number }): Promise<string>;
  /** A hora do pedido, em ms. */
  agora: number;
}

export type ResultadoDoRascunho =
  | { status: 200; corpo: RespostaDoRascunho }
  | { status: 400 | 404 | 409 | 502; corpo: { error: string } };

/** Na segunda tentativa (a primeira veio vazia ou longa demais), o pedido lembra o teto. */
export const LEMBRETE_DO_TAMANHO = `\n\nLembrete: escreva só a mensagem, com no máximo ${MAX_RASCUNHO} caracteres.`;

const COLUNAS_DA_CONVERSA = "id, channel, provider, status, is_demo, contact_id, deal_id, channel_contact_name";
const COLUNAS_DA_JANELA = "direction, sent_at, is_internal_note";
const COLUNAS_DA_MENSAGEM = "direction, content, type, is_from_ai, sent_at";

interface ConversaLida {
  id: string;
  channel: string;
  provider: string;
  status: string;
  is_demo: boolean;
  contact_id: string | null;
  deal_id: string | null;
  channel_contact_name: string | null;
}

type Linha = Record<string, unknown>;

const texto = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/** Erro sem dado pessoal: só o código do Postgres (a mensagem pode trazer nome ou telefone). */
function erroDoBanco(oQue: string, e: RespostaDoBanco["error"]): Error {
  return new Error(`rascunho: ${oQue} (código ${e?.code ? String(e.code) : "sem código"})`);
}

function linhas(data: unknown): Linha[] {
  return Array.isArray(data) ? data.filter((l): l is Linha => !!l && typeof l === "object") : [];
}

/** A conversa como a pessoa a vê (RLS) e da org dela; null quando não vê. */
async function lerConversa(deps: DepsDoRascunho, id: string): Promise<ConversaLida | null> {
  const { data, error } = await deps.db.from("conversations").select(COLUNAS_DA_CONVERSA)
    .eq("org_id", deps.orgId).eq("id", id).maybeSingle();
  if (error) throw erroDoBanco("não leu a conversa", error);
  const c = data && typeof data === "object" ? (data as Linha) : null;
  if (!c || typeof c.id !== "string") return null;
  return {
    id: c.id,
    channel: String(c.channel ?? ""),
    provider: String(c.provider ?? ""),
    status: String(c.status ?? ""),
    is_demo: c.is_demo === true,
    contact_id: texto(c.contact_id) || null,
    deal_id: texto(c.deal_id) || null,
    channel_contact_name: texto(c.channel_contact_name) || null,
  };
}

/** A última mensagem do cliente, numa consulta própria: a janela não depende das 20 do pedido. */
async function ultimaDoCliente(deps: DepsDoRascunho, conversaId: string) {
  const { data, error } = await deps.db.from("conversation_messages").select(COLUNAS_DA_JANELA)
    .eq("org_id", deps.orgId).eq("conversation_id", conversaId).eq("direction", "inbound").eq("is_internal_note", false)
    .order("sent_at", { ascending: false }).limit(1);
  if (error) throw erroDoBanco("não leu a última mensagem do cliente", error);
  return linhas(data).map((m) => ({
    direction: String(m.direction ?? ""),
    sent_at: String(m.sent_at ?? ""),
    is_internal_note: m.is_internal_note === true,
  }));
}

const ROTULO_DA_MIDIA: Record<string, string> = {
  audio: "[áudio]",
  image: "[imagem]",
  video: "[vídeo]",
  document: "[documento]",
  sticker: "[figurinha]",
};

/** O texto da mensagem; mídia sem texto vira o rótulo dela, para o modelo saber que o cliente mandou algo. */
function textoDaMensagem(m: Linha): string {
  const conteudo = texto(m.content);
  if (conteudo) return conteudo;
  const tipo = String(m.type ?? "");
  return Object.prototype.hasOwnProperty.call(ROTULO_DA_MIDIA, tipo) ? ROTULO_DA_MIDIA[tipo] : "[mídia]";
}

function quemFala(m: Linha): "cliente" | "equipe" | "ia" {
  if (m.direction === "inbound") return "cliente";
  return m.is_from_ai === true ? "ia" : "equipe";
}

/** As últimas MAX_MENSAGENS_NO_PEDIDO, sem nota interna, em ordem de envio. */
async function lerMensagens(deps: DepsDoRascunho, conversaId: string): Promise<PedidoDoRascunho["mensagens"]> {
  const { data, error } = await deps.db.from("conversation_messages").select(COLUNAS_DA_MENSAGEM)
    .eq("org_id", deps.orgId).eq("conversation_id", conversaId).eq("is_internal_note", false)
    .order("sent_at", { ascending: false }).limit(MAX_MENSAGENS_NO_PEDIDO);
  if (error) throw erroDoBanco("não leu as mensagens", error);
  // O corte de cada uma (MAX_CARACTERES_POR_MENSAGEM) é do montarPedidoDoRascunho.
  return linhas(data).reverse().map((m) => ({ de: quemFala(m), texto: textoDaMensagem(m), em: String(m.sent_at ?? "") }));
}

async function lerContato(deps: DepsDoRascunho, contatoId: string | null): Promise<Linha | null> {
  if (!contatoId) return null;
  const { data, error } = await deps.db.from("contacts").select("first_name, last_name, client_memory")
    .eq("org_id", deps.orgId).eq("id", contatoId).maybeSingle();
  if (error) throw erroDoBanco("não leu o contato", error);
  return data && typeof data === "object" ? (data as Linha) : null;
}

/**
 * O negócio da conversa, só aberto (como no ai-reply): o fechado contaria uma
 * etapa que já passou. Sem o valor: o rascunho não fala de preço que a conversa não trouxe.
 */
async function lerNegocio(deps: DepsDoRascunho, negocioId: string | null): Promise<PedidoDoRascunho["negocio"]> {
  if (!negocioId) return null;
  const { data, error } = await deps.db.from("deals").select("title, status, stage:pipeline_stages(name)")
    .eq("org_id", deps.orgId).eq("id", negocioId).maybeSingle();
  if (error) throw erroDoBanco("não leu o negócio", error);
  const n = data && typeof data === "object" ? (data as Linha) : null;
  if (!n || n.status !== "open") return null;
  const etapa = (Array.isArray(n.stage) ? n.stage[0] : n.stage) as Linha | null | undefined;
  return { titulo: texto(n.title), etapa: texto(etapa?.name) || null };
}

/**
 * A memória do contato em texto: só os fatos do blocoDoLead, as linhas "- "
 * ("- Empresa: ACME [confirmado pela equipe]"). A moldura <contexto_do_lead> e a
 * frase "Use o contexto acima..." são do prompt da IA de atendimento; aqui
 * tudo da memória é dado, e instrução dentro do dado não serve.
 */
export function memoriaDoContato(clientMemory: unknown): string {
  return blocoDoLead(lerMemoria(clientMemory), null).split("\n").filter((linha) => linha.startsWith("- ")).join("\n");
}

async function lerEmpresa(deps: DepsDoRascunho): Promise<PedidoDoRascunho["empresa"]> {
  const { data, error } = await deps.db.from("organizations").select("name, brand_tone").eq("id", deps.orgId).maybeSingle();
  if (error) throw erroDoBanco("não leu a empresa", error);
  const o = data && typeof data === "object" ? (data as Linha) : null;
  return { nome: texto(o?.name), tom: texto(o?.brand_tone) || null };
}

/**
 * Escreve o rascunho da conversa. Contrato:
 * - id que não é uuid: 400 MSG_CONVERSA_INVALIDA, sem ler o banco;
 * - conversa que a pessoa não vê (RLS) ou de outra org: 404 MSG_CONVERSA_NAO_ENCONTRADA;
 * - conversa encerrada: 409 MSG_CONVERSA_ENCERRADA, sem ler o resto e sem
 *   chamar a IA (a tela não tem campo para o rascunho; a cota já foi gasta);
 * - WhatsApp com template (provedorUsaTemplate), fora da demonstração, sem
 *   mensagem do cliente nas últimas 24 h: 200 { janela_fechada: true }, sem
 *   ler o resto e sem chamar a IA (como o MessagePanel, a demonstração não tem janela);
 * - senão lê mensagens, contato, negócio e empresa, monta o pedido e chama a
 *   IA com MAX_TOKENS_DO_RASCUNHO; vazio ou acima de MAX_RASCUNHO tenta uma
 *   vez de novo; de novo sem rascunho: 502 MSG_SEM_RASCUNHO;
 * - erro do banco ou da IA lança (o index.ts responde como no chat).
 */
export async function escreverRascunho(deps: DepsDoRascunho, conversaId: string): Promise<ResultadoDoRascunho> {
  const id = idDaConversa(conversaId);
  if (!id) return { status: 400, corpo: { error: MSG_CONVERSA_INVALIDA } };

  const conversa = await lerConversa(deps, id);
  if (!conversa) return { status: 404, corpo: { error: MSG_CONVERSA_NAO_ENCONTRADA } };
  // Encerrada não tem campo: o rascunho seria descartado. Responde antes de gastar a IA.
  if (conversa.status === "closed") return { status: 409, corpo: { error: MSG_CONVERSA_ENCERRADA } };

  if (provedorUsaTemplate(conversa) && !conversa.is_demo) {
    const doCliente = await ultimaDoCliente(deps, conversa.id);
    if (janelaFechadaNoServidor(doCliente, deps.agora)) return { status: 200, corpo: { janela_fechada: true } };
  }

  const [mensagens, contato, negocio, empresa] = await Promise.all([
    lerMensagens(deps, conversa.id),
    lerContato(deps, conversa.contact_id),
    lerNegocio(deps, conversa.deal_id),
    lerEmpresa(deps),
  ]);
  const nomeNoCrm = [texto(contato?.first_name), texto(contato?.last_name)].filter(Boolean).join(" ");
  // A memória vira texto antes do pedido; "" (nada conhecido) não entra.
  const memoria = memoriaDoContato(contato?.client_memory);
  const pedido = montarPedidoDoRascunho({
    empresa,
    contato: { nome: nomeNoCrm || conversa.channel_contact_name || "", memoria: memoria || null },
    mensagens,
    negocio,
    agora: new Date(deps.agora).toISOString(),
  });

  for (const lembrete of ["", LEMBRETE_DO_TAMANHO]) {
    const resposta = await deps.chamarModelo({ sistema: pedido.sistema, usuario: pedido.usuario + lembrete, maxTokens: MAX_TOKENS_DO_RASCUNHO });
    const rascunho = lerRascunho(resposta);
    if (rascunho) return { status: 200, corpo: { rascunho } };
  }
  return { status: 502, corpo: { error: MSG_SEM_RASCUNHO } };
}
