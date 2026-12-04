/**
 * O que entra sozinho na linha do tempo do negócio e do contato
 * (organizations.history_settings, lido pelo trigger tg_log_deal_change e
 * pelas edge functions da IA). Configurações › Histórico grava; o negócio
 * completo lê para saber se a contagem de dias na etapa é confiável.
 */
export interface HistorySettings {
  stage_changes: boolean;
  status_changes: boolean;
  origins: { usuario: boolean; ia: boolean; automacao: boolean };
  ai_notes: boolean;
}

/** Lê o JSON gravado; chave que falta vale ligada, como no banco. */
export function lerHistorySettings(bruto: unknown): HistorySettings {
  const h = (bruto && typeof bruto === "object" ? bruto : {}) as Partial<HistorySettings>;
  return {
    stage_changes: h.stage_changes ?? true,
    status_changes: h.status_changes ?? true,
    origins: {
      usuario: h.origins?.usuario ?? true,
      ia: h.origins?.ia ?? true,
      automacao: h.origins?.automacao ?? true,
    },
    ai_notes: h.ai_notes ?? true,
  };
}

/**
 * Toda mudança de etapa vira linha no histórico: o registro ligado e as três origens
 * (equipe, IA e automação). Com uma origem desligada, a última linha pode não ser a
 * última mudança, e os dias na etapa sairiam errados.
 */
export function registroDeEtapaCompleto(h: HistorySettings): boolean {
  return h.stage_changes && h.origins.usuario && h.origins.ia && h.origins.automacao;
}
