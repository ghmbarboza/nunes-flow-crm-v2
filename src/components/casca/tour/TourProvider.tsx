import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useAuth } from "@/hooks/useAuth";

/**
 * O estado do tour da plataforma, acima das rotas (App.tsx): o menu da conta
 * ("Ver o tour de novo"), o botão do canto (some enquanto o guia ocupa o canto) e
 * a chegada do onboarding leem e mexem no mesmo lugar.
 *
 * O guia, a moldura e o balão ficam em `TourDaPlataforma` (dentro da casca).
 * Na chegada do onboarding, quem conduz o começo é a `Chegada`: o guia nasce
 * escondido na casa (o canto), aparece por baixo do símbolo em voo
 * (`revelarGuia`) e só sai para a 1ª parada quando a plataforma abriu
 * (`liberarGuia`).
 */
export type GuiaChegada = "oculto" | "casa" | "livre";

export interface ControleTour {
  /** O tour está na tela (o guia saiu do canto). */
  ativo: boolean;
  /** Esta pessoa já viu o tour neste navegador. */
  visto: boolean;
  /** `chegada`: veio do fim do onboarding, com o símbolo voando. */
  iniciar: (opcoes?: { chegada?: boolean }) => void;
  /** Tira o tour da tela e grava que foi visto. Quem chama é o guia, quando já voltou para a casa. */
  encerrar: () => void;
  /** Como o tour começou (a casca usa para decidir a coreografia). */
  origem: "chegada" | "pedido" | null;
  /**
   * O guia na chegada: "oculto" (na casa, invisível, enquanto o símbolo voa até ele),
   * "casa" (visível na casa, a plataforma abrindo) e "livre" (pode sair para a 1ª parada).
   * Fora da chegada, sempre "livre".
   */
  guia: GuiaChegada;
  revelarGuia: () => void;
  liberarGuia: () => void;
}

const TourContext = createContext<ControleTour | null>(null);

export const chaveTourVisto = (userId: string) => `via:tour-visto:${userId}`;

function lerVisto(userId: string | undefined): boolean {
  if (!userId) return false;
  try {
    return window.localStorage.getItem(chaveTourVisto(userId)) === "1";
  } catch {
    return false;
  }
}

function gravarVisto(userId: string | undefined) {
  if (!userId) return;
  try {
    window.localStorage.setItem(chaveTourVisto(userId), "1");
  } catch {
    /* navegador sem armazenamento: o tour pode voltar a aparecer, e tudo bem */
  }
}

export function TourProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const userId = user?.id;
  const [ativo, setAtivo] = useState(false);
  const [origem, setOrigem] = useState<ControleTour["origem"]>(null);
  const [guia, setGuia] = useState<GuiaChegada>("livre");
  const [visto, setVisto] = useState(() => lerVisto(userId));

  // Trocou de conta: relê o "visto" e tira o tour da conta anterior. Só na troca
  // (não na montagem), para não desfazer um `iniciar` feito no mesmo ciclo.
  const ultimoUserId = useRef(userId);
  useEffect(() => {
    if (ultimoUserId.current === userId) return;
    ultimoUserId.current = userId;
    setVisto(lerVisto(userId));
    setAtivo(false);
    setOrigem(null);
    setGuia("livre");
  }, [userId]);

  const iniciar = useCallback((opcoes?: { chegada?: boolean }) => {
    setOrigem(opcoes?.chegada ? "chegada" : "pedido");
    setGuia(opcoes?.chegada ? "oculto" : "livre");
    setAtivo(true);
  }, []);

  const encerrar = useCallback(() => {
    setAtivo(false);
    setOrigem(null);
    setGuia("livre");
    gravarVisto(userId);
    setVisto(true);
  }, [userId]);

  const revelarGuia = useCallback(() => setGuia((g) => (g === "oculto" ? "casa" : g)), []);
  const liberarGuia = useCallback(() => setGuia("livre"), []);

  const valor = useMemo<ControleTour>(
    () => ({ ativo, visto, iniciar, encerrar, origem, guia, revelarGuia, liberarGuia }),
    [ativo, visto, iniciar, encerrar, origem, guia, revelarGuia, liberarGuia],
  );
  return <TourContext.Provider value={valor}>{children}</TourContext.Provider>;
}

const nada = () => {};
const SEM_TOUR: ControleTour = {
  ativo: false,
  visto: true,
  iniciar: nada,
  encerrar: nada,
  origem: null,
  guia: "livre",
  revelarGuia: nada,
  liberarGuia: nada,
};

/** Fora do provider (testes de tela isolada) o tour simplesmente não existe. */
export function useTour(): ControleTour {
  return useContext(TourContext) ?? SEM_TOUR;
}
