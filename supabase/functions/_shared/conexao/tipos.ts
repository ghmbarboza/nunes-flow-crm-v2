// Tipos da function `conexao` (módulo puro).
//
// O executor da Receita v2 (lerPagina, conferir, validarReceita) vive em
// _shared/receita.ts. Aqui ficam só as formas que o núcleo usa, tiradas do
// contrato da spec (Contratos · Receita v2): o núcleo recebe o executor por
// injeção e só o index.ts da function liga às funções reais.

/** Áreas que a sincronização lê, na ordem em que roda. */
export type AreaSync = "clientes" | "produtos" | "estoque";
export const ORDEM_DAS_AREAS: readonly AreaSync[] = ["clientes", "produtos", "estoque"];

/** Áreas que a conferência mostra ao dono. */
export type AreaConferencia = "clientes" | "produtos";

export type Motivo =
  | "chave_recusada" | "sem_permissao" | "nao_encontrado" | "demorou" | "pediu_espera"
  | "recusou_dados" | "rede" | "receita_invalida" | "outro";

/**
 * Motivo do `ok: false` das ações pedidas pelo app (preparar, ativar,
 * sincronizar_agora): os do executor e mais os da própria function.
 * ja_conectada: o destino da linha é outra integração ativa (Studio).
 */
export type MotivoDaAcao =
  | Motivo | "ja_conectada" | "nao_preparou" | "nao_guardou" | "nao_ligou"
  /** preparar: a receita manda a chave para um host que o catálogo ou o manual conferido não aprovou. */
  | "dominio_nao_aprovado"
  /** ativar: sem conferência que deu certo depois da última chave ou receita. */
  | "falta_conferir";

/** Estado de paginação do executor (página, offset ou cursor). Opaco para o núcleo: só é guardado e devolvido. */
export type EstadoPagina = unknown;

export type ResultadoPagina =
  | { ok: true; itens: Record<string, unknown>[]; proximo: EstadoPagina | null; total: number | null; trace?: unknown }
  | { ok: false; motivo: Motivo; erro: string; trace?: unknown };

export interface AmostraConferencia { nome: string; criado_em: string | null; mais_recente?: boolean }

export interface AreaConferida {
  total: number | null;
  pelo_menos?: number;
  amostra: AmostraConferencia | null;
  /** Só em "produtos" (resposta da function ao app): a receita traz o estoque. */
  com_estoque?: boolean;
}

export type ResultadoConferir =
  | { ok: true; areas: Partial<Record<AreaConferencia, AreaConferida>> }
  | { ok: false; motivo: Motivo; area: AreaConferencia | AreaSync; erro: string; trace?: unknown[] };

export type ResultadoValidacao<R> = { ok: true; receita: R } | { ok: false; erros: string[] };

/** O que o núcleo lê de uma receita (o resto ele só carrega). */
export interface ReceitaMinima {
  nome?: string;
  base_url?: string;
  eventos?: Record<string, unknown[]>;
  leituras?: Partial<Record<string, unknown>>;
  limites?: { por_segundo?: number };
}

/** Linha de public.ferramentas_da_empresa que a function usa. */
export interface Conexao {
  id: string;
  org_id: string;
  nome: string | null;
  sistema: string | null;
  status: string;
  segredo: string | null;
  webhook_endpoint_id: string | null;
  liberacoes: unknown;
  sync_estado: unknown;
  /** Trava da sincronização e hora da última tentativa (migration: soltar grava agora; pediu_espera, agora + 10 min). */
  sincronizando_ate?: string | null;
  /** Cerca da trava: id que a RPC grava ao pegar a conexão; toda gravação da rodada filtra por ele. */
  sincronizando_por?: string | null;
  sincronizada_em?: string | null;
  /** Última conferência que deu certo; null depois de guardar outra chave ou preparar outra receita. */
  conferida_em?: string | null;
  ultimo_erro?: string | null;
}

/** Campos que a function grava em ferramentas_da_empresa. */
export interface CamposConexao {
  status?: string;
  segredo?: string;
  webhook_endpoint_id?: string;
  conferencia?: Record<string, unknown>;
  conferida_em?: string | null;
  sincronizada_em?: string;
  /** ISO: renovar (agora + 180 s), soltar (agora) ou esperar (agora + 10 min). */
  sincronizando_ate?: string;
  /** Soltar a cerca no fim da rodada. */
  sincronizando_por?: null;
  sync_estado?: Record<string, unknown>;
  ultimo_erro?: string | null;
}
