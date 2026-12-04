import { cloneElement, isValidElement, useEffect, useState, type ReactElement, type ReactNode } from "react";
import { cx, type Classes } from "./cx";
import estilos from "./Dica.module.css";

const s = estilos as Classes<"dica" | "balao">;

type Props = {
  /** Repete o rótulo ou explica um ícone. Nunca carrega informação necessária. */
  rotulo: string;
  lado?: "cima" | "baixo" | "direita";
  /**
   * Onde o balão encosta, nos lados `cima` e `baixo`. `centro` (padrão) centraliza
   * no filho; `fim` alinha a borda direita do balão à do filho, `inicio` a esquerda.
   */
  alinhamento?: "inicio" | "centro" | "fim";
  /**
   * Com `id`, o balão vira `role="tooltip"` e o filho ganha `aria-describedby`.
   * Sem `id`, o balão é só visual (`aria-hidden`): é o caso em que ele REPETE o
   * nome acessível do filho, e ler duas vezes o mesmo texto é ruído.
   */
  id?: string;
  className?: string;
  /** O elemento focável. */
  children: ReactNode;
};

/**
 * Dica em CSS: aparece no hover e quando o filho recebe foco por teclado, com um
 * atraso curto (`--via-t-estado`) para não piscar ao passar o mouse. Esc fecha
 * (WCAG 1.4.13): ela só volta depois que o ponteiro sai e o foco sai do filho.
 */
export function Dica({ rotulo, lado = "cima", alinhamento = "centro", id, className, children }: Props) {
  const [sobre, setSobre] = useState(false);
  const [focada, setFocada] = useState(false);
  const [fechada, setFechada] = useState(false);
  const aberta = sobre || focada;

  // Esc vale enquanto ela pode estar na tela, venha a tecla de onde vier (com o
  // ponteiro em cima, o foco pode estar em outro lugar).
  useEffect(() => {
    if (!aberta || fechada) return;
    const aoTeclar = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFechada(true);
    };
    document.addEventListener("keydown", aoTeclar);
    return () => document.removeEventListener("keydown", aoTeclar);
  }, [aberta, fechada]);

  useEffect(() => {
    if (!aberta) setFechada(false);
  }, [aberta]);

  const filho =
    id && isValidElement(children)
      ? cloneElement(children as ReactElement<{ "aria-describedby"?: string }>, {
          "aria-describedby": id,
        })
      : children;

  return (
    <span
      className={cx(s.dica, className)}
      data-lado={lado}
      data-alinhamento={alinhamento === "centro" ? undefined : alinhamento}
      data-fechada={fechada || undefined}
      onPointerEnter={() => setSobre(true)}
      onPointerLeave={() => setSobre(false)}
      onFocus={() => setFocada(true)}
      onBlur={() => setFocada(false)}
    >
      {filho}
      <span className={s.balao} id={id} role={id ? "tooltip" : undefined} aria-hidden={id ? undefined : true}>
        {rotulo}
      </span>
    </span>
  );
}
