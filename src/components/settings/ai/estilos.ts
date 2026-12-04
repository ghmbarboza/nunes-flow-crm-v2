import type { Classes } from "@/components/via";
import estilos from "./IA.module.css";

/** As classes da tela de IA (IA.module.css), para todos os painéis dela. */
export const s = estilos as Classes<
  | "secoes" | "secaoDeLista" | "grade" | "inteira" | "pilha" | "botoes" | "fim" | "campoDeEscolha" | "rotulo"
  | "texto" | "meta" | "erro" | "interruptor" | "dia" | "nomeDoDia" | "ate" | "cor" | "etapas" | "abas"
  | "celulaDupla" | "celulaTitulo" | "celulaApoio" | "selos" | "modelo" | "envio" | "busca" | "resultados" | "prompt"
  | "pendentes"
>;

/** O ícone dos itens do menu da linha. */
export const ICONE_MENU = "mr-2 h-4 w-4";
