/** "Nenhum modelo", "1 modelo", "12 modelos". */
export function contagemDeModelos(n: number): string {
  if (n === 0) return "Nenhum modelo";
  return n === 1 ? "1 modelo" : `${n.toLocaleString("pt-BR")} modelos`;
}
