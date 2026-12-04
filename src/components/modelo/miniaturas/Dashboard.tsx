import { emReais, valorEmReais, type PropsMiniatura } from "./tipos";
import s from "./Miniaturas.module.css";

/**
 * Os 3 números saem das quantidades do exemplo; as barras, dos valores dos negócios.
 * Rótulos curtos e, sob cada barra, só o valor: nada é cortado no telefone de 390 px.
 */
export function MiniaturaDashboard({ exemplos }: PropsMiniatura) {
  // Cada número é o tamanho da lista que a área de mesmo nome mostra: o rótulo curto diz a verdade.
  const numeros = [
    { rotulo: "Negócios", valor: exemplos.negocios.length },
    { rotulo: "Conversas", valor: exemplos.conversas.length },
    { rotulo: "Tarefas", valor: exemplos.tarefas.length },
  ];
  const valores = exemplos.negocios.map((n) => valorEmReais(n.valor));
  const maior = Math.max(1, ...valores);
  return (
    <div className={s.dash}>
      <ul className={s.numeros} aria-label="Números de exemplo">
        {numeros.map((n) => (
          <li key={n.rotulo} className={s.numero}>
            <span className={s.numeroValor}>{n.valor}</span>
            <span className={s.numeroRotulo}>{n.rotulo}</span>
          </li>
        ))}
      </ul>
      <div className={s.grafico}>
        <p className={s.graficoTitulo}>Negócios por valor</p>
        <ul className={s.barras}>
          {exemplos.negocios.map((n, i) => (
            <li key={`${n.titulo}-${i}`} className={s.barraItem}>
              <span className={s.barraTrilho} aria-hidden="true">
                <span className={s.barra} style={{ height: `${Math.max(6, (valores[i] / maior) * 100)}%` }} />
              </span>
              <span className={s.barraRotulo}>
                {/* o nome do negócio só para o leitor de tela; na tela, o valor */}
                <span className={s.sr}>{n.titulo}: </span>
                {emReais(valores[i])}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
