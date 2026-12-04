import { forwardRef, type AnchorHTMLAttributes } from "react";
import { Link, type LinkProps } from "react-router-dom";
import { ConteudoBotao, classeBotao, dadosBotao, type PropsVisuaisBotao } from "./Botao";
import { cx } from "./cx";

type PropsAncora = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "children"> &
  PropsVisuaisBotao & {
    /** Abre em nova aba, com `rel="noopener noreferrer"`. */
    externo?: boolean;
  };

/**
 * `<a>` com a forma do `Botao`. Use direto para destino fora do app (documentação do
 * provedor, painel do gateway) com `externo`; para rota do app, use `BotaoLink`.
 */
export const AncoraBotao = forwardRef<HTMLAnchorElement, PropsAncora>(function AncoraBotao(
  {
    variante = "principal",
    tamanho = "padrao",
    largo = false,
    icone,
    iconeDepois,
    externo = false,
    className,
    children,
    ...resto
  },
  ref,
) {
  return (
    <a
      {...resto}
      ref={ref}
      {...dadosBotao({ variante, tamanho, largo })}
      {...(externo ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      className={cx(classeBotao, className)}
    >
      <ConteudoBotao icone={icone} iconeDepois={iconeDepois}>
        {children}
      </ConteudoBotao>
    </a>
  );
});

type PropsBotaoLink = Omit<LinkProps, "children"> & PropsVisuaisBotao;

/**
 * CTA de navegação interna com a forma do `Botao`: o `Link` do react-router-dom
 * (`to`, `replace`, `state`). Destino é obrigatório: um CTA sem destino é um defeito.
 *
 * Exemplo: `<BotaoLink to="/contacts" variante="contorno">Abrir os contatos</BotaoLink>`.
 */
export const BotaoLink = forwardRef<HTMLAnchorElement, PropsBotaoLink>(function BotaoLink(
  { variante = "principal", tamanho = "padrao", largo = false, icone, iconeDepois, className, children, ...resto },
  ref,
) {
  return (
    <Link
      {...resto}
      ref={ref}
      {...dadosBotao({ variante, tamanho, largo })}
      className={cx(classeBotao, typeof className === "string" ? className : undefined)}
    >
      <ConteudoBotao icone={icone} iconeDepois={iconeDepois}>
        {children}
      </ConteudoBotao>
    </Link>
  );
});
