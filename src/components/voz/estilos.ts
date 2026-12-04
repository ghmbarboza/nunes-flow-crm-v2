import type { Classes } from "@/components/via";
import estilos from "./Voz.module.css";

export const s = estilos as Classes<
  | "secao"
  | "topoDoBloco"
  | "tituloDoBloco"
  | "apoio"
  | "grade"
  | "linhaDeBusca"
  | "botoes"
  | "campoDeEscolha"
  | "rotulo"
  | "achados"
  | "achado"
  | "achadoTextos"
  | "achadoNumero"
  | "achadoLugar"
  | "escolhas"
  | "escolha"
  | "interruptor"
  | "fichaDaLigacao"
  | "etiquetas"
  | "resumo"
  | "transcricao"
  | "quem"
  | "celulaDupla"
  | "celulaTitulo"
  | "celulaApoio"
  | "celulaErro"
  | "link"
>;

/**
 * O gatilho do Select nos formulários da Voz: 44 no toque, 40 no computador, canto de 10
 * e texto navy, como os campos do kit ao lado.
 */
export const ESCOLHA =
  "h-11 w-full min-w-0 gap-2 rounded-[10px] border-[color:var(--via-borda-campo)] bg-[color:var(--via-branco)] px-3 text-[color:var(--via-tinta)] shadow-none min-[900px]:h-10";
