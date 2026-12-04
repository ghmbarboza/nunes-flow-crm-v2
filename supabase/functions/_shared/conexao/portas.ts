// Adaptador do núcleo ao banco (PostgREST pelo supabase-js), sem Deno e sem
// import remoto: o index.ts da function passa o client dele, e o vitest passa
// um supabase-js de verdade com fetch falso (src/lib/conexaoPortas.test.ts),
// para conferir a URL, o método e o corpo de cada chamada.
//
// - Contatos e produtos: buscas pelos filtros de filtros.ts (blocos já
//   cortados pelo tamanho da URL), insert em lote (nunca upsert) e PATCH por
//   linha (atualizarPorLinha). Toda escrita da sincronização em contacts e
//   products vai por um client só dela, com o header
//   `x-flowcrm-origem: sincronizacao` (CLIENTE_DA_SINCRONIZACAO): os gatilhos
//   de contacts e products vão olhar esse header para não disparar automação,
//   webhook nem evento de ERP (decisão do PO de 09/11/2026; migration à parte).
// - A linha da conexão durante a rodada: toda gravação com a cerca
//   (eq sincronizando_por = a trava que a RPC devolveu).
// - O cofre: erro de leitura lança (não vira "sem chave"); a regravação do
//   token renovado também lança (achado E-3), para o executor tentar de novo
//   e avisar.
// - O teto de pedidos (RPC reservar_pedido_de_token, achado E-1): sem a RPC
//   (antes da migration) ou com erro do banco, segue sem teto e registra.
// - Erros: só o código do Postgres (a mensagem pode trazer e-mail ou nome).

import {
  type Atualizacao, type BancoDeLinhas, type ContatoCRM, type ErroBanco, type NovoContato, type NovoProduto,
  type PortaContatos, type PortaProdutos, type ProdutoCRM, type ResultadoPorNome, atualizarPorLinha,
} from "./casar.ts";
import { MAX_PAGINAS_POR_BLOCO, PAGINA_DA_BUSCA, listaIn, termoEmail, termoNome, termosTelefone } from "./filtros.ts";
import type { CamposConexao, Conexao } from "./tipos.ts";
import type { DestinoLido } from "./acoes.ts";
import { TETO_DE_TOKEN } from "../conexaoOauth.ts";

export interface ErroPg { code?: string | null; message?: string }
export interface RespostaPg { data: unknown; error: ErroPg | null }

/** O pedaço do query builder do supabase-js que o adaptador usa. */
export interface Consulta extends PromiseLike<RespostaPg> {
  select(colunas: string): Consulta;
  eq(coluna: string, valor: unknown): Consulta;
  is(coluna: string, valor: null): Consulta;
  or(filtro: string): Consulta;
  filter(coluna: string, operador: string, valor: string): Consulta;
  order(coluna: string, opcoes?: { ascending?: boolean; nullsFirst?: boolean }): Consulta;
  limit(n: number): Consulta;
  range(de: number, ate: number): Consulta;
  maybeSingle(): Consulta;
  update(valores: Record<string, unknown>): Consulta;
  insert(valores: unknown, opcoes?: { defaultToNull?: boolean }): Consulta;
}

export interface ClienteBanco {
  from(tabela: string): Consulta;
  rpc(funcao: string, args?: Record<string, unknown>): PromiseLike<RespostaPg>;
}

/** Header que marca a escrita da sincronização em contacts e products. */
export const HEADER_DA_ORIGEM = "x-flowcrm-origem";
export const ORIGEM_SINCRONIZACAO = "sincronizacao";

/** Opções do createClient do client só da sincronização (o index.ts cria com a service role). */
export const CLIENTE_DA_SINCRONIZACAO = {
  global: { headers: { [HEADER_DA_ORIGEM]: ORIGEM_SINCRONIZACAO } },
  auth: { persistSession: false, autoRefreshToken: false },
} as const;

function codigo(e: ErroPg | null | undefined): string {
  return e?.code ? String(e.code) : "sem código";
}

/** Erro sem dado pessoal (só o código). */
export function erroDoBanco(oQue: string, e: ErroPg | null | undefined): Error {
  return new Error(`${oQue} (código ${codigo(e)})`);
}

const paraErroBanco = (e: ErroPg): ErroBanco => ({ codigo: e.code ?? null, mensagem: `código ${codigo(e)}` });

// ---------------------------------------------------------------------------
// Contatos e produtos (uma org)
// ---------------------------------------------------------------------------

function bancoDeLinhas(db: ClienteBanco, tabela: string, orgId: string, soAtivos: boolean): BancoDeLinhas {
  const filtrar = (q: Consulta) => (soAtivos ? q.is("merged_into_id", null) : q);
  return {
    async lerCustomFields(id) {
      const { data, error } = await filtrar(db.from(tabela).select("custom_fields").eq("id", id).eq("org_id", orgId)).maybeSingle();
      if (error) throw erroDoBanco(`não leu ${tabela}`, error);
      return data ? { achou: true, custom_fields: (data as { custom_fields?: unknown }).custom_fields ?? null } : { achou: false, custom_fields: null };
    },
    async gravar(id, campos) {
      const { data, error } = await filtrar(db.from(tabela).update(campos).eq("id", id).eq("org_id", orgId)).select("id");
      if (error) return { linhas: 0, erro: paraErroBanco(error) };
      return { linhas: Array.isArray(data) ? data.length : 0, erro: null };
    },
  };
}

const COLUNAS_CONTATO = "id, first_name, last_name, email, phone, whatsapp_phone, custom_fields";

/** `db` é o client da sincronização (CLIENTE_DA_SINCRONIZACAO). */
export function portaContatos(db: ClienteBanco, orgId: string): PortaContatos {
  const base = () => db.from("contacts").select(COLUNAS_CONTATO).eq("org_id", orgId).is("merged_into_id", null);
  const lista = async (q: Consulta) => {
    const { data, error } = await q.order("created_at").order("id");
    if (error) throw erroDoBanco("não leu os contatos", error);
    return (data ?? []) as ContatoCRM[];
  };
  const linhas = bancoDeLinhas(db, "contacts", orgId, true);
  return {
    porExternalId: (ids) => lista(base().filter("custom_fields->>external_id", "in", listaIn(ids))),
    porEmail: (emails) => lista(base().or(emails.map(termoEmail).join(","))),
    porTelefone: (finais) => lista(base().or(finais.flatMap(termosTelefone).join(","))),
    inserir: async (novos: NovoContato[]): Promise<ErroBanco | null> => {
      const { error } = await db.from("contacts").insert(novos.map((l) => ({ ...l, org_id: orgId })), { defaultToNull: false });
      return error ? paraErroBanco(error) : null;
    },
    atualizar: (lista: Atualizacao[]) => atualizarPorLinha(lista, linhas, "os clientes"),
  };
}

const COLUNAS_PRODUTO = "id, name, description, price, is_active, stock_quantity, track_stock, custom_fields";

/** `db` é o client da sincronização (CLIENTE_DA_SINCRONIZACAO). */
export function portaProdutos(db: ClienteBanco, orgId: string): PortaProdutos {
  const base = () => db.from("products").select(COLUNAS_PRODUTO).eq("org_id", orgId);
  const lista = async (q: Consulta) => {
    const { data, error } = await q.order("created_at").order("id");
    if (error) throw erroDoBanco("não leu os produtos", error);
    return (data ?? []) as ProdutoCRM[];
  };
  const linhas = bancoDeLinhas(db, "products", orgId, false);
  return {
    porExternalId: (ids) => lista(base().filter("custom_fields->>external_id", "in", listaIn(ids))),
    // Pagina pelo range até vir uma página com menos de 1.000 linhas, com teto
    // de 5 páginas; passou do teto, o bloco volta incompleto (o núcleo não cria
    // de novo o que pode ter ficado de fora).
    porNome: async (nomes): Promise<ResultadoPorNome> => {
      const filtro = nomes.map(termoNome).join(",");
      const linhas: ProdutoCRM[] = [];
      for (let pagina = 0; pagina < MAX_PAGINAS_POR_BLOCO; pagina++) {
        const de = pagina * PAGINA_DA_BUSCA;
        const lote = await lista(base().or(filtro).range(de, de + PAGINA_DA_BUSCA - 1));
        linhas.push(...lote);
        if (lote.length < PAGINA_DA_BUSCA) return { linhas, completo: true };
      }
      return { linhas, completo: false };
    },
    // Sem defaultToNull: o produto sem preço ou sem estoque fica com o padrão do banco.
    inserir: async (novos: NovoProduto[]): Promise<ErroBanco | null> => {
      const { error } = await db.from("products").insert(novos.map((l) => ({ ...l, org_id: orgId })), { defaultToNull: false });
      return error ? paraErroBanco(error) : null;
    },
    atualizar: (lista: Atualizacao[]) => atualizarPorLinha(lista, linhas, "os produtos"),
  };
}

// ---------------------------------------------------------------------------
// A linha da conexão
// ---------------------------------------------------------------------------

export const COLUNAS_CONEXAO =
  "id, org_id, nome, sistema, status, segredo, webhook_endpoint_id, liberacoes, sync_estado, sincronizando_ate, sincronizando_por, sincronizada_em, conferida_em, ultimo_erro";

/** A conexão da org (ações do app). */
export async function lerConexao(db: ClienteBanco, id: string, orgId: string): Promise<Conexao | null> {
  const { data, error } = await db.from("ferramentas_da_empresa").select(COLUNAS_CONEXAO).eq("id", id).eq("org_id", orgId).maybeSingle();
  if (error) throw erroDoBanco("não leu a conexão", error);
  return (data as Conexao | null) ?? null;
}

/** A conexão que esta trava pegou (sincronizar_uma): null quando a trava já é de outra rodada. */
export async function lerConexaoTravada(db: ClienteBanco, id: string, trava: string): Promise<Conexao | null> {
  const { data, error } = await db.from("ferramentas_da_empresa").select(COLUNAS_CONEXAO)
    .eq("id", id).eq("sincronizando_por", trava).maybeSingle();
  if (error) throw erroDoBanco("não leu a conexão", error);
  return (data as Conexao | null) ?? null;
}

/** Grava na linha (ações do app); 0 linhas é falha. */
export function gravadorDaConexao(db: ClienteBanco, c: Pick<Conexao, "id" | "org_id">) {
  return async (campos: CamposConexao): Promise<void> => {
    const { data, error } = await db.from("ferramentas_da_empresa").update({ ...campos }).eq("id", c.id).eq("org_id", c.org_id).select("id");
    if (error) throw erroDoBanco("não gravou a conexão", error);
    if (!Array.isArray(data) || data.length === 0) throw new Error("não gravou a conexão: nenhuma linha atualizada");
  };
}

/**
 * Grava na linha durante a rodada, com a cerca: só se sincronizando_por
 * ainda for a trava desta rodada. false: 0 linhas (a trava passou para outra
 * rodada). Lança em erro de banco.
 */
export function gravadorDaRodada(db: ClienteBanco, c: Pick<Conexao, "id" | "org_id">, trava: string) {
  return async (campos: CamposConexao): Promise<boolean> => {
    const { data, error } = await db.from("ferramentas_da_empresa").update({ ...campos })
      .eq("id", c.id).eq("org_id", c.org_id).eq("sincronizando_por", trava).select("id");
    if (error) throw erroDoBanco("não gravou a conexão", error);
    return Array.isArray(data) && data.length > 0;
  };
}

/** O destino ligado à conexão (desta org), ou null. */
export async function lerDestino(db: ClienteBanco, orgId: string, id: string): Promise<DestinoLido | null> {
  const { data, error } = await db.from("webhook_endpoints").select("is_active, format, recipe, name").eq("id", id).eq("org_id", orgId).maybeSingle();
  if (error) throw erroDoBanco("não leu o destino", error);
  return (data as DestinoLido | null) ?? null;
}

// ---------------------------------------------------------------------------
// Cofre
// ---------------------------------------------------------------------------

/**
 * Leitura e regravação do segredo da conexão no cofre da org. Erro de leitura
 * LANÇA: devolver null diria ao executor "sem chave" e o dono veria "a chave
 * foi recusada; gere uma nova" por um soluço do banco (achado D-15). A
 * conferência e a rodada tratam a exceção como "outro".
 *
 * A regravação (token renovado do Bling) também LANÇA em todo erro (achado
 * E-3): o executor tenta de novo e, se falhar, devolve o aviso
 * "renovacao_nao_gravada". Usada pela function conexao e pelo
 * webhook-dispatcher (uma regra só).
 */
export function cofreDaOrg(db: ClienteBanco, orgId: string, log: (m: string) => void = () => {}) {
  return {
    lerSegredo: async (servico: string): Promise<string | null> => {
      const { data, error } = await db.rpc("get_org_api_key", { _org_id: orgId, _service: servico });
      if (error) throw erroDoBanco("o cofre não respondeu", error);
      return typeof data === "string" && data.trim() ? data.trim() : null;
    },
    /**
     * Token renovado: regrava SÓ o registro que o `get_org_api_key` lê, pelo
     * mesmo critério dele (consulta Q3, 09/11/2026): da org e do serviço, ativo
     * com `coalesce(is_active, true)`, o de `updated_at` mais recente (nulo por
     * último), um só. Os outros registros ativos do serviço (um por usuário,
     * fora das chaves de conexão) ficam como estão: regravar todos copiaria a
     * credencial de uma pessoa no segredo de outra. Lança: erro do banco,
     * nenhum registro ativo, ou regravação que falhou (só o código vai para a
     * mensagem e o log).
     */
    gravarSegredo: async (servico: string, valor: string): Promise<void> => {
      const { data: regs, error: erroReg } = await db.from("api_keys_registry").select("vault_secret_id")
        .eq("org_id", orgId).eq("service_name", servico).or("is_active.is.null,is_active.eq.true")
        .order("updated_at", { ascending: false, nullsFirst: false }).limit(1);
      if (erroReg) {
        log(`[cofre] não leu o registro da chave de "${servico}" (código ${codigo(erroReg)})`);
        throw erroDoBanco("não leu o registro da chave", erroReg);
      }
      const primeiro = Array.isArray(regs) ? (regs[0] as { vault_secret_id?: unknown } | undefined) : undefined;
      const secretId = typeof primeiro?.vault_secret_id === "string" && primeiro.vault_secret_id.length > 0 ? primeiro.vault_secret_id : null;
      if (!secretId) {
        log(`[cofre] "${servico}" sem registro ativo na org: o token renovado não foi gravado`);
        throw new Error("não regravou a chave: nenhum registro ativo");
      }
      const { error } = await db.rpc("vault_update_secret", { secret_id: secretId, new_secret: valor });
      if (error) {
        log(`[cofre] não regravou a chave de "${servico}" (código ${codigo(error)})`);
        throw erroDoBanco("não regravou a chave", error);
      }
    },
  };
}

// ---------------------------------------------------------------------------
// Teto de pedidos (RPC reservar_pedido_de_token)
// ---------------------------------------------------------------------------

/** Pedidos de token por sistema (chave = host do token_url): 10 a cada 60 s, o mesmo nos três chamadores (fonte: conexaoOauth.ts). */
export { TETO_DE_TOKEN };

/**
 * Reserva uma vaga na RPC `reservar_pedido_de_token`. true: reservou (pode
 * pedir); false: passou do teto (espere). A chave vai cortada em 200
 * caracteres (o limite da coluna). Sem a RPC (antes da migration
 * 20261109000000), com erro do banco ou resposta que não é boolean: segue
 * aberto (true) e registra só o código. Nunca lança.
 */
export function reservaDePedidos(db: ClienteBanco, log: (m: string) => void = () => {}) {
  return async (chave: string, max: number, janelaSegundos: number): Promise<boolean> => {
    const c = String(chave ?? "").slice(0, 200);
    if (!c) return true;
    try {
      const { data, error } = await db.rpc("reservar_pedido_de_token", { _chave: c, _max: max, _janela_segundos: janelaSegundos });
      if (error) {
        log(`[limite] não reservou "${c}" (código ${codigo(error)}); segue sem teto`);
        return true;
      }
      if (typeof data !== "boolean") {
        log(`[limite] resposta inesperada ao reservar "${c}"; segue sem teto`);
        return true;
      }
      return data;
    } catch (e) {
      log(`[limite] não reservou "${c}" (${e instanceof Error ? e.name : "erro"}); segue sem teto`);
      return true;
    }
  };
}

/** `Dependencias.reservarPedidoDeToken` do executor: chave = host do token_url, 10 a cada 60 s. */
export function reservarPedidoDeTokenNoBanco(db: ClienteBanco, log: (m: string) => void = () => {}) {
  const reservar = reservaDePedidos(db, log);
  return (chave: string) => reservar(chave, TETO_DE_TOKEN.max, TETO_DE_TOKEN.janelaSegundos);
}
