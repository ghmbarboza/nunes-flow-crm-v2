// As classes da Biblioteca de modelos (Biblioteca.module.css), para a página e a prévia.
import type { Classes } from "@/components/via";
import estilos from "./Biblioteca.module.css";

export const s = estilos as Classes<
  | "pilha" | "filtros" | "secao" | "grade" | "itemDaGrade" | "modelo" | "meu" | "topo" | "icone" | "titulo"
  | "descricao" | "meta" | "abrir" | "previa" | "etapas" | "etapa" | "etapaTitulo" | "corpo" | "rotuloDoAssunto"
  | "verMais" | "lista" | "rodape"
>;
