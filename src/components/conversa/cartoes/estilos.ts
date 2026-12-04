import type { Classes } from "@/components/via/cx";
import estilos from "./Cartoes.module.css";

/** As classes dos cartões, tipadas: um nome errado vira erro de tipo. */
export const c = estilos as Classes<
  | "cartao" | "titulo" | "principal" | "apoio" | "sr" | "acao" | "acoes"
  | "grade" | "sistema" | "inicial" | "nomeSistema"
  | "passos" | "passoGuia" | "numero" | "imagem"
  | "citacao" | "retorno"
  | "arquivoEscolhido" | "erroTexto"
  | "secao" | "secaoTitulo" | "linha" | "linhaTexto" | "linhaTitulo" | "interruptor" | "trilha" | "bolinha"
  | "caixaLinha" | "caixa" | "naoLibera" | "naoLiberaTitulo" | "garantia"
  | "conferencia" | "conferenciaLinha" | "conferenciaNumero"
  | "erroTopo" | "erroIcone"
  | "respostas" | "escolhida"
  | "andamento" | "etapas" | "etapa" | "etapaMarca"
  | "guiaTopo" | "guiaCabeca" | "parteContador" | "discreto"
  | "partes" | "parte" | "parteMarca" | "parteCorpo" | "parteLinha" | "imagemParte"
  | "copiar" | "copiarLista" | "copiarLinha" | "copiarValor" | "copiarRotulo" | "copiarAviso"
  | "detalhes" | "detalhe"
>;
