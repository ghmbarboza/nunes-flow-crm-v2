/**
 * Onde mora o botão da assistente (o mesmo do `.canto` em Assistente.module.css):
 * 52 px, a 16 px da direita e de baixo; no celular (até 899 px), acima do dock,
 * a 100 px de baixo. O tour (a casa do guia) e o voo da conversa de conexão
 * miram aqui: mudou o CSS do canto, muda aqui também.
 */
export const LADO_DO_CANTO = 52;
export const MARGEM_DO_CANTO = 16;
export const BASE_DO_CANTO_CELULAR = 100;
/** Até esta largura é celular, como o `max-width: 899px` do CSS. */
export const CELULAR_ATE = 899;

/**
 * O centro do botão numa janela de `largura` (sem a barra de rolagem, como o `right` fixo)
 * × `altura`. `celular` vem da largura, a não ser que quem chama saiba melhor (o `@media`
 * mede a janela com a barra de rolagem).
 */
export function centroDoCanto(largura: number, altura: number, celular = largura <= CELULAR_ATE): { x: number; y: number } {
  const meio = LADO_DO_CANTO / 2;
  const base = celular ? BASE_DO_CANTO_CELULAR : MARGEM_DO_CANTO;
  return { x: largura - MARGEM_DO_CANTO - meio, y: altura - base - meio };
}

/** O centro e o tamanho do botão na janela de agora: o alvo do símbolo em voo. */
export function pontoDoCanto(): { x: number; y: number; tamanho: number } {
  const largura = typeof document !== "undefined" ? document.documentElement.clientWidth || window.innerWidth : 1280;
  const altura = typeof window !== "undefined" ? window.innerHeight : 800;
  // O mesmo teste do CSS: entre 900 e ~915 px com barra de rolagem, a largura sem a barra diria celular.
  const celular = typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia(`(max-width: ${CELULAR_ATE}px)`).matches
    : largura <= CELULAR_ATE;
  return { ...centroDoCanto(largura, altura, celular), tamanho: LADO_DO_CANTO };
}
