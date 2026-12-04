import type { Classes } from "@/components/via";
import estilos from "./pecas.module.css";

/** As classes das peças, para a Agenda e as Respostas rápidas usarem o mesmo desenho. */
export const s = estilos as Classes<
  | "secoes"
  | "subsecao"
  | "grade"
  | "botoes"
  | "interruptor"
  | "interruptorTextos"
  | "rotulo"
  | "dica"
  | "grupo"
  | "dias"
  | "situacao"
  | "conta"
  | "variavel"
>;
