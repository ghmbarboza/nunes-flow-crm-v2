import type { Classes } from "@/components/via";
import estilos from "./Automacoes.module.css";

/** As classes de Configurações › Automações (Automacoes.module.css), para todas as partes dela. */
export const s = estilos as Classes<
  | "secoes" | "seletor" | "secaoDeLista" | "grade" | "pilha" | "botoes"
  | "celulaDupla" | "celulaTitulo" | "celulaApoio" | "nota"
  | "blocoTopo" | "blocoTitulo" | "seta" | "item" | "linhaDoItem" | "camposDoItem" | "erro"
  | "anexo" | "anexoAtual" | "anexoNome" | "gaveta" | "etapasDaSequencia"
>;

/** O ícone dos itens do menu da linha. */
export const ICONE_MENU = "mr-2 h-4 w-4";

/** "1 ação", "2 ações": a contagem com o plural certo, sem "(ões)". */
export function contagem(n: number, singular: string, plural: string): string {
  return `${n.toLocaleString("pt-BR")} ${n === 1 ? singular : plural}`;
}
