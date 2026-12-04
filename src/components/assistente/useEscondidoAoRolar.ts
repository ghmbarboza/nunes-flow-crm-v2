import { useEffect, useState } from "react";

/** Quanto a página precisa andar numa direção, somando os passos, para o botão trocar (px). */
const LIMIAR = 8;

/**
 * No celular, o botão do canto some enquanto a página desce e volta quando ela sobe
 * ou chega ao topo: parado no canto, ele cobriria o fim de uma lista. Conta a rolagem
 * da janela e do `#conteudo` (e das listas dentro dele), nunca a de um diálogo. No
 * computador, nunca some. Trocar de rota mostra de novo.
 */
export function useEscondidoAoRolar(caminho: string): boolean {
  const [escondido, setEscondido] = useState(false);
  useEffect(() => setEscondido(false), [caminho]);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const celular = window.matchMedia("(max-width: 899px)");
    // Por elemento: a última posição e a âncora, onde a direção atual começou. A distância
    // conta da âncora: quem rola devagar (menos de 1 px por quadro) também troca.
    const rastros = new WeakMap<object, { ultima: number; ancora: number }>();
    const aoRolar = (ev: Event) => {
      if (!celular.matches) return;
      const alvo = ev.target;
      let el: Element | null;
      if (alvo instanceof Element) {
        if (alvo.id !== "conteudo" && !alvo.closest("#conteudo")) return;
        if (alvo.closest('[role="dialog"], [role="alertdialog"], [aria-modal="true"]')) return;
        el = alvo;
      } else {
        // a janela rolando por trás de um painel em tela cheia não conta
        if (document.querySelector('[aria-modal="true"]')) return;
        el = document.scrollingElement;
      }
      if (!el) return;
      // O rebote do iPhone passa do fim e volta: sem o limite, pareceria uma subida.
      const topo = Math.min(el.scrollTop, Math.max(0, el.scrollHeight - el.clientHeight));
      const r = rastros.get(el);
      if (!r) {
        rastros.set(el, { ultima: topo, ancora: topo });
        return;
      }
      // Rolagem só de lado (carrossel, abas): a posição vertical não muda e não conta.
      if (topo === r.ultima) return;
      const desce = topo > r.ultima;
      if (r.ultima !== r.ancora && desce !== r.ultima > r.ancora) r.ancora = r.ultima;
      r.ultima = topo;
      if (topo <= 0) {
        setEscondido(false);
        return;
      }
      if (topo - r.ancora > LIMIAR) setEscondido(true);
      else if (r.ancora - topo > LIMIAR) setEscondido(false);
    };
    const aoMudarLargura = () => {
      if (!celular.matches) setEscondido(false);
    };
    document.addEventListener("scroll", aoRolar, { capture: true, passive: true });
    celular.addEventListener?.("change", aoMudarLargura);
    return () => {
      document.removeEventListener("scroll", aoRolar, { capture: true });
      celular.removeEventListener?.("change", aoMudarLargura);
    };
  }, []);
  return escondido;
}
