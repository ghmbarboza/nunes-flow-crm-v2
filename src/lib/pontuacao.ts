/**
 * A pontuação dos contatos (docs/spec-ux-analises.md): o nome na tela é sempre
 * "Pontuação", e o número vem em pontos.
 */

/** O valor do parâmetro `ordem` de Contatos que põe a maior pontuação primeiro. */
export const ORDEM_POR_PONTUACAO = "pontuacao";

/** Contatos na ordem da pontuação: aonde leva o endereço antigo /lead-scoring. */
export const CAMINHO_DOS_CONTATOS_POR_PONTUACAO = `/contacts?ordem=${ORDEM_POR_PONTUACAO}`;

/** As regras da pontuação, em Configurações › Vendas. */
export const CAMINHO_DAS_REGRAS_DA_PONTUACAO = "/settings/pontuacao";

const inteiro = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });

/** "82 pontos", "1 ponto", "-1 ponto", "0 pontos", "1.250 pontos". */
export function pontosPorExtenso(n: number): string {
  return `${inteiro.format(n)} ${Math.abs(n) === 1 ? "ponto" : "pontos"}`;
}

/** A variação de um evento do histórico: "+10", "-5", "0". */
export function variacaoDePontos(n: number): string {
  return n > 0 ? `+${inteiro.format(n)}` : inteiro.format(n);
}

/**
 * O motivo do histórico como a tela mostra. A function da IA grava "IA qualificou na
 * conversa (score 82)", e o número da IA não se chama "score" na tela (decisão 3 da spec).
 * As linhas antigas ficam no banco como estão: a troca é só na leitura.
 */
export function motivoNaTela(motivo: string): string {
  const ia = /^IA qualificou na conversa \(score (\d+)\)$/i.exec(motivo.trim());
  if (ia) return `A IA qualificou o contato na conversa (${ia[1]} de 100)`;
  return motivo.replace(/\(score (\d+)\)/gi, "($1 de 100)");
}
