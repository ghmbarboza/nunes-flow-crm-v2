/**
 * Limites da previsão de fechamento do negócio (formulário de criar e editar).
 *
 * Arquivo puro. As datas são "AAAA-MM-DD" e `hoje` é o dia de Brasília
 * (`diaDeBrasilia(new Date())` de `src/lib/painel.ts`), nunca `toISOString()`.
 */

/** Quantos anos à frente a previsão pode ir (até 31/12 desse ano). */
export const ANOS_DA_PREVISAO = 5;

export interface LimitesDaPrevisao {
  min: string;
  max: string;
}

const FORMATO = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Data real com ano de 4 dígitos: o campo de data aceita "20266-01-01" e "2026-02-30" não existe. */
function dataValida(dia: string): boolean {
  const m = FORMATO.exec(dia);
  if (!m) return false;
  const [ano, mes, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  // setUTCFullYear porque Date.UTC joga os anos 0 a 99 para 1900 a 1999.
  const data = new Date(0);
  data.setUTCFullYear(ano, mes - 1, d);
  return data.getUTCFullYear() === ano && data.getUTCMonth() === mes - 1 && data.getUTCDate() === d;
}

/** 31/12 de daqui a 5 anos, contado a partir do ano de `hoje`. */
function ultimoDia(hoje: string): string {
  return `${Number(hoje.slice(0, 4)) + ANOS_DA_PREVISAO}-12-31`;
}

/**
 * `min` e `max` do campo. A data já gravada fora do limite continua aceita
 * se não for trocada, por isso os limites se abrem até ela.
 */
export function limitesDaPrevisao(hoje: string, gravada?: string | null): LimitesDaPrevisao {
  let min = hoje;
  let max = ultimoDia(hoje);
  if (gravada && dataValida(gravada)) {
    // Com 4 dígitos no ano, comparar o texto é comparar a data.
    if (gravada < min) min = gravada;
    if (gravada > max) max = gravada;
  }
  return { min, max };
}

/**
 * null quando vazio, igual à gravada, ou entre hoje e o limite com ano de 4
 * dígitos. Data trocada vale só de hoje até o limite, mesmo que a gravada
 * fosse mais antiga.
 */
export function erroDaPrevisao(valor: string, hoje: string, gravada?: string | null): string | null {
  const dia = valor.trim();
  if (!dia) return null;
  if (gravada && dia === gravada) return null;
  const max = ultimoDia(hoje);
  if (dataValida(dia) && dia >= hoje && dia <= max) return null;
  return mensagemDaPrevisao(hoje);
}

/** A mensagem de erro da previsão, também para a data digitada pela metade. */
export function mensagemDaPrevisao(hoje: string): string {
  return `A previsão de fechamento vai de hoje até 31/12/${ultimoDia(hoje).slice(0, 4)}.`;
}
