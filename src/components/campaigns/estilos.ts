// As classes da tela de Campanhas (Campanhas.module.css), para a página e as janelas dela.
import type { Classes } from "@/components/via";
import estilos from "./Campanhas.module.css";

export const s = estilos as Classes<
  | "pilha" | "seletor" | "secao" | "botoes"
  | "celulaDupla" | "celulaTitulo" | "celulaApoio" | "textoDoModelo" | "celulaErro" | "ladoDaLinha" | "codigo"
  | "canal" | "texto"
  | "formulario" | "grade" | "trilha" | "passo" | "grupo" | "legenda" | "opcao" | "radio" | "opcaoTextos"
  | "opcaoNome" | "opcaoMotivo" | "bloco" | "blocoApoio" | "motivo" | "revisao" | "revisaoLinha" | "subtitulo"
  | "rodape"
>;

/** O ícone dos itens do menu da linha. */
export const ICONE_MENU = "mr-2 h-4 w-4";
