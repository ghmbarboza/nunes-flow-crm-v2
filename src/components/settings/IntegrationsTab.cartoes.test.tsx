// Integrações: o corpo dos cartões no kit. O `?integration=` abre o cartão, os atalhos são
// links de verdade (com hover), os endereços de volta têm "Copiar" e nada tem travessão.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import IntegrationsTab from "./IntegrationsTab";

const m = vi.hoisted(() => ({
  temChaveVoz: false,
  vozLigada: false,
  invoke: vi.fn(),
  invalidar: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  salvarErp: vi.fn(),
  sistemas: [] as Record<string, unknown>[],
}));

vi.mock("sonner", () => ({ toast: { success: m.success, error: m.error, warning: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: m.invoke } } }));
vi.mock("@tanstack/react-query", async (original) => ({
  ...(await original<typeof import("@tanstack/react-query")>()),
  useQueryClient: () => ({ invalidateQueries: m.invalidar }),
}));
vi.mock("@/hooks/useOrgId", () => ({ useOrgId: () => "org-1" }));
vi.mock("@/hooks/useAIConfig", () => ({ useAIConfig: () => ({ data: { voice_enabled: m.vozLigada } }) }));
vi.mock("@/hooks/useOrgApiKey", () => ({
  useOrgApiKey: (servico: string) => ({ data: servico === "elevenlabs" ? m.temChaveVoz : false }),
  useSaveOrgApiKey: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("@/hooks/useCalcom", () => ({ useCalcomConfig: () => ({ data: undefined }) }));
vi.mock("@/hooks/useEmailConnection", () => ({
  useEmailConnection: () => ({ data: undefined }),
  useConnectGmail: () => ({ mutate: vi.fn(), isPending: false }),
  useDisconnectGmail: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("@/hooks/useErpIntegration", () => ({ useErpConfig: () => ({ data: undefined }), useSaveErpConfig: () => ({ mutateAsync: m.salvarErp }) }));
vi.mock("@/hooks/useWebhooks", () => ({
  useWebhookEndpoints: () => ({ data: [{ is_active: true }] }),
  useWebhookInboundKeys: () => ({ data: [{ is_active: true }, { is_active: false }] }),
}));
vi.mock("@/lib/ferramentaExterna", async (original) => ({
  ...(await original<typeof import("@/lib/ferramentaExterna")>()),
  useSistemasDaEmpresa: () => ({ linhas: m.sistemas, semTabela: false }),
}));
vi.mock("@/components/settings/CredenciaisServico", () => ({
  CredenciaisServico: ({ testIdPrefix }: { testIdPrefix: string }) => <div data-testid={`${testIdPrefix}-credenciais`} />,
  useCredenciaisProntas: () => false,
}));
vi.mock("@/components/settings/ProvedoresIACard", () => ({ ProvedoresIACard: () => null }));
// Se a página voltar a pôr o "Nova chave" solto no topo, ele aparece aqui.
vi.mock("@/components/settings/NewApiKeyButton", () => ({ NewApiKeyButton: () => <button data-testid="nova-chave-api" /> }));
// A lista mostra o que recebeu da página: os nomes dos sistemas da empresa.
vi.mock("@/components/settings/ApiKeysList", () => ({
  ApiKeysList: ({ nomesDosSistemas }: { nomesDosSistemas?: Record<string, string> }) => (
    <section data-testid="chaves-cadastradas" data-nomes={JSON.stringify(nomesDosSistemas ?? null)} />
  ),
}));
vi.mock("@/components/settings/CalcomSettings", () => ({ default: () => <div data-testid="calcom-settings" /> }));

function montar(integracao: string) {
  return render(
    <MemoryRouter initialEntries={[`/settings/integrations?integration=${integracao}`]}>
      <IntegrationsTab />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  m.temChaveVoz = false;
  m.vozLigada = false;
  m.sistemas = [];
  m.salvarErp.mockResolvedValue(undefined);
});

describe("Integrações: o corpo dos cartões", () => {
  it.each([
    ["elevenlabs", "integration-elevenlabs", [["integrations-goto-voice", "/settings/ia#voz-da-agente"], ["integrations-goto-calls", "/voz"]]],
    ["twilio", "integration-twilio", [["integrations-goto-numbers", "/voz?secao=numeros"]]],
    ["gmail", "integration-gmail", [["integration-gmail-open", "/settings/email"]]],
    ["nylas", "integration-nylas", [["integrations-goto-agenda", "/settings/agenda"]]],
    ["salesforce", "integration-salesforce", [["integrations-goto-crm", "/settings/importacao?secao=crm"]]],
  ])("?integration=%s abre o cartão; os atalhos são links do kit e nada tem travessão", (alvo, testId, links) => {
    montar(alvo);
    const cartao = screen.getByTestId(testId);
    expect(within(cartao).getByTestId(`${testId}-toggle`)).toHaveAttribute("aria-expanded", "true");
    for (const [id, destino] of links) {
      const link = within(cartao).getByTestId(id);
      expect(link.tagName).toBe("A");
      expect(link).toHaveAttribute("href", destino);
      expect(link).toHaveAttribute("data-variante", "contorno");
    }
    expect(cartao.textContent).not.toMatch(/[\u2013\u2014\u2192]/);
  });

  it.each([
    ["nylas", "Endereço copiado. Cole no painel do Nylas.", "calendar-oauth-callback"],
    ["salesforce", "Endereço copiado. Cole no Connected App do Salesforce.", "crm-oauth-callback"],
  ])("%s: o endereço de retorno é um campo só de leitura, com \"Copiar\"", async (alvo, aviso, caminho) => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    montar(alvo);
    const campo = screen.getByLabelText("Endereço de retorno") as HTMLInputElement;
    expect(campo.value).toContain(caminho);
    expect(campo).toHaveAttribute("readonly");
    fireEvent.click(screen.getByRole("button", { name: "Copiar endereço de retorno" }));
    await waitFor(() => expect(m.success).toHaveBeenCalledWith(aviso));
  });

  it("o atalho do Salesforce usa o nome novo da opção em Importação", () => {
    montar("salesforce");
    expect(screen.getByTestId("integrations-goto-crm")).toHaveTextContent("Autorizar em Importação › Outro CRM");
  });

  it("o Salesforce diz \"o Consumer Key\", como a ajuda do importador para onde ele manda", () => {
    montar("salesforce");
    expect(screen.getByTestId("integration-salesforce")).toHaveTextContent("copie o Consumer Key e o Consumer Secret");
  });

  it.each([
    ["elevenlabs", "integration-elevenlabs", "Configurações › IA"],
    ["twilio", "integration-twilio", "Voz › Números"],
  ])("%s: os caminhos da tela usam ›, não >", (alvo, testId, caminho) => {
    montar(alvo);
    const cartao = screen.getByTestId(testId);
    expect(cartao).toHaveTextContent(caminho);
    expect(cartao.textContent).not.toMatch(/>/);
  });

  it("o cartão dos Webhooks conta as conexões ativas em português, sem \"(ões)\"", () => {
    montar("calcom");
    // Um destino ativo e uma chave ativa (a desligada não conta).
    expect(screen.getByTestId("integration-webhooks-selos")).toHaveTextContent("2 conexões ativas");
    expect(screen.getByTestId("integration-webhooks-selos").textContent).not.toMatch(/\(ões\)|\(s\)/);
  });
});

describe("Integrações: a grade", () => {
  it("ERP, Salesforce e Webhooks (os técnicos e opcionais) ocupam a largura toda, seguidos; os outros, meia coluna", () => {
    montar("calcom");
    const [erp, salesforce, webhooks] = ["integration-erp", "integration-salesforce", "integration-webhooks"].map((id) => screen.getByTestId(id));
    for (const cartao of [erp, salesforce, webhooks]) expect(cartao).toHaveAttribute("data-inteira", "true");
    // Seguidos na grade: sem o buraco de meia coluna ao lado do Salesforce.
    expect(erp.nextElementSibling).toBe(salesforce);
    expect(salesforce.nextElementSibling).toBe(webhooks);
    for (const id of ["integration-elevenlabs", "integration-twilio", "integration-gmail", "integration-calcom", "integration-nylas"]) {
      expect(screen.getByTestId(id)).not.toHaveAttribute("data-inteira");
    }
    // Cada cartão tem o título em h2, como "Sistemas da sua empresa".
    expect(screen.getAllByRole("heading", { level: 2 }).length).toBeGreaterThanOrEqual(8);
  });

  it("\"Chaves cadastradas\" é a última seção, inteira, e o \"Nova chave\" não fica mais solto no topo", () => {
    const { container } = montar("calcom");
    const pagina = container.firstElementChild!;
    const chaves = screen.getByTestId("chaves-cadastradas");
    expect(pagina.lastElementChild).toContainElement(chaves);
    expect(pagina.lastElementChild!.className).toMatch(/inteira/);
    // O "Nova chave" mora no topo da seção (ApiKeysList): a página não o põe em outro lugar.
    expect(screen.queryByTestId("nova-chave-api")).toBeNull();
    expect(pagina.firstElementChild).toHaveAttribute("id", "integracoes-ferramentas");
  });
});

describe("Integrações: o interruptor do ERP", () => {
  it("liga sem aviso de sucesso: o interruptor e o \"Ativo\" do cartão mostram a mudança", async () => {
    montar("calcom");
    fireEvent.click(screen.getByTestId("erp-ativo-header"));
    await waitFor(() => expect(m.salvarErp).toHaveBeenCalledWith({ is_active: true }));
    expect(m.success).not.toHaveBeenCalled();
    expect(m.error).not.toHaveBeenCalled();
  });

  it("a falha avisa o erro", async () => {
    m.salvarErp.mockRejectedValue(new Error("Sem permissão."));
    montar("calcom");
    fireEvent.click(screen.getByTestId("erp-ativo-header"));
    await waitFor(() => expect(m.error).toHaveBeenCalledWith("Sem permissão."));
    expect(m.success).not.toHaveBeenCalled();
  });
});

describe("Integrações: a chave de cada sistema da empresa", () => {
  it("a lista de chaves recebe o nome de cada sistema pela chave dele no cofre", () => {
    m.sistemas = [{
      id: "1a2b3c4d-0000-4000-8000-000000000001", org_id: "org-1", nome: null, tipo: "erp", sistema: "bling",
      origem: "conversa", status: "conectada", webhook_endpoint_id: null, segredo: "conexao_1a2b3c4d",
      created_at: "2026-11-20T12:00:00Z", updated_at: "2026-11-20T12:00:00Z",
    }];
    montar("calcom");
    expect(JSON.parse(screen.getByTestId("chaves-cadastradas").getAttribute("data-nomes")!)).toEqual({ conexao_1a2b3c4d: "Bling" });
  });
});

describe("Integrações: remover a chave do ElevenLabs", () => {
  it("pergunta com \"Voltar\"; confirmar remove pelo cofre e fecha sem aviso de sucesso (o estado do cartão muda)", async () => {
    m.temChaveVoz = true;
    m.vozLigada = true;
    m.invoke.mockResolvedValue({ data: { success: true }, error: null });
    montar("elevenlabs");
    fireEvent.click(screen.getByTestId("desconectar-elevenlabs"));
    const pergunta = await screen.findByRole("alertdialog", { name: "Remover a chave do ElevenLabs?" });
    expect(within(pergunta).getByRole("button", { name: "Voltar" })).toBeInTheDocument();
    fireEvent.click(within(pergunta).getByRole("button", { name: "Remover chave" }));
    await waitFor(() => expect(m.invoke).toHaveBeenCalledWith("delete-api-key", { body: { service_name: "elevenlabs" } }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(m.invalidar).toHaveBeenCalledWith({ queryKey: ["org-api-key"] });
    expect(m.success).not.toHaveBeenCalled();
  });

  it("a falha avisa e a confirmação fica aberta", async () => {
    m.temChaveVoz = true;
    m.vozLigada = true;
    m.invoke.mockResolvedValue({ data: null, error: new Error("Sem rede.") });
    montar("elevenlabs");
    fireEvent.click(screen.getByTestId("desconectar-elevenlabs"));
    fireEvent.click(await screen.findByTestId("desconectar-elevenlabs-confirmar-sim"));
    await waitFor(() => expect(m.error).toHaveBeenCalled());
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    expect(m.invalidar).not.toHaveBeenCalled();
  });
});
