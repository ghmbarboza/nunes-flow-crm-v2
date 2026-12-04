// Catálogo dos sistemas mapeados (Bling, Omie, Tiny): tipos, montagem e
// conferência em tempo de execução. Módulo puro (sem Deno, sem import de JSON):
// o lado Deno (index.ts) e o front (src/lib/sistemas.ts) importam os JSON cada
// um do seu jeito e montam o catálogo aqui, numa fonte só (ordem, conferência
// e busca por id).

import type { ReceitaV2 } from "../receita.ts";

export type IdSistema = "bling" | "omie" | "tiny";

/** A ordem dos cartões na tela. */
export const IDS_SISTEMAS: readonly IdSistema[] = ["bling", "omie", "tiny"];

export interface Fonte { url: string; o_que: string }

/** O que a conexão não libera, em português simples (vai para a tela, como o `nao_libera` do `analisar`). */
export interface NaoLibera { titulo: string; motivo: string; o_que_fazer: string }

/** Um campo que o dono cola (modo "chave"); `nome` vira a chave do JSON no cofre. */
export interface CampoDaChave {
  nome: string;
  /** O nome exato que o sistema mostra ("App Key"). */
  rotulo: string;
  /** Onde o dono acha o valor, em frase curta. */
  onde_achar?: string;
}

export interface ChaveDoSistema {
  /** "autorizacao" = aplicativo próprio do cliente + "Entrar com o {sistema}". */
  modo: "chave" | "autorizacao";
  /** Nome que o sistema dá à chave (ou ao botão de autorizar). */
  nome_no_sistema: string;
  /** Guia para o dono: um clique por passo, o nome da tela entre aspas. */
  passos: string[];
  /** Campos que o dono cola (modo "chave"). No modo "autorizacao" são sempre client_id e client_secret. */
  campos?: CampoDaChave[];
  /** Aviso de plano, só com o que foi confirmado (vai para a tela antes de pedir a chave). */
  plano?: string;
}

/** Onde e como o dono cria o aplicativo próprio no sistema. */
export interface AplicativoDoSistema {
  onde_criar: string;
  passos: string[];
}

/** Parâmetros extras da URL de autorização: só esta lista fechada (nunca state, client_id, redirect_uri nem response_type). */
export const PARAMETROS_DE_AUTORIZACAO: Readonly<Record<string, readonly string[]>> = {
  access_type: ["offline"],
  prompt: ["consent"],
};

export interface OauthDoSistema {
  authorize_url: string;
  token_url: string;
  /** Escopos separados por espaço, como vão no `scope`. Sem eles, valem os do cadastro do aplicativo. */
  escopos?: string;
  credenciais_em?: "corpo" | "header";
  headers_token?: Record<string, string>;
  /** Headers que toda chamada da API leva (Bling: enable-jwt). */
  headers_api?: Record<string, string>;
  parametros?: { access_type?: "offline"; prompt?: "consent" };
}

export interface Sistema {
  id: IdSistema;
  /** Nome curto, o que aparece na tela ("Bling"). */
  nome: string;
  nome_completo: string;
  /** Letra do cartão (sem logo de marca). */
  inicial: string;
  /** Jeitos de escrever o nome que o reconhecimento aceita (minúsculas, sem acento). */
  apelidos: string[];
  tipo: "erp";
  manual: {
    urls: string[];
    /**
     * Resumo TÉCNICO, interno: só para a IA e a equipe (fala de API, POST,
     * token, JSON). Nunca vai para a tela do dono.
     */
    resumo: string;
  };
  chave: ChaveDoSistema;
  /** Aplicativo próprio que o dono cria no sistema (obrigatório no modo "autorizacao"). */
  aplicativo?: AplicativoDoSistema;
  /**
   * OAuth do sistema (modo "autorizacao"). `token_url`, `credenciais_em`,
   * `headers_token` e `headers_api` são os mesmos da `receita.auth` (um teste
   * confere a igualdade): a function de autorização lê daqui, o executor lê
   * da receita.
   */
  oauth?: OauthDoSistema;
  /** `como`: onde mandar, em frase curta sem verbo (a conversa diz "Onde mandar: {como}"). `link` só confirmado na página oficial. */
  suporte: { como: string; link?: string };
  /** O que a conexão não libera e por quê, em português simples (vai para a tela). */
  nao_libera: NaoLibera[];
  /**
   * Receita pronta (eventos + leituras), escrita a partir da documentação
   * oficial. null quando não deu para conferir: o fluxo trata a receita como a
   * de um sistema fora do catálogo. O serviço do cofre é o marcador
   * `conexao_00000000`, trocado pelo da conexão em `receitaDaConexao`.
   */
  receita: ReceitaV2 | null;
  /** Rascunho NÃO conferido; nunca usar sem conferir (ver pendencias). */
  rascunho_receita?: { aviso: string; receita: ReceitaV2 };
  fontes: Fonte[];
  pendencias: string[];
  conferido_com_conta_real: false;
}

/** Serviço do cofre nos JSON do catálogo (nunca é o de uma conexão de verdade). */
export const SERVICO_MARCADOR = "conexao_00000000";

/** Serviço do cofre de uma conexão: `conexao_<8 hex>`, o mesmo formato do banco. */
export const RE_SERVICO_CONEXAO = /^conexao_[0-9a-f]{8}$/;

const ehObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const ehTextoCheio = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
const ehHttps = (v: unknown) => typeof v === "string" && /^https:\/\/\S+$/.test(v);
const ehListaDeTextos = (v: unknown): v is string[] => Array.isArray(v) && v.every(ehTextoCheio);
const ehCampo = (c: unknown) => ehObj(c) && ehTextoCheio(c.nome) && ehTextoCheio(c.rotulo) && (c.onde_achar === undefined || ehTextoCheio(c.onde_achar));
const ehHeaders = (v: unknown) => v === undefined || (ehObj(v) && Object.values(v).every((x) => typeof x === "string"));

/** Par (nome, valor) da lista fechada de parâmetros extras da autorização. */
export function parametroPermitido(nome: string, valor: unknown): valor is string {
  return Object.prototype.hasOwnProperty.call(PARAMETROS_DE_AUTORIZACAO, nome)
    && typeof valor === "string" && PARAMETROS_DE_AUTORIZACAO[nome].includes(valor);
}

/** O bloco `oauth` do modo "autorizacao": URLs https e parâmetros só da lista fechada. */
function problemasDoOauth(id: string, o: unknown): string[] {
  if (!ehObj(o) || !ehHttps(o.authorize_url) || !ehHttps(o.token_url)) return [`${id}.oauth: authorize_url e token_url https.`];
  const p: string[] = [];
  if (o.escopos !== undefined && !ehTextoCheio(o.escopos)) p.push(`${id}.oauth.escopos: texto.`);
  if (o.credenciais_em !== undefined && o.credenciais_em !== "corpo" && o.credenciais_em !== "header") p.push(`${id}.oauth.credenciais_em: "corpo" ou "header".`);
  if (!ehHeaders(o.headers_token) || !ehHeaders(o.headers_api)) p.push(`${id}.oauth: headers com textos.`);
  if (o.parametros !== undefined) {
    const par = o.parametros;
    if (!ehObj(par) || !Object.entries(par).every(([k, val]) => parametroPermitido(k, val))) {
      p.push(`${id}.oauth.parametros: só ${Object.keys(PARAMETROS_DE_AUTORIZACAO).join(", ")}.`);
    }
  }
  return p;
}

/** Problemas de forma de um item do catálogo (lista vazia: está certo). */
export function problemasDoSistema(id: string, v: unknown): string[] {
  const p: string[] = [];
  if (!ehObj(v)) return [`${id}: precisa ser um objeto.`];
  if (v.id !== id) p.push(`${id}: id "${String(v.id)}" diferente do esperado.`);
  for (const k of ["nome", "nome_completo", "inicial"]) if (!ehTextoCheio(v[k])) p.push(`${id}.${k}: texto.`);
  if (v.tipo !== "erp") p.push(`${id}.tipo: "erp".`);
  if (!Array.isArray(v.apelidos) || !v.apelidos.every(ehTextoCheio)) p.push(`${id}.apelidos: lista de textos.`);
  if (!ehObj(v.manual) || !Array.isArray(v.manual.urls) || !v.manual.urls.every(ehHttps) || !ehTextoCheio(v.manual.resumo)) p.push(`${id}.manual: urls https e resumo.`);
  const chave = v.chave;
  if (!ehObj(chave) || (chave.modo !== "chave" && chave.modo !== "autorizacao") || !ehTextoCheio(chave.nome_no_sistema) || !ehListaDeTextos(chave.passos)) {
    p.push(`${id}.chave: modo, nome_no_sistema e passos.`);
  } else {
    if (chave.plano !== undefined && !ehTextoCheio(chave.plano)) p.push(`${id}.chave.plano: texto.`);
    if (chave.modo === "chave") {
      if (!Array.isArray(chave.campos) || chave.campos.length === 0 || !chave.campos.every(ehCampo)) p.push(`${id}.chave.campos: { nome, rotulo, onde_achar? }[].`);
    } else {
      p.push(...problemasDoOauth(id, v.oauth));
      if (!ehObj(v.aplicativo) || !ehTextoCheio(v.aplicativo.onde_criar) || !ehListaDeTextos(v.aplicativo.passos) || v.aplicativo.passos.length === 0) {
        p.push(`${id}.aplicativo: onde_criar e passos.`);
      }
    }
  }
  if (!ehObj(v.suporte) || !ehTextoCheio(v.suporte.como) || (v.suporte.link !== undefined && !ehHttps(v.suporte.link))) p.push(`${id}.suporte: como, link https opcional.`);
  if (!Array.isArray(v.nao_libera) || !v.nao_libera.every((n) => ehObj(n) && ehTextoCheio(n.titulo) && ehTextoCheio(n.motivo) && ehTextoCheio(n.o_que_fazer))) p.push(`${id}.nao_libera: { titulo, motivo, o_que_fazer }[].`);
  if (v.receita !== null && !ehObj(v.receita)) p.push(`${id}.receita: objeto ou null.`);
  if (!Array.isArray(v.fontes) || !v.fontes.every((f) => ehObj(f) && ehHttps(f.url) && ehTextoCheio(f.o_que))) p.push(`${id}.fontes: { url https, o_que }[].`);
  if (!Array.isArray(v.pendencias) || !v.pendencias.every(ehTextoCheio)) p.push(`${id}.pendencias: lista de textos.`);
  if (v.conferido_com_conta_real !== false) p.push(`${id}.conferido_com_conta_real: false.`);
  return p;
}

/**
 * Monta o catálogo na ordem de IDS_SISTEMAS, conferindo a forma de cada JSON
 * (lança na carga do módulo se um JSON sair do tipo: melhor quebrar no teste
 * do que mostrar um cartão pela metade).
 */
export function montarCatalogo(jsons: Readonly<Record<IdSistema, unknown>>): readonly Sistema[] {
  const problemas = IDS_SISTEMAS.flatMap((id) => problemasDoSistema(id, jsons[id]));
  if (problemas.length) throw new Error(`Catálogo de sistemas inválido: ${problemas.join(" ")}`);
  return Object.freeze(IDS_SISTEMAS.map((id) => jsons[id] as Sistema));
}

/**
 * Copia a receita do catálogo trocando o serviço do cofre pelo da conexão.
 * Só aceita `conexao_<8 hex>`, o formato do banco (serviços antigos, como "tiny", lançam).
 */
export function receitaDaConexao(sistema: Sistema, servico: string): ReceitaV2 | null {
  if (!RE_SERVICO_CONEXAO.test(servico)) {
    throw new Error(`Serviço do cofre inválido para uma conexão: "${servico}" (use conexao_<8 hex>).`);
  }
  if (!sistema.receita) return null;
  const receita = structuredClone(sistema.receita);
  if ("segredo" in receita.auth) (receita.auth as { segredo: string }).segredo = servico;
  return receita;
}
