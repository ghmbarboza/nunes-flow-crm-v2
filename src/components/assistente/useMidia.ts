import { useEffect, useState } from "react";
import { CELULAR_ATE } from "@/components/assistente/posicaoDoCanto";

/** Acompanha uma media query. Sem matchMedia (teste, navegador antigo), dá false. */
export function useMidia(consulta: string): boolean {
  const ler = () => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
    try {
      return !!window.matchMedia(consulta)?.matches;
    } catch {
      return false;
    }
  };
  const [bate, setBate] = useState(ler);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    let mq: MediaQueryList | undefined;
    try {
      mq = window.matchMedia(consulta);
    } catch {
      return;
    }
    if (!mq) return;
    const aoMudar = () => setBate(!!mq?.matches);
    aoMudar();
    // Navegador antigo só tem addListener.
    if (typeof mq.addEventListener === "function") mq.addEventListener("change", aoMudar);
    else mq.addListener?.(aoMudar);
    return () => {
      if (typeof mq?.removeEventListener === "function") mq.removeEventListener("change", aoMudar);
      else mq?.removeListener?.(aoMudar);
    };
  }, [consulta]);
  return bate;
}

/** Celular: a mesma largura do CSS do canto e do painel (até 899 px). */
export const useCelular = () => useMidia(`(max-width: ${CELULAR_ATE}px)`);

/** prefers-reduced-motion: o cursor salta e o texto entra de uma vez. */
export const useMovimentoReduzido = () => useMidia("(prefers-reduced-motion: reduce)");
