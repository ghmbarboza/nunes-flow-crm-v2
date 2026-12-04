import { Check } from "lucide-react";
import { ETAPAS, ROTULO_DA_ETAPA, type Etapa } from "./estado";

/** A trilha do Studio: o que já passou, onde está, o que falta. */
export function TrilhaStudio({ etapa }: { etapa: Etapa }) {
  const indice = ETAPAS.indexOf(etapa);
  return (
    <ol className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs" aria-label="Etapas da integração" data-testid="studio-trilha">
      {ETAPAS.map((e, i) => {
        const feito = i < indice;
        const atual = i === indice;
        return (
          <li
            key={e}
            className={["flex items-center gap-1.5", atual ? "font-medium text-[var(--via-text-primary)]" : "text-[var(--via-text-muted)]"].join(" ")}
            aria-current={atual ? "step" : undefined}
            data-estado={feito ? "feito" : atual ? "atual" : "pendente"}
          >
            {feito
              ? <Check className="via-check-pop h-3 w-3 text-[var(--via-success)]" strokeWidth={2.5} aria-hidden />
              : <span className={`h-1.5 w-1.5 rounded-full ${atual ? "bg-[var(--via-navy)]" : "bg-[var(--via-border)]"}`} aria-hidden />}
            {ROTULO_DA_ETAPA[e]}
          </li>
        );
      })}
    </ol>
  );
}
