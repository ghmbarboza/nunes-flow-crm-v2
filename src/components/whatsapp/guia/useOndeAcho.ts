import { useCallback, useState } from "react";

/** Quais dicas "Onde acho?" estão abertas. Uma por campo, cada uma abre e fecha sozinha. */
export function useOndeAcho() {
  const [abertas, setAbertas] = useState<Record<string, boolean>>({});
  const aberta = useCallback((chave: string) => !!abertas[chave], [abertas]);
  const alternar = useCallback((chave: string) => setAbertas((a) => ({ ...a, [chave]: !a[chave] })), []);
  return { aberta, alternar };
}
