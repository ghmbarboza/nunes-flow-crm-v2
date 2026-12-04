import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Apagar não se desfaz (CFG-13): documento, fato, pergunta frequente, objeção e perfil
 * por origem pedem confirmação antes. "Voltar" não apaga; a ação da pergunta apaga.
 * E o que aparece na lista na hora não ganha aviso de sucesso.
 */
const banco = vi.hoisted(() => ({
  apagarDoc: vi.fn(),
  apagarFato: vi.fn(),
  salvarFato: vi.fn(),
  apagarPerfil: vi.fn(),
  docs: [] as unknown[],
  fatos: [] as unknown[],
  perfis: [] as unknown[],
}));
const avisos = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock("sonner", () => ({ toast: avisos }));
vi.mock("@/hooks/useConhecimento", () => ({
  useKnowledgeFacts: () => ({ data: banco.fatos, isLoading: false }),
  useSaveKnowledgeFact: () => ({ mutateAsync: banco.salvarFato, isPending: false }),
  useDeleteKnowledgeFact: () => ({ mutateAsync: banco.apagarFato, isPending: false }),
  useKnowledgeDocuments: () => ({ data: banco.docs, isLoading: false }),
  useSaveKnowledgeDocument: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useSetDocumentStatus: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeleteKnowledgeDocument: () => ({ mutateAsync: banco.apagarDoc, isPending: false }),
  useUnansweredQuestions: () => ({ data: [], isLoading: false }),
  useResolveUnanswered: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useSearchKnowledge: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("@/hooks/useAISourceProfiles", () => ({
  useAISourceProfiles: () => ({ data: banco.perfis, isLoading: false, error: null }),
  useDeleteAISourceProfile: () => ({ mutateAsync: banco.apagarPerfil, isPending: false }),
  useSaveAISourceProfile: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("@/hooks/useDeals", () => ({ useStages: () => ({ data: [] }) }));
vi.mock("@/hooks/useContactSources", () => ({ rotuloOrigem: (s: string) => s, useContactSources: () => ({ data: [] }) }));

import { DocumentosPanel, FatosPanel } from "./ConhecimentoPanel";
import { KnowledgePanel } from "./KnowledgePanel";
import { SourceProfilesPanel } from "./SourceProfilesPanel";

const FATO = {
  id: "f1", title: "Prazo de entrega", category: "prazos", question: null, fact: "Entregamos em 5 dias.",
  always_include: true, status: "confirmed", expires_at: null,
};
const DOC = {
  id: "d1", title: "Política de troca", status: "approved", chunk_count: 1, doc_type: "texto", file_name: null,
  updated_at: "2026-11-20T12:00:00Z", error_message: null, ingestion_report: null,
};
const PERFIL = {
  id: "p1", source: "meta_ads", label: "Anúncios da Meta", instruction: "Ofereça a demonstração.", funnel_mode: "inherit",
  is_active: true, outreach_instruction: "", outreach_template_name: null, initial_stage_id: null,
};

/** Abre o "..." da linha pelo teclado (o Radix abre o menu no Enter) e escolhe o item. */
async function escolherNoMenu(rotuloDoMenu: string, item: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: rotuloDoMenu }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: item }));
}

beforeEach(() => {
  Object.values(banco).forEach((v) => (typeof v === "function" ? (v as ReturnType<typeof vi.fn>).mockReset() : null));
  banco.docs = [DOC];
  banco.fatos = [FATO];
  banco.perfis = [PERFIL];
  avisos.success.mockReset();
  avisos.error.mockReset();
  Element.prototype.scrollIntoView = vi.fn();
});

describe("apagar pede confirmação", () => {
  it("fato: a pergunta com o título; Voltar não apaga, Apagar fato apaga", async () => {
    banco.apagarFato.mockResolvedValue(undefined);
    render(<FatosPanel />);
    await escolherNoMenu("Ações para Prazo de entrega", "Apagar");
    const pergunta = await screen.findByTestId("fato-apagar-confirmar");
    expect(within(pergunta).getByText("Apagar este fato?")).toBeInTheDocument();
    expect(pergunta).toHaveTextContent("Prazo de entrega");
    fireEvent.click(within(pergunta).getByRole("button", { name: "Voltar" }));
    expect(banco.apagarFato).not.toHaveBeenCalled();

    await escolherNoMenu("Ações para Prazo de entrega", "Apagar");
    await act(async () => { fireEvent.click(await screen.findByTestId("fato-apagar-confirmar-sim")); });
    expect(banco.apagarFato).toHaveBeenCalledWith("f1");
    // A janela fecha depois do "sim" (o Confirmar espera a ação e fecha).
    await waitFor(() => expect(screen.queryByTestId("fato-apagar-confirmar")).not.toBeInTheDocument());
    // A linha some da lista: sem aviso de sucesso.
    expect(avisos.success).not.toHaveBeenCalled();
  });

  it("documento: a pergunta oferece arquivar; Apagar material apaga", async () => {
    banco.apagarDoc.mockResolvedValue(undefined);
    render(<DocumentosPanel />);
    await escolherNoMenu("Ações para Política de troca", "Apagar");
    const pergunta = await screen.findByTestId("doc-apagar-confirmar");
    expect(pergunta).toHaveTextContent("Apagar este material?");
    expect(pergunta).toHaveTextContent("arquive");
    expect(banco.apagarDoc).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(screen.getByTestId("doc-apagar-confirmar-sim")); });
    expect(banco.apagarDoc).toHaveBeenCalledWith("d1");
    await waitFor(() => expect(screen.queryByTestId("doc-apagar-confirmar")).not.toBeInTheDocument());
  });

  it("documento: a falha ao apagar avisa com frase completa", async () => {
    banco.apagarDoc.mockRejectedValue("rede");
    render(<DocumentosPanel />);
    await escolherNoMenu("Ações para Política de troca", "Apagar");
    await act(async () => { fireEvent.click(await screen.findByTestId("doc-apagar-confirmar-sim")); });
    expect(avisos.error).toHaveBeenCalledWith('Não foi possível apagar "Política de troca". Tente de novo.');
  });

  it("perfil por origem: Remover pergunta antes; Remover perfil remove, sem aviso de sucesso", async () => {
    banco.apagarPerfil.mockResolvedValue(undefined);
    render(<SourceProfilesPanel />);
    await escolherNoMenu("Ações para Anúncios da Meta", "Remover");
    const pergunta = await screen.findByTestId("source-profile-remover-confirmar");
    expect(pergunta).toHaveTextContent("Remover este perfil?");
    expect(pergunta).toHaveTextContent("meta_ads");
    expect(banco.apagarPerfil).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(screen.getByTestId("source-profile-remover-confirmar-sim")); });
    expect(banco.apagarPerfil).toHaveBeenCalledWith("p1");
    await waitFor(() => expect(screen.queryByTestId("source-profile-remover-confirmar")).not.toBeInTheDocument());
    expect(avisos.success).not.toHaveBeenCalled();
  });

  it("pergunta frequente: Apagar pergunta antes", async () => {
    const apagar = vi.fn().mockResolvedValue(undefined);
    render(
      <KnowledgePanel
        id="faq" titulo="Perguntas frequentes" apoio="" nomeDoItem="pergunta" labelA="Pergunta" labelB="Resposta" isLoading={false}
        items={[{ id: "q1", a: "Tem frete grátis?", b: "Acima de R$ 200." }]}
        vazio={{ oQueFalta: "", porQueImporta: "", acao: null }}
        onSave={vi.fn()} onDelete={apagar} onImport={vi.fn()}
      />,
    );
    await escolherNoMenu("Ações para Tem frete grátis?", "Apagar");
    const pergunta = await screen.findByTestId("faq-apagar-confirmar");
    expect(pergunta).toHaveTextContent("Apagar esta pergunta?");
    expect(apagar).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(screen.getByTestId("faq-apagar-confirmar-sim")); });
    expect(apagar).toHaveBeenCalledWith("q1");
    await waitFor(() => expect(screen.queryByTestId("faq-apagar-confirmar")).not.toBeInTheDocument());
  });
});

describe("o que aparece na lista não avisa", () => {
  it("salvar um fato fecha o formulário sem aviso de sucesso", async () => {
    banco.salvarFato.mockResolvedValue({ ...FATO, id: "f2", title: "Novo" });
    render(<FatosPanel />);
    fireEvent.click(screen.getByTestId("fact-new"));
    fireEvent.change(screen.getByTestId("fact-title"), { target: { value: "Novo" } });
    fireEvent.change(screen.getByTestId("fact-text"), { target: { value: "Texto" } });
    await act(async () => { fireEvent.click(screen.getByTestId("fact-save")); });
    expect(banco.salvarFato).toHaveBeenCalled();
    expect(screen.queryByTestId("fact-form")).toBeNull();
    expect(avisos.success).not.toHaveBeenCalled();
  });
});
