// As classes dos importadores (planilha e outro CRM), nas Configurações e nos Primeiros passos.
import type { Classes } from "@/components/via";
import estilos from "./Importadores.module.css";

export const s = estilos as Classes<
  | "pilha" | "texto" | "nota" | "meta" | "subtitulo" | "falta"
  | "passos" | "arquivo" | "tipos" | "grupo" | "colunas" | "nomeDaColuna" | "exemplo" | "destino" | "trocar"
  | "depara" | "legenda" | "acoes" | "fim" | "botoes" | "lista" | "errosDaLinha"
  | "contagens" | "contagem" | "campos" | "sufixo" | "link" | "linhaDoLink" | "conectado"
  | "modeloColuna" | "modeloRodape"
>;
