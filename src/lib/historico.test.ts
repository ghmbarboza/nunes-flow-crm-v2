import { describe, expect, it } from "vitest";
import { lerHistorySettings, registroDeEtapaCompleto } from "@/lib/historico";

describe("lerHistorySettings", () => {
  it("o que não foi gravado vale ligado, como no banco", () => {
    expect(lerHistorySettings(null)).toEqual({
      stage_changes: true,
      status_changes: true,
      origins: { usuario: true, ia: true, automacao: true },
      ai_notes: true,
    });
    expect(lerHistorySettings("lixo").stage_changes).toBe(true);
  });

  it("guarda o que foi desligado", () => {
    const h = lerHistorySettings({ stage_changes: false, origins: { ia: false } });
    expect(h.stage_changes).toBe(false);
    expect(h.origins).toEqual({ usuario: true, ia: false, automacao: true });
  });
});

describe("registroDeEtapaCompleto", () => {
  it("só com o registro de etapa e as três origens ligados", () => {
    expect(registroDeEtapaCompleto(lerHistorySettings({}))).toBe(true);
    expect(registroDeEtapaCompleto(lerHistorySettings({ stage_changes: false }))).toBe(false);
    expect(registroDeEtapaCompleto(lerHistorySettings({ origins: { automacao: false } }))).toBe(false);
    expect(registroDeEtapaCompleto(lerHistorySettings({ origins: { usuario: false } }))).toBe(false);
    expect(registroDeEtapaCompleto(lerHistorySettings({ origins: { ia: false } }))).toBe(false);
  });
});
