import { useId, type CSSProperties, type SVGProps } from "react";
import { cx, type Classes } from "../cx";
import estilos from "./Simbolo.module.css";

const s = estilos as Classes<"simbolo" | "marca" | "olho" | "v" | "corre" | "desenho" | "check" | "pontos">;

/**
 * dormindo: cinza, de olho fechado (antes de conectar) · carregando: o VIA se desenha
 * (validação, preparo) · check: o VIA vira o check · acordada: o VIA ciano no
 * navy · fala: três pontos (com `digitando`, eles pulam em onda). Abaixo de 40 px, o
 * VIA não se lê e o desenho é o V.
 */
export type EstadoSimbolo = "dormindo" | "carregando" | "check" | "acordada" | "fala";

export const ESTADOS_SIMBOLO: readonly EstadoSimbolo[] = ["dormindo", "carregando", "check", "acordada", "fala"];

export const ROTULOS_SIMBOLO: Record<EstadoSimbolo, string> = {
  dormindo: "Assistente, dormindo",
  carregando: "Assistente, carregando",
  check: "Assistente, tudo certo",
  acordada: "Assistente, acordada",
  fala: "Assistente, falando",
};

export const ROTULO_DIGITANDO = "Assistente, digitando";

/** Os traços do desenho (viewBox 0 0 100 100). O V, 1º traço do logo, fica nos símbolos de menos de 40 px. */
export const TRACOS_SIMBOLO = {
  olho: "M33 55Q50 67 67 55",
  v: "M35 29L63 71L63 29",
  check: "M29 52L44 67L71 35",
} as const;

/**
 * O VIA do kit oficial (public/brand/icon.svg, 107 x 57): os três caminhos, sem mudar um
 * número. São cheios, sem traço, como no logo.
 */
export const CAMINHOS_VIA = [
  "M38.0481 55.3379C40.3349 58.5668 45.4855 56.9708 45.4855 52.9847V0H39.7634V47.6923L7.26745 0H0L37.9946 55.2606L38.0481 55.3379Z",
  "M56.4495 0.0577621V57.006H50.633L50.633 0.0577624L56.4495 0.0577621Z",
  "M69.0345 1.72585C66.7476 -1.50304 61.597 0.0929339 61.597 4.07898V57.0637H67.3191V9.3714L99.8151 57.0637H107.083L69.0879 1.80309L69.0345 1.72585Z",
] as const;

/** Onde o VIA fica no quadrado de 100: 68% da largura, no centro. */
export const LUGAR_VIA = "translate(16 32.4) scale(0.634)";

/**
 * O traço do carregando, no desenho do kit: um caminho só, pelo meio das letras, na ordem
 * de escrever (V, I, A). As passagens de uma letra para a outra caem fora do VIA, e o
 * recorte as esconde. Com um caminho só, o tracejado anda igual em todo navegador.
 */
export const MEIO_VIA = "M3.6 0L42.6 53.6L42.6 0L53.5 0L53.5 57.1L64.5 57.1L64.5 3.5L103.5 57.1";

/**
 * A espessura do traço do carregando, no desenho do kit. O ponto do VIA mais longe do meio
 * (a ponta de baixo do V e o alto do A) fica a 4,71 dele: com 10 (raio 5), o traço cobre
 * tudo, e o recorte segura o que sobra.
 */
const TRACO_DESENHO = 10;

/** A partir deste lado (px), o símbolo mostra o VIA. Abaixo, o VIA não se lê e fica o V. */
export const LADO_MINIMO_VIA = 40;

/**
 * Folga para o lado medido na tela: o avatar de 40 px, medido no meio de uma escala de
 * entrada, pode vir com 39,4. Nenhum símbolo usa um lado entre 36 e 40.
 */
const FOLGA_DA_MEDIDA = 2;

export type DesenhoSimbolo = "via" | "v";

export function desenhoDoSimbolo(tamanho: number): DesenhoSimbolo {
  return tamanho >= LADO_MINIMO_VIA - FOLGA_DA_MEDIDA ? "via" : "v";
}

/** O VIA do kit, cheio e no lugar dele, para um `<svg viewBox="0 0 100 100">`. A cor vem do `fill`. */
export function ViaDoKit(props: SVGProps<SVGGElement>) {
  return (
    <g {...props} transform={LUGAR_VIA}>
      {CAMINHOS_VIA.map((d) => (
        <path key={d} d={d} />
      ))}
    </g>
  );
}

/** Centros dos três pontos da fala. */
export const PONTOS_SIMBOLO: readonly (readonly [number, number])[] = [
  [31, 52],
  [50, 52],
  [69, 52],
];

/** Espessura do traço por lado: o desenho fica mais grosso nos tamanhos pequenos para não sumir. */
export function espessuraSimbolo(tamanho: number): { traco: number; olho: number; ponto: number } {
  if (tamanho <= 20) return { traco: 12, olho: 11, ponto: 8 };
  if (tamanho <= 28) return { traco: 11, olho: 10, ponto: 7.5 };
  return { traco: 10, olho: 9, ponto: 7 };
}

export type PropsSimbolo = {
  estado?: EstadoSimbolo;
  /** Lado do quadrado em px (20, 28, 36, 40, 44, 52, 56, 96, 112, 144). Padrão 40. De 40 para cima, o VIA; abaixo, o V. */
  tamanho?: number;
  /** Só em `fala`: os três pontos pulam em onda (o "digitando" do chat). */
  digitando?: boolean;
  /** Nome acessível. Padrão (também com ""): o do estado ("Assistente, carregando"). */
  rotulo?: string;
  /** Ao lado do nome já escrito, o símbolo é decoração: `aria-hidden`. */
  decorativo?: boolean;
  className?: string;
  id?: string;
  style?: CSSProperties;
  /** `data-*` repassados ao quadrado (alvo do voo entre telas, `data-testid`). */
  [dado: `data-${string}`]: string | undefined;
};

/**
 * O símbolo da Viver de IA, "Traço VIA": o VIA do logo, em ciano, dentro de um quadrado
 * arredondado navy (raio de 30% do lado; nunca um círculo). Abaixo de 40 px, o desenho
 * é o V, 1º traço do logo. Um componente só para todos os estados: os cinco desenhos
 * ficam sempre no SVG e trocar `estado` cruza um no outro (opacidade e escala); a cor
 * do quadrado muda em 0,5 s. Com `prefers-reduced-motion`, a troca é na hora e nada
 * fica em laço.
 *
 * O elemento raiz (o quadrado, com `data-estado`) é quem tem o `background`: quem
 * precisar mudar o quadrado por fora (a sombra na fusão do canal) mira `[data-estado]`.
 *
 * A raiz também leva `data-desenho` ("via" ou "v"). Com o VIA, o carregando escreve as
 * três letras: um traço grosso pelo meio delas, recortado pela forma do VIA. O recorte
 * de cada símbolo tem id próprio, porque vários ficam na tela juntos (o voo e o destino).
 */
export function Simbolo({
  estado = "acordada",
  tamanho = 40,
  digitando = false,
  rotulo,
  decorativo = false,
  className,
  id,
  style,
  ...dados
}: PropsSimbolo) {
  // O id do recorte vira `url(#...)`: só letras, números, `-` e `_`.
  const recorte = `via-recorte-${useId().replace(/[^\w-]/g, "")}`;
  const acessivel = decorativo
    ? ({ "aria-hidden": true } as const)
    : ({
        role: "img",
        // `||`, não `??`: rótulo vazio cai no do estado (para esconder, use `decorativo`).
        "aria-label": rotulo || (estado === "fala" && digitando ? ROTULO_DIGITANDO : ROTULOS_SIMBOLO[estado]),
      } as const);
  const e = espessuraSimbolo(tamanho);
  const desenho = desenhoDoSimbolo(tamanho);

  return (
    <span
      {...dados}
      {...acessivel}
      id={id}
      className={cx(s.simbolo, className)}
      data-estado={estado}
      data-desenho={desenho}
      data-digitando={(estado === "fala" && digitando) || undefined}
      style={{ width: tamanho, height: tamanho, ...style }}
    >
      <svg className={s.marca} viewBox="0 0 100 100" aria-hidden="true" focusable="false">
        <path className={s.olho} data-marca="olho" d={TRACOS_SIMBOLO.olho} strokeWidth={e.olho} />
        {desenho === "via" ? (
          <>
            <defs>
              <clipPath id={recorte}>
                {CAMINHOS_VIA.map((d) => (
                  <path key={d} d={d} />
                ))}
              </clipPath>
            </defs>
            <g className={s.v} data-marca="v">
              <ViaDoKit />
            </g>
            <g className={s.corre} data-marca="corre">
              <g transform={LUGAR_VIA}>
                <g clipPath={`url(#${recorte})`}>
                  <path className={s.desenho} d={MEIO_VIA} pathLength={100} strokeWidth={TRACO_DESENHO} />
                </g>
              </g>
            </g>
          </>
        ) : (
          <>
            <path className={s.v} data-marca="v" d={TRACOS_SIMBOLO.v} strokeWidth={e.traco} />
            <path className={s.corre} data-marca="corre" d={TRACOS_SIMBOLO.v} pathLength={100} strokeWidth={e.traco} />
          </>
        )}
        <path className={s.check} data-marca="check" d={TRACOS_SIMBOLO.check} pathLength={100} strokeWidth={e.traco} />
        <g className={s.pontos} data-marca="pontos">
          {PONTOS_SIMBOLO.map(([x, y]) => (
            <circle key={x} cx={x} cy={y} r={e.ponto} />
          ))}
        </g>
      </svg>
    </span>
  );
}
