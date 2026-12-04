import { useEffect, useMemo, useRef } from "react";

/**
 * Agenda os passos da coreografia do chat e cancela todos de uma vez (ao sair
 * ou ao desmontar). `geracao` muda a cada `limpar`: uma promessa em andamento
 * (o voo do símbolo) confere antes e depois do `await` se ainda vale.
 */
export interface Temporizadores {
  depois: (fn: () => void, ms: number) => void;
  limpar: () => void;
  geracao: () => number;
}

export function useTemporizadores(): Temporizadores {
  const lista = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const rodada = useRef(0);
  const controle = useMemo<Temporizadores>(
    () => ({
      depois(fn, ms) {
        const t = setTimeout(() => {
          lista.current.delete(t);
          fn();
        }, ms);
        lista.current.add(t);
      },
      limpar() {
        rodada.current += 1;
        lista.current.forEach(clearTimeout);
        lista.current.clear();
      },
      geracao: () => rodada.current,
    }),
    [],
  );
  useEffect(() => () => controle.limpar(), [controle]);
  return controle;
}
