import { useAssistente } from "@/components/assistente/AssistenteContext";
import type { Classes } from "@/components/via/cx";
import estilos from "./BrilhoDeAcao.module.css";

const s = estilos as Classes<"brilho">;

/**
 * A borda da tela brilha enquanto o assistente age (gera ou aplica uma
 * proposta). Fica sempre montado: o fade de 300 ms precisa do elemento na tela.
 * Decorativo: quem usa leitor de tela acompanha pelo progresso do card.
 */
export function BrilhoDeAcao() {
  const { agindo } = useAssistente();
  return <div aria-hidden="true" className={s.brilho} data-testid="assistente-brilho" data-ativo={agindo ? "true" : "false"} />;
}
