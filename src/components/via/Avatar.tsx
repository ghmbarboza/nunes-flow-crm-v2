import { iniciais } from "./iniciais";
import { cx, type Classes } from "./cx";
import estilos from "./Avatar.module.css";

const s = estilos as Classes<"avatar" | "foto">;

type Props = {
  nome: string;
  /** Foto real. Sem foto, iniciais: nunca silhueta. */
  src?: string | null;
  /** p 32 · m 38 · g 44 · gg 64 (a foto do próprio perfil). */
  tamanho?: "p" | "m" | "g" | "gg";
  /** navy (padrão): disco navy, iniciais brancas · ciano: fundo ciano claro, iniciais
      navy · neutro: canvas, iniciais de apoio. */
  tom?: "navy" | "ciano" | "neutro";
  /** Decorativo quando o nome já está escrito ao lado (padrão). */
  decorativo?: boolean;
  className?: string;
};

/** Pessoa. Círculo com foto ou iniciais derivadas do nome. */
export function Avatar({ nome, src, tamanho = "m", tom = "navy", decorativo = true, className }: Props) {
  const acessivel = decorativo ? ({ "aria-hidden": true } as const) : ({ role: "img", "aria-label": nome } as const);

  return (
    <span className={cx(s.avatar, className)} data-tamanho={tamanho} data-tom={tom} {...acessivel}>
      {src ? <img src={src} alt="" className={s.foto} loading="lazy" decoding="async" /> : iniciais(nome)}
    </span>
  );
}
