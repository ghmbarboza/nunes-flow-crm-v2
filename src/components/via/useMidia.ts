import { useCallback, useSyncExternalStore } from "react";

function casaAgora(consulta: string): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(consulta).matches;
}

/**
 * Se a consulta de mídia casa agora, e de novo quando a tela muda de tamanho.
 * Sem `matchMedia` (servidor, teste antigo), responde `false`: vale o layout do computador.
 */
export function useMidia(consulta: string): boolean {
  const assinar = useCallback(
    (avisar: () => void) => {
      if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
      const lista = window.matchMedia(consulta);
      lista.addEventListener?.("change", avisar);
      return () => lista.removeEventListener?.("change", avisar);
    },
    [consulta],
  );
  return useSyncExternalStore(
    assinar,
    () => casaAgora(consulta),
    () => false,
  );
}
