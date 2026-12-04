import { forwardRef, type ReactNode } from "react";
import { Link, type LinkProps } from "react-router-dom";
import { Check } from "lucide-react";
import { cx, type Classes } from "./cx";
import estilos from "./Cartao.module.css";

const s = estilos as Classes<"cartao" | "itemLista" | "topo" | "passo" | "textos" | "meta" | "titulo" | "apoio" | "acao">;

type PropsVisuaisCartao = {
  /** card 20 · painel 28 (o que contém outros blocos). */
  raio?: "card" | "painel";
  /** 24 · 20 · 0 (lista colada na borda). */
  recheio?: "padrao" | "compacto" | "nenhum";
  /** branco: card · canvas: bloco dentro de outro card, sem sombra · ciano: destaque
      da assistente (fundo ciano claro, texto navy). */
  tom?: "branco" | "canvas" | "ciano";
};

type PropsCartao = PropsVisuaisCartao & {
  as?: "section" | "article" | "div" | "li";
  id?: string;
  ariaLabelledby?: string;
  ariaDescribedby?: string;
  ariaLabel?: string;
  className?: string;
  children: ReactNode;
  /** `data-*` repassados ao elemento: alvo do tour, `data-testid`. */
  [dado: `data-${string}`]: string | undefined;
};

/**
 * Superfície sólida. Sem borda: a separação é o tom contra o canvas e a sombra
 * quase nula. **Card dentro de card é proibido**: dentro de um `Cartao`, blocos usam
 * `tom="canvas"`, que perde a sombra. O card inteiro como link é `CartaoLink`.
 */
export function Cartao({
  as: Tag = "section",
  raio = "card",
  recheio = "padrao",
  tom = "branco",
  ariaLabelledby,
  ariaDescribedby,
  ariaLabel,
  className,
  children,
  ...atributos
}: PropsCartao) {
  return (
    <Tag
      {...atributos}
      className={cx(s.cartao, className)}
      aria-labelledby={ariaLabelledby}
      aria-describedby={ariaDescribedby}
      aria-label={ariaLabel}
      data-raio={raio}
      data-recheio={recheio}
      data-tom={tom}
    >
      {children}
    </Tag>
  );
}

type PropsCartaoLink = Omit<LinkProps, "children"> &
  PropsVisuaisCartao & {
    /** Hover troca a sombra pela flutuante (padrão). Nada se mexe. */
    interativo?: boolean;
    children: ReactNode;
  };

/**
 * O card inteiro como link do react-router-dom (`to`). Não ponha botões nem links
 * dentro dele. Em lista, envolva num `<li>`.
 */
export const CartaoLink = forwardRef<HTMLAnchorElement, PropsCartaoLink>(function CartaoLink(
  { raio = "card", recheio = "padrao", tom = "branco", interativo = true, className, children, ...resto },
  ref,
) {
  return (
    <Link
      {...resto}
      ref={ref}
      className={cx(s.cartao, typeof className === "string" ? className : undefined)}
      data-raio={raio}
      data-recheio={recheio}
      data-tom={tom}
      data-interativo={interativo || undefined}
    >
      {children}
    </Link>
  );
});

type PropsTopo = {
  titulo: ReactNode;
  /** h2 (padrão) ou h3 quando o card vive sob um h2 de seção. */
  nivel?: 2 | 3;
  /** Para o `ariaLabelledby` do Cartao. */
  id?: string;
  /** Uma linha de apoio sob o título. */
  apoio?: ReactNode;
  /** Metadado acima do título ("Passo 1 de 3", data). */
  meta?: ReactNode;
  /** Ação do card, à direita: Botao/BotaoLink suave ou compacto, BotaoIcone. */
  acao?: ReactNode;
  /** Passo numerado à esquerda do título. Sempre `aria-hidden`; `feito` mostra check
      ou o `icone`. */
  passo?: { numero: number; estado: "atual" | "feito" | "proximo"; icone?: ReactNode };
  className?: string;
};

/** Cabeçalho de card: título 17/600, apoio e ação alinhada pela primeira linha. */
export function CartaoTopo({ titulo, nivel = 2, id, apoio, meta, acao, passo, className }: PropsTopo) {
  const Titulo = nivel === 3 ? "h3" : "h2";
  return (
    <header className={cx(s.topo, className)}>
      {passo ? (
        <span className={s.passo} data-estado={passo.estado} aria-hidden="true">
          {passo.estado === "feito" ? (passo.icone ?? <Check size={16} strokeWidth={2} />) : passo.numero}
        </span>
      ) : null}
      <div className={s.textos}>
        {meta ? <p className={s.meta}>{meta}</p> : null}
        <Titulo id={id} className={s.titulo}>
          {titulo}
        </Titulo>
        {apoio ? <p className={s.apoio}>{apoio}</p> : null}
      </div>
      {acao ? <div className={s.acao}>{acao}</div> : null}
    </header>
  );
}
