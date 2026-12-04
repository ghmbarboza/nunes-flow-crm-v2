// Ações da function `conexao` pedidas pelo app (módulo puro): preparar,
// conferir, ativar e desconectar. O banco, o cofre e o executor da receita
// entram por injeção; o index.ts da function liga tudo.

import { GANHOS_FAZER } from "../sistemas/ganhos.ts";
import { aplicarGuarda, GUARDA_DA_SINCRONIZACAO, type CompilarExpressao } from "../guarda.ts";
import { conferirCartao, hostsDaReceita, hostsForaDaLista } from "./cartaoAssinado.ts";
import { mensagemDoMotivo } from "./mensagens.ts";
import { bytesDoJson, cortar, ehObjeto } from "./normalizar.ts";
import { LIMITE_JSON_55KB, LIMITE_ULTIMO_ERRO } from "./sincronizar.ts";
import type {
  AreaConferencia, CamposConexao, Conexao, Motivo, MotivoDaAcao, ReceitaMinima, ResultadoConferir, ResultadoValidacao,
} from "./tipos.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function ehUuid(v: unknown): v is string {
  return typeof v === "string" && UUID.test(v);
}

/** Serviço do cofre da conexão: "conexao_" + os 8 primeiros hex do id (mesmo formato do banco e da conexao-oauth). */
export function servicoDaConexao(ferramentaId: string): string {
  if (!ehUuid(ferramentaId)) throw new Error("id da conexão inválido");
  return `conexao_${ferramentaId.toLowerCase().replace(/-/g, "").slice(0, 8)}`;
}

/**
 * Cópia da receita com todo campo "segredo" (em qualquer nível: auth e o que
 * mais vier) trocado pelo serviço da conexão.
 */
export function trocarSegredo<T>(receita: T, servico: string): T {
  const andar = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(andar);
    if (!ehObjeto(v)) return v;
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) out[k] = k === "segredo" && typeof x === "string" ? servico : andar(x);
    return out;
  };
  return andar(receita) as T;
}

/** Endereço do destino: base_url da receita, ou a origem do primeiro endereço https completo dela. */
export function enderecoDoDestino(receita: ReceitaMinima): string | null {
  if (typeof receita.base_url === "string" && /^https:\/\//i.test(receita.base_url)) return receita.base_url;
  let achado: string | null = null;
  const andar = (v: unknown) => {
    if (achado) return;
    if (Array.isArray(v)) { v.forEach(andar); return; }
    if (!ehObjeto(v)) return;
    if (typeof v.url === "string" && /^https:\/\//i.test(v.url)) {
      try { achado = new URL(v.url).origin; return; } catch { /* segue */ }
    }
    Object.values(v).forEach(andar);
  };
  andar(receita.eventos);
  andar(receita.leituras);
  return achado;
}

// ---------------------------------------------------------------------------
// preparar
// ---------------------------------------------------------------------------

/**
 * Guarda que impede o contato trazido pela sincronização de voltar como
 * cadastro no sistema do dono: ele tem custom_fields.external_id. A regra
 * mora em `_shared/guarda.ts` (fonte única com o Studio, D-10).
 */
export { GUARDA_DA_SINCRONIZACAO };

/**
 * Cópia da receita com a guarda em TODO passo de `contact.created` (junto com
 * o `quando` que já houver). Em todo passo, e não só no 1º: o executor pula
 * só o passo cujo `quando` é falso e segue para o próximo (receita.ts,
 * `if (vale !== true) { … continue; }`), e o 2º passo do Tiny ("incluir se
 * não achou") cadastraria o contato do mesmo jeito. Lança quando um `quando`
 * não dá para guardar com segurança (o `preparar` devolve os erros).
 */
export function comGuardaDaSincronizacao<T>(receita: T, compilar?: CompilarExpressao | null): T {
  const r = aplicarGuarda(receita, compilar);
  if (!r.ok) throw new Error((r as { erros: string[] }).erros.join(" · "));
  return r.receita;
}

export interface DadosDoDestino {
  name: string;
  url: string;
  format: "receita";
  recipe: unknown;
  events: string[];
  is_active: false;
}

/** O destino ligado à linha, como está no banco. */
export interface DestinoLido { is_active: boolean; format: string | null; recipe: unknown; name?: string | null }

/** Sufixo do nome que o `preparar` dá ao destino: "Bling (conexão)". */
export const SUFIXO_DO_DESTINO = " (conexão)";

/**
 * O destino foi criado pela `conexao` desta linha? A marca é o segredo: o
 * `preparar` troca todo campo "segredo" da receita pelo serviço da conexão
 * (`conexao_<8 hex do id>`), e só ele grava esse serviço numa receita. Uma
 * marca nova na receita (`recipe.origem`) não serve: o validarReceita recusa
 * campo desconhecido, e o webhook-dispatcher valida a receita antes de toda
 * entrega.
 */
export function criadoPelaConexao(destino: DestinoLido, servico: string): boolean {
  if (destino.format !== "receita" || !ehObjeto(destino.recipe)) return false;
  const segredos: unknown[] = [];
  const andar = (v: unknown) => {
    if (Array.isArray(v)) { v.forEach(andar); return; }
    if (!ehObjeto(v)) return;
    for (const [k, x] of Object.entries(v)) {
      if (k === "segredo") segredos.push(x);
      else andar(x);
    }
  };
  andar(destino.recipe);
  // Receita sem chave nenhuma (sistema aberto): vale o nome que o preparar deu.
  if (!segredos.length) return typeof destino.name === "string" && destino.name.endsWith(SUFIXO_DO_DESTINO);
  return segredos.every((x) => x === servico);
}

/**
 * O que decide para onde a receita pode mandar a chave (guarda do domínio).
 * - Sistema do catálogo com receita: os hosts da receita do cartão.
 * - Fora do catálogo (ou cartão sem receita): os hosts que o `analisar` (ou o
 *   `corrigir`) assinou para esta org e esta conexão.
 */
export interface DominioDaConexao {
  /** A receita do cartão do sistema da linha; null fora do catálogo ou no cartão sem receita. */
  receitaDoCatalogo: unknown | null;
  /** Vindos do pedido (o front guarda o que o `analisar` devolveu). */
  hosts?: unknown;
  assinatura?: unknown;
  /** A SUPABASE_SERVICE_ROLE_KEY: a chave da assinatura sai dela. */
  segredo: string;
}

/** Fala da recusa da guarda do domínio. */
export const MSG_DOMINIO_NAO_APROVADO =
  "Não deu para preparar a conexão: o endereço do sistema não é o que eu conferi no manual. Nada foi gravado.";

/** Por que a receita não pode ir para os hosts dela (vazio quando pode). */
export async function errosDoDominio(
  conexao: Pick<Conexao, "id" | "org_id">, receita: Record<string, unknown>, d: DominioDaConexao, compilar?: CompilarExpressao | null,
): Promise<string[]> {
  if (d.receitaDoCatalogo !== null && d.receitaDoCatalogo !== undefined) {
    return hostsForaDaLista(receita, hostsDaReceita(d.receitaDoCatalogo, compilar), compilar);
  }
  const hosts = Array.isArray(d.hosts) ? d.hosts.filter((h): h is string => typeof h === "string") : null;
  if (!hosts || typeof d.assinatura !== "string") return ["sem a assinatura do manual conferido"];
  const valida = await conferirCartao(d.segredo, { org_id: conexao.org_id, ferramenta_id: conexao.id, hosts, receita }, d.assinatura);
  if (!valida) return ["a assinatura não é desta receita, desta conexão ou desta empresa"];
  return hostsForaDaLista(receita, hosts, compilar);
}

export interface DepsPreparar<R> {
  validarReceita(valor: unknown): ResultadoValidacao<R>;
  /**
   * O compilador do JSONata, para a guarda conferir o `quando` pela árvore
   * (`_shared/guarda.ts`). Sem ele, vale a conferência pelo texto.
   */
  compilar?: CompilarExpressao | null;
  /** O destino ligado (desta org), ou null quando não existe mais. */
  lerDestino(id: string): Promise<DestinoLido | null>;
  criarDestino(dados: DadosDoDestino): Promise<string>;
  atualizarDestino(id: string, dados: DadosDoDestino): Promise<void>;
  gravar(campos: CamposConexao): Promise<void>;
  /** Nome do sistema no catálogo, quando a conexão é de um sistema mapeado. */
  nomeDoCatalogo?: string | null;
  /** A guarda do domínio. */
  dominio: DominioDaConexao;
}

export type RespostaPreparar =
  | { ok: true; webhook_endpoint_id: string }
  | { ok: false; motivo: MotivoDaAcao; erro: string; erros?: string[] };

export function nomeDaConexao(conexao: Pick<Conexao, "nome">, nomeDoCatalogo?: string | null, receita?: ReceitaMinima): string {
  return (conexao.nome ?? "").trim() || (nomeDoCatalogo ?? "").trim() || (receita?.nome ?? "").trim() || "Sistema da empresa";
}

export async function preparar<R extends ReceitaMinima>(
  conexao: Conexao, receitaBruta: unknown, deps: DepsPreparar<R>,
): Promise<RespostaPreparar> {
  const servico = servicoDaConexao(conexao.id);

  // Conexão já ligada: preparar de novo desligaria o destino (events vazio,
  // is_active false) e a venda deixaria de ser lançada até o ativar. O front
  // não chama nesse caso; esta é a guarda do servidor. Desconectada ou
  // conectando: pode preparar.
  if (conexao.status === "conectada") {
    const nome = nomeDaConexao(conexao, deps.nomeDoCatalogo);
    return { ok: false, motivo: "ja_conectada", erro: `O ${nome} já está conectado. Nada foi mudado.` };
  }

  // Destino que outra integração ligou a esta linha (o Studio): nunca é
  // sobrescrito. Ativo: a conexão já existe por lá. Desligado: fica como está
  // e esta conexão ganha um destino próprio.
  let destinoId = conexao.webhook_endpoint_id;
  if (destinoId) {
    const d = await deps.lerDestino(destinoId);
    if (!d) destinoId = null;
    else if (!criadoPelaConexao(d, servico)) {
      if (d.is_active) {
        const nome = nomeDaConexao(conexao, deps.nomeDoCatalogo);
        return { ok: false, motivo: "ja_conectada", erro: `O ${nome} já está conectado por outra integração. Nada foi mudado nela.` };
      }
      destinoId = null;
    }
  }

  if (!ehObjeto(receitaBruta)) {
    return { ok: false, motivo: "receita_invalida", erro: "Não deu para preparar a conexão: a receita não veio." };
  }
  // Guarda do domínio, antes de qualquer gravação: a receita vem do front, e
  // é ela que diz para onde a chave do dono vai.
  const errosDeDominio = await errosDoDominio(conexao, receitaBruta, deps.dominio, deps.compilar);
  if (errosDeDominio.length) {
    return { ok: false, motivo: "dominio_nao_aprovado", erro: MSG_DOMINIO_NAO_APROVADO, erros: errosDeDominio.slice(0, 20) };
  }
  const guardada = aplicarGuarda(trocarSegredo(receitaBruta, servico), deps.compilar);
  if (guardada.ok === false) {
    return { ok: false, motivo: "receita_invalida", erro: "Não deu para preparar a conexão: a receita tem pontos a corrigir.", erros: guardada.erros.slice(0, 20) };
  }
  const validada = deps.validarReceita(guardada.receita);
  if (validada.ok === false) {
    return { ok: false, motivo: "receita_invalida", erro: "Não deu para preparar a conexão: a receita tem pontos a corrigir.", erros: validada.erros.slice(0, 20) };
  }
  const receita = validada.receita;
  const url = enderecoDoDestino(receita);
  if (!url) {
    return { ok: false, motivo: "receita_invalida", erro: "Não deu para preparar a conexão: a receita não diz o endereço do sistema.", erros: ["base_url ausente"] };
  }

  const dados: DadosDoDestino = {
    name: `${nomeDaConexao(conexao, deps.nomeDoCatalogo, receita)}${SUFIXO_DO_DESTINO}`,
    url,
    format: "receita",
    recipe: receita,
    events: [],
    is_active: false,
  };
  if (destinoId) await deps.atualizarDestino(destinoId, dados);
  else destinoId = await deps.criarDestino(dados);

  // Receita nova: a conferência anterior não vale para ela (o ativar exige conferir de novo).
  await deps.gravar({ webhook_endpoint_id: destinoId, segredo: servico, status: "conectando", conferida_em: null });
  return { ok: true, webhook_endpoint_id: destinoId };
}

// ---------------------------------------------------------------------------
// conferir (só lê; nunca grava no sistema do dono)
// ---------------------------------------------------------------------------

export interface DepsConferir<R> {
  carregarReceita(): Promise<{ ok: true; receita: R } | { ok: false; erro: string }>;
  conferir(receita: R, areas: AreaConferencia[]): Promise<ResultadoConferir>;
  gravar(campos: CamposConexao): Promise<void>;
  agoraIso(): string;
}

export type RespostaConferir =
  | { ok: true; areas: Extract<ResultadoConferir, { ok: true }>["areas"] }
  | { ok: false; motivo: Motivo; area: string; erro: string; trace?: unknown[] };

/** A receita traz o estoque dos produtos (mapeia `estoque` em produtos, ou tem a leitura `estoque`). */
export function receitaTemEstoque(receita: ReceitaMinima): boolean {
  const leituras = ehObjeto(receita.leituras) ? receita.leituras : {};
  if (ehObjeto(leituras.estoque)) return true;
  const produtos = leituras.produtos;
  return ehObjeto(produtos) && ehObjeto(produtos.mapear) && typeof produtos.mapear.estoque === "string";
}

/** Áreas a conferir: as liberadas em "ver" que a receita lê; sem liberação ainda, todas as que ela lê. */
export function areasDaConferencia(liberacoes: unknown, receita: ReceitaMinima): AreaConferencia[] {
  const leituras = ehObjeto(receita.leituras) ? receita.leituras : {};
  const todas = (["clientes", "produtos"] as const).filter((a) => ehObjeto(leituras[a]));
  const ver = ehObjeto(liberacoes) && Array.isArray(liberacoes.ver) ? liberacoes.ver : [];
  const liberadas = todas.filter((a) => ver.includes(a));
  return liberadas.length ? liberadas : [...todas];
}

/** Conferência a gravar, sempre dentro de 55 KB (sem as amostras, se precisar). */
export function conferenciaParaGravar(areas: Record<string, unknown>): Record<string, unknown> {
  const completa = { areas };
  if (bytesDoJson(completa) <= LIMITE_JSON_55KB) return completa;
  const semAmostra: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(areas)) semAmostra[k] = ehObjeto(v) ? { ...v, amostra: null } : v;
  return { areas: semAmostra };
}

export async function conferirConexao<R extends ReceitaMinima>(
  conexao: Conexao, deps: DepsConferir<R>,
): Promise<RespostaConferir> {
  const carregada = await deps.carregarReceita();
  if (carregada.ok === false) {
    const erro = mensagemDoMotivo("receita_invalida", null, conexao.nome);
    await deps.gravar({ ultimo_erro: cortar(erro, LIMITE_ULTIMO_ERRO) });
    return { ok: false, motivo: "receita_invalida", area: "clientes", erro };
  }
  const areas = areasDaConferencia(conexao.liberacoes, carregada.receita);
  if (!areas.length) {
    const erro = mensagemDoMotivo("receita_invalida", null, conexao.nome);
    await deps.gravar({ ultimo_erro: cortar(erro, LIMITE_ULTIMO_ERRO) });
    return { ok: false, motivo: "receita_invalida", area: "clientes", erro };
  }
  let r: ResultadoConferir;
  try {
    r = await deps.conferir(carregada.receita, areas);
  } catch {
    // Exceção do executor (o cofre fora do ar, por exemplo) é "outro": nunca
    // "chave recusada", que mandaria o dono gerar uma chave nova à toa.
    r = { ok: false, motivo: "outro", area: areas[0], erro: "exceção no executor" };
  }
  if (r.ok === false) {
    const erro = mensagemDoMotivo(r.motivo, r.area, conexao.nome);
    await deps.gravar({ ultimo_erro: cortar(erro, LIMITE_ULTIMO_ERRO) });
    // O erro técnico do executor vai junto no trace (já sem segredo); a fala usa o motivo.
    return { ok: false, motivo: r.motivo, area: r.area, erro, trace: r.trace };
  }
  const resposta = { ...r.areas };
  if (resposta.produtos) resposta.produtos = { ...resposta.produtos, com_estoque: receitaTemEstoque(carregada.receita) };
  await deps.gravar({ conferencia: conferenciaParaGravar(resposta), conferida_em: deps.agoraIso(), ultimo_erro: null });
  return { ok: true, areas: resposta };
}

// ---------------------------------------------------------------------------
// ativar
// ---------------------------------------------------------------------------

export interface DepsAtivar {
  /** Receita gravada no destino (crua). */
  receitaDoDestino(id: string): Promise<ReceitaMinima | null>;
  ligarDestino(id: string, dados: { events: string[]; is_active: boolean }): Promise<void>;
  gravar(campos: CamposConexao): Promise<void>;
  /** RPC pegar_conexoes_para_sincronizar com _ferramenta_id: a linha travada, ou null (trava viva ou não pronta). */
  pegarParaSincronizar(): Promise<Conexao | null>;
  /** Roda a 1ª sincronização sem esperar (EdgeRuntime.waitUntil). */
  sincronizarDepois(conexao: Conexao): void;
}

export type RespostaAtivar =
  | { ok: true; eventos: string[]; sincronizando: boolean }
  | { ok: false; motivo: MotivoDaAcao; erro: string };

/** Eventos ligados no destino: os das ações liberadas em "fazer" que têm passos na receita. */
export function eventosLiberados(liberacoes: unknown, receita: ReceitaMinima | null): string[] {
  const fazer = ehObjeto(liberacoes) && Array.isArray(liberacoes.fazer) ? liberacoes.fazer : [];
  const eventos = ehObjeto(receita?.eventos) ? receita!.eventos! : {};
  const out: string[] = [];
  for (const g of GANHOS_FAZER) {
    if (!fazer.includes(g.acao)) continue;
    const passos = eventos[g.evento];
    if (Array.isArray(passos) && passos.length > 0 && !out.includes(g.evento)) out.push(g.evento);
  }
  return out;
}

export function temVerLiberado(liberacoes: unknown): boolean {
  return ehObjeto(liberacoes) && Array.isArray(liberacoes.ver) && liberacoes.ver.length > 0;
}

export async function ativar(conexao: Conexao, deps: DepsAtivar): Promise<RespostaAtivar> {
  const naoPreparada = { ok: false, motivo: "nao_preparou", erro: "Não deu para ligar a conexão: ela ainda não foi preparada." } as const;
  if (!conexao.webhook_endpoint_id) return naoPreparada;
  if (!conexao.segredo) return { ok: false, motivo: "nao_guardou", erro: "Não deu para ligar a conexão: falta guardar a chave de acesso." };
  // "Conectado" só depois de uma leitura que deu certo com a chave e a receita
  // atuais: guardar a chave e preparar a receita zeram o conferida_em.
  if (!conexao.conferida_em || conexao.ultimo_erro) {
    return { ok: false, motivo: "falta_conferir", erro: "Não deu para ligar a conexão: falta conferir se a leitura funciona." };
  }
  const receita = await deps.receitaDoDestino(conexao.webhook_endpoint_id);
  if (!receita) return naoPreparada;

  const eventos = eventosLiberados(conexao.liberacoes, receita);
  // Destino ligado só com "fazer" liberado (e passos na receita para isso).
  await deps.ligarDestino(conexao.webhook_endpoint_id, { events: eventos, is_active: eventos.length > 0 });
  await deps.gravar({ status: "conectada" });

  let sincronizando = false;
  if (temVerLiberado(conexao.liberacoes)) {
    const pega = await deps.pegarParaSincronizar();
    if (pega) { deps.sincronizarDepois(pega); sincronizando = true; }
  }
  return { ok: true, eventos, sincronizando };
}

// ---------------------------------------------------------------------------
// desconectar
// ---------------------------------------------------------------------------

/** Valor que fica no cofre no lugar da chave (não serve para entrar em nada). */
export const SEGREDO_APAGADO = JSON.stringify({ desconectada: true });

export interface DepsDesconectar {
  desligarDestino(id: string): Promise<void>;
  /** Ids do cofre registrados para o serviço na org (api_keys_registry, ativos ou não). */
  segredosDoServico(servico: string): Promise<string[]>;
  /** vault_update_secret. */
  sobrescreverSegredo(secretId: string, valor: string): Promise<void>;
  /** is_active = false nos registros do serviço na org. */
  desativarRegistros(servico: string): Promise<void>;
  gravar(campos: CamposConexao): Promise<void>;
}

/**
 * Desliga o destino, desativa os registros da chave e só depois sobrescreve
 * a chave no cofre: uma renovação de token em andamento grava só em registro
 * ativo, então não regrava o token por cima da chave apagada (achado D-7).
 */
export async function desconectar(conexao: Conexao, deps: DepsDesconectar): Promise<{ ok: true }> {
  if (conexao.webhook_endpoint_id) await deps.desligarDestino(conexao.webhook_endpoint_id);
  const servico = conexao.segredo ?? servicoDaConexao(conexao.id);
  await deps.desativarRegistros(servico);
  for (const id of await deps.segredosDoServico(servico)) await deps.sobrescreverSegredo(id, SEGREDO_APAGADO);
  await deps.gravar({ status: "desconectada" });
  return { ok: true };
}

// ---------------------------------------------------------------------------
// sincronizar_agora
// ---------------------------------------------------------------------------

/** "Buscar os dados agora": no máximo uma vez a cada 5 minutos por conexão. */
export const INTERVALO_SINCRONIZAR_AGORA_MS = 5 * 60_000;

/**
 * Pode buscar agora? Não quando a última tentativa (sincronizando_ate, que
 * a rodada grava com a hora em que soltou; no futuro é trava viva ou espera
 * pedida pelo sistema) ou a última sincronização completa foi há menos de 5
 * minutos.
 */
export function podeSincronizarAgora(
  c: Pick<Conexao, "sincronizando_ate" | "sincronizada_em">, agoraMs: number,
): boolean {
  for (const v of [c.sincronizando_ate, c.sincronizada_em]) {
    const t = typeof v === "string" ? Date.parse(v) : NaN;
    if (Number.isFinite(t) && t > agoraMs - INTERVALO_SINCRONIZAR_AGORA_MS) return false;
  }
  return true;
}

const horaMs = (v: string | null | undefined): number => {
  const t = typeof v === "string" ? Date.parse(v) : NaN;
  return Number.isFinite(t) ? t : -Infinity;
};
const minutos = (ms: number): string => {
  const n = Math.max(1, Math.ceil(ms / 60_000));
  return n === 1 ? "1 minuto" : `${n} minutos`;
};

/**
 * Por que o "sincronizar agora" não roda agora (quando `podeSincronizarAgora`
 * diz não), com o tempo certo: trava viva (sincronizando_ate no futuro e a
 * cerca preenchida) é a rodada em andamento; sincronizando_ate no futuro sem
 * cerca é a espera que o sistema pediu (10 minutos fora da fila, contados de
 * quando pediu); no resto, 5 minutos contados da última tentativa ou
 * sincronização.
 */
export function textoDeEsperaParaSincronizar(
  c: Pick<Conexao, "nome" | "sincronizando_ate" | "sincronizando_por" | "sincronizada_em">, agoraMs: number,
): string {
  const ate = horaMs(c.sincronizando_ate);
  if (ate > agoraMs && c.sincronizando_por) return "Já estou buscando os dados agora. Quando terminar, eles aparecem aqui.";
  if (ate > agoraMs) {
    const nome = (c.nome ?? "").trim();
    return `${nome ? `O ${nome}` : "O sistema"} pediu para esperar um pouco. Dá para buscar de novo daqui a ${minutos(ate - agoraMs)}.`;
  }
  const ultima = Math.max(ate, horaMs(c.sincronizada_em));
  return `Busquei os dados há pouco. Dá para buscar de novo daqui a ${minutos(ultima + INTERVALO_SINCRONIZAR_AGORA_MS - agoraMs)}.`;
}
