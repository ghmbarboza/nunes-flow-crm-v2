// Executor de receitas de integração (contrato em RECEITAS.md).
//
// Módulo puro, sem import de Deno: o `fetch`, o avaliador de expressões (JSONata)
// e o acesso ao Vault entram por parâmetro. O webhook-dispatcher injeta o JSONata
// do esm.sh (_shared/receitas/avaliador.ts) e o vitest injeta o pacote npm
// (src/lib/receita.test.ts), de modo que o mesmo código roda nos dois lugares.
//
// Uma receita é dado, nunca código: autenticação, passos HTTP e mapeamento em
// JSONata, validados antes de executar. Secrets nunca aparecem na receita nem
// nas expressões; a receita referencia o nome do serviço no Vault.
//
// Rede (achado E-6): toda chamada sai com `redirect: "manual"`; o executor
// segue até 3 redirecionamentos, conferindo cada endereço pelo texto e pelo
// DNS (`_shared/rede.ts`), e lê a resposta com teto de bytes.

import { conferirDns, conferirEndereco, enderecoBloqueado, type ResolverDns } from "./rede.ts";

export type { ResolverDns } from "./rede.ts";

export type Metodo = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
export type CorpoFormato = "json" | "form" | "graphql";
export type Tratamento = "continuar" | "sucesso" | "falhar" | "tentar_depois";

export interface Passo {
  id: string;
  metodo: Metodo;
  url: string;
  query?: Record<string, string>;
  headers?: Record<string, string>;
  corpo?: unknown;
  corpo_formato?: CorpoFormato;
  quando?: string;
  captura?: Record<string, string>;
  tratar?: Record<string, Tratamento>;
  /**
   * "=..." sobre { evento, ctx, agora, resposta, status } → Tratamento | null.
   * Decide pelo corpo da resposta (o sistema que responde 200 com "limite de
   * acessos" vira `tentar_depois`); null deixa a regra do status valer.
   */
  tratar_resposta?: string;
  idempotencia?: string;
}

/** Extras do OAuth (Bling: client_id:client_secret no header Basic do /token e enable-jwt). */
export interface ExtrasOAuth {
  /** Onde vão client_id e client_secret no pedido do token: no corpo (padrão) ou no header Basic. */
  credenciais_em?: "corpo" | "header";
  /** Headers fixos do pedido do token. */
  headers_token?: Record<string, string>;
  /** Headers fixos de toda chamada da API (não do /token). */
  headers_api?: Record<string, string>;
}

/**
 * Credenciais dentro do corpo de toda requisição (Omie: app_key e app_secret
 * no JSON; Tiny: token no formulário). O segredo do cofre é um JSON; `campos`
 * diz em que campo do corpo vai cada chave dele: { campo_no_corpo: chave_no_cofre }.
 * Os campos entram depois de renderizar o corpo, e no trace saem como "***".
 */
export interface AuthCorpo { tipo: "corpo"; segredo: string; campos: Record<string, string> }

export type Auth =
  | { tipo: "nenhuma" }
  | { tipo: "api_key"; em: "header" | "query"; nome: string; segredo: string; prefixo?: string }
  | { tipo: "bearer"; segredo: string }
  | { tipo: "basic"; segredo: string }
  | ({ tipo: "oauth2_client_credentials"; token_url: string; segredo: string; scope?: string } & ExtrasOAuth)
  | ({ tipo: "oauth2_refresh"; token_url: string; segredo: string } & ExtrasOAuth)
  | { tipo: "conexao"; connection_id: string }
  | AuthCorpo;

/** Nome antigo (sistemas/index.ts): o mesmo Auth. */
export type AuthV2 = Auth;

/** Áreas que a conexão lê. "pedidos" fica para a entrega 2 (o tipo aceita, a tela não mostra). */
export type Area = "clientes" | "produtos" | "estoque";
export type AreaLeitura = Area | "pedidos";

export interface Paginacao {
  tipo: "pagina" | "offset" | "cursor";
  /** Primeira página (tipo pagina, padrão 1) ou primeiro offset (tipo offset, padrão 0). */
  inicio?: number;
  /** Itens por página: página com menos itens é a última. */
  tamanho?: number;
  /** Só no tipo cursor: "=..." → o cursor da próxima página (null ou vazio encerra). */
  proximo?: string;
  /** "=..." → true na última página. */
  ultima?: string;
}

export interface Leitura {
  /** GET (ou POST de pesquisa); url/query/headers/corpo com "=..." sobre { pagina, offset, cursor, tamanho, agora }. */
  passo: Passo;
  /** "=..." sobre { resposta, status, headers, pagina, offset, cursor, tamanho, agora } → lista. */
  itens: string;
  /** campo → "=..." sobre { item, agora }. Campos por área em CAMPOS_DA_AREA. */
  mapear: Record<string, string>;
  paginacao?: Paginacao;
  /** "=..." sobre o contexto da paginação → número total de registros (ou null). */
  total?: string;
  /** "=..." sobre o contexto da paginação → número de páginas (a conferência acha o total exato com uma chamada à última). */
  paginas?: string;
  /**
   * "=..." sobre { resposta, status, headers } → Motivo | "vazia" | null, antes
   * de `itens` (o Tiny responde 200 com erro no corpo). "vazia": página vazia,
   * fim da leitura sem erro, mesmo com status fora de 2xx (o 500 "Não existem
   * registros" do Omie).
   */
  falha?: string;
}

export interface Receita {
  versao: 1;
  nome: string;
  base_url?: string;
  auth: Auth;
  /** Pode ser vazio quando a receita tem leituras (sistema que só "vê"). */
  eventos: Record<string, Passo[]>;
  /** Obrigatório quando há eventos; numa receita só de leituras pode faltar. */
  teste?: { evento: string; data: Record<string, unknown> };
  leituras?: Partial<Record<AreaLeitura, Leitura>>;
  /** `por_segundo`: chamadas por segundo à mesma conta (Bling: 3); a leitura espera 1000 / por_segundo ms entre páginas. */
  limites?: { timeout_ms?: number; por_segundo?: number };
}

/** Nome antigo (sistemas/index.ts): a mesma Receita. */
export type ReceitaV2 = Receita;

/** Por que deu errado, numa palavra que a tela traduz para o dono. */
export type Motivo =
  | "chave_recusada" | "sem_permissao" | "nao_encontrado" | "demorou" | "pediu_espera"
  | "recusou_dados" | "rede" | "receita_invalida" | "outro";

export const MOTIVOS: readonly Motivo[] = [
  "chave_recusada", "sem_permissao", "nao_encontrado", "demorou", "pediu_espera", "recusou_dados", "rede", "receita_invalida", "outro",
];

/** Envelope de saída do FlowCRM, igual ao de WEBHOOKS.md. */
export interface Envelope {
  id: string;
  event: string;
  org_id: string;
  occurred_at: string;
  source: string;
  data: Record<string, unknown>;
}

export type Avaliador = (expressao: string, contexto: Record<string, unknown>) => Promise<unknown>;

/** client_id e client_secret do aplicativo registrado no sistema (OAuth). */
export interface CredenciaisDoApp { client_id: string; client_secret: string }

/** Credenciais prontas de uma conexão de crm_connections, montadas pelo chamador. */
export interface CredenciaisConexao {
  headers?: Record<string, string>;
  query?: Record<string, string>;
}

export interface Dependencias {
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  avaliar: Avaliador;
  /**
   * Valor do segredo do serviço no Vault da organização, ou null se não existe
   * (vira `chave_recusada`). Lança quando não deu para ler o cofre (erro do
   * banco): vira `motivo: "outro"`, não definitivo, e nunca "chave recusada".
   */
  lerSegredo: (servico: string) => Promise<string | null>;
  /** Regrava o segredo (rotação de refresh_token). Opcional: sem ele, a rotação é ignorada. */
  gravarSegredo?: (servico: string, valor: string) => Promise<void>;
  /** Credenciais de uma conexão existente (auth.tipo = "conexao"). */
  credenciaisConexao?: (connectionId: string) => Promise<CredenciaisConexao | null>;
  /** Prefixo de URL liberado mesmo em endereço interno: a integration-sandbox do projeto. */
  urlLiberada?: string;
  agora?: () => Date;
  /**
   * Espera entre páginas (limites.por_segundo) e antes de reler o cofre depois
   * de uma renovação recusada (E-2, ~1,5 s). Padrão: setTimeout. Os testes passam uma falsa.
   */
  esperar?: (ms: number) => Promise<void>;
  /**
   * Teto de pedidos de token (achado E-1): chamado antes de todo pedido ao
   * `token_url`, com `chave` = host do `token_url` (ex.: "api.bling.com.br").
   * `false`: não pede (`motivo: "pediu_espera"`, `definitivo: false`). Sem a
   * dependência, ou se ela lançar, segue sem teto e registra no log.
   * Os chamadores ligam à RPC `reservar_pedido_de_token(_chave, 10, 60)`.
   */
  reservarPedidoDeToken?: (chave: string) => Promise<boolean>;
  /**
   * Credenciais de um aplicativo do projeto (achado OAUTH-3), só no
   * `oauth2_refresh`. Hoje nenhuma function liga esta dependência: desde a
   * conexão universal, o aplicativo é do próprio cliente (decisão 1), e o
   * `finalizar` do "Autorizar" guarda o client_id e o client_secret dele no
   * cofre da conexão, junto com os tokens. Sem ela, o executor usa os do
   * cofre, como em qualquer sistema. Ela fica opcional para um aplicativo de
   * projeto no futuro: quem ligar só pode devolver credencial quando o
   * endereço for exatamente o `token_url` do catálogo, para o segredo do
   * aplicativo só ir para o próprio sistema. A credencial vale quando o cofre
   * não tem client_id ou tem o mesmo client_id do projeto; aí toda regravação
   * do segredo tira o client_id e o client_secret do cofre. Com outro
   * client_id no cofre, valem os do cofre e nada sai dele. null, erro ou sem
   * a dependência: usa os do cofre.
   */
  credenciaisDoProjeto?: (tokenUrl: string) => CredenciaisDoApp | null;
  /**
   * DNS (achado E-6): conferido antes de cada chamada e de cada salto de
   * redirecionamento; nome que aponta para IP interno é recusado. Os chamadores
   * ligam a `(host, tipo) => Deno.resolveDns(host, tipo)`. Sem ele, passa e registra.
   */
  resolverDns?: ResolverDns;
}

/** Aviso que não derruba o resultado: o token novo não foi gravado no cofre depois de duas tentativas (E-3). */
export type AvisoReceita = "renovacao_nao_gravada";

export interface TracePasso {
  id: string;
  pulado?: true;
  metodo?: Metodo;
  url?: string;
  status?: number | null;
  ms?: number;
  resposta?: string | null;
  captura?: Record<string, unknown>;
  tratamento?: Tratamento;
  erro?: string | null;
  /** O `agora` da tentativa (o mesmo das expressões), em todo item: a reconstrução usa. */
  agora?: string;
  /**
   * Só no passo que falhou depois de a requisição sair: o corpo enviado, com
   * e-mail, CPF/CNPJ e telefone mascarados, os campos da auth "corpo" como
   * "***" e cortado em 4096 caracteres.
   */
  corpo?: string;
  /** Leitura: quantos itens a página trouxe (antes de descartar). */
  itens?: number;
  /** Leitura: itens descartados (sem external_id, sem campo obrigatório ou com erro no mapear). */
  descartados?: number;
}

export interface ResultadoReceita {
  ok: boolean;
  /** Falha definitiva: não adianta tentar de novo (4xx, receita inválida, segredo ausente). */
  definitivo: boolean;
  /** Por que falhou (null no sucesso). */
  motivo: Motivo | null;
  status_code: number | null;
  resposta: string | null;
  erro: string | null;
  trace: TracePasso[];
  /**
   * "renovacao_nao_gravada": a autorização foi renovada, mas o token novo não
   * ficou gravado no cofre (duas tentativas). Esta chamada usou o token novo;
   * a próxima pode falhar. O dispatcher registra no log; a `conexao` grava em `ultimo_erro`.
   */
  aviso?: AvisoReceita;
}

export interface PreviaPasso {
  id: string;
  metodo: Metodo;
  url: string;
  headers: Record<string, string>;
  corpo: string | null;
  quando: string | null;
  observacao?: string;
}

export interface Previa {
  ok: true;
  evento: string;
  autenticacao: string;
  passos: PreviaPasso[];
}

/** O que aconteceu com o passo na tentativa registrada no trace. */
export type SituacaoPasso = "enviado" | "pulado" | "nao_enviado";

export interface PassoReconstruido extends PreviaPasso {
  situacao: SituacaoPasso;
}

export interface Reconstrucao {
  ok: true;
  evento: string;
  autenticacao: string;
  passos: PassoReconstruido[];
}

/** Onde a leitura está. Serializável: a sincronização guarda em `sync_estado`. */
export interface EstadoPagina {
  pagina: number;
  offset: number;
  cursor: string | null;
  /** Resumo da página anterior: página igual à anterior encerra (o sistema ignorou a paginação). */
  assinatura?: string;
}

export type ResultadoPagina =
  | { ok: true; itens: Record<string, unknown>[]; proximo: EstadoPagina | null; total: number | null; paginas: number | null; trace: TracePasso; aviso?: AvisoReceita }
  | { ok: false; motivo: Motivo; erro: string; trace: TracePasso; aviso?: AvisoReceita };

export interface AmostraConferida {
  nome: string;
  criado_em: string | null;
  /** true só quando leu todas as páginas (até 10) e escolheu o maior criado_em: "O mais recente é…". Senão, "Um deles é…". */
  mais_recente: boolean;
}

export interface AreaConferida {
  /** null quando não deu para saber (mais de 10 páginas sem `total`): vale `pelo_menos`. */
  total: number | null;
  pelo_menos?: number;
  amostra: AmostraConferida | null;
}

export type ResultadoConferencia =
  | { ok: true; areas: Partial<Record<AreaLeitura, AreaConferida>>; trace: TracePasso[]; aviso?: AvisoReceita }
  | { ok: false; motivo: Motivo; area: AreaLeitura; erro: string; trace: TracePasso[]; aviso?: AvisoReceita };

// ---------------------------------------------------------------------------
// Limites fixos do executor
// ---------------------------------------------------------------------------

export const MAX_PASSOS = 8;
export const MAX_RESPOSTA_BYTES = 256 * 1024;
export const ORCAMENTO_ENTREGA_MS = 60_000;
export const TIMEOUT_PADRAO_MS = 10_000;
export const TIMEOUT_MAXIMO_MS = 30_000;
const TRECHO_RESPOSTA = 500;
/** Teto de páginas por chamada da sincronização (a function `conexao` para aqui e guarda o cursor). */
export const MAX_PAGINAS_POR_CHAMADA = 50;
/** A conferência lê no máximo isto por área. */
export const MAX_PAGINAS_CONFERENCIA = 10;
/** Token guardado com menos que isto de validade é renovado. */
export const MARGEM_TOKEN_MS = 5 * 60_000;
/** Redirecionamentos seguidos por chamada (cada endereço conferido pelo texto e pelo DNS). */
export const MAX_REDIRECIONAMENTOS = 3;
/** Renovação recusada com o mesmo refresh_token no cofre: espera isto e relê, até 2 vezes (E-2). */
export const ESPERA_RELEITURA_MS = 1_500;
const RELEITURAS_EXTRAS = 2;
/** Uma 2ª recusa com o mesmo refresh_token, mais de 60 s depois da 1ª, marca a renovação como recusada (E-1/E-2). */
export const PRAZO_SUSPEITA_MS = 60_000;
/** Texto que sai do `mapear` é cortado aqui; `external_id` maior que isto descarta o item (D-8). */
export const MAX_TEXTO_MAPEADO = 500;

const METODOS: Metodo[] = ["GET", "POST", "PUT", "PATCH", "DELETE"];
const FORMATOS: CorpoFormato[] = ["json", "form", "graphql"];
const TRATAMENTOS: Tratamento[] = ["continuar", "sucesso", "falhar", "tentar_depois"];
const RE_EVENTO = /^[a-z_]+\.[a-z_]+$/;
const RE_ID = /^[a-z][a-z0-9_]{0,40}$/;
const RE_SERVICO = /^[a-z0-9_-]{2,60}$/;
const RE_HEADER = /^[A-Za-z0-9-]{1,80}$/;
const RE_STATUS = /^[1-5][0-9][0-9]$/;
const RE_CAMPO_AUTH = /^[A-Za-z0-9_.-]{1,80}$/;
/**
 * Headers que nenhuma receita escreve: os de autenticação (só pelo bloco
 * auth) e os que mudam o destino ou o tamanho do pedido (`host`, `forwarded`,
 * `content-length`, `transfer-encoding`).
 */
const HEADERS_PROIBIDOS = [
  "authorization", "cookie", "proxy-authorization", "host", "forwarded", "x-forwarded-host", "content-length", "transfer-encoding",
];

export const AREAS_LEITURA: readonly AreaLeitura[] = ["clientes", "produtos", "estoque", "pedidos"];

/** O que `mapear` pode ter em cada área, e o que é obrigatório. */
export const CAMPOS_DA_AREA: Readonly<Record<AreaLeitura, { obrigatorios: readonly string[]; permitidos: readonly string[] }>> = {
  clientes: { obrigatorios: ["external_id"], permitidos: ["external_id", "nome", "email", "telefone", "documento", "cidade", "criado_em"] },
  produtos: { obrigatorios: ["external_id", "nome"], permitidos: ["external_id", "nome", "descricao", "preco", "estoque", "ativo"] },
  // Complementar: só atualiza o estoque de produtos que já existem.
  estoque: { obrigatorios: ["external_id", "estoque"], permitidos: ["external_id", "estoque"] },
  pedidos: { obrigatorios: ["external_id"], permitidos: ["external_id", "numero", "cliente_external_id", "valor", "situacao", "criado_em"] },
};
const CAMPOS_NUMERO = ["preco", "estoque", "valor"];

type Obj = Record<string, unknown>;
const ehObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const ehTexto = (v: unknown): v is string => typeof v === "string";
const ehExpressao = (v: unknown): v is string => ehTexto(v) && v.startsWith("=");

// ---------------------------------------------------------------------------
// Funções auxiliares das expressões ($telefone, $documento, $dataBR, $padrao,
// $centavos, $dataISO, $semHtml, $numero)
// ---------------------------------------------------------------------------

/**
 * Só dígitos; número brasileiro sem DDI ganha 55 (a mesma regra do
 * webhook-inbound). Mais de 13 dígitos não é um telefone (dois números
 * colados, "(11) 3333-4444 / (11) 99999-8888"): null.
 */
export function telefone(v: unknown): string | null {
  if (v === null || v === undefined || v === "") return null;
  const d = String(v).replace(/\D/g, "");
  if (!d || d.length > 13) return null;
  return d.length === 10 || d.length === 11 ? `55${d}` : d;
}

const RE_DATA_ISO = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})?)?$/;

/** O dia existe no calendário e a hora vai até 23:59:59. */
function diaEHoraExistem(a: string, m: string, d: string, hh: string, mm: string, ss: string): boolean {
  const dia = new Date(Date.UTC(Number(a), Number(m) - 1, Number(d)));
  if (dia.getUTCFullYear() !== Number(a) || dia.getUTCMonth() !== Number(m) - 1 || dia.getUTCDate() !== Number(d)) return false;
  return Number(hh) <= 23 && Number(mm) <= 59 && Number(ss) <= 59;
}

/** ISO 8601 de um dia que existe. Sem fuso, é horário de Brasília: ganha `-03:00` (e "T" e segundos, se faltarem). */
function isoNormalizado(t: string): string | null {
  const iso = t.match(RE_DATA_ISO);
  if (!iso) return null;
  const [, a, m, d, hh, mm, ss, fracao, fuso] = iso;
  if (!diaEHoraExistem(a, m, d, hh ?? "00", mm ?? "00", ss ?? "00")) return null;
  if (fuso) return Number.isFinite(Date.parse(t.replace(" ", "T"))) ? t : null;
  return `${a}-${m}-${d}T${hh ?? "00"}:${mm ?? "00"}:${ss ?? "00"}${fracao ?? ""}-03:00`;
}

/**
 * `dd/mm/aaaa[ hh:mm[:ss]]` (horário de Brasília) vira ISO 8601 com `-03:00`.
 * ISO com fuso (`Z` ou `±hh:mm`) passa como está; ISO sem fuso (`2024-01-02`,
 * `2024-01-02 10:00:00`) é horário de Brasília e ganha `-03:00`. Data que não
 * existe (`30/02`, `2024-02-30`), vazio e null viram null (achado D-6).
 */
export function dataISO(v: unknown): string | null {
  if (!ehTexto(v)) return null;
  const t = v.trim();
  const br = t.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/);
  if (!br) return isoNormalizado(t);
  const [, d, m, a, hh = "00", mm = "00", ss = "00"] = br;
  if (!diaEHoraExistem(a, m, d, hh, mm, ss)) return null;
  return `${a}-${m}-${d}T${hh}:${mm}:${ss}-03:00`;
}

const ENTIDADES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** Desfaz as entidades HTML (o Omie devolve "ALFA &amp; BETA"), numa passada só: "&amp;lt;" vira "&lt;". */
export function semHtml(v: unknown): unknown {
  if (v === null || v === undefined) return null;
  if (!ehTexto(v)) return v;
  return v.replace(/&(#\d{1,7}|#x[0-9a-f]{1,6}|[a-z]{2,8});/gi, (todo, e: string) => {
    if (e[0] === "#") {
      const cp = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : todo;
    }
    return ENTIDADES[e.toLowerCase()] ?? todo;
  });
}

/**
 * Número de um texto, sem adivinhar (achado D-5). As regras, nesta ordem:
 * - vírgula e ponto juntos: o que vem por último é o decimal, e o outro tem de
 *   separar milhares de 3 em 3 ("1.234,56" e "1,234.56" → 1234.56; "1.23,4" → null);
 * - uma vírgula só: decimal ("1,5" → 1.5; "1,234" → 1.234);
 * - um ponto só: decimal ("189.90" → 189.9; "1.234" → 1.234, nunca mil e duzentos);
 * - vários pontos (ou várias vírgulas) sem o outro sinal: milhares de 3 em 3
 *   ("1.234.567" → 1234567; "1,2,3" → null);
 * - "R$" e espaços saem antes. Vazio, null e o que não é número: null.
 */
export function numero(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (!ehTexto(v)) return null;
  let t = v.replace(/R\$|\s/g, "");
  if (!/^-?[\d.,]*\d[\d.,]*$/.test(t)) return null;
  const virgulas = (t.match(/,/g) ?? []).length;
  const pontos = (t.match(/\./g) ?? []).length;
  if (virgulas && pontos) {
    const decimal = t.lastIndexOf(",") > t.lastIndexOf(".") ? "," : ".";
    const milhar = decimal === "," ? "\\." : ",";
    const forma = new RegExp(`^-?\\d{1,3}(?:${milhar}\\d{3})*\\${decimal}\\d+$`);
    if (!forma.test(t)) return null;
    t = t.replace(new RegExp(milhar, "g"), "").replace(decimal, ".");
  } else if (virgulas > 1 || pontos > 1) {
    if (!/^-?\d{1,3}(?:([.,])\d{3})(?:\1\d{3})*$/.test(t)) return null;
    t = t.replace(/[.,]/g, "");
  } else if (virgulas === 1) t = t.replace(",", ".");
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** Só dígitos de CPF ou CNPJ. */
export function documento(v: unknown): string | null {
  if (v === null || v === undefined || v === "") return null;
  const d = String(v).replace(/\D/g, "");
  return d || null;
}

/** DD/MM/AAAA no fuso de São Paulo, a partir de ISO 8601. */
export function dataBR(v: unknown): string | null {
  if (!ehTexto(v) && typeof v !== "number") return null;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return null;
  const partes = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric",
  }).formatToParts(d);
  const p = (t: string) => partes.find((x) => x.type === t)?.value ?? "";
  return `${p("day")}/${p("month")}/${p("year")}`;
}

/** `v` se existir e não for vazio; senão `p`. */
export function padrao(v: unknown, p: unknown): unknown {
  return v === null || v === undefined || v === "" ? p : v;
}

/** Valor em reais vira inteiro em centavos. */
export function centavos(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}

export const FUNCOES_AUXILIARES = { telefone, documento, dataBR, padrao, centavos, dataISO, semHtml, numero } as const;

/** Motivo de uma falha pelo status HTTP ou pelo erro de rede. `receita_invalida` vem de quem chama. */
export function motivoDe(status: number | null, erroRede: string | null): Motivo {
  if (erroRede) return /tempo|timed? ?out|abort|não respondeu/i.test(erroRede) ? "demorou" : "rede";
  switch (status) {
    case 401: return "chave_recusada";
    case 403: return "sem_permissao";
    case 404: return "nao_encontrado";
    case 408: return "demorou";
    case 429: return "pediu_espera";
    case 400:
    case 422: return "recusou_dados";
    default: return "outro";
  }
}

/** Erro que a própria receita lançou com $error (o sistema recusou) ou erro da expressão (a receita está errada). */
function motivoDoErroDeExpressao(err: unknown): Motivo {
  return ehObj(err) && err.code === "D3137" ? "recusou_dados" : "receita_invalida";
}

const ehSucesso = (status: number | null) => status !== null && status >= 200 && status < 300;

/** O pedaço da expressão JSONata compilada que o registro usa. */
export interface ExpressaoJsonata {
  registerFunction: (nome: string, fn: (...args: unknown[]) => unknown, assinatura?: string) => void;
}

/** O `this` que o JSONata passa às funções registradas (dá acesso às nativas, como $fromMillis). */
type FocoJsonata = { environment?: { lookup?: (nome: string) => unknown } } | undefined;

/** `$now()` preso a `ms`: sem argumentos, ISO; com figura ou fuso, formata como a nativa ($fromMillis). */
function nowFixo(ms: number) {
  return function (this: FocoJsonata, ...args: unknown[]) {
    const [figura, fuso] = args;
    if (figura === undefined && fuso === undefined) return new Date(ms).toISOString();
    const nativa = this?.environment?.lookup?.("fromMillis") as { implementation?: (...a: unknown[]) => unknown } | undefined;
    return typeof nativa?.implementation === "function" ? nativa.implementation.call(this, ms, figura, fuso) : new Date(ms).toISOString();
  };
}

/** O `agora` do contexto em ms, ou NaN quando não há um válido. */
const msDoAgora = (contexto?: Record<string, unknown>) => (typeof contexto?.agora === "string" ? Date.parse(contexto.agora) : Number.NaN);

/**
 * Registra as funções auxiliares numa expressão JSONata já compilada
 * (`jsonata(texto)`), tanto no Deno quanto no Node.
 *
 * Com o `contexto` da avaliação, `$now()` e `$millis()` passam a devolver o
 * `agora` do contexto (o relógio da tentativa) em vez da hora em que a
 * expressão roda: a execução e a reconstrução ("Ver o que foi enviado") dão o
 * mesmo resultado. Sem `agora` válido no contexto, ficam as nativas.
 *
 * Registra na própria expressão: serve para uma expressão usada uma vez. Para
 * avaliar muitas vezes (a leitura avalia o `mapear` de cada item), use
 * `criarAvaliadorComCache`, que compila uma vez só.
 */
export function registrarFuncoes(expressao: ExpressaoJsonata, contexto?: Record<string, unknown>) {
  for (const [nome, fn] of Object.entries(FUNCOES_AUXILIARES)) {
    expressao.registerFunction(nome, fn as (...args: unknown[]) => unknown);
  }
  const ms = msDoAgora(contexto);
  if (!Number.isFinite(ms)) return;
  expressao.registerFunction("now", nowFixo(ms), "<s?s?:s>");
  expressao.registerFunction("millis", () => ms, "<:n>");
}

/** Expressão JSONata compilada: o que o avaliador com cache usa. */
export interface ExpressaoCompilada extends ExpressaoJsonata {
  evaluate: (entrada: unknown, bindings?: Record<string, unknown>) => unknown;
}

/** Quantas expressões compiladas o avaliador guarda (as mais antigas saem primeiro). */
export const MAX_EXPRESSOES_GUARDADAS = 2000;

/**
 * Avaliador com a expressão compilada guardada num Map por texto (achado C-3
 * da revisão de banco: compilar a cada item gastava ~12 vezes mais CPU; 50
 * páginas de 100 itens passavam do limite da Edge Function).
 *
 * As funções auxiliares são registradas uma vez, quando a expressão é
 * compilada. O relógio (`$now`, `$millis`) entra a cada avaliação, num quadro
 * só dela (as `bindings` do JSONata): duas avaliações ao mesmo tempo da mesma
 * expressão, com `agora` diferentes, não trocam o relógio nem o `$` uma da
 * outra. Expressão que não compila não é guardada (lança de novo).
 */
export function criarAvaliadorComCache(compilar: (texto: string) => ExpressaoCompilada, max = MAX_EXPRESSOES_GUARDADAS): Avaliador {
  const guardadas = new Map<string, ExpressaoCompilada>();
  return async (texto, contexto) => {
    let expressao = guardadas.get(texto);
    if (!expressao) {
      expressao = compilar(texto);
      for (const [nome, fn] of Object.entries(FUNCOES_AUXILIARES)) expressao.registerFunction(nome, fn as (...args: unknown[]) => unknown);
      if (guardadas.size >= max) guardadas.delete(guardadas.keys().next().value as string);
      guardadas.set(texto, expressao);
    }
    // Sempre um objeto de bindings: o JSONata cria um quadro novo por avaliação (sem ele, grava `$` no ambiente da expressão, que é compartilhado).
    const bindings: Record<string, unknown> = {};
    const ms = msDoAgora(contexto);
    if (Number.isFinite(ms)) {
      // Mesma forma de uma função registrada (o JSONata passa o foco, com o ambiente, como `this`).
      bindings.now = { _jsonata_function: true, implementation: nowFixo(ms) };
      bindings.millis = { _jsonata_function: true, implementation: () => ms };
    }
    return await expressao.evaluate(contexto, bindings);
  };
}

// ---------------------------------------------------------------------------
// Validação (espelho de _shared/receitas/schema.json, sem dependência externa)
// ---------------------------------------------------------------------------

export interface OpcoesValidacao {
  /**
   * Compila uma expressão (sem o "="); lança se não compila. Com ele, o
   * validador recusa expressão quebrada antes de salvar (a function `conexao`
   * passa o JSONata). Sem ele, confere só a forma (o dispatcher, a cada entrega).
   */
  compilar?: (expressao: string) => unknown;
}

type Conferir = (valor: unknown, caminho: string) => void;

export function validarReceita(valor: unknown, opcoes: OpcoesValidacao = {}): { ok: true; receita: Receita } | { ok: false; erros: string[] } {
  const erros: string[] = [];
  if (!ehObj(valor)) return { ok: false, erros: ["A receita precisa ser um objeto JSON."] };
  const r = valor;

  // Expressão que não compila (só com o compilador). Modelos: toda string "=..." dentro.
  const compilar: Conferir = (v, caminho) => {
    if (!opcoes.compilar || !ehExpressao(v)) return;
    try { opcoes.compilar(v.slice(1).trim()); } catch (err) { erros.push(`${caminho}: a expressão não compila (${mensagem(err).slice(0, 160)}).`); }
  };
  const compilarModelo: Conferir = (v, caminho) => {
    if (Array.isArray(v)) v.forEach((x, i) => compilarModelo(x, `${caminho}[${i}]`));
    else if (ehObj(v)) for (const [k, x] of Object.entries(v)) compilarModelo(x, `${caminho}.${k}`);
    else compilar(v, caminho);
  };

  if (r.versao !== 1) erros.push("versao: só a versão 1 é aceita.");
  if (!ehTexto(r.nome) || !r.nome.trim() || r.nome.length > 120) erros.push("nome: texto de 1 a 120 caracteres.");
  if (r.base_url !== undefined && (!ehTexto(r.base_url) || !/^https:\/\/\S+$/.test(r.base_url))) erros.push("base_url: precisa começar com https://.");

  validarAuth(r.auth, erros);

  const leituras = validarLeituras(r.leituras, erros, compilar, compilarModelo);
  const passosParaAuth: Array<[unknown, string]> = leituras.map(([area, l]) => [l.passo, `leituras.${area}.passo`]);

  const temEventos = ehObj(r.eventos) && Object.keys(r.eventos).length > 0;
  if (!ehObj(r.eventos) || (!temEventos && !(ehObj(r.leituras) && Object.keys(r.leituras).length > 0))) {
    erros.push("eventos: informe pelo menos um evento com passos (ou uma leitura em leituras).");
  } else {
    for (const [evento, passos] of Object.entries(r.eventos)) {
      if (!RE_EVENTO.test(evento)) erros.push(`eventos: nome de evento inválido "${evento}" (use algo como deal.won).`);
      if (!Array.isArray(passos)) { erros.push(`eventos.${evento}: precisa ser uma lista de passos.`); continue; }
      if (passos.length > MAX_PASSOS) erros.push(`eventos.${evento}: no máximo ${MAX_PASSOS} passos.`);
      const ids = new Set<string>();
      passos.forEach((p, i) => {
        validarPasso(p, `eventos.${evento}[${i}]`, erros, compilar, compilarModelo);
        passosParaAuth.push([p, `eventos.${evento}[${i}]`]);
        if (ehObj(p) && ehTexto(p.id)) {
          if (ids.has(p.id)) erros.push(`eventos.${evento}: id de passo repetido "${p.id}".`);
          ids.add(p.id);
        }
      });
    }
  }

  // teste: obrigatório com eventos; numa receita só de leituras, opcional.
  if (temEventos || r.teste !== undefined) {
    const teste = r.teste;
    if (!ehObj(teste) || !ehTexto(teste.evento) || !ehObj(teste.data)) {
      erros.push("teste: informe evento e data de exemplo (usados por Prévia e Testar).");
    } else if (temEventos && !Object.prototype.hasOwnProperty.call(r.eventos, teste.evento)) {
      erros.push(`teste.evento: "${teste.evento}" não está em eventos.`);
    }
  }

  if (r.limites !== undefined) {
    if (!ehObj(r.limites)) erros.push("limites: precisa ser um objeto.");
    else {
      if (r.limites.timeout_ms !== undefined) {
        const t = r.limites.timeout_ms;
        if (!Number.isInteger(t) || (t as number) < 1000 || (t as number) > TIMEOUT_MAXIMO_MS) erros.push(`limites.timeout_ms: inteiro entre 1000 e ${TIMEOUT_MAXIMO_MS}.`);
      }
      if (r.limites.por_segundo !== undefined) {
        const v = r.limites.por_segundo;
        if (typeof v !== "number" || !Number.isFinite(v) || v < 0.1 || v > 50) erros.push("limites.por_segundo: número entre 0,1 e 50 (chamadas por segundo).");
      }
    }
  }

  // Auth "corpo": a chave vai dentro do corpo de toda requisição.
  if (ehObj(r.auth) && r.auth.tipo === "corpo" && ehObj(r.auth.campos)) {
    const campos = Object.keys(r.auth.campos);
    for (const [p, caminho] of passosParaAuth) {
      if (!ehObj(p)) continue;
      const formato = p.corpo_formato ?? "json";
      if (p.metodo === "GET" || !ehObj(p.corpo) || (formato !== "json" && formato !== "form")) {
        erros.push(`${caminho}: com auth "corpo", o passo precisa de corpo objeto, em json ou form (a chave vai dentro do corpo).`);
        continue;
      }
      for (const campo of campos) if (campo in p.corpo) erros.push(`${caminho}.corpo: usa "${campo}", que é da autenticação (o executor põe a chave ali).`);
    }
  }

  const permitidos = ["versao", "nome", "base_url", "auth", "eventos", "teste", "limites", "leituras"];
  for (const k of Object.keys(r)) if (!permitidos.includes(k)) erros.push(`campo desconhecido "${k}".`);

  return erros.length ? { ok: false, erros } : { ok: true, receita: r as unknown as Receita };
}

function validarAuth(auth: unknown, erros: string[]) {
  if (!ehObj(auth) || !ehTexto(auth.tipo)) { erros.push("auth: informe o tipo de autenticação."); return; }
  const servico = (campo = "segredo") => {
    if (!ehTexto(auth[campo]) || !RE_SERVICO.test(auth[campo] as string)) erros.push(`auth.${campo}: nome do serviço no Vault (letras minúsculas, números, _ ou -).`);
  };
  const urlHttps = (campo: string) => {
    if (!ehTexto(auth[campo]) || !/^https:\/\/\S+$/.test(auth[campo] as string)) erros.push(`auth.${campo}: precisa começar com https://.`);
  };
  const extrasOAuth = () => {
    if (auth.credenciais_em !== undefined && auth.credenciais_em !== "corpo" && auth.credenciais_em !== "header") erros.push('auth.credenciais_em: "corpo" ou "header".');
    for (const campo of ["headers_token", "headers_api"]) {
      const v = auth[campo];
      if (v === undefined) continue;
      if (!ehObj(v)) { erros.push(`auth.${campo}: objeto header → texto fixo.`); continue; }
      for (const [k, x] of Object.entries(v)) {
        if (!RE_HEADER.test(k) || HEADERS_PROIBIDOS.includes(k.toLowerCase())) erros.push(`auth.${campo}: nome de header inválido ou proibido "${k}".`);
        if (!ehTexto(x) || ehExpressao(x)) erros.push(`auth.${campo}.${k}: texto fixo (sem expressão).`);
      }
    }
  };
  switch (auth.tipo) {
    case "nenhuma": break;
    case "api_key":
      if (auth.em !== "header" && auth.em !== "query") erros.push('auth.em: "header" ou "query".');
      if (!ehTexto(auth.nome) || !auth.nome.trim()) erros.push("auth.nome: nome do header ou do parâmetro.");
      if (auth.em === "header" && ehTexto(auth.nome) && HEADERS_PROIBIDOS.includes(auth.nome.toLowerCase())) {
        erros.push('auth.nome: para Authorization use o tipo "bearer" ou "basic".');
      }
      if (auth.prefixo !== undefined && !ehTexto(auth.prefixo)) erros.push("auth.prefixo: texto.");
      servico();
      break;
    case "bearer":
    case "basic":
      servico();
      break;
    case "oauth2_client_credentials":
      urlHttps("token_url"); servico(); extrasOAuth();
      if (auth.scope !== undefined && !ehTexto(auth.scope)) erros.push("auth.scope: texto.");
      break;
    case "oauth2_refresh":
      urlHttps("token_url"); servico(); extrasOAuth();
      break;
    case "conexao":
      if (!ehTexto(auth.connection_id) || !/^[0-9a-f-]{36}$/i.test(auth.connection_id)) erros.push("auth.connection_id: id da conexão.");
      break;
    case "corpo":
      servico();
      if (!ehObj(auth.campos) || Object.keys(auth.campos).length === 0) {
        erros.push("auth.campos: objeto { campo_no_corpo: chave_no_cofre } com pelo menos um campo.");
      } else {
        for (const [campo, chave] of Object.entries(auth.campos)) {
          if (!RE_CAMPO_AUTH.test(campo)) erros.push(`auth.campos: nome de campo inválido "${campo}".`);
          if (!ehTexto(chave) || !RE_CAMPO_AUTH.test(chave)) erros.push(`auth.campos.${campo}: nome da chave no cofre (letras, números, _ . ou -).`);
        }
      }
      break;
    default:
      erros.push(`auth.tipo: "${auth.tipo}" não existe.`);
  }
}

function validarPasso(p: unknown, caminho: string, erros: string[], compilar: Conferir, compilarModelo: Conferir) {
  if (!ehObj(p)) { erros.push(`${caminho}: precisa ser um objeto.`); return; }
  if (!ehTexto(p.id) || !RE_ID.test(p.id)) erros.push(`${caminho}.id: letras minúsculas, números e _ (ex.: buscar_cliente).`);
  if (!METODOS.includes(p.metodo as Metodo)) erros.push(`${caminho}.metodo: ${METODOS.join(", ")}.`);
  if (!ehTexto(p.url) || !p.url.trim()) erros.push(`${caminho}.url: obrigatória.`);
  else compilar(p.url, `${caminho}.url`);
  for (const campo of ["query", "headers"] as const) {
    const v = p[campo];
    if (v === undefined) continue;
    if (!ehObj(v)) { erros.push(`${caminho}.${campo}: objeto de textos.`); continue; }
    for (const [k, val] of Object.entries(v)) {
      if (!ehTexto(val)) erros.push(`${caminho}.${campo}.${k}: texto ou expressão.`);
      else compilar(val, `${caminho}.${campo}.${k}`);
      if (campo === "headers") {
        if (!RE_HEADER.test(k)) erros.push(`${caminho}.headers: nome de header inválido "${k}".`);
        if (HEADERS_PROIBIDOS.includes(k.toLowerCase())) erros.push(`${caminho}.headers: "${k}" não é permitido; autenticação é só pelo bloco auth.`);
      }
    }
  }
  if (p.corpo !== undefined && !(ehObj(p.corpo) || Array.isArray(p.corpo) || ehTexto(p.corpo))) erros.push(`${caminho}.corpo: objeto, lista ou texto.`);
  else if (p.corpo !== undefined) compilarModelo(p.corpo, `${caminho}.corpo`);
  if (p.corpo_formato !== undefined && !FORMATOS.includes(p.corpo_formato as CorpoFormato)) erros.push(`${caminho}.corpo_formato: ${FORMATOS.join(", ")}.`);
  if (p.quando !== undefined && !ehExpressao(p.quando)) erros.push(`${caminho}.quando: expressão começando com "=".`);
  else compilar(p.quando, `${caminho}.quando`);
  if (p.captura !== undefined) {
    if (!ehObj(p.captura)) erros.push(`${caminho}.captura: objeto nome → expressão.`);
    else for (const [k, v] of Object.entries(p.captura)) {
      if (!RE_ID.test(k)) erros.push(`${caminho}.captura: nome inválido "${k}".`);
      if (!ehExpressao(v)) erros.push(`${caminho}.captura.${k}: expressão começando com "=".`);
      else compilar(v, `${caminho}.captura.${k}`);
    }
  }
  if (p.tratar !== undefined) {
    if (!ehObj(p.tratar)) erros.push(`${caminho}.tratar: objeto status → tratamento.`);
    else for (const [k, v] of Object.entries(p.tratar)) {
      if (!RE_STATUS.test(k)) erros.push(`${caminho}.tratar: status inválido "${k}".`);
      if (!TRATAMENTOS.includes(v as Tratamento)) erros.push(`${caminho}.tratar.${k}: ${TRATAMENTOS.join(", ")}.`);
    }
  }
  if (p.tratar_resposta !== undefined && !ehExpressao(p.tratar_resposta)) erros.push(`${caminho}.tratar_resposta: expressão começando com "=" (devolve ${TRATAMENTOS.join(", ")} ou null).`);
  else compilar(p.tratar_resposta, `${caminho}.tratar_resposta`);
  if (p.idempotencia !== undefined && (!ehTexto(p.idempotencia) || !RE_HEADER.test(p.idempotencia))) erros.push(`${caminho}.idempotencia: nome de header.`);
  const permitidos = ["id", "metodo", "url", "query", "headers", "corpo", "corpo_formato", "quando", "captura", "tratar", "tratar_resposta", "idempotencia"];
  for (const k of Object.keys(p)) if (!permitidos.includes(k)) erros.push(`${caminho}: campo desconhecido "${k}".`);
}

/** Confere `leituras` e devolve as que têm a forma de uma leitura (para conferir o passo contra a auth). */
function validarLeituras(leituras: unknown, erros: string[], compilar: Conferir, compilarModelo: Conferir): Array<[AreaLeitura, Obj & { passo: unknown }]> {
  const saida: Array<[AreaLeitura, Obj & { passo: unknown }]> = [];
  if (leituras === undefined) return saida;
  if (!ehObj(leituras)) { erros.push("leituras: objeto área → leitura."); return saida; }
  const expressao = (v: unknown, caminho: string, obrigatoria: boolean) => {
    if (v === undefined) { if (obrigatoria) erros.push(`${caminho}: obrigatório (expressão começando com "=").`); return; }
    if (!ehExpressao(v)) { erros.push(`${caminho}: expressão começando com "=".`); return; }
    compilar(v, caminho);
  };
  for (const [area, l] of Object.entries(leituras)) {
    if (!AREAS_LEITURA.includes(area as AreaLeitura)) { erros.push(`leituras: área desconhecida "${area}" (use ${AREAS_LEITURA.join(", ")}).`); continue; }
    const c = `leituras.${area}`;
    if (!ehObj(l)) { erros.push(`${c}: precisa ser um objeto.`); continue; }
    saida.push([area as AreaLeitura, l as Obj & { passo: unknown }]);
    for (const k of Object.keys(l)) {
      if (!["passo", "itens", "mapear", "paginacao", "total", "paginas", "falha"].includes(k)) erros.push(`${c}: campo desconhecido "${k}".`);
    }

    validarPasso(l.passo, `${c}.passo`, erros, compilar, compilarModelo);
    if (ehObj(l.passo)) {
      if (l.passo.metodo !== "GET" && l.passo.metodo !== "POST") erros.push(`${c}.passo.metodo: GET ou POST na leitura.`);
      for (const k of ["quando", "captura", "tratar_resposta"]) {
        if (l.passo[k] !== undefined) erros.push(`${c}.passo.${k}: não vale na leitura (para erro que vem no corpo, use falha).`);
      }
    }

    expressao(l.itens, `${c}.itens`, true);
    expressao(l.total, `${c}.total`, false);
    expressao(l.paginas, `${c}.paginas`, false);
    expressao(l.falha, `${c}.falha`, false);

    const campos = CAMPOS_DA_AREA[area as AreaLeitura];
    if (!ehObj(l.mapear)) {
      erros.push(`${c}.mapear: objeto campo → expressão (${campos.permitidos.join(", ")}).`);
    } else {
      for (const [k, v] of Object.entries(l.mapear)) {
        if (!campos.permitidos.includes(k)) { erros.push(`${c}.mapear: campo "${k}" não existe em ${area} (use ${campos.permitidos.join(", ")}).`); continue; }
        expressao(v, `${c}.mapear.${k}`, true);
      }
      for (const k of campos.obrigatorios) if (!(k in l.mapear)) erros.push(`${c}.mapear: "${k}" é obrigatório.`);
    }

    const pg = l.paginacao;
    if (pg !== undefined) {
      if (!ehObj(pg)) erros.push(`${c}.paginacao: objeto { tipo, inicio, tamanho, proximo, ultima }.`);
      else {
        for (const k of Object.keys(pg)) if (!["tipo", "inicio", "tamanho", "proximo", "ultima"].includes(k)) erros.push(`${c}.paginacao: campo desconhecido "${k}".`);
        if (pg.tipo !== "pagina" && pg.tipo !== "offset" && pg.tipo !== "cursor") erros.push(`${c}.paginacao.tipo: pagina, offset ou cursor.`);
        if (pg.inicio !== undefined && (!Number.isInteger(pg.inicio) || (pg.inicio as number) < 0 || (pg.inicio as number) > 1_000_000)) erros.push(`${c}.paginacao.inicio: inteiro de 0 em diante.`);
        if (pg.tamanho !== undefined && (!Number.isInteger(pg.tamanho) || (pg.tamanho as number) < 1 || (pg.tamanho as number) > 1000)) erros.push(`${c}.paginacao.tamanho: inteiro de 1 a 1000.`);
        if (pg.tipo === "cursor") expressao(pg.proximo, `${c}.paginacao.proximo`, true);
        else if (pg.proximo !== undefined) erros.push(`${c}.paginacao.proximo: só no tipo cursor.`);
        expressao(pg.ultima, `${c}.paginacao.ultima`, false);
      }
    }
    if (l.paginas !== undefined) {
      const ok = ehObj(pg) && (pg.tipo === "pagina" || pg.tipo === "offset") && Number.isInteger(pg.tamanho);
      if (!ok) erros.push(`${c}.paginas: precisa de paginacao do tipo pagina ou offset, com tamanho.`);
    }
  }
  return saida;
}

// ---------------------------------------------------------------------------
// Montagem da requisição
// ---------------------------------------------------------------------------

/** Avalia o modelo: strings que começam com "=" são expressões; o resto é literal. */
async function render(modelo: unknown, contexto: Obj, avaliar: Avaliador): Promise<unknown> {
  if (ehExpressao(modelo)) return await avaliar(modelo.slice(1).trim(), contexto);
  if (Array.isArray(modelo)) {
    const out = [];
    for (const item of modelo) out.push(await render(item, contexto, avaliar));
    return out;
  }
  if (ehObj(modelo)) {
    const out: Obj = {};
    for (const [k, v] of Object.entries(modelo)) out[k] = await render(v, contexto, avaliar);
    return out;
  }
  return modelo;
}

const texto = (v: unknown): string => {
  if (v === null || v === undefined) return "";
  if (ehTexto(v)) return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return JSON.stringify(v);
};

/**
 * Endereço de rede interna (nunca alvo de requisição saindo do projeto).
 * Nome antigo: é o `enderecoBloqueado` de `_shared/rede.ts` (o forte).
 */
export function ehEnderecoPrivado(host: string): boolean {
  return enderecoBloqueado(host);
}

/** A URL está dentro do prefixo liberado (a integration-sandbox do projeto)? Comparação pela URL já normalizada. */
function dentroDaLiberada(url: string, urlLiberada?: string): boolean {
  return !!urlLiberada && url.startsWith(urlLiberada);
}

/** Resolve a URL do passo (relativa à base_url) e confere HTTPS e endereço público (pelo texto; o DNS é na hora da chamada). */
export function resolverUrl(receita: Receita, caminho: string, urlLiberada?: string): { ok: true; url: URL } | { ok: false; erro: string } {
  let completa = caminho;
  if (!/^https?:\/\//i.test(caminho)) {
    if (!receita.base_url) return { ok: false, erro: `URL relativa "${caminho}" sem base_url na receita.` };
    completa = receita.base_url.replace(/\/+$/, "") + (caminho.startsWith("/") ? "" : "/") + caminho;
  }
  let url: URL;
  try { url = new URL(completa); } catch { return { ok: false, erro: `URL inválida: ${completa}` }; }
  if (dentroDaLiberada(completa, urlLiberada)) return { ok: true, url };
  if (url.protocol !== "https:") return { ok: false, erro: `Só HTTPS é aceito: ${url.origin}` };
  if (url.username || url.password) return { ok: false, erro: `Endereço com usuário e senha não é aceito: ${url.hostname}` };
  if (enderecoBloqueado(url.hostname)) return { ok: false, erro: `Endereço interno não é aceito: ${url.hostname}` };
  return { ok: true, url };
}

// ---------------------------------------------------------------------------
// Chamada segura: DNS conferido, redirecionamento manual, resposta com teto
// ---------------------------------------------------------------------------

/** O endereço (ou um redirecionamento) foi recusado: a chamada não saiu. Vira `motivo: "outro"`. */
class ErroEndereco extends Error {}

const HEADERS_DE_CREDENCIAL = ["authorization", "cookie", "proxy-authorization"];

interface OpcoesBusca {
  /** Headers com credencial (além de Authorization e Cookie), tirados num redirecionamento para outra origem. */
  headersDeCredencial?: string[];
  /** O corpo leva segredo: não segue redirecionamento que reenvia o corpo (307/308) para outra origem. */
  corpoComSegredo?: boolean;
  /** Só segue redirecionamento para a mesma origem (o pedido de token). */
  soMesmaOrigem?: boolean;
}

/**
 * `deps.fetch` com `redirect: "manual"`. Antes de cada chamada (e de cada
 * salto), confere o host pelo DNS (`deps.resolverDns`); segue até
 * `MAX_REDIRECIONAMENTOS` redirecionamentos, cada `Location` conferido por
 * `conferirEndereco` e pelo DNS. Para outra origem, tira os headers de
 * credencial; 301/302/303 viram GET sem corpo (como o navegador). Lança
 * `ErroEndereco` quando recusa; erro de rede do `fetch` passa como está.
 * Dentro da `urlLiberada` (a sandbox), não confere nada.
 */
async function buscar(url: string, init: RequestInit, deps: Dependencias, opcoes: OpcoesBusca = {}): Promise<Response> {
  let atual = url;
  let pedido: RequestInit = { ...init, redirect: "manual" };
  for (let saltos = 0; ; saltos++) {
    const liberada = dentroDaLiberada(atual, deps.urlLiberada);
    if (!liberada) {
      let host: string;
      try { host = new URL(atual).hostname; } catch { throw new ErroEndereco(`Endereço inválido: ${atual.slice(0, 120)}`); }
      await conferirDnsComMemoria(host, deps.resolverDns);
    }
    const resp = await deps.fetch(atual, pedido);
    if (resp.status < 300 || resp.status >= 400 || resp.status === 304) return resp;
    const destino = resp.headers?.get?.("location");
    if (!destino) return resp; // 3xx sem Location: vale o status
    await resp.body?.cancel?.().catch(() => {});
    if (saltos >= MAX_REDIRECIONAMENTOS) throw new ErroEndereco(`O sistema redirecionou mais de ${MAX_REDIRECIONAMENTOS} vezes.`);
    let proximo: URL;
    try { proximo = new URL(destino, atual); } catch { throw new ErroEndereco("O sistema redirecionou para um endereço inválido."); }
    if (!dentroDaLiberada(proximo.toString(), deps.urlLiberada)) {
      const conferido = conferirEndereco(proximo.toString());
      if (conferido.ok === false) throw new ErroEndereco(`Redirecionamento recusado: ${conferido.erro}`);
    }
    const outraOrigem = proximo.origin !== new URL(atual).origin;
    if (outraOrigem && opcoes.soMesmaOrigem) throw new ErroEndereco(`Redirecionamento para outro endereço recusado: ${proximo.hostname}`);
    const metodo = String(pedido.method ?? "GET").toUpperCase();
    const mudaParaGet = resp.status === 303 ? metodo !== "HEAD" : (resp.status === 301 || resp.status === 302) && metodo === "POST";
    if (outraOrigem && !mudaParaGet && pedido.body !== undefined && pedido.body !== null && opcoes.corpoComSegredo) {
      throw new ErroEndereco(`Redirecionamento recusado: a chave iria no corpo para ${proximo.hostname}.`);
    }
    let headers = { ...((pedido.headers ?? {}) as Record<string, string>) };
    if (outraOrigem) {
      const tirar = new Set([...HEADERS_DE_CREDENCIAL, ...(opcoes.headersDeCredencial ?? []).map((h) => h.toLowerCase())]);
      headers = Object.fromEntries(Object.entries(headers).filter(([k]) => !tirar.has(k.toLowerCase())));
    }
    if (mudaParaGet) {
      headers = Object.fromEntries(Object.entries(headers).filter(([k]) => k.toLowerCase() !== "content-type"));
      pedido = { ...pedido, method: "GET", body: undefined, headers };
    } else {
      pedido = { ...pedido, headers };
    }
    atual = proximo.toString();
  }
}

/** Hosts públicos conferidos pelo DNS há pouco, por resolvedor: 10 páginas seguidas não fazem 20 consultas. */
const dnsConferido = new WeakMap<ResolverDns, Map<string, number>>();
const VALIDADE_DNS_MS = 60_000;

async function conferirDnsComMemoria(host: string, resolver: ResolverDns | undefined): Promise<void> {
  const memoria = resolver ? dnsConferido.get(resolver) ?? new Map<string, number>() : null;
  if (resolver && memoria && !dnsConferido.has(resolver)) dnsConferido.set(resolver, memoria);
  const em = memoria?.get(host);
  if (em !== undefined && Date.now() - em < VALIDADE_DNS_MS) return;
  const dns = await conferirDns(host, resolver);
  if (dns.ok === false) throw new ErroEndereco(dns.erro);
  if (memoria && dns.conferido) {
    if (memoria.size >= 500) memoria.clear();
    memoria.set(host, Date.now());
  }
}

/**
 * Lê o corpo até `max` bytes, pelo stream (achado D-1: uma resposta de 100 MB
 * não enche a memória antes do corte). Passou: para de ler, cancela o resto e
 * devolve o começo (`cortado: true`).
 */
async function lerComTeto(resp: Response, max = MAX_RESPOSTA_BYTES): Promise<{ texto: string; cortado: boolean }> {
  const corpo = resp.body as ReadableStream<Uint8Array> | null | undefined;
  if (!corpo || typeof corpo.getReader !== "function") {
    const t = await resp.text().catch(() => "");
    const bytes = new TextEncoder().encode(t);
    return bytes.length > max ? { texto: new TextDecoder().decode(bytes.slice(0, max)), cortado: true } : { texto: t, cortado: false };
  }
  const leitor = corpo.getReader();
  const pedacos: Uint8Array[] = [];
  let total = 0;
  let cortado = false;
  try {
    for (;;) {
      const { done, value } = await leitor.read();
      if (done) break;
      if (!value) continue;
      const cabe = max - total;
      if (value.byteLength > cabe) {
        if (cabe > 0) pedacos.push(value.slice(0, cabe));
        total += Math.max(cabe, 0);
        cortado = true;
        break;
      }
      pedacos.push(value);
      total += value.byteLength;
    }
  } catch {
    // corpo interrompido: fica o que veio
  }
  if (cortado) await leitor.cancel().catch(() => {});
  const tudo = new Uint8Array(total);
  let i = 0;
  for (const p of pedacos) { tudo.set(p, i); i += p.byteLength; }
  return { texto: new TextDecoder("utf-8").decode(tudo), cortado };
}

interface Requisicao {
  url: URL;
  init: RequestInit;
  timeoutMs: number;
  /** URL para o trace, com o parâmetro de chave mascarado. */
  urlTrace: string;
  corpoTrace: string | null;
  /**
   * O corpo enviado como ele fica guardado no passo que falhou (antes da
   * máscara de dado pessoal): os campos da auth "corpo" como "***" e o form
   * decodificado ("chave=valor&..."), para a máscara alcançar o "@".
   */
  corpoGuardar: string | null;
  /** Headers da autenticação: saem num redirecionamento para outra origem. */
  headersDeCredencial: string[];
  /** Auth "corpo": a chave vai no corpo (não segue 307/308 para outra origem). */
  corpoComSegredo: boolean;
}

interface AuthResolvida {
  headers: Record<string, string>;
  query: Record<string, string>;
  /** Auth "corpo": campo do corpo → valor. */
  corpo: Record<string, string>;
  /** Todo valor de segredo desta autenticação: sai do trace, do erro e da resposta como "***". */
  segredos: string[];
  /** OAuth com token guardado: o access_token que veio do cofre (um 401 com ele renova à força uma vez, E-4). */
  guardado?: string;
}

/** Corpo pronto para enviar: o texto e o Content-Type. */
function serializarCorpo(corpo: unknown, formato: CorpoFormato, passoId: string): { ok: true; body: string; tipo: string } | { ok: false; erro: string } {
  if (formato === "form") {
    if (!ehObj(corpo)) return { ok: false, erro: `Passo "${passoId}": corpo em formato form precisa ser um objeto.` };
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(corpo)) if (v !== null && v !== undefined) params.set(k, texto(v));
    return { ok: true, body: params.toString(), tipo: "application/x-www-form-urlencoded" };
  }
  if (formato === "graphql") {
    if (!ehObj(corpo) || !ehTexto(corpo.query)) return { ok: false, erro: `Passo "${passoId}": corpo graphql precisa de "query".` };
    return { ok: true, body: JSON.stringify({ query: corpo.query, variables: corpo.variables ?? {} }), tipo: "application/json" };
  }
  return { ok: true, body: ehTexto(corpo) ? corpo : JSON.stringify(corpo), tipo: "application/json" };
}

async function montarRequisicao(
  receita: Receita, passo: Passo, contexto: Obj, auth: AuthResolvida, idempotencia: string, timeoutMs: number, deps: Dependencias,
): Promise<{ ok: true; req: Requisicao } | { ok: false; erro: string }> {
  const caminho = texto(await render(passo.url, contexto, deps.avaliar));
  const resolvida = resolverUrl(receita, caminho, deps.urlLiberada);
  if (resolvida.ok === false) return resolvida;
  const { url } = resolvida;

  const query = (await render(passo.query ?? {}, contexto, deps.avaliar)) as Obj;
  for (const [k, v] of Object.entries(query)) if (v !== null && v !== undefined) url.searchParams.set(k, texto(v));
  const urlTrace = new URL(url.toString());
  for (const [k, v] of Object.entries(auth.query)) { url.searchParams.set(k, v); urlTrace.searchParams.set(k, "***"); }

  const headers: Record<string, string> = {};
  const extras = (await render(passo.headers ?? {}, contexto, deps.avaliar)) as Obj;
  for (const [k, v] of Object.entries(extras)) {
    if (HEADERS_PROIBIDOS.includes(k.toLowerCase())) return { ok: false, erro: `Header "${k}" não é permitido no passo "${passo.id}".` };
    if (v !== null && v !== undefined) headers[k] = texto(v);
  }
  headers["User-Agent"] = "FlowCRM-Receitas/1.0";
  if (passo.idempotencia) headers[passo.idempotencia] = idempotencia;

  const camposAuth = Object.keys(auth.corpo);
  if (camposAuth.length && (passo.metodo === "GET" || passo.corpo === undefined)) {
    return { ok: false, erro: `Passo "${passo.id}": com auth "corpo", o passo precisa de corpo (a chave vai dentro dele).` };
  }

  let body: string | undefined;
  let corpoTrace: string | null = null;
  let corpoGuardar: string | null = null;
  if (passo.corpo !== undefined && passo.metodo !== "GET") {
    const formato = passo.corpo_formato ?? "json";
    let corpo = await render(passo.corpo, contexto, deps.avaliar);
    let semSegredo = corpo;
    // Auth "corpo": os campos entram depois de renderizar (a expressão nunca vê a chave).
    if (camposAuth.length) {
      if (!ehObj(corpo) || formato === "graphql") return { ok: false, erro: `Passo "${passo.id}": com auth "corpo", o corpo precisa ser um objeto em json ou form.` };
      semSegredo = { ...corpo, ...Object.fromEntries(camposAuth.map((k) => [k, "***"])) };
      corpo = { ...corpo, ...auth.corpo };
    }
    const enviado = serializarCorpo(corpo, formato, passo.id);
    if (enviado.ok === false) return enviado;
    const visto = semSegredo === corpo ? enviado : serializarCorpo(semSegredo, formato, passo.id);
    if (visto.ok === false) return visto;
    body = enviado.body;
    headers["Content-Type"] = enviado.tipo;
    corpoTrace = visto.body.length > 2000 ? visto.body.slice(0, 2000) + "…" : visto.body;
    corpoGuardar = !visto.body ? null : formato === "form"
      ? Array.from(new URLSearchParams(visto.body), ([k, v]) => `${k}=${v}`).join("&")
      : visto.body;
  }
  if (!headers["Accept"]) headers["Accept"] = "application/json";
  Object.assign(headers, auth.headers);

  return {
    ok: true,
    req: {
      url,
      init: { method: passo.metodo, headers, body },
      timeoutMs,
      urlTrace: urlTrace.toString(),
      corpoTrace,
      corpoGuardar,
      headersDeCredencial: Object.keys(auth.headers),
      corpoComSegredo: camposAuth.length > 0,
    },
  };
}

// ---------------------------------------------------------------------------
// Segredo fora do trace
// ---------------------------------------------------------------------------

/** Segredo mais curto que isto não é procurado no texto (trocaria pedaços comuns). */
const MIN_SEGREDO = 5;

/** As formas em que um segredo aparece num texto: cru, num link, num form e dentro de um JSON. */
function formasDosSegredos(segredos: readonly string[]): string[] {
  const formas = new Set<string>();
  for (const s of segredos) {
    if (!ehTexto(s) || s.length < MIN_SEGREDO) continue;
    formas.add(s);
    formas.add(encodeURIComponent(s));
    formas.add(new URLSearchParams({ x: s }).toString().slice(2));
    formas.add(JSON.stringify(s).slice(1, -1));
  }
  return [...formas].filter((f) => f.length >= MIN_SEGREDO).sort((a, b) => b.length - a.length);
}

/** Troca por "***" todo valor de segredo no texto. */
function tirarSegredos(t: string, formas: readonly string[]): string {
  if (!t || !formas.length) return t;
  let s = t;
  for (const f of formas) if (s.includes(f)) s = s.split(f).join("***");
  return s;
}

/** Valor qualquer (captura) sem segredo: textos trocados em qualquer nível. */
function semSegredoEm(v: unknown, formas: readonly string[]): unknown {
  if (ehTexto(v)) return tirarSegredos(v, formas);
  if (Array.isArray(v)) return v.map((x) => semSegredoEm(x, formas));
  if (ehObj(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, semSegredoEm(x, formas)]));
  return v;
}

/** Item do trace sem segredo em url, resposta, erro, corpo e captura. */
function itemSemSegredo(t: TracePasso, formas: readonly string[]): TracePasso {
  if (!formas.length) return t;
  const out: TracePasso = { ...t };
  if (ehTexto(out.url)) out.url = tirarSegredos(out.url, formas);
  if (ehTexto(out.resposta)) out.resposta = tirarSegredos(out.resposta, formas);
  if (ehTexto(out.erro)) out.erro = tirarSegredos(out.erro, formas);
  if (ehTexto(out.corpo)) out.corpo = tirarSegredos(out.corpo, formas);
  if (out.captura) out.captura = semSegredoEm(out.captura, formas) as Record<string, unknown>;
  return out;
}

/** Trecho da resposta para o trace: sem segredo (antes de cortar, para não sobrar metade de um) e cortado. */
function trechoSemSegredo(corpo: string, formas: readonly string[]): string {
  const folga = formas.length ? formas[0].length : 0;
  return tirarSegredos(corpo.slice(0, TRECHO_RESPOSTA + folga), formas).slice(0, TRECHO_RESPOSTA);
}

// ---------------------------------------------------------------------------
// Autenticação
// ---------------------------------------------------------------------------

export function descreverAuth(auth: Auth): string {
  const header = (a: ExtrasOAuth) => (a.credenciais_em === "header" ? ", credenciais no header Basic" : "");
  switch (auth.tipo) {
    case "nenhuma": return "sem autenticação";
    case "api_key": return `chave no ${auth.em === "query" ? "parâmetro" : "header"} "${auth.nome}" (segredo "${auth.segredo}")`;
    case "bearer": return `Bearer (segredo "${auth.segredo}")`;
    case "basic": return `Basic (segredo "${auth.segredo}")`;
    case "oauth2_client_credentials": return `OAuth2 client credentials em ${auth.token_url}${header(auth)} (segredo "${auth.segredo}")`;
    case "oauth2_refresh": return `OAuth2 com refresh token em ${auth.token_url}${header(auth)} (segredo "${auth.segredo}")`;
    case "conexao": return `credenciais da conexão ${auth.connection_id}`;
    case "corpo": return `chave no corpo, nos campos ${Object.keys(auth.campos ?? {}).map((k) => `"${k}"`).join(", ")} (segredo "${auth.segredo}")`;
  }
}

type ResultadoAuth =
  | { ok: true; auth: AuthResolvida; aviso?: AvisoReceita }
  | { ok: false; erro: string; definitivo: boolean; motivo: Motivo; segredos: string[] };

type OAuth = Extract<Auth, { tipo: "oauth2_client_credentials" | "oauth2_refresh" }>;
type FalhaToken = { ok: false; erro: string; definitivo: boolean; motivo: Motivo; status: number | null };

/** Campos do pedido do token: as credenciais vão no corpo, ou no header Basic (`credenciais_em: "header"`). */
function camposDoToken(auth: OAuth, cred: { client_id: string; client_secret: string }, grant: string, extra: Record<string, string>): Record<string, string> {
  return auth.credenciais_em === "header"
    ? { grant_type: grant, ...extra }
    : { grant_type: grant, client_id: cred.client_id, client_secret: cred.client_secret, ...extra };
}

async function pedirToken(
  auth: OAuth, campos: Record<string, string>, cred: { client_id: string; client_secret: string }, deps: Dependencias, timeoutMs: number,
): Promise<{ ok: true; dados: Obj } | FalhaToken> {
  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json", "User-Agent": "FlowCRM-Receitas/1.0", ...(auth.headers_token ?? {}),
  };
  if (auth.credenciais_em === "header") {
    try { headers.Authorization = `Basic ${btoa(`${cred.client_id}:${cred.client_secret}`)}`; } catch {
      return { ok: false, erro: "client_id ou client_secret com caractere que não cabe no header Basic.", definitivo: true, motivo: "receita_invalida", status: null };
    }
  }
  // O token_url vem da receita: as mesmas regras de endereço dos passos.
  let destino: URL;
  try { destino = new URL(auth.token_url); } catch { return { ok: false, erro: "token_url inválido.", definitivo: true, motivo: "receita_invalida", status: null }; }
  if (!dentroDaLiberada(auth.token_url, deps.urlLiberada)) {
    const conferido = conferirEndereco(auth.token_url);
    if (conferido.ok === false) return { ok: false, erro: `token_url: ${conferido.erro}`, definitivo: true, motivo: "outro", status: null };
  }
  // Teto de pedidos de token por host (E-1): o IP de saída é o mesmo para todas as orgs.
  // Só na renovação (oauth2_refresh), que guarda o token por horas e pede pouco. O
  // client_credentials não guarda token e pede um a cada chamada: com um teto
  // dividido por todas as orgs, ele recusaria entregas sem nem chamar o sistema.
  if (auth.tipo === "oauth2_refresh") {
    if (deps.reservarPedidoDeToken) {
      let liberado = true;
      try { liberado = (await deps.reservarPedidoDeToken(destino.hostname)) !== false; } catch (err) {
        registrar(`reservarPedidoDeToken falhou (segue sem teto): ${mensagem(err).slice(0, 200)}`);
      }
      if (!liberado) {
        return { ok: false, erro: `Muitos pedidos de autorização a ${destino.hostname} no último minuto; tenta de novo daqui a pouco.`, definitivo: false, motivo: "pediu_espera", status: null };
      }
    } else if (!avisouSemTeto) {
      avisouSemTeto = true;
      registrar("sem reservarPedidoDeToken: os pedidos de token não têm teto neste contexto.");
    }
  }
  const { signal, limpar } = comTimeout(timeoutMs);
  try {
    const resp = await buscar(auth.token_url, { method: "POST", headers, body: new URLSearchParams(campos).toString(), signal }, deps, { soMesmaOrigem: true, corpoComSegredo: true });
    const { texto: corpo } = await lerComTeto(resp);
    if (!resp.ok) {
      const s = resp.status;
      const motivo: Motivo = s === 400 || s === 401 ? "chave_recusada" : motivoDe(s, null);
      return { ok: false, erro: `Servidor de token respondeu HTTP ${s}: ${corpo.slice(0, 200)}`, definitivo: s >= 400 && s < 500 && s !== 429, motivo, status: s };
    }
    let dados: unknown;
    try { dados = JSON.parse(corpo); } catch { return { ok: false, erro: "Servidor de token não devolveu JSON.", definitivo: true, motivo: "outro", status: resp.status }; }
    if (!ehObj(dados) || !ehTexto(dados.access_token)) return { ok: false, erro: "Resposta do token sem access_token.", definitivo: true, motivo: "outro", status: resp.status };
    return { ok: true, dados };
  } catch (err) {
    if (err instanceof ErroEndereco) return { ok: false, erro: `Pedido de token: ${err.message}`, definitivo: true, motivo: "outro", status: null };
    const erro = `Falha ao pedir token: ${mensagem(err)}`;
    return { ok: false, erro, definitivo: false, motivo: motivoDe(null, /abort|timeout/i.test(erro) ? "tempo esgotado" : erro), status: null };
  } finally {
    limpar();
  }
}

let avisouSemTeto = false;

/** Registro no log da function (o executor não tem outro canal). */
function registrar(texto: string) {
  try { console.warn(`[receita] ${texto}`); } catch { /* sem console */ }
}

/** SHA-256 em hex minúsculo (a marca de recusa guarda o resumo do refresh_token, nunca o token). */
async function sha256(t: string): Promise<string> {
  const resumo = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t));
  return Array.from(new Uint8Array(resumo), (b) => b.toString(16).padStart(2, "0")).join("");
}

const valoresTexto = (o: Obj | null): string[] => (o ? Object.values(o).filter(ehTexto) : []);

/** Token guardado ainda vale por mais de `margemMs`? */
function tokenValido(cred: Obj, agoraMs: number, margemMs: number): cred is Obj & { access_token: string } {
  const expira = ehTexto(cred.expira_em) ? Date.parse(cred.expira_em) : Number.NaN;
  return ehTexto(cred.access_token) && !!cred.access_token && Number.isFinite(expira) && expira - agoraMs > margemMs;
}

type CredRefresh = Obj & { refresh_token: string };
/**
 * O segredo serve para renovar? Precisa do refresh_token e, quando o projeto
 * não tem as credenciais do aplicativo (`app` null), do client_id e do
 * client_secret no próprio cofre.
 */
const ehCredRefresh = (c: Obj | null, app: CredenciaisDoApp | null): c is CredRefresh =>
  !!c && ehTexto(c.refresh_token) && (app !== null || (ehTexto(c.client_id) && ehTexto(c.client_secret)));

/** As credenciais do aplicativo na renovação: as do projeto (OAUTH-3) ou, sem elas, as do cofre. */
const credDoApp = (c: CredRefresh, app: CredenciaisDoApp | null): CredenciaisDoApp =>
  app ?? { client_id: c.client_id as string, client_secret: c.client_secret as string };

/** O segredo sem o client_id e o client_secret: o que fica no cofre quando o projeto tem as credenciais (OAUTH-3). */
const semCredenciaisDoApp = (c: Obj): Obj => {
  const { client_id: _i, client_secret: _s, ...resto } = c;
  return resto;
};

/**
 * Credenciais do projeto para o `token_url` (OAUTH-3). null sem a
 * dependência, quando ela não tem credencial para esse endereço, quando
 * devolve algo fora da forma ou quando lança.
 */
function credenciaisDoProjetoPara(tokenUrl: string, deps: Dependencias): CredenciaisDoApp | null {
  if (!deps.credenciaisDoProjeto) return null;
  try {
    const c = deps.credenciaisDoProjeto(tokenUrl);
    if (!c || !ehTexto(c.client_id) || !c.client_id || !ehTexto(c.client_secret) || !c.client_secret) return null;
    return { client_id: c.client_id, client_secret: c.client_secret };
  } catch (err) {
    registrar(`credenciaisDoProjeto falhou (segue com as do cofre): ${mensagem(err).slice(0, 200)}`);
    return null;
  }
}

/** Marca de suspeita (E-2): a 1ª recusa de um refresh_token, com o resumo dele e a hora. */
interface Suspeita { rt: string; em: string }
const suspeitaDe = (c: Obj, hash: string): Suspeita | null => {
  const s = c.renovacao_suspeita;
  return ehObj(s) && s.rt === hash && ehTexto(s.em) && Number.isFinite(Date.parse(s.em)) ? { rt: hash, em: s.em } : null;
};
/**
 * Espelho das marcas no isolate (E-1, "limitador por isolate"): vale mesmo
 * quando o cofre não grava (sem `gravarSegredo`, ou gravação que falhou).
 * Chave: sha256 do refresh_token (nunca o token). `em`: ms da 1ª recusa.
 */
const recusasNoIsolate = new Map<string, { em: number; recusada: boolean }>();
const MAX_RECUSAS_NO_ISOLATE = 1000;
function lembrarRecusa(hash: string, em: number, recusada: boolean) {
  if (!recusasNoIsolate.has(hash) && recusasNoIsolate.size >= MAX_RECUSAS_NO_ISOLATE) recusasNoIsolate.delete(recusasNoIsolate.keys().next().value as string);
  const antes = recusasNoIsolate.get(hash);
  recusasNoIsolate.set(hash, { em: antes?.em ?? em, recusada: recusada || !!antes?.recusada });
}
/** Esquece as recusas guardadas no isolate (os testes chamam entre um caso e outro). */
export function esquecerRecusasDoIsolate() {
  recusasNoIsolate.clear();
}

/** O segredo sem as marcas de recusa (o que fica gravado depois de uma renovação que deu certo). */
const semMarcas = (c: Obj): Obj => {
  const { renovacao_recusada: _r, renovacao_suspeita: _s, ...resto } = c;
  return resto;
};

/**
 * Grava o segredo, tentando duas vezes (E-3). `false`: as duas falharam (o
 * resultado leva `aviso: "renovacao_nao_gravada"`). Sem `gravarSegredo`, nada a fazer.
 */
async function gravarComRetentativa(deps: Dependencias, servico: string, valor: Obj): Promise<boolean> {
  if (!deps.gravarSegredo) return true;
  for (let tentativa = 1; tentativa <= 2; tentativa++) {
    try { await deps.gravarSegredo(servico, JSON.stringify(valor)); return true; } catch (err) {
      registrar(`não deu para gravar o segredo "${servico}" (tentativa ${tentativa}): ${mensagem(err).slice(0, 200)}`);
    }
  }
  return false;
}

/**
 * OAuth com refresh token e token guardado (RECEITAS.md, "Autenticação").
 *
 * - Token guardado com mais de 5 min de validade: usa sem pedir token (o
 *   Bling bloqueia o IP com 20 pedidos de token em 60 s). `tokenRecusado`
 *   (E-4): o token que o sistema acabou de recusar com 401 não serve, renova.
 * - Marca de recusa (E-1): `renovacao_recusada = sha256(refresh_token)` no
 *   segredo. Com o mesmo refresh_token, `chave_recusada` sem chamar o sistema.
 *   Só o "Entrar com o {sistema}" de novo (um segredo novo) tira a marca.
 * - Renovação recusada (400/401, E-2): relê o cofre na hora e, se o
 *   refresh_token ainda for o mesmo, espera ~1,5 s e relê até mais 2 vezes
 *   (outra entrega pode ter renovado e ainda não gravado); usa o token novo,
 *   ou renova uma vez com o refresh_token relido. Se ainda for o mesmo: a 1ª
 *   recusa grava `renovacao_suspeita = { rt: sha256, em }` e devolve `outro`,
 *   não definitivo; enquanto a suspeita tem menos de 60 s, nem pede token; uma
 *   2ª recusa com o mesmo refresh_token, mais de 60 s depois, grava a marca do
 *   E-1. Sem `gravarSegredo` não há onde marcar: a recusa é `chave_recusada`.
 * - Renovou: regrava `{ ...cred sem marcas, refresh_token: novo ?? antigo,
 *   access_token, expira_em: agora + expires_in − 60 s }`, tentando duas vezes;
 *   se não gravou, `aviso: "renovacao_nao_gravada"` (E-3).
 * - Credenciais do aplicativo (OAUTH-3): com `deps.credenciaisDoProjeto`
 *   devolvendo credencial para este `token_url` (um sistema do catálogo) e o
 *   cofre sem client_id (ou com o mesmo client_id do projeto), o cofre só
 *   precisa do refresh_token; o client_id e o client_secret do projeto valem
 *   no lugar dos do cofre, e toda regravação tira os dois do cofre. Com outro
 *   client_id no cofre, ou sem credencial do projeto, o cofre precisa de
 *   client_id, client_secret e refresh_token, e nada sai dele.
 * - Cofre no formato antigo (só os tokens, sem o client_id e o client_secret)
 *   e sem credencial do projeto: `chave_recusada`, definitivo, sem chamar o
 *   sistema. É a conexão feita com o aplicativo do projeto, antes da conexão
 *   universal: o remédio é entrar de novo, não mexer na receita.
 */
async function authRefresh(
  auth: Extract<Auth, { tipo: "oauth2_refresh" }>, deps: Dependencias, timeoutMs: number, bearer: (t: string) => Record<string, string>, tokenRecusado?: string,
): Promise<ResultadoAuth> {
  const ler = async () => { const v = await lerCofre(deps, auth.segredo); return v ? lerJson(v) ?? {} : null; };
  const lido = await ler();
  if (lido === null) return { ok: false, erro: `Segredo "${auth.segredo}" não cadastrado no Vault.`, definitivo: true, motivo: "chave_recusada", segredos: [] };
  // OAUTH-3 (dependência opcional, hoje desligada em todas as functions): com
  // ela, o client_id e o client_secret vêm do projeto (só para o token_url do
  // catálogo) e nunca voltam para o cofre. Sem ela, valem os do cofre, que o
  // `finalizar` grava com os tokens. Com ela, valem quando o cofre não tem client_id próprio (o "Entrar com o sistema")
  // ou tem o mesmo client_id do projeto (conexão gravada antes da correção).
  // Com outro client_id, a receita é da própria empresa, com o aplicativo
  // dela: valem as credenciais do cofre, e nada sai dele. A escolha é feita
  // de novo a cada leitura do cofre (a releitura pode trazer outro client_id).
  const doProjeto = credenciaisDoProjetoPara(auth.token_url, deps);
  const appPara = (c: Obj): CredenciaisDoApp | null => {
    if (!doProjeto) return null;
    const id = c.client_id;
    const doCofre = ehTexto(id) ? id.trim() : "";
    return !doCofre || doCofre === doProjeto.client_id ? doProjeto : null;
  };
  const noCofre = (c: Obj): Obj => (appPara(c) ? semCredenciaisDoApp(c) : c);
  const valido = (c: Obj | null): c is CredRefresh => !!c && ehCredRefresh(c, appPara(c));
  const segredosDoProjeto = doProjeto ? [doProjeto.client_id, doProjeto.client_secret] : [];
  if (!valido(lido)) {
    // Formato antigo (só os tokens, sem o client_id e o client_secret do
    // aplicativo): a conexão foi feita quando o aplicativo era do projeto. Não
    // é receita errada; o remédio é entrar de novo com o aplicativo próprio da
    // empresa, então a recusa é a mesma da autorização recusada.
    if (!appPara(lido) && (ehTexto(lido.refresh_token) || ehTexto(lido.access_token)) && !(ehTexto(lido.client_id) && ehTexto(lido.client_secret))) {
      return {
        ok: false, definitivo: true, motivo: "chave_recusada", segredos: [...valoresTexto(lido), ...segredosDoProjeto],
        erro: `A autorização guardada em "${auth.segredo}" não tem o Client ID e o Client Secret do aplicativo. Entre com o sistema de novo.`,
      };
    }
    const falta = appPara(lido) ? "refresh_token" : "client_id, client_secret e refresh_token";
    return { ok: false, erro: `Segredo "${auth.segredo}" precisa ser JSON com ${falta}.`, definitivo: true, motivo: "receita_invalida", segredos: [...valoresTexto(lido), ...segredosDoProjeto] };
  }
  let cred: CredRefresh = lido;
  const segredos = [...valoresTexto(cred), ...segredosDoProjeto];
  const agoraMs = (deps.agora?.() ?? new Date()).getTime();
  const pronto = (token: string, guardado: boolean): ResultadoAuth =>
    ({ ok: true, auth: { headers: bearer(token), query: {}, corpo: {}, segredos, ...(guardado ? { guardado: token } : {}) } });
  const serve = (c: Obj, margem: number): c is Obj & { access_token: string } => tokenValido(c, agoraMs, margem) && c.access_token !== tokenRecusado;
  const recusada = (erro = `O sistema recusou a autorização guardada em "${auth.segredo}". Entre com o sistema de novo.`): ResultadoAuth => ({
    ok: false, erro, definitivo: true, motivo: "chave_recusada", segredos,
  });
  const espera = (erro: string): ResultadoAuth => ({ ok: false, erro, definitivo: false, motivo: "outro", segredos });

  if (serve(cred, MARGEM_TOKEN_MS)) return pronto(cred.access_token, true);

  let hash = await sha256(cred.refresh_token);
  const memoria = recusasNoIsolate.get(hash);
  if (cred.renovacao_recusada === hash || memoria?.recusada) return recusada();
  const suspeitaInicial = suspeitaDe(cred, hash);
  const desde = suspeitaInicial ? Date.parse(suspeitaInicial.em) : memoria?.em;
  if (desde !== undefined && agoraMs - desde < PRAZO_SUSPEITA_MS) {
    return espera("A renovação da autorização foi recusada há menos de 1 minuto; tenta de novo depois.");
  }

  const renovar = (c: CredRefresh) => {
    const cli = credDoApp(c, appPara(c));
    return pedirToken(auth, camposDoToken(auth, cli, "refresh_token", { refresh_token: c.refresh_token }), cli, deps, timeoutMs);
  };
  let token = await renovar(cred);
  if (token.ok === false && (token.status === 400 || token.status === 401)) {
    const esperar = deps.esperar ?? esperaPadrao;
    for (let i = 0; i <= RELEITURAS_EXTRAS; i++) {
      if (i > 0) await esperar(ESPERA_RELEITURA_MS);
      const relido = await ler();
      if (!valido(relido)) break;
      segredos.push(...valoresTexto(relido));
      if (serve(relido, 0)) return pronto(relido.access_token, true);
      if (relido.refresh_token === cred.refresh_token) continue;
      // Outra entrega renovou e trocou o refresh_token: renova uma vez com ele.
      cred = relido;
      hash = await sha256(cred.refresh_token);
      if (cred.renovacao_recusada === hash || recusasNoIsolate.get(hash)?.recusada) return recusada();
      token = await renovar(cred);
      break;
    }
  }
  if (token.ok === false) {
    if (token.status !== 400 && token.status !== 401) return { ok: false, erro: token.erro, definitivo: token.definitivo, motivo: token.motivo, segredos };
    // Recusada com o refresh_token que ainda está no cofre.
    const agoraAgora = (deps.agora?.() ?? new Date()).getTime();
    if (!deps.gravarSegredo) {
      lembrarRecusa(hash, agoraAgora, true);
      return { ok: false, erro: token.erro, definitivo: true, motivo: "chave_recusada", segredos };
    }
    const atual = await ler();
    if (!valido(atual) || atual.refresh_token !== cred.refresh_token) return espera("A autorização mudou durante a renovação; tenta de novo.");
    const suspeita = suspeitaDe(atual, hash);
    const desdeSuspeita = suspeita ? Date.parse(suspeita.em) : recusasNoIsolate.get(hash)?.em;
    if (desdeSuspeita !== undefined && agoraAgora - desdeSuspeita >= PRAZO_SUSPEITA_MS) {
      // 2ª recusa, mais de 60 s depois da 1ª: a marca do E-1.
      lembrarRecusa(hash, agoraAgora, true);
      const { renovacao_suspeita: _s, ...resto } = noCofre(atual);
      if (!(await gravarComRetentativa(deps, auth.segredo, { ...resto, renovacao_recusada: hash }))) registrar(`marca de recusa de "${auth.segredo}" não gravada.`);
      return recusada(token.erro);
    }
    lembrarRecusa(hash, agoraAgora, false);
    if (!suspeita) {
      const marcado = { ...noCofre(atual), renovacao_suspeita: { rt: hash, em: new Date(agoraAgora).toISOString() } };
      if (!(await gravarComRetentativa(deps, auth.segredo, marcado))) registrar(`marca de suspeita de "${auth.segredo}" não gravada.`);
    }
    return espera(`${token.erro} (1ª recusa; tenta de novo em 1 minuto antes de pedir uma autorização nova)`);
  }

  const access = token.dados.access_token as string;
  const novo = ehTexto(token.dados.refresh_token) && token.dados.refresh_token ? token.dados.refresh_token : null;
  segredos.push(access, ...(novo ? [novo] : []));
  recusasNoIsolate.delete(hash);
  const expiraEm = Number(token.dados.expires_in);
  const tinhaMarcas = "renovacao_recusada" in cred || "renovacao_suspeita" in cred;
  let gravar: Obj | null = null;
  // OAUTH-3: o client_id e o client_secret de um segredo antigo saem do cofre
  // na primeira regravação, quando o projeto tem as credenciais.
  const tinhaCredDoApp = !!appPara(cred) && ("client_id" in cred || "client_secret" in cred);
  if (Number.isFinite(expiraEm) && expiraEm > 0) {
    gravar = { ...noCofre(semMarcas(cred)), refresh_token: novo ?? cred.refresh_token, access_token: access, expira_em: new Date(agoraMs + expiraEm * 1000 - 60_000).toISOString() };
  } else if ((novo && novo !== cred.refresh_token) || tinhaMarcas || tinhaCredDoApp) {
    // Sem validade, o token não é guardado; só a rotação do refresh_token (e as marcas saem).
    const { access_token: _a, expira_em: _e, ...resto } = noCofre(semMarcas(cred));
    gravar = { ...resto, refresh_token: novo ?? cred.refresh_token };
  }
  const gravou = gravar ? await gravarComRetentativa(deps, auth.segredo, gravar) : true;
  // Falha ao gravar não derruba esta chamada: o token vale para ela. Mas avisa (E-3).
  return {
    ok: true, auth: { headers: bearer(access), query: {}, corpo: {}, segredos }, ...(gravou ? {} : { aviso: "renovacao_nao_gravada" as const }),
  };
}

/** Erro ao ler o cofre (não é "segredo ausente"): vira motivo "outro", não definitivo. */
class ErroCofre extends Error {}

/** Segredo do cofre sem espaços nas pontas; null quando não existe; lança ErroCofre quando a leitura falha. */
async function lerCofre(deps: Dependencias, servico: string): Promise<string | null> {
  let valor: unknown;
  try { valor = await deps.lerSegredo(servico); } catch { throw new ErroCofre(`Não deu para ler o segredo "${servico}" do cofre agora.`); }
  return ehTexto(valor) && valor.trim() ? valor.trim() : null;
}

/**
 * Autenticação da receita. Segredo ausente é `chave_recusada` (definitivo);
 * erro ao ler o cofre ou ao montar as credenciais da conexão é `outro` e não
 * definitivo (um soluço do banco não pede ao dono uma chave nova).
 */
async function resolverAuth(receita: Receita, deps: Dependencias, timeoutMs: number, tokenRecusado?: string): Promise<ResultadoAuth> {
  try {
    return await resolverAuthSemProtecao(receita, deps, timeoutMs, tokenRecusado);
  } catch (err) {
    const erro = err instanceof ErroCofre ? err.message : `Não deu para preparar a autenticação: ${mensagem(err).slice(0, 200)}`;
    return { ok: false, erro, definitivo: false, motivo: "outro", segredos: [] };
  }
}

async function resolverAuthSemProtecao(receita: Receita, deps: Dependencias, timeoutMs: number, tokenRecusado?: string): Promise<ResultadoAuth> {
  const auth = receita.auth;
  const pronto = (headers: Record<string, string>, segredos: string[], query: Record<string, string> = {}, corpo: Record<string, string> = {}): ResultadoAuth =>
    ({ ok: true, auth: { headers, query, corpo, segredos } });
  const semSegredo = (servico: string): ResultadoAuth =>
    ({ ok: false, erro: `Segredo "${servico}" não cadastrado no Vault.`, definitivo: true, motivo: "chave_recusada", segredos: [] });
  const segredoOuErro = (servico: string) => lerCofre(deps, servico);
  const headersApi = (a: ExtrasOAuth) => ({ ...(a.headers_api ?? {}) });

  switch (auth.tipo) {
    case "nenhuma":
      return pronto({}, []);
    case "api_key": {
      const v = await segredoOuErro(auth.segredo);
      if (!v) return semSegredo(auth.segredo);
      const valor = `${auth.prefixo ?? ""}${v}`;
      return auth.em === "query" ? pronto({}, [v], { [auth.nome]: valor }) : pronto({ [auth.nome]: valor }, [v]);
    }
    case "bearer": {
      const v = await segredoOuErro(auth.segredo);
      if (!v) return semSegredo(auth.segredo);
      return pronto({ Authorization: `Bearer ${v}` }, [v]);
    }
    case "basic": {
      const v = await segredoOuErro(auth.segredo);
      if (!v) return semSegredo(auth.segredo);
      const b = btoa(v);
      return pronto({ Authorization: `Basic ${b}` }, [v, b, ...v.split(":")]);
    }
    case "oauth2_client_credentials": {
      const v = await segredoOuErro(auth.segredo);
      if (!v) return semSegredo(auth.segredo);
      const cred = lerJson(v);
      if (!cred || !ehTexto(cred.client_id) || !ehTexto(cred.client_secret)) {
        return { ok: false, erro: `Segredo "${auth.segredo}" precisa ser JSON com client_id e client_secret.`, definitivo: true, motivo: "receita_invalida", segredos: valoresTexto(cred) };
      }
      const segredos = valoresTexto(cred);
      const c = { client_id: cred.client_id, client_secret: cred.client_secret };
      const token = await pedirToken(auth, camposDoToken(auth, c, "client_credentials", auth.scope ? { scope: auth.scope } : {}), c, deps, timeoutMs);
      if (token.ok === false) return { ok: false, erro: token.erro, definitivo: token.definitivo, motivo: token.motivo, segredos };
      const access = token.dados.access_token as string;
      return pronto({ Authorization: `Bearer ${access}`, ...headersApi(auth) }, [...segredos, access]);
    }
    case "oauth2_refresh":
      return await authRefresh(auth, deps, timeoutMs, (t) => ({ Authorization: `Bearer ${t}`, ...headersApi(auth) }), tokenRecusado);
    case "conexao": {
      const falha = (erro: string): ResultadoAuth => ({ ok: false, erro, definitivo: true, motivo: "chave_recusada", segredos: [] });
      if (!deps.credenciaisConexao) return { ...falha("Autenticação por conexão não está disponível neste contexto."), motivo: "receita_invalida" } as ResultadoAuth;
      const cred = await deps.credenciaisConexao(auth.connection_id);
      if (!cred) return falha("Conexão não encontrada ou sem credenciais. Conecte de novo.");
      const segredos = [...Object.values(cred.headers ?? {}), ...Object.values(cred.query ?? {})].flatMap((x) => [x, x.replace(/^(Bearer|Basic|Token)\s+/i, "")]);
      return pronto(cred.headers ?? {}, segredos, cred.query ?? {});
    }
    case "corpo": {
      const v = await segredoOuErro(auth.segredo);
      if (!v) return semSegredo(auth.segredo);
      const cred = lerJson(v);
      const campos = Object.entries(auth.campos ?? {});
      const nomes = campos.map(([, chave]) => chave).join(", ");
      if (!cred) return { ok: false, erro: `Segredo "${auth.segredo}" precisa ser JSON com ${nomes}.`, definitivo: true, motivo: "receita_invalida", segredos: [v] };
      const corpo: Record<string, string> = {};
      for (const [campo, chave] of campos) {
        const x = cred[chave];
        const t = typeof x === "number" && Number.isFinite(x) ? String(x) : ehTexto(x) ? x.trim() : "";
        if (!t) return { ok: false, erro: `Segredo "${auth.segredo}" sem o campo "${chave}".`, definitivo: true, motivo: "receita_invalida", segredos: valoresTexto(cred) };
        corpo[campo] = t;
      }
      return pronto({}, Object.values(corpo), {}, corpo);
    }
  }
}

/**
 * Autenticação reaproveitada entre as páginas de uma mesma leitura ou
 * conferência (o mesmo objeto `deps`), por até 4 minutos (menos que a margem
 * de 5 min do token guardado, então o token reaproveitado nunca vence no
 * meio): dez páginas não pedem dez tokens, mesmo sem `gravarSegredo`. Só o
 * sucesso fica guardado.
 */
const authPorDeps = new WeakMap<object, Map<string, { em: number; auth: ResultadoAuth }>>();
const VALIDADE_AUTH_DEPS_MS = 4 * 60_000;

async function authDaLeitura(receita: Receita, deps: Dependencias, timeoutMs: number, tokenRecusado?: string): Promise<ResultadoAuth> {
  let mapa = authPorDeps.get(deps);
  if (!mapa) { mapa = new Map(); authPorDeps.set(deps, mapa); }
  const chave = JSON.stringify(receita.auth);
  const guardada = mapa.get(chave);
  // `tokenRecusado` (E-4): o sistema recusou o token com 401; resolve de novo, sem o guardado.
  if (!tokenRecusado && guardada && Date.now() - guardada.em < VALIDADE_AUTH_DEPS_MS) return guardada.auth;
  const auth = await resolverAuth(receita, deps, timeoutMs, tokenRecusado);
  // O aviso vale uma vez (na página que renovou), não em cada página que reaproveita.
  if (auth.ok) mapa.set(chave, { em: Date.now(), auth: { ok: true, auth: auth.auth } });
  else mapa.delete(chave);
  return auth;
}

function lerJson(v: string): Obj | null {
  try { const o = JSON.parse(v); return ehObj(o) ? o : null; } catch { return null; }
}

function mensagem(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (ehObj(err) && ehTexto(err.message)) return err.message;
  return String(err);
}

/** Sinal de cancelamento por tempo. AbortController existe no Deno e no Node; AbortSignal.timeout não existe no jsdom. */
function comTimeout(ms: number): { signal: AbortSignal; limpar: () => void } {
  const controlador = new AbortController();
  const timer = setTimeout(() => controlador.abort(new Error("timeout")), ms);
  return { signal: controlador.signal, limpar: () => clearTimeout(timer) };
}

/**
 * Uma chamada (pela `buscar`: DNS, redirecionamento conferido, resposta com
 * teto de 256 KB): status, corpo, headers e o erro de rede, se houve.
 * `erroEndereco`: o endereço ou um redirecionamento foi recusado (nada saiu
 * para lá); vira `motivo: "outro"`.
 */
async function chamar(req: Requisicao, deps: Dependencias): Promise<{
  status: number | null; texto: string; cortado: boolean; headers: Record<string, string>; erroRede: string | null; erroEndereco: string | null; ms: number;
}> {
  const t0 = Date.now();
  let status: number | null = null;
  let corpo = "";
  let cortado = false;
  const headers: Record<string, string> = {};
  let erroRede: string | null = null;
  let erroEndereco: string | null = null;
  const { signal, limpar } = comTimeout(req.timeoutMs);
  try {
    const resp = await buscar(req.url.toString(), { ...req.init, signal }, deps, { headersDeCredencial: req.headersDeCredencial, corpoComSegredo: req.corpoComSegredo });
    status = resp.status;
    resp.headers?.forEach?.((v, k) => { headers[k.toLowerCase()] = v; });
    ({ texto: corpo, cortado } = await lerComTeto(resp));
  } catch (err) {
    const msg = mensagem(err);
    if (err instanceof ErroEndereco) erroEndereco = msg;
    else erroRede = /timed? ?out|abort/i.test(msg) ? `O destino não respondeu em ${req.timeoutMs / 1000} s` : `Falha de rede: ${msg.slice(0, 200)}`;
  } finally {
    limpar();
  }
  return { status, texto: corpo, cortado, headers, erroRede, erroEndereco, ms: Date.now() - t0 };
}

// ---------------------------------------------------------------------------
// Prévia: monta as requisições do evento de teste sem enviar nada
// ---------------------------------------------------------------------------

export function envelopeDeTeste(receita: Receita, orgId: string, id = "teste"): Envelope {
  // Receita só de leituras pode não ter teste: o envelope sai vazio (sem passos, nada é montado).
  const teste = receita.teste ?? { evento: "leitura.teste", data: {} };
  return {
    id, event: teste.evento, org_id: orgId, occurred_at: new Date().toISOString(), source: "flowcrm", data: teste.data,
  };
}

/**
 * Monta um passo sem enviar e sem autenticação (prévia e reconstrução). O
 * `fetch` e o Vault ficam de fora: nada sai daqui. `montou: false` quando a URL
 * ou uma expressão não fecham (o motivo vai em `observacao`).
 */
async function montarSemEnviar(
  receita: Receita, passo: Passo, contexto: Obj, eventoId: string, deps: Pick<Dependencias, "avaliar" | "urlLiberada">,
  lugarDaChave = false,
): Promise<{ montou: boolean; passo: PreviaPasso }> {
  const depsSemRede: Dependencias = {
    avaliar: deps.avaliar, urlLiberada: deps.urlLiberada,
    fetch: () => Promise.reject(new Error("a montagem não envia")), lerSegredo: () => Promise.resolve(null),
  };
  const vazio = (observacao: string): PreviaPasso => ({ id: passo.id, metodo: passo.metodo, url: "", headers: {}, corpo: null, quando: passo.quando ?? null, observacao });
  // Reconstrução com chave em query: o parâmetro aparece no lugar dele, com o
  // valor mascarado, para a URL ser a mesma do trace (a prévia não mostra).
  const authQuery = lugarDaChave && receita.auth.tipo === "api_key" && receita.auth.em === "query" ? { [receita.auth.nome]: "***" } : {};
  // Auth "corpo": a chave aparece no lugar dela, como "***" (a prévia e o trace são iguais).
  const authCorpo = receita.auth.tipo === "corpo" && ehObj(receita.auth.campos)
    ? Object.fromEntries(Object.keys(receita.auth.campos).map((k) => [k, "***"])) : {};
  try {
    const req = await montarRequisicao(receita, passo, contexto, { headers: {}, query: authQuery, corpo: authCorpo, segredos: [] }, `${eventoId}-${passo.id}`, TIMEOUT_PADRAO_MS, depsSemRede);
    if (req.ok === false) return { montou: false, passo: vazio(req.erro) };
    const headers = { ...(req.req.init.headers as Record<string, string>) };
    return { montou: true, passo: { id: passo.id, metodo: passo.metodo, url: req.req.urlTrace, headers, corpo: req.req.corpoTrace, quando: passo.quando ?? null } };
  } catch (err) {
    return { montou: false, passo: vazio(`Erro na expressão: ${mensagem(err)}`) };
  }
}

export async function preverEntrega(receita: Receita, evento: Envelope, deps: Pick<Dependencias, "avaliar" | "urlLiberada" | "agora">): Promise<Previa | { ok: false; erro: string }> {
  const passos = receita.eventos[evento.event];
  if (!passos) return { ok: false, erro: `A receita não tem passos para o evento "${evento.event}".` };
  const agora = (deps.agora?.() ?? new Date()).toISOString();
  const contexto: Obj = { evento, ctx: {}, agora };
  const saida: PreviaPasso[] = [];
  for (const passo of passos) {
    const { montou, passo: previa } = await montarSemEnviar(receita, passo, contexto, evento.id, deps);
    if (montou && (passo.captura || passo.quando)) {
      previa.observacao = "Valores que dependem de capturas de passos anteriores aparecem vazios na prévia.";
    }
    saida.push(previa);
  }
  return { ok: true, evento: evento.event, autenticacao: descreverAuth(receita.auth), passos: saida };
}

// ---------------------------------------------------------------------------
// Reconstrução: "Ver o que foi enviado" numa entrega que já saiu
// ---------------------------------------------------------------------------

/**
 * Remonta as requisições de uma tentativa a partir da receita (a versão usada,
 * quando o dispatcher a guardou), do envelope e do trace: as capturas e o
 * `agora` de cada item. Não envia nada, não lê o Vault e não autentica; a
 * autenticação aparece só descrita. O corpo sai como na prévia (cortado em
 * 2000 caracteres e sem máscara: quem vê é o admin da org, que já vê o payload).
 */
export async function reconstruirEntrega(
  receita: Receita, evento: Envelope, trace: TracePasso[],
  deps: Pick<Dependencias, "avaliar" | "urlLiberada"> & { agoraPadrao?: string },
): Promise<Reconstrucao | { ok: false; erro: string }> {
  const passos = receita.eventos[evento.event];
  if (!passos) return { ok: false, erro: `A receita não tem passos para o evento "${evento.event}": nada foi enviado.` };
  const itens = Array.isArray(trace) ? trace.filter((t) => ehObj(t) && ehTexto(t.id)) : [];
  const relogio = deps.agoraPadrao ?? new Date().toISOString();
  const ctx: Obj = {};
  const saida: PassoReconstruido[] = [];

  for (const passo of passos) {
    const item = itens.find((t) => t.id === passo.id);
    const base = { id: passo.id, metodo: passo.metodo, url: "", headers: {}, corpo: null, quando: passo.quando ?? null };
    if (item?.pulado) {
      saida.push({ ...base, situacao: "pulado" });
    } else if (item?.metodo) {
      const contexto: Obj = { evento, ctx: { ...ctx }, agora: item.agora ?? relogio };
      const { passo: montado } = await montarSemEnviar(receita, passo, contexto, evento.id, deps, true);
      saida.push({ ...montado, situacao: "enviado" });
    } else {
      saida.push({ ...base, situacao: "nao_enviado", ...(item?.erro ? { observacao: item.erro } : {}) });
    }
    // As capturas valem para os passos seguintes, na ordem em que aconteceram.
    // Como na execução, captura que voltou vazia sai de ctx (o trace só guarda
    // as que vieram com valor).
    if (item && ehObj(item.captura)) {
      for (const nome of Object.keys(passo.captura ?? {})) if (!(nome in item.captura)) delete ctx[nome];
      Object.assign(ctx, item.captura);
    }
  }
  return { ok: true, evento: evento.event, autenticacao: descreverAuth(receita.auth), passos: saida };
}

/**
 * Formato com que a entrega saiu, para a reconstrução. Versão gravada ou trace
 * (mesmo vazio) só existem em entrega de receita; flowcrm e painel_preditivo
 * nunca gravam trace. Sem nenhum dos dois, vale o formato de hoje do destino,
 * menos quando o destino hoje é receita: aí a entrega saiu num formato antigo
 * que não dá para saber (null). `nadaSaiu`: a última tentativa não chegou a
 * enviar (destino desativado ou apagado), então qualquer formato serve.
 */
export function formatoDaEntrega(
  entrega: { recipe_hash?: unknown; trace?: unknown }, formatoDoDestino: string, nadaSaiu = false,
): string | null {
  const temVersao = typeof entrega.recipe_hash === "string" && entrega.recipe_hash.length > 0;
  if (temVersao || Array.isArray(entrega.trace)) return "receita";
  if (formatoDoDestino === "receita" && !nadaSaiu) return null;
  return formatoDoDestino;
}

// ---------------------------------------------------------------------------
// Versão da receita e máscara do corpo guardado na falha
// ---------------------------------------------------------------------------

/** JSON com as chaves de objeto ordenadas em todos os níveis; arrays na ordem. */
function jsonCanonico(v: unknown): string {
  if (Array.isArray(v)) {
    return `[${v.map((x) => (x === undefined || typeof x === "function" ? "null" : jsonCanonico(x))).join(",")}]`;
  }
  if (ehObj(v)) {
    const chaves = Object.keys(v).filter((k) => v[k] !== undefined && typeof v[k] !== "function").sort();
    return `{${chaves.map((k) => `${JSON.stringify(k)}:${jsonCanonico(v[k])}`).join(",")}}`;
  }
  return JSON.stringify(v) ?? "null";
}

/**
 * Versão da receita: SHA-256 (64 hex minúsculas) do JSON canônico. A mesma
 * receita com as chaves em outra ordem (o jsonb do Postgres reordena) dá o
 * mesmo hash. crypto.subtle existe no Deno e no Node 22.
 */
export async function hashDaReceita(receita: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(jsonCanonico(receita));
  const resumo = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(resumo), (b) => b.toString(16).padStart(2, "0")).join("");
}

export const LIMITE_CORPO_GUARDADO = 4096;
/**
 * Folga além do limite que ainda passa pela máscara: um e-mail (até 254
 * caracteres) ou um número que atravessa o corte é mascarado inteiro antes de
 * cortar. O que fica depois da folga nunca aparece e não custa nada.
 */
const FOLGA_MASCARA = 256;
/** Corpo JSON até este tamanho é lido e mascarado valor a valor; maior, como texto. */
const MAX_JSON_MASCARA = 256 * 1024;
const AVISO_CORTE = " …(cortado)";

// Uma passada só, sem retrocesso: UUID, data/hora e data BR passam intactos; o
// resto é uma sequência de dígitos com a pontuação de CPF, CNPJ e telefone
// ( . - / ( ) espaço), no máximo 2 sinais seguidos. Nenhuma alternativa pode
// falhar depois de começar a consumir um trecho longo, então o custo é linear.
const RE_TOKEN = new RegExp([
  "[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}",
  "\\d{4}-\\d{2}-\\d{2}(?:[T ]\\d{2}:\\d{2}(?::\\d{2}(?:\\.\\d{1,9})?)?(?:Z|[+-]\\d{2}:?\\d{2})?)?",
  "\\d{2}/\\d{2}/\\d{4}(?: \\d{2}:\\d{2}(?::\\d{2})?)?",
  "(\\+?\\(?\\d(?:[ .()/-]{0,2}\\d)*)",
].join("|"), "g");
/** Pedaço que nunca é parte de documento ou telefone: data, valor, milissegundos desde 1970. */
const RE_BARREIRA = [
  /^\d{4}-\d{2}-\d{2}$/,
  /^[1-3]\d{12}$/, // ms desde 1970, de 2001 a 2096 (telefone com DDI 55 começa com 5)
];
/** 1.250.000.000: valor em reais (a vírgula fica fora do trecho). Seguido de "/" é a raiz de um CNPJ. */
const RE_MILHAR = /^\d{1,3}(?:\.\d{3})+$/;
const RE_DECIMAL = /^\d+\.\d+$/;
const RE_FONE_COM_PONTO = /^\d{4,5}\.\d{4}$/;
const digitosDe = (s: string) => s.replace(/\D/g, "").length;
const ehBarreira = (pedaco: string, antesDeBarra: boolean) =>
  RE_BARREIRA.some((re) => re.test(pedaco)) || (!antesDeBarra && RE_MILHAR.test(pedaco))
  || (RE_DECIMAL.test(pedaco) && !RE_FONE_COM_PONTO.test(pedaco));

/** Troca por "•" os dígitos do grupo, menos os 2 últimos; a pontuação fica. */
function mascararGrupo(grupo: string): string {
  let restantes = digitosDe(grupo);
  return grupo.replace(/\d/g, (d) => (restantes-- > 2 ? "•" : d));
}

/**
 * Um trecho de dígitos e pontuação. CPF (11), CNPJ (14) e telefone com DDD (10
 * a 13) cabem num grupo de 10 a 14 dígitos; o trecho é dividido em pedaços por
 * espaço e barra, e pedaços vizinhos se juntam até formar um grupo assim
 * ("(11) 99999-8888", "12.345.678/0001-95"). Vários números colados por espaço
 * ou barra viram vários grupos. Pedaço de data, valor ou milissegundos separa
 * grupos e fica como está; pedaço com mais de 14 dígitos também (não é documento).
 */
function mascararTrecho(trecho: string): string {
  const pedacos = Array.from(trecho.matchAll(/[^ /]+/g), (m) => ({ inicio: m.index ?? 0, texto: m[0], d: digitosDe(m[0]) }));
  const trocas: Array<{ de: number; ate: number }> = [];
  let grupo: typeof pedacos = [];
  let soma = 0;
  for (const p of pedacos) {
    if (p.d > 14 || ehBarreira(p.texto, trecho[p.inicio + p.texto.length] === "/")) { grupo = []; soma = 0; continue; }
    grupo.push(p);
    soma += p.d;
    while (soma > 14) soma -= grupo.shift()!.d;
    if (soma >= 10) {
      const ultimo = grupo[grupo.length - 1];
      trocas.push({ de: grupo[0].inicio, ate: ultimo.inicio + ultimo.texto.length });
      grupo = [];
      soma = 0;
    }
  }
  if (!trocas.length) return trecho;
  let saida = "";
  let pos = 0;
  for (const { de, ate } of trocas) {
    saida += trecho.slice(pos, de) + mascararGrupo(trecho.slice(de, ate));
    pos = ate;
  }
  return saida + trecho.slice(pos);
}

const ehLetraDeEmail = (c: string) => /[\p{L}\p{N}._%+-]/u.test(c);
const ehLetraDeDominio = (c: string) => /[\p{L}\p{N}.-]/u.test(c);

/**
 * E-mail vira 1ª letra + "***" + "@dominio". Sem regex de retrocesso: acha cada
 * "@" (ou "%40", o "@" de um link) e anda para trás na parte local e para a
 * frente no domínio. Cada caractere é visitado poucas vezes, então é linear.
 */
function mascararEmails(t: string): string {
  const arroba = /@|%40/gi;
  let saida = "";
  let pos = 0;
  let fimAnterior = 0;
  for (let m = arroba.exec(t); m; m = arroba.exec(t)) {
    const i = m.index;
    // A parte local não passa do "@" anterior nem de 254 caracteres: assim
    // nenhum trecho é percorrido duas vezes ("x%40x%40..." não fica quadrático).
    const piso = Math.max(pos, fimAnterior, i - 254);
    fimAnterior = i + m[0].length;
    let ini = i;
    while (ini > piso && ehLetraDeEmail(t[ini - 1])) ini--;
    let fim = i + m[0].length;
    while (fim < t.length && ehLetraDeDominio(t[fim])) fim++;
    let dominio = t.slice(i + m[0].length, fim);
    dominio = dominio.replace(/[.-]+$/, "");
    const valido = ini < i && /^[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+$/u.test(dominio);
    if (!valido) continue;
    const primeira = String.fromCodePoint(t.codePointAt(ini)!);
    saida += `${t.slice(pos, ini)}${primeira}***${m[0]}${dominio}`;
    pos = i + m[0].length + dominio.length;
    arroba.lastIndex = pos;
  }
  return saida + t.slice(pos);
}

/** Texto sem estrutura: e-mails, depois documentos e telefones. */
function mascararTexto(t: string): string {
  return mascararEmails(t).replace(RE_TOKEN, (token, numero?: string) => (numero ? mascararTrecho(numero) : token));
}

/** Corta em `n` unidades sem deixar a metade de um emoji (surrogate sozinho quebra o jsonb). */
function cortarSemPartir(s: string, n: number): string {
  if (s.length <= n) return s;
  const c = s.charCodeAt(n - 1);
  return s.slice(0, c >= 0xd800 && c <= 0xdbff ? n - 1 : n);
}

/**
 * Corpo JSON: mascara cada texto (e cada número) do JSON lido e devolve JSON,
 * assim "\n" e "\t" dentro de um texto são quebra de linha de verdade e não
 * grudam no número. Só a janela que pode aparecer passa pela máscara: `gasto`
 * soma o mínimo que cada pedaço já ocupa no JSON final, e o que vem depois de
 * `janela` fica de fora (texto vira "", e é cortado de qualquer jeito). null
 * quando não é JSON de objeto ou lista.
 */
function mascararJson(t: string, janela: number): { texto: string; cortou: boolean } | null {
  if (t.length > MAX_JSON_MASCARA || !/^\s*[[{]/.test(t)) return null;
  let lido: unknown;
  try { lido = JSON.parse(t); } catch { return null; }
  let gasto = 0;
  let truncou = false;
  const cheio = () => gasto > janela;
  const texto = (s: string) => {
    if (s.length > janela) truncou = true;
    const m = mascararTexto(cortarSemPartir(s, janela));
    gasto += m.length + 2;
    return m;
  };
  // `gasto` nunca passa do tamanho real do JSON final até aquele ponto (as
  // vírgulas contam só a partir do 2º item). Passou da janela: a lista e o
  // objeto param ali (o resto seria cortado de qualquer jeito), e nada sai sem
  // máscara, nem número nem chave.
  const andar = (v: unknown): unknown => {
    if (typeof v === "string") return cheio() ? "" : texto(v);
    if (typeof v === "number") {
      const s = String(v);
      const m = mascararTexto(s);
      gasto += m.length;
      return m === s ? v : m;
    }
    if (Array.isArray(v)) {
      gasto += 2;
      const out: unknown[] = [];
      for (let i = 0; i < v.length; i++) {
        if (cheio()) { truncou = true; break; }
        if (i > 0) gasto += 1;
        out.push(andar(v[i]));
      }
      return out;
    }
    if (ehObj(v)) {
      gasto += 2;
      const out: Obj = {};
      let i = 0;
      for (const [k, x] of Object.entries(v)) {
        if (cheio()) { truncou = true; break; }
        const chave = texto(k);
        gasto += i > 0 ? 2 : 1;
        out[chave] = andar(x);
        i += 1;
      }
      return out;
    }
    gasto += 4;
    return v;
  };
  try {
    const mascarado = andar(lido);
    return { texto: JSON.stringify(mascarado), cortou: truncou || cheio() };
  } catch {
    return null; // aninhamento fundo demais: vai como texto
  }
}

/**
 * Corpo enviado, pronto para guardar no trace: e-mail vira "m***@dominio",
 * CPF/CNPJ/telefone (formatados ou não, grudados em letra, em link, vários
 * colados por espaço ou barra) viram "•" menos os 2 últimos dígitos, com a
 * pontuação no lugar. Corpo JSON volta JSON com os valores mascarados.
 * Mascara antes de cortar (só a janela que pode aparecer, então o custo não
 * depende do tamanho do corpo); corta em `limite`.
 * Ficam como estão: datas e horas ISO, datas BR, valores, UUIDs, ms desde 1970
 * e ids de até 9 dígitos. Ids de 10 a 14 dígitos são mascarados (não dá para
 * distinguir de CPF ou telefone).
 */
export function mascararCorpo(texto: string, limite = LIMITE_CORPO_GUARDADO): string {
  const t = String(texto ?? "");
  const janela = limite + FOLGA_MASCARA;
  const json = mascararJson(t, janela);
  const mascarado = json?.texto ?? mascararTexto(cortarSemPartir(t, janela));
  const cortou = mascarado.length > limite || (json ? json.cortou : t.length > janela);
  return cortou ? `${cortarSemPartir(mascarado, limite)}${AVISO_CORTE}` : mascarado;
}

// ---------------------------------------------------------------------------
// Execução de uma entrega
// ---------------------------------------------------------------------------

function tratamentoPadrao(status: number | null): Tratamento {
  if (status === null) return "tentar_depois";
  if (status >= 200 && status < 300) return "continuar";
  if (status === 429 || status >= 500) return "tentar_depois";
  return "falhar";
}

export async function executarEntrega(receita: Receita, evento: Envelope, deps: Dependencias): Promise<ResultadoReceita> {
  const trace: TracePasso[] = [];
  // Todo valor de segredo da autenticação sai do trace, da resposta e do erro como "***".
  let formas: string[] = [];
  const limpo = (t: string | null): string | null => (t === null ? null : tirarSegredos(t, formas));
  const traceLimpo = () => trace.map((t) => itemSemSegredo(t, formas));
  let aviso: AvisoReceita | undefined;
  const comAviso = (r: ResultadoReceita): ResultadoReceita => (aviso ? { ...r, aviso } : r);
  const falha = (erro: string, definitivo: boolean, motivo: Motivo, status: number | null = null, resposta: string | null = null): ResultadoReceita =>
    comAviso({ ok: false, definitivo, motivo, status_code: status, resposta: limpo(resposta), erro: limpo(erro), trace: traceLimpo() });

  const passos = receita.eventos[evento.event];
  if (!passos) return { ok: true, definitivo: true, motivo: null, status_code: null, resposta: `Não enviado: a receita não tem passos para "${evento.event}".`, erro: null, trace };
  if (passos.length === 0) return { ok: true, definitivo: true, motivo: null, status_code: null, resposta: `Não enviado: evento "${evento.event}" sem passos na receita.`, erro: null, trace };

  const timeoutMs = Math.min(receita.limites?.timeout_ms ?? TIMEOUT_PADRAO_MS, TIMEOUT_MAXIMO_MS);
  const inicio = Date.now();
  const agora = (deps.agora?.() ?? new Date()).toISOString();

  let auth = await resolverAuth(receita, deps, timeoutMs);
  if (auth.ok === false) {
    formas = formasDosSegredos(auth.segredos);
    return falha(`Autenticação: ${auth.erro}`, auth.definitivo, auth.motivo);
  }
  formas = formasDosSegredos(auth.auth.segredos);
  aviso = auth.aviso;
  // E-4: um 401 com o token guardado renova à força uma vez por entrega e repete o passo.
  let renovouAForca = false;

  const ctx: Obj = {};
  let ultimoStatus: number | null = null;
  let ultimaResposta: string | null = null;

  for (const passo of passos) {
    if (Date.now() - inicio > ORCAMENTO_ENTREGA_MS) return falha(`Entrega passou de ${ORCAMENTO_ENTREGA_MS / 1000} s no passo "${passo.id}".`, false, "demorou", ultimoStatus, ultimaResposta);
    const contexto: Obj = { evento, ctx, agora };

    if (passo.quando) {
      let vale: unknown;
      try { vale = await deps.avaliar(passo.quando.slice(1).trim(), contexto); } catch (err) {
        trace.push({ id: passo.id, erro: `erro em quando: ${mensagem(err)}`, agora });
        return falha(`Passo "${passo.id}": erro em quando: ${mensagem(err)}`, true, motivoDoErroDeExpressao(err), ultimoStatus, ultimaResposta);
      }
      if (vale !== true) { trace.push({ id: passo.id, pulado: true, agora }); continue; }
    }

    const montar = async (): Promise<{ ok: true; req: Requisicao } | { ok: false; resultado: ResultadoReceita }> => {
      let montada: Awaited<ReturnType<typeof montarRequisicao>>;
      try {
        montada = await montarRequisicao(receita, passo, contexto, (auth as Extract<ResultadoAuth, { ok: true }>).auth, `${evento.id}-${passo.id}`, timeoutMs, deps);
      } catch (err) {
        trace.push({ id: passo.id, erro: `erro ao montar a requisição: ${mensagem(err)}`, agora });
        return { ok: false, resultado: falha(`Passo "${passo.id}": erro ao montar a requisição: ${mensagem(err)}`, true, motivoDoErroDeExpressao(err), ultimoStatus, ultimaResposta) };
      }
      if (montada.ok === false) {
        trace.push({ id: passo.id, erro: montada.erro, agora });
        return { ok: false, resultado: falha(`Passo "${passo.id}": ${montada.erro}`, true, "receita_invalida", ultimoStatus, ultimaResposta) };
      }
      return montada;
    };
    let montada = await montar();
    if (montada.ok === false) return montada.resultado;
    let req = montada.req;
    let r = await chamar(req, deps);

    if (r.status === 401 && !renovouAForca && auth.auth.guardado) {
      // E-4: o sistema recusou o token guardado antes do expira_em; renova à força e repete este passo uma vez.
      renovouAForca = true;
      const nova = await resolverAuth(receita, deps, timeoutMs, auth.auth.guardado);
      if (nova.ok === false) {
        formas = formasDosSegredos([...auth.auth.segredos, ...nova.segredos]);
        trace.push({ id: passo.id, metodo: passo.metodo, url: urlParaTrace(req.urlTrace), status: r.status, ms: r.ms, resposta: null, erro: `401 com o token guardado; a renovação falhou: ${nova.erro}`, agora });
        return falha(`Passo "${passo.id}": 401 com o token guardado; renovar falhou: ${nova.erro}`, nova.definitivo, nova.motivo, r.status, null);
      }
      auth = { ...nova, auth: { ...nova.auth, segredos: [...auth.auth.segredos, ...nova.auth.segredos] } };
      formas = formasDosSegredos(auth.auth.segredos);
      aviso = aviso ?? nova.aviso;
      montada = await montar();
      if (montada.ok === false) return montada.resultado;
      req = montada.req;
      r = await chamar(req, deps);
    }

    const { status, ms } = r;
    const corpoTexto = r.texto;
    if (r.erroEndereco) {
      trace.push({ id: passo.id, metodo: passo.metodo, url: urlParaTrace(req.urlTrace), status, ms, resposta: null, erro: r.erroEndereco, agora });
      return falha(`Passo "${passo.id}": ${r.erroEndereco}`, true, "outro", ultimoStatus, ultimaResposta);
    }
    const erroRede = r.erroRede;
    const trecho = corpoTexto ? trechoSemSegredo(corpoTexto, formas) : null;
    ultimoStatus = status;
    ultimaResposta = erroRede ?? trecho;

    const item: TracePasso = { id: passo.id, metodo: passo.metodo, url: urlParaTrace(req.urlTrace), status, ms, resposta: trecho, erro: erroRede, agora };
    // O corpo enviado só fica guardado (mascarado e com os campos da auth "corpo" como "***") no passo que falhou.
    const comCorpo = (t: TracePasso): TracePasso => (req.corpoGuardar ? { ...t, corpo: mascararCorpo(req.corpoGuardar) } : t);

    let resposta: unknown = null;
    let lida = false;
    const respostaLida = () => {
      if (!lida) { lida = true; try { resposta = corpoTexto ? JSON.parse(corpoTexto) : null; } catch { resposta = corpoTexto; } }
      return resposta;
    };

    let tratamento: Tratamento = erroRede ? "tentar_depois" : (passo.tratar?.[String(status)] ?? tratamentoPadrao(status));
    // tratar_resposta: o corpo decide (o sistema que responde 200 com "limite de acessos").
    let peloCorpo = false;
    if (!erroRede && passo.tratar_resposta) {
      let t: unknown;
      try { t = await deps.avaliar(passo.tratar_resposta.slice(1).trim(), { ...contexto, resposta: respostaLida(), status }); } catch (err) {
        trace.push(comCorpo({ ...item, erro: `tratar_resposta: ${mensagem(err)}` }));
        return falha(`Passo "${passo.id}": erro em tratar_resposta: ${mensagem(err)}`, true, motivoDoErroDeExpressao(err), status, ultimaResposta);
      }
      if (t !== null && t !== undefined) {
        if (!TRATAMENTOS.includes(t as Tratamento)) {
          trace.push(comCorpo({ ...item, erro: `tratar_resposta devolveu ${JSON.stringify(t)?.slice(0, 60)}` }));
          return falha(`Passo "${passo.id}": tratar_resposta precisa devolver ${TRATAMENTOS.join(", ")} ou null.`, true, "receita_invalida", status, ultimaResposta);
        }
        tratamento = t as Tratamento;
        peloCorpo = true;
      }
    }
    item.tratamento = tratamento;

    if (tratamento === "tentar_depois") {
      trace.push(comCorpo(item));
      const motivo: Motivo = erroRede ? motivoDe(null, erroRede) : peloCorpo && ehSucesso(status) ? "pediu_espera" : motivoDe(status, null);
      return falha(erroRede ?? `Passo "${passo.id}" respondeu HTTP ${status}`, false, motivo, status, ultimaResposta);
    }
    if (tratamento === "falhar") {
      trace.push(comCorpo(item));
      return falha(`Passo "${passo.id}" respondeu HTTP ${status}`, true, ehSucesso(status) ? "recusou_dados" : motivoDe(status, null), status, ultimaResposta);
    }

    if (passo.captura) {
      const capturas: Obj = {};
      for (const [nome, expressao] of Object.entries(passo.captura)) {
        try {
          const valor = await deps.avaliar(expressao.slice(1).trim(), { ...contexto, resposta: respostaLida(), status });
          // Captura nula não entra em ctx: $exists(ctx.x) responde "não achei" (RECEITAS.md).
          if (valor === null || valor === undefined || valor === "") delete ctx[nome];
          else { ctx[nome] = valor; capturas[nome] = valor; }
        } catch (err) {
          trace.push(comCorpo({ ...item, erro: `captura "${nome}": ${mensagem(err)}` }));
          return falha(`Passo "${passo.id}": erro na captura "${nome}": ${mensagem(err)}`, true, motivoDoErroDeExpressao(err), status, ultimaResposta);
        }
      }
      item.captura = capturas;
    }
    trace.push(item);
    if (tratamento === "sucesso") break;
  }

  return comAviso({ ok: true, definitivo: true, motivo: null, status_code: ultimoStatus, resposta: limpo(ultimaResposta), erro: null, trace: traceLimpo() });
}

/**
 * URL para o trace (D-12): os valores da query passam pela máscara de dado
 * pessoal (e-mail, CPF/CNPJ, telefone). O "***" da chave fica como está.
 * A prévia e a reconstrução mostram a URL sem máscara (quem vê é o admin).
 */
function urlParaTrace(urlTrace: string): string {
  let u: URL;
  try { u = new URL(urlTrace); } catch { return mascararTexto(urlTrace); }
  if (!u.search) return urlTrace;
  const pares = Array.from(u.searchParams, ([k, v]) => [k, v === "***" ? v : mascararTexto(v)] as const);
  u.search = new URLSearchParams(pares.map(([k, v]) => [k, v])).toString();
  return u.toString().replace(/%E2%80%A2/g, "•").replace(/%2A/gi, "*");
}

// ---------------------------------------------------------------------------
// Leituras: uma página de cada vez (a sincronização guarda o cursor)
// ---------------------------------------------------------------------------

/** Tira caracteres de controle (o \u0000 quebra o jsonb), as pontas e o vazio. Número vira texto. */
function textoLimpo(v: unknown): string | null {
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : null;
  if (!ehTexto(v)) return null;
  // eslint-disable-next-line no-control-regex
  const t = v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim();
  return t || null;
}

const SIM = new Set(["s", "sim", "true", "1", "a", "ativo", "ativa", "y", "yes"]);
const NAO = new Set(["n", "nao", "não", "false", "0", "i", "inativo", "inativa", "no"]);

function booleano(v: unknown): boolean | null {
  if (typeof v === "boolean") return v;
  if (typeof v === "number") return v === 1 ? true : v === 0 ? false : null;
  if (!ehTexto(v)) return null;
  const t = v.trim().toLowerCase();
  return SIM.has(t) ? true : NAO.has(t) ? false : null;
}

/** Saída de `mapear` normalizada: textos sem pontas ("" vira null), números finitos, ISO válido, booleano. */
function normalizarCampo(campo: string, valor: unknown): unknown {
  // Uma sequência de um valor só (o JSONata devolve assim às vezes) vale como o valor.
  const v = Array.isArray(valor) ? (valor.length === 1 ? valor[0] : null) : valor;
  if (CAMPOS_NUMERO.includes(campo)) return numero(v);
  if (campo === "ativo") return booleano(v);
  // ISO de um dia que existe; sem fuso é horário de Brasília (-03:00), como no $dataISO (D-6).
  if (campo === "criado_em") { const t = textoLimpo(v); return t ? dataISO(t) : null; }
  const t = textoLimpo(v);
  if (t === null || t.length <= MAX_TEXTO_MAPEADO) return t;
  // D-8: texto sem teto ia inteiro para a amostra e para a sincronização. Id comprido demais não é cortado (outro id ficaria igual): o item sai.
  if (campo === "external_id" || campo === "cliente_external_id") return null;
  return cortarSemPartir(t, MAX_TEXTO_MAPEADO).trim();
}

/** Número finito e não negativo (total, número de páginas); o resto vira null. */
function contagem(v: unknown): number | null {
  const n = numero(Array.isArray(v) && v.length === 1 ? v[0] : v);
  return n !== null && n >= 0 ? Math.floor(n) : null;
}

/** Resumo curto de uma página (FNV-1a 32 bits do JSON): página igual à anterior encerra a leitura. */
function assinaturaDe(lista: unknown[]): string {
  const t = JSON.stringify(lista) ?? "";
  let h = 0x811c9dc5;
  for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return `${lista.length}:${(h >>> 0).toString(16)}`;
}

/** Erro numa expressão da leitura: $error da própria receita é o sistema dizendo que algo deu errado ("outro"); o resto, receita errada. */
const motivoNaLeitura = (err: unknown): Motivo => (ehObj(err) && err.code === "D3137" ? "outro" : "receita_invalida");

const inteiroOu = (v: unknown, padrao: number) => (Number.isInteger(v) && (v as number) >= 0 ? (v as number) : padrao);

/**
 * Lê uma página de uma área (RECEITAS.md, "Leituras"). Monta o passo sobre
 * { pagina, offset, cursor, tamanho, agora }, chama, confere `falha`, tira os
 * `itens`, aplica `mapear` sobre { item, agora } (item sem external_id, sem
 * campo obrigatório ou cujo mapear lança é descartado e contado no trace) e
 * calcula o próximo estado. Fim: `paginacao.ultima`, página vazia, página
 * curta (com `tamanho`), cursor nulo ou repetido, página igual à anterior, ou
 * receita sem `paginacao`. Nunca grava nada; o segredo nunca vai no trace.
 */
export async function lerPagina(receita: Receita, area: AreaLeitura, estado: EstadoPagina | null, deps: Dependencias): Promise<ResultadoPagina> {
  const agora = (deps.agora?.() ?? new Date()).toISOString();
  const leitura = ehObj(receita.leituras) ? receita.leituras[area] : undefined;
  if (!ehObj(leitura) || !ehObj(leitura.passo) || !ehObj(leitura.mapear)) {
    const erro = `A receita não tem leitura de ${area}.`;
    return { ok: false, motivo: "receita_invalida", erro, trace: { id: `leitura_${area}`, erro, agora } };
  }
  const passo = leitura.passo;
  const pg = leitura.paginacao;
  const tipo = pg?.tipo ?? null;
  const tamanho = Number.isInteger(pg?.tamanho) && (pg!.tamanho as number) > 0 ? (pg!.tamanho as number) : null;
  const pagina = inteiroOu(estado?.pagina, tipo === "pagina" ? inteiroOu(pg?.inicio, 1) : 1);
  const offset = inteiroOu(estado?.offset, tipo === "offset" ? inteiroOu(pg?.inicio, 0) : 0);
  const cursor = ehTexto(estado?.cursor) && estado!.cursor ? estado!.cursor : null;
  const timeoutMs = Math.min(receita.limites?.timeout_ms ?? TIMEOUT_PADRAO_MS, TIMEOUT_MAXIMO_MS);

  let formas: string[] = [];
  const limpo = (t: string) => tirarSegredos(t, formas);
  const base: TracePasso = { id: passo.id, metodo: passo.metodo, agora };
  let aviso: AvisoReceita | undefined;
  const comAviso = (p: ResultadoPagina): ResultadoPagina => (aviso ? { ...p, aviso } : p);
  const erroSemResposta = (motivo: Motivo, erro: string, extra: Partial<TracePasso> = {}): ResultadoPagina =>
    comAviso({ ok: false, motivo, erro: limpo(erro), trace: itemSemSegredo({ ...base, ...extra, erro }, formas) });

  let auth = await authDaLeitura(receita, deps, timeoutMs);
  if (auth.ok === false) {
    formas = formasDosSegredos(auth.segredos);
    return erroSemResposta(auth.motivo, `Autenticação: ${auth.erro}`);
  }
  formas = formasDosSegredos(auth.auth.segredos);
  aviso = auth.aviso;

  const ctxPasso: Obj = { pagina, offset, cursor, tamanho, agora };
  const montar = async (a: AuthResolvida): Promise<{ ok: true; req: Requisicao } | { ok: false; resultado: ResultadoPagina }> => {
    let montada: Awaited<ReturnType<typeof montarRequisicao>>;
    try {
      montada = await montarRequisicao(receita, passo, ctxPasso, a, `leitura-${area}-${pagina}`, timeoutMs, deps);
    } catch (err) {
      return { ok: false, resultado: erroSemResposta(motivoNaLeitura(err), `Leitura de ${area}: erro ao montar a requisição: ${mensagem(err)}`) };
    }
    if (montada.ok === false) return { ok: false, resultado: erroSemResposta("receita_invalida", `Leitura de ${area}: ${montada.erro}`) };
    return montada;
  };
  let montada = await montar(auth.auth);
  if (montada.ok === false) return montada.resultado;
  let req = montada.req;
  let r = await chamar(req, deps);

  if (r.status === 401 && auth.auth.guardado) {
    // E-4: o sistema recusou o token guardado antes do expira_em; renova à força e repete a página uma vez.
    const nova = await authDaLeitura(receita, deps, timeoutMs, auth.auth.guardado);
    if (nova.ok === false) {
      formas = formasDosSegredos([...auth.auth.segredos, ...nova.segredos]);
      return erroSemResposta(nova.motivo, `Leitura de ${area}: 401 com o token guardado; renovar falhou: ${nova.erro}`, { url: limpo(urlParaTrace(req.urlTrace)), status: r.status, ms: r.ms });
    }
    auth = nova;
    formas = formasDosSegredos([...formas, ...nova.auth.segredos]);
    aviso = aviso ?? nova.aviso;
    montada = await montar(nova.auth);
    if (montada.ok === false) return montada.resultado;
    req = montada.req;
    r = await chamar(req, deps);
  }

  const item: TracePasso = { ...base, url: limpo(urlParaTrace(req.urlTrace)), status: r.status, ms: r.ms, resposta: null, erro: null };
  /** Página que falhou: o trecho da resposta e o corpo enviado vão sem segredo e com e-mail, documento e telefone mascarados. */
  const falhou = (motivo: Motivo, erro: string): ResultadoPagina => {
    const resposta = r.texto ? mascararCorpo(trechoSemSegredo(r.texto, formas), TRECHO_RESPOSTA) : null;
    const corpo = req.corpoGuardar ? { corpo: mascararCorpo(req.corpoGuardar) } : {};
    return comAviso({ ok: false, motivo, erro: limpo(erro), trace: itemSemSegredo({ ...item, resposta, erro, ...corpo }, formas) });
  };

  if (r.erroEndereco) return falhou("outro", `Leitura de ${area}: ${r.erroEndereco}`);
  if (r.erroRede) return falhou(motivoDe(null, r.erroRede), `Leitura de ${area}: ${r.erroRede}`);
  if (r.cortado) return falhou("receita_invalida", `Leitura de ${area}: a resposta passou de 256 KB (diminua o tamanho da página).`);

  let resposta: unknown = null;
  let ehJson = true;
  if (r.texto.trim()) { try { resposta = JSON.parse(r.texto); } catch { resposta = r.texto; ehJson = false; } }
  const ctxResposta: Obj = { resposta, status: r.status, headers: r.headers, pagina, offset, cursor, tamanho, agora };

  // `falha`: o sistema que responde com erro no corpo (o Tiny, com HTTP 200). Vale também para refinar o motivo de um status de erro.
  if (leitura.falha) {
    let m: unknown;
    try { m = await deps.avaliar(leitura.falha.slice(1).trim(), ctxResposta); } catch (err) {
      return falhou(motivoNaLeitura(err), `Leitura de ${area}: erro em falha: ${mensagem(err)}`);
    }
    if (m === "vazia") {
      // E-8: página vazia, fim da leitura sem erro (o Omie responde 500 "Não existem registros").
      item.itens = 0;
      item.descartados = 0;
      return comAviso({ ok: true, itens: [], proximo: null, total: null, paginas: null, trace: itemSemSegredo(item, formas) });
    }
    if (m !== null && m !== undefined && m !== false) {
      const motivo = MOTIVOS.includes(m as Motivo) ? (m as Motivo) : "outro";
      return falhou(motivo, `Leitura de ${area}: o sistema respondeu com erro (${motivo}).`);
    }
  }
  if (!ehSucesso(r.status)) return falhou(motivoDe(r.status, null), `Leitura de ${area}: o sistema respondeu HTTP ${r.status}.`);
  if (!ehJson) return falhou("outro", `Leitura de ${area}: a resposta não é JSON.`);

  let bruto: unknown;
  try { bruto = await deps.avaliar(leitura.itens.slice(1).trim(), ctxResposta); } catch (err) {
    return falhou(motivoNaLeitura(err), `Leitura de ${area}: erro em itens: ${mensagem(err)}`);
  }
  let lista: unknown[];
  if (bruto === null || bruto === undefined) lista = [];
  else if (Array.isArray(bruto)) lista = [...bruto];
  else if (ehObj(bruto)) lista = [bruto];
  else return falhou("receita_invalida", `Leitura de ${area}: itens precisa devolver uma lista (veio ${typeof bruto}).`);
  const quantidade = lista.length;
  item.itens = quantidade;

  const assinatura = assinaturaDe(lista);
  const repetida = quantidade > 0 && ehTexto(estado?.assinatura) && estado!.assinatura === assinatura;

  // mapear, item a item; o item ruim é descartado e contado, sem derrubar a página.
  const itens: Record<string, unknown>[] = [];
  let descartados = 0;
  const obrigatorios = CAMPOS_DA_AREA[area]?.obrigatorios ?? ["external_id"];
  if (repetida) descartados = quantidade;
  else {
    for (const bruto of lista) {
      const saida: Record<string, unknown> = {};
      let bom = true;
      for (const [campo, expressao] of Object.entries(leitura.mapear)) {
        try { saida[campo] = normalizarCampo(campo, await deps.avaliar(String(expressao).slice(1).trim(), { item: bruto, agora })); } catch { bom = false; break; }
      }
      if (bom && obrigatorios.every((k) => saida[k] !== null && saida[k] !== undefined)) itens.push(saida);
      else descartados += 1;
    }
  }
  item.descartados = descartados;

  const ctxPaginacao: Obj = { ...ctxResposta, quantidade };
  const avaliarContagem = async (expressao: string | undefined) => {
    if (!expressao) return null;
    try { return contagem(await deps.avaliar(expressao.slice(1).trim(), ctxPaginacao)); } catch { return null; }
  };
  const total = await avaliarContagem(leitura.total);
  const paginas = await avaliarContagem(leitura.paginas);

  // Próxima página. Erro numa expressão de paginação é receita inválida, nunca um laço.
  let fim = !pg || quantidade === 0 || repetida;
  let novoCursor: string | null = null;
  if (!fim && pg?.ultima) {
    try { fim = (await deps.avaliar(pg.ultima.slice(1).trim(), ctxPaginacao)) === true; } catch (err) {
      return falhou("receita_invalida", `Leitura de ${area}: erro em paginacao.ultima: ${mensagem(err)}`);
    }
  }
  if (!fim && (tipo === "pagina" || tipo === "offset") && tamanho !== null && quantidade < tamanho) fim = true;
  if (!fim && tipo === "cursor") {
    try { novoCursor = textoLimpo(await deps.avaliar(String(pg!.proximo).slice(1).trim(), ctxPaginacao)); } catch (err) {
      return falhou("receita_invalida", `Leitura de ${area}: erro em paginacao.proximo: ${mensagem(err)}`);
    }
    if (!novoCursor || novoCursor === cursor) fim = true;
  }
  const proximo: EstadoPagina | null = fim ? null : { pagina: pagina + 1, offset: offset + quantidade, cursor: novoCursor, assinatura };

  return comAviso({ ok: true, itens, proximo, total, paginas, trace: itemSemSegredo(item, formas) });
}

// ---------------------------------------------------------------------------
// Conferência: só lê, conta e escolhe uma amostra
// ---------------------------------------------------------------------------

const esperaPadrao = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Confere as áreas sem gravar nada no sistema (spec, "Conferência sem total").
 * Com `total`, conta por ele. Com `paginas` (e `tamanho`), acha o total exato
 * com uma chamada à última página. Sem os dois, conta lendo até 10 páginas; se
 * ainda houver páginas, `total: null` e `pelo_menos`. Espera 1000 / por_segundo
 * ms entre as chamadas. A amostra é "o mais recente" (`mais_recente: true`) só
 * quando leu todas as páginas e escolheu o maior `criado_em`; senão, um deles.
 */
export async function conferir(receita: Receita, areas: readonly AreaLeitura[], deps: Dependencias): Promise<ResultadoConferencia> {
  const trace: TracePasso[] = [];
  const saida: Partial<Record<AreaLeitura, AreaConferida>> = {};
  const porSegundo = receita.limites?.por_segundo;
  const intervalo = typeof porSegundo === "number" && porSegundo > 0 ? Math.ceil(1000 / porSegundo) : 0;
  const esperar = deps.esperar ?? esperaPadrao;
  let chamadas = 0;
  let aviso: AvisoReceita | undefined;
  const ler = async (area: AreaLeitura, estado: EstadoPagina | null) => {
    if (chamadas > 0 && intervalo > 0) await esperar(intervalo);
    chamadas += 1;
    const r = await lerPagina(receita, area, estado, deps);
    trace.push(r.trace);
    aviso = aviso ?? r.aviso;
    return r;
  };
  const comAviso = (c: ResultadoConferencia): ResultadoConferencia => (aviso ? { ...c, aviso } : c);
  /** Itens que a página trouxe, antes de descartar (D-7: a contagem é toda por itens brutos). */
  const brutos = (r: Extract<ResultadoPagina, { ok: true }>) => (typeof r.trace.itens === "number" ? r.trace.itens : r.itens.length);

  for (const area of areas) {
    const leitura = ehObj(receita.leituras) ? receita.leituras[area] : undefined;
    const temData = ehObj(leitura) && ehObj(leitura.mapear) && "criado_em" in leitura.mapear;
    const pg = ehObj(leitura) ? leitura.paginacao : undefined;
    const tamanho = Number.isInteger(pg?.tamanho) && (pg!.tamanho as number) > 0 ? (pg!.tamanho as number) : null;

    let contados = 0;
    let total: number | null = null;
    let leuTudo = false;
    let lidas = 0;
    let estado: EstadoPagina | null = null;
    let umDeles: { nome: string; criado_em: string | null } | null = null;
    let maisRecente: { nome: string; criado_em: string; ms: number } | null = null;
    const olhar = (itens: Record<string, unknown>[]) => {
      for (const i of itens) {
        if (!ehTexto(i.nome)) continue;
        const criado = ehTexto(i.criado_em) ? i.criado_em : null;
        if (!umDeles) umDeles = { nome: i.nome, criado_em: criado };
        const ms = criado ? Date.parse(criado) : Number.NaN;
        if (Number.isFinite(ms) && (!maisRecente || ms > maisRecente.ms)) maisRecente = { nome: i.nome, criado_em: criado!, ms };
      }
    };

    for (;;) {
      const r = await ler(area, estado);
      if (r.ok === false) return comAviso({ ok: false, motivo: r.motivo, area, erro: r.erro, trace });
      lidas += 1;
      contados += brutos(r);
      olhar(r.itens);
      if (lidas === 1) total = r.total;
      if (!r.proximo) { leuTudo = true; break; }

      // Número de páginas (Tiny): uma chamada à última dá o total exato.
      const paginas = lidas === 1 && total === null ? r.paginas : null;
      const tipo = pg?.tipo;
      if (paginas !== null && paginas > 1 && tamanho !== null && (tipo === "pagina" || tipo === "offset") && !(temData && paginas <= MAX_PAGINAS_CONFERENCIA)) {
        const inicio = inteiroOu(pg?.inicio, tipo === "pagina" ? 1 : 0);
        const ultima: EstadoPagina = tipo === "pagina"
          ? { pagina: inicio + paginas - 1, offset: (paginas - 1) * tamanho, cursor: null }
          : { pagina: paginas, offset: inicio + (paginas - 1) * tamanho, cursor: null };
        const u = await ler(area, ultima);
        if (u.ok === false) return comAviso({ ok: false, motivo: u.motivo, area, erro: u.erro, trace });
        total = (paginas - 1) * tamanho + brutos(u);
        break;
      }
      if (lidas >= MAX_PAGINAS_CONFERENCIA) break;
      // Com total e sem data de cadastro, mais páginas não mudam nada.
      if (total !== null && !temData) break;
      estado = r.proximo;
    }

    const conferida: AreaConferida = { total: total ?? (leuTudo ? contados : null), amostra: null };
    if (conferida.total === null) conferida.pelo_menos = contados;
    const recente = maisRecente as { nome: string; criado_em: string } | null;
    const algum = umDeles as { nome: string; criado_em: string | null } | null;
    if (leuTudo && temData && recente) conferida.amostra = { nome: recente.nome, criado_em: recente.criado_em, mais_recente: true };
    else if (algum) conferida.amostra = { nome: algum.nome, criado_em: algum.criado_em, mais_recente: false };
    saida[area] = conferida;
  }
  return comAviso({ ok: true, areas: saida, trace });
}
