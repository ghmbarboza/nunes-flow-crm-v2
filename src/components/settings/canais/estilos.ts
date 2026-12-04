// As classes da tela de Canais e as listas que mais de uma parte usa.
import type { Classes } from "@/components/via";
import type { DistributionMode } from "@/hooks/useWhatsAppConfig";
import estilos from "./Canais.module.css";

export const s = estilos as Classes<
  | "pilha" | "seletor" | "lista" | "subtitulo" | "linha" | "icone" | "textos" | "nome" | "detalhe" | "marcas" | "regras"
  | "acoes" | "controles" | "escolha" | "rotulo" | "interruptor"
  | "modos" | "modo" | "marca" | "modoTitulo" | "modoDica"
  | "regra" | "regraCanal" | "novaRegra" | "botoes" | "nota" | "link"
>;

/** Canais que o Zernio pode conectar (ordem de exibição). */
export const CANAIS_DO_ZERNIO = [
  "whatsapp", "instagram", "facebook", "telegram", "twitter", "youtube", "reddit", "bluesky", "threads",
];

/**
 * Os modos de distribuição, com o nome que a tela mostra e a explicação. O valor
 * gravado não muda; "Rodízio" é o round_robin do banco.
 */
export const MODOS_DE_DISTRIBUICAO: readonly { value: DistributionMode; label: string; hint: string }[] = [
  { value: "open_queue", label: "Fila aberta", hint: "Qualquer atendente disponível pode assumir a conversa." },
  { value: "round_robin", label: "Rodízio", hint: "As conversas vão para os atendentes, um de cada vez, em ordem." },
  { value: "ai_directed", label: "IA direciona", hint: "A IA escolhe o melhor atendente para cada conversa." },
];
