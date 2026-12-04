import type { ReactNode } from "react";
import { cx, type Classes } from "./cx";
import estilos from "./Selo.module.css";

const s = estilos as Classes<"selo" | "icone">;

export type TomSelo = "menta" | "areia" | "lilas" | "ciano" | "neutro";

type Props = {
  /** Fundo suave; o texto é sempre navy. */
  tom?: TomSelo;
  /** categoria: fundo suave · fato: contorno, tinta de apoio ("Recomendado"). */
  variante?: "categoria" | "fato";
  compacto?: boolean;
  icone?: ReactNode;
  className?: string;
  children: ReactNode;
};

/**
 * Categoria, sentence-case. **Nunca estado** (estado é `Estado`, texto + ícone) e
 * nunca botão: o selo não disputa com a ação nem com o ciano de "onde você está".
 */
export function Selo({ tom = "neutro", variante = "categoria", compacto = false, icone, className, children }: Props) {
  return (
    <span
      className={cx(s.selo, className)}
      data-tom={variante === "fato" ? undefined : tom}
      data-variante={variante}
      data-compacto={compacto || undefined}
    >
      {icone ? (
        <span className={s.icone} aria-hidden="true">
          {icone}
        </span>
      ) : null}
      {children}
    </span>
  );
}
