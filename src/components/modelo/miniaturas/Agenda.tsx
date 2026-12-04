import type { PropsMiniatura } from "./tipos";
import s from "./Miniaturas.module.css";

export function MiniaturaAgenda({ exemplos }: PropsMiniatura) {
  return (
    <ul className={s.lista} aria-label="Compromissos de exemplo">
      {exemplos.agenda.map((a, i) => (
        <li key={`${a.hora}-${i}`} className={s.linha}>
          <span className={s.hora}>{a.hora}</span>
          <span className={s.textos}>
            <span className={s.nome}>{a.titulo}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
