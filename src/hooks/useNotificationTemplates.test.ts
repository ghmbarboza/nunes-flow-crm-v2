import { describe, expect, it, vi } from "vitest";
import { ACTIONS } from "./useAutomations";
import { NOTIFICATION_EVENTS } from "./useNotificationTemplates";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

describe("os nomes dos avisos", () => {
  it("nenhum nome se repete (cada aviso se acha pelo nome na lista e no seletor)", () => {
    const nomes = NOTIFICATION_EVENTS.map((e) => e.label);
    expect(new Set(nomes).size).toBe(nomes.length);
  });

  it("a reunião confirmada pelo link tem nome próprio, separado da reunião agendada", () => {
    const nome = (tipo: string) => NOTIFICATION_EVENTS.find((e) => e.type === tipo)?.label;
    expect(nome("reuniao_agendada")).toBe("Reunião agendada");
    expect(nome("agendamento_confirmado")).toBe("Reunião confirmada pelo link");
  });

  it("quem atende é 'atendente', não 'agente'", () => {
    const textos = NOTIFICATION_EVENTS.flatMap((e) => [e.label, e.description]).join(" ");
    expect(textos).not.toMatch(/\bagentes?\b/i);
    expect(NOTIFICATION_EVENTS.find((e) => e.type === "agente_no_limite")?.label).toBe("Atendente no limite");
    expect(NOTIFICATION_EVENTS.find((e) => e.type === "conversa_sem_agente")?.label).toBe("Conversa sem atendente");
  });

  it("o aviso de automação cita a ação pelo nome que ela tem em Automações", () => {
    const citada = NOTIFICATION_EVENTS.find((e) => e.type === "automacao")?.description.match(/'([^']+)'/)?.[1];
    const acao = ACTIONS.find((a) => a.value === "notify_agent");
    expect(citada).toBe("Notificar atendente");
    expect(acao?.label).toBe(citada);
  });

  it("as chaves gravadas não mudam", () => {
    expect(NOTIFICATION_EVENTS.map((e) => e.type)).toContain("agente_no_limite");
    expect(NOTIFICATION_EVENTS.map((e) => e.type)).toContain("conversa_sem_agente");
    expect(NOTIFICATION_EVENTS.map((e) => e.type)).toContain("agendamento_confirmado");
  });
});
