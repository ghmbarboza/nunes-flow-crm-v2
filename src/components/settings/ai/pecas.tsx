import type { ReactNode } from "react";
import { s } from "./estilos";

/** O rótulo visível de um Select: a peça do kit (antes era uma cópia daqui). */
export { CampoDeEscolha } from "@/components/via";

/** O interruptor com o texto ao lado: tocar no texto também liga e desliga. */
export function LinhaDoInterruptor({ texto, children }: { texto: ReactNode; children: ReactNode }) {
  return (
    <label className={s.interruptor}>
      {children}
      <span>{texto}</span>
    </label>
  );
}

/**
 * A pergunta antes de apagar (CFG-13): o `Confirmar` de Configurações, com o mesmo nome
 * de antes para a IA não mudar. Apagar não se desfaz.
 */
export { Confirmar as ConfirmarApagar } from "@/components/settings/Confirmar";
