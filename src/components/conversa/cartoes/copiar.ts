/**
 * Copiar um texto de um cartão, com o mesmo cuidado em todos (a mensagem pronta
 * e os valores do passo a passo): a área de transferência primeiro; sem ela, o
 * jeito antigo (texto marcado + comando de copiar); se nem isso, o texto fica
 * marcado para a pessoa copiar do jeito dela. Nunca quebra.
 */

/** Marca o texto do elemento, para a pessoa copiar do jeito dela. */
export function marcar(el: HTMLElement | null): boolean {
  if (!el || typeof window === "undefined" || !window.getSelection) return false;
  const selecao = window.getSelection();
  if (!selecao) return false;
  const faixa = document.createRange();
  faixa.selectNodeContents(el);
  selecao.removeAllRanges();
  selecao.addRange(faixa);
  return true;
}

/** Copia pelo jeito antigo (texto marcado + comando de copiar). Falso se o navegador não deixar. */
export function copiarMarcado(el: HTMLElement | null): boolean {
  if (!marcar(el)) return false;
  try {
    return typeof document.execCommand === "function" && document.execCommand("copy");
  } catch {
    return false;
  }
}

/**
 * Copia `texto`. "copiado": foi para a área de transferência. "marcado": não
 * deu, e o texto de `el` ficou marcado (ou ao menos tentou-se marcar).
 */
export async function copiarTexto(texto: string, el: HTMLElement | null): Promise<"copiado" | "marcado"> {
  try {
    if (!navigator.clipboard?.writeText) throw new Error("sem área de transferência");
    await navigator.clipboard.writeText(texto);
    return "copiado";
  } catch {
    if (copiarMarcado(el)) return "copiado";
    marcar(el);
    return "marcado";
  }
}

/** O que o cartão diz quando não deu para copiar sozinha. */
export const FRASE_NAO_COPIOU = "Não deu para copiar sozinha. Deixei o texto marcado: use o Copiar do seu aparelho.";
