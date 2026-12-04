import type { RoteiroDeAcao } from "../dialogo";
import type { Acao } from "../roteiro";
import { atendente } from "./atendente";
import { funil } from "./funil";
import { negocio } from "./negocio";

/**
 * Os roteiros de ação da conversa, um por turno `acao` do roteiro.
 *
 * Cada um só conversa (fala, mostra, pergunta) e usa os serviços injetados:
 * nada de React, nada de botão. O motor (useConversa) roda o roteiro quando a
 * conversa chega ao turno e fecha a etapa com o resultado.
 */
export const ACOES: Record<Acao, RoteiroDeAcao> = { negocio, atendente, funil };
