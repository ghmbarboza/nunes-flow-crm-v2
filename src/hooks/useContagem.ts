import { useEffect, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";

function semMovimento(): boolean {
  // Sem matchMedia ou IntersectionObserver (teste no jsdom), ou com a preferência do
  // sistema: sem contagem, o número final direto.
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return true;
  if (typeof IntersectionObserver === "undefined") return true;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * O número sobe de onde estava até o novo (na primeira vez, de zero), freando no
 * fim. Só começa quando o elemento aparece na tela, como as barras do painel. Sem
 * movimento, devolve o número final direto, sem passar por outro valor.
 */
export function useContagem(alvo: number, elemento: RefObject<Element>, duracao = 900): number {
  const parado = semMovimento();
  const [atual, setAtual] = useState(parado ? alvo : 0);
  const [visivel, setVisivel] = useState(false);
  const ultimo = useRef(parado ? alvo : 0);
  const quadroAtual = useRef(0);

  useEffect(() => {
    const el = elemento.current;
    if (parado || visivel || !el) return;
    const observador = new IntersectionObserver((entradas) => {
      if (entradas.some((e) => e.isIntersecting)) {
        setVisivel(true);
        observador.disconnect();
      }
    });
    observador.observe(el);
    return () => observador.disconnect();
  }, [parado, visivel, elemento]);

  useEffect(() => {
    if (parado) {
      ultimo.current = alvo;
      return;
    }
    if (!visivel) return;
    const origem = ultimo.current;
    if (origem === alvo) {
      setAtual(alvo);
      return;
    }
    const inicio = performance.now();
    let quadro = 0;
    const passo = (agora: number) => {
      const t = Math.min(1, (agora - inicio) / duracao);
      // Sai rápido e freia no fim (ease-out quártico).
      const valor = t >= 1 ? alvo : origem + (alvo - origem) * (1 - Math.pow(1 - t, 4));
      ultimo.current = valor;
      setAtual(valor);
      if (t < 1) quadro = quadroAtual.current = requestAnimationFrame(passo);
    };
    quadro = quadroAtual.current = requestAnimationFrame(passo);
    return () => cancelAnimationFrame(quadro);
  }, [alvo, duracao, parado, visivel]);

  // Imprimir (ou salvar em PDF) leva o número final, mesmo no meio da contagem ou fora
  // da tela: a impressão não espera o quadro seguinte nem rola a página.
  useEffect(() => {
    if (parado) return;
    const antesDeImprimir = () => {
      cancelAnimationFrame(quadroAtual.current);
      ultimo.current = alvo;
      flushSync(() => {
        setVisivel(true);
        setAtual(alvo);
      });
    };
    window.addEventListener("beforeprint", antesDeImprimir);
    return () => window.removeEventListener("beforeprint", antesDeImprimir);
  }, [alvo, parado]);

  return parado ? alvo : atual;
}
