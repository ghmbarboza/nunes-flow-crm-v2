import { useEffect, useRef, useState, type CSSProperties } from "react";
import { flushSync } from "react-dom";
import s from "./Painel.module.css";

export interface ItemDaLista {
  chave: string;
  nome: string;
  /** O que a barra mede (a quantidade). */
  valor: number;
  /** O número principal, já formatado ("12"). */
  principal: string;
  /** Um segundo número, mais fraco ("R$ 48.200"). */
  secundario?: string;
  /** A parte no total, já formatada ("32%"). */
  parte: string;
  /** A frase inteira para leitor de tela ("Proposta: 12 negócios, R$ 48.200, 32% do total"). */
  descricao: string;
  /** Linha que não é uma categoria de verdade ("Sem origem", "Outras origens"): barra cinza. */
  apagado?: boolean;
}

/**
 * Lista com uma barra fina por item: nome, números alinhados em coluna e a barra
 * embaixo, do tamanho relativo à maior. No lugar do gráfico de barras chapado:
 * com uma categoria só, a lista continua legível.
 */
export function ListaComBarras({ itens, rotulo }: { itens: readonly ItemDaLista[]; rotulo: string }) {
  const maior = Math.max(0, ...itens.map((i) => i.valor));
  // As barras esperam vazias até a lista aparecer na tela e então enchem em cascata:
  // abaixo da dobra, o movimento acontece quando a pessoa chega nelas. Sem
  // IntersectionObserver (teste), a lista já nasce visível.
  const lista = useRef<HTMLUListElement>(null);
  const [visivel, setVisivel] = useState(() => typeof IntersectionObserver === "undefined");
  useEffect(() => {
    const el = lista.current;
    if (visivel || !el) return;
    const observador = new IntersectionObserver(
      (entradas) => {
        if (entradas.some((e) => e.isIntersecting)) {
          setVisivel(true);
          observador.disconnect();
        }
      },
      { threshold: 0.2 },
    );
    observador.observe(el);
    // A impressão não rola a página: a lista fora da tela imprime cheia, não vazia.
    const antesDeImprimir = () => flushSync(() => setVisivel(true));
    window.addEventListener("beforeprint", antesDeImprimir);
    return () => {
      observador.disconnect();
      window.removeEventListener("beforeprint", antesDeImprimir);
    };
  }, [visivel]);
  return (
    <ul ref={lista} className={s.lista} aria-label={rotulo} data-visivel={visivel ? "" : undefined}>
      {itens.map((item, indice) => {
        const largura = maior > 0 ? (Math.max(0, item.valor) / maior) * 100 : 0;
        return (
          <li key={item.chave} className={s.item} data-testid="lista-item">
            <span className="sr-only">{item.descricao}</span>
            <span className={s.nome} title={item.nome} aria-hidden="true">
              {item.nome}
            </span>
            <span className={s.numero} aria-hidden="true">
              {item.principal}
            </span>
            <span className={s.numeroFraco} aria-hidden="true">
              {item.secundario ?? ""}
            </span>
            <span className={s.numeroFraco} aria-hidden="true">
              {item.parte}
            </span>
            <span className={s.trilho} aria-hidden="true">
              <span
                className={item.apagado ? `${s.barra} ${s.barraApagada}` : s.barra}
                // O índice dá o atraso da cascata.
                style={{ width: `${largura}%`, "--i": indice } as CSSProperties}
                data-testid="lista-barra"
              />
            </span>
          </li>
        );
      })}
    </ul>
  );
}
