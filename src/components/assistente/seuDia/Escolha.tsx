import type { ReactNode } from "react";
import { Check } from "lucide-react";
import type { Classes } from "@/components/via/cx";
import estilos from "./SeuDia.module.css";

const s = estilos as Classes<"escolha" | "nativo" | "bolinha" | "caixinha">;

export interface PropsDaEscolha {
  tipo: "radio" | "checkbox";
  /** O nome do grupo (radio). */
  nome?: string;
  valor?: string;
  marcado: boolean;
  desabilitado?: boolean;
  aoMudar: (marcado: boolean) => void;
  testId?: string;
  children: ReactNode;
}

/**
 * Uma escolha em pílula dos cartões do Seu dia: a etapa no "Mover etapa" e o
 * vínculo no "Criar tarefa". O controle nativo cobre a pílula inteira (alvo de
 * 44 px), e a marca desenhada mostra o estado, não só a cor.
 */
export function Escolha({ tipo, nome, valor, marcado, desabilitado, aoMudar, testId, children }: PropsDaEscolha) {
  return (
    <label className={s.escolha} data-marcado={marcado || undefined}>
      <input
        type={tipo}
        className={s.nativo}
        name={nome}
        value={valor}
        checked={marcado}
        disabled={desabilitado}
        onChange={(e) => aoMudar(e.target.checked)}
        data-testid={testId}
      />
      {tipo === "radio" ? (
        <span className={s.bolinha} aria-hidden="true" />
      ) : (
        <span className={s.caixinha} aria-hidden="true">
          {marcado ? <Check size={14} strokeWidth={2.5} /> : null}
        </span>
      )}
      <span>{children}</span>
    </label>
  );
}
