import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { PropsMiniatura } from "./tipos";
import s from "./Miniaturas.module.css";

// Os negócios do exemplo ficam nas primeiras colunas, como num funil que acabou de começar.
const COLUNAS_COM_NEGOCIO = 3;

/** O funil em colunas, uma por etapa recebida. Muitas etapas: as colunas rolam aqui dentro. */
export function MiniaturaNegocios({ exemplos, etapas }: PropsMiniatura) {
  const ocupadas = Math.max(1, Math.min(COLUNAS_COM_NEGOCIO, etapas.length));
  const quadro = useRef<HTMLDivElement>(null);
  const rola = useRolaDeLado(quadro, etapas.length);
  return (
    // quando as colunas rolam, a rolagem precisa do teclado: só então o quadro entra no Tab
    <div ref={quadro} className={s.funil} role="region" aria-label="Funil de exemplo" tabIndex={rola ? 0 : undefined}>
      {etapas.map((etapa, coluna) => {
        const daqui = exemplos.negocios.filter((_, i) => i % ocupadas === coluna);
        return (
          <div key={`${etapa}-${coluna}`} className={s.coluna} role="group" aria-label={etapa} data-etapa={etapa}>
            <p className={s.colunaTopo}>
              <span className={s.colunaNome}>{etapa}</span>
              <span className={s.colunaConta}>{daqui.length}</span>
            </p>
            <ul className={s.cartoes}>
              {daqui.map((n, i) => (
                <li key={`${n.titulo}-${i}`} className={s.cartao}>
                  <span className={s.nome}>{n.titulo}</span>
                  <span className={s.detalhe}>{n.valor}</span>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

/** Se o quadro tem mais colunas do que cabe (rola de lado). Mede de novo quando ele muda de largura. */
function useRolaDeLado(ref: RefObject<HTMLDivElement>, colunas: number): boolean {
  const [rola, setRola] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const medir = () => setRola(el.scrollWidth > el.clientWidth + 1);
    medir();
    if (typeof ResizeObserver === "undefined") return;
    const observador = new ResizeObserver(medir);
    observador.observe(el);
    return () => observador.disconnect();
  }, [ref, colunas]);
  return rola;
}
