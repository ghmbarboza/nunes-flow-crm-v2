/**
 * O cursor da assistente (docs/spec-assistente-cursor.md, premissas e
 * decisão 5), no desenho do protótipo v2 (/tmp/prints/cursor-prototipo.js).
 *
 * Dono: construtor (b), com os testes.
 *
 * Contrato do comportamento:
 * - camada fixa acima do brilho: z-index CAMADA_DO_CURSOR, pointer-events
 *   none, com ATRIBUTO_DA_CAMADA; decorativa (aria-hidden): a barra e o painel
 *   repetem a legenda em aria-live="polite";
 * - o símbolo da VIA: seta navy com ponto ciano; no celular, um círculo de toque;
 * - cada `movimento` novo é uma animação da Web Animations até `posicao`, só
 *   de transform: uma curva leve (MOVIMENTO_CURVA), em DURACAO_MIN_MS +
 *   distância × MS_POR_PIXEL, até DURACAO_MAX_MS; no fim, aoChegar(movimento)
 *   uma vez. Movimento que outro interrompeu não chama aoChegar;
 * - com movimentoReduzido, salta para a posição, sem curva, e chama aoChegar;
 *   a onda do clique aparece sem animação;
 * - sai de casa (centroDoCanto) e volta para lá quando `posicao` é null;
 * - a legenda navy, ao lado do cursor. No destino, uma vez por movimento:
 *   perto da borda direita vira para a esquerda; o `left` fica entre
 *   FOLGA_DA_BORDA e a borda direita menos FOLGA_DA_BORDA; passando do pé da
 *   tela, vira para cima. A largura e a altura são medidas quando o texto
 *   muda, nunca por quadro. Texto longo corta com reticências;
 * - no celular, a legenda que fala em clicar diz tocar (legendaDoAparelho);
 * - posição `curto` (quem acompanha a rolagem): movimento reto e rápido,
 *   em DURACAO_CURTA_MS;
 * - cada `clique` novo (o número sobe) mostra a onda ciano em ONDA_MS.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Classes } from "@/components/via/cx";
import { legendaDoAparelho } from "@/lib/assistente/show";
import { pontoDoCanto } from "../posicaoDoCanto";
import { ATRIBUTO_DA_CAMADA } from "./alvos";
import estilos from "./CursorDaAssistente.module.css";

const s = estilos as Classes<
  "camada" | "cursor" | "seta" | "setaCorpo" | "setaPonto" | "toque" | "legenda" | "pontoDaLegenda" | "textoDaLegenda"
  | "ondas" | "onda"
>;

/** O movimento mais curto e o mais longo: cada um leva menos de 1 s. */
export const DURACAO_MIN_MS = 380;
export const DURACAO_MAX_MS = 950;
/** Quanto cada pixel de distância soma à duração. */
export const MS_POR_PIXEL = 0.55;
/** O quanto a curva sai da reta, em fração da distância. */
export const MOVIMENTO_CURVA = 0.18;
/** O ajuste de quem acompanha a rolagem: reto e rápido, para não ficar para trás. */
export const DURACAO_CURTA_MS = 160;
/** A onda ciano do clique. */
export const ONDA_MS = 450;
/** A camada do cursor fica acima do brilho de ação. */
export const CAMADA_DO_CURSOR = 10001;

/** Da ponta do cursor até a legenda: à direita, à esquerda, embaixo e em cima. */
const LEGENDA_A_DIREITA = 26;
const LEGENDA_A_ESQUERDA = 10;
const LEGENDA_EMBAIXO = 22;
const LEGENDA_EM_CIMA = 10;
/** A folga da legenda até a borda da janela. */
export const FOLGA_DA_BORDA = 12;

/** Para onde o cursor vai, em px da janela. `curto`: o ajuste de quem acompanha a rolagem. */
export type PosicaoDoCursor = { x: number; y: number; curto?: boolean };

export interface PropsCursorDaAssistente {
  /** Para onde o cursor vai, em px da janela; null: volta para casa e some. */
  posicao: PosicaoDoCursor | null;
  /** Sobe 1 a cada movimento (CursorNaTela.movimento). */
  movimento: number;
  /** O texto ao lado do cursor; null esconde a legenda. */
  legenda: string | null;
  /** Sobe 1 a cada clique do executor: o cursor mostra a onda. */
  clique: number;
  /** Celular (até CELULAR_ATE): o círculo de toque no lugar da seta. */
  celular: boolean;
  /** prefers-reduced-motion: salta, sem curva, e a onda não anima. */
  movimentoReduzido: boolean;
  /** Fim do movimento de número `movimento` (o executor segue o passo aqui). */
  aoChegar?: (movimento: number) => void;
}

type Ponto = { x: number; y: number };

const translacao = (p: Ponto) => `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0)`;
const suave = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** A duração do movimento pela distância, entre o mínimo e o máximo. */
function duracaoDoMovimento(de: Ponto, ate: Ponto): number {
  const distancia = Math.hypot(ate.x - de.x, ate.y - de.y);
  return Math.min(DURACAO_MAX_MS, DURACAO_MIN_MS + distancia * MS_POR_PIXEL);
}

/**
 * Os pontos da curva, um por quadro de 60 Hz: uma curva leve, como a mão de
 * uma pessoa, com aceleração e freio. Calculados uma vez por movimento.
 */
function pontosDaCurva(de: Ponto, ate: Ponto, duracao: number): Ponto[] {
  const cx = (de.x + ate.x) / 2 + (ate.y - de.y) * MOVIMENTO_CURVA;
  const cy = (de.y + ate.y) / 2 - (ate.x - de.x) * MOVIMENTO_CURVA;
  const n = Math.max(8, Math.round(duracao / 16));
  const pontos: Ponto[] = [];
  for (let i = 0; i <= n; i++) {
    const k = suave(i / n);
    pontos.push({
      x: (1 - k) * (1 - k) * de.x + 2 * (1 - k) * k * cx + k * k * ate.x,
      y: (1 - k) * (1 - k) * de.y + 2 * (1 - k) * k * cy + k * k * ate.y,
    });
  }
  return pontos;
}

/** A seta do símbolo da VIA: a ponta em (4, 2), o ponto ciano no pé. */
function Seta() {
  return (
    <svg className={s.seta} width="30" height="30" viewBox="0 0 30 30" focusable="false">
      <path className={s.setaCorpo} d="M4 2 L4 24 L10 18.5 L14 27 L18 25.2 L14 16.8 L22 16.8 Z" />
      <circle className={s.setaPonto} cx="23" cy="24" r="4" />
    </svg>
  );
}

export function CursorDaAssistente({
  posicao, movimento, legenda, clique, celular, movimentoReduzido, aoChegar,
}: PropsCursorDaAssistente) {
  const camadaRef = useRef<HTMLDivElement>(null);
  const cursorRef = useRef<HTMLDivElement>(null);
  const formaRef = useRef<HTMLDivElement>(null);
  const legendaRef = useRef<HTMLDivElement>(null);
  const ondasRef = useRef<HTMLDivElement>(null);
  // Onde o cursor está e o movimento em curso: nada aqui vira estado do React (sem redesenho por quadro).
  const agora = useRef({
    ponto: null as Ponto | null,
    visivel: false,
    larguraDaLegenda: 0,
    alturaDaLegenda: 0,
    anim: null as Animation | null,
    pontos: [] as Ponto[],
    duracao: 0,
    clique,
  });
  const aoChegarRef = useRef(aoChegar);
  useEffect(() => {
    aoChegarRef.current = aoChegar;
  });
  // O último texto fica na caixa enquanto ela some.
  const [ultimaLegenda, setUltimaLegenda] = useState(legenda);
  useEffect(() => {
    if (legenda) setUltimaLegenda(legenda);
  }, [legenda]);
  const texto = legendaDoAparelho(legenda ?? ultimaLegenda, celular);

  const pousar = (p: Ponto) => {
    agora.current.ponto = p;
    if (cursorRef.current) cursorRef.current.style.transform = translacao(p);
  };

  const mostrar = (visivel: boolean) => {
    agora.current.visivel = visivel;
    cursorRef.current?.setAttribute("data-visivel", visivel ? "true" : "false");
  };

  /**
   * Onde a legenda fica, no destino, uma vez por movimento: à direita do
   * cursor; perto da borda direita, à esquerda; o `left` sempre entre a folga
   * e a borda direita menos a folga; passando do pé da tela, em cima.
   */
  const posicionarLegenda = (p: Ponto) => {
    const el = legendaRef.current;
    if (!el) return;
    const { larguraDaLegenda: largura, alturaDaLegenda: altura } = agora.current;
    const janela = window.innerWidth;
    const esquerda = p.x + LEGENDA_A_DIREITA + largura > janela - FOLGA_DA_BORDA;
    const desejado = esquerda ? p.x - LEGENDA_A_ESQUERDA - largura : p.x + LEGENDA_A_DIREITA;
    // A folga da esquerda vence: legenda maior que a janela corta à direita (reticências).
    const left = Math.max(FOLGA_DA_BORDA, Math.min(desejado, janela - FOLGA_DA_BORDA - largura));
    const emCima = p.y + LEGENDA_EMBAIXO + altura > window.innerHeight - FOLGA_DA_BORDA;
    el.style.left = `${(left - p.x).toFixed(1)}px`;
    el.style.top = `${emCima ? -(LEGENDA_EM_CIMA + altura) : LEGENDA_EMBAIXO}px`;
    el.setAttribute("data-lado", esquerda ? "esquerda" : "direita");
    el.setAttribute("data-vertical", emCima ? "cima" : "baixo");
  };

  // O tamanho da legenda: medido quando o texto muda, nunca por quadro.
  useLayoutEffect(() => {
    const el = legendaRef.current;
    if (!el || !texto) return;
    agora.current.larguraDaLegenda = el.offsetWidth;
    agora.current.alturaDaLegenda = el.offsetHeight;
    if (agora.current.ponto) posicionarLegenda(agora.current.ponto);
  }, [texto]);

  // Cada movimento novo: uma animação só de transform, até a posição (ou até casa).
  useLayoutEffect(() => {
    const el = cursorRef.current;
    if (!el) return;
    const a = agora.current;
    const casa = pontoDoCanto();
    if (!a.ponto) pousar(casa);
    if (movimento === 0) return;

    // Um movimento novo corta o anterior onde ele estava (calculado pelo tempo, sem medir a tela).
    if (a.anim) {
      const velha = a.anim;
      a.anim = null;
      const tempo = typeof velha.currentTime === "number" ? velha.currentTime : 0;
      const n = a.pontos.length - 1;
      const k = a.duracao > 0 ? Math.min(1, Math.max(0, tempo / a.duracao)) : 1;
      if (n >= 0) pousar(a.pontos[Math.round(k * n)]);
      velha.cancel();
    }

    const destino: Ponto = posicao ? { x: posicao.x, y: posicao.y } : casa;
    // Sai de casa: aparece no botão da assistente e anda dali.
    if (posicao && !a.visivel) {
      pousar(casa);
      mostrar(true);
    }
    posicionarLegenda(destino);
    const esteMovimento = movimento;
    const chegar = () => {
      pousar(destino);
      if (!posicao) mostrar(false);
      aoChegarRef.current?.(esteMovimento);
    };

    // Escondido e indo para casa: não há o que mostrar.
    if (movimentoReduzido || typeof el.animate !== "function" || (!posicao && !a.visivel)) {
      chegar();
      return;
    }
    const de = a.ponto;
    // Quem acompanha a rolagem anda reto e rápido; o resto faz a curva.
    const curto = posicao?.curto === true;
    const duracao = curto ? DURACAO_CURTA_MS : duracaoDoMovimento(de, destino);
    const pontos = curto ? [de, { x: destino.x, y: destino.y }] : pontosDaCurva(de, destino, duracao);
    a.pontos = pontos;
    a.duracao = duracao;
    const anim = el.animate(pontos.map((p) => ({ transform: translacao(p) })), {
      duration: duracao, easing: "linear", fill: "forwards",
    });
    a.anim = anim;
    anim.finished.then(
      () => {
        // Outro movimento já tomou o lugar: esta chegada é velha.
        if (a.anim !== anim) return;
        a.anim = null;
        pousar(destino);
        anim.cancel();
        if (!posicao) mostrar(false);
        aoChegarRef.current?.(esteMovimento);
      },
      () => {},
    );
    // Só um movimento novo anda: a posição e o resto vêm junto com ele.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [movimento]);

  // Cada clique novo: a onda ciano no ponto do cursor e a seta que aperta.
  useEffect(() => {
    const a = agora.current;
    if (clique === a.clique) return;
    a.clique = clique;
    const ondas = ondasRef.current;
    if (!ondas || !a.ponto) return;
    const onda = document.createElement("div");
    onda.className = s.onda;
    onda.setAttribute("data-onda", "");
    const em = translacao(a.ponto);
    onda.style.transform = em;
    ondas.append(onda);
    if (movimentoReduzido || typeof onda.animate !== "function") {
      // Sem animação: a onda aparece parada e sai depois do mesmo tempo.
      window.setTimeout(() => onda.remove(), ONDA_MS);
      return;
    }
    onda.animate(
      [{ transform: `${em} scale(.3)`, opacity: 1 }, { transform: `${em} scale(1.4)`, opacity: 0 }],
      { duration: ONDA_MS, easing: "ease-out", fill: "forwards" },
    ).finished.then(() => onda.remove(), () => onda.remove());
    formaRef.current?.animate?.(
      [{ transform: "scale(1)" }, { transform: "scale(.82)" }, { transform: "scale(1)" }],
      { duration: 220 },
    );
    // A onda some sozinha; o efeito não desfaz nada.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clique]);

  // Desmontou no meio de um movimento: a animação não chama mais ninguém.
  useEffect(() => () => {
    const a = agora.current;
    const anim = a.anim;
    a.anim = null;
    anim?.cancel();
  }, []);

  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      ref={camadaRef}
      className={s.camada}
      style={{ zIndex: CAMADA_DO_CURSOR, pointerEvents: "none" }}
      aria-hidden="true"
      data-testid="cursor-da-assistente"
      {...{ [ATRIBUTO_DA_CAMADA]: "" }}
    >
      <div ref={ondasRef} className={s.ondas} />
      <div ref={cursorRef} className={s.cursor} data-visivel="false" data-testid="cursor-ponto">
        <div ref={formaRef} data-forma={celular ? "toque" : "seta"}>
          {celular ? <div className={s.toque} /> : <Seta />}
        </div>
        <div
          ref={legendaRef}
          className={s.legenda}
          data-lado="direita"
          data-visivel={legenda ? "true" : "false"}
          data-testid="cursor-legenda"
        >
          <span className={s.pontoDaLegenda} />
          <span className={s.textoDaLegenda}>{texto}</span>
        </div>
      </div>
    </div>,
    document.body,
  );
}
