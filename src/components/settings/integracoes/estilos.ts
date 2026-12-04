import type { Classes } from "@/components/via";
import estilos from "./Integracoes.module.css";

/** As classes do corpo dos cartões de Integrações, para todos usarem o mesmo desenho. */
export const s = estilos as Classes<
  | "pagina" | "inteira" | "cabecalho" | "corpo" | "texto" | "nota" | "subtitulo" | "subsecao" | "parte" | "grade"
  | "acoes" | "fim" | "campoComAcao" | "endereco" | "fila" | "lista" | "grupo" | "marcar" | "sugestoes"
  | "linkExterno" | "gatilhoDoPassoAPasso" | "celulaTitulo"
>;

/** O ícone dos itens do menu da linha. */
export const ICONE_MENU = "mr-2 h-4 w-4";
