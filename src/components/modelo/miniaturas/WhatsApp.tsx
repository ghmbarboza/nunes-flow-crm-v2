import { iniciais } from "@/components/via";
import type { PropsMiniatura } from "./tipos";
import s from "./Miniaturas.module.css";

/** A lista de conversas e, ao lado, a primeira aberta com um par de balões. */
export function MiniaturaWhatsApp({ exemplos }: PropsMiniatura) {
  const primeira = exemplos.conversas[0];
  return (
    <div className={s.whats}>
      <ul className={s.lista} aria-label="Conversas de exemplo">
        {exemplos.conversas.map((c, i) => (
          <li key={`${c.nome}-${i}`} className={s.linha} data-aberta={i === 0 ? "" : undefined}>
            <span className={s.iniciais} aria-hidden="true">
              {iniciais(c.nome)}
            </span>
            <span className={s.textos}>
              <span className={s.nome}>{c.nome}</span>
              <span className={s.detalhe}>{c.ultima}</span>
            </span>
          </li>
        ))}
      </ul>
      {primeira ? (
        <div className={s.chat} aria-label={`Conversa com ${primeira.nome}`} role="group">
          <p className={s.balaoDele}>{primeira.ultima}</p>
          <p className={s.balaoNosso}>Oi! Já vejo isso para você.</p>
        </div>
      ) : null}
    </div>
  );
}
