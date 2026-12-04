// Filtros que o adaptador manda ao PostgREST nas buscas da sincronização, e o
// tamanho deles na URL (módulo puro).
//
// As buscas vão por GET, com a lista na URL. O gateway recusa URL longa (o
// postgrest-js avisa a partir de 8.000 caracteres), então os blocos são
// montados pelo tamanho que cada termo ocupa na URL codificada, não pela
// quantidade (achado C-5). O núcleo (casar.ts) monta os blocos com as mesmas
// funções que o adaptador (portas.ts) usa para escrever o filtro.

import { escaparIlike, padraoDeNome } from "./normalizar.ts";

/** URL inteira de uma busca: até 6.000 caracteres. */
export const LIMITE_URL = 6000;
/**
 * O que a URL gasta fora da lista: endereço do projeto, tabela, select, org,
 * merged_into_id e order (uns 400 caracteres medidos com o postgrest-js; folga
 * para endereço e colunas maiores).
 */
export const FIXO_DA_URL = 1000;
/** Orçamento da lista de um bloco. */
export const ORCAMENTO_DA_LISTA = LIMITE_URL - FIXO_DA_URL;
/** Teto de itens por bloco, mesmo com termos curtos. */
export const MAX_POR_BLOCO = 200;
/**
 * A busca por nome é por padrão (`padraoDeNome`: espaços viram `%` e há `%` no
 * fim), então cada nome pode trazer muitas linhas parecidas (modelo, cor,
 * tamanho). Por isso os nomes vão em blocos menores e a busca pagina.
 */
export const MAX_NOMES_POR_BLOCO = 20;
/** Linhas por página da busca por nome (o PostgREST do Supabase devolve no máximo 1.000). */
export const PAGINA_DA_BUSCA = 1000;
/** Teto de páginas por bloco de nomes; passou disso, o bloco fica incompleto. */
export const MAX_PAGINAS_POR_BLOCO = 5;

/** Valor entre aspas para filtros do PostgREST (`or` e `in`): `\` e `"` escapados. */
export function aspas(v: string): string {
  return `"${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

export const termoEmail = (email: string) => `email.ilike.${aspas(escaparIlike(email))}`;
export const termoNome = (nome: string) => `name.ilike.${aspas(padraoDeNome(nome))}`;
/** "Termina com estes dígitos", aceitando formatação entre eles ("(11) 99999-8888"): %1%1%9...%8. */
export function termosTelefone(final: string): string[] {
  const padrao = `*${[...final].join("*")}`;
  return [`phone.like.${padrao}`, `whatsapp_phone.like.${padrao}`];
}
/** Item da lista de `in`, sempre entre aspas (o `in()` do postgrest-js não escapa `"` nem `\`). */
export const termoIn = (id: string) => aspas(id);

/** Lista para `.filter(coluna, "in", …)`. */
export function listaIn(ids: readonly string[]): string {
  return `(${ids.map(termoIn).join(",")})`;
}

/** Caracteres que o termo ocupa na URL, codificado como o postgrest-js codifica (URLSearchParams), mais a vírgula. */
export function tamanhoNaUrl(termo: string): number {
  return new URLSearchParams({ x: `${termo},` }).toString().length - 2;
}

export const custoEmail = (e: string) => tamanhoNaUrl(termoEmail(e));
export const custoNome = (n: string) => tamanhoNaUrl(termoNome(n));
export const custoTelefone = (f: string) => termosTelefone(f).reduce((s, t) => s + tamanhoNaUrl(t), 0);
export const custoId = (id: string) => tamanhoNaUrl(termoIn(id));

/**
 * Divide as chaves (sem repetidas) em blocos cuja lista cabe no orçamento da
 * URL e tem no máximo `maximo` itens. Uma chave que sozinha passa do
 * orçamento fica de fora da busca (não acha par: o item entra como novo e,
 * daí em diante, casa pelo id externo), para nenhuma URL passar do limite.
 */
export function blocosPorTamanho(
  chaves: readonly string[], custo: (k: string) => number,
  orcamento = ORCAMENTO_DA_LISTA, maximo = MAX_POR_BLOCO,
): string[][] {
  const out: string[][] = [];
  let atual: string[] = [];
  let usado = 0;
  for (const k of new Set(chaves)) {
    const c = custo(k);
    if (c > orcamento) continue;
    if (atual.length && (usado + c > orcamento || atual.length >= maximo)) {
      out.push(atual);
      atual = [];
      usado = 0;
    }
    atual.push(k);
    usado += c;
  }
  if (atual.length) out.push(atual);
  return out;
}
