/**
 * Só para os testes: o jsdom não tem ResizeObserver (o Popover do Radix mede o
 * gatilho) nem scrollIntoView (o cmdk rola até o item escolhido pelo teclado).
 */
export function prepararCombobox(): void {
  if (!("ResizeObserver" in globalThis)) {
    class ResizeObserverDeTeste {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = ResizeObserverDeTeste;
  }
  if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};
}
