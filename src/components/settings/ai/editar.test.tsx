import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Salvar e editar no Conhecimento da IA: o item novo de perguntas frequentes e objeções
 * brilha na lista (sem aviso de sucesso); o fato aberto para editar vem à vista com o
 * foco no título; e a lista de fatos mostra a pergunta do cliente.
 */
const banco = vi.hoisted(() => ({ fatos: [] as unknown[], salvarFato: vi.fn() }));
const avisos = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock("sonner", () => ({ toast: avisos }));
vi.mock("@/hooks/useConhecimento", () => ({
  useKnowledgeFacts: () => ({ data: banco.fatos, isLoading: false }),
  useSaveKnowledgeFact: () => ({ mutateAsync: banco.salvarFato, isPending: false }),
  useDeleteKnowledgeFact: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

import { FatosPanel } from "./ConhecimentoPanel";
import { KnowledgePanel, type KnowledgeItem } from "./KnowledgePanel";

const FATO = {
  id: "f1", title: "Prazo de entrega", category: "prazos", question: "Quanto tempo demora a entrega?",
  fact: "Entregamos em 5 dias.", always_include: true, status: "confirmed", expires_at: null,
};
const SEM_PERGUNTA = { ...FATO, id: "f2", title: "Endereço", question: null, fact: "Rua A, 10." };

beforeEach(() => {
  banco.fatos = [FATO, SEM_PERGUNTA];
  banco.salvarFato.mockReset();
  avisos.success.mockReset();
  avisos.error.mockReset();
  Element.prototype.scrollIntoView = vi.fn();
});

const linha = (texto: string) => screen.getByText(texto).closest("[data-chave]") as HTMLElement;

describe("perguntas frequentes e objeções: o salvo brilha na lista", () => {
  function Painel({ items, onSave }: { items: KnowledgeItem[]; onSave: () => Promise<void> }) {
    return (
      <KnowledgePanel
        id="faq" titulo="Perguntas frequentes" apoio="" nomeDoItem="pergunta" items={items} isLoading={false}
        labelA="Pergunta" labelB="Resposta" vazio={{ oQueFalta: "", porQueImporta: "", acao: null }}
        onSave={onSave} onDelete={vi.fn()} onImport={vi.fn()}
      />
    );
  }
  const A = { id: "a", a: "Tem estacionamento?", b: "Sim, gratuito." };
  const B = { id: "b", a: "Aceita Pix?", b: "Aceita." };

  it("o item novo, quando a lista volta do banco, brilha (e nenhum aviso)", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const { rerender } = render(<Painel items={[A]} onSave={onSave} />);
    fireEvent.click(screen.getByRole("button", { name: "Adicionar" }));
    fireEvent.change(screen.getByLabelText("Pergunta"), { target: { value: B.a } });
    fireEvent.change(screen.getByLabelText("Resposta"), { target: { value: B.b } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Salvar" })); });
    expect(onSave).toHaveBeenCalledWith({ id: undefined, a: B.a, b: B.b });
    act(() => rerender(<Painel items={[A, B]} onSave={onSave} />));
    expect(linha(B.a).className).toMatch(/linhaDestaque/);
    expect(linha(A.a).className).not.toMatch(/linhaDestaque/);
    expect(avisos.success).not.toHaveBeenCalled();
  });

  it("o item editado brilha também", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<Painel items={[A, B]} onSave={onSave} />);
    fireEvent.click(screen.getByText(A.a));
    fireEvent.change(screen.getByLabelText("Resposta"), { target: { value: "Sim, na frente." } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Salvar" })); });
    expect(onSave).toHaveBeenCalledWith({ id: "a", a: A.a, b: "Sim, na frente." });
    expect(linha(A.a).className).toMatch(/linhaDestaque/);
  });

  it("se salvar falha, a lista que volta depois não brilha à toa", async () => {
    const onSave = vi.fn().mockRejectedValue(new Error("Sem internet."));
    const { rerender } = render(<Painel items={[A]} onSave={onSave} />);
    fireEvent.click(screen.getByRole("button", { name: "Adicionar" }));
    fireEvent.change(screen.getByLabelText("Pergunta"), { target: { value: B.a } });
    fireEvent.change(screen.getByLabelText("Resposta"), { target: { value: B.b } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Salvar" })); });
    expect(avisos.error).toHaveBeenCalledWith("Sem internet.");
    act(() => rerender(<Painel items={[A, B]} onSave={onSave} />));
    expect(linha(B.a).className).not.toMatch(/linhaDestaque/);
  });
});

describe("fatos: editar e a pergunta do cliente", () => {
  it("abrir a edição de um fato traz o formulário à vista, com o foco no título", () => {
    const rolou = vi.fn();
    Element.prototype.scrollIntoView = rolou;
    render(<FatosPanel />);
    fireEvent.click(screen.getByText("Prazo de entrega"));
    const form = screen.getByTestId("fact-form");
    expect(within(form).getByText("Editar fato")).toBeInTheDocument();
    expect(rolou.mock.contexts).toContain(form);
    expect(document.activeElement).toBe(screen.getByLabelText("Título"));
    expect(screen.getByLabelText("Título")).toHaveValue("Prazo de entrega");
  });

  it("o fato novo não rouba o foco (o botão 'Novo fato' abre o formulário sem pular)", () => {
    render(<FatosPanel />);
    fireEvent.click(screen.getByTestId("fact-new"));
    expect(document.activeElement).not.toBe(screen.getByLabelText("Título"));
  });

  it("a lista mostra a pergunta do cliente na linha do fato, quando há", () => {
    render(<FatosPanel />);
    const comPergunta = linha("Prazo de entrega");
    expect(within(comPergunta).getByTestId("fact-question")).toHaveTextContent("Quanto tempo demora a entrega?");
    expect(within(linha("Endereço")).queryByTestId("fact-question")).toBeNull();
  });
});
