/**
 * Tudo o que a conversa de conectar o sistema pede ao servidor, num objeto só
 * (`ServicosConexao`), para os testes trocarem por um falso. A conversa nunca
 * chama o Supabase direto.
 *
 * - A linha da conexão: `public.ferramentas_da_empresa`, pelo mesmo acesso sem
 *   tipo de src/lib/ferramentaExterna.ts (a tabela ainda não está nos tipos
 *   gerados pelo Lovable).
 * - As functions: `integration-studio` (analisar, procurar_manual, corrigir),
 *   `conexao` (preparar, conferir, ativar, desconectar), `conexao-oauth`
 *   (iniciar e finalizar: a volta do sistema traz `oauth_state` e
 *   `oauth_code`, e é a página, com a sessão de quem está logado, que termina) e
 *   `store-api-key` (a chave vai direto para o cofre; nunca passa pelo banco).
 */
import { FunctionsFetchError, FunctionsHttpError, type SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { tipoDaFerramenta, nomeNormalizado, semTabela, type OrigemFerramenta, type StatusFerramenta } from "@/lib/ferramentaExterna";
import { juntarJornada, servicoDoCofre, type AnaliseGuardada, type AreaConferida, type DocumentoDoManual, type DominioAprovado } from "./jornada";
import type { MotivoDoErro } from "./textos";

/** A linha da conexão, com as colunas que a conversa usa. */
export interface LinhaConexao {
  id: string;
  nome: string | null;
  sistema: string | null;
  status: StatusFerramenta;
  jornada: unknown;
  liberacoes: unknown;
  /** onboarding, conversa, studio ou manual. A linha do Studio nunca tem a receita trocada pela conversa. */
  origem?: OrigemFerramenta | null;
  /** O serviço do cofre (`conexao_<8 hex>`), quando a chave foi guardada pela conversa ou pelo Bling. */
  segredo?: string | null;
  webhook_endpoint_id?: string | null;
  /** Só na linha `conectada`: a receita do destino tem leituras (dá para conferir). */
  temLeituras?: boolean;
}

/** O passo 1 achou a linha do sistema já `conectada`: nada foi gravado, a conversa oferece o que fazer com ela. */
export interface LinhaGarantida {
  id: string;
  conectada: LinhaConexao | null;
}

/** A conexão foi feita por esta conversa (chave no cofre `conexao_<8 hex>`): dá para trocar a chave e desconectar aqui. */
export function feitaPelaConversa(l: Pick<LinhaConexao, "id" | "segredo" | "origem">): boolean {
  if (l.origem === "studio" || l.origem === "manual") return false;
  return !!l.segredo && l.segredo === servicoDoCofre(l.id);
}

export type Receita = Record<string, unknown>;

export type ResultadoAnalise =
  | ({ ok: true; receita: Receita | null; host?: string | null } & AnaliseGuardada & DominioAprovado)
  | { ok: false; motivo: "sem_manual" | "nao_cabe" | "outro"; erro?: string };

export interface ResultadoProcura {
  ok: true;
  encontrado: boolean;
  documentos: DocumentoDoManual[];
}

export type ResultadoConferencia =
  | { ok: true; areas: Partial<Record<string, AreaConferida>> }
  | { ok: false; motivo: MotivoDoErro; area?: string | null; erro?: string; trace?: unknown[] };

/** O que `conexao-oauth finalizar` devolve: guardou a autorização no cofre, ou o motivo. */
export type ResultadoFinalizacao =
  | { ok: true }
  | { ok: false; motivo: MotivoDoErro; erro?: string };

export interface ServicosConexao {
  /** A linha pedida (`?ferramenta_id=`); sem id, a conversa em andamento da org ou a ferramenta que o onboarding guardou. */
  carregar(p: { orgId: string; ferramentaId: string | null }): Promise<LinhaConexao | null>;
  /**
   * Passo 1: reaproveita a linha do sistema (pelo catálogo, pelo nome ou a do
   * onboarding) ou cria uma. Achou a do sistema já `conectada`: não grava nada
   * e devolve a linha em `conectada` (a conversa pergunta o que fazer).
   */
  garantirLinha(p: { orgId: string; atual: LinhaConexao | null; sistema: string | null; nome: string }): Promise<LinhaGarantida>;
  /**
   * Grava na linha. A `jornada` é juntada com a do banco, relida na hora (as
   * chaves do servidor ficam), e não é gravada na linha que já está `conectada`.
   */
  gravarLinha(id: string, patch: { jornada?: unknown; liberacoes?: unknown }): Promise<void>;
  /** `ferramenta_id`: a linha da conversa; fora do catálogo, a receita volta assinada para ela. */
  analisar(p: { sistema: string | null; sistema_nome: string; documentos?: DocumentoDoManual[]; ferramenta_id: string }): Promise<ResultadoAnalise>;
  procurarManual(p: { sistema_nome: string; url?: string }): Promise<ResultadoProcura>;
  /** Manda os `hosts` e a `assinatura` da receita que falhou; a corrigida volta com os dela. */
  corrigir(p: { ferramenta: string; objetivo: string; eventos: string[]; documentos: DocumentoDoManual[]; receita: Receita; trace: unknown[]; erro: string | null; ferramenta_id: string } & DominioAprovado): Promise<{ receita: Receita | null } & DominioAprovado>;
  /** Sem a assinatura certa (fora do catálogo), o servidor recusa com `dominio_nao_aprovado`. */
  preparar(p: { ferramenta_id: string; receita: Receita } & DominioAprovado): Promise<{ webhook_endpoint_id: string }>;
  conferir(p: { ferramenta_id: string }): Promise<ResultadoConferencia>;
  ativar(p: { ferramenta_id: string }): Promise<void>;
  /** Desliga a conexão: o destino, a chave no cofre; a linha fica `desconectada`. */
  desconectar(p: { ferramenta_id: string }): Promise<void>;
  iniciarAutorizacao(p: { ferramenta_id: string; app_origin: string }): Promise<{ url: string }>;
  /**
   * A volta da tela do sistema (Bling): troca o código pela autorização e a
   * guarda no cofre. O código vale só 30 segundos: é chamada assim que a página
   * abre. Nunca rejeita: a falha vira `ok: false` com o motivo.
   */
  finalizarAutorizacao(p: { state: string; code: string }): Promise<ResultadoFinalizacao>;
  guardarChave(p: { servico: string; valor: string; rotulo: string }): Promise<void>;
  /** Sai para a tela do sistema (a autorização do Bling). */
  irPara(url: string): void;
}

/**
 * Falha de servidor com o motivo da tabela de erros ("rede", "outro"…). `erro`:
 * o que o servidor disse, em português; `status`: o HTTP; `erros`: os pontos a
 * corrigir da receita (`preparar`).
 */
export class ErroServico extends Error {
  erro: string | null;
  status: number | null;
  erros: string[];
  constructor(public motivo: MotivoDoErro, mensagem?: string, extra: { status?: number | null; erros?: string[]; erro?: string | null } = {}) {
    super(mensagem ?? motivo);
    this.erro = extra.erro ?? null;
    this.status = extra.status ?? null;
    this.erros = extra.erros ?? [];
  }
}

/** A internet caiu (fetch que não chegou ao servidor). */
const ehRede = (m: string) => /failed to fetch|fetch failed|networkerror|network request failed|load failed|err_internet|err_network/i.test(m);

/* ---------- a tabela ---------- */

const cliente = () => supabase as unknown as SupabaseClient;
const tabela = () => cliente().from("ferramentas_da_empresa");
const COLUNAS = "id, nome, sistema, status, origem, segredo, webhook_endpoint_id, jornada, liberacoes, updated_at";

/** O erro do banco vira o motivo: sem a tabela (a migration não chegou), a internet, ou outro. */
function erroDoBanco(error: unknown): ErroServico {
  const msg = (error as { message?: string } | null)?.message ?? "Erro no banco";
  if (semTabela(error)) return new ErroServico("sem_tabela", msg);
  if (ehRede(msg)) return new ErroServico("rede", msg);
  return new ErroServico("outro", msg);
}

/** Roda a consulta; a exceção de rede (fetch que não chegou) também vira `ErroServico`. */
async function consultar<T>(consulta: PromiseLike<{ data: T | null; error: unknown }>): Promise<{ data: T | null; error: unknown }> {
  try {
    return await consulta;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    throw new ErroServico(ehRede(msg) ? "rede" : "outro", msg);
  }
}

async function exigir<T>(consulta: PromiseLike<{ data: T | null; error: unknown }>): Promise<T | null> {
  const r = await consultar(consulta);
  if (r.error) throw erroDoBanco(r.error);
  return r.data;
}

/** UPDATE sob RLS que não atinge linha nenhuma é falha. */
function exigirLinha(data: unknown): void {
  if (!Array.isArray(data) || data.length === 0) throw new ErroServico("outro", "Nenhuma linha atualizada.");
}

/**
 * A linha já ligada: a receita do destino tem leituras? A do Studio costuma
 * não ter (só manda os eventos); sem leituras, "Conferir de novo" não aparece.
 * Se não der para ler, vale o que a origem indica.
 */
async function comLeituras(l: LinhaConexao): Promise<LinhaConexao> {
  if (l.status !== "conectada") return l;
  const porOrigem = l.origem !== "studio" && l.origem !== "manual";
  if (!l.webhook_endpoint_id) return { ...l, temLeituras: porOrigem };
  try {
    const { data, error } = await cliente().from("webhook_endpoints").select("recipe").eq("id", l.webhook_endpoint_id).maybeSingle();
    if (error) return { ...l, temLeituras: porOrigem };
    const leituras = (data as { recipe?: { leituras?: Record<string, unknown> } } | null)?.recipe?.leituras;
    const tem = !!leituras && typeof leituras === "object" && ["clientes", "produtos"].some((a) => !!leituras[a] && typeof leituras[a] === "object");
    return { ...l, temLeituras: tem };
  } catch {
    return { ...l, temLeituras: porOrigem };
  }
}

async function carregar({ orgId, ferramentaId }: { orgId: string; ferramentaId: string | null }): Promise<LinhaConexao | null> {
  if (ferramentaId) {
    const l = (await exigir(tabela().select(COLUNAS).eq("id", ferramentaId).eq("org_id", orgId).maybeSingle())) as LinhaConexao | null;
    return l ? comLeituras(l) : null;
  }
  const linhas = ((await exigir(tabela().select(COLUNAS).eq("org_id", orgId).order("updated_at", { ascending: false }))) ?? []) as LinhaConexao[];
  const temJornada = (l: LinhaConexao) => !!l.jornada && typeof l.jornada === "object" && Object.keys(l.jornada as object).length > 0;
  return linhas.find((l) => l.status === "conectando" && temJornada(l)) ?? linhas.find((l) => l.status === "a_conectar") ?? null;
}

/** Atualiza a linha; o nome novo bate no de outra linha da org (23505): grava sem o nome. */
async function atualizarReaproveitada(id: string, patch: Record<string, unknown>): Promise<void> {
  let r = await consultar(tabela().update(patch).eq("id", id).select("id"));
  if ((r.error as { code?: string } | null)?.code === "23505" && "nome" in patch) {
    const { nome: _nome, tipo: _tipo, ...semNome } = patch;
    void _nome; void _tipo;
    r = await consultar(tabela().update(semNome).eq("id", id).select("id"));
  }
  if (r.error) throw erroDoBanco(r.error);
  exigirLinha(r.data);
}

async function garantirLinha({ orgId, atual, sistema, nome }: { orgId: string; atual: LinhaConexao | null; sistema: string | null; nome: string }): Promise<LinhaGarantida> {
  const campos = { nome, sistema, tipo: sistema ? "erp" : tipoDaFerramenta(nome) };
  let existente: LinhaConexao | null = null;
  if (sistema) existente = (await exigir(tabela().select(COLUNAS).eq("org_id", orgId).eq("sistema", sistema).maybeSingle())) as LinhaConexao | null;
  if (!existente) existente = (await exigir(tabela().select(COLUNAS).eq("org_id", orgId).eq("nome_normalizado", nomeNormalizado(nome)).maybeSingle())) as LinhaConexao | null;
  // Já ligada (pela conversa ou pelo Studio): nada muda sem o dono pedir.
  if (existente?.status === "conectada") return { id: existente.id, conectada: await comLeituras(existente) };
  // A linha sem nome que o onboarding guardou ("sim, uso um sistema").
  if (!existente && !(atual && atual.status !== "conectada")) {
    existente = (await exigir(tabela().select(COLUNAS).eq("org_id", orgId).is("nome", null).eq("status", "a_conectar").limit(1).maybeSingle())) as LinhaConexao | null;
  }
  const alvo = existente ?? (atual && atual.status !== "conectada" ? atual : null);
  if (alvo) {
    await atualizarReaproveitada(alvo.id, { ...campos, status: "conectando" });
    return { id: alvo.id, conectada: null };
  }
  const criada = (await exigir(tabela().insert({ org_id: orgId, ...campos, origem: "conversa", status: "conectando" }).select("id").single())) as { id: string } | null;
  if (!criada) throw new ErroServico("outro", "Linha não criada.");
  return { id: criada.id, conectada: null };
}

async function gravarLinha(id: string, patch: { jornada?: unknown; liberacoes?: unknown }): Promise<void> {
  let final: Record<string, unknown> = { ...patch };
  if ("jornada" in patch) {
    // Relê na hora: o servidor grava na mesma coluna (`primeira_venda_avisada_em`).
    const atual = (await exigir(tabela().select("status, jornada").eq("id", id).maybeSingle())) as { status?: string; jornada?: unknown } | null;
    if (atual?.status === "conectada") {
      // Depois do fim, a jornada não é mais da conversa.
      delete final.jornada;
      if (!Object.keys(final).length) return;
    } else {
      final = { ...final, jornada: juntarJornada(patch.jornada, atual?.jornada) };
    }
  }
  const r = await consultar(tabela().update(final).eq("id", id).select("id"));
  if (r.error) throw erroDoBanco(r.error);
  exigirLinha(r.data);
}

/* ---------- as functions ---------- */

/**
 * Chama a function e devolve o corpo. Resposta fora de 2xx com `ok: false` e
 * `motivo` no corpo também volta como dado (a conversa mostra o motivo); o
 * resto vira `ErroServico` ("rede" quando a internet caiu).
 */
async function chamar<T>(nome: string, corpo: object): Promise<T> {
  let resposta: { data: unknown; error: unknown };
  try {
    resposta = await supabase.functions.invoke(nome, { body: corpo });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    throw new ErroServico(ehRede(msg) ? "rede" : "outro", msg);
  }
  const { data, error } = resposta;
  if (!error) {
    if (data && typeof data === "object" && "error" in data && typeof (data as { error: unknown }).error === "string" && !("ok" in data)) {
      throw new ErroServico("outro", (data as { error: string }).error, { erro: (data as { error: string }).error });
    }
    return data as T;
  }
  if (error instanceof FunctionsFetchError) throw new ErroServico("rede");
  if (error instanceof FunctionsHttpError) {
    const resp = error.context as Response | undefined;
    const lido = typeof resp?.json === "function" ? await resp.json().catch(() => null) : null;
    if (lido && typeof lido === "object" && (lido as { ok?: unknown }).ok === false && "motivo" in lido) return lido as T;
    const texto = typeof lido?.erro === "string" ? lido.erro : typeof lido?.error === "string" ? lido.error : null;
    throw new ErroServico("outro", texto ?? `HTTP ${resp?.status ?? "?"}`, {
      status: resp?.status ?? null,
      erro: texto,
      erros: Array.isArray(lido?.erros) ? (lido.erros as unknown[]).map(String) : [],
    });
  }
  const msg = error instanceof Error ? error.message : String(error);
  throw new ErroServico(ehRede(msg) ? "rede" : "outro", msg);
}

/** `ok: false` de `preparar`/`ativar`: com `motivo`, ele; com `erros` (a receita tem pontos a corrigir), `receita_invalida`; senão, `outro`. */
function falhaDaConexao(r: { motivo?: MotivoDoErro; erro?: string; erros?: unknown } | null | undefined): ErroServico {
  const erros = Array.isArray(r?.erros) ? (r!.erros as unknown[]).map(String) : [];
  const motivo: MotivoDoErro = r?.motivo ?? (erros.length ? "receita_invalida" : "outro");
  return new ErroServico(motivo, r?.erro, { erro: r?.erro ?? null, erros });
}

/** Só os hosts e a assinatura que vieram certos (o resto do corpo não interessa). */
function dominioDe(r: DominioAprovado | null | undefined): DominioAprovado {
  return {
    ...(Array.isArray(r?.hosts) ? { hosts: r.hosts.filter((h) => typeof h === "string") } : {}),
    ...(typeof r?.assinatura === "string" && r.assinatura ? { assinatura: r.assinatura } : {}),
  };
}

/** Desliga a conexão (`conexao desconectar`). Também usado em Configurações › Integrações. */
export async function desconectarConexao(ferramentaId: string): Promise<void> {
  const r = await chamar<{ ok?: boolean; motivo?: MotivoDoErro; erro?: string }>("conexao", { action: "desconectar", ferramenta_id: ferramentaId });
  if (!r?.ok) throw falhaDaConexao(r);
}

export function criarServicosReais(): ServicosConexao {
  return {
    carregar,
    garantirLinha,
    gravarLinha,
    analisar: (p) => chamar<ResultadoAnalise>("integration-studio", { action: "analisar", ...p }),
    procurarManual: (p) => chamar<ResultadoProcura>("integration-studio", { action: "procurar_manual", ...p }),
    corrigir: async (p) => {
      const r = await chamar<{ receita?: Receita | null } & DominioAprovado>("integration-studio", { action: "corrigir", ...p });
      return { receita: r?.receita ?? null, ...dominioDe(r) };
    },
    preparar: async (p) => {
      const r = await chamar<{ ok?: boolean; webhook_endpoint_id?: string; motivo?: MotivoDoErro; erro?: string; erros?: unknown }>("conexao", { action: "preparar", ...p });
      if (!r?.ok || !r.webhook_endpoint_id) throw falhaDaConexao(r);
      return { webhook_endpoint_id: r.webhook_endpoint_id };
    },
    conferir: (p) => chamar<ResultadoConferencia>("conexao", { action: "conferir", ...p }),
    ativar: async (p) => {
      const r = await chamar<{ ok?: boolean; motivo?: MotivoDoErro; erro?: string; erros?: unknown }>("conexao", { action: "ativar", ...p });
      if (!r?.ok) throw falhaDaConexao(r);
    },
    desconectar: (p) => desconectarConexao(p.ferramenta_id),
    iniciarAutorizacao: async (p) => {
      const r = await chamar<{ ok?: boolean; url?: string; erro?: string; motivo?: MotivoDoErro }>("conexao-oauth", { action: "iniciar", ...p });
      // Sem o aplicativo no cofre, ou fora do endereço publicado: a conversa tem uma fala e um remédio para cada um.
      if (r?.motivo === "sem_aplicativo" || r?.motivo === "sem_endereco") throw new ErroServico(r.motivo, r.erro, { erro: r.erro ?? null });
      if (!r?.url) throw new ErroServico("nao_abriu", r?.erro, { erro: r?.erro ?? null });
      return { url: r.url };
    },
    finalizarAutorizacao: async (p) => {
      try {
        const r = await chamar<{ ok?: boolean; motivo?: MotivoDoErro; erro?: string }>("conexao-oauth", { action: "finalizar", ...p });
        if (r?.ok === true) return { ok: true };
        return { ok: false, motivo: r?.motivo ?? "outro", ...(r?.erro ? { erro: r.erro } : {}) };
      } catch (e) {
        return { ok: false, motivo: e instanceof ErroServico && e.motivo === "rede" ? "rede" : "outro" };
      }
    },
    guardarChave: async ({ servico, valor, rotulo }) => {
      await chamar("store-api-key", { service_name: servico, api_key: valor, label: rotulo });
    },
    irPara: (url) => window.location.assign(url),
  };
}
