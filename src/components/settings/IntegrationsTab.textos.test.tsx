import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import IntegrationsTab from "./IntegrationsTab";

// Mesmos mocks de IntegrationsTab.semCanais.test: tudo "nada configurado".
const nada = { data: undefined };
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: vi.fn() } } }));
vi.mock("@tanstack/react-query", async (original) => ({
  ...(await original<typeof import("@tanstack/react-query")>()),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));
vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => "org-1" }));
vi.mock("@/hooks/useAIConfig", () => ({ useAIConfig: () => nada }));
vi.mock("@/hooks/useOrgApiKey", () => ({ useOrgApiKey: () => nada }));
vi.mock("@/hooks/useCalcom", () => ({ useCalcomConfig: () => nada }));
vi.mock("@/hooks/useEmailConnection", () => ({ useEmailConnection: () => nada }));
vi.mock("@/hooks/useErpIntegration", () => ({ useErpConfig: () => nada, useSaveErpConfig: () => ({ mutateAsync: vi.fn() }) }));
vi.mock("@/hooks/useWebhooks", () => ({ useWebhookEndpoints: () => nada, useWebhookInboundKeys: () => nada }));
vi.mock("@/hooks/useChannelStatus", () => ({ useChannelStatus: () => ({ estado: "nao_conectado", label: "Não conectado" }) }));
vi.mock("@/lib/ferramentaExterna", async (original) => ({
  ...(await original<typeof import("@/lib/ferramentaExterna")>()),
  useSistemasDaEmpresa: () => ({ linhas: [], semTabela: false }),
}));
// O aviso de salvo de cada credencial fica à vista para o teste ler.
vi.mock("@/components/settings/CredenciaisServico", () => ({
  CredenciaisServico: ({ mensagemSalvo }: { mensagemSalvo?: string }) => <p data-testid="mensagem-salvo">{mensagemSalvo}</p>,
  useCredenciaisProntas: () => false,
}));
vi.mock("@/components/settings/ProvedoresIACard", () => ({ ProvedoresIACard: () => null }));
vi.mock("@/components/settings/NewApiKeyButton", () => ({ NewApiKeyButton: () => null }));
vi.mock("@/components/settings/ApiKeysList", () => ({ ApiKeysList: () => null }));

// `?integration=` abre o cartão: o aviso de salvo fica no corpo dele.
function montar(integracao = "elevenlabs") {
  return render(
    <MemoryRouter initialEntries={[`/settings/integrations?integration=${integracao}`]}>
      <IntegrationsTab />
    </MemoryRouter>,
  );
}

describe("Integrações: os nomes", () => {
  it("nenhum nome de cartão tem travessão", () => {
    montar();
    const gatilhos = screen.getAllByTestId(/^integration-[a-z-]+-toggle$/);
    expect(gatilhos.length).toBeGreaterThan(5);
    for (const g of gatilhos) expect(g.textContent).not.toMatch(/[\u2013\u2014]/);
    expect(screen.getByTestId("integration-calcom-nome")).toHaveTextContent("Agendamento: Cal.com");
    // A importação de conversas foi para Importação: aqui fica só o que fica conectado.
    expect(screen.queryByTestId("integration-import-history-toggle")).not.toBeInTheDocument();
  });

  it("a chave do ElevenLabs é guardada no \"cofre\", nunca no \"Vault\"", () => {
    montar();
    const avisos = screen.getAllByTestId("mensagem-salvo").map((p) => p.textContent);
    expect(avisos).toContain("Chave do ElevenLabs guardada no cofre.");
    for (const aviso of avisos) expect(aviso).not.toMatch(/vault/i);
  });

  it("o alvo do tour (#integracoes-ferramentas) continua no cartão dos sistemas da empresa", () => {
    const { container } = montar();
    const alvo = document.getElementById("integracoes-ferramentas");
    expect(alvo).not.toBeNull();
    // Um bloco da grade das Integrações (fora dos cartões que abrem e fecham), como antes.
    expect(alvo!.parentElement).toBe(container.firstElementChild);
    expect(alvo!.closest('[data-testid^="integration-"]')).toBeNull();
  });
});
