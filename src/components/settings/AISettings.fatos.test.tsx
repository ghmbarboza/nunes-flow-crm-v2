import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useNavigate } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ROTA_DOS_FATOS, type FatoSugerido } from "@/lib/assistente/propostas";

/**
 * A tela de IA recebendo o fato da assistente: as abas são controladas e trocam
 * para Conhecimento › Fatos mesmo com a tela já aberta em outra aba. Os hooks
 * do banco e os painéis vizinhos são falsos; o FatosPanel é o de verdade.
 */
const parado = { mutateAsync: vi.fn(), isPending: false };

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/useAIConfig", async (original) => ({
  ...(await original<typeof import("@/hooks/useAIConfig")>()),
  useAIConfig: () => ({ data: null, isLoading: false }),
  useUpsertAIConfig: () => parado,
  useFAQs: () => ({ data: [], isLoading: false }),
  useObjections: () => ({ data: [], isLoading: false }),
  useSaveFAQ: () => parado,
  useDeleteFAQ: () => parado,
  useImportFAQs: () => parado,
  useSaveObjection: () => parado,
  useDeleteObjection: () => parado,
  useImportObjections: () => parado,
}));
vi.mock("@/hooks/useConhecimento", () => ({
  useKnowledgeFacts: () => ({ data: [], isLoading: false }),
  useSaveKnowledgeFact: () => parado,
  useDeleteKnowledgeFact: () => parado,
  useKnowledgeDocuments: () => ({ data: [], isLoading: false }),
  useSaveKnowledgeDocument: () => parado,
  useSetDocumentStatus: () => parado,
  useDeleteKnowledgeDocument: () => parado,
  useUnansweredQuestions: () => ({ data: [], isLoading: false }),
  useResolveUnanswered: () => parado,
  useSearchKnowledge: () => parado,
}));
vi.mock("@/hooks/useWhatsAppConfig", () => ({ useWhatsAppSetup: () => ({ data: undefined }) }));
vi.mock("@/hooks/useChannelAccounts", () => ({ podeIniciarConversa: () => true }));
vi.mock("@/hooks/useMessageTemplates", () => ({ useMessageTemplates: () => ({ data: undefined, isLoading: false }) }));
vi.mock("@/hooks/useProducts", () => ({ useActiveProducts: () => ({ data: [] }) }));
vi.mock("@/hooks/useDeals", () => ({ useStages: () => ({ data: [] }) }));
vi.mock("@/hooks/useGenerateSystemPrompt", () => ({ useGenerateSystemPrompt: () => parado }));
vi.mock("@/hooks/useSetup", async (original) => ({
  ...(await original<typeof import("@/hooks/useSetup")>()),
  useOrganization: () => ({ data: null }),
  useUpdateOrganization: () => parado,
}));
vi.mock("@/hooks/useOrgApiKey", () => ({ useOrgApiKey: () => ({ data: undefined }) }));
vi.mock("@/components/library/LinkBiblioteca", () => ({ LinkBiblioteca: () => null }));
vi.mock("@/components/ai/MelhorarComIA", () => ({ MelhorarComIA: () => null }));
vi.mock("@/components/settings/ai/KnowledgePanel", () => ({ KnowledgePanel: () => null }));
vi.mock("@/components/settings/ai/SourceProfilesPanel", () => ({ SourceProfilesPanel: () => null }));
vi.mock("@/components/settings/ai/AnalysisSettingsPanel", () => ({ AnalysisSettingsPanel: () => null }));
vi.mock("@/components/settings/VoicePicker", () => ({ VoicePicker: () => null }));
vi.mock("@/components/settings/ai/PromptVersionsPanel", () => ({ PromptVersionsPanel: () => <p>painel de versões</p> }));

import AISettings from "./AISettings";

const FATO: FatoSugerido = { titulo: "Desconto à vista", texto: "Pix tem 5% de desconto.", pergunta: null, aviso: "Confira: 5% não veio das suas mensagens." };

/** Um botão fora da tela que navega, como o card do assistente (montado acima das rotas). */
function Navegar({ para, state, rotulo }: { para: string; state?: unknown; rotulo: string }) {
  const navegar = useNavigate();
  return <button type="button" onClick={() => navegar(para, { state })}>{rotulo}</button>;
}

function montar(inicio: string) {
  return render(
    <MemoryRouter initialEntries={[inicio]}>
      <AISettings />
      <Navegar para={ROTA_DOS_FATOS} state={{ fatoSugerido: FATO }} rotulo="abrir o fato" />
      <Navegar para="/settings/ia?aba=versions" rotulo="abrir versões" />
      <Navegar para="/settings/ia" state={{ fatoSugerido: FATO }} rotulo="abrir o fato sem aba" />
      <Navegar para="/settings/ia?aba=knowledge" rotulo="abrir conhecimento" />
    </MemoryRouter>,
  );
}

// As abas são um seletor à vista (Segmentado): cada uma é um radio, marcada com aria-checked.
const abaAtiva = (nome: string) => screen.getByRole("radio", { name: nome });

// O jsdom não rola: o scrollIntoView é falso, para conferir a chamada.
const rolar = vi.fn();
beforeEach(() => {
  rolar.mockReset();
  Element.prototype.scrollIntoView = rolar;
});

describe("AISettings e o fato da assistente", () => {
  it("com a tela já aberta em Personalidade, navegar com o state abre Conhecimento › Fatos preenchido", async () => {
    montar("/settings/ia?aba=personality");
    expect(abaAtiva("Personalidade")).toHaveAttribute("aria-checked", "true");
    expect(screen.queryByTestId("fact-form")).toBeNull();

    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "abrir o fato" })); });
    await waitFor(() => expect(screen.getByTestId("fact-form")).toBeInTheDocument());
    expect(abaAtiva("Conhecimento")).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("knowledge-tab-fatos")).toHaveAttribute("aria-checked", "true");
    expect((screen.getByTestId("fact-title") as HTMLInputElement).value).toBe(FATO.titulo);
    expect(screen.getByTestId("fato-sugerido-nota")).toHaveTextContent("Sugerido pela assistente. Confira e clique em Salvar fato.");
    expect(screen.getByTestId("fato-sugerido-aviso")).toHaveTextContent(FATO.aviso as string);
  });

  it("o leitor fica sempre montado: /settings/ia sem ?aba, com o state, abre Conhecimento › Fatos preenchido", async () => {
    montar("/settings/ia?aba=personality");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "abrir o fato sem aba" })); });
    await waitFor(() => expect(screen.getByTestId("fact-form")).toBeInTheDocument());
    expect(abaAtiva("Conhecimento")).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("knowledge-tab-fatos")).toHaveAttribute("aria-checked", "true");
    expect((screen.getByTestId("fact-title") as HTMLInputElement).value).toBe(FATO.titulo);
    expect(screen.getByTestId("fato-sugerido-nota")).toBeInTheDocument();
  });

  it("navegar de novo para a mesma URL, sem state, volta para a aba dela", async () => {
    montar("/settings/ia?aba=knowledge");
    fireEvent.click(abaAtiva("Personalidade"));
    expect(abaAtiva("Personalidade")).toHaveAttribute("aria-checked", "true");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "abrir conhecimento" })); });
    expect(abaAtiva("Conhecimento")).toHaveAttribute("aria-checked", "true");
  });

  it("ao chegar o fato, o foco vai para a nota (nunca para um campo) e a tela rola até ela", async () => {
    montar("/settings/ia?aba=personality");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "abrir o fato" })); });
    await waitFor(() => expect(screen.getByTestId("fato-sugerido-nota")).toBeInTheDocument());
    const nota = screen.getByTestId("fato-sugerido-nota");
    await waitFor(() => expect(document.activeElement).toBe(nota));
    expect(nota).toHaveAttribute("tabindex", "-1");
    expect(rolar).toHaveBeenCalledWith({ block: "start" });
    expect(rolar.mock.contexts).toContain(nota);
  });

  it("na sub-aba Documentos, o fato volta para Fatos", async () => {
    montar("/settings/ia?aba=knowledge");
    fireEvent.click(screen.getByTestId("knowledge-tab-documentos"));
    expect(screen.getByTestId("knowledge-tab-documentos")).toHaveAttribute("aria-checked", "true");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "abrir o fato" })); });
    await waitFor(() => expect(screen.getByTestId("fact-form")).toBeInTheDocument());
    expect(screen.getByTestId("knowledge-tab-fatos")).toHaveAttribute("aria-checked", "true");
  });

  it("a URL com os dados do fato abre a aba, mas não preenche nada", () => {
    montar(`/settings/ia?aba=knowledge&fato_titulo=${encodeURIComponent(FATO.titulo)}&fato_texto=x`);
    expect(abaAtiva("Conhecimento")).toHaveAttribute("aria-checked", "true");
    expect(screen.queryByTestId("fact-form")).toBeNull();
    expect(screen.queryByTestId("fato-sugerido-nota")).toBeNull();
  });

  it("as abas seguem o clique e um link com ?aba= troca a aba com a tela aberta", async () => {
    montar("/settings/ia?aba=knowledge");
    fireEvent.click(abaAtiva("Personalidade"));
    expect(abaAtiva("Personalidade")).toHaveAttribute("aria-checked", "true");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "abrir versões" })); });
    expect(abaAtiva("Versões")).toHaveAttribute("aria-checked", "true");
    expect(screen.getByText("painel de versões")).toBeInTheDocument();
  });
});
