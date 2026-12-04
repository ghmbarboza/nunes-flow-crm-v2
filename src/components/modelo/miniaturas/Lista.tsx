import { iniciais } from "@/components/via";
import s from "./Miniaturas.module.css";

/** Uma lista de pessoas ou empresas: as iniciais num círculo, o nome e uma linha de detalhe. */
export function ListaComIniciais({
  itens,
  rotulo,
  lateral,
}: {
  itens: { nome: string; detalhe: string }[];
  rotulo: string;
  /** Um texto à direita de cada linha (a duração da ligação). */
  lateral?: (indice: number) => string;
}) {
  return (
    <ul className={s.lista} aria-label={rotulo}>
      {itens.map((item, i) => (
        <li key={`${item.nome}-${i}`} className={s.linha}>
          <span className={s.iniciais} aria-hidden="true">
            {iniciais(item.nome)}
          </span>
          <span className={s.textos}>
            <span className={s.nome}>{item.nome}</span>
            <span className={s.detalhe}>{item.detalhe}</span>
          </span>
          {lateral ? <span className={s.lateral}>{lateral(i)}</span> : null}
        </li>
      ))}
    </ul>
  );
}
