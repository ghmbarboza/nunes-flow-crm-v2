import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import IntegrationsTab from "./IntegrationsTab";

// Os cartões só aparecem fechados aqui: os hooks devolvem "nada configurado".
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
vi.mock("@/components/settings/CredenciaisServico", () => ({
  CredenciaisServico: () => null,
  useCredenciaisProntas: () => false,
}));
vi.mock("@/components/settings/ProvedoresIACard", () => ({ ProvedoresIACard: () => null }));
vi.mock("@/components/settings/NewApiKeyButton", () => ({ NewApiKeyButton: () => null }));
vi.mock("@/components/settings/ApiKeysList", () => ({ ApiKeysList: () => null }));
vi.mock("@/components/settings/ChannelsSettings", () => ({ default: () => <div data-testid="channels-settings" /> }));

describe("Integrações sem os canais", () => {
  it("não tem mais o cartão de canais, nem com o link antigo que o abria", () => {
    render(
      <MemoryRouter initialEntries={["/settings/integrations?integration=channels"]}>
        <IntegrationsTab />
      </MemoryRouter>,
    );
    // Os outros cartões continuam.
    expect(screen.getByTestId("integration-elevenlabs")).toBeInTheDocument();
    expect(screen.queryByTestId("integration-channels")).not.toBeInTheDocument();
    expect(screen.queryByText(/Canais de atendimento/)).not.toBeInTheDocument();
    expect(screen.queryByTestId("channels-settings")).not.toBeInTheDocument();
  });
});
