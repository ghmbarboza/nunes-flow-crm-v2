import type { ReactNode } from "react";
import { X } from "lucide-react";
import { cx, type Classes } from "./cx";
import estilos from "./Chip.module.css";

const s = estilos as Classes<"chip" | "alvo" | "icone" | "total" | "remover">;

type Props = {
  rotulo: string;
  /** Filtro de alternância: vira `aria-pressed`. Exige `aoClicar`. */
  selecionado?: boolean;
  aoClicar?: () => void;
  /** Filtro ativo removível: mostra o x de 24 dentro do chip. */
  aoRemover?: () => void;
  /** Contagem de resultados do filtro, em mono. Entra no nome do botão ("Todos, 7"). */
  total?: number;
  icone?: ReactNode;
  desabilitado?: boolean;
  /** O `data-testid` do botão (sem `aoClicar`, o do chip): os e2e acham cada filtro por ele. */
  testId?: string;
  className?: string;
};

/**
 * Filtro em pílula de 36. Sem `aoClicar` nem `aoRemover`, é só rótulo (filtro
 * aplicado, sem ação aqui).
 */
export function Chip({
  rotulo, selecionado, aoClicar, aoRemover, total, icone, desabilitado = false, testId, className,
}: Props) {
  const totalNaTela = typeof total === "number" ? total.toLocaleString("pt-BR") : null;
  const miolo = (
    <>
      {icone ? (
        <span className={s.icone} aria-hidden="true">
          {icone}
        </span>
      ) : null}
      <span>{rotulo}</span>
      {totalNaTela !== null ? <span className={s.total}>{totalNaTela}</span> : null}
    </>
  );

  return (
    <span
      className={cx(s.chip, className)}
      data-selecionado={selecionado || undefined}
      data-removivel={aoRemover ? "" : undefined}
      data-testid={aoClicar ? undefined : testId}
    >
      {aoClicar ? (
        <button
          type="button"
          className={s.alvo}
          aria-pressed={selecionado}
          // Com o total, o leitor de tela ouve "Todos, 7" (e não "Todos7"), como no Segmentado.
          aria-label={totalNaTela !== null ? `${rotulo}, ${totalNaTela}` : undefined}
          onClick={aoClicar}
          disabled={desabilitado}
          data-testid={testId}
        >
          {miolo}
        </button>
      ) : (
        <span className={s.alvo}>{miolo}</span>
      )}
      {aoRemover ? (
        <button
          type="button"
          className={s.remover}
          aria-label={`Remover ${rotulo}`}
          onClick={aoRemover}
          disabled={desabilitado}
        >
          <X size={14} strokeWidth={2} aria-hidden="true" />
        </button>
      ) : null}
    </span>
  );
}
