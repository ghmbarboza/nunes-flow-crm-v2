import type { Intervalo, Ponto } from "@/lib/painel";

/**
 * As pontas da linha que somam menos dias que as outras. Arquivo à parte (sem
 * componente) para o gráfico e o cartão usarem a mesma regra.
 */

/**
 * O primeiro ponto cortado pela janela (semana que não começa na segunda, mês que
 * não começa no dia 1) soma menos dias que os outros: parece uma queda que não houve.
 * O gráfico deixa essa ponta tracejada, e a linha pequena do cartão a deixa de fora.
 */
export function comecoCortado(pontos: Ponto[], intervalo: Intervalo, janelaFixa: boolean): boolean {
  if (!janelaFixa || pontos.length < 2) return false;
  const inicio = pontos[0].inicio;
  if (intervalo === "semana") return new Date(`${inicio}T12:00:00Z`).getUTCDay() !== 1;
  if (intervalo === "mes") return !inicio.endsWith("-01");
  return false;
}

/**
 * Os valores da linha pequena: sem as pontas que somam menos dias (o último ponto,
 * em andamento, e o começo cortado pela janela). O gráfico grande as mostra
 * tracejadas; a linha pequena não tem como, e a queda ali não é real.
 */
export function valoresDaTendencia(pontos: Ponto[], intervalo: Intervalo, janelaFixa: boolean): number[] {
  const inicio = comecoCortado(pontos, intervalo, janelaFixa) ? 1 : 0;
  return pontos.slice(inicio, -1).map((p) => p.valor);
}
