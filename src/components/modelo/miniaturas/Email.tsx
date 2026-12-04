import type { PropsMiniatura } from "./tipos";
import s from "./Miniaturas.module.css";

/** A caixa de entrada: quem escreveu (os contatos das conversas) e a última mensagem. */
export function MiniaturaEmail({ exemplos }: PropsMiniatura) {
  return (
    <ul className={s.lista} aria-label="E-mails de exemplo">
      {exemplos.conversas.map((c, i) => (
        <li key={`${c.nome}-${i}`} className={s.linha} data-nao-lido={i === 0 ? "" : undefined}>
          <span className={s.textos}>
            <span className={s.nome}>{c.nome}</span>
            <span className={s.detalhe}>{c.ultima}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
