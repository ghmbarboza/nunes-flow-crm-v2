import { useState } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider, useNavigate } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ROTA_DOS_FATOS, type FatoSugerido } from "@/lib/assistente/propostas";

/** O banco dos fatos, falso: o que foi salvo fica aqui. */
const banco = vi.hoisted(() => ({ salvar: vi.fn(), fatos: [] as unknown[] }));

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/hooks/useConhecimento", () => ({
  useKnowledgeFacts: () => ({ data: banco.fatos, isLoading: false }),
  useSaveKnowledgeFact: () => ({ mutateAsync: banco.salvar, isPending: false }),
  useDeleteKnowledgeFact: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useKnowledgeDocuments: () => ({ data: [], isLoading: false }),
  useSaveKnowledgeDocument: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useSetDocumentStatus: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeleteKnowledgeDocument: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUnansweredQuestions: () => ({ data: [], isLoading: false }),
  useResolveUnanswered: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useSearchKnowledge: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

import { FatosDaAssistente, LeitorDoFatoSugerido, type SugestaoDeFato } from "./FatosDaAssistente";

const FATO: FatoSugerido = {
  titulo: "Desconto à vista",
  texto: "Pix tem 5% de desconto.",
  pergunta: "Tem desconto no Pix?",
  aviso: "Confira: 5% não veio das suas mensagens.",
};
const NOTA = "Sugerido pela assistente. Confira e clique em Salvar fato.";

/** O leitor e o formulário juntos, como no AISettings, mais um botão que navega com outro fato. */
function Tela({ outro }: { outro?: FatoSugerido }) {
  const [sugestao, setSugestao] = useState<SugestaoDeFato | null>(null);
  const navegar = useNavigate();
  return (
    <>
      <LeitorDoFatoSugerido aoLer={setSugestao} />
      <FatosDaAssistente sugestao={sugestao} aoTerminar={() => setSugestao(null)} />
      {outro ? <button type="button" onClick={() => navegar(ROTA_DOS_FATOS, { state: { fatoSugerido: outro } })}>outro</button> : null}
    </>
  );
}

/** Uma entrada do histórico: o caminho, ou o caminho com o state. */
type Entrada = string | { pathname: string; search?: string; state?: unknown };

function montar(entrada: Entrada, outro?: FatoSugerido) {
  const roteador = createMemoryRouter([{ path: "/settings/ia", element: <Tela outro={outro} /> }], { initialEntries: [entrada] });
  const r = render(<RouterProvider router={roteador} />);
  return { ...r, roteador };
}

const comState = (fatoSugerido: unknown = FATO) => ({ pathname: "/settings/ia", search: "?aba=knowledge", state: { fatoSugerido } });
const titulo = () => screen.getByTestId("fact-title") as HTMLInputElement;
const texto = () => screen.getByTestId("fact-text") as HTMLTextAreaElement;
const pergunta = () => screen.getByLabelText("Pergunta que o cliente faz (opcional)") as HTMLInputElement;

beforeEach(() => {
  banco.salvar.mockReset();
  banco.fatos = [];
});

describe("FatosDaAssistente", () => {
  it("o state preenche o formulário e mostra a nota e o aviso", async () => {
    montar(comState());
    await waitFor(() => expect(screen.getByTestId("fact-form")).toBeInTheDocument());
    expect(titulo().value).toBe(FATO.titulo);
    expect(texto().value).toBe(FATO.texto);
    expect(pergunta().value).toBe(FATO.pergunta);
    expect(within(screen.getByTestId("fato-sugerido-nota")).getByText(NOTA)).toBeInTheDocument();
    expect(screen.getByTestId("fato-sugerido-aviso")).toHaveTextContent(FATO.aviso as string);
  });

  it("a nota quebra o link longo em vez de vazar em 390 px", async () => {
    montar(comState());
    await waitFor(() => expect(screen.getByTestId("fato-sugerido-nota")).toBeInTheDocument());
    expect(screen.getByTestId("fato-sugerido-nota")).toHaveClass("[overflow-wrap:anywhere]");
    // Ao rolar até a nota, o topo fixo do celular não a cobre.
    expect(screen.getByTestId("fato-sugerido-nota")).toHaveClass("scroll-mt-24");
  });

  it("a nota só aparece num fato novo: Editar um fato que já existe não a mostra", async () => {
    banco.fatos = [{
      id: "f1", title: "Prazo de entrega", category: "geral", question: null, fact: "Entregamos em 5 dias.",
      always_include: true, status: "confirmed", expires_at: null,
    }];
    montar(comState());
    await waitFor(() => expect(screen.getByTestId("fato-sugerido-nota")).toBeInTheDocument());
    // A linha da lista abre o fato para editar (o nome do botão é o título e o texto do fato).
    fireEvent.click(within(screen.getByTestId("fact-list")).getByRole("button", { name: /^Prazo de entrega/ }));
    expect(titulo().value).toBe("Prazo de entrega");
    expect(screen.queryByTestId("fato-sugerido-nota")).toBeNull();
    expect(screen.queryByTestId("fato-sugerido-aviso")).toBeNull();
  });

  it("sem aviso, a nota vem sem ele; sem pergunta, o campo fica vazio", async () => {
    montar(comState({ ...FATO, aviso: null, pergunta: null }));
    await waitFor(() => expect(screen.getByTestId("fato-sugerido-nota")).toBeInTheDocument());
    expect(screen.queryByTestId("fato-sugerido-aviso")).toBeNull();
    expect(pergunta().value).toBe("");
  });

  it("sem state, nada é preenchido", () => {
    montar("/settings/ia?aba=knowledge");
    expect(screen.queryByTestId("fact-form")).toBeNull();
    expect(screen.queryByTestId("fato-sugerido-nota")).toBeNull();
    expect(screen.getByTestId("fact-new")).toBeInTheDocument();
  });

  it("state sem forma de fato não preenche", () => {
    montar(comState({ titulo: "", texto: "x" }));
    expect(screen.queryByTestId("fact-form")).toBeNull();
  });

  it("a URL com os dados do fato não preenche nada", () => {
    montar(`/settings/ia?aba=knowledge&fato_titulo=${encodeURIComponent(FATO.titulo)}&fato_texto=${encodeURIComponent(FATO.texto)}&fatoSugerido=x`);
    expect(screen.queryByTestId("fact-form")).toBeNull();
    expect(screen.queryByTestId("fato-sugerido-nota")).toBeNull();
  });

  it("o state do histórico é apagado logo depois de lido: recarregar não preenche de novo", async () => {
    const { roteador, unmount } = montar(comState());
    await waitFor(() => expect(screen.getByTestId("fact-form")).toBeInTheDocument());
    const onde = roteador.state.location;
    expect(onde.state).toBeNull();
    expect(onde.pathname + onde.search).toBe(ROTA_DOS_FATOS);
    // A navegação apagada foi a mesma (replace): voltar não acha o fato.
    expect(roteador.state.historyAction).toBe("REPLACE");
    unmount();
    // "Recarregar": a mesma entrada do histórico, agora sem state.
    montar({ pathname: onde.pathname, search: onde.search, state: onde.state });
    expect(screen.queryByTestId("fact-form")).toBeNull();
  });

  it("salvar tira a nota e manda o fato preenchido", async () => {
    banco.salvar.mockResolvedValue({ id: "f1" });
    montar(comState());
    await waitFor(() => expect(screen.getByTestId("fato-sugerido-nota")).toBeInTheDocument());
    await act(async () => { fireEvent.click(screen.getByTestId("fact-save")); });
    expect(banco.salvar).toHaveBeenCalledWith({
      title: FATO.titulo, fact: FATO.texto, question: FATO.pergunta,
      category: "geral", always_include: true, status: "confirmed", expires_at: null,
    });
    expect(screen.queryByTestId("fato-sugerido-nota")).toBeNull();
    expect(screen.queryByTestId("fact-form")).toBeNull();
    // A sugestão saiu do estado: o próximo fato novo abre vazio, sem a nota.
    fireEvent.click(screen.getByTestId("fact-new"));
    expect(titulo().value).toBe("");
    expect(screen.queryByTestId("fato-sugerido-nota")).toBeNull();
  });

  it("cancelar tira a nota e o formulário; Novo fato abre vazio, sem a nota", async () => {
    montar(comState());
    await waitFor(() => expect(screen.getByTestId("fato-sugerido-nota")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByTestId("fato-sugerido-nota")).toBeNull();
    expect(screen.queryByTestId("fact-form")).toBeNull();
    fireEvent.click(screen.getByTestId("fact-new"));
    expect(titulo().value).toBe("");
    expect(screen.queryByTestId("fato-sugerido-nota")).toBeNull();
  });

  it("um state novo com outro fato preenche de novo", async () => {
    const outro: FatoSugerido = { titulo: "Horário de sábado", texto: "Sábado, das 9h às 13h.", pergunta: null, aviso: null };
    montar(comState(), outro);
    await waitFor(() => expect(titulo().value).toBe(FATO.titulo));
    fireEvent.change(titulo(), { target: { value: "Mexido à mão" } });
    fireEvent.click(screen.getByRole("button", { name: "outro" }));
    await waitFor(() => expect(titulo().value).toBe(outro.titulo));
    expect(texto().value).toBe(outro.texto);
    expect(screen.queryByTestId("fato-sugerido-aviso")).toBeNull();
    expect(screen.getByTestId("fato-sugerido-nota")).toBeInTheDocument();
  });
});
