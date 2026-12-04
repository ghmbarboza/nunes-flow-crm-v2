import type { PropsMiniatura } from "./tipos";
import s from "./Miniaturas.module.css";

export function MiniaturaProdutos({ exemplos }: PropsMiniatura) {
  return (
    <ul className={s.lista} aria-label="Produtos de exemplo">
      {exemplos.produtos.map((p, i) => (
        <li key={`${p.nome}-${i}`} className={s.linha}>
          <span className={s.textos}>
            <span className={s.nome}>{p.nome}</span>
          </span>
          <span className={s.lateralForte}>{p.preco}</span>
        </li>
      ))}
    </ul>
  );
}
