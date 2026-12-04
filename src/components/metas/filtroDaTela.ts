import { ASSIGN_INDIVIDUAL, ASSIGN_TEAM } from "@/hooks/useSalesGoals";
import { definicaoDaMetrica, periodosSeCruzam, type Periodo } from "@/lib/metas";

/** O valor do filtro de responsável que mostra todas as metas. */
export const TODOS_OS_RESPONSAVEIS = "__todos__";

type MetaNoFiltro = {
  assign_type: string;
  user_id: string | null;
  period_start: string;
  period_end: string;
};

/**
 * A meta aparece com o período e o responsável escolhidos na tela? A página filtra a lista
 * com ela, e a janela usa a mesma regra para saber se precisa avisar que a meta sumiu.
 * `responsavel` é o valor do filtro: todos, o time (`ASSIGN_TEAM`) ou o id da pessoa.
 */
export function metaAparece(meta: MetaNoFiltro, periodo: Pick<Periodo, "inicio" | "fim">, responsavel: string): boolean {
  const { periodo: noPeriodo, responsavel: doResponsavel } = oQueBate(meta, periodo, responsavel);
  return noPeriodo && doResponsavel;
}

/** Cada metade da regra de `metaAparece`, para a janela dizer só o que não bate. */
export function oQueBate(
  meta: MetaNoFiltro,
  periodo: Pick<Periodo, "inicio" | "fim">,
  responsavel: string,
): { periodo: boolean; responsavel: boolean } {
  return {
    periodo: periodosSeCruzam({ inicio: meta.period_start, fim: meta.period_end }, periodo),
    responsavel:
      responsavel === TODOS_OS_RESPONSAVEIS ||
      (responsavel === ASSIGN_TEAM
        ? meta.assign_type === ASSIGN_TEAM
        : meta.assign_type === ASSIGN_INDIVIDUAL && meta.user_id === responsavel),
  };
}

/** O nome que a pessoa deu à meta, ou o nome da métrica. */
export function tituloDaMeta(meta: { name: string | null; goal_type: string }): string {
  return meta.name?.trim() || definicaoDaMetrica(meta.goal_type)?.label || meta.goal_type;
}
