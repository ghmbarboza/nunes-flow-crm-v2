// Um id que vai dentro do caminho de uma API de fora (grant, evento, conversa).
//
// Vários desses ids vêm de linhas que a pessoa consegue gravar pelo banco.
// O encodeURIComponent escapa "/", "?", "#" e "%", mas não "." nem "..": o URL
// resolve os dois, e o pedido subiria um nível no caminho levando a chave da
// empresa (achado da consulta de 20/11).
//
// Módulo puro: o vitest testa em src/lib/caminho.test.ts.

/** O id escapado para entrar no caminho, ou null se ele não pode ser um segmento. */
export function segmento(id: unknown): string | null {
  if (typeof id !== "string" || id === "" || id === "." || id === "..") return null;
  return encodeURIComponent(id);
}
