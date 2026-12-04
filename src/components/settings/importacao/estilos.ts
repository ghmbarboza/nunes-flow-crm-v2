// As classes de Configurações › Importação (as partes, o histórico e as conversas).
import type { Classes } from "@/components/via";
import estilos from "./Importacao.module.css";

export const s = estilos as Classes<
  | "secoes" | "seletor" | "parte" | "frase" | "nota"
  | "celula" | "principal" | "detalhe" | "detalheLinha" | "detalheArquivo"
  | "janela" | "origens" | "legenda" | "origem" | "como" | "comoTitulo" | "baixar" | "arquivo" | "mapa"
  | "previa" | "numeros" | "numero" | "erros"
>;
