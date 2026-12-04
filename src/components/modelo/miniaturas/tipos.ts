import type { ExemplosDoSetor } from "../exemplos";

/** O que toda tela de exemplo recebe: os dados fictícios do setor e as etapas do funil. */
export interface PropsMiniatura {
  exemplos: ExemplosDoSetor;
  etapas: string[];
}

/** "R$ 1.200" vira 1200 ("R$ 1.200,50" vira 1200.5); o que não for número vira 0. */
export function valorEmReais(texto: string): number {
  const limpo = texto.replace(/[^\d,]/g, "").replace(",", ".");
  const n = Number.parseFloat(limpo);
  return Number.isFinite(n) ? n : 0;
}

const REAIS = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });

/** 14400 vira "R$ 14.400". */
export function emReais(valor: number): string {
  return `R$ ${REAIS.format(valor)}`;
}
