import { useEffect, useRef, useState, type ReactNode } from "react";

/** Nos testes a troca é imediata; na tela, a vista antiga sai antes da nova entrar. */
export const TROCA_MS = import.meta.env.MODE === "test" ? 0 : 180;

/**
 * Troca suave entre vistas: quando `alvo` muda, devolve ainda o valor antigo
 * com `saindo` ligado (a vista some), e só depois o novo (a vista entra).
 * Quem usa dá `key` pelo valor devolvido e as classes via-vista-sair/entrar.
 */
export function useTrocaSuave<T>(alvo: T, duracao = TROCA_MS): { atual: T; saindo: boolean } {
  const [atual, setAtual] = useState(alvo);
  const [saindo, setSaindo] = useState(false);
  useEffect(() => {
    if (Object.is(alvo, atual)) return;
    if (duracao === 0) { setAtual(alvo); return; }
    setSaindo(true);
    const id = setTimeout(() => { setAtual(alvo); setSaindo(false); }, duracao);
    return () => clearTimeout(id);
  }, [alvo, atual, duracao]);
  return { atual, saindo };
}

/**
 * Altura que acompanha o conteúdo sem pulo: mede o miolo (ResizeObserver) e
 * anima a altura do invólucro. A primeira medida entra sem transição, senão
 * o painel "cresceria do zero" ao abrir. Sem ResizeObserver (jsdom), é um
 * div comum.
 */
export function AlturaAnimada({ children, className = "" }: { children: ReactNode; className?: string }) {
  const miolo = useRef<HTMLDivElement>(null);
  const [altura, setAltura] = useState<number | null>(null);
  const animar = useRef(false);

  useEffect(() => {
    const el = miolo.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const medir = () => setAltura(el.getBoundingClientRect().height);
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (altura === null) return;
    // A partir da segunda medida a mudança é animada.
    const id = requestAnimationFrame(() => { animar.current = true; });
    return () => cancelAnimationFrame(id);
  }, [altura]);

  return (
    <div
      className={className}
      style={{
        height: altura ?? "auto",
        overflow: "hidden",
        transition: animar.current ? "height 480ms var(--via-ease-out)" : "none",
      }}
    >
      <div ref={miolo}>{children}</div>
    </div>
  );
}

/** O painel de vidro das telas: tudo que abre, abre aqui dentro, redondo. */
export function Painel({ children, className = "", testid }: { children: ReactNode; className?: string; testid?: string }) {
  return (
    <section className={`via-painel ${className}`} data-testid={testid}>
      {children}
    </section>
  );
}
