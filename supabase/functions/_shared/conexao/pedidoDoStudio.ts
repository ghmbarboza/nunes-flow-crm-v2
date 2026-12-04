// As decisões de segurança do integration-studio para a conversa "conectar o
// sistema" (módulo puro; o index.ts só lê a conexão do banco e chama daqui).
//
// - `sistemaDaAnalise`: qual cartão do catálogo o `analisar` usa e se a
//   receita sai assinada. Com a conexão no pedido, vale o sistema da LINHA,
//   mesmo nulo (fora do catálogo): é o que a `conexao preparar` vai ler. O
//   `sistema` do pedido só vale sem conexão (e aí, fora do catálogo, a análise
//   nem começa: sem conexão não há para quem assinar).
// - `portaoDoCorrigir`: fora do catálogo, o `corrigir` só aceita a receita
//   que já está assinada para esta org, esta conexão e estes hosts; senão a
//   correção assinaria um host qualquer (viraria carimbo). No catálogo, quem
//   decide o domínio é o cartão, e nada se assina. Sem conexão no pedido (o
//   Studio da equipe), corrige como antes da guarda: sem portão e sem
//   assinar. A receita que sai sem assinatura não passa no `preparar` fora do
//   catálogo, então isso não abre a guarda.

import { conferirCartao } from "./cartaoAssinado.ts";

/** O que o studio precisa saber do cartão do catálogo: se ele já tem a receita conferida. */
export interface CartaoParaDecidir {
  receita?: unknown;
}

/** A conexão do pedido, já lida do banco e conferida como da org de quem pede. */
export interface ConexaoDoPedido {
  id: string;
  sistema: string | null;
}

/** O pedido traz uma conexão? `ferramenta_id` ausente ou null: não (qualquer outro valor é conferido no banco). */
export function pedeConexao(ferramentaId: unknown): boolean {
  return ferramentaId !== undefined && ferramentaId !== null;
}

const temReceita = (c: CartaoParaDecidir | null): boolean => c?.receita !== null && c?.receita !== undefined;

export const ERRO_FALTA_CONEXAO = "Falta dizer qual conexão.";

/**
 * O cartão que o `analisar` usa e se a receita sai assinada.
 * `exigeConexao`: fora do catálogo (ou cartão sem receita) e sem conexão no
 * pedido; o handler recusa sem gastar a IA.
 */
export function sistemaDaAnalise<S extends CartaoParaDecidir>(
  p: { conexao: ConexaoDoPedido | null; sistemaDoPedido: unknown },
  buscar: (id: string) => S | null,
): { sistema: S | null; assinar: boolean; exigeConexao: boolean } {
  const id = p.conexao ? p.conexao.sistema : (typeof p.sistemaDoPedido === "string" ? p.sistemaDoPedido : null);
  const sistema = id ? buscar(id) : null;
  const assinar = !temReceita(sistema);
  return { sistema, assinar, exigeConexao: assinar && !p.conexao };
}

/**
 * O portão do `corrigir` de uma receita com leituras. `ok: false`: a receita
 * não é a que foi assinada para esta conexão (recusa `dominio_nao_aprovado`,
 * sem chamar a IA). `ok: true`: corrige, e `assinar` diz se a corrigida sai
 * assinada para a conexão.
 */
export async function portaoDoCorrigir<S extends CartaoParaDecidir>(
  p: { segredo: string; org_id: string; conexao: ConexaoDoPedido | null; receita: unknown; hosts: unknown; assinatura: unknown },
  buscar: (id: string) => S | null,
): Promise<{ ok: true; assinar: boolean } | { ok: false }> {
  if (!p.conexao) return { ok: true, assinar: false };
  const cartao = p.conexao.sistema ? buscar(p.conexao.sistema) : null;
  if (temReceita(cartao)) return { ok: true, assinar: false };
  const hosts = Array.isArray(p.hosts) ? p.hosts.filter((h): h is string => typeof h === "string") : null;
  if (!hosts || typeof p.assinatura !== "string") return { ok: false };
  const valida = await conferirCartao(p.segredo, { org_id: p.org_id, ferramenta_id: p.conexao.id, hosts, receita: p.receita }, p.assinatura);
  return valida ? { ok: true, assinar: true } : { ok: false };
}
