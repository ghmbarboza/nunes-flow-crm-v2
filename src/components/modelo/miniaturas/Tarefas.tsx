import type { PropsMiniatura } from "./tipos";
import s from "./Miniaturas.module.css";

export function MiniaturaTarefas({ exemplos }: PropsMiniatura) {
  return (
    <ul className={s.lista} aria-label="Tarefas de exemplo">
      {exemplos.tarefas.map((t, i) => (
        <li key={`${t.titulo}-${i}`} className={s.linha}>
          {/* a caixinha é só desenho: nada é clicável no exemplo */}
          <span className={s.caixinha} aria-hidden="true" />
          <span className={s.textos}>
            <span className={s.nome}>{t.titulo}</span>
          </span>
          <span className={s.lateral}>{t.quando}</span>
        </li>
      ))}
    </ul>
  );
}
