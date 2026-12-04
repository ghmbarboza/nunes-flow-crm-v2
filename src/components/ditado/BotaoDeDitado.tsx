import { Mic } from "lucide-react";
import { cx, type Classes } from "@/components/via/cx";
import type { Ditado } from "@/hooks/useDitado";
import { TEXTOS_DO_DITADO } from "@/lib/ditado";
import estilos from "./BotaoDeDitado.module.css";

const s = estilos as Classes<"ditar">;

/**
 * O microfone ao lado do enviar (docs/spec-ditado-por-voz.md). Quem chama `useDitado`
 * é o compositor; aqui só o botão. Some sem o ditado no navegador.
 */
export interface PropsDoBotaoDeDitado {
  ditado: Ditado;
  /** Só desliga o botão; parar o ditado ao travar fica com o compositor. */
  travado?: boolean;
  /** A margem que alinha o botão com o enviar de cada compositor. */
  className?: string;
}

export function BotaoDeDitado({ ditado, travado, className }: PropsDoBotaoDeDitado): JSX.Element | null {
  if (!ditado.suportado) return null;
  return (
    <button
      // "button": no painel o enviar é submit dentro de um form; ditar não envia.
      type="button"
      className={cx(s.ditar, className)}
      aria-label={TEXTOS_DO_DITADO.ditar}
      aria-pressed={ditado.ouvindo}
      data-testid="ditado-botao"
      disabled={travado}
      // O toque não tira o foco do campo: o teclado do celular continua aberto.
      onMouseDown={(e) => e.preventDefault()}
      onClick={ditado.alternar}
    >
      <Mic size={20} strokeWidth={1.75} aria-hidden="true" />
    </button>
  );
}
