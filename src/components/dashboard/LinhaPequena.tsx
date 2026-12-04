import s from "./Painel.module.css";

const MARGEM = 3;

/**
 * A linha pequena de tendência do cartão. Só desenho (`aria-hidden`): o número
 * e a variação estão escritos ao lado, e os pontos estão no gráfico grande.
 *
 * A escala começa no zero (não no menor valor), para uma oscilação pequena não
 * parecer uma montanha. Com menos de 2 valores não há linha: fica o espaço, para
 * os cartões terem a mesma altura.
 */
export function LinhaPequena({
  valores,
  destaque = false,
  altura = 32,
}: {
  valores: readonly number[];
  /** A métrica escolhida no gráfico: linha em ciano; as outras, em cinza. */
  destaque?: boolean;
  altura?: number;
}) {
  if (valores.length < 2) return <div style={{ height: altura }} aria-hidden="true" />;

  const maior = Math.max(0, ...valores);
  const y = (v: number) =>
    maior <= 0 ? altura - MARGEM : MARGEM + (1 - Math.max(0, v) / maior) * (altura - 2 * MARGEM);
  const x = (i: number) => (i / (valores.length - 1)) * 100;
  const pontos = valores.map((v, i) => `${x(i).toFixed(2)},${y(v).toFixed(2)}`).join(" ");
  const cor = destaque ? "var(--via-ciano-forte)" : "var(--via-gray-400)";

  return (
    <div className={s.linhaPequena} style={{ height: altura }} aria-hidden="true" data-testid="linha-pequena">
      {/* Largura esticada ao cartão; `non-scaling-stroke` mantém o traço com 1,5 px. */}
      <svg width="100%" height={altura} viewBox={`0 0 100 ${altura}`} preserveAspectRatio="none" focusable="false">
        <polyline
          points={pontos}
          fill="none"
          stroke={cor}
          strokeWidth={1.5}
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <span className={s.pontoFinal} style={{ top: y(valores[valores.length - 1]), background: cor }} />
    </div>
  );
}
