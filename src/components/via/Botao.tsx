import { forwardRef, type ButtonHTMLAttributes, type MouseEvent, type ReactNode } from "react";
import { Giro } from "./Giro";
import { cx, type Classes } from "./cx";
import estilos from "./Botao.module.css";

const s = estilos as Classes<"botao" | "icone" | "depois" | "rotulo">;

export type VarianteBotao = "principal" | "contorno" | "suave" | "discreto" | "perigo";
/** compacto 36 · padrao 44 (`normal` é o mesmo) · grande 50. */
export type TamanhoBotao = "compacto" | "padrao" | "normal" | "grande";

/** Props visuais comuns a `Botao`, `BotaoLink` e `AncoraBotao`. */
export type PropsVisuaisBotao = {
  /** principal: a ação do bloco (navy) · contorno: alternativa · suave: ação dentro de
      linha (ciano claro, texto navy) · discreto: terciária · perigo: destrutiva. */
  variante?: VarianteBotao;
  /** compacto 36 · padrao/normal 44 · grande 50. */
  tamanho?: TamanhoBotao;
  largo?: boolean;
  icone?: ReactNode;
  /** Ícone depois do rótulo (a seta do CTA). Desliza 3px no hover. */
  iconeDepois?: ReactNode;
  children: ReactNode;
};

/** Miolo compartilhado: ícone ou giro, rótulo e ícone final. */
export function ConteudoBotao({
  carregando,
  icone,
  iconeDepois,
  children,
}: {
  carregando?: boolean;
  icone?: ReactNode;
  iconeDepois?: ReactNode;
  children: ReactNode;
}) {
  return (
    <>
      {carregando ? (
        <Giro tamanho={18} />
      ) : icone ? (
        <span className={s.icone} aria-hidden="true">
          {icone}
        </span>
      ) : null}
      <span className={s.rotulo} data-rotulo>
        {children}
      </span>
      {iconeDepois && !carregando ? (
        <span className={cx(s.icone, s.depois)} aria-hidden="true">
          {iconeDepois}
        </span>
      ) : null}
    </>
  );
}

/** Atributos de dados que `Botao`, `BotaoLink` e o CSS compartilham. */
export function dadosBotao({
  variante,
  tamanho,
  largo,
}: Pick<PropsVisuaisBotao, "variante" | "tamanho" | "largo">) {
  return {
    "data-variante": variante ?? "principal",
    "data-tamanho": !tamanho || tamanho === "normal" ? "padrao" : tamanho,
    "data-largo": largo || undefined,
  };
}

export const classeBotao = s.botao;

/**
 * Clique de um botão que está `carregando`: não faz nada (nem envia o formulário). O
 * botão fica com `aria-disabled` em vez de `disabled`, para o foco do teclado não cair
 * no `body` quando o envio começa.
 */
export function cliqueTravado<E extends HTMLElement>(
  carregando: boolean,
  aoClicar: ((e: MouseEvent<E>) => void) | undefined,
) {
  return (e: MouseEvent<E>) => {
    if (carregando) {
      e.preventDefault();
      return;
    }
    aoClicar?.(e);
  };
}

export type PropsBotao = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> &
  PropsVisuaisBotao & {
    /** Mostra o giro no lugar do ícone e trava o botão sem mudar a largura. O botão
        continua focável (`aria-disabled`, não `disabled`) e o clique não faz nada. */
    carregando?: boolean;
  };

/**
 * Botão da identidade. Pílula, uma ação principal por bloco.
 * CTA de navegação é `BotaoLink`, nunca `Botao` + `navigate()`.
 */
export const Botao = forwardRef<HTMLButtonElement, PropsBotao>(function Botao(
  {
    variante = "principal",
    tamanho = "padrao",
    largo = false,
    carregando = false,
    icone,
    iconeDepois,
    children,
    className,
    disabled,
    type = "button",
    onClick,
    ...resto
  },
  ref,
) {
  return (
    <button
      {...resto}
      ref={ref}
      type={type}
      className={cx(s.botao, className)}
      {...dadosBotao({ variante, tamanho, largo })}
      disabled={disabled}
      aria-disabled={carregando || undefined}
      aria-busy={carregando || undefined}
      onClick={cliqueTravado(carregando, onClick)}
    >
      <ConteudoBotao carregando={carregando} icone={icone} iconeDepois={iconeDepois}>
        {children}
      </ConteudoBotao>
    </button>
  );
});
