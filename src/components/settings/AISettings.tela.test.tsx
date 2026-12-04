import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useNavigate } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ROTA_DOS_FATOS, type FatoSugerido } from "@/lib/assistente/propostas";
import { ALVOS } from "@/lib/assistente/roteiro";

/**
 * A tela de IA no kit: as abas e as sub-abas à vista (com o endereço), os segundos
 * na tela e os milissegundos no banco, os textos sem inglês nem travessão, a pergunta
 * antes de trocar o prompt e o "Salvar configuração" só onde ele grava.
 */
const falsos = vi.hoisted(() => ({
  config: {} as Record<string, unknown>,
  upsert: vi.fn(),
  gerar: vi.fn(),
}));
const parado = { mutateAsync: vi.fn(), isPending: false };

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/components/assistente/AssistenteContext", () => ({
  useShowDaAssistente: () => ({ show: null, controleDoShow: {} }),
}));
vi.mock("@/hooks/useAIConfig", async (original) => ({
  ...(await original<typeof import("@/hooks/useAIConfig")>()),
  useAIConfig: () => ({ data: falsos.config, isLoading: false }),
  useUpsertAIConfig: () => ({ mutateAsync: falsos.upsert, isPending: false }),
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
vi.mock("@/hooks/useGenerateSystemPrompt", () => ({ useGenerateSystemPrompt: () => ({ mutateAsync: falsos.gerar, isPending: false }) }));
vi.mock("@/hooks/useSetup", async (original) => ({
  ...(await original<typeof import("@/hooks/useSetup")>()),
  useOrganization: () => ({ data: null }),
  useUpdateOrganization: () => ({ mutateAsync: vi.fn().mockResolvedValue(undefined), isPending: false }),
}));
vi.mock("@/hooks/useOrgApiKey", () => ({ useOrgApiKey: () => ({ data: undefined }) }));
vi.mock("@/components/library/LinkBiblioteca", () => ({ LinkBiblioteca: () => null }));
vi.mock("@/components/ai/MelhorarComIA", () => ({ MelhorarComIA: () => null }));
vi.mock("@/components/settings/ai/KnowledgePanel", () => ({ KnowledgePanel: ({ titulo }: { titulo: string }) => <p>painel: {titulo}</p> }));
vi.mock("@/components/settings/ai/SourceProfilesPanel", () => ({ SourceProfilesPanel: () => <p>painel de origens</p> }));
vi.mock("@/components/settings/ai/AnalysisSettingsPanel", () => ({ AnalysisSettingsPanel: () => <p>painel de análises</p> }));
vi.mock("@/components/settings/VoicePicker", () => ({ VoicePicker: () => null }));
vi.mock("@/components/settings/ai/PromptVersionsPanel", () => ({ PromptVersionsPanel: () => <p>painel de versões</p> }));

import AISettings from "./AISettings";

const FATO: FatoSugerido = { titulo: "Desconto à vista", texto: "Pix tem 5% de desconto.", pergunta: null, aviso: null };

function Navegar({ para, state, rotulo }: { para: string; state?: unknown; rotulo: string }) {
  const navegar = useNavigate();
  return <button type="button" onClick={() => navegar(para, { state })}>{rotulo}</button>;
}

function montar(inicio = "/settings/ia") {
  return render(
    <MemoryRouter initialEntries={[inicio]}>
      <AISettings />
      <Navegar para={ROTA_DOS_FATOS} state={{ fatoSugerido: FATO }} rotulo="abrir o fato" />
      <Navegar para="/settings/ia?aba=knowledge&sub=pendencias" rotulo="abrir pendências" />
    </MemoryRouter>,
  );
}

// O Slider do Radix (a janela de contexto) mede com ResizeObserver, que o jsdom não tem.
class ObservadorFalso { observe() {} unobserve() {} disconnect() {} }
vi.stubGlobal("ResizeObserver", ObservadorFalso);

const marcada = (testId: string) => expect(screen.getByTestId(testId)).toHaveAttribute("aria-checked", "true");

beforeEach(() => {
  falsos.config = {
    is_active: true, system_prompt: "Você é a Sofia.", response_delay_ms: 1500, cooldown_ms: 3000, context_window_size: 20,
  };
  falsos.upsert.mockReset().mockResolvedValue(undefined);
  falsos.gerar.mockReset().mockResolvedValue({ system_prompt: "Prompt novo." });
  Element.prototype.scrollIntoView = vi.fn();
});

describe("as abas da IA", () => {
  it("são um seletor à vista, com os testId e os alvos do cursor de hoje", () => {
    montar();
    expect(screen.getByRole("radiogroup", { name: "Partes da IA" })).toBeInTheDocument();
    const nomes = screen.getAllByRole("radio").map((r) => r.textContent);
    expect(nomes).toEqual(["Personalidade", "Comportamento", "Conhecimento", "Por origem", "Análises", "Versões"]);
    expect(screen.getByTestId("ai-tab-knowledge")).toHaveAttribute("data-assistente-alvo", ALVOS.abaConhecimento);
    expect(screen.getByRole("radio", { name: "Personalidade" })).toHaveAttribute("data-assistente-alvo", ALVOS.abaPersonalidade);
    expect(screen.getByRole("radio", { name: "Versões" })).toHaveAttribute("data-assistente-alvo", ALVOS.abaVersoes);
    expect(screen.getByTestId("ai-tab-origens")).toBeInTheDocument();
    expect(screen.getByTestId("ai-tab-analises")).toBeInTheDocument();
    marcada("ai-tab-personality");
  });

  it("?aba= de hoje abre a aba certa", () => {
    montar("/settings/ia?aba=origens");
    marcada("ai-tab-origens");
    expect(screen.getByText("painel de origens")).toBeInTheDocument();
  });

  it("o clique troca a aba", () => {
    montar();
    fireEvent.click(screen.getByTestId("ai-tab-analises"));
    marcada("ai-tab-analises");
    expect(screen.getByText("painel de análises")).toBeInTheDocument();
  });
});

describe("as sub-abas do Conhecimento no endereço (?sub=)", () => {
  it("sem ?sub=, começa em Fatos, com o alvo do cursor", () => {
    montar("/settings/ia?aba=knowledge");
    marcada("knowledge-tab-fatos");
    expect(screen.getByTestId("knowledge-tab-fatos")).toHaveAttribute("data-assistente-alvo", ALVOS.subAbaFatos);
    expect(screen.getByTestId("knowledge-facts")).toBeInTheDocument();
  });

  it.each([
    ["faqs", "knowledge-tab-faqs", "painel: Perguntas frequentes"],
    ["objections", "knowledge-tab-objections", "painel: Objeções"],
  ])("?aba=knowledge&sub=%s abre a sub-aba", (sub, testId, texto) => {
    montar(`/settings/ia?aba=knowledge&sub=${sub}`);
    marcada(testId);
    expect(screen.getByText(texto)).toBeInTheDocument();
  });

  it("sub desconhecida, ou sem a aba do Conhecimento, fica em Fatos", () => {
    montar("/settings/ia?aba=knowledge&sub=qualquer");
    marcada("knowledge-tab-fatos");
  });

  it("um link com ?sub= troca a sub-aba com a tela aberta, e o fato da assistente volta para Fatos", async () => {
    montar("/settings/ia?aba=knowledge&sub=faqs");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "abrir pendências" })); });
    marcada("knowledge-tab-pendencias");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "abrir o fato" })); });
    marcada("knowledge-tab-fatos");
    expect(await screen.findByTestId("fact-form")).toBeInTheDocument();
  });

  it("os nomes das sub-abas, sem inglês; a de produtos com o nome do menu (Produtos/Serviços)", () => {
    montar("/settings/ia?aba=knowledge");
    const grupo = screen.getByRole("radiogroup", { name: "Partes do conhecimento" });
    expect(Array.from(grupo.querySelectorAll('[role="radio"]')).map((r) => r.textContent)).toEqual([
      "Fatos", "Documentos", "Perguntas frequentes", "Objeções", "Pendências", "Testar busca", "Produtos/Serviços",
    ]);
  });
});

describe("Comportamento: segundos na tela, milissegundos no banco", () => {
  const espera = () => screen.getByLabelText("Espera antes de responder (segundos)") as HTMLInputElement;
  const intervalo = () => screen.getByLabelText("Intervalo mínimo entre respostas (segundos)") as HTMLInputElement;

  it("mostra 1,5 s e 3 s e grava em ms", async () => {
    montar("/settings/ia?aba=behavior");
    expect(espera().value).toBe("1,5");
    expect(intervalo().value).toBe("3");
    fireEvent.change(espera(), { target: { value: "2" } });
    fireEvent.change(intervalo(), { target: { value: "0.5" } });
    await act(async () => { fireEvent.click(screen.getByTestId("ai-salvar")); });
    expect(falsos.upsert).toHaveBeenCalledWith(expect.objectContaining({ response_delay_ms: 2000, cooldown_ms: 500 }));
  });

  it("o campo guarda o que a pessoa digita: o vazio e o '1,' ficam no meio da digitação, sem virar 0 nem 1", () => {
    montar("/settings/ia?aba=behavior");
    fireEvent.change(espera(), { target: { value: "" } });
    expect(espera().value).toBe("");
    fireEvent.change(espera(), { target: { value: "1," } });
    expect(espera().value).toBe("1,");
    fireEvent.change(espera(), { target: { value: "1,5" } });
    expect(espera().value).toBe("1,5");
  });

  it.each([["1,5", 1500], ["1.5", 1500], ["0,25", 250], ["", 0]])("'%s' grava %i ms", async (texto, ms) => {
    montar("/settings/ia?aba=behavior");
    fireEvent.change(intervalo(), { target: { value: texto } });
    await act(async () => { fireEvent.click(screen.getByTestId("ai-salvar")); });
    expect(falsos.upsert).toHaveBeenCalledWith(expect.objectContaining({ cooldown_ms: ms }));
  });

  it("ao sair do campo, o texto vira o número com vírgula; o que não é número volta ao que valia", async () => {
    montar("/settings/ia?aba=behavior");
    fireEvent.change(espera(), { target: { value: "2.5" } });
    fireEvent.blur(espera());
    expect(espera().value).toBe("2,5");
    fireEvent.change(intervalo(), { target: { value: "abc" } });
    fireEvent.blur(intervalo());
    expect(intervalo().value).toBe("3");
    await act(async () => { fireEvent.click(screen.getByTestId("ai-salvar")); });
    expect(falsos.upsert).toHaveBeenCalledWith(expect.objectContaining({ response_delay_ms: 2500, cooldown_ms: 3000 }));
  });
});

describe("os textos", () => {
  it.each(["personality", "behavior"])("na aba %s: sem travessão nem inglês", (aba) => {
    montar(`/settings/ia?aba=${aba}`);
    const texto = document.body.textContent ?? "";
    expect(texto).not.toMatch(/[—–]/);
    expect(texto).not.toMatch(/fallback|template|\(ms\)/i);
  });

  it("o contexto da marca fala em configuração inicial, não em onboarding", () => {
    montar();
    expect(screen.getByText(/É o mesmo registro da configuração inicial/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/onboarding/i);
  });

  it("o nome de cada interruptor é o texto ao lado dele (quem usa comando de voz diz o que vê)", () => {
    falsos.config = { ...falsos.config, funnel_actions: { enabled: true } };
    montar("/settings/ia?aba=behavior");
    for (const nome of [
      "Passar para a equipe quando o cliente estiver insatisfeito",
      "Passar a conversa para a equipe na hora",
      "A IA pode mudar o negócio de etapa",
    ]) {
      expect(screen.getByRole("switch", { name: nome })).toBeInTheDocument();
    }
    expect(screen.getByTestId("intent-take-over")).not.toHaveAttribute("aria-label");
    expect(screen.getByTestId("funnel-enabled")).not.toHaveAttribute("aria-label");
  });

  it("a mensagem de transferência tem nome em português", () => {
    montar();
    expect(screen.getByLabelText("Mensagem ao passar para a equipe")).toHaveAttribute("id", "fallback_message");
  });
});

describe("gerar o prompt pelo contexto", () => {
  it("com texto no campo, pergunta antes; Voltar não gera, Gerar o prompt troca o texto", async () => {
    montar();
    fireEvent.click(screen.getByTestId("ai-regenerate-prompt"));
    expect(await screen.findByText("Trocar o prompt pelo gerado?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Voltar" }));
    expect(falsos.gerar).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("ai-regenerate-prompt"));
    await act(async () => { fireEvent.click(await screen.findByTestId("ai-gerar-confirmar-sim")); });
    expect(falsos.gerar).toHaveBeenCalled();
    expect((document.getElementById("system_prompt") as HTMLTextAreaElement).value).toBe("Prompt novo.");
  });

  it("com o campo vazio, gera sem perguntar", async () => {
    falsos.config = { ...falsos.config, system_prompt: "" };
    montar();
    await act(async () => { fireEvent.click(screen.getByTestId("ai-regenerate-prompt")); });
    expect(screen.queryByText("Trocar o prompt pelo gerado?")).toBeNull();
    expect(falsos.gerar).toHaveBeenCalled();
  });
});

describe("os Select da IA", () => {
  it("têm a caixa do Campo do kit", async () => {
    falsos.config = { ...falsos.config, funnel_actions: { enabled: true } };
    const { classesCampo } = await import("@/components/via/Campo");
    montar();
    expect(screen.getByTestId("ai-brand-tone")).toHaveClass(classesCampo.gatilho);
    fireEvent.click(screen.getByTestId("ai-tab-behavior"));
    expect(screen.getByTestId("intent-stage")).toHaveClass(classesCampo.gatilho);
    expect(screen.getByTestId("funnel-mode")).toHaveClass(classesCampo.gatilho);
  });

  it("o nome de cada um é o rótulo à vista (quem usa comando de voz acha pelo que lê)", () => {
    falsos.config = { ...falsos.config, funnel_actions: { enabled: true } };
    montar();
    fireEvent.click(screen.getByTestId("ai-tab-behavior"));
    expect(screen.getByRole("combobox", { name: "Mover o negócio para a etapa" })).toBe(screen.getByTestId("intent-stage"));
    expect(screen.getByRole("combobox", { name: "Como agir" })).toBe(screen.getByTestId("funnel-mode"));
    expect(screen.getByTestId("intent-stage")).not.toHaveAttribute("aria-label");
    expect(screen.getByTestId("funnel-mode")).not.toHaveAttribute("aria-label");
  });
});

describe("o campo do prompt", () => {
  it("vazio, não encolhe: a classe da altura mínima (umas 6 linhas) vai no campo", async () => {
    falsos.config = { ...falsos.config, system_prompt: "" };
    montar();
    const campo = document.getElementById("system_prompt")!;
    const { s: classes } = await import("@/components/settings/ai/estilos");
    expect(classes.prompt).toBeTruthy();
    expect(campo.parentElement).toHaveClass(classes.prompt);
    const { bloco, lerCss } = await import("@/test/css");
    expect(bloco(lerCss("components/settings/ai/IA.module.css"), ".prompt textarea")).toMatch(/min-height: calc\(6 \*/);
  });
});

describe("Salvar configuração", () => {
  it("com mudança sem salvar em Personalidade, aparece também nas outras abas, com a frase", async () => {
    montar();
    fireEvent.change(screen.getByLabelText("Nome da agente"), { target: { value: "Bia" } });
    fireEvent.click(screen.getByTestId("ai-tab-knowledge"));
    expect(screen.getByTestId("ai-salvar")).toBeInTheDocument();
    expect(screen.getByTestId("ai-mudancas-pendentes")).toHaveTextContent("Há mudanças sem salvar em Personalidade ou Comportamento.");
    await act(async () => { fireEvent.click(screen.getByTestId("ai-salvar")); });
    expect(falsos.upsert).toHaveBeenCalledWith(expect.objectContaining({ agent_name: "Bia" }));
    // Salvo: some das outras abas.
    expect(screen.queryByTestId("ai-salvar")).toBeNull();
    expect(screen.queryByTestId("ai-mudancas-pendentes")).toBeNull();
  });

  it("mudança em Comportamento (os segundos) também conta; a frase não aparece nas abas do salvar", () => {
    montar("/settings/ia?aba=behavior");
    expect(screen.queryByTestId("ai-mudancas-pendentes")).toBeNull();
    fireEvent.change(screen.getByLabelText("Espera antes de responder (segundos)"), { target: { value: "4" } });
    expect(screen.queryByTestId("ai-mudancas-pendentes")).toBeNull();
    fireEvent.click(screen.getByTestId("ai-tab-versions"));
    expect(screen.getByTestId("ai-mudancas-pendentes")).toBeInTheDocument();
  });

  it("fica no fim de Personalidade e Comportamento, e sai das abas que gravam sozinhas", () => {
    montar();
    expect(screen.getByTestId("ai-salvar")).toHaveTextContent("Salvar configuração");
    fireEvent.click(screen.getByTestId("ai-tab-behavior"));
    expect(screen.getByTestId("ai-salvar")).toBeInTheDocument();
    for (const aba of ["ai-tab-knowledge", "ai-tab-origens", "ai-tab-analises", "ai-tab-versions"]) {
      fireEvent.click(screen.getByTestId(aba));
      expect(screen.queryByTestId("ai-salvar")).toBeNull();
    }
  });
});
