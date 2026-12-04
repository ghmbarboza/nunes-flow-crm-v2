import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { Dica } from "./Dica";
import { Giro } from "./Giro";
import { cliqueTravado } from "./Botao";
import { cx, type Classes } from "./cx";
import estilos from "./BotaoIcone.module.css";

const s = estilos as Classes<"botao" | "icone" | "ponto">;

export type PropsBotaoIcone = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "aria-label" | "children"> & {
  /** Nome acessível (vira `aria-label`) e texto da dica. Obrigatório. */
  rotulo: string;
  variante?: "contorno" | "suave" | "discreto" | "principal";
  /** compacto 36 · padrão 44 (na plataforma, a partir de 900 px: 34 e 40); círculo na
   *  jornada, canto de 10 na plataforma (`--via-r-icone`). */
  tamanho?: "compacto" | "padrao";
  /** Sobre o palco navy (o menu lateral): ícone claro e hover em branco translúcido. */
  sobrePalco?: boolean;
  /** Botão de alternância: vira `aria-pressed`. */
  pressionado?: boolean;
  carregando?: boolean;
  /** Ponto ciano no canto (há algo novo). */
  ponto?: boolean;
  /** Desliga a dica com o rótulo (quando o texto já está visível ao lado). */
  semDica?: boolean;
  ladoDica?: "cima" | "baixo";
  /** Alinhamento do balão com o botão (`Dica`). */
  alinharDica?: "inicio" | "centro" | "fim";
  /** Ícone já renderizado: 18 no compacto, 20 no padrão. */
  icone: ReactNode;
};

/** Botão só com ícone. O rótulo aparece como dica no hover e no foco por teclado. */
export const BotaoIcone = forwardRef<HTMLButtonElement, PropsBotaoIcone>(function BotaoIcone(
  {
    rotulo,
    variante = "contorno",
    tamanho = "padrao",
    sobrePalco = false,
    pressionado,
    carregando = false,
    ponto = false,
    semDica = false,
    ladoDica = "baixo",
    alinharDica = "centro",
    icone,
    className,
    disabled,
    type = "button",
    onClick,
    ...resto
  },
  ref,
) {
  const botao = (
    <button
      {...resto}
      ref={ref}
      type={type}
      className={cx(s.botao, className)}
      data-variante={variante}
      data-tamanho={tamanho}
      data-palco={sobrePalco || undefined}
      aria-label={rotulo}
      aria-pressed={pressionado}
      aria-busy={carregando || undefined}
      aria-disabled={carregando || undefined}
      disabled={disabled}
      onClick={cliqueTravado(carregando, onClick)}
    >
      {carregando ? (
        <Giro tamanho={tamanho === "compacto" ? 16 : 18} />
      ) : (
        <span className={s.icone} aria-hidden="true">
          {icone}
        </span>
      )}
      {ponto ? <span className={s.ponto} aria-hidden="true" /> : null}
    </button>
  );

  if (semDica) return botao;
  return (
    <Dica rotulo={rotulo} lado={ladoDica} alinhamento={alinharDica}>
      {botao}
    </Dica>
  );
});
