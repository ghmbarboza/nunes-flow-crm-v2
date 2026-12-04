import estilos from "./Tabela.module.css";

/** O brilho de quem acabou de ser salvo, para cartão e item que não estão numa Tabela.
    Mora com o CSS da Tabela, para o brilho ser um só. */
export const CLASSE_DE_DESTAQUE: string = (estilos as Record<string, string>).destaque;

/** Leva o salvo para a vista; sem animação quando a pessoa pede menos movimento. */
export function rolarAteDestaque(el: Element | null) {
  if (!el || typeof el.scrollIntoView !== "function") return;
  const calmo =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  el.scrollIntoView({ block: "nearest", inline: "nearest", behavior: calmo ? "auto" : "smooth" });
}
