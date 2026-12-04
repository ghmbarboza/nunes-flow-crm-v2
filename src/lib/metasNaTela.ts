import { formatCurrency } from "@/lib/format";
import type { Metrica, Periodo, Unidade } from "@/lib/metas";

/**
 * O que a tela de Metas mostra a partir das contas (docs/spec-ux-analises.md): o valor, o
 * período por extenso e o ritmo da meta. As contas continuam em `_shared/metas.ts`.
 */

/** O valor de uma meta como a tela mostra. A saída é a de antes desta PR: os números não mudam. */
export function formatarValorDaMeta(unidade: Unidade, valor: number): string {
  if (unidade === "moeda") return formatCurrency(valor);
  if (unidade === "percentual") return `${valor.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
  if (unidade === "horas") return `${valor.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}h`;
  return String(Math.round(valor));
}

const MESES = [
  "janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
];
const MESES_CURTOS = ["jan.", "fev.", "mar.", "abr.", "maio", "jun.", "jul.", "ago.", "set.", "out.", "nov.", "dez."];

function partes(iso: string): [number, number, number] {
  const [a, m, d] = iso.slice(0, 10).split("-").map(Number);
  return [a, m, d];
}

/** "1 de dez." (o ano só quando pedido). */
function diaCurto(iso: string, comAno = false): string {
  const [a, m, d] = partes(iso);
  return comAno ? `${d} de ${MESES_CURTOS[m - 1]} de ${a}` : `${d} de ${MESES_CURTOS[m - 1]}`;
}

/**
 * O período por extenso: "novembro de 2026", "4º trimestre de 2026", "2º semestre de 2026",
 * "2026". Semana e datas livres: "23 a 29 de nov. de 2026", "28 de nov. a 3 de dez. de 2026".
 */
export function rotuloDoPeriodo(p: Periodo): string {
  const [ai, mi, di] = partes(p.inicio);
  const [af, mf, df] = partes(p.fim);
  if (p.tipo === "mes") return `${MESES[mi - 1]} de ${ai}`;
  if (p.tipo === "trimestre") return `${Math.ceil(mi / 3)}º trimestre de ${ai}`;
  if (p.tipo === "semestre") return `${mi <= 6 ? 1 : 2}º semestre de ${ai}`;
  if (p.tipo === "ano") return String(ai);
  if (p.inicio === p.fim) return diaCurto(p.inicio, true);
  if (ai !== af) return `${diaCurto(p.inicio, true)} a ${diaCurto(p.fim, true)}`;
  if (mi !== mf) return `${diaCurto(p.inicio)} a ${diaCurto(p.fim, true)}`;
  return `${di} a ${df} de ${MESES_CURTOS[mf - 1]} de ${af}`;
}

/** As métricas que somam ao longo do período: só nelas o ritmo faz sentido. */
export const METRICAS_QUE_SOMAM: readonly Metrica[] = [
  "revenue", "deals", "deals_created", "min_deal_value", "contacts", "activities",
];

export type RitmoDaMeta =
  /** Taxa, ticket médio, tempo de resposta ou meta sem alvo: não há ritmo. */
  | { tipo: "sem-ritmo" }
  /** O período ainda não começou. */
  | { tipo: "futura"; comecaEm: string }
  /** Já bateu, em qualquer dia. */
  | { tipo: "batida" }
  /** Dentro do período, ainda sem bater. `diasRestantes` conta hoje. */
  | { tipo: "andando"; falta: number; diasRestantes: number; noRitmo: boolean }
  /** O período acabou sem bater. */
  | { tipo: "terminou"; faltou: number };

const diaNumero = (iso: string) => {
  const [a, m, d] = partes(iso);
  return Date.UTC(a, m - 1, d) / 86_400_000;
};

/**
 * O ritmo da meta em `hoje` (dia de Brasília, AAAA-MM-DD). No ritmo é ter feito pelo menos a
 * parte do alvo igual à parte do período que já passou (no primeiro dia, qualquer valor está
 * no ritmo). Realizado nulo conta como zero.
 */
export function ritmoDaMeta(
  meta: { goal_type: string; target_value: number; period_start: string; period_end: string },
  realizado: number | null,
  hoje: string,
): RitmoDaMeta {
  const alvo = Number(meta.target_value);
  if (!(METRICAS_QUE_SOMAM as readonly string[]).includes(meta.goal_type) || !(alvo > 0)) return { tipo: "sem-ritmo" };
  // Só o dia: com hora, "2026-11-30T10:00" > "2026-11-30" daria a meta por terminada no último dia.
  const dia = hoje.slice(0, 10);
  const inicio = meta.period_start.slice(0, 10);
  const fim = meta.period_end.slice(0, 10);
  const feito = realizado ?? 0;
  if (dia < inicio) return { tipo: "futura", comecaEm: inicio };
  if (feito >= alvo) return { tipo: "batida" };
  if (dia > fim) return { tipo: "terminou", faltou: alvo - feito };
  const total = diaNumero(fim) - diaNumero(inicio) + 1;
  const passados = diaNumero(dia) - diaNumero(inicio);
  return {
    tipo: "andando",
    falta: alvo - feito,
    diasRestantes: diaNumero(fim) - diaNumero(dia) + 1,
    noRitmo: feito / alvo >= passados / total,
  };
}

/** "Falta 1" ou "Faltam 3" (e o passado: "Faltou", "Faltaram"). Dinheiro vai sempre no plural. */
function verbo(unidade: Unidade, valor: number, passado: boolean): string {
  const um = unidade === "quantidade" && Math.round(valor) === 1;
  if (passado) return um ? "Faltou" : "Faltaram";
  return um ? "Falta" : "Faltam";
}

/**
 * A frase do ritmo no cartão: "Faltam R$ 20.000,00 em 6 dias", "Último dia: falta 1",
 * "Começa em 1 de dez.", "Faltaram 3". Null quando não há o que dizer (sem ritmo ou batida).
 * Com `hoje`, a data de início leva o ano quando ele é outro.
 */
export function fraseDoRitmo(ritmo: RitmoDaMeta, unidade: Unidade, hoje?: string): string | null {
  if (ritmo.tipo === "futura") {
    const outroAno = !!hoje && hoje.slice(0, 4) !== ritmo.comecaEm.slice(0, 4);
    return `Começa em ${diaCurto(ritmo.comecaEm, outroAno)}`;
  }
  if (ritmo.tipo === "terminou") return `${verbo(unidade, ritmo.faltou, true)} ${formatarValorDaMeta(unidade, ritmo.faltou)}`;
  if (ritmo.tipo !== "andando") return null;
  const quanto = `${verbo(unidade, ritmo.falta, false)} ${formatarValorDaMeta(unidade, ritmo.falta)}`;
  // "até hoje" se lia como "até agora": o último dia diz que é o último.
  if (ritmo.diasRestantes === 1) return `Último dia: ${quanto.charAt(0).toLowerCase()}${quanto.slice(1)}`;
  return `${quanto} em ${ritmo.diasRestantes} dias`;
}

/** O selo do ritmo, só com a meta andando: menta no ritmo, areia atrás. */
export function seloDoRitmo(ritmo: RitmoDaMeta): { texto: "No ritmo" | "Atrás do ritmo"; tom: "menta" | "areia" } | null {
  if (ritmo.tipo !== "andando") return null;
  return ritmo.noRitmo ? { texto: "No ritmo", tom: "menta" } : { texto: "Atrás do ritmo", tom: "areia" };
}
