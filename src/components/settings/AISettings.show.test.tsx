import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TEXTO_DO_MOTIVO, type FatoSugerido, type PropostaAssistente } from "@/lib/assistente/propostas";
import { ALVOS, type Roteiro } from "@/lib/assistente/roteiro";
import type { ShowEmCurso } from "@/lib/assistente/show";

/**
 * A tela de IA durante o show do cursor: os alvos marcados, o Aplicar logo
 * abaixo do campo (só no passo dele), o Salvar desligado e o fato que abre
 * preenchido. O show vem de um contexto falso; os hooks do banco são falsos.
 */
const parado = { mutateAsync: vi.fn(), isPending: false };
const P1 = "6f1c2a7e-3b4d-4e5f-8a9b-0c1d2e3f4a5b";
const PROMPT_SALVO = "Você é a Sofia.\nResponda curto.";

const falsos = vi.hoisted(() => ({
  show: null as unknown,
  controle: {
    iniciar: vi.fn(), pausar: vi.fn(), continuar: vi.fn(), parar: vi.fn(), clicarNoAplicar: vi.fn(() => false), registrarDecisao: vi.fn(),
  },
  proposta: null as unknown,
  aplicar: vi.fn(),
  descartar: vi.fn(),
  // A configuração salva: o mesmo objeto sempre (o efeito da tela relê a cada objeto novo).
  config: { system_prompt: "" } as Record<string, unknown>,
}));

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/components/assistente/AssistenteContext", () => ({
  useShowDaAssistente: () => ({ show: falsos.show, controleDoShow: falsos.controle }),
}));
vi.mock("@/hooks/usePropostaAssistente", () => ({
  useProposta: () => ({ proposta: falsos.proposta, situacao: "pendente", completa: true, erro: false, tentarDeNovo: vi.fn() }),
  useAplicarProposta: () => ({ mutateAsync: falsos.aplicar }),
  useDescartarProposta: () => ({ mutateAsync: falsos.descartar }),
}));
// O passo atual de verdade é do construtor (a); aqui, o índice no roteiro.
vi.mock("@/lib/assistente/show", async (original) => ({
  ...(await original<typeof import("@/lib/assistente/show")>()),
  passoAtual: (s: { roteiro: Roteiro; passo: number }) => s.roteiro.passos[s.passo] ?? null,
}));
vi.mock("@/hooks/useAIConfig", async (original) => ({
  ...(await original<typeof import("@/hooks/useAIConfig")>()),
  useAIConfig: () => ({ data: falsos.config, isLoading: false }),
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

const alvo = (nome: string) => document.querySelector(`[data-assistente-alvo="${nome}"]`);
const sel = (nome: string) => `[data-assistente-alvo="${nome}"]`;

/** A revisão com o Aplicar no passo 2 (antes dele, o cursor ainda digita). */
const REVISAO: Roteiro = {
  caminho: "revisao", propostaId: P1, antes: PROMPT_SALVO, depois: "Você é a Sofia.\nResponda curto e gentil.",
  primeiroPassoNoCampo: 0, digitados: 1, deUmaVez: 0,
  passos: [
    { tipo: "selecionar", alvos: [sel(ALVOS.campoPrompt)], inicio: 16, trecho: "Responda curto." },
    { tipo: "digitarNoTrecho", alvos: [sel(ALVOS.campoPrompt)], inicio: 16, velho: "Responda curto.", novo: "Responda curto e gentil.", deUmaVez: false },
    { tipo: "pararNoAplicar", alvos: [sel(ALVOS.aplicarNoCampo)], propostaId: P1, legenda: "É só clicar para aplicar" },
    { tipo: "clicar", alvos: [sel(ALVOS.abaVersoes)] },
  ],
};
// O banco guarda com "\r\n"; o campo nunca tem "\r".
const PROPOSTA: PropostaAssistente = {
  id: P1, status: "pendente", resumo: "Mais gentil", mudancas: [], sugestoes: { mover_para_conhecimento: [], para_perfil_origem: [], alertas: [] },
  perguntas: [], o_que_testar: [], conteudo: "Você é a Sofia.\r\nResponda curto e gentil.", prompt_base: PROMPT_SALVO.replace("\n", "\r\n"),
  versao_base: 3, versao_aplicada: null, editada: false, erro: null, criada_em: "2026-11-19T10:00:00Z", pronta_em: "2026-11-19T10:01:00Z",
};
const FATO: FatoSugerido = { titulo: "Desconto à vista", texto: "Pix tem 5% de desconto.", pergunta: null, aviso: null };

const show = (passo: number, extra: Partial<ShowEmCurso> = {}): ShowEmCurso => ({
  id: "show-1", roteiro: REVISAO, passo, legenda: null, fase: passo === 2 ? "noAplicar" : "andando", aviso: null, ...extra,
});

function montar(inicio = "/settings/ia?aba=personality") {
  const r = render(<MemoryRouter initialEntries={[inicio]}><AISettings /></MemoryRouter>);
  return { ...r, redesenhar: () => r.rerender(<MemoryRouter initialEntries={[inicio]}><AISettings /></MemoryRouter>) };
}
const campoDoPrompt = () => alvo(ALVOS.campoPrompt) as HTMLTextAreaElement;

beforeEach(() => {
  falsos.show = null;
  falsos.proposta = PROPOSTA;
  falsos.config = { system_prompt: "Você é a Sofia.\nResponda curto e gentil." };
  falsos.aplicar.mockReset();
  falsos.descartar.mockReset();
  Object.values(falsos.controle).forEach((f) => f.mockClear());
  Element.prototype.scrollIntoView = vi.fn();
});

describe("os alvos do cursor na tela de IA", () => {
  it("as abas Personalidade, Conhecimento e Versões e o campo do prompt estão marcados", () => {
    montar();
    expect(alvo(ALVOS.abaPersonalidade)).toHaveTextContent("Personalidade");
    expect(alvo(ALVOS.abaConhecimento)).toHaveTextContent("Conhecimento");
    expect(alvo(ALVOS.abaVersoes)).toHaveTextContent("Versões");
    expect(campoDoPrompt().id).toBe("system_prompt");
  });

  it("a sub-aba Fatos e o formulário do fato (título, texto e Salvar fato) estão marcados", () => {
    montar("/settings/ia?aba=knowledge");
    expect(alvo(ALVOS.subAbaFatos)).toHaveTextContent("Fatos");
    fireEvent.click(screen.getByTestId("fact-new"));
    expect(alvo(ALVOS.campoTituloDoFato)).toBe(screen.getByTestId("fact-title"));
    expect(alvo(ALVOS.campoTextoDoFato)).toBe(screen.getByTestId("fact-text"));
    expect(alvo(ALVOS.salvarFato)).toBe(screen.getByTestId("fact-save"));
  });
});

describe("durante o show", () => {
  it("Salvar configuração fica desligado e volta no fim", () => {
    const r = montar();
    expect(screen.getByTestId("ai-salvar")).toBeEnabled();
    falsos.show = show(0);
    r.redesenhar();
    expect(screen.getByTestId("ai-salvar")).toBeDisabled();
    falsos.show = null;
    r.redesenhar();
    expect(screen.getByTestId("ai-salvar")).toBeEnabled();
  });

  it("o Aplicar do campo só aparece no passo dele: antes, o texto está pela metade", () => {
    const r = montar();
    falsos.show = show(1);
    r.redesenhar();
    expect(screen.queryByTestId("aplicar-no-campo")).toBeNull();
    falsos.show = show(2);
    r.redesenhar();
    const aplicar = screen.getByTestId("aplicar-no-campo-aplicar");
    expect(aplicar).toHaveAttribute("data-assistente-alvo", ALVOS.aplicarNoCampo);
    expect(aplicar).toHaveTextContent(/^Aplicar$/);
    // O cursor nunca descarta: o Descartar não é alvo.
    expect(screen.getByTestId("aplicar-no-campo-descartar")).not.toHaveAttribute("data-assistente-alvo");
    // Logo abaixo do campo do prompt.
    expect(campoDoPrompt().compareDocumentPosition(screen.getByTestId("aplicar-no-campo")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("o Aplicar aparece desligado enquanto o cursor vai até ele, e liga quando ele para ali", async () => {
    falsos.aplicar.mockResolvedValue({ ok: true, versao: 4 });
    // O executor já está no passo do Aplicar, mas ainda andando até ele.
    falsos.show = show(2, { fase: "andando" });
    const r = montar();
    // Na tela (o executor acha o alvo), mas desligado: um clique agora gravaria antes da hora.
    expect(screen.getByTestId("aplicar-no-campo-aplicar")).toBeDisabled();
    expect(screen.getByTestId("aplicar-no-campo-descartar")).toBeDisabled();
    await act(async () => { fireEvent.click(screen.getByTestId("aplicar-no-campo-aplicar")); });
    expect(falsos.aplicar).not.toHaveBeenCalled();
    falsos.show = show(2, { fase: "noAplicar" });
    r.redesenhar();
    expect(screen.getByTestId("aplicar-no-campo-aplicar")).toBeEnabled();
    expect(screen.getByTestId("aplicar-no-campo-descartar")).toBeEnabled();
  });

  it("aplicar sem mexer manda só a proposta e passa o resultado (a recusa) ao show", async () => {
    falsos.aplicar.mockResolvedValue({ ok: false, motivo: "prompt_mudou" });
    falsos.show = show(2);
    montar();
    await act(async () => { fireEvent.click(screen.getByTestId("aplicar-no-campo-aplicar")); });
    expect(falsos.aplicar).toHaveBeenCalledWith({ id: P1 });
    expect(falsos.controle.registrarDecisao).toHaveBeenCalledWith(P1, { ok: false, motivo: "prompt_mudou" }, "aplicar");
  });

  it("com o texto editado depois do cursor, vai o texto do campo em _prompt", async () => {
    falsos.aplicar.mockResolvedValue({ ok: true, versao: 4 });
    falsos.show = show(2);
    montar();
    fireEvent.change(campoDoPrompt(), { target: { value: "Você é a Sofia.\nResponda curto, gentil e claro." } });
    const aplicar = screen.getByTestId("aplicar-no-campo-aplicar");
    expect(aplicar).toHaveTextContent("Aplicar o texto editado");
    await act(async () => { fireEvent.click(aplicar); });
    expect(falsos.aplicar).toHaveBeenCalledWith({ id: P1, prompt: "Você é a Sofia.\nResponda curto, gentil e claro." });
    expect(falsos.controle.registrarDecisao).toHaveBeenCalledWith(P1, { ok: true, versao: 4 }, "aplicar");
  });

  it("descartar passa ao show como descartar", async () => {
    falsos.descartar.mockResolvedValue({ ok: true });
    falsos.show = show(2);
    montar();
    await act(async () => { fireEvent.click(screen.getByTestId("aplicar-no-campo-descartar")); });
    expect(falsos.controle.registrarDecisao).toHaveBeenCalledWith(P1, { ok: true }, "descartar");
  });

  it("a recusa fica no Aplicar com o aviso", () => {
    falsos.show = show(2, { aviso: TEXTO_DO_MOTIVO.prompt_mudou });
    montar();
    expect(screen.getByTestId("aplicar-no-campo")).toHaveTextContent(TEXTO_DO_MOTIVO.prompt_mudou);
    expect(screen.getByTestId("aplicar-no-campo-aplicar")).toBeInTheDocument();
  });

  it("com o show do fato, o formulário abre preenchido em Conhecimento › Fatos", async () => {
    falsos.show = { id: "show-fato", roteiro: { caminho: "fato", fato: FATO, passos: [] }, passo: 0, legenda: null, fase: "andando", aviso: null };
    montar();
    await waitFor(() => expect(screen.getByTestId("fact-form")).toBeInTheDocument());
    expect((screen.getByTestId("fact-title") as HTMLInputElement).value).toBe(FATO.titulo);
    expect((screen.getByTestId("fact-text") as HTMLTextAreaElement).value).toBe(FATO.texto);
    expect(screen.getByTestId("knowledge-tab-fatos")).toHaveAttribute("aria-checked", "true");
  });
});

describe("o fim do show sem aplicar", () => {
  const SALVO = "Você é a Sofia.\nResponda curto e gentil.";
  // As abas são um seletor à vista (Segmentado): cada uma é um radio.
  const aba = (nome: string) => fireEvent.click(screen.getByRole("radio", { name: nome }));

  it("o prompt volta ao salvo, mesmo com o campo fora da tela quando o show acabou", () => {
    const r = montar();
    falsos.show = show(1);
    r.redesenhar();
    // O cursor digitou metade, e o campo saiu da tela (a pessoa foi para Versões).
    fireEvent.change(campoDoPrompt(), { target: { value: "Você é a Sofia.\nResponda cur" } });
    aba("Versões");
    expect(campoDoPrompt()).toBeNull();
    falsos.show = null;
    r.redesenhar();
    aba("Personalidade");
    expect(campoDoPrompt().value).toBe(SALVO);
  });

  it("parado no Aplicar e encerrado (Parar, Esc, descartar): o prompt volta ao salvo", () => {
    const r = montar();
    falsos.show = show(2);
    r.redesenhar();
    fireEvent.change(campoDoPrompt(), { target: { value: "texto do cursor" } });
    falsos.show = null;
    r.redesenhar();
    expect(campoDoPrompt().value).toBe(SALVO);
  });

  it("rascunho não salvo antes do show: o fim do show devolve o rascunho, nunca o salvo por cima", () => {
    const r = montar();
    // A pessoa escreveu e não salvou; depois pediu a melhora.
    fireEvent.change(campoDoPrompt(), { target: { value: "Meu rascunho ainda não salvo" } });
    falsos.show = show(1);
    r.redesenhar();
    // O executor parou (campo diferente do esperado) sem tocar no campo.
    falsos.show = null;
    r.redesenhar();
    expect(campoDoPrompt().value).toBe("Meu rascunho ainda não salvo");
  });

  it("depois de aplicada, o campo fica com o texto aplicado", () => {
    const r = montar();
    falsos.show = show(2);
    r.redesenhar();
    fireEvent.change(campoDoPrompt(), { target: { value: "texto aplicado" } });
    // Aplicada: o show segue para a aba Versões (o passo depois do Aplicar) e acaba.
    falsos.show = show(3);
    r.redesenhar();
    falsos.show = null;
    r.redesenhar();
    aba("Personalidade");
    expect(campoDoPrompt().value).toBe("texto aplicado");
  });

  it("o show do fato não mexe no prompt", () => {
    const r = montar();
    fireEvent.change(campoDoPrompt(), { target: { value: "rascunho da pessoa" } });
    falsos.show = { id: "show-fato", roteiro: { caminho: "fato", fato: FATO, passos: [] }, passo: 0, legenda: null, fase: "andando", aviso: null };
    r.redesenhar();
    falsos.show = null;
    r.redesenhar();
    aba("Personalidade");
    expect(campoDoPrompt().value).toBe("rascunho da pessoa");
  });
});
