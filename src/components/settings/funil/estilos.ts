import type { Classes } from "@/components/via";
import estilos from "./Funil.module.css";

/** As classes das telas de Funil e de Formulários (as duas da seção Vendas). */
export const s = estilos as Classes<
  | "secoes"
  | "secaoDeLista"
  | "interruptores"
  | "barra"
  | "barraEscolha"
  | "seloPadrao"
  | "barraAcoes"
  | "nota"
  | "etapa"
  | "cor"
  | "resumo"
  | "ordem"
  | "alca"
  | "rodape"
  | "endereco"
  | "enderecoTexto"
  | "mono"
  | "grupo"
  | "legenda"
  | "dica"
  | "marcar"
  | "recuo"
  | "janela"
  | "bloco"
  | "grade"
  | "inteira"
  | "campoDoForm"
  | "campoTopo"
  | "campoNome"
  | "campoBotoes"
  | "campos"
  | "interruptorCurto"
  | "codigo"
  | "codigoTopo"
>;

/** O ícone dos itens do menu da linha. */
export const ICONE_MENU = "mr-2 h-4 w-4";
