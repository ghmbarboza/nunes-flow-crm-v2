import { emReais, valorEmReais, type PropsMiniatura } from "./tipos";
import s from "./Miniaturas.module.css";

/** Duas metas de enfeite, feitas com os negócios do exemplo (nada aqui é medição). */
export function MiniaturaMetas({ exemplos }: PropsMiniatura) {
  const valores = exemplos.negocios.map((n) => valorEmReais(n.valor));
  const total = valores.reduce((a, b) => a + b, 0);
  const feito = valores.slice(0, 2).reduce((a, b) => a + b, 0);
  const qtd = exemplos.negocios.length;
  const metas = [
    { titulo: "Vendas do mês", texto: `${emReais(feito)} de ${emReais(total)}`, parte: total > 0 ? feito / total : 0 },
    { titulo: "Negócios fechados", texto: `${Math.min(1, qtd)} de ${qtd}`, parte: qtd > 0 ? Math.min(1, qtd) / qtd : 0 },
  ];
  return (
    <ul className={s.lista} aria-label="Metas de exemplo">
      {metas.map((m) => (
        <li key={m.titulo} className={s.meta}>
          <span className={s.metaTopo}>
            <span className={s.nome}>{m.titulo}</span>
            <span className={s.detalhe}>{m.texto}</span>
          </span>
          <span className={s.metaTrilho} aria-hidden="true">
            <span className={s.metaBarra} style={{ width: `${Math.round(m.parte * 100)}%` }} />
          </span>
        </li>
      ))}
    </ul>
  );
}
